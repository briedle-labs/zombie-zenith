import * as THREE from 'three'
import { mergeAndDisposeParts, pushBevelBox, pushBox, pushCyl } from '../art/kit.js'
import { MAST, amplifyCost, level, mastLive } from '../parts/mast.js'
import { damp } from '../rules.js'
import { scene } from '../view/stage.js'
import { mast as SOUNDS } from '../feature-sounds.js'

let announced = false
let humming = false
let tag = null

export const events = {
  amp(g, ev, mine) {
    g.feed(`${ev.name} AMPLIFIED · ${level(ev.lvl)}`, mine ? 'pts' : 'team')
    g.sfx.mastClunk(g.spatial(MAST.x, MAST.z))
    if (mine) humming = false
  },
}

export const sounds = SOUNDS

const AMBER = '#ffb347'

/** A tuning dial, drawn as light on black so one colour can dim all of it. */
function dialFace() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 384
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const ctx = c.getContext('2d'), font = '800 74px "Barlow Condensed"'
  const draw = () => {
    ctx.fillStyle = '#1a100a'
    ctx.fillRect(0, 0, 512, 384)
    for (const [r, shade] of [[226, '#4a240c'], [170, '#6b3710'], [105, '#8f4c14']]) {
      ctx.fillStyle = shade
      ctx.beginPath()
      ctx.arc(256, 262, r, Math.PI, 0)
      ctx.fill()
    }
    ctx.strokeStyle = ctx.fillStyle = AMBER
    for (let i = 0; i <= 20; i++) {
      const a = Math.PI * (1.12 + 0.76 * (i / 20)), long = i % 5 ? 20 : 44
      ctx.strokeStyle = i > 15 ? '#ff5a2c' : AMBER
      ctx.lineWidth = i % 5 ? 5 : 10
      ctx.beginPath()
      ctx.moveTo(256 + Math.cos(a) * 214, 262 + Math.sin(a) * 214)
      ctx.lineTo(256 + Math.cos(a) * (214 - long), 262 + Math.sin(a) * (214 - long))
      ctx.stroke()
    }
    ctx.font = font + ', sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('AMPLIFY', 256, 358)
    tex.needsUpdate = true
  }
  draw()
  document.fonts.load(font).then(draw, () => {})
  return tex
}

/** The cabinet that sells it: dead until wave 5 is clear, on standby after that, and bright once you can pay. */
const cabinet = (() => {
  const root = new THREE.Group(), steel = [], lit = []
  pushBevelBox(steel, 0.96, 1.5, 0.4, 0.03, 0x4b5768, 0, 0.93, 0)
  pushBox(steel, 1.04, 0.05, 0.5, 0x2b303a, 0, 1.7, 0.02)
  for (const s of [-1, 1]) {
    pushBox(steel, 0.08, 0.2, 0.36, 0x2b303a, s * 0.38, 0.1, 0)
    pushCyl(steel, 0.055, 0.055, 0.05, 12, 0x15171d, s * 0.26, 0.62, 0.215, Math.PI * 0.5, 0, 0)
    pushBox(steel, 0.03, 0.05, 0.02, 0xd9d2c2, s * 0.26, 0.64, 0.245)
  }
  pushBox(steel, 0.88, 0.68, 0.03, 0x15171d, 0, 1.24, 0.2)
  for (let i = 0; i < 4; i++) pushBox(steel, 0.6, 0.025, 0.02, 0x2b303a, 0, 0.3 + i * 0.06, 0.205)
  pushCyl(lit, 0.06, 0.07, 0.13, 10, 0xffa53a, 0, 1.79, 0)
  root.add(new THREE.Mesh(mergeAndDisposeParts(steel), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 })))
  const lamp = new THREE.Mesh(mergeAndDisposeParts(lit), new THREE.MeshBasicMaterial({ vertexColors: true }))
  const dial = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.6), new THREE.MeshBasicMaterial({ map: dialFace() }))
  dial.position.set(0, 1.24, 0.217)
  const needle = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 0.3).translate(0, 0.15, 0), new THREE.MeshBasicMaterial({ color: 0xfff1d0 }))
  needle.position.set(0, 1.13, 0.222)
  root.add(lamp, dial, needle)
  root.position.set(6.75, 0, -17.85)
  root.rotation.y = -0.22
  scene.add(root)
  return { root, lamp, dial, needle, level: 0, swing: 0 }
})()

const canPay = ({ W, rec }) => mastLive(W) && rec?.state === 'up' && rec.cash >= amplifyCost(rec)

export function view(g, dt) {
  const { W, me, clock } = g, { root, lamp, dial, needle } = cabinet
  root.visible = !W.lab
  const paid = canPay(g), held = (+W.mast?.[me.id] || 0) / 2
  cabinet.level = damp(cabinet.level, !mastLive(W) ? 0 : paid ? 1 : 0.22, 5, dt)
  cabinet.swing = damp(cabinet.swing, paid ? 0.25 + 0.75 * held + 0.03 * Math.sin(clock * 9) : 0, 7, dt)
  dial.material.color.setScalar(0.05 + 1.15 * cabinet.level)
  needle.material.color.setRGB(1, 0.88, 0.63).multiplyScalar(0.12 + cabinet.level)
  lamp.material.color.setScalar(0.08 + (paid ? 1.1 + 0.4 * Math.sin(clock * 4) : 0.1 * cabinet.level))
  needle.rotation.z = 1.15 - 2.3 * cabinet.swing
}

export function hud(g) {
  const { W, me, rec } = g
  const live = mastLive(W)
  if (live && !announced) g.banner('THE MAST IS LIVE', 'HOLD E UNDER THE TOWER')
  announced = live

  if (!tag) {
    tag = document.createElement('div')
    tag.className = 'weapon amp mono'
    document.getElementById('weapon').after(tag)
  }
  tag.hidden = !rec?.amp
  g.setText(tag, rec?.amp ? 'AMP ' + level(rec.amp) : '')

  const paid = canPay(g)
  const charging = paid && me.using === MAST.id && W.phase !== 'over'
  if (charging && !humming) g.sfx.mastHum(g.spatial(MAST.x, MAST.z), 2 - (+W.mast?.[me.id] || 0))
  else if (humming && !charging) g.sfx.mastHush()
  humming = charging

  const d = Math.hypot(MAST.x - me.x, MAST.z - me.z)
  if (paid && W.phase === 'break' && d > MAST.reach) {
    g.marker('mast', 'uplink', `<div class="ic"></div><span>MAST · ${Math.round(d)}m</span>`, MAST.x, 2.4, MAST.z, true)
  }
}

export function reset(g) {
  announced = false
  if (humming) g.sfx.mastHush()
  humming = false
}
