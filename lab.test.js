import test from 'node:test'
import assert from 'node:assert/strict'
import { PRESETS, changes, decodeSetup, encodeSetup, nextSetup, recipe, setup } from './lab.js'
import { UPGRADES, buildQueue, createRng, waveRecipe } from './rules.js'

const MAX_UP = UPGRADES.map(u => u.costs.length)

test('setup returns contract defaults and defensive copies', () => {
  const base = setup()
  assert.deepEqual(base, {
    v: 1,
    mode: 'survival',
    wave: 5,
    seed: 731,
    mix: null,
    up: [0, 0, 0, 0, 0, 0],
    pace: 1,
    entry: 'wave',
    cash: 0,
  })

  const mix = [10, 5, 2]
  const up = [1, 0, 2, 0, 1, 0]
  const custom = setup({ mix, up })
  mix[0] = 99
  up[0] = 5
  assert.deepEqual(custom.mix, [10, 5, 2])
  assert.deepEqual(custom.up, [1, 0, 2, 0, 1, 0])

  custom.up[1] = 4
  assert.deepEqual(setup().up, [0, 0, 0, 0, 0, 0])

  const nullProto = Object.assign(Object.create(null), { wave: 7, seed: -0, cash: -0, mix: [-0, 1, -0] })
  const normalized = setup(nullProto)
  assert.equal(normalized.wave, 7)
  assert.equal(Object.is(normalized.seed, 0), true)
  assert.equal(Object.is(normalized.cash, 0), true)
  assert.equal(Object.is(normalized.mix[0], 0), true)
})

test('setup accepts every valid boundary and rejects invalid or unknown fields', () => {
  const maxed = setup({
    v: 1,
    mode: 'uplink',
    wave: 50,
    seed: 4294967295,
    mix: [200, 200, 200],
    up: MAX_UP,
    pace: 4,
    entry: 'west',
    cash: 50000,
  })
  assert.equal(maxed.wave, 50)
  assert.equal(maxed.seed, 4294967295)
  assert.deepEqual(maxed.up, MAX_UP)

  const minimal = setup({
    mode: 'survival',
    wave: 1,
    seed: 0,
    mix: [0, 0, 1],
    pace: 0.5,
    entry: 'all',
    cash: 0,
  })
  assert.equal(minimal.wave, 1)
  assert.equal(minimal.seed, 0)
  assert.equal(minimal.pace, 0.5)

  for (const bad of [null, [], 'survival', 5, new Date(), new Map()]) {
    assert.throws(() => setup(bad), /plain object/i)
  }

  assert.throws(() => setup({ players: 2 }), /Unknown setup field: players/)
  assert.throws(() => setup({ foo: 1, bar: 2 }), /Unknown setup fields: foo, bar/)
  assert.throws(() => setup({ toString: 1 }), /Unknown setup field: toString/)
  assert.throws(() => setup(JSON.parse('{"__proto__":1}')), /Unknown setup field: __proto__/)

  for (const key of ['v', 'mode', 'wave', 'seed', 'mix', 'up', 'pace', 'entry', 'cash']) {
    assert.throws(() => setup({ [key]: undefined }), Error, `supplied ${key}: undefined must throw`)
  }

  assert.throws(() => setup({ v: 2 }), /version/i)
  assert.throws(() => setup({ v: '1' }), /version/i)
  assert.throws(() => setup({ mode: 'coop' }), /mode/i)
  assert.throws(() => setup({ mode: 'SURVIVAL' }), /mode/i)
  assert.throws(() => setup({ mode: 'toString' }), /mode/i)
  assert.throws(() => setup({ wave: 0 }), /wave/i)
  assert.throws(() => setup({ wave: 51 }), /wave/i)
  assert.throws(() => setup({ wave: 5.5 }), /wave/i)
  assert.throws(() => setup({ wave: '5' }), /wave/i)
  assert.throws(() => setup({ seed: -1 }), /seed/i)
  assert.throws(() => setup({ seed: 4294967296 }), /seed/i)
  assert.throws(() => setup({ seed: 1.5 }), /seed/i)
  assert.throws(() => setup({ mix: [0, 0, 0] }), /between 1 and 600/i)
  assert.throws(() => setup({ mix: [200, 200, 201] }), /between 1 and 600/i)
  assert.throws(() => setup({ mix: [601, 0, 0] }), /mix/i)
  assert.throws(() => setup({ mix: [-1, 5, 0] }), /mix/i)
  assert.throws(() => setup({ mix: [1, 2] }), /mix/i)
  assert.throws(() => setup({ mix: [1, '2', 0] }), /mix/i)
  const sparseMix = [1, 0, 0]
  delete sparseMix[1]
  assert.throws(() => setup({ mix: sparseMix }), /mix/i)
  assert.throws(() => setup({ up: [0, 0, 0, 0, 0] }), /upgrades/i)
  assert.throws(() => setup({ up: [-1, 0, 0, 0, 0, 0] }), /Hollow Point/i)
  assert.throws(() => setup({ up: ['1', 0, 0, 0, 0, 0] }), /Hollow Point/i)
  const sparseUp = [0, 0, 0, 0, 0, 0]
  delete sparseUp[1]
  assert.throws(() => setup({ up: sparseUp }), /Drum Mag/i)
  for (let i = 0; i < MAX_UP.length; i++) {
    const over = UPGRADES.map(() => 0)
    over[i] = MAX_UP[i] + 1
    assert.throws(() => setup({ up: over }), new RegExp(`0 to ${MAX_UP[i]}`))
  }
  for (const pace of [0, 0.25, 1.5, 3, 8, '2', NaN, null]) {
    assert.throws(() => setup({ pace }), /pace/i)
  }
  for (const entry of ['North', 'center', 'constructor', 0, null]) {
    assert.throws(() => setup({ entry }), /entry/i)
  }
  for (const cash of [-1, 50001, 12.5, '500', NaN]) {
    assert.throws(() => setup({ cash }), /cash/i)
  }
})

