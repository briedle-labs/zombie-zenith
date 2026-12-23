import * as THREE from 'three'
import { blocks } from '../arena.js'
import { mergeAndDisposeParts, pushBox, pushCyl } from '../art/kit.js'
import { arm } from '../operator.js'
import { LOCKERS, ammoCost, lockersLit } from '../parts/lockers.js'
import { NO_UP, WEAPONS } from '../rules.js'
import { scene } from '../view/stage.js'
import { lockers as SOUNDS } from '../feature-sounds.js'

let announced = false
let inHand = 0
let refused = ''
let wheelAt = 0

const swap = g => { g.me.swapRequested = true }

export const keys = [
  { code: 'KeyQ', cap: 'Q', does: 'swap gun', press: swap },
  {
    code: 'Wheel', does: 'swap gun',
    // One flick of a wheel or trackpad arrives as many events.
    press(g) {
      const now = performance.now(), flick = now - wheelAt > 160
      wheelAt = now
      if (flick) swap(g)
    },
  },
]

export const events = {
  gun(g, ev, mine) {
    const G = WEAPONS[ev.gun], at = LOCKERS.find(l => l.gun === ev.gun)
    if (!at) return
    g.sfx.locker(g.spatial(at.x, at.z))
    if (!mine) {
      if (!ev.ammo) g.feed(`${ev.name} BOUGHT ${G.name}`, 'team')
      return
    }
    // The next snapshot is up to a twentieth of a second away, and an older one would take the gun back.
    if (g.rec) g.rec.gun = ev.gun
    arm(g.me, g.rec?.up ?? NO_UP, ev.gun)
    g.feed(ev.ammo ? `${G.ammo} FULL` : `${G.name} · Q SWAPS`, 'pts')
  },
}

export const sounds = SOUNDS

export function hud(g) {
  const { W, me, rec } = g
  const lit = lockersLit(W)
  if (lit && !announced) g.banner('GUNS FOR SALE', 'TWO LIT SIGNS · HOLD E TO BUY')
  announced = lit

  if (me.held !== inHand) g.sfx.gunSwap(me.held)
  inHand = me.held

  const at = lit && rec ? LOCKERS.find(l => l.id === me.using) : null
  const cost = gun => (rec.gun === gun ? ammoCost(W) : WEAPONS[gun].cost)
  if (at && rec.cash < cost(at.gun) && refused !== at.id) g.sfx.deny()
  refused = at ? at.id : ''

  // Point the way to what this player is shopping for, in the break only.
  if (!lit || W.phase !== 'break' || rec?.state !== 'up') return
  for (const { id, gun, x, z } of LOCKERS) {
    const wants = rec.gun ? rec.gun === gun && me.reserve < WEAPONS[gun].reserve / 3 : true
    const d = Math.hypot(x - me.x, z - me.z)
    if (wants && rec.cash >= cost(gun) && d > 3) {
      g.marker('locker' + gun, 'uplink', `<div class="ic"></div><span>${rec.gun ? WEAPONS[gun].ammo : WEAPONS[gun].name} · ${Math.round(d)}m</span>`, x, 2.9, z, true)
    }
  }
}

const SHAPES = {
  squelch: [
    [[20, 74], [90, 56], [128, 56], [148, 44], [236, 44], [240, 52], [470, 52], [470, 63], [240, 63], [240, 82], [160, 82], [150, 116], [126, 116], [132, 84], [98, 80], [22, 112]],
    [[240, 68], [430, 68], [430, 78], [240, 78]],
    [[282, 64], [362, 64], [366, 92], [278, 92]],
  ],
  longwave: [
    [[14, 80], [84, 60], [122, 60], [134, 52], [232, 52], [300, 58], [500, 61], [500, 68], [300, 76], [216, 78], [210, 108], [184, 108], [186, 82], [150, 82], [142, 116], [118, 116], [124, 86], [94, 82], [18, 114]],
    [[136, 24], [156, 20], [216, 20], [236, 24], [236, 42], [136, 42]],
    [[158, 40], [168, 40], [168, 54], [158, 54]],
    [[204, 40], [214, 40], [214, 54], [204, 54]],
    ...[340, 366, 392, 418, 444].map(x => [[x, 52], [x + 9, 52], [x + 9, 77], [x, 77]]),
  ],
}

/** A lamp box with the gun cut out of its face. */
function stencil(id, name) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 224
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const ctx = c.getContext('2d'), font = '800 58px "Barlow Condensed"'
  const draw = () => {
    ctx.fillStyle = '#15110f'
    ctx.fillRect(0, 0, 512, 224)
    ctx.strokeStyle = '#ff9a3c'
    ctx.lineWidth = 5
    ctx.strokeRect(9, 9, 494, 206)
    ctx.fillStyle = '#ffc06a'
    for (const shape of SHAPES[id]) {
      ctx.beginPath()
      for (const [x, y] of shape) ctx.lineTo(x * 0.92 + 20, y + 18)
      ctx.fill()
    }
    ctx.font = font + ', sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(name, 256, 200)
    tex.needsUpdate = true
  }
  draw()
  document.fonts.load(font).then(draw, () => {})
  return tex
}

const HIGH = 2.15
const signs = LOCKERS.map(({ id, gun, on }) => {
  const { x, z } = blocks.find(b => b.kind === on)
  const root = new THREE.Group()
  const steel = []
  pushBox(steel, 1.96, 0.9, 0.08, 0x2b303a)
  // The posts miss the wall below, so they go all the way down.
  for (const s of [-0.8, 0.8]) pushCyl(steel, 0.035, 0.035, HIGH, 8, 0x3b414d, s, -HIGH / 2, 0)
  const lamp = new THREE.MeshBasicMaterial({ map: stencil(id, WEAPONS[gun].name) })
  root.add(new THREE.Mesh(mergeAndDisposeParts(steel), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.3 })))
  for (const s of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.88, 0.82), lamp)
    face.position.z = s * 0.045
    face.rotation.y = s < 0 ? Math.PI : 0
    root.add(face)
  }
  root.position.set(x, HIGH, z)
  // Broadside to the middle of the yard, where it can be read from the far fence.
  root.rotation.y = Math.atan2(-x, -z)
  scene.add(root)
  return { root, lamp, level: 0 }
})

export function view(g, dt) {
  const lit = lockersLit(g.W)
  for (const [i, s] of signs.entries()) {
    s.root.visible = !g.W.lab
    s.level = lit ? Math.min(1, s.level + dt * 1.2) : 0
    // The tubes stutter as they warm up.
    const stutter = s.level > 0 && s.level < 1 && Math.sin((g.clock + i) * 47) < 0.5 - s.level ? 0.25 : 1
    s.lamp.color.setScalar(0.06 + 1.1 * (s.level > 0 ? stutter : 0))
  }
}

export function reset(g) {
  announced = false
  inHand = g.me?.held ?? 0
  refused = ''
  for (const s of signs) s.level = 0
}
