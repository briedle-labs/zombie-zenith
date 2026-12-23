import { TYPES, UPGRADES, WEAPONS, r2 } from './rules.js'
import { newPlayer } from './combat.js'
import * as PARTS from './parts/index.js'

/** Raise this when two builds could no longer read each other's messages. The host and the guest both check it. */
export const PROTOCOL = 3

const CALLSIGNS = ['KESTREL', 'ECHO', 'VOLT', 'RAVEN', 'DELTA', 'MOTH', 'LYNX', 'ONYX', 'SABLE', 'TALON']
export const randomName = () => CALLSIGNS[(Math.random() * CALLSIGNS.length) | 0]
export const cleanName = s => String(s || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10) || randomName()

const PSTATES = ['up', 'down', 'dead']
const ST_IDS = ['rise', 'walk', 'atk', 'idle', 'coil', 'leap', 'land']
const TYPE_IDS = Object.keys(TYPES)

const flag = [v => (v ? 1 : 0), v => v === 1]
const count = [v => Math.round(v || 0)]
/** Some of these reach the page as HTML, so a guest turns whatever arrives into a number. */
const number = v => +v || 0
/** What a guest learns about each player, as field: [short name, send, receive]. Fields without a `receive` are numbers. */
const PLAYER = {
  slot: ['s', undefined, v => v | 0],
  x: ['x', r2],
  z: ['z', r2],
  yaw: ['y', r2],
  hp: ['h', ...count],
  state: ['st', v => PSTATES.indexOf(v), v => PSTATES[v] || 'up'],
  score: ['sc'],
  cash: ['c'],
  kills: ['k', ...count],
  heads: ['hd', ...count],
  rescues: ['rs', ...count],
  clears: ['cl', ...count],
  shots: ['sf', ...count],
  hits: ['sg', ...count],
  downs: ['dn', ...count],
  damageTaken: ['dt', ...count],
  sharing: ['sh', ...flag],
  ready: ['rd', ...flag],
  up: ['u', undefined, (v, p) => (Array.isArray(v) && v.length === UPGRADES.length ? v.map(number) : p.up)],
  windBought: ['wb', ...flag],
  winds: ['wn', ...count],
  amp: ['am', ...count],
  gun: ['gn', ...count, v => (WEAPONS[v] ? +v : 0)],
  held: ['hl', ...count, v => (WEAPONS[v] ? +v : 0)],
  oc: ['oc', r2],
  revive: ['rv', r2],
  bleed: ['bl', r2],
  inv: ['iv', v => (v > 0 ? 1 : 0)],
  firing: ['f', ...flag],
}
/** Whole-fight fields that a guest copies as they are. */
const WORLD = { run: 'run', phase: 'ph', wave: 'w', left: 'l', mode: 'm', lab: 'lab', won: 'won', report: 'report' }

export function pack(W) {
  const s = { t: 'snap', tm: r2(W.timer), time: r2(W.time), z: [], p: [], x: {} }
  for (const [field, key] of Object.entries(WORLD)) s[key] = W[field]
  for (const e of W.zombies.values()) s.z.push([e.id, r2(e.x), r2(e.z), r2(e.yaw), Math.max(0, Math.round(e.hp)), TYPE_IDS.indexOf(e.type), ST_IDS.indexOf(e.st), r2(e.t)])
  for (const p of W.players.values()) {
    const row = { i: p.id, n: p.name }
    for (const [field, [key, send]] of Object.entries(PLAYER)) row[key] = send ? send(p[field]) : p[field]
    s.p.push(row)
  }
  for (const [name, part] of Object.entries(PARTS)) {
    const value = part.pack?.(W)
    if (value !== undefined) s.x[name] = value
  }
  return s
}

/** Bring a guest's copy of the fight up to date. Things that stay keep their smoothed positions. */
export function unpack(W, s) {
  for (const [field, key] of Object.entries(WORLD)) W[field] = s[key]
  Object.assign(W, { timer: s.tm, time: s.time, wave: number(s.w), left: number(s.l), lab: s.lab ?? null, won: s.won === true })
  const seen = new Set()
  for (const [id, x, z, yaw, hp, type, st, t] of s.z) {
    seen.add(id)
    let e = W.zombies.get(id)
    if (!e) {
      e = { id, type: TYPE_IDS[type] || 'walker', rx: x, rz: z, ryaw: yaw, t, pdmg: 0, pdmgT: 0, pdead: 0 }
      W.zombies.set(id, e)
    }
    if (e.hp > hp) e.pdmg = Math.max(0, e.pdmg - (e.hp - hp))
    const was = e.st
    Object.assign(e, { x, z, yaw, hp, st: ST_IDS[st] || 'walk' })
    if (e.st !== was || Math.abs(e.t - t) > 0.25) e.t = t
  }
  for (const id of W.zombies.keys()) if (!seen.has(id)) W.zombies.delete(id)
  seen.clear()
  for (const row of s.p) {
    seen.add(row.i)
    let p = W.players.get(row.i)
    if (!p) {
      p = newPlayer(row.i, cleanName(row.n), row.s)
      Object.assign(p, { rx: row.x, rz: row.z, ryaw: row.y })
      W.players.set(row.i, p)
    }
    if (row.n !== p.name) p.name = cleanName(row.n)
    for (const [field, [key, , receive]] of Object.entries(PLAYER)) p[field] = (receive ?? number)(row[key], p)
  }
  for (const id of W.players.keys()) if (!seen.has(id)) W.players.delete(id)
  for (const [name, part] of Object.entries(PARTS)) part.unpack?.(W, s.x[name])
}