test('recipe matches waveRecipe when standard and applies mix, entry and pace overrides cleanly', () => {
  for (const wave of [1, 3, 5, 6, 20, 50]) {
    for (const players of [1, 2, 3, 4]) {
      const s = setup({ wave })
      assert.deepEqual(recipe(s, players), waveRecipe(wave, players))
    }
  }

  const northBase = recipe(setup({ wave: 3 }), 1)
  northBase.sides.push(2)
  assert.deepEqual(waveRecipe(3, 1).sides, [0])

  const entryCases = [
    ['wave', 3, [0]],
    ['wave', 6, [1, 3]],
    ['wave', 5, null],
    ['all', 3, null],
    ['all', 6, null],
    ['north', 5, [0]],
    ['east', 5, [1]],
    ['south', 5, [2]],
    ['west', 5, [3]],
  ]
  for (const [entry, wave, sides] of entryCases) {
    assert.deepEqual(recipe(setup({ wave, entry }), 2).sides, sides)
  }

  const fastBase = waveRecipe(20, 2)
  for (const pace of [0.5, 1, 2, 4]) {
    assert.equal(recipe(setup({ wave: 20, pace }), 2).interval, fastBase.interval / pace)
  }

  const weird = setup({ wave: 5, mix: [7, 13, 4], pace: 2, entry: 'east', seed: 42 })
  for (const players of [1, 2, 3, 4]) {
    const rec = recipe(weird, players)
    assert.equal(rec.count, 24)
    assert.equal(rec.runners, 13)
    assert.equal(rec.brutes, 4)
    assert.deepEqual(rec.sides, [1])
    const queue = buildQueue(rec, createRng(weird.seed))
    assert.equal(queue.length, 24)
    assert.equal(queue.filter(t => t === 'walker').length, 7)
    assert.equal(queue.filter(t => t === 'runner').length, 13)
    assert.equal(queue.filter(t => t === 'brute').length, 4)
  }

  for (const players of [0, 5, 1.5, '2', null, NaN]) {
    assert.throws(() => recipe(setup(), players), /players/i)
  }
  assert.throws(() => recipe(null, 1), /plain object/i)
})

test('custom wave callouts follow the actual entry and enemy mix', () => {
  const north = decodeSetup('DA1-9RB4-9AH0-3WZG-CDX0-HNYMA')
  assert.equal(recipe(north, 4).tag, 'INCOMING FROM THE NORTH')
  for (const entry of ['east', 'south', 'west']) {
    assert.equal(recipe(setup({ wave: 3, entry })).tag, `INCOMING FROM THE ${entry.toUpperCase()}`)
  }
  assert.equal(recipe(setup({ wave: 6, entry: 'all' })).tag, 'COVER ALL SIDES')
  assert.equal(recipe(setup({ wave: 2, mix: [0, 0, 1] })).tag, '1 BRUTE INBOUND')
  assert.equal(recipe(setup({ wave: 4, mix: [0, 30, 0] })).tag, '30 RUNNERS INBOUND')
  assert.equal(recipe(setup({ wave: 2, mix: [4, 0, 3] })).tag, 'MIXED HORDE INBOUND')
  assert.equal(recipe(setup({ wave: 6, mix: [4, 0, 3] })).tag, waveRecipe(6, 1).tag)
})

