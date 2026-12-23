import { BLINK, DROPS } from '../parts/drops.js'
import { crateModel, particle } from '../view/fx.js'
import { rand, scene } from '../view/stage.js'
import { drops as SOUNDS } from '../feature-sounds.js'

const views = new Map()
const bars = []

export const events = {
  drop(g, ev, mine) {
    const drop = DROPS[ev.kind]
    if (!drop) return
    g.banner(drop.name, drop.line(+ev.cash || 0))
    g.sfx['drop-' + ev.kind]()
    if (!mine) g.feed(`${ev.name} GRABBED ${drop.name}`, 'team')
    // Sparks where each of them stood.
    for (const id of ev.ids ?? []) {
      const z = g.W.zombies.get(id)
      for (let i = 0; z && i < 5; i++) particle(z.rx, rand(0.6, 1.7), z.rz, rand(-2, 2), rand(1, 4), rand(-2, 2), rand(0.3, 0.6), 1, 0.62, 0.25, 6)
    }
  },
}

export const sounds = SOUNDS

export function hud(g) {
  const { W } = g
  for (const d of W.drops?.values() ?? []) {
    g.marker('drop' + d.id, `drop ${d.kind}`, `<div class="ic"></div><span>${DROPS[d.kind].name} · ${Math.ceil(d.t)}s</span>`, d.x, 1.75, d.z, true)
  }
  if (!bars.length) {
    for (const [field, kind] of [['live', 'mic'], ['prime', 'prime']]) {
      const el = document.createElement('div')
      el.className = `airtime mono ${kind}`
      el.innerHTML = `<span>${DROPS[kind].name}</span><i><s></s></i>`
      document.getElementById('ammo').before(el)
      bars.push({ el, text: el.querySelector('span'), fill: el.querySelector('s'), field, ...DROPS[kind] })
    }
  }
  for (const { el, text, fill, field, name, secs } of bars) {
    const left = W[field] || 0
    el.hidden = !(left > 0)
    el.classList.toggle('held', W.phase !== 'wave')
    g.setText(text, `${name} ${Math.ceil(left)}s`)
    g.setStyle(fill, 'width', `${Math.min(100, (left / secs) * 100).toFixed(1)}%`)
  }
}

export function view(g, dt) {
  const { W, clock } = g
  for (const d of W.drops?.values() ?? []) {
    let v = views.get(d.id)
    if (!v) {
      v = crateModel(d.kind, true)
      v.root.position.set(d.x, 0, d.z)
      scene.add(v.root)
      views.set(d.id, v)
    }
    v.box.position.y = 0.7 + Math.sin(clock * 2.6 + d.id) * 0.06
    v.box.rotation.y += dt * 1.6
    const going = W.phase === 'wave' && d.t < BLINK
    v.root.visible = !going || (d.t * (d.t < 2 ? 5 : 2.5)) % 1 > 0.35
  }
  for (const [id, v] of views) if (!W.drops?.has(id)) remove(id, v)
}

function remove(id, v) {
  scene.remove(v.root)
  views.delete(id)
}

export function reset() {
  for (const [id, v] of views) remove(id, v)
}

export const warm = () => Object.keys(DROPS).map(kind => crateModel(kind, true).root)
