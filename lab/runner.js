import { createCombat, newPlayer, newWorld } from '../combat.js'
import { decodeSetup, setup } from '../lab.js'
import * as PARTS from '../parts/index.js'
import { arm, createBody, nearestSpot, refit, stepBody, syncBody } from '../operator.js'
import { makeAgent, seats } from './agents.js'
import { TICK, runcard, scorecard } from './result.js'

const buttons = new Set(['fire', 'aim', 'reload', 'revive', 'sprint', 'swap'])

function controls(value, slot, tick) {
  const invalid = field => { throw new Error(`Player ${slot + 1}, tick ${tick}: invalid ${field}`) }
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) invalid('action, expected a plain object')
  for (const key of Object.keys(value)) {
    const v = value[key]
    if (buttons.has(key)) {
      if (typeof v !== 'boolean') invalid(key)
    } else if (key === 'buy') {
      if (!Number.isInteger(v) || v < 0 || v > 5) invalid(key)
    } else if (key === 'act') {
      if (!Array.isArray(v) || typeof v[0] !== 'string') invalid(key)
    } else if (key === 'forward' || key === 'strafe') {
      if (!Number.isFinite(v) || Math.abs(v) > 1) invalid(key)
    } else if (key === 'yaw' || key === 'pitch') {
      if (!Number.isFinite(v)) invalid(key)
    } else invalid(key)
  }
  return value
}

function observe(world, body, tick, without) {
  const p = world.players.get(body.id)
  const { id, slot, hp, state, up, cash, oc, windBought, winds } = p
  const { x, z, yaw, pitch, eye, mag, reload, kick, ads, gun, held, spare, reserve } = body
  const allies = [], enemies = [], crates = []
  for (const a of world.players.values()) {
    if (a !== p) allies.push({ id: a.id, slot: a.slot, x: a.x, z: a.z, hp: a.hp, state: a.state, bleed: a.bleed })
  }
  for (const e of world.zombies.values()) {
    enemies.push({ id: e.id, type: e.type, x: e.x, z: e.z, yaw: e.yaw, hp: e.hp, st: e.st, t: e.t })
  }
  for (const c of world.crates.values()) crates.push({ ...c })
  return {
    tick, time: tick * TICK, phase: world.phase, wave: world.lab?.wave ?? world.wave, left: world.left,
    me: { id, slot, x, z, yaw, pitch, eye, hp, state, up: up.slice(), windBought, winds, cash, oc, mag, reload, kick, ads, gun, held, spare, reserve },
    allies, enemies, crates, zone: world.zone && { ...world.zone },
    spot: nearestSpot(world, p, body),
    errands: Object.entries(PARTS).flatMap(([name, part]) => (without.includes(name) ? [] : part.errands?.(world, p) ?? [])),
  }
}

export function start(input = {}, options = {}) {
  const lab = typeof input === 'string' ? decodeSetup(input) : setup(input)
  const {
    agents, profile = 'steady', players = agents?.length ?? (Array.isArray(profile) ? profile.length : 1), maxTicks = 60 * 60 * 15,
  } = options
  if (!Number.isInteger(players) || players < 1 || players > 4) throw new RangeError('Choose 1 to 4 players')
  if (!Number.isSafeInteger(maxTicks) || maxTicks < 1) throw new RangeError('Choose a positive integer maxTicks')
  if (agents !== undefined && (!Array.isArray(agents) || agents.length !== players || agents.some(f => typeof f !== 'function'))) {
    throw new Error('Supply one agent function per player')
  }
  return simulate(newWorld(lab.mode, lab), { ...options, players, profile, maxTicks, seed: lab.seed, card: scorecard })
}

/**
 * Play Survival or Uplink from wave 1 until the squad falls or clears `waves`. The seed fixes the encounters.
 * `drops: false` and `lockers: false` leave that part out, so `balance.js` can measure what it is worth.
 */
