import * as THREE from 'three'
import { J } from '../art/body.js'
import { makeZombie, zombieBodies } from '../art/zombie.js'
import { RISE, TYPES, clamp, riseOffset } from '../rules.js'
import { gibBurst, riseDust, splat } from './fx.js'
import { Ragdoll } from './ragdoll.js'
import { camera, rand, renderer, scene } from './stage.js'

const _a = new THREE.Vector3()
const _d = new THREE.Vector3()
const _run = new THREE.Vector3()
// Zombies whose killing shot hit the head.
export const headKills = new Set()
export const zViews = new Map()
const zPool = []
// 36 can be alive and a fast squad leaves about a dozen on the ground.
const POOL = 50
const FALL = 1.75
const GONE = 2.6

function makeZView() {
  const root = new THREE.Group()
  root.rotation.order = 'YXZ'
  const art = makeZombie()
  root.add(art)
  const { zombie } = art.userData
  return {
    root, art, zombie, rig: zombie.rig, shadow: zombie.shadow, doll: new Ragdoll(), animT: Math.random() * 10,
    type: '', close: true, dying: false, deathT: 0, bled: false, groaned: false, strike: -1, lx: NaN, lz: 0, vx: 0, vz: 0,
    // The last bullet, in the body's own space.
    blow: new THREE.Vector3(), at: new THREE.Vector3(), blowT: 9,
  }
}

function stand(v) {
  v.dying = v.bled = false
  v.deathT = 0
  v.rig.headScale = 1
  v.rig.mesh.boundingSphere.center.set(0, 0.95, 0)
  v.shadow.position.set(0, 0.015, 0)
  v.shadow.scale.setScalar(v.type === 'brute' ? 1.15 : 0.95)
  v.zombie.fresh = true
}

/** `id` picks the look, so everyone in a room sees the same zombie. */
export function acquireZView(type, id = (Math.random() * 997) | 0) {
  let v = zPool.pop()
  if (!v) for (const [old, w] of zViews) if (w.dying) {
    zViews.delete(old)
    headKills.delete(old)
    v = w
    break
  }
  v ||= makeZView()
  v.type = type
  v.groaned = false
  v.strike = -1
  v.lx = NaN
  v.vx = v.vz = 0
  v.blowT = 9
  v.close = true
  v.zombie.dress(type, id, (id * 0.618) % 1)
  stand(v)
  v.root.rotation.set(0, 0, 0)
  v.root.scale.setScalar(TYPES[type].scale)
  scene.add(v.root)
  return v
}
export function releaseZView(v) {
  scene.remove(v.root)
  zPool.push(v)
}

for (let i = 0; i < POOL; i++) zPool.push(makeZView())
{
  // Draw every body once, under the ground, so no wave waits for a mesh, a shader or a bone texture to reach the graphics card.
  for (const v of zPool) renderer.initTexture(v.rig.mesh.skeleton.boneTexture)
  const warm = new THREE.Group()
  warm.position.y = -60
  const { mesh } = zPool[0].rig
  const show = geometry => {
    const copy = mesh.clone()
    copy.geometry = geometry
    copy.customDepthMaterial = mesh.customDepthMaterial
    copy.frustumCulled = false
    warm.add(copy)
    return copy
  }
  for (const { near, far } of Object.values(zombieBodies()).flat()) show(near), show(far)
  // A teammate in the line of fire turns into this outline, which needs its own shader on a skinned body.
  const outline = show(mesh.geometry)
  outline.material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.17, depthWrite: false })
  outline.onAfterRender = () => scene.remove(warm)
  scene.add(warm)
}

// Turn a direction or offset in the yard into the body's own space.
function inward(v, out, x, y, z) {
  const s = v.root.scale.x, cos = Math.cos(v.root.rotation.y) / s, sin = Math.sin(v.root.rotation.y) / s
  return out.set(x * cos - z * sin, y / s, x * sin + z * cos)
}

/** React to a bullet travelling along `dir`. `shot` says where it landed and whether that was the head. */
export function hitZombie(id, dir, shot) {
  const v = zViews.get(id)
  if (!v || v.dying) return
  const { position } = v.root
  inward(v, v.blow, dir.x, dir.y, dir.z).normalize()
  inward(v, v.at, shot.at.x - position.x, shot.at.y - position.y, shot.at.z - position.z)
  v.zombie.wound(v.at, v.blow, shot.head)
  v.blowT = 0
}

