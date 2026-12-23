import * as THREE from 'three'
import { pushOut } from '../arena.js'
import { J } from '../art/body.js'

// Hips, shoulders, head, elbows, hands, knees, feet. Pairs are [-x side, +x side].
const JOINT = [...J.thigh, ...J.arm, J.head, ...J.fore, ...J.hand, ...J.shin, ...J.foot]
const N = JOINT.length
const HEAD = 4
const GIRTH = [0.1, 0.1, 0.1, 0.1, 0.1, 0.05, 0.05, 0.035, 0.035, 0.06, 0.06, 0.055, 0.055]
// [point, point, shortest, longest] as shares of the standing distance. The trunk gives a little, limbs fold and joints stay apart.
const TIES = [
  [0, 1, 1, 1], [2, 3, 1, 1], [0, 2, 0.84, 1], [1, 3, 0.84, 1], [0, 3, 0.88, 1], [1, 2, 0.88, 1],
  [4, 2, 0.88, 1], [4, 3, 0.88, 1], [4, 0, 0.84, 1], [4, 1, 0.84, 1],
  [2, 5, 1, 1], [5, 7, 1, 1], [3, 6, 1, 1], [6, 8, 1, 1], [0, 9, 1, 1], [9, 11, 1, 1], [1, 10, 1, 1], [10, 12, 1, 1],
  [2, 7, 0.45, 1], [3, 8, 0.45, 1], [0, 11, 0.45, 1], [1, 12, 0.45, 1], [9, 10, 0.8, 9], [11, 12, 0.7, 9], [5, 6, 0.8, 9], [5, 1, 0.6, 9], [6, 0, 0.6, 9],
]
const SKULL = new THREE.Vector3(0, 0.09, 0.025)
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _up = new THREE.Vector3()
const _x = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _hinge = new THREE.Vector3()

const _spot = { x: 0, z: 0 }

/** A body with no one inside: points joined by ties, falling in the zombie's own space until it comes to rest. */
export class Ragdoll {
  constructor() {
    this.now = Array.from({ length: N }, () => new THREE.Vector3())
    this.was = Array.from({ length: N }, () => new THREE.Vector3())
    this.span = new Float32Array(TIES.length)
    this.stuck = new Uint8Array(N)
  }

  /**
   * Let go of a posed body. `run` is its velocity, `blow` the bullet's push and `at` where that landed, all in the body's space.
   * `ground` is the height of the snow, which is above the feet while a zombie is still climbing out.
   */
  start(rig, run, blow, at, ground, girth) {
    this.rig = rig
    this.ground = ground
    this.girth = girth
    this.age = 0
    this.step = 1 / 90
    this.way = at.x < 0 ? -1 : 1
    const { now, was, span, stuck } = this
    for (let i = 0; i < N; i++) {
      now[i].copy(i === HEAD ? _a.copy(SKULL).applyQuaternion(rig.q[J.head]).add(rig.p[J.head]) : rig.p[JOINT[i]])
      stuck[i] = now[i].y < ground - 0.12 ? 1 : 0
      const near = Math.exp(-now[i].distanceToSquared(at) / 0.09)
      const push = 0.3 + near
      // Knees fold first, or a body standing straight balances like a post.
      const buckle = i === 9 || i === 10 ? 1.5 : 0
      was[i].set(run.x + blow.x * push, blow.y * push - (i < 5 ? 0.5 : 0), run.z + blow.z * push + buckle).multiplyScalar(-this.step).add(now[i])
    }
    for (let k = 0; k < TIES.length; k++) {
      const [i, j] = TIES[k]
      this.place(_a, i)
      this.place(_b, j)
      span[k] = _a.distanceTo(_b)
    }
  }

  place(out, i) {
    out.copy(this.rig.rest[JOINT[i]])
    if (i === HEAD) out.add(SKULL)
  }

