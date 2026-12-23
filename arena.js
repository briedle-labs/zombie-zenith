import { ARENA, ZONE_R, clamp } from './rules.js'
import { solids } from './cover.js'

export const blocks = [
  { kind: 'generator', x: -7.2, z: -6.8, w: 3.2, d: 1.8, h: 1.45 },
  { kind: 'relay', x: -0.6, z: -11.6, w: 3.2, d: 1.5, h: 1.15 },
  { kind: 'sandbags', x: 7.4, z: -6.4, w: 3.6, d: 1.2, h: 1.15 },
  { kind: 'supplies', x: -9.8, z: 1.4, w: 2.2, d: 3.0, h: 1.48 },
  { kind: 'tank', x: 9.8, z: 1.6, w: 2.4, d: 3.0, h: 1.40 },
  { kind: 'transformer', x: -6.8, z: 8.6, w: 2.8, d: 1.6, h: 1.50 },
  { kind: 'barricade', x: 6.8, z: 8.6, w: 3.2, d: 1.4, h: 1.20 },
  { kind: 'pallet', x: 12.2, z: -12.2, w: 2.4, d: 2.0, h: 1.35 },
]

const BOX = blocks.map(b => ({ minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2, h: b.h }))
const SHOT = blocks.flatMap(solids)

export function pushOut(o, r) {
  for (const b of BOX) {
    if (o.x < b.minX - r || o.x > b.maxX + r || o.z < b.minZ - r || o.z > b.maxZ + r) continue
    const cx = clamp(o.x, b.minX, b.maxX)
    const cz = clamp(o.z, b.minZ, b.maxZ)
    const dx = o.x - cx
    const dz = o.z - cz
    const d2 = dx * dx + dz * dz
    if (d2 >= r * r) continue
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2)
      o.x = cx + (dx / d) * r
      o.z = cz + (dz / d) * r
    } else {
      const l = o.x - b.minX, rr = b.maxX - o.x, t = o.z - b.minZ, bb = b.maxZ - o.z
      const m = Math.min(l, rr, t, bb)
      if (m === l) o.x = b.minX - r
      else if (m === rr) o.x = b.maxX + r
      else if (m === t) o.z = b.minZ - r
      else o.z = b.maxZ + r
    }
  }
  o.x = clamp(o.x, -ARENA, ARENA)
  o.z = clamp(o.z, -ARENA, ARENA)
}

export function circleFree(x, z, r) {
  if (Math.abs(x) > ARENA || Math.abs(z) > ARENA) return false
  for (const b of BOX) {
    if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue
    const dx = x - clamp(x, b.minX, b.maxX)
    const dz = z - clamp(z, b.minZ, b.maxZ)
    if (dx * dx + dz * dz < r * r) return false
  }
  return true
}

function boxEntry(b, x, y, z, dx, dy, dz, pad, end) {
  let start = 0
  const left = b.minX - pad, right = b.maxX + pad
  if (Math.abs(dx) < 1e-9) {
    if (x < left || x > right) return Infinity
  } else {
    const a = (left - x) / dx, c = (right - x) / dx
    start = Math.max(start, Math.min(a, c))
    end = Math.min(end, Math.max(a, c))
    if (start > end) return Infinity
  }
  const near = b.minZ - pad, far = b.maxZ + pad
  if (Math.abs(dz) < 1e-9) {
    if (z < near || z > far) return Infinity
  } else {
    const a = (near - z) / dz, c = (far - z) / dz
    start = Math.max(start, Math.min(a, c))
    end = Math.min(end, Math.max(a, c))
    if (start > end) return Infinity
  }
  if (Math.abs(dy) < 1e-9) {
    if (y < 0 || y > b.h) return Infinity
  } else {
    const a = -y / dy, c = (b.h - y) / dy
    start = Math.max(start, Math.min(a, c))
    end = Math.min(end, Math.max(a, c))
  }
  return start <= end ? start : Infinity
}

export function segmentClear(x1, z1, x2, z2, pad) {
  const dx = x2 - x1, dz = z2 - z1
  const left = Math.min(x1, x2), right = Math.max(x1, x2)
  const near = Math.min(z1, z2), far = Math.max(z1, z2)
  for (const b of BOX) {
    if (right < b.minX - pad || left > b.maxX + pad || far < b.minZ - pad || near > b.maxZ + pad) continue
    if (boxEntry(b, x1, 0, z1, dx, 0, dz, pad, 1) !== Infinity) return false
  }
  return true
}

