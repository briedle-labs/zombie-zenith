import { NO_UP, UPGRADES, waveRecipe } from './rules.js'

const VERSION = 1
const MIN_WAVE = 1
const MAX_WAVE = 50
const MAX_SEED = 0xffffffff
const DEFAULT_SEED = 731
const MAX_MIX_TOTAL = 600
const MAX_CASH = 50000
const MIN_PLAYERS = 1
const MAX_PLAYERS = 4

const MODES = ['survival', 'uplink']
const MODE_LABELS = { survival: 'Survival', uplink: 'Uplink' }
const PACES = [1, 0.5, 2, 4]
const ENTRIES = ['wave', 'all', 'north', 'east', 'south', 'west']
const ENTRY_SIDES = { all: null, north: [0], east: [1], south: [2], west: [3] }
const ENTRY_LABELS = {
  wave: 'Wave',
  all: 'All sides',
  north: 'North',
  east: 'East',
  south: 'South',
  west: 'West',
}
const FIELDS = new Set(['v', 'mode', 'wave', 'seed', 'mix', 'up', 'pace', 'entry', 'cash'])
const MIX_NAMES = [
  ['walker', 'walkers'],
  ['runner', 'runners'],
  ['brute', 'brutes'],
]

const UP_CAPS = UPGRADES.map(u => u.costs.length)
const UP_LABELS = UPGRADES.map(u => u.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()))

const CODE_PREFIX = `DA${VERSION}-`
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CHAR_VAL = new Map([...ALPHABET].map((c, i) => [c, i]))

function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

function intInRange(v, min, max, message) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Error(message)
  return v === 0 ? 0 : v
}

function parseMix(v) {
  if (v === null) return null
  if (!Array.isArray(v) || v.length !== 3) {
    throw new Error('Mix must be null or [walkers, runners, brutes]')
  }
  const out = []
  let total = 0
  for (let i = 0; i < 3; i++) {
    const n = intInRange(v[i], 0, MAX_MIX_TOTAL, `Mix counts must be integers from 0 to ${MAX_MIX_TOTAL}`)
    out.push(n)
    total += n
  }
  if (total < 1 || total > MAX_MIX_TOTAL) {
    throw new Error(`Custom mix total must be between 1 and ${MAX_MIX_TOTAL} zombies`)
  }
  return out
}

function parseUp(v) {
  if (!Array.isArray(v) || v.length !== UP_CAPS.length) {
    throw new Error(`Upgrades (up) must be an array of ${UP_CAPS.length} integers`)
  }
  return UP_CAPS.map((max, i) =>
    intInRange(v[i], 0, max, `Upgrade ${UP_LABELS[i]} level must be an integer from 0 to ${max}`)
  )
}

function requireSetup(raw) {
  if (!isPlainObject(raw)) throw new Error('Setup must be a plain object')
  return setup(raw)
}

export function setup(patch = {}) {
  if (!isPlainObject(patch)) throw new Error('Setup must be a plain object')
  const unknown = Object.keys(patch).filter(k => !FIELDS.has(k))
  if (unknown.length) {
    const label = unknown.length === 1 ? 'field' : 'fields'
    throw new Error(`Unknown setup ${label}: ${unknown.join(', ')}`)
  }
  const has = k => Object.hasOwn(patch, k)
  const v = has('v') ? intInRange(patch.v, VERSION, VERSION, `Setup version (v) must be ${VERSION}`) : VERSION
  const mode = has('mode') ? patch.mode : 'survival'
  if (typeof mode !== 'string' || !MODES.includes(mode)) {
    throw new Error("Mode must be 'survival' or 'uplink'")
  }
  const wave = has('wave')
    ? intInRange(patch.wave, MIN_WAVE, MAX_WAVE, `Wave must be an integer from ${MIN_WAVE} to ${MAX_WAVE}`)
    : 5
  const seed = has('seed')
    ? intInRange(patch.seed, 0, MAX_SEED, `Seed must be an integer from 0 to ${MAX_SEED}`)
    : DEFAULT_SEED
  const mix = has('mix') ? parseMix(patch.mix) : null
  const up = has('up') ? parseUp(patch.up) : [...NO_UP]
  const pace = has('pace') ? patch.pace : 1
  if (typeof pace !== 'number' || !PACES.includes(pace)) {
    throw new Error('Pace must be one of 0.5, 1, 2, or 4')
  }
  const entry = has('entry') ? patch.entry : 'wave'
  if (typeof entry !== 'string' || !ENTRIES.includes(entry)) {
    throw new Error("Entry must be one of 'wave', 'all', 'north', 'east', 'south', or 'west'")
  }
  const cash = has('cash')
    ? intInRange(patch.cash, 0, MAX_CASH, `Cash must be an integer from 0 to ${MAX_CASH}`)
    : 0
  return { v, mode, wave, seed, mix, up, pace, entry, cash }
}

