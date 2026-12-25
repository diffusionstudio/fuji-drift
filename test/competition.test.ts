import test from 'node:test'
import assert from 'node:assert/strict'
import { Lap, maxTicks, verifyLap, type Standings } from '../src/competition.ts'
import { drivers, simulateLap } from '../src/laps.ts'
import { spawn } from '../src/driving.ts'
import { length, meters, wrap } from '../src/map.ts'
import { leaderboard } from '../src/leaderboardApi.ts'
import { localDatabase } from '../scripts/local-leaderboard.mjs'

test('only new forward progress earns points, even across the seam', () => {
  const car = spawn(length - 2)
  const lap = new Lap(car.s)
  car.forward = 15
  car.sideways = 5
  car.s = 3
  lap.advance(car, false)
  const scored = lap.points
  assert.ok(scored > 0 && Math.abs(lap.distance - 5 * meters) < 1e-8)
  for (const s of [length - 4, 1, 3, 3]) {
    car.s = s
    lap.advance(car, false)
  }
  assert.ok(Math.abs(lap.points - scored) < 1e-8)
  assert.equal(lap.finished, false)
  car.forward = -15
  car.s = 10
  lap.advance(car, false)
  assert.ok(Math.abs(lap.points - scored) < 1e-8)
  for (const s of [length / 3, 2 * length / 3, length - 3]) {
    car.s = s
    lap.advance(car, false)
    assert.equal(lap.finished, false)
  }
  car.s = length - 1
  lap.advance(car, false)
  assert.ok(lap.finished)
})

test('angle and speed increase points, slow and straight driving earn none', () => {
  function points(speed: number, degrees: number) {
    const lap = new Lap(0)
    const car = spawn(1)
    car.forward = speed * Math.cos(degrees * Math.PI / 180)
    car.sideways = speed * Math.sin(degrees * Math.PI / 180)
    lap.advance(car, false)
    return lap.points
  }
  assert.equal(points(5, 35), 0)
  assert.equal(points(20, 8), 0)
  assert.ok(points(20, 20) > points(20, 10))
  assert.ok(points(25, 30) > points(15, 30))
})

test('linking sustained opposite slides builds a capped combo, contact or a gap breaks it', () => {
  const car = spawn(0)
  const lap = new Lap(0)
  car.forward = 20
  car.sideways = 10
  for (let i = 0; i < 7; i++) {
    car.s = wrap(car.s + 12)
    car.sideways *= -1
    lap.advance(car, false)
    assert.equal(lap.combo, Math.min(3, 1 + i / 2))
  }
  const points = lap.points
  car.s++
  lap.advance(car, true)
  assert.equal(lap.combo, 1)
  assert.equal(lap.points, points)
  car.s += 12
  lap.advance(car, false)
  car.s++
  car.sideways *= -1
  lap.advance(car, false)
  assert.equal(lap.combo, 1.5)
  for (let i = 0; i < 241; i++) lap.advance(car, false)
  assert.equal(lap.combo, 1)
})

function simulate(lateral: number) {
  const lap = new Lap(0)
  let initial = true
  const result = simulateLap({ ...drivers.experienced, lateral }, 1, false, (car, input) => {
    if (initial) {
      initial = false
      return
    }
    lap.record(input)
    lap.advance(car, false)
  })
  assert.equal(result.contacts, 0)
  assert.ok(lap.finished)
  return lap
}

test('replays the entire lap and rejects incomplete, padded or out-of-range controls', () => {
  const lap = simulate(15)
  assert.deepEqual(verifyLap(lap.recording)?.run, lap.result)
  const controls = lap.recording.controls
  controls.at(-1)![0]++
  assert.equal(verifyLap(lap.recording), undefined)
  controls.pop()
  assert.equal(verifyLap(lap.recording), undefined)
  for (const invalid of [[maxTicks + 1, 0, 0, 0, 0], [6000, 2, 1, 0, 0], [6000, 1, 3, 1, 0], [6000, 0, 0, 0, 5]]) {
    assert.equal(verifyLap({ start: 0, controls: [invalid as [number, number, number, number, number]] }), undefined)
  }
})

test('public boards retain independent personal bests and ignore client scores', async () => {
  const db = localDatabase()
  const url = 'https://test.invalid/api/leaderboard'
  function post(name: string, lap: Lap, cookie = '') {
    const body = JSON.stringify({ name, recording: lap.recording, points: 999999, ms: 1 })
    return leaderboard(new Request(url, { method: 'POST', body,
      headers: { cookie, 'content-type': 'application/json', 'content-length': String(body.length) }
    }), db)
  }
  async function get(query = '', cookie = ''): Promise<Standings> {
    return (await leaderboard(new Request(url + query, { headers: { cookie } }), db)).json()
  }
  const grip = simulate(13), slide = simulate(15), fast = simulate(16)
  assert.equal((await post('<bad>', slide)).status, 400)
  const first = await post('One', grip)
  assert.equal((await get()).top.length, 0)
  const cookie = first.headers.get('set-cookie')!.split(';')[0]
  const { token, ...run } = await (await post('One', slide, cookie)).json()
  assert.ok(token)
  assert.deepEqual(run, slide.result)
  await post('One', fast, cookie)
  await post('One', grip, cookie)
  await post('Two', fast)
  const drift = await get('', cookie)
  assert.deepEqual(drift.top.map(row => row.points), [slide.result.points, fast.result.points])
  assert.equal(drift.best?.rank, 1)
  assert.equal((await get('?board=time', cookie)).best?.ms, fast.result.ms)
  assert.equal((await get()).best, undefined)
  assert.ok(!JSON.stringify(drift).includes(cookie.split('=')[1]))
})