test('setup codes stay short, stable, keyboard-friendly and round-trip every field', () => {
  const cases = [
    setup(),
    ...PRESETS.map(p => p.setup),
    setup({ mode: 'uplink', wave: 1, seed: 0, mix: [1, 0, 0], up: [0, 0, 0, 0, 0, 1], pace: 0.5, entry: 'north', cash: 1 }),
    setup({ mode: 'survival', wave: 50, seed: 730, mix: [0, 600, 0], up: [5, 0, 0, 0, 0, 0], pace: 2, entry: 'all', cash: 49 }),
    setup({ mode: 'uplink', wave: 12, seed: 732, mix: [0, 0, 600], up: [0, 4, 0, 3, 2, 0], pace: 4, entry: 'south', cash: 50 }),
    setup({ mode: 'survival', wave: 25, seed: 65535, mix: [15, 25, 0], pace: 1, entry: 'east', cash: 1500 }),
    setup({ mode: 'uplink', wave: 33, seed: 65536, mix: [0, 10, 5], up: [2, 2, 2, 1, 1, 1], cash: 49999 }),
    setup({ mode: 'survival', wave: 40, seed: 2147483647, mix: [100, 100, 100], cash: 50000 }),
    setup({ mode: 'uplink', wave: 41, seed: 2147483648, entry: 'west' }),
    setup({ mode: 'uplink', wave: 50, seed: 4294967295, mix: [200, 200, 200], up: MAX_UP, pace: 4, entry: 'west', cash: 49999 }),
  ]

  for (const s of cases) {
    const code = encodeSetup(s)
    assert.match(code, /^DA1-[A-Z0-9-]+$/)
    assert.ok(code.length <= 36, `expected compact code, got ${code} (${code.length})`)
    assert.deepEqual(decodeSetup(code), s)
    assert.equal(encodeSetup(decodeSetup(code)), code)
    assert.deepEqual(decodeSetup(`  ${code.toLowerCase()}\n`), s)
    assert.deepEqual(decodeSetup(`DA1-${code.slice(4).replaceAll('-', '')}`), s)
  }

  assert.ok(encodeSetup(setup()).length <= 12)
  for (const preset of PRESETS) {
    assert.ok(encodeSetup(preset.setup).length <= 20, `${preset.id} code should be short: ${encodeSetup(preset.setup)}`)
  }

  const a = setup({ wave: 9, mode: 'uplink', cash: 1500, seed: 9001 })
  const reordered = { cash: 1500, seed: 9001, entry: 'wave', pace: 1, up: [0, 0, 0, 0, 0, 0], mix: null, wave: 9, mode: 'uplink', v: 1 }
  assert.equal(encodeSetup(a), encodeSetup(reordered))
})

test('DA1 codes from players still load after later rule changes', () => {
  assert.deepEqual(decodeSetup('DA1-GD85F'), setup({ wave: 5, up: [1, 1, 0, 0, 0, 0] }))
  assert.deepEqual(decodeSetup('DA1-A5BS-SKMP-RDBY-FXW3-KFFZ-X4'), setup({
    mode: 'uplink', wave: 50, seed: 4294967295, mix: [200, 200, 200],
    up: [5, 4, 4, 3, 2, 1], pace: 4, entry: 'west', cash: 50000,
  }))
})

test('decodeSetup rejects malformed codes, bad versions and single-character keyboard typos', () => {
  assert.throws(() => decodeSetup(null), /string/i)
  assert.throws(() => decodeSetup(123), /string/i)
  assert.throws(() => decodeSetup(''), /empty/i)
  assert.throws(() => decodeSetup('   '), /empty/i)
  assert.throws(() => decodeSetup('ABCD'), /DA1-/)
  assert.throws(() => decodeSetup('DA2-AAAAA'), /version/i)
  assert.throws(() => decodeSetup('DA1-'), /incomplete/i)
  assert.throws(() => decodeSetup('DA1--AAAAA'), /hyphen/i)
  assert.throws(() => decodeSetup('DA1-AAAAA-'), /hyphen/i)
  assert.throws(() => decodeSetup('DA1-AA--AAA'), /hyphen/i)
  assert.throws(() => decodeSetup('DA1-AAAA'), /short/i)
  assert.throws(() => decodeSetup(`DA1-${'A'.repeat(40)}`), /long/i)
  assert.throws(() => decodeSetup('DA1-AAAAO'), /invalid character 'O'/i)
  assert.throws(() => decodeSetup('DA1-AAAAI'), /invalid character 'I'/i)
  assert.throws(() => decodeSetup('DA1-AAAAL'), /invalid character 'L'/i)
  assert.throws(() => decodeSetup('DA1-AAAAU'), /invalid character 'U'/i)
  assert.throws(() => decodeSetup('DA1-AA AA'), /invalid character ' '/i)
  assert.throws(() => encodeSetup(), /plain object/i)

  const targets = [
    encodeSetup(setup()),
    ...PRESETS.map(p => encodeSetup(p.setup)),
    encodeSetup(setup({ mode: 'uplink', wave: 50, seed: 4294967295, mix: [200, 200, 200], up: MAX_UP, pace: 4, entry: 'west', cash: 49999 })),
  ]
  const validChars = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  for (const code of targets) {
    const raw = code.slice(4).replaceAll('-', '')
    for (let i = 0; i < raw.length; i++) {
      const alt = validChars[(validChars.indexOf(raw[i]) + 1) % validChars.length]
      const mutated = `DA1-${raw.slice(0, i)}${alt}${raw.slice(i + 1)}`
      assert.throws(() => decodeSetup(mutated), /checksum/i, `single typo at ${i} in ${code} must fail`)
    }
    for (let i = 0; i < raw.length - 1; i++) {
      if (raw[i] === raw[i + 1]) continue
      const swapped = `DA1-${raw.slice(0, i)}${raw[i + 1]}${raw[i]}${raw.slice(i + 2)}`
      assert.throws(() => decodeSetup(swapped), /checksum/i, `adjacent swap at ${i} in ${code} must fail`)
    }
  }
})

