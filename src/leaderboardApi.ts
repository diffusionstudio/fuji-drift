import { verifyLap, type Board, type Entry, type Run, type Crossing } from './competition.ts'

interface Statement {
  bind(...args: (string | number)[]): Statement
  all<T>(): Promise<{ results: T[] }>
  first<T>(): Promise<T | null>
}
export interface Database {
  prepare(sql: string): Statement
  batch(statements: Statement[]): Promise<unknown>
}

const headers = { 'Cache-Control': 'private, no-store' }
const error = (message: string, status = 400) => Response.json({ message }, { status, headers })

async function save(db: Database, player: string, name: string, run: Run, crossing: Crossing) {
  function best(board: Board) {
    const improves = board === 'drift'
      ? 'excluded.points > points OR (excluded.points = points AND excluded.ms < ms)'
      : 'excluded.ms < ms OR (excluded.ms = ms AND excluded.points > points)'
    return db.prepare(`INSERT INTO best_laps(player, board, name, points, distance, ms)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(board, player) DO UPDATE SET
        name=excluded.name, points=excluded.points, distance=excluded.distance, ms=excluded.ms
      WHERE ${improves}`).bind(player, board, name, run.points, run.distance, run.ms)
  }
  const token = crypto.randomUUID()
  await db.batch([
    ...(run.points ? [best('drift')] : []),
    best('time'),
    db.prepare('DELETE FROM crossings WHERE expires < unixepoch()').bind(),
    db.prepare('INSERT INTO crossings VALUES (?, ?, ?, unixepoch() + 3600)')
      .bind(token, player, JSON.stringify(crossing))
  ])
  return token
}

export async function leaderboard(request: Request, db: Database) {
  const url = new URL(request.url)
  const cookie = request.headers.get('cookie') ?? ''
  const player = cookie.match(/(?:^|;\s*)fuji_driver=([a-f0-9-]{36})(?:;|$)/)?.[1]
  if (request.method === 'GET') {
    const board = url.searchParams.get('board') ?? 'drift'
    if (board !== 'drift' && board !== 'time') return error('Unknown leaderboard.')
    const order = board === 'drift' ? 'points DESC, ms' : 'ms, points DESC'
    // A verified lap can be submitted under many driver cookies. Give each
    // distinct result one place, but keep the caller's own name on their best.
    const { results } = await db.prepare(`WITH laps AS (
        SELECT rowid, name, points, distance, ms, player = ? AS mine,
          MIN(rowid) OVER (PARTITION BY points, distance, ms) AS first_id
        FROM best_laps WHERE board = ?
      ), ranked AS (
        SELECT name, points, distance, ms, mine, rowid = first_id AS representative,
          DENSE_RANK() OVER (ORDER BY ${order}, first_id) AS rank
        FROM laps
      ) SELECT * FROM ranked WHERE (representative AND rank <= 100) OR mine ORDER BY rank`)
      .bind(player ?? '', board).all<Entry & { representative: number }>()
    const top: Entry[] = []
    let best: Entry | undefined
    for (const { representative, ...entry } of results) {
      if (representative && entry.rank <= 100) top.push(entry)
      if (entry.mine) best = entry
    }
    return Response.json({ top, best }, { headers })
  }

  if (request.method !== 'POST' && request.method !== 'PATCH') return error('Unsupported method.', 405)
  const origin = request.headers.get('origin')
  if (origin && origin !== url.origin) return error('Submit from the game.', 403)
  if (request.headers.get('content-type') !== 'application/json') return error('Expected JSON.', 415)
  // Some proxies stream the request without a Content-Length header.
  if (!request.body) return error('Missing lap.')
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0, json = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    bytes += chunk.value.byteLength
    if (bytes > 5_000_000) {
      await reader.cancel()
      return error('Invalid recording size.', 413)
    }
    json += decoder.decode(chunk.value, { stream: true })
  }
  let body
  try { body = JSON.parse(json + decoder.decode()) } catch { return error('Invalid recording.') }
  if (typeof body?.name !== 'string' || !/^[\p{L}\p{N}_-]{1,14}$/u.test(body.name))
    return error('Use 1–14 letters, numbers, underscores or hyphens.')
  if (request.method === 'PATCH') {
    if (player) await db.batch([db.prepare('UPDATE best_laps SET name = ? WHERE player = ?').bind(body.name, player)])
    return Response.json({ name: body.name }, { headers })
  }
  let crossing: Crossing | undefined
  if (body.previous !== undefined) {
    if (!player || typeof body.previous !== 'string') return error('Missing previous lap.')
    const row = await db.prepare('SELECT state FROM crossings WHERE id = ? AND player = ? AND expires >= unixepoch()')
      .bind(body.previous, player).first<{ state: string }>()
    if (!row) return error('Previous lap unavailable.')
    crossing = JSON.parse(row.state)
  }
  const verified = body.recording && verifyLap(body.recording, crossing)
  if (!verified) return error('Could not verify a full lap. Try a new run.')
  const id = player ?? crypto.randomUUID()
  const token = await save(db, id, body.name, verified.run, verified.crossing)
  return Response.json({ ...verified.run, token }, { headers: {
    ...headers,
    'Set-Cookie': 'fuji_driver=' + id + '; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax' +
      (url.protocol === 'https:' ? '; Secure' : '')
  } })
}