export function recipe(raw, players = 1) {
  const s = requireSetup(raw)
  const squad = intInRange(players, MIN_PLAYERS, MAX_PLAYERS, `Players must be an integer from ${MIN_PLAYERS} to ${MAX_PLAYERS}`)
  const base = waveRecipe(s.wave, squad)
  const sides = s.entry === 'wave'
    ? (base.sides ? [...base.sides] : null)
    : (ENTRY_SIDES[s.entry] ? [...ENTRY_SIDES[s.entry]] : null)
  const out = { ...base, sides, interval: base.interval / s.pace }
  if (s.mix) {
    const [walkers, runners, brutes] = s.mix
    out.count = walkers + runners + brutes
    out.runners = runners
    out.brutes = brutes
  }
  if (s.entry !== 'wave') {
    out.tag = s.entry === 'all' ? 'COVER ALL SIDES' : `INCOMING FROM THE ${s.entry.toUpperCase()}`
  } else if (s.mix && !sides) {
    out.tag = s.mix.includes(out.count) ? `${formatMix(s.mix).toUpperCase()} INBOUND` : 'MIXED HORDE INBOUND'
  }
  return out
}

const DA1_RADICES = [2, 50, 4, 6, 6, 5, 5, 4, 3, 2, 601, 601, 601, 2 ** 32, 50001].map(BigInt)

function crc10(syms) {
  let crc = 0x2a5
  for (const sym of syms) {
    for (let i = 4; i >= 0; i--) {
      const bit = ((crc >>> 9) ^ ((sym >>> i) & 1)) & 1
      crc = ((crc << 1) & 0x3ff) ^ (bit ? 0x233 : 0)
    }
  }
  return crc
}

function groupChars(str) {
  if (str.length <= 5) return str
  const groups = []
  let i = 0
  while (str.length - i > 5) {
    groups.push(str.slice(i, i + 4))
    i += 4
  }
  groups.push(str.slice(i))
  return groups.join('-')
}

export function encodeSetup(raw) {
  const s = requireSetup(raw)
  const [walkers, runners, brutes] = s.mix ?? [0, 0, 0]
  const values = [
    MODES.indexOf(s.mode), s.wave - 1, PACES.indexOf(s.pace), ENTRIES.indexOf(s.entry),
    ...s.up, brutes, runners, walkers, (s.seed ^ DEFAULT_SEED) >>> 0, s.cash,
  ]
  let packed = DA1_RADICES.reduceRight((acc, radix, i) => acc * radix + BigInt(values[i]), 0n)
  const syms = []
  do {
    syms.unshift(Number(packed & 31n))
    packed >>= 5n
  } while (packed || syms.length < 3)
  const check = crc10(syms)
  syms.push(check >>> 5, check & 31)
  return CODE_PREFIX + groupChars(syms.map(v => ALPHABET[v]).join(''))
}

