import { PRESETS, changes, decodeSetup, encodeSetup, recipe, setup } from '../lab.js'
import { BASE_DMG, createRng, UPGRADES, gunName, gunStats } from '../rules.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const SIDE_NAMES = ['North', 'East', 'South', 'West']
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']
const MAX_SEED = 4294967295

const $ = id => document.getElementById(id)
const num = n => n.toLocaleString('en-US')
const pad2 = n => String(n).padStart(2, '0')
const clampPlayers = n => Math.min(4, Math.max(1, Math.round(Number(n) || 1)))

function parseIntStrict(raw) {
  const text = String(raw ?? '').trim()
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  return Number.isSafeInteger(value) ? value : null
}

function randomSeed(current) {
  return (current + 1 + Math.floor(Math.random() * MAX_SEED)) >>> 0
}

function sameGameplay(a, b) {
  return !changes({ ...a, seed: b.seed }, b).length
}

function activeSides(rec) {
  return Array.isArray(rec.sides) && rec.sides.length ? rec.sides : [0, 1, 2, 3]
}

function formatSides(sides) {
  if (sides.length >= 4) return 'All 4 sides'
  return sides.map(s => SIDE_NAMES[s]).join(' & ')
}

function presetCaption(target) {
  if (target.mix) {
    const parts = []
    if (target.mix[0]) parts.push(`${target.mix[0]}W`)
    if (target.mix[1]) parts.push(`${target.mix[1]}R`)
    if (target.mix[2]) parts.push(`${target.mix[2]}B`)
    if (target.pace !== 1) parts.push(`${target.pace}×`)
    return parts.join(' · ')
  }
  const waveTag = `W${pad2(target.wave)}`
  const upSum = target.up.reduce((a, b) => a + b, 0)
  if (target.mode === 'uplink') return upSum ? `${waveTag} · UPLINK · +${upSum}` : `${waveTag} · UPLINK`
  return upSum ? `${waveTag} · GEAR +${upSum}` : `${waveTag} · SURVIVAL`
}

function signalPath(pace, mode) {
  const cycles = pace === 0.5 ? 2.5 : pace === 1 ? 4.5 : pace === 2 ? 7.5 : 12
  const amp = pace === 0.5 ? 6 : pace === 1 ? 8 : pace === 2 ? 10 : 12
  const pts = []
  const steps = 42
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = 14 + t * 164
    const env = Math.sin(t * Math.PI)
    const carrier = Math.sin(t * Math.PI * 2 * cycles)
    const mod = mode === 'uplink' ? 0.55 + 0.45 * Math.cos(t * Math.PI * 6) : 1
    const y = 36 - carrier * amp * env * mod
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
  }
  return pts.join(' ')
}

function buildSwarmNodes(walkers, runners, brutes, sides, seed) {
  const total = walkers + runners + brutes
  if (!total) return []
  const maxDots = Math.min(total, 44)
  let bDots = brutes ? Math.max(1, Math.round((brutes / total) * maxDots)) : 0
  let rDots = runners ? Math.max(1, Math.round((runners / total) * maxDots)) : 0
  let wDots = walkers ? Math.max(0, maxDots - bDots - rDots) : 0
  if (walkers && wDots === 0 && maxDots >= 3) {
    wDots = 1
    if (rDots >= bDots && rDots > 1) rDots--
    else if (bDots > 1) bDots--
  }
  const kinds = []
  for (let i = 0; i < bDots; i++) kinds.push('brute')
  for (let i = 0; i < rDots; i++) kinds.push('runner')
  for (let i = 0; i < wDots; i++) kinds.push('walker')

  const rng = createRng(seed ^ Math.imul(total, 2654435761))
  const nodes = []
  for (let i = 0; i < kinds.length; i++) {
    const side = sides[i % sides.length]
    const span = 0.08 + rng() * 0.84
    const depth = 3 + rng() * 9
    let x = 118 + depth
    let y = 88 + span * 90
    if (side === 0) {
      x = 122 + span * 176
      y = 84 + depth
    } else if (side === 1) {
      x = 302 - depth
      y = 88 + span * 90
    } else if (side === 2) {
      x = 122 + span * 176
      y = 182 - depth
    }
    nodes.push({ kind: kinds[i], x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 })
  }
  return nodes
}