test('a replay posted by another driver shares one place without changing personal bests', async () => {
  const db = localDatabase()
  const url = 'https://test.invalid/api/leaderboard'
  const { recording } = simulate(15)
  async function submit(name: string) {
    const response = await leaderboard(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, recording })
    }), db)
    assert.equal(response.status, 200)
    return response.headers.get('set-cookie')!.split(';')[0]
  }
  const first = await submit('First')
  const second = await submit('Second')
  for (const board of ['time', 'drift']) {
    for (const cookie of [first, second]) {
      const request = new Request(url + '?board=' + board, { headers: { cookie } })
      const { top, best }: Standings = await (await leaderboard(request, db)).json()
      assert.equal(top.length, 1)
      assert.equal(top[0].name, 'First')
      assert.equal(top[0].mine, Number(cookie === first))
      assert.equal(best?.name, cookie === first ? 'First' : 'Second')
      assert.equal(best?.rank, 1)
      assert.equal(best?.mine, 1)
      assert.ok(!JSON.stringify({ top, best }).includes(cookie.split('=')[1]))
    }
  }
})

test('existing copies collapse before the top 100 cutoff and distinct laps keep their places', async () => {
  const db = localDatabase()
  const player = crypto.randomUUID()
  function row(name: string, points: number, distance: number, ms: number, id = crypto.randomUUID()) {
    return db.prepare('INSERT INTO best_laps(player, board, name, points, distance, ms) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, 'drift', name, points, distance, ms)
  }
  await db.batch([
    ...Array.from({ length: 120 }, (_, i) => row('Driver' + i, 82864, 2611, 260158)),
    row('OtherDistance', 82864, 2612, 260158),
    row('OtherTime', 82864, 2611, 260166),
    ...Array.from({ length: 97 }, (_, i) => row('Racer' + i, 82863 - i, 2611, 260158)),
    row('Mine', 100, 10, 300000, player)
  ])
  const request = new Request('https://test.invalid/api/leaderboard', { headers: { cookie: 'fuji_driver=' + player } })
  const { top, best }: Standings = await (await leaderboard(request, db)).json()
  assert.deepEqual(top.map(entry => entry.rank), Array.from({ length: 100 }, (_, i) => i + 1))
  assert.deepEqual(top.slice(0, 4).map(entry => entry.name), ['Driver0', 'OtherDistance', 'OtherTime', 'Racer0'])
  assert.equal(top.at(-1)?.name, 'Racer96')
  assert.equal(best?.rank, 101)
})

test('flying laps use the prior verified crossing and a rename follows both bests', async () => {
  const db = localDatabase()
  const url = 'https://test.invalid/api/leaderboard'
  function write(method: string, data: object, cookie = '') {
    return leaderboard(new Request(url, { method, body: JSON.stringify(data),
      headers: { cookie, 'content-type': 'application/json' }
    }), db)
  }
  const laps: Lap[] = []
  let lap = new Lap(0)
  let initial = true
  simulateLap({ ...drivers.experienced, lateral: 15 }, 1, false, (car, input) => {
    if (initial) { initial = false; return }
    lap.record(input)
    lap.advance(car, false)
    if (lap.finished) {
      laps.push(lap)
      lap = lap.next(car)
      assert.ok(lap.progress >= 0 && lap.progress < 1)
      assert.equal(lap.ticks, 0)
      assert.equal(lap.points, 0)
    }
  }, 2)
  assert.equal(laps.length, 2)
  const name = 'SwiftFox123'
  const first = await write('POST', { name, recording: laps[0].recording })
  const cookie = first.headers.get('set-cookie')!.split(';')[0]
  const previous = (await first.json()).token
  const second = { name, recording: laps[1].recording, previous }
  assert.equal((await write('POST', second, 'fuji_driver=' + crypto.randomUUID())).status, 400)
  const response = await write('POST', second, cookie)
  const { token, ...result } = await response.json()
  assert.ok(token && token !== previous)
  assert.deepEqual(result, laps[1].result)
  assert.equal((await write('PATCH', { name: 'NewName' }, cookie)).status, 200)
  assert.equal((await write('PATCH', { name: '<bad>' }, cookie)).status, 400)
  for (const board of ['time', 'drift']) {
    const request = new Request(url + '?board=' + board, { headers: { cookie } })
    const standings: Standings = await (await leaderboard(request, db)).json()
    assert.equal(standings.top.length, 1)
    assert.equal(standings.best?.name, 'NewName')
    assert.equal(standings.best?.rank, 1)
  }
})
