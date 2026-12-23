import test from 'node:test'
import assert from 'node:assert/strict'
import { EYE, MAG, NO_UP, REVIVE_REACH, ZONE_R, gunStats, wrap } from '../rules.js'
import { blocks, rayBoxes } from '../arena.js'
import { PROFILES, makeAgent } from './agents.js'

const DT = 1 / 60

function makeView(overrides = {}) {
  const me = {
    id: 1,
    slot: 0,
    x: 0,
    z: 6,
    yaw: 0,
    pitch: 0,
    eye: EYE,
    hp: 100,
    state: 'up',
    up: NO_UP,
    cash: 0,
    oc: 0,
    mag: MAG,
    reload: 0,
    kick: 0,
    ads: 0,
    ...overrides.me,
  }
  return {
    tick: 0,
    time: 0,
    phase: 'wave',
    wave: 5,
    left: (overrides.enemies || []).length,
    allies: [],
    enemies: [],
    crates: [],
    zone: null,
    ...overrides,
    me,
  }
}

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj
  Object.freeze(obj)
  for (const v of Object.values(obj)) deepFreeze(v)
  return obj
}

function stepSim(agent, startView, ticks, mutate) {
  const view = structuredClone(startView)
  const inputs = []
  for (let i = 0; i < ticks; i++) {
    view.tick = i
    view.time = i * DT
    if (mutate) mutate(view, i)
    const inp = agent(view)
    inputs.push(inp)
    view.me.yaw = inp.yaw
    view.me.pitch = inp.pitch
  }
  return inputs
}

function aimDir(yaw, pitch) {
  const cp = Math.cos(pitch)
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }
}

test('PROFILES exposes the presets and makeAgent validates inputs', () => {
  assert.deepEqual(Object.keys(PROFILES).sort(), ['casual', 'cautious', 'idle', 'marksman', 'medic', 'rookie', 'sharp', 'steady'])
  for (const name of ['casual', 'steady', 'sharp', 'idle']) {
    const p = PROFILES[name]
    assert.equal(Object.isFrozen(p), true)
    assert.equal(typeof p.reactionMs, 'number')
    assert.equal(typeof p.aimError, 'number')
    assert.equal(typeof p.movement, 'string')
    assert.equal(typeof makeAgent(name, 731, 0), 'function')
    assert.equal(typeof makeAgent(p, 731, 0), 'function')
  }
  assert.equal(typeof makeAgent({ reactionMs: 120, aimError: 2.0, movement: 'hold' }, 1, 0), 'function')
  assert.equal(typeof makeAgent({ reactionMs: 120, aimError: 2.0, movement: 'kite' }, 1, 0), 'function')
  assert.throws(() => makeAgent('godmode', 1, 0))
  assert.throws(() => makeAgent(null, 1, 0))
  assert.throws(() => makeAgent({ reactionMs: -1, aimError: 1, movement: 'kite' }, 1, 0))
  assert.throws(() => makeAgent({ reactionMs: 100, aimError: NaN, movement: 'kite' }, 1, 0))
  assert.throws(() => makeAgent({ reactionMs: 100, aimError: 1, movement: 'teleport' }, 1, 0))
})