function renderSwarm(layer, walkers, runners, brutes, sides, seed) {
  layer.replaceChildren()
  for (const node of buildSwarmNodes(walkers, runners, brutes, sides, seed)) {
    let el
    if (node.kind === 'brute') {
      el = document.createElementNS(SVG_NS, 'rect')
      el.setAttribute('x', String(node.x - 2.6))
      el.setAttribute('y', String(node.y - 2.6))
      el.setAttribute('width', '5.2')
      el.setAttribute('height', '5.2')
      el.setAttribute('transform', `rotate(45 ${node.x} ${node.y})`)
      el.setAttribute('fill', '#b79cff')
      el.setAttribute('stroke', '#140b19')
      el.setAttribute('stroke-width', '0.8')
    } else if (node.kind === 'runner') {
      el = document.createElementNS(SVG_NS, 'polygon')
      const { x, y } = node
      el.setAttribute('points', `${x},${y - 2.7} ${x + 2.4},${y + 2.2} ${x - 2.4},${y + 2.2}`)
      el.setAttribute('fill', '#ff5f37')
    } else {
      el = document.createElementNS(SVG_NS, 'circle')
      el.setAttribute('cx', String(node.x))
      el.setAttribute('cy', String(node.y))
      el.setAttribute('r', '1.9')
      el.setAttribute('fill', '#f4e8d0')
      el.setAttribute('fill-opacity', '0.82')
    }
    layer.appendChild(el)
  }
}

