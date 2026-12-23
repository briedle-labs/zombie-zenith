import test from 'node:test'
import assert from 'node:assert/strict'
import { blocks, circleFree, rayBoxes } from './arena.js'
import { EYE, createRng } from './rules.js'

// station.js paints its textures on a canvas. Only the shapes matter here.
const paper = new Proxy({}, {
  get: (t, k) => (k === 'createImageData' || k === 'getImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => ({ addColorStop() {} })),
  set: () => true,
})
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => paper }) }
const { Vector3 } = await import('three')
const { buildArenaCover } = await import('./art/station.js')

/** The triangles the player sees, grouped by the prop they belong to. */
function drawnProps() {
  const parts = Object.fromEntries(['paint', 'steel', 'wood', 'concrete', 'cloth', 'snow'].map(k => [k, []]))
  buildArenaCover({ add() {} }, parts)
  const props = blocks.map(() => [])
  for (const { geo, matrix } of Object.values(parts).flat()) {
    const { position } = (geo.index ? geo.toNonIndexed() : geo).attributes
    const points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix))
    for (let i = 0; i < points.length; i += 3) {
      const [a, b, c] = points.slice(i, i + 3)
      const x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3
      const owner = blocks.findIndex(p => Math.abs(x - p.x) < p.w / 2 + 0.3 && Math.abs(z - p.z) < p.d / 2 + 0.3)
      if (owner >= 0) props[owner].push([a, b.sub(a), c.sub(a)])
    }
  }
  return props
}

function meets(triangles, o, d, reach) {
  return triangles.some(([a, u, v]) => {
    const px = d.y * v.z - d.z * v.y, py = d.z * v.x - d.x * v.z, pz = d.x * v.y - d.y * v.x
    const det = u.x * px + u.y * py + u.z * pz
    if (Math.abs(det) < 1e-12) return false
    const tx = o.x - a.x, ty = o.y - a.y, tz = o.z - a.z
    const s = (tx * px + ty * py + tz * pz) / det
    if (s < 0 || s > 1) return false
    const qx = ty * u.z - tz * u.y, qy = tz * u.x - tx * u.z, qz = tx * u.y - ty * u.x
    const r = (d.x * qx + d.y * qy + d.z * qz) / det
    const t = (v.x * qx + v.y * qy + v.z * qz) / det
    return r >= 0 && s + r <= 1 && t > 0 && t < reach
  })
}

test('a round goes where the player can see past cover, and stops where cover is drawn', () => {
  const props = drawnProps()
  const random = createRng(9)
  let visible = 0, lost = 0
  blocks.forEach((b, i) => {
    let seen = 0, eaten = 0, hidden = 0, leaked = 0
    while (seen + hidden < 400) {
      const from = random() * Math.PI * 2, to = from + Math.PI + (random() - 0.5) * 1.4
      const near = 2 + random() * 4, far = 1.2 + random() * 3
      const o = { x: b.x + Math.cos(from) * near, y: EYE, z: b.z + Math.sin(from) * near }
      const target = { x: b.x + Math.cos(to) * far, y: 0.4 + random() * 1.3, z: b.z + Math.sin(to) * far }
      if (!circleFree(o.x, o.z, 0.35) || !circleFree(target.x, target.z, 0.36)) continue
      const reach = Math.hypot(target.x - o.x, target.y - o.y, target.z - o.z)
      const d = { x: (target.x - o.x) / reach, y: (target.y - o.y) / reach, z: (target.z - o.z) / reach }
      const stopped = rayBoxes(o, d) < reach
      if (meets(props[i], o, d, reach)) {
        hidden++
        if (!stopped) leaked++
      } else {
        seen++
        if (stopped) eaten++
      }
    }
    assert.ok(eaten < seen * 0.1, `${b.kind} stops ${eaten} of ${seen} rounds in thin air`)
    assert.ok(leaked < hidden * 0.1, `${b.kind} lets ${leaked} of ${hidden} rounds through`)
    visible += seen
    lost += eaten
  })
  assert.ok(lost < visible * 0.05, `cover stops ${lost} of ${visible} rounds in thin air`)
})
