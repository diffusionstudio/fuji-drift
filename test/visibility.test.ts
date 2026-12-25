import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { transition } from '../src/visibility.ts'
import { installDetail } from '../src/landscapeShadow.ts'
import { facade, surroundings } from '../src/architecture.ts'

// Check the installed Three.js shader chunks so that an upstream rename
// cannot silently disable one half of a transition.
function compile(material: T.Material) {
  const shader = { ...T.ShaderLib.lambert, uniforms: {} } as T.WebGLProgramParametersWithUniforms
  material.onBeforeCompile(shader, {} as T.WebGLRenderer)
  return shader
}

test('near and far plants share an instance-based fade with complementary coverage', () => {
  const base = new T.MeshLambertMaterial()
  const near = transition(base, 58)
  const far = transition(base, 58, true)
  assert.equal(near, transition(base, 58))
  assert.notEqual(near.customProgramCacheKey(), far.customProgramCacheKey())
  assert.notEqual(near, transition(base, 90))
  const a = compile(near)
  const b = compile(far)
  for (const shader of [a, b]) {
    assert.equal(shader.uniforms.reach.value, 58)
    assert.match(shader.vertexShader, /instanceMatrix\[3\].xyz/)
    assert.match(shader.vertexShader, /distance\(cameraPosition,rootPos\)/)
    assert.match(shader.fragmentShader, /#include <alphatest_fragment>/)
  }
  assert.match(a.fragmentShader, /threshold < detailWeight/)
  assert.match(b.fragmentShader, /threshold >= detailWeight/)
  assert.equal(compile(base).uniforms.reach, undefined)
})

test('shared leaf materials install static shadows once without losing the detail fade', () => {
  const root = new T.Scene()
  const source = new T.MeshLambertMaterial()
  const leaf = transition(source, 90)
  for (const material of [source, leaf, leaf]) {
    const mesh = new T.Mesh(new T.PlaneGeometry(), material)
    mesh.receiveShadow = true
    root.add(mesh)
  }
  const lookup = new T.Texture()
  const depth = new T.DepthTexture(32, 32)
  installDetail(root, lookup, depth)
  const shader = compile(leaf)
  assert.equal(shader.uniforms.reach.value, 90)
  assert.equal(shader.uniforms.shadowTiles.value, lookup)
  assert.equal(shader.uniforms.fineDepth.value, depth)
  assert.equal(shader.fragmentShader.split('float landscapeShadow(').length, 2)
  assert.match(shader.fragmentShader, /#define getShadow landscapeShadow/)
})

test('each facade uses its own pane mask and shares the existing reflection probe', () => {
  const map = new T.Texture()
  const panels = (['shop', 'entry', 'house', 'sashes', 'noren', 'workshop'] as const).map(kind => facade(map, kind))
  assert.equal(new Set(panels.map(panel => panel.customProgramCacheKey())).size, panels.length)
  const shaders = panels.map(compile)
  for (const shader of shaders) assert.equal(shader.uniforms.street, surroundings)
  assert.equal(new Set(shaders.map(shader => shader.fragmentShader)).size, panels.length)
})

test('Three still computes flat normals with the expression materials.ts guards against NaN', () => {
  assert.ok(T.ShaderChunk.normal_fragment_begin.includes('cross( fdx, fdy )'))
})