export function rayBoxes(o, d) {
  let best = Infinity
  for (const b of SHOT) {
    const t = boxEntry(b, o.x, o.y, o.z, d.x, d.y, d.z, 0, best)
    if (t < best) best = t
  }
  return best
}

export const ZONE_SPOTS = []
for (let x = -12; x <= 12; x += 2) for (let z = -12; z <= 6; z += 2) if (circleFree(x, z, ZONE_R + 0.6)) ZONE_SPOTS.push([x, z])

const CELL = 0.5
const GN = 72
const HALF = 18
const freeCell = new Uint8Array(GN * GN)
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
for (let j = 0; j < GN; j++)
  for (let i = 0; i < GN; i++)
    freeCell[j * GN + i] = circleFree(-HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL, 0.45) ? 1 : 0
const cellOf = (x, z) => clamp(Math.floor((z + HALF) / CELL), 0, GN - 1) * GN + clamp(Math.floor((x + HALF) / CELL), 0, GN - 1)
const diagOk = (i, j, di, dj) => !(di && dj) || (freeCell[j * GN + i + di] && freeCell[(j + dj) * GN + i])

const CELLS = GN * GN
const edges = new Uint16Array(CELLS * NB.length)
const straightEnd = new Uint32Array(CELLS)
const edgeEnd = new Uint32Array(CELLS)
const nearestFree = new Uint16Array(CELLS)

for (let c = 0; c < CELLS; c++) {
  const i = c % GN, j = (c / GN) | 0
  let end = c * NB.length
  nearestFree[c] = c
  straightEnd[c] = end
  for (const [di, dj] of NB) {
    const ni = i + di, nj = j + dj
    if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue
    const n = nj * GN + ni
    if (!freeCell[n]) continue
    if (!freeCell[nearestFree[c]]) nearestFree[c] = n
    if (!diagOk(i, j, di, dj)) continue
    edges[end++] = n
    if (!di || !dj) straightEnd[c] = end
  }
  edgeEnd[c] = end
}

function frontier() {
  const cells = new Uint16Array(CELLS)
  const costs = new Float32Array(CELLS)
  let head = 0, tail = 0
  return {
    push(cell, cost) {
      cells[tail] = cell
      costs[tail++] = cost
    },
    first() { return head < tail ? costs[head] : Infinity },
    pop() { return cells[head++] },
  }
}

const fieldsByTarget = new Array(CELLS)

function distancesTo(cell) {
  const fdist = new Float32Array(CELLS)
  const straight = frontier(), diagonal = frontier()

  function visit(index, end, distance, queue) {
    for (; index < end; index++) {
      const next = edges[index]
      if (distance >= fdist[next]) continue
      fdist[next] = distance
      queue.push(next, distance)
    }
  }

  fdist.fill(1e9)
  fdist[cell] = 0
  straight.push(cell, 0)
  for (;;) {
    const a = straight.first(), b = diagonal.first()
    const d = Math.min(a, b)
    if (d === Infinity) break
    const c = a <= b ? straight.pop() : diagonal.pop()
    if (d > fdist[c]) continue
    visit(c * NB.length, straightEnd[c], Math.fround(d + 1), straight)
    visit(straightEnd[c], edgeEnd[c], Math.fround(d + 1.4142), diagonal)
  }
  return fdist
}

export function createFlow() {
  const sources = []

  function buildFlow(targets) {
    sources.length = 0
    for (const t of targets) {
      const cell = nearestFree[cellOf(t.x, t.z)]
      fieldsByTarget[cell] ??= distancesTo(cell)
      sources.push(fieldsByTarget[cell])
    }
  }

  function distance(c) {
    let d = 1e9
    for (let i = 0; i < sources.length; i++) d = Math.min(d, sources[i][c])
    return d
  }

  function flowDir(x, z, out) {
    const c = cellOf(x, z)
    let best = -1
    let bd = freeCell[c] ? distance(c) : 1e9
    for (let i = c * NB.length; i < edgeEnd[c]; i++) {
      const n = edges[i]
      const d = distance(n)
      if (d < bd) {
        bd = d
        best = n
      }
    }
    if (best < 0 || bd >= 1e9) return false
    out.x = -HALF + ((best % GN) + 0.5) * CELL - x
    out.z = -HALF + (((best / GN) | 0) + 0.5) * CELL - z
    const l = Math.hypot(out.x, out.z) || 1
    out.x /= l
    out.z /= l
    return true
  }

  return { buildFlow, flowDir }
}