  /** `root` places the body in the yard, so it slumps against crates instead of falling through them. */
  update(dt, root) {
    const { now, was, span, stuck, ground, girth } = this
    this.age += dt
    const steps = Math.max(1, Math.ceil(dt / 0.0125))
    const h = dt / steps
    if (h <= 0) return
    const gravity = 12.5 * h * h
    for (let s = 0; s < steps; s++) {
      const keep = (h / this.step) * 0.994
      this.step = h
      for (let i = 0; i < N; i++) {
        if (stuck[i]) continue
        const p = now[i], o = was[i]
        const vx = (p.x - o.x) * keep, vy = (p.y - o.y) * keep, vz = (p.z - o.z) * keep
        o.copy(p)
        p.set(p.x + vx, p.y + vy - gravity, p.z + vz)
      }
      for (let pass = 0; pass < 5; pass++) {
        for (let k = 0; k < TIES.length; k++) {
          const [i, j, low, high] = TIES[k]
          const a = now[i], b = now[j]
          _a.subVectors(b, a)
          const d = _a.length() || 1e-4
          const want = Math.min(span[k] * high, Math.max(span[k] * low, d))
          if (want === d) continue
          _a.multiplyScalar(((d - want) / d) * (stuck[i] || stuck[j] ? 1 : 0.5))
          if (!stuck[i]) a.add(_a)
          if (!stuck[j]) b.sub(_a)
        }
        this.fold(0, 9, 11, 1)
        this.fold(1, 10, 12, 1)
        this.fold(2, 5, 7, -1)
        this.fold(3, 6, 8, -1)
        for (let i = 0; i < N; i++) {
          const floor = ground + GIRTH[i] * girth
          if (stuck[i] || now[i].y >= floor) continue
          now[i].y = floor
          was[i].y = floor
          was[i].x += (now[i].x - was[i].x) * 0.12
          was[i].z += (now[i].z - was[i].z) * 0.12
        }
      }
    }
    const { x, z } = root.position, scale = root.scale.x
    const cos = Math.cos(root.rotation.y) * scale, sin = Math.sin(root.rotation.y) * scale
    for (let i = 0; i < N; i++) {
      const p = now[i]
      const wx = _spot.x = x + p.x * cos + p.z * sin, wz = _spot.z = z + p.z * cos - p.x * sin
      pushOut(_spot, 0.1)
      const dx = (_spot.x - wx) / (scale * scale), dz = (_spot.z - wz) / (scale * scale)
      if (dx || dz) {
        p.x += dx * cos - dz * sin
        p.z += dz * cos + dx * sin
      }
    }
    this.pull()
  }

  /** Knees and elbows only bend their own way. */
  fold(top, mid, end, way) {
    const { now } = this
    _x.subVectors(now[1], now[0])
    _up.addVectors(now[2], now[3]).sub(now[0]).sub(now[1])
    _fwd.crossVectors(_x, _up).normalize().multiplyScalar(way)
    _a.addVectors(now[top], now[end]).multiplyScalar(0.5)
    const off = _b.subVectors(now[mid], _a).dot(_fwd)
    if (off < 0 && !this.stuck[mid]) now[mid].addScaledVector(_fwd, -off * 0.6)
  }

  /** Dress the points in the skinned body. */
  pull() {
    const { rig, now } = this
    const { p, q, rest } = rig
    _up.addVectors(now[2], now[3]).sub(now[0]).sub(now[1]).multiplyScalar(-1)
    rig.aim(J.hips, _up, _x.subVectors(now[1], now[0]))
    rig.aim(J.chest, _up, _x.subVectors(now[3], now[2]))
    this.seat(J.hips, now[0], now[1], J.thigh)
    this.seat(J.chest, now[2], now[3], J.arm)
    q[J.spine].slerpQuaternions(q[J.hips], q[J.chest], 0.5)
    _a.subVectors(rest[J.spine], rest[J.hips]).applyQuaternion(q[J.hips]).add(p[J.hips])
    p[J.spine].subVectors(rest[J.spine], rest[J.chest]).applyQuaternion(q[J.chest]).add(p[J.chest]).lerp(_a, 0.5)
    rig.attach(J.neck, J.chest)
    _x.set(1, 0, 0).applyQuaternion(q[J.chest])
    rig.aim(J.neck, _a.subVectors(p[J.neck], now[HEAD]), _x)
    const limp = Math.min(1, this.age * 3)
    rig.attach(J.head, J.neck, 0.18 * limp, 0.5 * limp * this.way, 0)
    rig.attach(J.jaw, J.head, 0.55)
    _fwd.set(0, 0, 1).applyQuaternion(q[J.hips])
    const prone = Math.max(0, -_fwd.y)
    for (let i = 0; i < 2; i++) {
      this.limb(J.arm[i], 2 + i, 5 + i, 7 + i, -1, J.chest)
      this.limb(J.thigh[i], i, 9 + i, 11 + i, 1, J.hips)
      rig.turn(J.hand[i], -0.35 * limp)
      rig.turn(J.foot[i], (0.45 + prone * 0.8) * limp, (i ? 0.45 : -0.45) * limp)
    }
    rig.mesh.boundingSphere.center.copy(p[J.spine])
    rig.write()
  }

  seat(joint, a, b, pair) {
    const { p, q, rest } = this.rig
    p[joint].addVectors(rest[pair[0]], rest[pair[1]]).multiplyScalar(-0.5).add(rest[joint]).applyQuaternion(q[joint])
    p[joint].addScaledVector(a, 0.5).addScaledVector(b, 0.5)
  }

  limb(joint, top, mid, end, bend, from) {
    const { rig, now } = this
    rig.p[joint].copy(now[top])
    rig.p[joint + 1].copy(now[mid])
    rig.p[joint + 2].copy(now[end])
    _a.subVectors(now[end], now[top]).normalize()
    _b.subVectors(now[mid], now[top])
    _b.addScaledVector(_a, -_b.dot(_a))
    // A straight limb has no hinge of its own, so it borrows the trunk's.
    _hinge.set(0.04, 0, 0).applyQuaternion(rig.q[from]).addScaledVector(_b.cross(_a), bend)
    rig.bones(joint, _hinge)
  }
}