export function updateHorde(W, dt, groan) {
  for (const z of W.zombies.values()) {
    let v = zViews.get(z.id)
    if (!v) {
      v = acquireZView(z.type, z.id)
      zViews.set(z.id, v)
      if (z.st === 'rise') riseDust(z.rx, z.rz)
    }
    if (z.pdead && !v.dying) startDying(v, z.id)
    else if (!z.pdead && v.dying) stand(v)
    if (v.dying) continue
    const { root } = v
    const T = TYPES[z.type]
    if (Number.isNaN(v.lx)) {
      v.lx = z.rx
      v.lz = z.rz
    }
    const mx = z.rx - v.lx, mz = z.rz - v.lz
    v.lx = z.rx
    v.lz = z.rz
    if (dt > 0) {
      const k = 1 - Math.exp(-14 * dt)
      v.vx += (mx / dt - v.vx) * k
      v.vz += (mz / dt - v.vz) * k
    }
    const sunk = riseOffset(z)
    root.position.set(z.rx, sunk * T.scale, z.rz)
    root.rotation.y = z.ryaw
    v.blowT += dt
    v.strike = z.st !== 'atk' ? -1 : v.strike < 0 ? 0 : v.strike + dt
    v.zombie.pose(dt, Math.min(Math.hypot(mx, mz), 9 * dt) / T.scale, z.st === 'walk', v.strike, z.st === 'rise' ? clamp(z.t / RISE, 0, 1) : 1, -sunk, z.st)
    // In the air it leaves its shadow on the snow.
    v.shadow.position.y = 0.015 - Math.max(0, sunk)
    if (!v.groaned && z.st === 'rise') {
      v.groaned = true
      groan(z, T)
    }
  }
  for (const [id, v] of zViews) {
    if (!W.zombies.has(id) && !v.dying) startDying(v, id)
    const { root, rig } = v
    if (v.dying) {
      const s = root.scale.x
      v.deathT += dt
      if (v.deathT < FALL) v.doll.update(dt, root)
      else root.position.y -= dt * 0.42 * s
      const hips = rig.p[J.hips]
      v.shadow.position.set(hips.x, 0.015 - root.position.y / s, hips.z)
      v.shadow.scale.setScalar(1.35 * clamp((GONE - v.deathT) / (GONE - FALL), 0.01, 1))
      if (!v.bled && v.deathT > 0.5) {
        v.bled = true
        _a.copy(rig.p[J.chest])
        root.updateMatrixWorld()
        root.localToWorld(_a)
        splat(_a.x, _a.z, rand(0.9, 1.4) * s)
      }
      if (v.deathT > GONE) {
        releaseZView(v)
        zViews.delete(id)
        headKills.delete(id)
        continue
      }
    }
    rig.data[12] = Math.max(0, rig.data[12] - dt * 9)
    const d2 = (root.position.x - camera.position.x) ** 2 + (root.position.z - camera.position.z) ** 2
    if (v.close !== d2 < (v.close ? 256 : 196)) {
      v.close = !v.close
      rig.mesh.geometry = v.close ? v.zombie.body.near : v.zombie.body.far
    }
  }
}

function startDying(v, id) {
  const { root, rig, blow } = v
  const s = root.scale.x, heft = v.type === 'brute' ? 0.55 : 1
  v.dying = true
  v.deathT = 0
  // A teammate's kill arrives without its bullet.
  if (v.blowT > 0.4) {
    blow.set(rand(-0.6, 0.6), 0, -1).normalize().multiplyScalar(0.6)
    v.at.set(rand(-0.2, 0.2), 1.3, 0.1)
  }
  const head = headKills.has(id)
  blow.multiplyScalar((head ? 2.1 : 2.7) * heft)
  blow.y = Math.max(0, blow.y * 0.4) + 0.3
  inward(v, _run, v.vx, 0, v.vz)
  _d.copy(v.at)
  v.doll.start(rig, _run.multiplyScalar(0.85), blow, _d, -root.position.y / s, v.type === 'brute' ? 1.6 : 1)
  if (head) {
    _a.copy(rig.p[J.head])
    _a.y += 0.09
    root.updateMatrixWorld()
    root.localToWorld(_a)
    rig.headScale = 0.001
    gibBurst(_a.x, _a.y, _a.z)
  }
}
