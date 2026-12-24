import test from 'node:test'
import assert from 'node:assert/strict'
import { PRESETS, changes, decodeSetup, encodeSetup, nextSetup, recipe, setup } from './lab.js'
import { UPGRADES, buildQueue, createRng, waveRecipe } from './rules.js'

const MAX_UP = UPGRADES.map(u => u.costs.length)

test('setup accepts every boundary and refuses what lies past it', () => {
  const most = { v: 1, mode: 'uplink', wave: 50, seed: 4294967295, mix: [200, 200, 200], up: MAX_UP, pace: 4, entry: 'west', cash: 50000 }
  const least = { v: 1, mode: 'survival', wave: 1, seed: 0, mix: [0, 0, 1], up: [0, 0, 0, 0, 0, 0], pace: 0.5, entry: 'all', cash: 0 }
  for (const edge of [most, least]) assert.deepEqual(setup(edge), edge)

  const sparse = [1, 0, 0]
  delete sparse[1]
  for (const [bad, said] of [
    [null, /plain object/], [[], /plain object/], [new Map(), /plain object/],
    [{ players: 2 }, /Unknown setup field: players/], [{ foo: 1, bar: 2 }, /fields: foo, bar/], [JSON.parse('{"__proto__":1}'), /__proto__/],
    [{ v: 2 }, /version/], [{ mode: 'coop' }, /Mode/], [{ mode: undefined }, /Mode/],
    [{ wave: 0 }, /Wave/], [{ wave: 51 }, /Wave/], [{ wave: 5.5 }, /Wave/], [{ wave: '5' }, /Wave/],
    [{ seed: -1 }, /Seed/], [{ seed: 4294967296 }, /Seed/], [{ cash: -1 }, /Cash/], [{ cash: 50001 }, /Cash/],
    [{ mix: [0, 0, 0] }, /between 1 and 600/], [{ mix: [200, 200, 201] }, /between 1 and 600/], [{ mix: [-1, 5, 0] }, /Mix/], [{ mix: [1, 2] }, /Mix/], [{ mix: sparse }, /Mix/],
    [{ up: [0, 0, 0, 0, 0] }, /Upgrades/], [{ up: [-1, 0, 0, 0, 0, 0] }, /Hollow Point/], [{ pace: 3 }, /Pace/], [{ entry: 'constructor' }, /Entry/],
  ]) assert.throws(() => setup(bad), said)
  for (const [i, max] of MAX_UP.entries()) assert.throws(() => setup({ up: MAX_UP.with(i, max + 1) }), new RegExp(`0 to ${max}`))
})

test('recipe is the wave as a run deals it, until a mix, an entry or a pace changes it', () => {
  for (const [wave, players] of [[1, 1], [5, 4], [6, 2], [50, 3]]) assert.deepEqual(recipe(setup({ wave }), players), waveRecipe(wave, players))
  recipe(setup({ wave: 3 }), 1).sides.push(2)
  assert.deepEqual(waveRecipe(3, 1).sides, [0])
  for (const [entry, sides] of [['wave', [1, 3]], ['all', null], ['north', [0]], ['east', [1]], ['south', [2]], ['west', [3]]]) {
    assert.deepEqual(recipe(setup({ wave: 6, entry })).sides, sides)
  }
  assert.equal(recipe(setup({ wave: 20, pace: 4 }), 2).interval, waveRecipe(20, 2).interval / 4)

  const queue = buildQueue(recipe(setup({ mix: [7, 13, 4] }), 3), createRng(42))
  assert.deepEqual(['walker', 'runner', 'brute'].map(type => queue.filter(t => t === type).length), [7, 13, 4])
  for (const players of [0, 5, 1.5, '2']) assert.throws(() => recipe(setup(), players), /players/i)
})

test('custom wave callouts follow the actual entry and enemy mix', () => {
  for (const [patch, tag] of [
    [{ wave: 3, entry: 'east' }, 'INCOMING FROM THE EAST'], [{ wave: 6, entry: 'all' }, 'COVER ALL SIDES'],
    [{ wave: 2, mix: [0, 0, 1] }, '1 BRUTE INBOUND'], [{ wave: 2, mix: [4, 0, 3] }, 'MIXED HORDE INBOUND'], [{ wave: 6, mix: [4, 0, 3] }, waveRecipe(6, 1).tag],
  ]) assert.equal(recipe(setup(patch)).tag, tag)
})

test('setup codes stay short and round-trip every field, however they are typed', () => {
  const cases = [
    setup(),
    ...PRESETS.map(p => p.setup),
    setup({ mode: 'uplink', wave: 1, seed: 0, mix: [1, 0, 0], up: [0, 0, 0, 0, 0, 1], pace: 0.5, entry: 'north', cash: 1 }),
    setup({ wave: 50, seed: 730, mix: [0, 600, 0], up: [5, 0, 0, 0, 0, 0], pace: 2, entry: 'all', cash: 49 }),
    setup({ mode: 'uplink', wave: 12, seed: 732, mix: [0, 0, 600], up: [0, 4, 0, 3, 2, 0], pace: 4, entry: 'south' }),
    setup({ wave: 25, seed: 2147483648, mix: [15, 25, 0], entry: 'east', cash: 1500 }),
  ]
  for (const s of cases) {
    const code = encodeSetup(s)
    assert.ok(code.length <= 36, code)
    for (const typed of [code, `  ${code.toLowerCase()}\n`, `DA1-${code.slice(4).replaceAll('-', '')}`]) assert.deepEqual(decodeSetup(typed), s)
  }
})

test('DA1 codes from players still load after later rule changes', () => {
  assert.deepEqual(decodeSetup('DA1-GD85F'), setup({ wave: 5, up: [1, 1, 0, 0, 0, 0] }))
  assert.deepEqual(decodeSetup('DA1-A5BS-SKMP-RDBY-FXW3-KFFZ-X4'), setup({
    mode: 'uplink', wave: 50, seed: 4294967295, mix: [200, 200, 200],
    up: [5, 4, 4, 3, 2, 1], pace: 4, entry: 'west', cash: 50000,
  }))
})

test('decodeSetup rejects malformed codes, bad versions and single-character keyboard typos', () => {
  for (const [bad, said] of [
    [null, /string/], ['  ', /empty/], ['ABCD', /DA1-/], ['DA2-AAAAA', /version/], ['DA1-', /incomplete/], ['DA1-AA--AAA', /hyphen/],
    ['DA1-AAAA', /short/], [`DA1-${'A'.repeat(40)}`, /long/], ['DA1-AAAAO', /invalid character 'O'/],
  ]) assert.throws(() => decodeSetup(bad), said)

  const targets = [
    encodeSetup(setup()),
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
  assert.equal(nextSetup(setup({ wave: 49 })).wave, 50)
  assert.equal(nextSetup(setup({ wave: 50 })), null)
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
})