export function startRun({ seed = 0, mode = 'survival', waves = 30, drops = true, lockers = true, ...options } = {}) {
  const { agents, profile = 'steady', players = agents?.length ?? (Array.isArray(profile) ? profile.length : 1), maxTicks = 60 * 60 * 60 } = options
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Choose a seed from 0 to 4294967295')
  if (mode !== 'survival' && mode !== 'uplink') throw new Error('Choose survival or uplink')
  if (!Number.isInteger(waves) || waves < 1 || waves > 50) throw new RangeError('Choose 1 to 50 waves')
  if (!Number.isInteger(players) || players < 1 || players > 4) throw new RangeError('Choose 1 to 4 players')
  const bought = []
  const world = newWorld(mode)
  const without = [...(drops ? [] : ['drops']), ...(lockers ? [] : ['lockers'])]
  return simulate(world, {
    ...options, players, profile, maxTicks, seed, without,
    finished: () => world.wave === waves && world.phase === 'break',
    emit(ev) {
      if (ev.k === 'buy') bought.push({ wave: world.wave, slot: ev.p - 1, item: ev.u, level: ev.lvl })
      options.emit?.(ev)
    },
    card: (w, ticks, money) => ({ ...runcard(w, ticks, seed), ...money, bought }),
  })
}

export function playRun(options) {
  const game = startRun(options)
  while (!game.done) game.step()
  return game.result()
}

function simulate(world, { agents, players, profile, maxTicks, seed, emit, onFire, card, without = [], finished = () => false }) {
  function event(ev) {
    if (ev.k === 'buy') {
      const p = world.players.get(ev.p)
      refit(bodies[p.slot], p.up)
    } else if (ev.k === 'gun') {
      const p = world.players.get(ev.p)
      arm(bodies[p.slot], p.up, ev.gun)
    } else if (ev.k === 'respawn') {
      for (const p of squad) {
        if (ev.spawns[p.id]) refit(bodies[p.slot], p.up, ev.spawns[p.id])
      }
    }
    emit?.(ev)
  }
  const combat = createCombat(world, { emit: event, seed, without })
  const squad = Array.from({ length: players }, (_, slot) => newPlayer(slot + 1, `BOT-0${slot + 1}`, slot))
  for (const p of squad) world.players.set(p.id, p)
  combat.begin()
  const bodies = squad.map(p => createBody(p, seed))
  const purses = squad.map(p => p.cash)
  const crew = seats(profile, players)
  const policies = agents ?? squad.map(p => makeAgent(crew[p.slot], seed, p.slot))
  let tick = 0, earned = 0, firstDown = null
  const done = () => tick >= maxTicks || world.phase === 'over' || finished()
  const view = slot => observe(world, bodies[slot], tick, without)

  function step(inputs) {
    if (done()) return
    if (inputs !== undefined && (!Array.isArray(inputs) || inputs.length !== players)) {
      throw new Error('Supply one action per player')
    }
    const actions = squad.map((_, i) => {
      const a = inputs ? inputs[i] : policies[i](view(i))
      return inputs || agents ? controls(a, i, tick) : a
    })
    for (const p of squad) {
      const body = bodies[p.slot]
      const input = actions[p.slot]
      if (input.buy !== undefined) combat.buyUpgrade(p, input.buy)
      if (input.act) combat.act(p, ...input.act)
      const event = stepBody(world, body, input, TICK)
      syncBody(p, body)
      p.shots = body.shots
      p.hits = body.hits
      if (event.shot || event.reload) onFire?.(p, body, event)
      if (event.shot) {
        for (const h of event.shot.hits) combat.damageZombie(h.zombie.id, h.dmg, h.head, p.id, h.stun)
      }
    }
    combat.stepWorld(TICK)
    for (const [i, p] of squad.entries()) {
      earned += Math.max(0, p.cash - purses[i])
      purses[i] = p.cash
      if (p.downs) firstDown ??= world.wave
    }
    tick++
  }
  return {
    world, bodies, step, observe: view,
    get tick() { return tick },
    get done() { return done() },
    result() {
      if (!done()) throw new Error('Finish the attempt before reading the scorecard')
      return card(world, tick, { earned, unspent: squad.reduce((sum, p) => sum + p.cash, 0), firstDown })
    },
  }
}

export function run(input, options) {
  const fight = start(input, options)
  while (!fight.done) fight.step()
  return fight.result()
}