test('idle stays idle, never buys, and no profile mutates frozen observations', () => {
  const view = deepFreeze(makeView({
    me: { x: 0, z: 6, yaw: 0.7, pitch: -0.1, hp: 40, cash: 5000, mag: 0 },
    allies: [{ id: 2, slot: 1, x: 0.5, z: 6, hp: 0, state: 'down', bleed: 10 }],
    enemies: [{ id: 9, type: 'runner', x: 0, z: 2, yaw: 0, hp: 60, st: 'walk', t: 1 }],
    crates: [{ id: 4, kind: 'med', x: 1, z: 5 }],
    zone: { x: 0, z: 0, charge: 0.2, hot: 0 },
  }))
  for (const name of ['idle', 'casual', 'steady', 'sharp']) {
    const bot = makeAgent(name, 731, 0)
    const inp = bot(view)
    assert.equal(inp.buy, undefined)
    assert.equal(typeof inp.fire, 'boolean')
    assert.equal(typeof inp.aim, 'boolean')
    assert.equal(typeof inp.sprint, 'boolean')
    assert.equal(typeof inp.reload, 'boolean')
    assert.equal(typeof inp.revive, 'boolean')
    if (name === 'idle') {
      assert.deepEqual(inp, {
        forward: 0,
        strafe: 0,
        yaw: 0.7,
        pitch: -0.1,
        fire: false,
        aim: false,
        sprint: false,
        reload: false,
        revive: false,
      })
    }
  }
  const deadBot = makeAgent('sharp', 731, 0)
  const deadInp = deadBot(makeView({
    me: { state: 'dead', yaw: 1.1, pitch: 0.2 },
    enemies: [{ id: 9, type: 'walker', x: 0, z: 0, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(deadInp.fire, false)
  assert.equal(deadInp.forward, 0)
  assert.equal(deadInp.strafe, 0)
  assert.equal(deadInp.yaw, 1.1)
})

test('same seed and slot are deterministic while different slots diverge independently', () => {
  const view = makeView({
    enemies: [{ id: 1, type: 'walker', x: 0, z: -4, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  })
  const runA = stepSim(makeAgent('steady', 731, 0), view, 90)
  const runB = stepSim(makeAgent('steady', 731, 0), view, 90)
  assert.deepEqual(runA, runB)

  const slots = [0, 1, 2, 3].map(slot => stepSim(makeAgent('steady', 731, slot), view, 90))
  const finalYaws = slots.map(seq => seq[seq.length - 1].yaw)
  assert.equal(new Set(finalYaws).size, 4)

  const diffSeed = stepSim(makeAgent('steady', 732, 0), view, 90)
  assert.notEqual(diffSeed[89].yaw, runA[89].yaw)
})

test('aiming math aligns with YXZ axes, turns smoothly through 180 degrees without spinning, and adapts when downed', () => {
  const cases = [
    ['north', 0, -4, 0],
    ['east', 10, 6, -Math.PI / 2],
    ['west', -10, 6, Math.PI / 2],
    ['south', 0, 16, Math.PI],
  ]
  for (const [, tx, tz, wantYaw] of cases) {
    const bot = makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 7, 0)
    const inputs = stepSim(bot, makeView({
      me: { x: 0, z: 6, yaw: 0, pitch: 0 },
      enemies: [{ id: 1, type: 'walker', x: tx, z: tz, yaw: 0, hp: 100, st: 'walk', t: 1 }],
    }), 120)
    let prev = 0
    let turnDir = 0
    let reversals = 0
    for (const inp of inputs) {
      const step = wrap(inp.yaw - prev)
      assert.ok(Math.abs(step) <= 0.12, `yaw step too large: ${step}`)
      if (Math.abs(step) > 0.01) {
        const s = Math.sign(step)
        if (turnDir && s !== turnDir) reversals++
        turnDir = s
      }
      prev = inp.yaw
    }
    assert.equal(reversals, 0)
    const last = inputs[inputs.length - 1]
    assert.ok(Math.abs(wrap(last.yaw - wantYaw)) < 0.04)
    assert.equal(last.fire, true)
  }

  const downBot = makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 7, 0)
  const downInputs = stepSim(downBot, makeView({
    me: { x: 0, z: 6, yaw: 0, pitch: 0, eye: 0.55, state: 'down' },
    allies: [{ id: 2, slot: 1, x: 0, z: 12, hp: 100, state: 'up', bleed: 0 }],
    enemies: [{ id: 1, type: 'walker', x: 0, z: 1, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }), 45)
  const lastDown = downInputs[downInputs.length - 1]
  assert.ok(lastDown.pitch > 0.1, `expected upward pitch from downed eye, got ${lastDown.pitch}`)
  assert.equal(lastDown.fire, true)
  assert.equal(lastDown.forward, -1)
})

test('cover ray tests stop wall tracking and box firing, allow shooting over low cover, and ignore underground risers', () => {
  const sup = blocks.find(b => b.kind === 'supplies')
  const standView = offsetZ => makeView({
    me: { x: sup.x + sup.w / 2 + 0.7, z: sup.z, yaw: Math.PI / 2, pitch: 0, eye: EYE },
    enemies: [{ id: 5, type: 'runner', x: sup.x - sup.w / 2 - 1.3, z: sup.z + offsetZ, yaw: 0, hp: 60, st: 'walk', t: 1 }],
  })
  const standLeft = stepSim(makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 11, 0), standView(-0.6), 60)
  const standRight = stepSim(makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 11, 0), standView(-0.1), 60)
  assert.ok(standLeft.every(inp => inp.fire === false))
  assert.ok(standRight.every(inp => inp.fire === false))
  assert.deepEqual(standLeft.map(i => i.yaw), standRight.map(i => i.yaw))

  const trans = blocks.find(b => b.kind === 'transformer')
  const downView = offsetX => makeView({
    me: { x: trans.x, z: trans.z + 1.8, yaw: 0.4, pitch: 0, eye: 0.55, state: 'down' },
    enemies: [{ id: 5, type: 'walker', x: trans.x + offsetX, z: trans.z - 2.6, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  })
  const downLeft = stepSim(makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 11, 0), downView(-0.7), 60)
  const downRight = stepSim(makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 11, 0), downView(0.7), 60)
  assert.ok(downLeft.every(inp => inp.fire === false))
  assert.deepEqual(downLeft.map(i => i.yaw), downRight.map(i => i.yaw))

  const sand = blocks.find(b => b.kind === 'sandbags')
  const overBot = makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 11, 0)
  const overInputs = stepSim(overBot, makeView({
    me: { x: sand.x, z: sand.z + 2.5, yaw: 0, pitch: 0, eye: EYE },
    enemies: [{ id: 6, type: 'walker', x: sand.x, z: sand.z - 2.5, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }), 45)
  const firedOver = overInputs.find(i => i.fire)
  assert.ok(firedOver, 'standing agent should shoot visible head over low sandbags')
  const d = aimDir(firedOver.yaw, firedOver.pitch)
  assert.ok(rayBoxes({ x: sand.x, y: EYE, z: sand.z + 2.5 }, d) >= 4.5)

  const riseBot = makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 11, 0)
  const riseInputs = stepSim(riseBot, makeView({
    enemies: [{ id: 7, type: 'walker', x: 0, z: 0, yaw: 0, hp: 100, st: 'rise', t: 0 }],
  }), 15)
  assert.ok(riseInputs.every(i => i.fire === false))
})

test('reactionMs delays engagement and aimError controls precision across profiles', () => {
  const base = makeView({
    enemies: [{ id: 1, type: 'walker', x: 0, z: -4, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  })
  const fast = stepSim(makeAgent({ reactionMs: 50, aimError: 0, movement: 'hold' }, 5, 0), base, 45)
  const slow = stepSim(makeAgent({ reactionMs: 350, aimError: 0, movement: 'hold' }, 5, 0), base, 45)
  const firstFast = fast.findIndex(i => i.fire)
  const firstSlow = slow.findIndex(i => i.fire)
  assert.ok(firstFast >= 3 && firstFast <= 10, `expected fast fire near 50ms, got tick ${firstFast}`)
  assert.ok(firstSlow >= 21, `expected slow fire after 350ms (>= tick 21), got tick ${firstSlow}`)
  assert.ok(firstSlow > firstFast + 12)

  function meanYawError(profile) {
    let sum = 0
    let count = 0
    for (let s = 0; s < 4; s++) {
      const seq = stepSim(makeAgent(profile, 731 + s * 17, s), base, 180)
      for (let i = 45; i < seq.length; i++) {
        sum += Math.abs(wrap(seq[i].yaw))
        count++
      }
    }
    return sum / count
  }
  const errSharp = meanYawError('sharp')
  const errSteady = meanYawError('steady')
  const errCasual = meanYawError('casual')
  assert.ok(errSharp < errSteady, `sharp (${errSharp}) should be more precise than steady (${errSteady})`)
  assert.ok(errSteady < errCasual, `steady (${errSteady}) should be more precise than casual (${errCasual})`)
})

test('reloading respects custom magazine sizes, overclock, breaks, and immediate threats', () => {
  const bot = makeAgent('steady', 731, 0)
  const drumUp = [0, 3, 0, 0, 0, 0]
  const drumMag = gunStats(drumUp).mag
  assert.equal(drumMag, MAG + 36)

  const breakPartial = bot(makeView({ phase: 'break', me: { up: drumUp, mag: drumMag - 10 } }))
  assert.equal(breakPartial.reload, true)

  const breakFull = bot(makeView({ phase: 'break', me: { up: drumUp, mag: drumMag } }))
  assert.equal(breakFull.reload, false)

  const empty = bot(makeView({ me: { mag: 0, oc: 0 } }))
  assert.equal(empty.reload, true)
  assert.equal(empty.fire, false)

  const overclockBot = makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 1, 0)
  const ocSeq = stepSim(overclockBot, makeView({
    me: { mag: 0, oc: 8 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: 0, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }), 10)
  assert.equal(ocSeq[9].reload, false)
  assert.equal(ocSeq[9].fire, true)

  const closeThreat = bot(makeView({
    me: { mag: 3 },
    enemies: [{ id: 1, type: 'runner', x: 0, z: 3.2, yaw: 0, hp: 60, st: 'walk', t: 1 }],
  }))
  assert.equal(closeThreat.reload, false)

  const farThreat = bot(makeView({
    me: { mag: 3 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: -12, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(farThreat.reload, true)
})

test('hold vs kite movement, revives within reach, uplink zone, and med crates behave sensibly', () => {
  const holdBot = makeAgent('casual', 731, 0)
  const holdCalm = holdBot(makeView({
    me: { x: 0, z: 6 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: -4, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(holdCalm.forward, 0)
  assert.equal(holdCalm.strafe, 0)

  const holdClose = holdBot(makeView({
    me: { x: 0, z: 6, yaw: 0 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: 4.5, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(holdClose.forward, -1)

  const kiteBot = makeAgent('steady', 731, 0)
  const kiteActive = kiteBot(makeView({
    me: { x: 0, z: 6 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: -1, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.ok(kiteActive.forward !== 0 || kiteActive.strafe !== 0)

  const kiteBreak = makeAgent('steady', 731, 0)(makeView({ phase: 'break', enemies: [] }))
  assert.equal(kiteBreak.forward, 0)
  assert.equal(kiteBreak.strafe, 0)

  const reviver = makeAgent('steady', 731, 0)
  const revInReach = reviver(makeView({
    me: { x: 0, z: 6 },
    allies: [{ id: 2, slot: 1, x: 0, z: 6 - (REVIVE_REACH - 0.5), hp: 0, state: 'down', bleed: 20 }],
    enemies: [{ id: 1, type: 'walker', x: 0, z: -6, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(revInReach.revive, true)
  assert.equal(revInReach.fire, false)
  assert.equal(revInReach.sprint, false)

  const farAlly = makeAgent('steady', 731, 2)
  const farView = makeView({
    me: { id: 3, slot: 2, x: 10, z: 6, yaw: 0 },
    allies: [
      { id: 1, slot: 0, x: 0, z: 6, hp: 0, state: 'down', bleed: 20 },
      { id: 2, slot: 1, x: 1.5, z: 6, hp: 100, state: 'up', bleed: 0 },
    ],
    enemies: [{ id: 9, type: 'walker', x: 10, z: -4, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  })
  const farDecision = farAlly(farView)
  assert.equal(farDecision.revive, false)

  const uplinkBot = makeAgent('casual', 731, 0)
  const outOfZone = uplinkBot(makeView({
    me: { x: 0, z: 9, yaw: 0 },
    zone: { x: 0, z: 0, charge: 0.1, hot: 0 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: -12, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(outOfZone.forward, 1)

  const inZone = makeAgent('casual', 731, 0)(makeView({
    me: { x: 0.5, z: 0.5, yaw: 0 },
    zone: { x: 0, z: 0, charge: 0.5, hot: 1 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: -12, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.ok(Math.hypot(0.5, 0.5) < ZONE_R)
  assert.equal(inZone.forward, 0)
  assert.equal(inZone.strafe, 0)

  const hurtBot = makeAgent('casual', 731, 0)
  const seekMed = hurtBot(makeView({
    me: { x: 0, z: 6, yaw: 0, hp: 40 },
    crates: [{ id: 5, kind: 'med', x: 0, z: 2 }],
    enemies: [{ id: 1, type: 'walker', x: 12, z: -12, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(seekMed.forward, 1)

  const healthyBot = makeAgent('casual', 731, 0)
  const ignoreMed = healthyBot(makeView({
    me: { x: 0, z: 6, yaw: 0, hp: 100 },
    crates: [{ id: 5, kind: 'med', x: 0, z: 2 }],
    enemies: [{ id: 1, type: 'walker', x: 12, z: -12, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  }))
  assert.equal(ignoreMed.forward, 0)
})

test('re-occlusion resets reaction delay, kick compensation scales with skill, and dynamic turns stay smooth', () => {
  const sup = blocks.find(b => b.kind === 'supplies')
  const startX = sup.x + sup.w / 2 + 0.7
  const enemyX = sup.x - sup.w / 2 - 1.3
  const openOffset = 4.2
  const clearYaw = Math.atan2(-(enemyX - startX), -openOffset)
  const view = makeView({
    me: { x: startX, z: sup.z, yaw: clearYaw, pitch: 0, eye: EYE },
    enemies: [{ id: 1, type: 'runner', x: enemyX, z: sup.z + openOffset, yaw: 0, hp: 60, st: 'walk', t: 1 }],
  })
  const seq = stepSim(makeAgent({ reactionMs: 250, aimError: 0, movement: 'hold' }, 3, 0), view, 130, (v, i) => {
    if (i >= 45 && i < 70) v.enemies[0].z = sup.z
    else v.enemies[0].z = sup.z + openOffset
  })
  assert.ok(seq.slice(15, 45).some(i => i.fire), 'fires after initial reaction')
  assert.ok(seq.slice(45, 70).every(i => !i.fire), 'holds fire while occluded')
  assert.ok(seq.slice(70, 82).every(i => !i.fire), 'waits reactionMs again after reappearing')
  assert.ok(seq.slice(85, 130).some(i => i.fire), 'resumes firing after re-acquiring')

  const kickView = makeView({
    me: { x: 0, z: 6, yaw: 0, pitch: 0, kick: 3 },
    enemies: [{ id: 1, type: 'walker', x: 0, z: -4, yaw: 0, hp: 100, st: 'walk', t: 1 }],
  })
  const sharpKick = stepSim(makeAgent({ reactionMs: 0, aimError: 0, movement: 'hold' }, 1, 0), kickView, 30)
  const casualKick = stepSim(makeAgent({ reactionMs: 0, aimError: 6, movement: 'hold' }, 1, 0), kickView, 30)
  assert.ok(sharpKick[29].pitch < casualKick[29].pitch)

  for (const name of ['casual', 'steady', 'sharp']) {
    const bot = makeAgent(name, 731, 0)
    const dyn = stepSim(bot, makeView({
      me: { x: 0, z: 6, yaw: 0, pitch: 0 },
      enemies: [
        { id: 1, type: 'runner', x: -4, z: 1, yaw: 0, hp: 60, st: 'walk', t: 1 },
        { id: 2, type: 'walker', x: 5, z: -2, yaw: 0, hp: 100, st: 'walk', t: 1 },
      ],
    }), 180, (v, i) => {
      v.enemies[0].x = -4 + Math.sin(i * 0.04) * 3
      v.enemies[1].z = -2 + Math.cos(i * 0.03) * 3
    })
    let prevYaw = 0
    let adsFlips = 0
    let prevAds = false
    for (const inp of dyn) {
      assert.ok([-1, 0, 1].includes(inp.forward))
      assert.ok([-1, 0, 1].includes(inp.strafe))
      assert.ok(Number.isFinite(inp.yaw) && Math.abs(inp.yaw) <= Math.PI + 1e-6)
      assert.ok(Number.isFinite(inp.pitch) && Math.abs(inp.pitch) <= 1.45)
      assert.equal(inp.buy, undefined)
      assert.ok(Math.abs(wrap(inp.yaw - prevYaw)) <= 0.1)
      if (inp.aim !== prevAds) adsFlips++
      prevAds = inp.aim
      prevYaw = inp.yaw
    }
    assert.ok(adsFlips <= 6, `${name} toggled ADS too often: ${adsFlips}`)
  }
})