export function decodeSetup(text) {
  if (typeof text !== 'string') throw new Error('Setup code must be a string')
  const trimmed = text.trim()
  if (!trimmed) throw new Error('Setup code cannot be empty')
  const upper = trimmed.toUpperCase()
  if (!upper.startsWith(CODE_PREFIX)) {
    const ver = upper.match(/^DA(\d+)-/)
    if (ver) throw new Error(`Unsupported setup code version DA${ver[1]}: expected ${CODE_PREFIX}`)
    throw new Error(`Setup code must start with ${CODE_PREFIX}`)
  }
  const rest = upper.slice(CODE_PREFIX.length)
  if (!rest) throw new Error('Setup code is incomplete')
  if (rest.startsWith('-') || rest.endsWith('-') || rest.includes('--')) {
    throw new Error('Setup code has misplaced hyphens')
  }
  const compact = rest.replaceAll('-', '')
  if (compact.length < 5) throw new Error('Setup code is too short')
  if (compact.length > 23) throw new Error('Setup code is too long')

  const syms = []
  for (const ch of compact) {
    const val = CHAR_VAL.get(ch)
    if (val === undefined) throw new Error(`Setup code contains invalid character '${ch}'`)
    syms.push(val)
  }
  const body = syms.slice(0, -2)
  const gotCheck = (syms[syms.length - 2] << 5) | syms[syms.length - 1]
  if (gotCheck !== crc10(body)) {
    throw new Error('Invalid setup code: checksum mismatch')
  }

  let packed = body.reduce((acc, v) => acc * 32n + BigInt(v), 0n)
  const values = DA1_RADICES.map(radix => {
    const digit = Number(packed % radix)
    packed /= radix
    return digit
  })
  if (packed || (body.length > 3 && !body[0])) throw new Error('Unexpected data in setup code')
  const [mode, wave, pace, entry] = values
  const [brutes, runners, walkers, seed, cash] = values.slice(10)
  return setup({
    mode: MODES[mode], wave: wave + 1, pace: PACES[pace], entry: ENTRIES[entry],
    up: values.slice(4, 10), seed: (seed ^ DEFAULT_SEED) >>> 0, cash,
    mix: walkers + runners + brutes ? [walkers, runners, brutes] : null,
  })
}

export function nextSetup(raw) {
  const s = requireSetup(raw)
  if (s.wave >= MAX_WAVE) return null
  return setup({
    v: VERSION,
    mode: s.mode,
    wave: s.wave + 1,
    seed: s.seed,
    mix: null,
    up: [...s.up],
    pace: 1,
    entry: 'wave',
    cash: s.cash,
  })
}

function formatMix(mix) {
  if (!mix) return 'Standard'
  const parts = []
  for (let i = 0; i < 3; i++) {
    if (mix[i] > 0) parts.push(`${mix[i]} ${MIX_NAMES[i][mix[i] === 1 ? 0 : 1]}`)
  }
  return parts.join(', ')
}

function sameMix(a, b) {
  if (a === b) return true
  if (!a || !b) return false
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

export function changes(a, b) {
  const left = requireSetup(a)
  const right = requireSetup(b)
  const diffs = []
  if (left.mode !== right.mode) diffs.push(`Mode: ${MODE_LABELS[left.mode]} to ${MODE_LABELS[right.mode]}`)
  if (left.wave !== right.wave) diffs.push(`Wave: ${left.wave} to ${right.wave}`)
  if (!sameMix(left.mix, right.mix)) diffs.push(`Mix: ${formatMix(left.mix)} to ${formatMix(right.mix)}`)
  for (let i = 0; i < UP_CAPS.length; i++) {
    if (left.up[i] !== right.up[i]) diffs.push(`${UP_LABELS[i]}: ${left.up[i]} to ${right.up[i]}`)
  }
  if (left.pace !== right.pace) diffs.push(`Pace: ${left.pace}x to ${right.pace}x`)
  if (left.entry !== right.entry) diffs.push(`Entry: ${ENTRY_LABELS[left.entry]} to ${ENTRY_LABELS[right.entry]}`)
  if (left.cash !== right.cash) diffs.push(`Cash: $${left.cash} to $${right.cash}`)
  if (left.seed !== right.seed) diffs.push(`Seed: ${left.seed} to ${right.seed}`)
  return diffs
}

function freezeSetup(patch) {
  const s = setup(patch)
  if (s.mix) Object.freeze(s.mix)
  Object.freeze(s.up)
  return Object.freeze(s)
}

export const PRESETS = Object.freeze([
  Object.freeze({ id: 'horde', label: 'Wave 5 Horde', setup: freezeSetup({ wave: 5, up: [1, 1, 0, 0, 0, 0] }) }),
  Object.freeze({ id: 'pincer', label: 'Wave 6 Pincer', setup: freezeSetup({ wave: 6, up: [1, 1, 0, 0, 1, 0] }) }),
  Object.freeze({ id: 'rush', label: 'Runner Rush', setup: freezeSetup({ wave: 8, mix: [0, 30, 0], up: [0, 1, 1, 1, 0, 0], pace: 2 }) }),
  Object.freeze({ id: 'brutes', label: 'Brute Squad', setup: freezeSetup({ wave: 8, mix: [0, 0, 12], up: [3, 2, 2, 2, 1, 1] }) }),
  Object.freeze({ id: 'signal', label: 'Signal Uplink', setup: freezeSetup({ mode: 'uplink', wave: 5, up: [1, 1, 0, 1, 0, 0] }) }),
])
