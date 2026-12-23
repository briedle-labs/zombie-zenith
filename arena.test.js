import test from 'node:test'
import assert from 'node:assert/strict'
import { blocks, createFlow, rayBoxes, segmentClear } from './arena.js'
import { solids } from './cover.js'

test('cover blocks paths and low shots but leaves high shots and short paths clear', () => {
  const generator = blocks.find(b => b.kind === 'generator')
  const { x, z, d, w } = generator
  const [{ maxZ: face, h }] = solids(generator)
  const origin = { x, y: h, z: z + 3 }
  const north = { x: 0, y: 0, z: -1 }
  assert.equal(rayBoxes(origin, north), origin.z - face)
  assert.equal(rayBoxes({ ...origin, y: 1.45 }, north), Infinity)
  assert.equal(rayBoxes({ x, y: h, z }, north), 0)
  assert.equal(rayBoxes({ x, y: 2, z }, { x: 0, y: -1, z: 0 }), 2 - h)
  assert.ok(segmentClear(x, z + 3, x, z + 2, 0))
  assert.ok(!segmentClear(x, z + 3, x, z - 3, 0))
  const edge = x + w / 2 + 0.1
  assert.ok(segmentClear(edge, z - 3, edge, z + 3, 0))
  assert.ok(!segmentClear(edge, z - 3, edge, z + 3, 0.2))
})

test('enemies route around a generator to the nearest reachable player and stop there', () => {
  const path = createFlow()
  const target = { x: -7.25, z: -9.75 }
  const other = { x: 15, z: 15 }
  let x = -7.25, z = -4.75
  assert.ok(!segmentClear(x, z, target.x, target.z, 0.45))
  path.buildFlow([other, target, target])
  const step = {}
  for (let count = 0; count < 32 && path.flowDir(x, z, step); count++) {
    const nx = x + Math.sign(step.x) * 0.5
    const nz = z + Math.sign(step.z) * 0.5
    assert.ok(segmentClear(x, z, nx, nz, 0.4))
    x = nx
    z = nz
  }
  assert.deepEqual({ x, z }, target)
  assert.ok(!path.flowDir(x, z, step))
})

test('equal distances keep the original tie order, even when worlds reuse a target', () => {
  const a = createFlow()
  const b = createFlow()
  const west = { x: -3, z: 0 }
  const east = { x: 3, z: 0 }
  const step = {}
  const atCenter = flow => {
    assert.ok(flow.flowDir(0.25, 0.25, step))
    return { ...step }
  }
  a.buildFlow([west, east])
  b.buildFlow([west])
  assert.deepEqual(atCenter(a), { x: 1, z: 0 })
  assert.deepEqual(atCenter(b), { x: -1, z: 0 })
  a.buildFlow([east, west])
  assert.deepEqual(atCenter(a), { x: 1, z: 0 })
  a.buildFlow([])
  assert.ok(!a.flowDir(0.25, 0.25, step))
  assert.deepEqual(atCenter(b), { x: -1, z: 0 })
})