test('PRESETS expose the five contract encounters and resist mutation', () => {
  assert.deepEqual(PRESETS.map(p => p.id), ['horde', 'pincer', 'rush', 'brutes', 'signal'])
  const byId = Object.fromEntries(PRESETS.map(p => [p.id, p]))

  for (const p of PRESETS) {
    assert.equal(typeof p.label, 'string')
    assert.ok(p.label.length > 0)
    assert.deepEqual(setup(p.setup), p.setup)
  }

  assert.equal(byId.horde.setup.wave, 5)
  assert.deepEqual(byId.horde.setup.up, [1, 1, 0, 0, 0, 0])

  assert.equal(byId.pincer.setup.wave, 6)
  assert.ok(byId.pincer.setup.up[4] >= 1)
  assert.deepEqual(recipe(byId.pincer.setup, 1).sides, [1, 3])

  assert.deepEqual(byId.rush.setup.mix, [0, 30, 0])
  assert.ok(byId.rush.setup.pace > 1)

  assert.deepEqual(byId.brutes.setup.mix, [0, 0, 12])
  assert.ok(byId.brutes.setup.up.reduce((a, b) => a + b, 0) >= 8)

  assert.equal(byId.signal.setup.mode, 'uplink')

  assert.throws(() => { PRESETS.push({}) }, TypeError)
  assert.throws(() => { byId.horde.setup.wave = 99 }, TypeError)
  assert.throws(() => { byId.horde.setup.up[0] = 5 }, TypeError)
})

test('nextSetup advances wave, resets encounter overrides and stops after wave 50', () => {
  const custom = setup({
    mode: 'uplink',
    wave: 5,
    seed: 12345,
    mix: [0, 30, 0],
    up: [2, 1, 0, 1, 1, 1],
    pace: 4,
    entry: 'north',
    cash: 2500,
  })
  const next = nextSetup(custom)
  assert.deepEqual(next, {
    v: 1,
    mode: 'uplink',
    wave: 6,
    seed: 12345,
    mix: null,
    up: [2, 1, 0, 1, 1, 1],
    pace: 1,
    entry: 'wave',
    cash: 2500,
  })
  next.up[0] = 5
  assert.equal(custom.up[0], 2)

  assert.equal(nextSetup(setup({ wave: 49 })).wave, 50)
  assert.equal(nextSetup(setup({ wave: 50 })), null)
  assert.throws(() => nextSetup(null), /plain object/i)
})

test('changes returns named differences and empty array for equal setups', () => {
  assert.deepEqual(changes(setup(), setup()), [])
  assert.deepEqual(changes(setup({ mix: [1, 2, 3] }), setup({ mix: [1, 2, 3] })), [])

  const a = setup()
  const b = setup({
    mode: 'uplink',
    wave: 12,
    seed: 42,
    mix: [1, 30, 2],
    up: [2, 0, 1, 0, 2, 1],
    pace: 2,
    entry: 'north',
    cash: 1500,
  })
  assert.deepEqual(changes(a, b), [
    'Mode: Survival to Uplink',
    'Wave: 5 to 12',
    'Mix: Standard to 1 walker, 30 runners, 2 brutes',
    'Hollow Point: 0 to 2',
    'Hair Trigger: 0 to 1',
    'Piercer: 0 to 2',
    'Second Wind: 0 to 1',
    'Pace: 1x to 2x',
    'Entry: Wave to North',
    'Cash: $0 to $1500',
    'Seed: 731 to 42',
  ])

  assert.deepEqual(
    changes(setup({ mix: [1, 1, 1], entry: 'all' }), setup({ mix: null, entry: 'wave' })),
    ['Mix: 1 walker, 1 runner, 1 brute to Standard', 'Entry: All sides to Wave']
  )
  assert.throws(() => changes(setup(), null), /plain object/i)
})