export function mountLab({ onSolo, onHost, onApply, onWatch } = {}) {
  const dialog = $('labDialog')
  if (!dialog) throw new Error('Missing #labDialog')

  const el = {
    close: $('labClose'),
    code: $('labCode'),
    load: $('labLoad'),
    copy: $('labCopy'),
    error: $('labError'),
    notice: $('labNotice'),
    presets: $('labPresets'),
    radarTitle: $('labRadarTitle'),
    radarDesc: $('labRadarDesc'),
    waveLine: $('labWaveLine'),
    scopeNote: $('labScopeNote'),
    uplinkRing: $('labUplinkRing'),
    swarm: $('labSwarm'),
    flanks: [0, 1, 2, 3].map(i => $(`labFlank${i}`)),
    ops: [0, 1, 2, 3].map(i => $(`labOp${i}`)),
    totalCount: $('labTotalCount'),
    totalLbl: $('labTotalLbl'),
    heroMeta: $('labHeroMeta'),
    heroTag: $('labHeroTag'),
    heroEntry: $('labHeroEntry'),
    barW: $('labBarWalkers'),
    barR: $('labBarRunners'),
    barB: $('labBarBrutes'),
    prevW: $('labPrevWalkers'),
    prevR: $('labPrevRunners'),
    prevB: $('labPrevBrutes'),
    specCadence: $('labSpecCadence'),
    specScale: $('labSpecScale'),
    specLoadout: $('labSpecLoadout'),
    delta: $('labDelta'),
    wave: $('labWave'),
    waveDown: $('labWaveDown'),
    waveUp: $('labWaveUp'),
    scaleNote: $('labScaleNote'),
    mixDrawer: $('labMixDrawer'),
    mixSummary: $('labMixSummary'),
    mixInputs: [$('labWalkers'), $('labRunners'), $('labBrutes')],
    mixTotal: $('labMixTotal'),
    mixReset: $('labMixReset'),
    gearDrawer: $('labGearDrawer'),
    gearSummary: $('labGearSummary'),
    cash: $('labCash'),
    upgrades: $('labUpgrades'),
    gearWeapon: $('labGearWeapon'),
    gearReset: $('labGearReset'),
    seed: $('labSeed'),
    shuffle: $('labShuffle'),
    footNormal: $('labFootNormal'),
    footRoom: $('labFootRoom'),
    botProfile: $('labBotProfile'),
    watch: $('labWatch'),
    watchMeta: $('labWatchMeta'),
    host: $('labHost'),
    solo: $('labSolo'),
    cancel: $('labCancel'),
    apply: $('labApply'),
  }

  const modeBtns = [...dialog.querySelectorAll('[data-lab-mode]')]
  const playerBtns = [...dialog.querySelectorAll('[data-lab-players]')]
  const entryBtns = [...dialog.querySelectorAll('[data-lab-entry]')]
  const paceBtns = [...dialog.querySelectorAll('[data-lab-pace]')]
  const mixModeBtns = [...dialog.querySelectorAll('[data-lab-mixmode]')]
  const mixStepBtns = [...dialog.querySelectorAll('[data-lab-mixstep]')]
  const cashQuickBtns = [...dialog.querySelectorAll('[data-lab-cash]')]

  const presetItems = PRESETS.map(p => {
    const resolved = setup(p.setup)
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'lab-preset'
    btn.dataset.preset = p.id
    btn.setAttribute('aria-pressed', 'false')
    const title = document.createElement('b')
    title.textContent = p.label
    const sub = document.createElement('small')
    sub.className = 'mono'
    sub.textContent = presetCaption(resolved)
    btn.append(title, sub)
    el.presets.append(btn)
    return { preset: p, resolved, btn }
  })

  const upgradeRows = UPGRADES.map((u, i) => {
    const row = document.createElement('div')
    row.className = 'lab-upg-row'
    const meta = document.createElement('div')
    meta.className = 'lab-upg-meta'
    const name = document.createElement('span')
    name.className = 'lab-upg-name'
    name.textContent = u.name
    const info = document.createElement('span')
    info.className = 'lab-upg-info mono'
    info.textContent = u.info
    meta.append(name, info)

    const pips = document.createElement('span')
    pips.className = 'lab-upg-pips mono'

    const ctrl = document.createElement('div')
    ctrl.className = 'lab-upg-ctrl'
    const down = document.createElement('button')
    down.type = 'button'
    down.className = 'lab-upg-btn mono'
    down.textContent = '−'
    down.setAttribute('aria-label', `Decrease ${u.name}`)
    const up = document.createElement('button')
    up.type = 'button'
    up.className = 'lab-upg-btn mono'
    up.textContent = '+'
    up.setAttribute('aria-label', `Increase ${u.name}`)
    ctrl.append(down, up)

    row.append(meta, pips, ctrl)
    el.upgrades.append(row)
    return { u, i, pips, down, up }
  })

  const state = {
    draft: setup(),
    baseline: setup(),
    room: false,
    players: 1,
    profile: 'steady',
    error: '',
    errorFields: [],
    notice: '',
    codeDirty: false,
  }

  let opener = null
  let shouldRestoreFocus = true
  let backdropDown = false
  let copyTimer = 0

  function clearCopyTimer() {
    if (!copyTimer) return
    clearTimeout(copyTimer)
    copyTimer = 0
    el.copy.textContent = 'COPY'
  }

  function clearInvalid() {
    for (const field of state.errorFields) field.removeAttribute('aria-invalid')
    state.errorFields = []
    state.error = ''
  }

  function setError(message, fields = []) {
    clearInvalid()
    state.error = message || 'Invalid setup value'
    state.notice = ''
    state.errorFields = fields.filter(Boolean)
    for (const field of state.errorFields) field.setAttribute('aria-invalid', 'true')
    renderFeedback()
  }

  function renderFeedback() {
    el.error.hidden = !state.error
    el.error.textContent = state.error
    el.notice.hidden = !state.notice || !!state.error
    el.notice.textContent = state.notice
  }

  function setInputValue(input, value, force = false) {
    if (!force && document.activeElement === input) return
    if (input.value !== String(value)) input.value = String(value)
  }

  function applyValid(next, { resetBaseline = false, notice = '', forceInputs = false } = {}) {
    clearInvalid()
    state.draft = next
    if (resetBaseline) state.baseline = next
    state.codeDirty = false
    state.notice = notice
    render(forceInputs)
  }

  function commitPatch(patch, fields = [], forceInputs = false) {
    try {
      const next = setup({ ...state.draft, ...patch })
      applyValid(next, { forceInputs })
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err), fields)
      return false
    }
  }

  function currentMixCounts() {
    if (state.draft.mix) return state.draft.mix.slice()
    const rec = recipe(state.draft, state.players)
    return [Math.max(0, rec.count - rec.runners - rec.brutes), rec.runners, rec.brutes]
  }

  function render(forceInputs = false) {
    const s = state.draft
    const rec = recipe(s, state.players)
    const walkers = Math.max(0, rec.count - rec.runners - rec.brutes)
    const sides = activeSides(rec)
    const code = encodeSetup(s)
    const stats = gunStats(s.up)
    const weapon = gunName(s.up)
    const upSum = s.up.reduce((a, b) => a + b, 0)

    if (!state.codeDirty) setInputValue(el.code, code, forceInputs || document.activeElement !== el.code)

    for (const item of presetItems) {
      item.btn.setAttribute('aria-pressed', String(sameGameplay(s, item.resolved)))
    }

    el.waveLine.setAttribute('points', signalPath(s.pace, s.mode))
    el.scopeNote.textContent = `${s.pace}× PACE · ${s.mode.toUpperCase()} · SEED ${s.seed}`
    el.uplinkRing.classList.toggle('is-on', s.mode === 'uplink')
    for (let i = 0; i < 4; i++) {
      el.flanks[i].classList.toggle('is-active', sides.includes(i))
      el.ops[i].setAttribute('opacity', i < state.players ? '1' : '0.16')
    }
    renderSwarm(el.swarm, walkers, rec.runners, rec.brutes, sides, s.seed)
    el.radarTitle.textContent = `Relay 07 Wave ${s.wave} ${s.mode} preview`
    el.radarDesc.textContent = `Entry sketch for ${state.players}P from ${formatSides(sides)}. Walkers ${walkers}, runners ${rec.runners}, brutes ${rec.brutes}.`

    el.totalCount.textContent = num(rec.count)
    el.totalLbl.textContent = s.mix ? 'EXACT MIX' : `AT ${state.players}P`
    el.heroMeta.textContent = `WAVE ${pad2(s.wave)} · ${s.mode.toUpperCase()} · ${s.mix ? 'CUSTOM' : 'STANDARD'}`
    el.heroTag.textContent = rec.tag
    el.heroEntry.textContent = `${formatSides(sides)} · ${s.pace}× pace · ${s.mix ? 'fixed counts' : `scaled for ${state.players}P`}`

    const total = Math.max(1, rec.count)
    el.barW.style.width = `${(walkers / total) * 100}%`
    el.barR.style.width = `${(rec.runners / total) * 100}%`
    el.barB.style.width = `${(rec.brutes / total) * 100}%`
    for (const [elCount, count, type] of [[el.prevW, walkers, 'WALKER'], [el.prevR, rec.runners, 'RUNNER'], [el.prevB, rec.brutes, 'BRUTE']]) {
      elCount.textContent = num(count)
      elCount.nextSibling.textContent = ' ' + type + (count === 1 ? '' : 'S')
    }

    el.specCadence.textContent = `${rec.interval.toFixed(2)}s gap · max ${rec.maxAlive} live`
    el.specScale.textContent = `HP ${rec.hpMul.toFixed(2)}× · SPD ${rec.speedMul.toFixed(2)}× · DMG ${rec.dmgMul.toFixed(2)}×`
    const dmg = Math.round(BASE_DMG * stats.dmg)
    const extras = []
    if (stats.pierce) extras.push(`pierce ${stats.pierce}`)
    if (s.up[5]) extras.push('self-revive')
    if (s.cash) extras.push(`$${num(s.cash)}`)
    el.specLoadout.textContent = `${weapon} · ${dmg} dmg · ${stats.mag} mag${extras.length ? ` · ${extras.join(' · ')}` : ''}`

    const diffs = changes(state.baseline, s)
    el.delta.hidden = !diffs.length
    el.delta.textContent = diffs.length ? `CHANGED · ${diffs.join(' · ')}` : ''

    for (const btn of modeBtns) btn.setAttribute('aria-checked', String(btn.dataset.labMode === s.mode))
    for (const btn of playerBtns) btn.setAttribute('aria-checked', String(Number(btn.dataset.labPlayers) === state.players))
    for (const btn of entryBtns) btn.setAttribute('aria-checked', String(btn.dataset.labEntry === s.entry))
    for (const btn of paceBtns) btn.setAttribute('aria-checked', String(Number(btn.dataset.labPace) === s.pace))
    for (const btn of mixModeBtns) btn.setAttribute('aria-checked', String((btn.dataset.labMixmode === 'custom') === Boolean(s.mix)))

    setInputValue(el.wave, s.wave, forceInputs)
    el.waveDown.disabled = s.wave <= 1
    el.waveUp.disabled = s.wave >= 50

    el.scaleNote.textContent = state.room
      ? 'The preview starts at your current room size. Everyone gets the same setup.'
      : s.mix ? 'The enemy counts stay fixed. Choose how many bots to watch.' : 'Watch this many bots. Your live squad size sets the wave count.'

    if (!state.room && s.cash) el.scaleNote.textContent += ' Bots start with this gear. Casual, Steady and Sharp keep their cash. The others spend it on upgrades.'

    el.mixSummary.textContent = s.mix ? `CUSTOM · ${s.mix[0]}W ${s.mix[1]}R ${s.mix[2]}B` : `STANDARD · ${walkers}W ${rec.runners}R ${rec.brutes}B`
    el.mixSummary.classList.toggle('is-set', Boolean(s.mix))
    const shownMix = s.mix || [walkers, rec.runners, rec.brutes]
    for (let i = 0; i < 3; i++) setInputValue(el.mixInputs[i], shownMix[i], forceInputs)
    const mixSum = shownMix[0] + shownMix[1] + shownMix[2]
    el.mixTotal.textContent = s.mix ? `TOTAL ${num(mixSum)} / 600 · EXACT` : `WAVE TOTAL ${num(mixSum)} · SCALES`
    el.mixReset.disabled = !s.mix

    el.gearSummary.textContent = upSum || s.cash ? `${upSum} UPGRADE${upSum === 1 ? '' : 'S'} · $${num(s.cash)}` : 'STOCK · $0'
    el.gearSummary.classList.toggle('is-set', upSum > 0 || s.cash > 0)
    setInputValue(el.cash, s.cash, forceInputs)
    el.gearWeapon.textContent = weapon
    el.gearReset.disabled = upSum === 0 && s.cash === 0
    for (const row of upgradeRows) {
      const lvl = s.up[row.i]
      const cap = row.u.costs.length
      row.pips.textContent = row.u.charge ? (lvl ? '◆ ARMED' : '◇ OFF') : '◆'.repeat(lvl) + '◇'.repeat(cap - lvl)
      row.pips.classList.toggle('is-zero', lvl === 0)
      row.pips.title = row.u.charge ? (lvl ? 'Armed' : 'Off') : (lvl ? `Level ${ROMAN[lvl]}` : 'Level 0')
      row.down.disabled = lvl <= 0
      row.up.disabled = lvl >= cap
    }

    setInputValue(el.seed, s.seed, forceInputs)

    el.footNormal.hidden = state.room
    el.footRoom.hidden = !state.room
    el.botProfile.value = state.profile
    el.watchMeta.textContent = `${state.players}P`

    renderFeedback()
  }

  function applyCode(raw) {
    const text = String(raw ?? '').trim()
    if (!text) {
      state.codeDirty = true
      setError('Paste a DA1- setup code first.', [el.code])
      return false
    }
    try {
      const decoded = decodeSetup(text)
      applyValid(decoded, { resetBaseline: true, notice: 'Setup loaded', forceInputs: true })
      return true
    } catch (err) {
      state.codeDirty = true
      setError(err instanceof Error ? err.message : String(err), [el.code])
      return false
    }
  }

  function readCustomMix() {
    const vals = el.mixInputs.map(input => parseIntStrict(input.value))
    if (vals.some(v => v === null)) {
      setError('Enemy counts must be whole numbers from 0 to 600.', el.mixInputs.filter((_, i) => vals[i] === null))
      return
    }
    commitPatch({ mix: vals }, el.mixInputs)
  }

  function tryLaunch(callback, ...extra) {
    if (state.codeDirty && !applyCode(el.code.value)) {
      if (typeof el.code.focus === 'function') el.code.focus()
      return
    }
    if (state.error) {
      renderFeedback()
      const focusTarget = state.errorFields[0]
      if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus()
      return
    }
    let out
    try {
      out = setup(state.draft)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return
    }
    shouldRestoreFocus = false
    clearCopyTimer()
    if (dialog.open) dialog.close()
    if (typeof callback === 'function') callback(out, ...extra)
  }

  function requestClose() {
    shouldRestoreFocus = true
    if (dialog.open) dialog.close()
  }

  el.close.addEventListener('click', requestClose)
  el.cancel.addEventListener('click', requestClose)

  dialog.addEventListener('cancel', () => {
    shouldRestoreFocus = true
  })

  dialog.addEventListener('mousedown', e => {
    backdropDown = e.target === dialog
  })
  dialog.addEventListener('click', e => {
    if (backdropDown && e.target === dialog && e.detail > 0) requestClose()
    backdropDown = false
  })

  dialog.addEventListener('close', () => {
    clearCopyTimer()
    const target = shouldRestoreFocus ? opener : null
    opener = null
    shouldRestoreFocus = true
    if (target && target.isConnected && typeof target.focus === 'function') target.focus()
  })

  el.code.addEventListener('focus', () => {
    if (typeof el.code.select === 'function') el.code.select()
  })
  el.code.addEventListener('input', () => {
    state.codeDirty = true
  })
  el.code.addEventListener('paste', e => {
    const pasted = e.clipboardData?.getData('text')?.trim()
    if (!pasted) return
    e.preventDefault()
    el.code.value = pasted
    applyCode(pasted)
  })
  el.code.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    applyCode(el.code.value)
  })
  el.load.addEventListener('click', () => applyCode(el.code.value))

  el.copy.addEventListener('click', async () => {
    if (state.error && !state.codeDirty) {
      renderFeedback()
      const focusTarget = state.errorFields[0]
      if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus()
      return
    }
    const code = encodeSetup(state.draft)
    el.code.value = code
    state.codeDirty = false
    clearInvalid()
    clearCopyTimer()
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('no clipboard')
      await navigator.clipboard.writeText(code)
      el.copy.textContent = 'COPIED'
      state.notice = 'Code copied'
    } catch {
      el.code.focus()
      if (typeof el.code.select === 'function') el.code.select()
      el.copy.textContent = 'CTRL+C'
      state.notice = 'Code selected. Press Ctrl+C to copy.'
    }
    renderFeedback()
    copyTimer = setTimeout(() => {
      copyTimer = 0
      el.copy.textContent = 'COPY'
    }, 1800)
  })

  for (const item of presetItems) {
    item.btn.addEventListener('click', () => {
      applyValid(setup(item.preset.setup), { notice: `Preset ${item.preset.label}`, forceInputs: true })
    })
  }

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => commitPatch({ mode: btn.dataset.labMode }))
  }

  for (const btn of playerBtns) {
    btn.addEventListener('click', () => {
      state.players = clampPlayers(btn.dataset.labPlayers)
      render(false)
    })
  }

  for (const btn of entryBtns) {
    btn.addEventListener('click', () => commitPatch({ entry: btn.dataset.labEntry }))
  }

  for (const btn of paceBtns) {
    btn.addEventListener('click', () => commitPatch({ pace: Number(btn.dataset.labPace) }))
  }

  el.waveDown.addEventListener('click', () => {
    if (state.draft.wave > 1) commitPatch({ wave: state.draft.wave - 1 }, [el.wave], true)
  })
  el.waveUp.addEventListener('click', () => {
    if (state.draft.wave < 50) commitPatch({ wave: state.draft.wave + 1 }, [el.wave], true)
  })
  el.wave.addEventListener('input', () => {
    const val = parseIntStrict(el.wave.value)
    if (val === null) {
      setError('Wave must be a whole number from 1 to 50.', [el.wave])
      return
    }
    commitPatch({ wave: val }, [el.wave])
  })

  for (const btn of mixModeBtns) {
    btn.addEventListener('click', () => {
      if (btn.dataset.labMixmode === 'standard') {
        commitPatch({ mix: null }, el.mixInputs, true)
      } else {
        const counts = currentMixCounts()
        if (counts[0] + counts[1] + counts[2] < 1) counts[0] = 1
        commitPatch({ mix: counts }, el.mixInputs, true)
      }
    })
  }

  for (const input of el.mixInputs) {
    input.addEventListener('input', readCustomMix)
  }

  for (const btn of mixStepBtns) {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.labMixstep)
      const delta = Number(btn.dataset.dir)
      const fallback = currentMixCounts()
      const counts = el.mixInputs.map((input, i) => {
        const parsed = parseIntStrict(input.value)
        return parsed === null ? fallback[i] : parsed
      })
      counts[idx] = Math.max(0, Math.min(600, counts[idx] + delta))
      commitPatch({ mix: counts }, el.mixInputs, true)
    })
  }

  el.mixReset.addEventListener('click', () => commitPatch({ mix: null }, el.mixInputs, true))

  el.cash.addEventListener('input', () => {
    const val = parseIntStrict(el.cash.value)
    if (val === null) {
      setError('Starting cash must be a whole number from 0 to 50,000.', [el.cash])
      return
    }
    commitPatch({ cash: val }, [el.cash])
  })

  for (const btn of cashQuickBtns) {
    btn.addEventListener('click', () => commitPatch({ cash: Number(btn.dataset.labCash) }, [el.cash], true))
  }

  for (const row of upgradeRows) {
    row.down.addEventListener('click', () => {
      if (state.draft.up[row.i] <= 0) return
      const up = state.draft.up.slice()
      up[row.i]--
      commitPatch({ up })
    })
    row.up.addEventListener('click', () => {
      if (state.draft.up[row.i] >= row.u.costs.length) return
      const up = state.draft.up.slice()
      up[row.i]++
      commitPatch({ up })
    })
  }

  el.gearReset.addEventListener('click', () => {
    commitPatch({ up: UPGRADES.map(() => 0), cash: 0 }, [el.cash], true)
  })

  el.seed.addEventListener('input', () => {
    const val = parseIntStrict(el.seed.value)
    if (val === null) {
      setError(`Seed must be a whole number from 0 to ${MAX_SEED}.`, [el.seed])
      return
    }
    commitPatch({ seed: val }, [el.seed])
  })

  el.shuffle.addEventListener('click', () => {
    const nextSeed = randomSeed(state.draft.seed)
    commitPatch({ seed: nextSeed }, [el.seed], true)
  })

  el.botProfile.addEventListener('change', () => {
    state.profile = el.botProfile.value
  })

  el.solo.addEventListener('click', () => tryLaunch(onSolo))
  el.host.addEventListener('click', () => tryLaunch(onHost))
  el.apply.addEventListener('click', () => tryLaunch(onApply))
  el.watch.addEventListener('click', () => tryLaunch(onWatch, state.players, state.profile))

  function open(initial, { room = false, players = 1 } = {}) {
    clearCopyTimer()
    clearInvalid()
    state.notice = ''
    state.codeDirty = false
    state.room = Boolean(room)
    state.players = clampPlayers(players)
    let normalized
    try {
      normalized = setup(initial || {})
    } catch (err) {
      normalized = setup()
      state.error = err instanceof Error ? err.message : String(err)
    }
    state.draft = normalized
    state.baseline = normalized
    el.mixDrawer.open = false
    el.gearDrawer.open = false
    render(true)

    if (!dialog.open) {
      opener = document.activeElement
      shouldRestoreFocus = true
      dialog.showModal()
    }
    if (typeof el.close.focus === 'function') el.close.focus()
  }

  function close() {
    clearCopyTimer()
    shouldRestoreFocus = false
    if (dialog.open) dialog.close()
  }

  return { open, close }
}
