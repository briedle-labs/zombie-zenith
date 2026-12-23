import * as THREE from 'three'
import { buildWorld } from './art/world.js'
import { makeSurvivor } from './art/survivor.js'
import {
  clamp, damp, wrap, angleDamp, r2, ARENA, EYE, WALK, WEAPONS,
  REVIVE_REACH, BLEED, ZONE_R, OVERCLOCK, SLOTS, TYPES, UPGRADES, NO_UP, price, upgradeInfo, gunStats, gunLine, joinCash,
} from './rules.js'
import { circleFree } from './arena.js'
import { SHELTER, createCombat, departed, newPlayer, newWorld } from './combat.js'
import { createCoach } from './coach.js'
import { place } from './ears.js'
import { Hearing } from './hearing.js'
import { arm, claimedHits, createBody, nearestSpot, refit, stepBody, strides, syncBody, viewPose } from './operator.js'
import * as sound from './sound.js'
import { addSounds, initAudio, prepareAudio, sfxPlay as sfx, setVolume, setMusic, setPaused, setAmbience, setUplink } from './sound.js'
import { PROTOCOL, cleanName, pack, randomName, unpack } from './wire.js'
import { versionNotice } from './joining.js'
import { lockersLit } from './parts/lockers.js'
import { PICKUPS } from './parts/supplies.js'
import { mountControls } from './screen/controls.js'
import { isPack } from './parts/tide.js'
import * as SCREENS from './screen/index.js'
import { closeCard, showCard, updateCard } from './screen/results.js'
import { TOO_CLOSE, ghostOpacity, labelShows, tipFits } from './screen/clear.js'
import { nextMode, votes } from './parts/again.js'
import { advice } from './debrief.js'
import { inviteLink, invitedRoom, typedRoom } from './invite.js'
import { takeRecords } from './moved.js'
import { claimSeat } from './seat.js'
import { Career, RoomBoard, friendCard, progress } from './career.js'
import { mountFriendsBoard } from './career-ui.js'
import { PRESETS, decodeSetup, encodeSetup, nextSetup } from './lab.js'
import { mountLab } from './lab/controls.js'
import { preview, showResults } from './lab/scorecard.js'
import { stage, deploy, launch, memberChanged, mayAct } from './lab/room.js'
import { seats } from './lab/agents.js'
import { start as startSimulation } from './lab/runner.js'
import { scorecard, TICK } from './lab/result.js'
import { camera, canvas, rand, renderer, scene } from './view/stage.js'
import { buildComposer, composer, grade } from './view/post.js'
import { fireFlash, flash, gunRig, muzzle, muzzleLight, poseGun, torch, updateFlash } from './view/gun.js'
import {
  bloodBurst, crateView, crateViews, impactBurst, particle, puffs, splat, tracer, updateCrates, updateFx, updateZone, zoneGroup,
} from './view/fx.js'
import { acquireZView, headKills, hitZombie, releaseZView, updateHorde, zViews } from './view/horde.js'

const $ = id => document.getElementById(id)
const pick = arr => arr[(Math.random() * arr.length) | 0]
const r3 = v => Math.round(v * 1000) / 1000
const pad2 = n => String(n).padStart(2, '0')
const bestKey = (mode, online) => 'best.' + mode + (online ? '.room' : '.solo')
const fmtTime = s => `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}`
const keep = area => ({
  get(k, d) {
    try {
      const v = area().getItem('deadair.' + k)
      return v === null ? d : JSON.parse(v)
    } catch { return d }
  },
  set(k, v) {
    try {
      area().setItem('deadair.' + k, JSON.stringify(v))
      return true
    } catch { return false }
  },
})
takeRecords()
const store = keep(() => localStorage)
/** Survives a refresh and belongs to this tab alone. */
const tab = keep(() => sessionStorage)

const SLOT_COLORS = [0xff6a3d, 0x74e3cf, 0xffc857, 0xb79cff]
const SLOT_CSS = SLOT_COLORS.map(c => '#' + c.toString(16).padStart(6, '0'))

const MODES = {
  survival: { label: 'SURVIVAL', desc: 'Keep moving and thin out the horde. Spend your earnings on upgrades and grab glowing supply crates.' },
  uplink: { label: 'UPLINK', desc: 'Fight in the orange ring for double points. Fill the signal to revive the squad and overclock every carbine.' },
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']
const settings = {
  sens: clamp(+store.get('sens', 1) || 1, 0.4, 3),
  invertY: store.get('invertY', document.documentElement.hasAttribute('data-invert-y')) === true,
  vol: clamp(+store.get('vol', 0.8), 0, 1),
  music: clamp(+store.get('music', 0.7), 0, 1),
  mode: MODES[store.get('mode', 'survival')] ? store.get('mode', 'survival') : 'survival',
  fx: store.get('fx', 'high') === 'low' ? 'low' : 'high',
  name: cleanName(store.get('name', randomName() + '-' + (1 + ((Math.random() * 9) | 0)))),
}

const previousBests = Object.keys(MODES).flatMap(mode => [false, true].map(online => store.get(bestKey(mode, online), 0)))
const career = new Career(store.get('career', null), Math.max(0, ...previousBests.filter(Number.isSafeInteger)))
career.resume(tab.get('runs', null))
let sharing = false
// Claim one ID before another tab can start a separate career for this file.
let careerSaved = store.set('career', career.save())
if (!store.get('name', '')) store.set('name', settings.name)
let sentCard = false

let combat = null

let W = null
let role = 'solo'
const me = {
  ...createBody(newPlayer(1, settings.name, 0)),
  shake: 0, stepIdx: 0, fov: 72, swayX: 0, swayY: 0, raise: 1,
}
const myRec = () => (W ? W.players.get(me.id) : null)

function freeSlot() {
  const used = new Set([...W.players.values()].map(p => p.slot))
  for (let s = 0; s < 4; s++) if (!used.has(s)) return s
  return 0
}

function emit(ev) {
  handleEvent(ev)
  if (role === 'host' && host) host.broadcast({ t: 'ev', e: ev })
}

function beginRun(countdown) {
  ghosts.clear()
  const players = W.players
  const again = [...W.again ?? []]
  W = newWorld(W.lab ? W.mode : nextMode(W), W.lab)
  W.run = crypto.randomUUID()
  W.players = players
  combat = createCombat(W, { emit, ghosts })
  const spawns = combat.begin(countdown)
  if (!W.lab) for (const p of W.players.values()) if (p.id !== me.id) p.away = SHELTER
  if (role === 'host' && !W.lab) W.board = new RoomBoard(W)
  const restart = { k: 'restart', spawns, run: W.run, mode: W.mode, again }
  if (!W.lab) return emit(restart)
  if (role === 'host') stage(W)
  handleEvent(restart)
  host?.broadcast(pack(W))
}

function applySnap(s) {
  const changedRun = W.run !== s.run
  if (s.lab && changedRun) W.zombies.clear()
  unpack(W, s)
  const now = performance.now()
  for (const e of W.zombies.values()) {
    if (e.pdead && now - e.pdead > 900) {
      e.pdead = 0
      e.pdmg = 0
      headKills.delete(e.id)
    }
  }
  if (W.lab) {
    if (W.phase === 'lobby') {
      if (screen !== 'lobby') returnToLabLobby()
      else if (changedRun) renderRoster()
    } else if ((changedRun || screen === 'lobby') && myRec()) {
      resetLocal(myRec().x, myRec().z)
      enterGame(false)
    }
    return
  }
  if (screen === 'lobby' && W.phase !== 'lobby') enterGame(false)
  else if (screen === 'over' && W.phase !== 'over' && W.phase !== 'lobby') {
    resetLocal(me.x, me.z)
    enterGame(false)
  }
  updateCareer()
}

const updateArt = buildWorld(scene)

function applyQuality() {
  const high = settings.fx === 'high'
  if (high && !composer) buildComposer()
  if (renderer.shadowMap.enabled === high) return false
  renderer.shadowMap.enabled = high
  scene.traverse(o => {
    if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true
  })
  return true
}
applyQuality()

let uiScale = 1
/** Match the drawing to the window, its monitor and how sharp a picture this graphics card can keep up with. */
function fitView() {
  const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight)
  const ratio = Math.min(window.devicePixelRatio || 1, 1.75) * pace.sharpness
  renderer.setPixelRatio(ratio)
  renderer.setSize(w, h, false)
  if (composer) {
    composer.setPixelRatio(ratio)
    composer.setSize(w, h)
  }
  applyViewShift()
  uiScale = clamp(Math.min(w / 1600, h / 900), 1, 2.4)
  document.documentElement.style.setProperty('--ui', uiScale.toFixed(3))
}

// Keep a slow graphics card near 60 frames a second by drawing fewer pixels. Dropping happens once the
// strain lasts. Sharpening waits for the break between waves and for a whole wave with room to spare.
const pace = {
  sharpness: 1, load: 0, strained: 0, peak: 0, waiting: [], free: [],
  gl: renderer.getContext(), timer: renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2'),
}
const SLOW_MS = 14
const EASY_MS = 10.5
const MIN_SHARPNESS = 0.5

function drawTimed(draw) {
  const { gl, timer, waiting, free } = pace
  if (!timer || waiting.length > 5) return draw()
  const query = free.pop() ?? gl.createQuery()
  gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
  draw()
  gl.endQuery(timer.TIME_ELAPSED_EXT)
  waiting.push(query)
}

function keepPace(dt, playing) {
  const { gl, timer, waiting, free } = pace
  while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
    const query = waiting.shift()
    const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
    free.push(query)
    // One stalled frame is a hitch, not a slow card.
    if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) pace.load = damp(pace.load, Math.min(ms, 60), 3, dt)
  }
  if (!playing) {
    pace.strained = 0
    return
  }
  pace.peak = Math.max(pace.peak, pace.load)
  pace.strained = pace.load > SLOW_MS ? pace.strained + dt : 0
  if (pace.strained > 1.5) setSharpness(pace.sharpness * Math.sqrt(EASY_MS / pace.load))
}

function sharpenAfterWave() {
  const want = pace.peak ? Math.min(1, pace.sharpness * Math.sqrt(EASY_MS / pace.peak)) : 1
  if (want > pace.sharpness + 0.07) setSharpness(want)
  pace.peak = 0
}

function setSharpness(want) {
  const next = clamp(Math.round(want * 20) / 20, MIN_SHARPNESS, 1)
  if (Math.abs(next - pace.sharpness) < 0.05) return
  pace.load = pace.peak = pace.strained = 0
  pace.sharpness = next
  fitView()
}

const pViews = new Map()
const survivorArt = SLOT_COLORS.map((hex, slot) => {
  const art = makeSurvivor(slot)
  const parts = []
  art.traverse(o => {
    if (!o.isMesh) return
    if (o.name === 'friendlyBeacon' && o.material && o.material.color) {
      o.material = o.material.clone()
      o.material.color.setHex(hex)
      if (o.material.emissive) o.material.emissive.setHex(hex)
    }
    if (o.name !== 'contactShadow') parts.push([o, o.material])
  })
  // Writing depth keeps an arm in front of a chest from glowing twice as bright.
  const outline = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(0.6), transparent: true, opacity: 0.15 })
  return { art, parts, outline }
})

function inSightLine(p) {
  const dx = p.rx - me.x, dz = p.rz - me.z
  const ahead = -dx * Math.sin(me.yaw) - dz * Math.cos(me.yaw)
  if (ahead < 0 || ahead > 5) return false
  const across = dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)
  const height = me.eye + Math.tan(me.pitch) * ahead
  return Math.abs(across) < 0.42 && height >= 0 && height < (p.state === 'up' ? 1.98 : 0.6)
}

function pView(p) {
  let v = pViews.get(p.id)
  if (v && v.slot === p.slot) return v
  if (v) scene.remove(v.root)
  const root = new THREE.Group()
  root.rotation.order = 'YXZ'
  const { art, parts, outline } = survivorArt[p.slot % survivorArt.length]
  for (const [mesh, material] of parts) mesh.material = material
  if (art.parent) art.parent.remove(art)
  root.add(art)
  root.position.set(p.rx, 0, p.rz)
  scene.add(root)
  v = { root, art, parts, outline, faint: false, slot: p.slot, animT: Math.random() * 5, lx: p.rx, lz: p.rz }
  pViews.set(p.id, v)
  return v
}

const shamblers = []
function spawnShamblers() {
  if (shamblers.length) return
  for (const [z, x0, sp] of [[-9, -6, 0.55], [-14.5, 9, -0.42], [-12.8, -15, 0.35]]) {
    const v = acquireZView('walker')
    shamblers.push({ v, x: x0, z, sp })
  }
}
function clearShamblers() {
  for (const s of shamblers) releaseZView(s.v)
  shamblers.length = 0
}

// The most zombies a late wave shows at once: 36 alive and the bodies still sinking.
const CROWD = 48
/**
 * Draw everything a fight can show once, wherever the camera points. The first draw of a mesh uploads its
 * geometry and textures and finishes its shader, and play is the wrong moment for either.
 */
function warmUp() {
  const crowd = Array.from({ length: CROWD }, () => acquireZView('walker'))
  const cv = crateView({ id: -1, x: 0, z: -30, kind: 'med' })
  const cv2 = crateView({ id: -2, x: 0, z: -30, kind: 'oc' })
  const warm = new THREE.Group()
  for (const { art, parts, outline } of survivorArt) {
    if (!art.parent) warm.add(art)
    for (const [mesh] of parts) {
      const ghost = mesh.clone(false)
      ghost.material = outline
      warm.add(ghost)
    }
  }
  for (const part of screens) for (const o of part.warm?.() ?? []) warm.add(o)
  scene.add(warm)
  const shown = []
  scene.traverse(o => {
    if (o.isLight || (o.visible && !o.frustumCulled)) return
    shown.push([o, o.visible, o.frustumCulled])
    o.visible = true
    o.frustumCulled = false
  })
  if (settings.fx === 'high') {
    renderer.setRenderTarget(composer.readBuffer)
    renderer.compile(scene, camera)
    renderer.setRenderTarget(null)
    composer.render(0)
  } else {
    renderer.compile(scene, camera)
    renderer.render(scene, camera)
  }
  for (const [o, visible, culled] of shown) {
    o.visible = visible
    o.frustumCulled = culled
  }
  for (const v of crowd) releaseZView(v)
  for (const [id, v] of [[-1, cv], [-2, cv2]]) {
    scene.remove(v.root)
    crateViews.delete(id)
  }
  scene.remove(warm)
  warm.clear()
}

let host = null
let client = null
let net = null
/**
 * Loading the network library freezes the page for up to a second, so only a room pays for it, and only
 * once its lobby is on screen. Leaving the lobby clears the timer.
 */
function withNet(open) {
  if (net) return open()
  retryTimer = setTimeout(async () => {
    net = await import('./net.js')
    open()
  }, 50)
}
let roomCode = ''
let joinCode = ''
let joinedAt = 0
/** What the host's lobby says when nothing is happening. */
let hostHint = ''
let retries = 0
let retryTimer = 0
/** The host went home while this guest read the results. */
let roomClosed = false
let leaving = false
let snapT = 0
let stT = 0
const seat = claimSeat({ storage: () => sessionStorage, locks: navigator.locks })
const conn2pid = new Map()
const ghosts = new Map()
let nextPid = 2

function saveCareer() {
  const wasSaved = careerSaved
  tab.set('runs', career.counted())
  careerSaved = store.set('career', career.save())
  if (careerSaved !== wasSaved) showSharing()
  if ($('friendsDialog').open) friends.refresh()
}

function receiveFriends(packet) {
  if (!sharing || !W?.wave || W.lab || !Array.isArray(packet.cards) || packet.cards.length > 4) return
  const updated = career.remember(packet.cards)
  if (career.record(packet.record) || updated) saveCareer()
}

function publishFriends() {
  if (!host || !sharing || !W.board) return
  W.board.sentAt = Math.floor(W.time)
  const packet = W.board.packet(W)
  if (!packet) return
  receiveFriends(packet)
  for (const [cid, id] of conn2pid) {
    const peer = W.players.get(id)
    if (peer?.sharing && peer.card) host.send(cid, packet)
  }
}

function updateCareer() {
  if (!W?.wave || !W.run || W.lab) return
  const p = myRec()
  if (!p || (W.phase === 'over' && !career.runs.has(W.run))) return
  const changed = career.advance(W.run, W.wave, p)
  if (changed) saveCareer()
  if (!sharing) return
  if (role === 'client') {
    if (!W.players.get(1)?.sharing || !p.sharing) sentCard = false
    else if (client && (!sentCard || changed)) {
      client.send({ t: 'profile', card: career.me })
      sentCard = true
    }
  } else if (role === 'host' && W.board) {
    p.card = career.me
    if (changed || W.board.sentAt !== Math.floor(W.time)) publishFriends()
  }
}

function setMemberSharing(p, on) {
  if (p.sharing === on) return
  p.sharing = on
  p.card = null
  if (p.id === 1 && !on) for (const q of W.players.values()) q.card = null
  host?.broadcast(pack(W))
  updateCareer()
}

function setSharing(on) {
  if (role === 'solo' || !W || W.lab) return
  sharing = on
  sentCard = false
  if (role === 'host') setMemberSharing(myRec(), on)
  else client?.send({ t: 'sharing', on })
  showSharing()
}

function showSharing() {
  const available = role !== 'solo' && !!W && !W.lab && !!(client || host)
  const hostOn = role === 'host' ? sharing : W?.players.get(1)?.sharing
  friends.room(available, sharing, hostOn)
}

function teardownNet(quit = false) {
  if (W?.wave && role === 'host' && host) {
    updateCareer()
    host.broadcast(pack(W))
    publishFriends()
  }
  leaving = true
  roomClosed = false
  clearTimeout(retryTimer)
  if (host) host.close()
  if (client) client.close(quit)
  host = null
  client = null
  conn2pid.clear()
  ghosts.clear()
  roomCode = ''
  sharing = sentCard = false
  leaving = false
}

function startHost(lab = null) {
  if (screen !== 'menu') return
  initAudio()
  teardownNet()
  role = 'host'
  me.id = 1
  nextPid = 2
  W = newWorld(lab?.mode ?? settings.mode, lab)
  W.players.set(1, newPlayer(1, settings.name, 0))
  setScreen('lobby')
  lobbyUi('host')
  $('btnStart').disabled = true
  setText($('btnStart'), 'Connecting…')
  setText($('lobbyMsg'), 'Opening a channel on the ridge…')
  withNet(() => (host = net.hostRoom({
    onReady(code) {
      roomCode = code
      showSharing()
      setText($('codeText'), code)
      showInviteLink()
      $('btnStart').disabled = false
      setText($('btnStart'), 'Start')
      hostHint = W.lab ? 'Share this room code. Your squad can retry without rejoining.' : `${inviteLink(location.href, code) ? 'Send your friends the link' : 'Share the code to invite friends'}. Kill cash is split evenly. Spend your share on your own gear.`
      setText($('lobbyMsg'), hostHint)
    },
    onMessage: onHostMessage,
    onLeave: onHostLeave,
    onNotice(text) { if (screen === 'lobby') setText($('lobbyMsg'), text || hostHint) },
    onError(text) {
      host?.close()
      host = null
      showSharing()
      $('btnStart').disabled = false
      setText($('btnStart'), 'Play solo')
      $('lobbyMsg').className = 'msg mono'
      setText($('lobbyMsg'), text + ' You can still start offline.')
    },
  })))
}

function onHostMessage(cid, m) {
  if (!W) return
  if (m.t === 'hello') {
    if (conn2pid.has(cid)) return
    if (m.v !== PROTOCOL) return host.decline(cid, { t: 'bye', reason: 'version', v: PROTOCOL, host: myRec().name })
    const tok = String(m.token || '').slice(0, 16)
    let spawn = null
    let p = [...W.players.values()].find(q => tok && q.token === tok)
    if (p) {
      for (const [c, id] of conn2pid) {
        if (id !== p.id) continue
        conn2pid.delete(c)
        host.decline(c, { t: 'bye', reason: 'moved' })
      }
      p.name = cleanName(m.name)
    } else {
      if (W.players.size >= SLOTS.length) return host.decline(cid, { t: 'full' })
      const ghost = ghosts.get(tok)
      ghosts.delete(tok)
      p = ghost?.player
      if (p) p.name = cleanName(m.name)
      if (ghost?.redeploy && W.phase !== 'over') spawn = combat.respawn(p)
      if (p && [...W.players.values()].some(q => q.slot === p.slot)) p.slot = freeSlot()
      if (!p) {
        p = newPlayer(nextPid++, cleanName(m.name), freeSlot())
        p.token = tok
        ;[p.x, p.z] = W.phase === 'lobby' || W.phase === 'staging' ? SLOTS[p.slot % SLOTS.length] : combat.spawnNear(null)
        if (W.phase !== 'lobby' && W.phase !== 'over') {
          p.hp = 100
          p.cash = W.lab ? W.lab.cash : joinCash(W.wave)
          if (W.lab) p.up = W.lab.up.slice()
        }
      }
      p.rx = p.x
      p.rz = p.z
      W.players.set(p.id, p)
      memberChanged(W, p)
      emit({ k: 'join', name: p.name })
      W.board?.rosterChanged(W)
    }
    conn2pid.set(cid, p.id)
    p.sharing = !W.lab && m.sharing === true
    p.ready = false
    if (!W.lab && W.phase !== 'lobby') p.away = SHELTER
    p.card = null
    host.send(cid, { t: 'welcome', v: PROTOCOL, host: myRec().name, lab: W.lab, id: p.id, mode: W.mode, x: p.x, z: p.z, up: p.up, gun: p.gun, code: roomCode })
    host.send(cid, pack(W))
    if (spawn) host.send(cid, { t: 'ev', e: { k: 'respawn', spawns: { [p.id]: spawn } } })
    return
  }
  const p = W.players.get(conn2pid.get(cid))
  if (!p) return
  if (W.lab) {
    if (m.t === 'sharing' || m.t === 'profile') return
    if (m.t === 'st') deploy(W, p.id, m.run, m.ready)
    if (!mayAct(W, m)) return
  }
  if (m.t === 'sharing') {
    setMemberSharing(p, m.on === true)
  } else if (m.t === 'profile') {
    if (!sharing || !p.sharing || !W.wave || !W.board) return
    const card = friendCard(m.card, p.name)
    if (!card || (p.card && p.card.id !== card.id)) return
    if ([...W.players.values()].some(q => q !== p && q.card?.id === card.id)) return
    p.card = card
    publishFriends()
  } else if (m.t === 'st') {
    if (p.state !== 'dead' && Number.isFinite(m.x) && Number.isFinite(m.z)) {
      p.x = clamp(m.x, -ARENA, ARENA)
      p.z = clamp(m.z, -ARENA, ARENA)
    }
    if (Number.isFinite(m.yaw)) p.yaw = m.yaw
    if (Number.isFinite(m.pitch)) p.pitch = clamp(m.pitch, -1.6, 1.6)
    if (m.ready === true && m.run === W.run) combat?.arrive(p)
    p.firing = !!m.f
    p.reviving = Number.isInteger(m.r) ? m.r : 0
    p.using = String(m.u || '')
    p.held = m.g === p.gun ? p.gun : 0
  } else if (m.t === 'buy') {
    combat.buyUpgrade(p, m.u | 0)
  } else if (m.t === 'act') {
    combat?.act(p, String(m.a), m.v)
  } else if (m.t === 'shot') {
    if (W.lab) {
      p.shots++
      if (Array.isArray(m.h) && m.h.some(h => Array.isArray(h) && W.zombies.has(h[0]))) p.hits++
    }
    const o = Array.isArray(m.o) && m.o.length === 3 && m.o.every(Number.isFinite) ? m.o : null
    const e = Array.isArray(m.e) && m.e.length === 3 && m.e.every(Number.isFinite) ? m.e : null
    if (o && e) {
      const g = m.g === p.gun ? p.gun : 0
      host.broadcast({ t: 'fx', p: p.id, o, e, b: m.b ? 1 : 0, g }, cid)
      remoteShot(p.id, o, e, m.b, g)
    }
    if (Array.isArray(m.h) && W.phase !== 'over') {
      for (const h of claimedHits(p, m.g, m.h)) combat.damageZombie(h.id, h.dmg, h.head, p.id, h.stun)
    }
  }
}

function onHostLeave(cid, goodbye) {
  const pid = conn2pid.get(cid)
  conn2pid.delete(cid)
  if (!W || pid === undefined) return
  const p = W.players.get(pid)
  if (!p) return
  publishFriends()
  W.players.delete(pid)
  memberChanged(W, p)
  if (p.token) ghosts.set(p.token, departed(p, W.time, goodbye))
  emit({ k: 'leave', name: p.name })
}

function startJoin(code) {
  if (screen !== 'menu') return
  initAudio()
  teardownNet()
  role = 'client'
  joinCode = code
  joinedAt = performance.now()
  retries = 0
  W = null
  setScreen('lobby')
  lobbyUi('client')
  setText($('codeText'), code)
  setText($('lobbyMsg'), `Tuning to ${code}…`)
  connectClient()
}

function connectClient() {
  withNet(() => (client = net.joinRoom(joinCode, {
    name: settings.name,
    onStatus(text) { if (!W) setText($('lobbyMsg'), text) },
    async onOpen() {
      const here = client
      here.send({ t: 'hello', v: PROTOCOL, name: settings.name, token: await seat, sharing })
    },
    onMessage: onClientMessage,
    onClose: onClientClose,
  })))
}

function onClientMessage(m) {
  if (!W && m.t !== 'welcome') return
  if (m.t === 'welcome') {
    const notice = versionNotice(PROTOCOL, m.v, m.host && cleanName(m.host))
    if (notice) {
      client.close(true)
      return onClientClose(notice, 'final')
    }
    retries = 0
    $('lost').hidden = true
    lostOpen = false
    roomCode = m.code || joinCode
    const fresh = !W || me.id !== m.id
    me.id = m.id
    if (!W) W = newWorld(m.mode, m.lab)
    sentCard = false
    if (fresh && !W.lab) {
      resetLocal(m.x, m.z)
      // A refreshed page starts bare, and the host remembers what this player bought.
      if (Array.isArray(m.up)) refit(me, m.up)
      if (WEAPONS[m.gun] && m.gun) arm(me, m.up ?? NO_UP, m.gun)
    }
    if (screen === 'lobby') setText($('lobbyMsg'), 'Waiting for the host. Kill cash is split evenly. Spend your share on your own gear.')
    refreshPause()
  } else if (m.t === 'snap') applySnap(m)
  else if (m.t === 'friends') receiveFriends(m)
  else if (m.t === 'ev' && m.e) handleEvent(m.e)
  else if (m.t === 'fx') remoteShot(m.p, m.o, m.e, m.b, m.g)
}

// The last attempt must outlive the host's timeout for a guest's previous connection.
const RECONNECT_DELAYS = [1500, 3000, 6000]
// Likewise for a player whose browser crashed. Their old connection fills the squad until the host gives up on it.
const FULL_FOR = 12000
const FULL_RETRY = 2000
function onClientClose(text, why) {
  client = null
  if (leaving || role !== 'client') return
  if (!W) {
    if (why === 'full' && performance.now() - joinedAt < FULL_FOR) {
      setText($('lobbyMsg'), 'That room is full. Trying again in case someone just dropped…')
      retryTimer = setTimeout(connectClient, FULL_RETRY)
      return
    }
    toTitle()
    menuMessage(text)
    return
  }
  const final = why === 'final' || why === 'closed'
  if (why === 'closed' && W.phase === 'over' && !W.lab) {
    roomClosed = true
    lostOpen = false
    $('lost').hidden = true
    // A guest who was ready for another run still holds the mouse.
    document.exitPointerLock()
    return
  }
  if (!final && retries < RECONNECT_DELAYS.length) {
    const delay = RECONNECT_DELAYS[retries++]
    showLost(`Reconnecting to ${joinCode} (${retries}/${RECONNECT_DELAYS.length})…`, false)
    retryTimer = setTimeout(() => {
      if (role === 'client' && !client) connectClient()
    }, delay)
  } else showLost(text, !final)
}

function netTick(dt) {
  if (role !== 'client') updateCareer()
  if (role === 'host' && host && W) {
    snapT -= dt
    if (snapT <= 0) {
      snapT = 0.05
      host.stream(pack(W))
    }
  } else if (role === 'client' && client && W) {
    stT -= dt
    if (stT <= 0) {
      stT = 0.05
      client.send({ t: 'st', run: W.run, ready: locked(), x: r2(me.x), z: r2(me.z), yaw: r3(me.yaw), pitch: r3(me.pitch), f: me.firing ? 1 : 0, r: me.reviving, u: me.using, g: me.held })
    }
  }
}

// Chrome suspends animation frames in hidden tabs. Keep room traffic and the host simulation alive.
function backgroundTick() {
  if (!document.hidden || !W || role === 'solo') return
  me.firing = false
  me.reviving = 0
  me.using = ''
  if (role === 'host' && screen === 'game') {
    if (W.lab) advanceFight(0.05)
    else {
      syncBody(myRec(), me)
      combat.stepWorld(0.05)
    }
    checkOver()
  }
  netTick(0.05)
}
try {
  const worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' })))
  worker.onmessage = backgroundTick
} catch {
  setInterval(backgroundTick, 50)
}

const ui = {
  priorBest: 0, best: 0, spectating: null, lastCash: -1, gain: 0, gainT: 0, myC: '',
  shopFx: [0, 0, 0, 0, 0, 0], broke: [0, 0, 0, 0, 0, 0],
  deployed: false, hitT: 0, hitFor: 0.16, flashT: 0, overAt: 0, overReady: false, overShown: 0, lastState: 'up', staticLevel: 0, walked: 0, buys: 0, headshots: 0,
  dirs: [0, 0, 0, 0].map(() => ({ a: 0, life: 0 })), dirNext: 0,
  hit: null, downed: null, fall: null, again: false, askedAt: -9,
}

const hearing = new Hearing(sound)
/** Whoever is watching a friend hears what the camera hears. */
function ear() {
  if (!ui.spectating) return me
  const m = camera.matrixWorld.elements
  return { x: camera.position.x, z: camera.position.z, yaw: Math.atan2(m[8], m[10]) }
}
function spatial(x, z) {
  const { x: ex, z: ez, yaw } = ear()
  return place(x - ex, z - ez, yaw)
}
const mateAt = id => {
  const p = W.players.get(id)
  return p ? spatial(p.rx, p.rz) : [0, 0.6, 5, 1]
}

const screens = Object.values(SCREENS)
/** What a screen part can use. The getters always read the current fight. */
const g = {
  get W() { return W }, get me() { return me }, get rec() { return myRec() }, get role() { return role },
  get watch() { return watch }, get clock() { return clock }, get high() { return settings.fx === 'high' },
  act, feed, banner, marker, spatial, sfx, setText, setStyle,
}
for (const part of screens) addSounds(part.sounds ?? {})
const presses = mountControls(screens)

/** Ask the fight for something the player chose to do. Guests ask the host. */
function act(name, value) {
  if (role === 'client') client?.send({ t: 'act', run: W.run, a: name, v: value })
  else if (!watch) combat?.act(myRec(), name, value)
}

function handleEvent(ev) {
  const mine = ev.p === me.id
  for (const part of screens) part.events?.[ev.k]?.(g, ev, mine)
  if (ev.k === 'down' || ev.k === 'fell') noteFall(ev, mine)
  switch (ev.k) {
    case 'restart': {
      const sp = ev.spawns && ev.spawns[me.id]
      sentCard = false
      if (role === 'client') {
        W.run = ev.run
        W.mode = ev.mode ?? W.mode
        W.phase = 'break'
        W.wave = 0
        W.zombies.clear()
        W.crates.clear()
      }
      resetLocal(sp ? sp[0] : me.x, sp ? sp[1] : me.z)
      if (screen === 'over' && role === 'client') enterGame(!!ev.again?.includes(me.id))
      break
    }
    case 'wave':
      banner(`WAVE ${pad2(ev.n)}`, ev.tag)
      sfx.waveStart(ev.n)
      ui.staticLevel = Math.max(ui.staticLevel, 0.22)
      break
    case 'clear':
      banner(`WAVE ${pad2(ev.n)} CLEAR`, `+$${ev.bonus} EACH · PRESS 1–6 TO UPGRADE`, 'clear')
      sfx.waveClear()
      sharpenAfterWave()
      break
    case 'kill':
      hearing.die(ev.id, ear())
      if (ev.head) headKills.add(ev.id)
      if (ev.by === me.id) {
        if (!W.zombies.get(ev.id)?.pdead) killFeedback(ev.head)
        feedKill(ev.pts, ev.head)
      }
      break
    case 'hurt':
      if (!mine) break
      ui.hit = { from: ev.from, x: me.x, z: me.z, yaw: me.yaw, reloading: me.reload > 0 }
      hurtFeedback(ev.from, ev.dmg)
      break
    case 'swipe': {
      const at = spatial(ev.at[0], ev.at[1])
      if (at[2] < 14) sfx.swipe(at)
      break
    }
    case 'down':
      if (!mine) sfx.mateDown(mateAt(ev.p))
      feed(mine ? 'YOU ARE DOWN · CRAWL TO YOUR SQUAD' : `${ev.name} IS DOWN · HOLD E NEAR THEM`, 'warn')
      break
    case 'revive':
      shockFx(ev.at)
      if (mine) feed(`${ev.by} GOT YOU UP`, 'team')
      else if (ev.byId === me.id) feed(`YOU REVIVED ${ev.name} · +$300`, 'pts')
      else feed(`${ev.by} REVIVED ${ev.name}`, 'team')
      break
    case 'wind':
      shockFx(ev.at)
      if (mine) banner('SECOND WIND', `BACK ON YOUR FEET · ${ev.sold ? 'NO MORE UNTIL THE WAVE IS CLEAR' : 'KEY 6 BUYS ANOTHER'}`)
      else feed(`${ev.name} CAUGHT A SECOND WIND`, 'team')
      break
    case 'bled':
      sfx.mateLost(mine ? [0, 0.8, 1, 1] : mateAt(ev.p))
      feed(mine ? 'YOU BLED OUT · BACK NEXT WAVE' : `${ev.name} BLED OUT · BACK NEXT WAVE`, 'warn')
      break
    case 'respawn': {
      const sp = ev.spawns && ev.spawns[me.id]
      if (sp) {
        refit(me, myUp(), sp)
        sfx.respawn()
        banner('BACK ON AIR', 'THE SQUAD PULLED YOU THROUGH')
      }
      break
    }
    case 'buy': {
      const u = UPGRADES[ev.u]
      if (!u) break
      if (mine) {
        const rec = myRec()
        const up = (rec ? rec.up : NO_UP).slice()
        up[ev.u] = ev.lvl
        if (rec) rec.up = up
        refit(me, up)
        sfx.buy()
        ui.buys++
        ui.shopFx[ev.u] = 1
        if (ev.lvl) feed(`${u.name}${u.charge ? ' READY' : ' ' + ROMAN[ev.lvl]}`, 'pts')
      } else feed(`${ev.name} BOUGHT ${u.name}`, 'team')
      break
    }
    case 'pickup':
      if (mine) {
        sfx.pickup()
        feed(PICKUPS[ev.kind].got, 'pts')
      } else feed(`${ev.name} GRABBED ${PICKUPS[ev.kind].grabbed}`, 'team')
      break
    case 'tx':
      banner('TRANSMISSION SENT', `SQUAD REVIVED · FULL HEAL · OVERCLOCK ${OVERCLOCK}s · +$500`)
      sfx.transmit()
      break
    case 'join':
      feed(`${ev.name} JOINED THE FREQUENCY`, 'team')
      if (screen === 'lobby') renderRoster()
      break
    case 'leave':
      feed(`${ev.name} DROPPED · SIGNAL HOLDING`, 'warn')
      break
    case 'hold':
      feed(`HOLDING FOR ${ev.name} TO RECONNECT`, 'warn')
      break
  }
}

/** Remember what the results card will say about the end. */
function noteFall(ev, mine) {
  ui.fall = ev
  if (mine && ui.hit) ui.downed = { ...ui.hit, type: ev.type }
}

function shockFx(at) {
  if (!Array.isArray(at)) return
  const [x, z] = at
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2
    puffs.emit(x + Math.cos(a) * 0.4, 0.3, z + Math.sin(a) * 0.4, Math.cos(a) * 6, rand(0.2, 0.7), Math.sin(a) * 6, rand(0.45, 0.7), 0.5, 0.9, 0.85, 0)
  }
  for (let i = 0; i < 26; i++) particle(x, 1, z, rand(-3.2, 3.2), rand(1, 4.2), rand(-3.2, 3.2), rand(0.3, 0.7), 0.6, 1, 0.92, 6)
  const from = spatial(x, z)
  if (from[2] < 30) sfx.shock(from)
}

function killFeedback(head) {
  sfx.kill(head)
  me.punch = 1
  ui.hitT = ui.hitFor = head ? 0.4 : 0.3
  const h = $('hit')
  h.classList.toggle('head', !!head)
  h.classList.add('kill')
}

function hurtFeedback(from, dmg) {
  sfx.hurt(dmg)
  ui.flashT = Math.min(1, 0.45 + dmg / 40)
  me.shake = Math.min(1.2, me.shake + dmg / 25)
  const dx = from[0] - me.x, dz = from[1] - me.z
  const fwd = -dx * Math.sin(me.yaw) - dz * Math.cos(me.yaw)
  const right = dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)
  const slot = ui.dirs[ui.dirNext]
  ui.dirNext = (ui.dirNext + 1) % ui.dirs.length
  slot.a = Math.atan2(right, fwd)
  slot.life = 1
}

function remoteShot(pid, o, e, blood, gun = 0) {
  if (!Array.isArray(o) || !Array.isArray(e)) return
  _a.set(o[0], o[1], o[2])
  _b.set(e[0], e[1], e[2])
  const G = WEAPONS[gun] ?? WEAPONS[0]
  tracer(_a, _b)
  const fan = G.cone * _a.distanceTo(_b)
  for (let i = 0; i < 2 && fan; i++) tracer(_a, _v.set(_b.x + rand(-fan, fan), _b.y + rand(-fan, fan), _b.z + rand(-fan, fan)))
  if (blood) {
    bloodBurst(_b, _v.subVectors(_b, _a).normalize(), false)
    if (Math.random() < 0.3) splat(_b.x, _b.z, rand(0.35, 0.6))
  } else impactBurst(_b, 'box')
  sfx.remoteShot(spatial(o[0], o[2]), G.id)
  const v = pViews.get(pid)
  if (v) v.fireT = 0.15
}

const keys = new Set()
let mouseDown = false
let aimDown = false
let lockPending = false
let lostOpen = false
let screen = 'menu'
let clock = 0
let menuShift = 0.2
const _o = new THREE.Vector3()
const _d = new THREE.Vector3()
const _m = new THREE.Vector3()
const _e = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _v = new THREE.Vector3()

const locked = () => document.pointerLockElement === canvas
const inputActive = () => screen === 'game' && !lostOpen && locked()

function resetLocal(x, z) {
  accumulator = 0
  ui.priorBest = ui.best = Number(store.get(bestKey(W.mode, role !== 'solo'), 0)) || 0
  mouseDown = aimDown = false
  keys.clear()
  $('feed').replaceChildren()
  $('banner').classList.remove('show')
  banners.length = bannerFree = 0
  ui.walked = ui.buys = ui.headshots = ui.hitT = ui.flashT = 0
  ui.shopFx.fill(0)
  ui.broke.fill(0)
  for (const d of ui.dirs) d.life = 0
  const player = myRec() ?? newPlayer(me.id, settings.name, 0)
  const reset = createBody({ ...player, x, z, yaw: 0, pitch: 0, up: W.lab ? player.up : NO_UP }, W.lab?.seed)
  Object.assign(me, reset, { shake: 0, stepIdx: 0, swayX: 0, swayY: 0, raise: 1 })
  reloadRequested = false
  ui.lastCash = -1
  ui.gain = ui.gainT = 0
  headKills.clear()
  ui.overAt = 0
  ui.overReady = false
  ui.hit = ui.downed = ui.fall = null
  ui.askedAt = -9
  ui.lastState = 'up'
  ui.staticLevel = 0
  hearing.reset()
  for (const v of zViews.values()) releaseZView(v)
  zViews.clear()
  canvas.style.filter = ''
  for (const part of screens) part.reset?.(g)
}


const myUp = () => {
  const p = myRec()
  return p ? p.up : NO_UP
}

function nearbyDowned(r) {
  let best = null
  let bd = r * r
  for (const p of W.players.values()) {
    if (p.id === me.id || p.state !== 'down') continue
    const d2 = (p.rx - me.x) ** 2 + (p.rz - me.z) ** 2
    if (d2 < bd) {
      bd = d2
      best = p
    }
  }
  return best
}

let reloadRequested = false

function weaponEffects(rec, { reload, shot }, simulated = false) {
  if (rec.id !== me.id) {
    if (shot) {
      const range = shot.end
      const point = ['x', 'y', 'z'].map(k => shot.o[k] + shot.d[k] * range)
      remoteShot(rec.id, [shot.o.x, shot.o.y, shot.o.z], point, shot.hits.length, shot.gun)
    }
    return
  }
  const G = WEAPONS[shot?.gun ?? me.held]
  if (reload) G.shells ? sfx.shell(reload) : sfx.reload(reload)
  if (!shot) return
  _o.copy(shot.o)
  _d.copy(shot.d)
  // A round fired from inside a zombie ends at the eye. Draw it far enough out to see.
  _e.copy(_o).addScaledVector(_d, Math.max(0.6, shot.end))
  muzzle.getWorldPosition(_m)
  muzzleLight.position.copy(_m)
  tracer(_m, _e)
  // Two pellets from either side of the ring show how wide the blast went.
  for (const ray of [shot.rays[3], shot.rays[7]]) {
    if (!ray) continue
    _a.copy(_o).addScaledVector(ray.d, Math.max(0.6, ray.end))
    tracer(_m, _a)
    if (ray.kind !== 'none') impactBurst(_a, ray.kind)
  }
  const hits = []
  if (shot.hits.length) {
    const head = shot.hits[0].head
    sfx.hit(head)
    if (head) ui.headshots++
    ui.hitT = ui.hitFor = 0.16
    $('hit').classList.toggle('head', head)
    $('hit').classList.remove('kill')
  }
  for (const h of shot.hits) {
    const z = h.zombie
    const dmg = h.dmg
    _a.copy(_o).addScaledVector(_d, Math.max(0.6, h.t))
    bloodBurst(_a, _d, h.head)
    if (Math.random() < 0.35) splat(_a.x + _d.x * 0.7, _a.z + _d.z * 0.7, rand(0.35, 0.65))
    hitZombie(z.id, _d, { head: h.head, at: _a })
    if (role === 'client') {
      const now = performance.now()
      z.pdmg = (now - z.pdmgT < 600 ? z.pdmg : 0) + dmg
      z.pdmgT = now
      if (z.hp - z.pdmg <= 0 && !z.pdead) {
        z.pdead = now
        hearing.die(z.id, ear())
        if (h.head) headKills.add(z.id)
        killFeedback(h.head)
      }
      hits.push([z.id, dmg, h.head ? 1 : 0])
    } else if (!simulated) combat.damageZombie(z.id, dmg, h.head, me.id, h.stun)
  }
  if (shot.kind !== 'none') impactBurst(_e, shot.kind)
  const o = [r2(_m.x), r2(_m.y), r2(_m.z)], e = [r2(_e.x), r2(_e.y), r2(_e.z)]
  const b = shot.hits.length ? 1 : 0
  if (role === 'client' && client) client.send({ t: 'shot', run: W.run, o, e, b, g: shot.gun, h: hits })
  else if (role === 'host' && host) host.broadcast({ t: 'fx', p: me.id, o, e, b, g: shot.gun })
  sfx.shot((rec.oc > 0 ? 1.1 : 1) * (1 + 0.05 * rec.up[0]), G.id)
  if (G.shells) sfx.pump(me.fireCd)
  if (!(rec.oc > 0) && me.mag < G.low) sfx.lowAmmo(me.mag)
  fireFlash()
}

function updateLocal(dt) {
  const p = myRec()
  if (!p || W.phase === 'over') return
  const key = (main, alt) => Number(keys.has(main) || keys.has(alt))
  const input = inputActive() ? {
    forward: key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown'),
    strafe: key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft'),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    revive: keys.has('KeyE'), fire: mouseDown, aim: aimDown, reload: reloadRequested,
  } : {}
  reloadRequested = false
  const event = stepBody(W, me, input, dt, role === 'client')
  ui.walked += Math.hypot(me.vx, me.vz) * dt
  if (role !== 'client') {
    syncBody(p, me)
    p.shots = me.shots
    p.hits = me.hits
  }
  weaponEffects(p, event)
}

function updateCamera(dt) {
  const rec = myRec()
  const state = rec ? rec.state : 'up'
  ui.spectating = null
  if (state === 'dead' && W.phase !== 'over') {
    let watch = null
    for (const p of W.players.values()) if (p.id !== me.id && p.state !== 'dead' && (!watch || (p.state === 'up' && watch.state !== 'up'))) watch = p
    ui.spectating = watch
  }
  if (ui.spectating) {
    const p = ui.spectating
    const a = clock * 0.22
    let r = 3.8
    while (r > 1.2 && !circleFree(p.rx + Math.sin(a) * r, p.rz + Math.cos(a) * r, 0.3)) r -= 0.6
    camera.position.set(p.rx + Math.sin(a) * r, 2.6, p.rz + Math.cos(a) * r)
    camera.lookAt(p.rx, 1, p.rz)
    if (Math.abs(camera.fov - 72) > 0.01) {
      me.fov = camera.fov = 72
      camera.updateProjectionMatrix()
    }
    gunRig.visible = false
    return
  }
  const speed = Math.hypot(me.vx, me.vz)
  const sf = Math.min(1, speed / WALK)
  const stepIdx = Math.floor(me.bob / Math.PI)
  if (stepIdx !== me.stepIdx) {
    me.stepIdx = stepIdx
    if (sf > 0.2) sfx.step(me.sprint)
  }
  me.shake = damp(me.shake, 0, 7, dt)
  me.raise = damp(me.raise, 0, 7, dt)
  me.swayX = damp(me.swayX, 0, 10, dt)
  me.swayY = damp(me.swayY, 0, 10, dt)
  const { x, y, z, pitch, yaw, roll, bobX, bobY } = viewPose(me, state)
  const sh = me.shake * 0.05
  camera.position.set(x + rand(-sh, sh), y + rand(-sh, sh), z)
  camera.rotation.set(pitch, yaw, roll)
  const fov = (me.sprint ? 79 : 72 + (WEAPONS[me.held].fov - 72) * me.ads) + me.punch * 2.2
  if (Math.abs(me.fov - fov) > 0.01) {
    me.fov = damp(me.fov, fov, 8, dt)
    camera.fov = me.fov
    camera.updateProjectionMatrix()
  }
  poseGun(me, state, bobX, bobY)
}

function updateViews(dt) {
  updateHorde(W, dt, z => {
    hearing.groan(z, ear())
  })

  for (const p of W.players.values()) {
    if (p.id === me.id) continue
    const v = pView(p)
    v.animT += dt
    const moved = Math.hypot(p.rx - v.lx, p.rz - v.lz) / Math.max(dt, 1e-3)
    v.lx = p.rx
    v.lz = p.rz
    v.root.position.set(p.rx, 0, p.rz)
    const d = Math.hypot(p.rx - me.x, p.rz - me.z)
    v.root.visible = d > 0.49
    const faint = d < TOO_CLOSE + (v.faint ? 0.15 : 0) || inSightLine(p)
    v.outline.opacity = ghostOpacity(d)
    if (v.faint !== faint) {
      for (const [mesh, material] of v.parts) mesh.material = faint ? v.outline : material
      v.faint = faint
    }
    v.root.rotation.y = p.ryaw + Math.PI
    v.root.rotation.x = damp(v.root.rotation.x, p.state === 'up' ? 0 : -1.25, 6, dt)
    if (v.fireT > 0) v.fireT -= dt
    v.art.userData.animate(v.animT, p.state !== 'dead' && moved > 0.6, p.state !== 'dead' && (p.firing || v.fireT > 0))
  }
  for (const [id, v] of pViews) {
    if (W.players.has(id) && id !== me.id) continue
    scene.remove(v.root)
    pViews.delete(id)
  }

  updateCrates(W, clock, dt)
  updateZone(W, clock, dt)
  updateFlash(me, dt)
  for (const part of screens) part.view?.(g, dt)
}

function smoothRemote(dt) {
  for (const z of W.zombies.values()) {
    if (role === 'client') {
      // A leap covers a metre between snapshots, and has to touch down where it lands.
      const k = z.st === 'leap' || z.st === 'land' ? 26 : 12
      z.rx = damp(z.rx, z.x, k, dt)
      z.rz = damp(z.rz, z.z, k, dt)
      z.ryaw = angleDamp(z.ryaw, z.yaw, 12, dt)
      z.t += dt
    } else {
      z.rx = z.x
      z.rz = z.z
      z.ryaw = z.yaw
    }
  }
  for (const p of W.players.values()) {
    if (p.id === me.id) {
      p.rx = me.x
      p.rz = me.z
      continue
    }
    p.rx = damp(p.rx, p.x, 14, dt)
    p.rz = damp(p.rz, p.z, 14, dt)
    p.ryaw = angleDamp(p.ryaw, p.yaw, 14, dt)
  }
}

function checkOver() {
  if (W.phase === 'over' && screen === 'game' && !ui.overAt) startOverSequence()
}

function ambientAudio(dt) {
  const rec = myRec()
  hearing.update(dt, W, ear(), rec)
  me.shake += hearing.tremor
  const inZone = !!(W.zone && rec && rec.state === 'up' && (me.x - W.zone.x) ** 2 + (me.z - W.zone.z) ** 2 < ZONE_R * ZONE_R && W.phase === 'wave')
  setUplink(inZone, W.zone ? W.zone.charge : 0)
}

const textCache = new WeakMap()
function setText(el, s) {
  if (textCache.get(el) === s) return
  textCache.set(el, s)
  el.textContent = s
}
function setStyle(el, prop, v) {
  if (el.style[prop] !== v) el.style[prop] = v
}

// A respawn and a clear can land on the same tick. Give each one time to be read.
const banners = []
let bannerFree = 0
function banner(title, sub, look = '') {
  banners.push([title, sub || '', look])
  if (banners.length > 3) banners.shift()
}
function updateBanner() {
  if (!banners.length || clock < bannerFree) return
  const [title, sub, look] = banners.shift()
  const b = $('banner')
  setText($('bannerTitle'), title)
  setText($('bannerSub'), sub)
  b.className = 'banner ' + look
  void b.offsetWidth
  b.classList.add('show')
  bannerFree = clock + (banners.length ? 1.1 : 1.6)
}

const FEED_LIFE = 3300
function feed(text, cls) {
  const f = $('feed')
  const d = document.createElement('div')
  d.className = cls || 'pts'
  d.textContent = text
  f.appendChild(d)
  while (f.children.length > 5) f.firstChild.remove()
  d._timer = setTimeout(() => d.remove(), FEED_LIFE)
  return d
}

let spree = null
/** Kills in quick succession build one line instead of burying the squad's messages. */
function feedKill(pts, head) {
  const now = performance.now()
  if (!spree?.el.isConnected || now - spree.at > 1400) spree = { el: feed('', 'pts'), kills: 0, heads: 0, pts: 0 }
  spree.at = now
  spree.kills++
  spree.pts += pts
  if (head) spree.heads++
  const { el, kills, heads } = spree
  const aim = !heads ? '' : kills === 1 ? ' · HEADSHOT' : ` · ${heads} HEADSHOT${heads === 1 ? '' : 'S'}`
  el.textContent = `+${spree.pts} PTS${kills > 1 ? ` · ${kills} KILLS` : ''}${aim}`
  el.className = head ? 'head' : 'pts'
  if (kills === 1) return
  clearTimeout(el._timer)
  el._timer = setTimeout(() => el.remove(), FEED_LIFE)
  for (const a of el.getAnimations()) a.currentTime = 300
  el.animate([{ transform: 'scale(1.14)' }, { transform: 'none' }], 160)
}

const coach = createCoach(store.get('learned', []), ids => store.set('learned', ids))
function updateHint(rec, affordable, busy) {
  let nearest = Infinity
  for (const z of W.zombies.values()) if (!z.pdead) nearest = Math.min(nearest, Math.hypot(z.rx - me.x, z.rz - me.z))
  const line = W.lab || !rec || !ui.deployed || rec.state === 'dead' ? '' : coach({
    up: rec.state === 'up', hp: rec.hp, kills: rec.kills, headshots: ui.headshots, cash: rec.cash, affordable, nearest, busy,
    walked: ui.walked, buys: ui.buys, sprinting: me.sprint, gun: me.gun, held: me.held, lockers: lockersLit(W), resting: W.phase === 'break' && W.wave > 0,
    outsideRing: !!W.zone && Math.hypot(me.x - W.zone.x, me.z - W.zone.z) > ZONE_R, transmissions: W.tx, pack: isPack(W.wave),
  })
  const h = $('hint')
  if (line && h._html !== line) h.innerHTML = h._html = line
  setStyle(h, 'opacity', line && tipFits(W, rec) ? '1' : '0')
}

const markerEls = new Map()
function marker(key, cls, html, x, y, z, edge, color) {
  let el = markerEls.get(key)
  if (!el) {
    el = document.createElement('div')
    $('markers').appendChild(el)
    markerEls.set(key, el)
  }
  if (color && el._c !== color) {
    el.style.setProperty('--c', color)
    el._c = color
  }
  el.className = 'mk mono ' + cls
  if (el._html !== html) {
    el.innerHTML = html
    el._html = html
  }
  el._seen = true
  _v.set(x, y, z).project(camera)
  let sx = _v.x, sy = _v.y
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
    setStyle(el, 'display', 'none')
    return
  }
  const behind = _v.z > 1
  if (behind) {
    sx = -sx
    sy = -sy
    if (Math.abs(sy) < 0.3) sy = -0.85
  }
  const limitX = 1 - Math.min(0.4, (cls === 'down' ? 196 : 124) * uiScale / window.innerWidth)
  // Labels along the bottom sit above the open armory.
  const limitY = 1 - Math.min(0.52, (sy < 0 && !$('shop').hidden ? 352 : 216) * uiScale / window.innerHeight)
  const onScreen = !behind && Math.abs(sx) < limitX && Math.abs(sy) < limitY
  if (!onScreen) {
    if (!edge) {
      setStyle(el, 'display', 'none')
      return
    }
    const m = Math.max(Math.abs(sx) / limitX, Math.abs(sy) / limitY, 1e-3)
    sx /= m
    sy /= m
  }
  setStyle(el, 'display', '')
  const px = (sx * 0.5 + 0.5) * window.innerWidth
  const py = (-sy * 0.5 + 0.5) * window.innerHeight
  el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`
  const off = Math.hypot(px / window.innerHeight - 0.5 * window.innerWidth / window.innerHeight, (py - 16 * uiScale) / window.innerHeight - 0.5)
  setStyle(el, 'opacity', labelShows(cls, off, me.ads).toFixed(2))
}

function updateHud(dt) {
  const rec = myRec()
  const state = rec ? rec.state : 'up'
  // Someone who joins to find the squad already beaten has not played this wave.
  if (!W.lab && W.wave > ui.best && (W.phase !== 'over' || career.runs.has(W.run))) {
    ui.best = W.wave
    store.set(bestKey(W.mode, role !== 'solo'), ui.best)
  }
  setText($('waveNum'), pad2(W.lab?.wave ?? Math.max(1, W.wave)))
  const sub = W.phase === 'wave' ? `${W.left} LEFT`
    : W.phase === 'break' ? `${W.lab ? 'START' : W.wave ? 'NEXT WAVE' : 'ON AIR'} IN ${Math.max(0, Math.ceil(W.timer))}`
    : W.phase === 'staging' ? 'DEPLOYING' : W.won ? 'CLEARED' : 'SIGNAL LOST'
  setText($('waveSub'), sub)

  const obj = $('obj')
  if (W.zone) {
    obj.hidden = false
    const pct = Math.floor(W.zone.charge * 100)
    const inside = state === 'up' && (me.x - W.zone.x) ** 2 + (me.z - W.zone.z) ** 2 < ZONE_R * ZONE_R
    setText($('objText'), W.phase !== 'wave' ? `UPLINK ${pct}% · STANDBY` : W.zone.hot ? `TRANSMITTING ${pct}%${W.zone.hot > 1 ? ` · ×${W.zone.hot}` : ''}` : `UPLINK ${pct}% · HOLD THE RING`)
    setStyle($('objBar'), 'width', pct + '%')
    obj.classList.toggle('hot', !!W.zone.hot)
    if (!inside) marker('zone', 'uplink', `<div class="ic"></div><span>UPLINK ${Math.round(Math.hypot(W.zone.x - me.x, W.zone.z - me.z))}m</span>`, W.zone.x, 2.4, W.zone.z, true)
  } else obj.hidden = true

  let nearest = null
  let nearDist = Infinity
  for (const c of W.crates.values()) {
    const d = Math.hypot(c.x - me.x, c.z - me.z)
    if (d < nearDist && rec && PICKUPS[c.kind].wants(rec)) {
      nearest = c
      nearDist = d
    }
  }
  for (const c of W.crates.values()) {
    const d = Math.round(Math.hypot(c.x - me.x, c.z - me.z))
    marker('c' + c.id, 'crate', `<div class="ic"></div><span>${PICKUPS[c.kind].label} · ${d}m</span>`, c.x, 1.4, c.z, c === nearest)
  }

  const near = state === 'up' ? nearbyDowned(REVIVE_REACH) : null
  const spot = nearestSpot(W, rec, me)
  const team = []
  for (const p of W.players.values()) {
    if (p.id === me.id) continue
    const d = Math.hypot(p.rx - me.x, p.rz - me.z)
    const c = SLOT_CSS[p.slot % SLOT_CSS.length]
    if (p.state === 'down') {
      const bar = p.revive > 0 ? `<div class="hp"><i style="width:${Math.round(p.revive * 100)}%"></i></div>` : ''
      marker('p' + p.id, hearing.ping === p.id ? 'down ping' : 'down', `<div class="ic"></div><span>${p.name} · ${Math.max(0, Math.ceil(p.bleed))}s · ${Math.round(d)}m</span>${bar}`, p.rx, 1.2, p.rz, true)
    } else if (p.state === 'up') {
      marker('p' + p.id, 'ally', `<span>${p.name}</span><div class="hp"><i style="width:${Math.round(p.hp)}%"></i></div>`, p.rx, 2.15, p.rz, false, c)
    }
    const fill = p.state === 'up' ? Math.round(p.hp) : p.state === 'down' ? Math.round(clamp(p.bleed / BLEED, 0, 1) * 100) : 0
    team.push(`<div class="${p.state}" style="--c:${c}">${p.name}<i><s style="width:${fill}%"></s></i>${p.state === 'up' ? Math.round(p.hp) : p.state === 'down' ? 'DOWN' : 'OUT'}</div>`)
  }
  // Markers no part asks for this frame are removed below.
  for (const part of screens) part.hud?.(g, dt)
  for (const [key, el] of markerEls) {
    if (el._seen) el._seen = false
    else {
      el.remove()
      markerEls.delete(key)
    }
  }
  const teamHtml = team.join('')
  const teamEl = $('team')
  if (teamEl._html !== teamHtml) {
    teamEl.innerHTML = teamHtml
    teamEl._html = teamHtml
  }

  const hp = rec ? Math.max(0, Math.round(rec.hp)) : 100
  setText($('hpNum'), String(hp))
  setStyle($('hpFill'), 'width', hp + '%')
  $('hpBar').classList.toggle('low', hp < 35)
  setText($('meName'), `${watch ? rec.name : settings.name}${state === 'down' ? ' · DOWN' : state === 'dead' ? ' · OUT' : ''}`)
  const myC = SLOT_CSS[(rec ? rec.slot : 0) % SLOT_CSS.length]
  if (ui.myC !== myC) {
    $('meName').style.setProperty('--c', myC)
    ui.myC = myC
  }
  setText($('score'), String(rec ? rec.score : 0))
  setText($('kills'), `${rec ? rec.kills : 0} KILL${rec?.kills === 1 ? '' : 'S'}`)

  const up = rec ? rec.up : NO_UP
  const G = WEAPONS[me.held]
  const fewLeft = me.mag <= G.low
  const oc = rec && rec.oc > 0
  $('hud').classList.toggle('spectating', !!ui.spectating)
  setText($('mag'), oc ? '∞' : String(me.mag))
  setText($('magMax'), '/ ' + (me.held ? me.reserve : gunStats(up).mag))
  $('ammo').classList.toggle('low', !oc && fewLeft)
  setStyle($('rlBar'), 'width', me.reload > 0 ? `${Math.round((1 - me.reload / me.reloadLen) * 100)}%` : '0%')
  $('oc').hidden = !oc
  if (oc) setText($('oc'), W.phase === 'wave' ? `OVERCLOCK ${rec.oc.toFixed(1)}s` : `OVERCLOCK ${rec.oc.toFixed(1)}s · HELD`)
  setText($('weapon'), gunLine(up, me))

  const cash = rec ? rec.cash : 0
  if (ui.lastCash >= 0 && cash > ui.lastCash) {
    ui.gain += cash - ui.lastCash
    ui.gainT = 1.3
    $('cash').animate([{ color: '#fff6dc', transform: 'scale(1.1)' }, {}], 240)
  } else if (cash < ui.lastCash) $('cash').animate([{ color: '#ff8a5c', transform: 'scale(0.92)' }, {}], 320)
  if (cash !== ui.lastCash) setText($('cash'), '$' + cash.toLocaleString('en-US'))
  ui.lastCash = cash
  if (ui.gainT > 0) ui.gainT -= dt
  else ui.gain = 0
  setText($('cashGain'), ui.gain ? '+' + ui.gain : '')
  setStyle($('cashGain'), 'opacity', ui.gainT > 0 ? Math.min(1, ui.gainT * 2.5).toFixed(2) : '0')
  const shopOpen = state !== 'dead' && W.phase !== 'over' && ((W.phase === 'break' && W.wave > 0) || keys.has('Tab'))
  $('shop').hidden = !shopOpen
  let affordable = 0
  for (let i = 0; i < UPGRADES.length; i++) {
    const u = UPGRADES[i]
    const cost = price(rec ?? { up }, i)
    const can = cost !== Infinity && cash >= cost && state !== 'dead'
    if (can) affordable++
    ui.shopFx[i] = Math.max(0, ui.shopFx[i] - dt * 2.5)
    ui.broke[i] = Math.max(0, ui.broke[i] - dt)
    if (!shopOpen) continue
    const el = shopCards[i]
    const lvl = up[i] || 0
    el.classList.toggle('afford', can)
    el.classList.toggle('max', cost === Infinity)
    el.classList.toggle('bought', ui.shopFx[i] > 0)
    el.classList.toggle('broke', ui.broke[i] > 0)
    setText(el._info, upgradeInfo(i, state))
    setText(el._cost, cost === Infinity ? (u.charge ? (lvl ? 'HELD' : 'NEXT WAVE') : 'MAX') : '$' + cost.toLocaleString('en-US'))
    setText(el._pips, u.charge ? (lvl ? '◆ ARMED' : '◇') : '◆'.repeat(lvl) + '◇'.repeat(u.costs.length - lvl))
  }
  if (shopOpen) setText($('shopCash'), '$' + cash.toLocaleString('en-US'))
  $('shopHint').hidden = !!watch || shopOpen || !affordable
  if (affordable) setText($('shopHint'), `${affordable} UPGRADE${affordable === 1 ? '' : 'S'} READY · TAB`)

  const roomEl = $('room')
  roomEl.hidden = role === 'solo'
  if (role !== 'solo') {
    setText($('roomCode'), roomCode || '····')
    setText($('roomInfo'), `${W.players.size} OPERATOR${W.players.size === 1 ? '' : 'S'}`)
  }

  updateBanner()
  let prompt = '', bar = -1, tone = ''
  if (state === 'dead') {
    if (ui.spectating) prompt = `BLED OUT · WATCHING ${ui.spectating.name} · BACK NEXT WAVE`
  } else if (state === 'down') {
    prompt = `DOWN · ${Math.max(0, Math.ceil(rec.bleed))}s · CRAWL TO YOUR SQUAD, KEEP FIRING`
    bar = rec.revive > 0 ? rec.revive : clamp(rec.bleed / BLEED, 0, 1)
    tone = rec.revive > 0 ? 'help' : 'down'
  } else if (near) {
    prompt = me.reviving ? `REVIVING ${near.name}` : `HOLD E · REVIVE ${near.name}`
    bar = near.revive
    tone = 'help'
  } else if (spot && (me.using || !me.reload)) {
    prompt = me.using || spot.off ? spot.label : `HOLD E · ${spot.label}`
    bar = spot.bar ?? -1
    tone = spot.off ? 'off' : 'help'
  } else if (me.reload > 0) prompt = 'RELOADING'
  else if (!oc && fewLeft && state === 'up') prompt = me.held && !me.reserve ? `LAST ${G.ammo} · Q CARBINE` : me.mag === 0 ? 'EMPTY · PRESS R' : 'LOW AMMO · R TO RELOAD'
  if (!tone && prompt && me.mag === 0 && !me.reload) tone = 'down'
  if (W.phase === 'staging') {
    const count = [...W.players.values()].filter(p => p.ready).length
    prompt = `SQUAD READY ${count}/${W.players.size} · ` + (role === 'host' ? 'ENTER TO START NOW' : 'WAITING FOR SQUAD')
  }
  $('prompt').hidden = !prompt
  if (prompt) {
    setText($('promptText'), prompt)
    const look = 'prompt mono ' + tone
    if ($('prompt').className !== look) $('prompt').className = look
    $('promptBarWrap').hidden = bar < 0
    if (bar >= 0) setStyle($('promptBar'), 'width', `${Math.round(bar * 100)}%`)
  }

  const spread = G.spread + G.cone + me.bloom + (Math.hypot(me.vx, me.vz) / WALK) * G.move
  const gap = 5 + spread * 650
  const ticks = $('cross').children
  ticks[0].style.top = `${-gap - 8}px`
  ticks[1].style.top = `${gap}px`
  ticks[2].style.left = `${-gap - 8}px`
  ticks[3].style.left = `${gap}px`
  setStyle($('cross'), 'opacity', ui.spectating ? '0' : me.sprint || state === 'dead' || me.reviving || me.using ? '0.25' : (1 - me.ads).toFixed(2))

  ui.hitT = Math.max(0, ui.hitT - dt)
  const punch = ui.hitT / ui.hitFor
  setStyle($('hit'), 'opacity', Math.min(1, ui.hitT / 0.12).toFixed(2))
  if (punch > 0) setStyle($('hit'), 'transform', `scale(${(($('hit').classList.contains('kill') ? 1.3 + punch ** 3 : 1 + 0.25 * punch) * (1 - 0.4 * me.ads)).toFixed(3)})`)
  ui.flashT = Math.max(0, ui.flashT - dt * 2.2)
  const fx = settings.fx === 'high' ? 0.45 : 1
  setStyle($('flash'), 'opacity', (ui.flashT * fx).toFixed(3))
  const low = state === 'up' ? Math.pow(clamp(1 - hp / 60, 0, 1), 1.4) * 0.85 : state === 'down' ? 0.75 : 0
  setStyle($('vignette'), 'opacity', (low * fx).toFixed(3))
  const dirEls = $('dirs').children
  ui.dirs.forEach((s, i) => {
    s.life = Math.max(0, s.life - dt * 1.2)
    dirEls[i].style.opacity = String(s.life)
    if (s.life > 0) dirEls[i].style.transform = `rotate(${s.a}rad)`
  })
  updateHint(rec, affordable, !!prompt || (shopOpen && W.phase !== 'break'))
}

const shopCards = UPGRADES.map((u, i) => {
  const el = document.createElement('div')
  el.className = 'upg'
  el.innerHTML = `<kbd>${i + 1}</kbd><b>${u.name}</b><span class="info">${u.info}</span><span class="pips"></span><span class="cost"></span>`
  el._info = el.querySelector('.info')
  el._pips = el.querySelector('.pips')
  el._cost = el.querySelector('.cost')
  $('cards').appendChild(el)
  return el
})

function tryBuy(i) {
  const rec = myRec()
  if (!rec || !UPGRADES[i] || rec.state === 'dead' || W.phase === 'over') return
  if (rec.cash < price(rec, i)) {
    sfx.deny()
    ui.broke[i] = 0.4
    return
  }
  if (role === 'client') {
    if (client) client.send({ t: 'buy', run: W.run, u: i })
  } else combat.buyUpgrade(rec, i)
}

function updateGrade(dt) {
  if (!grade) return
  const u = grade.uniforms
  const rec = W && (screen === 'game' || screen === 'over') ? myRec() : null
  const state = rec ? rec.state : 'up'
  u.uTime.value = clock % 1000
  u.uHurt.value = rec ? ui.flashT : 0
  u.uLow.value = !rec ? 0 : state === 'up' ? Math.pow(clamp(1 - rec.hp / 60, 0, 1), 1.4) : state === 'down' ? 0.9 : 0
  u.uBeat.value = state === 'down' ? 0.5 + 0.5 * Math.sin(clock * 3) : hearing.beat
  u.uDead.value = damp(u.uDead.value, rec && (state === 'dead' || W.phase === 'over') ? 1 : 0, 3, dt)
  u.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight)
}

const sCanvas = $('static')
const sCtx = sCanvas.getContext('2d')
sCtx.imageSmoothingEnabled = false
// One sheet of snow, slid somewhere new every frame. Mostly dark, so the picture stays clear between the flecks.
const snowSheet = new OffscreenCanvas(512, 512)
{
  const ink = snowSheet.getContext('2d')
  const sheet = ink.createImageData(512, 512)
  for (let i = 0; i < sheet.data.length; i += 4) {
    const v = 255 * Math.random() ** 3
    sheet.data.set([v, v * 0.94, v, 255], i)
  }
  ink.putImageData(sheet, 0, 0)
}
function updateStatic(dt) {
  const target = lostOpen ? 0.55 : screen === 'over' || (W && W.phase === 'over') ? 0.3 : 0
  ui.staticLevel = ui.staticLevel > target ? damp(ui.staticLevel, target, 3.5, dt) : damp(ui.staticLevel, target, 2, dt)
  if (ui.staticLevel < 0.01) {
    setStyle(sCanvas, 'opacity', '0')
    return
  }
  const { width, height } = sCanvas
  // Flecks are three times as wide as they are tall, like a badly tuned television.
  sCtx.drawImage(snowSheet, Math.random() * (512 - width / 3), Math.random() * (512 - height), width / 3, height, 0, 0, width, height)
  // A brighter band rolls down the picture.
  sCtx.fillStyle = 'rgb(255 245 255 / 0.1)'
  sCtx.fillRect(0, ((clock * 0.7) % 1.3 - 0.3) * height, width, height * 0.3)
  setStyle(sCanvas, 'opacity', ui.staticLevel.toFixed(3))
}

let previousAttempt = null
let watch = null
let accumulator = 0

function chosenSetup() {
  const saved = store.get('lab.setup', '')
  try { return decodeSetup(saved) } catch { return PRESETS[0].setup }
}

function editLab() {
  const room = role === 'host' && !!host
  labUI.open(W?.lab ?? chosenSetup(), { room, players: W?.players.size ?? 1 })
}

function saveSetup(s) {
  store.set('lab.setup', encodeSetup(s))
}

function enterLab(s, launch) {
  const previous = screen === 'over' ? previousAttempt : null
  if (screen !== 'menu') toTitle()
  saveSetup(s)
  previousAttempt = previous
  launch(s)
}

const labUI = mountLab({
  onSolo: s => enterLab(s, startSolo),
  onHost: s => enterLab(s, startHost),
  onWatch: (s, players, profile) => enterLab(s, () => watchBots(s, players, profile)),
  onApply(s) {
    if (role !== 'host' || !W?.lab || W.phase !== 'lobby') return
    saveSetup(s)
    W.lab = s
    W.mode = s.mode
    renderRoster()
    host?.broadcast(pack(W))
  },
})

function returnToLabLobby() {
  clearMatch()
  setScreen('lobby')
  lobbyUi(role)
  setText($('codeText'), roomCode)
  setText($('lobbyMsg'), role === 'host' ? 'Edit the setup or start when everyone is ready.' : 'The host is choosing the next setup.')
  if (role === 'host') {
    $('btnStart').disabled = false
    setText($('btnStart'), 'Start')
  }
}

function changeSetup() {
  if (!W?.lab || role === 'client') return
  if (role === 'host') {
    const players = W.players
    ghosts.clear()
    W = newWorld(W.mode, W.lab)
    W.players = players
    combat = null
    returnToLabLobby()
    host.broadcast(pack(W))
  }
  editLab()
}

function nextLab() {
  if (!W?.lab || role === 'client') return
  if (watch) return enterLab(W.lab, startSolo)
  if (W.lab.wave >= 50) return
  W.lab = nextSetup(W.lab)
  saveSetup(W.lab)
  restartRun()
}

function watchBots(lab, players, profile) {
  initAudio()
  me.id = 1
  const fight = startSimulation(lab, {
    players, profile, emit: handleEvent,
    onFire: (p, _body, effects) => weaponEffects(p, effects, true),
  })
  watch = { fight, profile, speed: 1, paused: false }
  W = fight.world
  combat = null
  resetLocal(myRec().x, myRec().z)
  $('watchSeat').hidden = players === 1
  showWatch()
  enterGame(false)
}

function showWatch() {
  Object.assign(me, watch.fight.bodies[me.id - 1])
  const seat = seats(watch.profile, W.players.size)[me.id - 1]
  setText($('watchName'), `${seat.toUpperCase()} · ${myRec().name}`)
  setText($('watchPause'), watch.paused ? 'Resume' : 'Pause')
  setText($('watchSpeed'), watch.speed + '×')
}

function watchNext() {
  me.id = me.id % W.players.size + 1
  showWatch()
}

function exitWatch() {
  const s = W.lab
  const players = W.players.size
  toTitle()
  labUI.open(s, { players })
}

function startIfReady(force = false) {
  if (role !== 'host' || W.phase !== 'staging') return
  deploy(W, 1, W.run, locked())
  if (launch(W, combat, force)) snapT = 0
}

function advanceFight(dt) {
  if (W.phase === 'over') {
    if (!W.lab && !ui.overReady) stepBody(W, me, {}, dt)
    return
  }
  if (W.phase === 'staging') {
    startIfReady()
    return
  }
  if (!W.lab) {
    for (const step of strides(dt)) {
      updateLocal(step)
      if (role !== 'client') combat.stepWorld(step)
    }
    return
  }
  if (watch?.paused) return
  accumulator += dt * (watch?.speed ?? 1)
  while (accumulator + 1e-9 >= TICK && W.phase !== 'over') {
    accumulator -= TICK
    if (watch) {
      watch.fight.step()
      if (watch.fight.done) {
        watch.result = watch.fight.result()
        W.phase = 'over'
        break
      }
    } else {
      updateLocal(TICK)
      if (role !== 'client') combat.stepWorld(TICK)
    }
  }
  if (watch) Object.assign(me, watch.fight.bodies[me.id - 1])
}

function finishLab() {
  ui.overReady = true
  ui.overShown = clock
  if (document.pointerLockElement) document.exitPointerLock()
  const profile = watch?.profile
  const result = watch?.result ?? W.report ?? scorecard(W, Math.round(W.time / TICK))
  if (role === 'host') {
    W.report = result
    host.broadcast(pack(W))
  }
  const lineup = [profile ?? role, ...result.players.map(p => p.slot + '/' + p.name)].join('|')
  const entry = { lab: W.lab, profile, result, lineup }
  setScreen('over')
  showResults(entry, previousAttempt, role === 'client')
  previousAttempt = entry
}

function setScreen(s) {
  if ($('friendsDialog').open) $('friendsDialog').close()
  screen = s
  if ($('labDialog').open) labUI.close()
  const lab = !!W?.lab
  $('watchBar').hidden = !watch || s !== 'game'
  $('over').classList.toggle('lab-over', lab)
  $('btnOverFriends').hidden = lab
  $('labStamp').hidden = $('labReport').hidden = !lab
  $('labMore').hidden = true
  $('waveLabel').textContent = lab ? 'LAB · WAVE' : 'WAVE'
  for (const b of document.querySelectorAll('.seg button')) b.disabled = s === 'lobby' && role === 'client'
  $('menu').hidden = s !== 'menu' && s !== 'lobby'
  $('actions').hidden = s === 'lobby'
  $('lobby').hidden = s !== 'lobby'
  $('hud').hidden = s !== 'game' && s !== 'over'
  $('over').hidden = !(s === 'over' && ui.overReady)
  if (s === 'menu' || s === 'over') friends.refresh()
  showSharing()
  refreshPause()
}

function refreshPause() {
  const show = screen === 'game' && !watch && !inputActive() && !lockPending && !lostOpen && !(W && W.phase === 'over')
  $('pause').hidden = !show
  if (!show) return
  showSharing()
  if (!ui.deployed) {
    setText($('pauseTitle'), 'DEPLOY')
    setText($('pauseSub'), role === 'client' ? 'The run is live. Click deploy to drop in with your squad.' : 'Click deploy to take the ridge.')
    setText($('btnResume'), 'Deploy')
  } else {
    setText($('pauseTitle'), role === 'solo' ? 'PAUSED' : 'MENU')
    setText($('pauseSub'), role === 'solo' ? 'Your run is frozen. Resume to jump back in.' : `Co-op keeps running while this menu is open. Room ${roomCode || '····'}.`)
    setText($('btnResume'), 'Resume')
  }
  $('btnRestart').hidden = role === 'client'
  setText($('btnRestart'), W.lab ? 'Retry' : 'Restart')
  if (W.lab && !ui.deployed) setText($('pauseSub'), W.phase === 'staging' ? 'Your squad is waiting. Deploy to begin the wave.' : 'Join the practice wave in progress.')
  setText($('btnFx'), settings.fx === 'high' ? 'HIGH · BLOOM, GRADE, SHADOWS' : 'LOW · FASTEST')
  setText($('btnQuit'), role === 'client' ? 'Leave' : role === 'host' ? 'End room' : 'Title')
}

function menuMessage(text, ok) {
  const el = $('menuMsg')
  el.className = ok ? 'msg ok mono' : 'msg mono'
  setText(el, text)
}

function lobbyUi(kind) {
  $('lobbyMsg').className = 'msg ok mono'
  $('btnStart').hidden = kind !== 'host'
  setText($('btnCopy'), 'COPY')
  showInviteLink()
  setText($('codeText'), '····')
  renderRoster()
}

function showInviteLink() {
  $('btnCopyLink').hidden = role !== 'host' || !inviteLink(location.href, roomCode)
  setText($('btnCopyLink'), 'Copy invite link')
}

function renderRoster() {
  const lab = W?.lab
  $('labBrief').hidden = !lab
  document.querySelector('#menu .mode').hidden = !!lab
  if (lab) {
    preview(lab, W.players.size, role === 'host')
    if (role === 'client') setText($('lobbyMsg'), 'The host sets the fight. Deploy together when it starts.')
  }
  const list = W ? [...W.players.values()] : []
  const html = list.map(p => {
    const label = p.id === me.id ? ' · YOU' : p.id === 1 ? ' · HOST' : ''
    const badge = p.sharing ? '<span class="sharing"> · SHARING</span>' : ''
    return `<li class="${p.id === me.id ? 'you' : ''}" style="--c:${SLOT_CSS[p.slot % SLOT_CSS.length]}">${p.name}${label}${badge}</li>`
  }).join('') || '<li>Waiting for the host…</li>'
  const el = $('roster')
  if (el._html !== html) {
    el.innerHTML = html
    el._html = html
  }
  setText($('lobbyLabel'), `OPERATORS ${list.length}/4 · MODE ${W ? MODES[W.mode].label : '—'}`)
  showSharing()
  if (W && !lab) markMode(W.mode)
}

function markMode(mode) {
  const solo = store.get(bestKey(mode, false), 0)
  const room = store.get(bestKey(mode, true), 0)
  setText($('soloBest'), solo ? 'BEST WAVE ' + pad2(solo) : '')
  setText($('roomBest'), room ? 'BEST WAVE ' + pad2(room) : '')
  for (const b of document.querySelectorAll('.seg button')) {
    const on = b.dataset.mode === mode
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
  }
  setText($('modeDesc'), MODES[mode].desc)
}

// Chrome refuses the mouse for about 1.3 seconds after Esc, so a quick Resume has to ask again.
const LOCK_PATIENCE = 2000
let lockTimer = 0
function lock() {
  clearTimeout(lockTimer)
  lockPending = true
  refreshPause()
  const until = performance.now() + LOCK_PATIENCE
  const ask = () => {
    if (locked() || screen !== 'game') return giveUpLock()
    lockTimer = setTimeout(performance.now() < until ? ask : giveUpLock, 250)
    try {
      canvas.requestPointerLock()?.catch?.(() => {})
    } catch {}
  }
  ask()
}
function giveUpLock() {
  clearTimeout(lockTimer)
  lockPending = false
  refreshPause()
}

function enterGame(withLock) {
  clearShamblers()
  setScreen('game')
  setAmbience(0.42)
  me.raise = 1
  ui.deployed = locked()
  canvas.style.filter = ''
  if (withLock) lock()
  refreshPause()
}

function startSolo(lab = null) {
  if (screen !== 'menu') return
  initAudio()
  teardownNet()
  role = 'solo'
  me.id = 1
  W = newWorld(lab?.mode ?? settings.mode, lab)
  W.players.set(1, newPlayer(1, settings.name, 0))
  beginRun()
  enterGame(true)
}

function hostStart() {
  if (role !== 'host' || !W || W.phase !== 'lobby') return
  if (!host) role = 'solo'
  beginRun()
  enterGame(true)
}

function restartRun() {
  if (role === 'client' || !W) return
  if (watch) {
    const { fight, profile } = watch
    return enterLab(W.lab, s => watchBots(s, fight.bodies.length, profile))
  }
  const regroup = role === 'host' && !W.lab
  beginRun(regroup ? 4 : undefined)
  enterGame(true)
}

/** This player's own mark. A guest trusts the last press until the host has had time to answer. */
const wantsMore = () => (clock - ui.askedAt < 0.6 ? ui.again : !!W.again?.has(me.id))

/** R on the results screen. The host's second press starts without the others. */
function oneMore() {
  if (roomClosed) return
  if (W.lab || role === 'solo' || (role === 'host' && wantsMore())) return restartRun()
  ui.again = !wantsMore()
  ui.askedAt = clock
  act('again', ui.again)
  // Chrome gives the mouse only just after a key or click, and the others may take a while. Hold it from here.
  if (!ui.again) document.exitPointerLock()
  else try { canvas.requestPointerLock()?.catch?.(() => {}) } catch {}
}

function updateOver() {
  if (screen !== 'over' || !ui.overReady || W.lab) return
  if (roomClosed) closeCard()
  else if (role === 'host' && votes(W).all) restartRun()
  else updateCard(W, { role, myId: me.id, ready: wantsMore() })
}

function clearMatch() {
  lostOpen = false
  $('lost').hidden = true
  if (document.pointerLockElement) document.exitPointerLock()
  for (const v of zViews.values()) releaseZView(v)
  zViews.clear()
  for (const v of pViews.values()) scene.remove(v.root)
  pViews.clear()
  for (const v of crateViews.values()) scene.remove(v.root)
  crateViews.clear()
  for (const el of markerEls.values()) el.remove()
  markerEls.clear()
  zoneGroup.visible = false
  gunRig.visible = false
  flash.visible = false
  muzzleLight.intensity = 0
  canvas.style.filter = ''
  ui.overAt = 0
  ui.overReady = false
  ui.staticLevel = 0
  setUplink(false, 0)
  setAmbience(0.6)
  spawnShamblers()
  for (const part of screens) part.reset?.(g)
}

function toTitle() {
  teardownNet(true)
  role = 'solo'
  W = combat = watch = previousAttempt = null
  clearMatch()
  document.querySelector('#menu .mode').hidden = false
  markMode(settings.mode)
  menuMessage('')
  setScreen('menu')
}

function showLost(text, canRetry) {
  if ($('friendsDialog').open) $('friendsDialog').close()
  lostOpen = true
  setText($('lostSub'), text)
  $('btnRetry').hidden = !canRetry
  $('lost').hidden = false
  if (document.pointerLockElement) document.exitPointerLock()
  mouseDown = false
  refreshPause()
}

function startOverSequence() {
  if (W.lab) {
    mouseDown = aimDown = false
    if (!W.won) sfx.death()
    else sfx.waveClear()
    return finishLab()
  }
  ui.overAt = clock
  sfx.death()
  ui.staticLevel = 0.8
  if (settings.fx !== 'high') canvas.style.filter = 'grayscale(0.75) brightness(0.75)'
  mouseDown = false
}

function showOver() {
  ui.overReady = true
  ui.overShown = clock
  if (document.pointerLockElement) document.exitPointerLock()
  const rec = myRec()
  const summary = [MODES[W.mode].label, role === 'solo' ? 'SOLO' : 'CO-OP', fmtTime(W.time)]
  if (W.mode === 'uplink') summary.push(`${W.tx}\u00a0TRANSMISSION${W.tx === 1 ? '' : 'S'}`)
  showCard(W, {
    myId: me.id, best: career.runs.has(W.run) ? ui.priorBest : null, fall: ui.fall, tip: rec && career.runs.has(W.run) ? advice(me, rec, ui.downed) : '', summary: summary.join(' · '), slotColors: SLOT_CSS,
  })
  const { level } = progress(career.me)
  setText($('overCareer'), `LEVEL ${pad2(level)} · +${rec ? progress(rec).xp : 0} XP`)
  $('btnOverQuit').textContent = role === 'client' ? 'Leave' : 'Title'
  setScreen('over')
  sfx.signOff()
}

/** What Enter does on the title. */
function startMain() {
  if (invited) startJoin(invited)
  else startSolo()
}

window.addEventListener('keydown', e => {
  if ($('friendsDialog').open || $('labDialog').open) return
  if (screen === 'menu' && e.code === 'Enter' && !e.repeat && !onPhone
    && (e.target === $('callsign') || e.target?.dataset?.mode === settings.mode)) {
    e.preventDefault()
    // Leaving the box saves the callsign.
    e.target.blur()
    return startMain()
  }
  if (e.target && e.target.tagName === 'INPUT') return
  if (watch && screen === 'game') {
    if (e.repeat) return
    if (e.code === 'Space') {
      e.preventDefault()
      $('watchPause').click()
    } else if (e.code === 'KeyV') watchNext()
    else if (e.code === 'Escape') exitWatch()
    return
  }
  if (W?.phase === 'staging' && inputActive()) {
    if (e.code === 'Enter') startIfReady(true)
    return
  }
  keys.add(e.code)
  if (screen === 'menu' && e.code === 'Enter' && e.target?.tagName !== 'BUTTON' && !onPhone) {
    startMain()
  }
  else if (screen === 'game' && inputActive()) {
    if (e.code === 'KeyR' && !e.repeat) reloadRequested = true
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code)
    if (digit && !e.repeat) tryBuy(+digit[1] - 1)
    if (!e.repeat) presses.get(e.code)?.(g)
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault()
  // A player still mashing R to reload must not skip the results.
  } else if (screen === 'over' && e.code === 'KeyR' && !e.repeat && ui.overReady && clock - ui.overShown > 0.7) oneMore()
})
window.addEventListener('keyup', e => keys.delete(e.code))
window.addEventListener('blur', () => {
  keys.clear()
  mouseDown = aimDown = false
})
const MOUSE_STEP = 1500
window.addEventListener('mousemove', e => {
  if (!inputActive()) return
  // Browsers add up all the movement since the last frame, so a quick turn arrives as one large step.
  const mx = clamp(e.movementX || 0, -MOUSE_STEP, MOUSE_STEP)
  const my = clamp(e.movementY || 0, -MOUSE_STEP, MOUSE_STEP) * (settings.invertY ? -1 : 1)
  const s = 0.0022 * settings.sens * (camera.fov / 72)
  me.yaw = wrap(me.yaw - mx * s)
  me.pitch = clamp(me.pitch - my * s, -1.45, 1.45)
  me.swayX += mx
  me.swayY += my
})
canvas.addEventListener('mousedown', e => {
  if (screen !== 'game' || watch) return
  if (!inputActive()) {
    if (!lostOpen && W?.phase !== 'over') lock()
    return
  }
  if (e.button === 0) mouseDown = true
  if (e.button === 2) aimDown = true
  presses.get('Mouse' + e.button)?.(g)
})
window.addEventListener('wheel', () => {
  if (inputActive() && !watch) presses.get('Wheel')?.(g)
}, { passive: true })
window.addEventListener('mouseup', e => {
  if (e.button === 0) mouseDown = false
  if (e.button === 2) aimDown = false
})
window.addEventListener('contextmenu', e => {
  if (screen === 'game') e.preventDefault()
})
document.addEventListener('pointerlockchange', () => {
  if (locked()) ui.deployed = true
  else {
    mouseDown = aimDown = false
    keys.clear()
  }
  giveUpLock()
})
window.addEventListener('resize', () => {
  // What the card managed at the old size says nothing about this one.
  pace.sharpness = 1
  pace.load = pace.peak = pace.strained = 0
  fitView()
})
// The side buttons would leave the page, and the run or the whole room with it.
for (const type of ['mousedown', 'mouseup']) {
  window.addEventListener(type, e => {
    if (e.button === 3 || e.button === 4) e.preventDefault()
  })
}
window.addEventListener('beforeunload', e => {
  if (screen === 'game' && !watch && W?.phase !== 'over') e.preventDefault()
})
window.addEventListener('pagehide', () => teardownNet())

for (const b of document.querySelectorAll('.seg button')) {
  b.addEventListener('click', () => {
    initAudio()
    sfx.ui()
    const mode = b.dataset.mode
    if (screen === 'lobby') {
      if (role !== 'host' || !W || W.lab || W.phase !== 'lobby') return
      W.mode = mode
      renderRoster()
    }
    settings.mode = mode
    store.set('mode', mode)
    markMode(mode)
  })
}
$('btnSolo').addEventListener('click', () => startSolo())
$('btnHost').addEventListener('click', () => startHost())
$('btnLab').addEventListener('click', editLab)
$('labLobbyEdit').addEventListener('click', editLab)
$('btnEditLab').addEventListener('click', changeSetup)
$('btnNextLab').addEventListener('click', nextLab)
$('watchPause').addEventListener('click', () => {
  watch.paused = !watch.paused
  showWatch()
})
$('watchSpeed').addEventListener('click', () => {
  watch.speed = watch.speed === 4 ? 1 : watch.speed * 2
  showWatch()
})
$('watchSeat').addEventListener('click', watchNext)
$('watchExit').addEventListener('click', exitWatch)
$('joinForm').addEventListener('submit', e => {
  e.preventDefault()
  const code = typedRoom($('joinCode').value)
  if (!invitedRoom('#' + code)) {
    menuMessage(code.length === 4 ? 'Check the code. Room codes never use I, L, O, 0 or 1.' : 'Enter the 4-character room code from the host.')
    $('joinCode').focus()
    return
  }
  startJoin(code)
})
$('joinCode').addEventListener('input', e => {
  e.target.value = typedRoom(e.target.value)
})
const friends = mountFriendsBoard({ career, settings, setSharing, save: saveCareer, saved: () => careerSaved })
showSharing()
window.addEventListener('storage', e => {
  if (e.key !== 'deadair.career' || !career.sync(store.get('career', null))) return
  sentCard = false
  if (screen === 'menu' || $('friendsDialog').open) friends.refresh()
})
$('callsign').value = settings.name
$('callsign').addEventListener('change', e => {
  settings.name = cleanName(e.target.value)
  e.target.value = settings.name
  store.set('name', settings.name)
})
$('btnCopyLink').addEventListener('click', async () => {
  const link = inviteLink(location.href, roomCode)
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
    setText($('btnCopyLink'), 'Copied. Paste it to your friends')
  } catch {
    window.prompt('Copy this link', link)
  }
})

const onPhone = !window.matchMedia('(any-pointer: fine)').matches && window.matchMedia('(any-pointer: coarse)').matches
$('needsPc').hidden = !onPhone
$('menu').classList.toggle('on-phone', onPhone)
$('btnSendLink').addEventListener('click', async () => {
  try {
    if (navigator.share) await navigator.share({ title: 'Zombie Zenith', url: location.href })
    else {
      await navigator.clipboard.writeText(location.href)
      setText($('btnSendLink'), 'Link copied')
    }
  } catch (error) {
    if (error.name !== 'AbortError') window.prompt('Copy this link', location.href)
  }
})

let invited = ''
function showInvite() {
  invited = invitedRoom(location.hash)
  $('btnInvite').hidden = !invited
  $('actions').classList.toggle('invited', !!invited)
  setText($('inviteCode'), invited)
}
$('btnInvite').addEventListener('click', () => startJoin(invited))
window.addEventListener('hashchange', showInvite)
showInvite()
$('btnCopy').addEventListener('click', async () => {
  const code = roomCode || (role === 'client' && joinCode)
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    setText($('btnCopy'), 'COPIED')
  } catch {
    const range = document.createRange()
    range.selectNodeContents($('codeText'))
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    setText($('btnCopy'), 'Press Ctrl+C')
  }
})
$('btnStart').addEventListener('click', hostStart)
$('btnCancel').addEventListener('click', toTitle)
$('btnResume').addEventListener('click', () => {
  initAudio()
  lock()
})
$('btnRestart').addEventListener('click', restartRun)
$('btnFx').addEventListener('click', () => {
  settings.fx = settings.fx === 'high' ? 'low' : 'high'
  store.set('fx', settings.fx)
  if (applyQuality()) warmUp()
  if (settings.fx === 'high') canvas.style.filter = ''
  refreshPause()
})
$('btnQuit').addEventListener('click', toTitle)
$('btnAgain').addEventListener('click', oneMore)
$('nextRun').addEventListener('click', e => {
  const mode = e.target.dataset.next
  if (role !== 'host' || !MODES[mode]) return
  sfx.ui()
  act('next', mode)
  settings.mode = mode
  store.set('mode', mode)
})
$('btnOverQuit').addEventListener('click', toTitle)
$('btnRetry').addEventListener('click', () => {
  retries = 0
  setText($('lostSub'), `Reconnecting to ${joinCode}…`)
  $('btnRetry').hidden = true
  if (role === 'client' && !client) connectClient()
})
$('btnLostQuit').addEventListener('click', toTitle)

const invertButtons = [$('menuInvertY'), $('pauseInvertY')]
function showInvertY() {
  const state = settings.invertY ? 'ON' : 'OFF'
  const hint = settings.invertY ? 'Pull back to look up' : 'Push forward to look up'
  for (const button of invertButtons) {
    button.setAttribute('aria-checked', String(settings.invertY))
    button.title = hint
  }
  setText($('menuInvertY'), 'INVERT Y · ' + state)
  setText($('pauseInvertY'), state + ' · ' + hint.toUpperCase())
}
for (const button of invertButtons) {
  button.addEventListener('click', () => {
    settings.invertY = !settings.invertY
    store.set('invertY', settings.invertY)
    showInvertY()
  })
}
showInvertY()

const sens = $('sens'), vol = $('vol'), tune = $('music')
sens.value = String(settings.sens)
vol.value = String(settings.vol)
tune.value = String(settings.music)
const showSliders = () => {
  setText($('sensOut'), settings.sens.toFixed(2))
  setText($('volOut'), String(Math.round(settings.vol * 100)))
  setText($('musicOut'), String(Math.round(settings.music * 100)))
}
showSliders()
setVolume(settings.vol)
setMusic(settings.music)
sens.addEventListener('input', () => {
  settings.sens = +sens.value
  store.set('sens', settings.sens)
  showSliders()
})
vol.addEventListener('input', () => {
  settings.vol = +vol.value
  setVolume(settings.vol)
  store.set('vol', settings.vol)
  showSliders()
})
tune.addEventListener('input', () => {
  settings.music = +tune.value
  setMusic(settings.music)
  store.set('music', settings.music)
  showSliders()
})
document.addEventListener('pointerdown', () => initAudio(), { once: true })

function applyViewShift() {
  const w = window.innerWidth, h = window.innerHeight
  if (menuShift < 0.002) {
    if (camera.view && camera.view.enabled) camera.clearViewOffset()
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    return
  }
  const fw = w * (1 + 2 * menuShift)
  camera.aspect = fw / h
  camera.setViewOffset(fw, h, 0, 0, w, h)
}

function updateMenu(dt) {
  camera.position.set(Math.sin(clock * 0.15) * 0.15, EYE + Math.sin(clock * 0.3) * 0.03, 10)
  camera.rotation.set(Math.sin(clock * 0.21) * 0.012, Math.sin(clock * 0.13) * 0.02, 0)
  if (Math.abs(camera.fov - 72) > 0.01) {
    camera.fov = 72
    camera.updateProjectionMatrix()
  }
  for (const s of shamblers) {
    s.x += s.sp * dt
    if (s.x > 16) s.x = -16
    if (s.x < -16) s.x = 16
    s.v.root.position.set(s.x, 0, s.z)
    s.v.root.rotation.y = s.sp > 0 ? Math.PI / 2 : -Math.PI / 2
    s.v.animT += dt * 0.8
    s.v.art.userData.animate(s.v.animT, true, false)
  }
}

let darkness = 0
let last = performance.now()
function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
  last = now
  if (document.hidden) return
  clock += dt
  let fxDt = dt
  const inMenu = screen === 'menu' || screen === 'lobby'
  const target = inMenu && window.innerWidth > 720 ? 0.2 : 0
  if (Math.abs(menuShift - target) > 0.001 || (target === 0 && camera.view && camera.view.enabled)) {
    menuShift = damp(menuShift, target, 5, dt)
    if (Math.abs(menuShift - target) < 0.002) menuShift = target
    applyViewShift()
  }

  if (inMenu || !W) {
    setPaused(false)
    updateMenu(dt)
    if (screen === 'lobby' && Math.floor(clock * 4) !== Math.floor((clock - dt) * 4)) renderRoster()
    netTick(dt)
  } else {
    const frozen = role === 'solo' && !watch && !inputActive()
    if (!frozen) advanceFight(dt)
    smoothRemote(dt)
    checkOver()
    netTick(dt)
    const rec = myRec()
    const state = rec ? rec.state : 'up'
    if (state !== ui.lastState) {
      if (state === 'down') sfx.down()
      if (state === 'up' && ui.lastState === 'down') sfx.revive()
      ui.lastState = state
    }
    if (!W.lab && W.phase === 'over' && ui.overAt && !ui.overReady && clock - ui.overAt > 1.8) showOver()
    updateOver()
    // A paused fight must hold still behind the menu.
    if ((frozen && W.phase !== 'over') || watch?.paused) fxDt = 0
    updateViews(fxDt)
    updateCamera(dt)
    // Markers project through this frame's camera, which otherwise updates only when it renders.
    camera.updateMatrixWorld()
    updateHud(dt)
    setPaused((frozen && W.phase !== 'over') || !!watch?.paused)
    if (!frozen) ambientAudio(dt)
    else setUplink(false, 0)
  }
  updateFx(fxDt)
  updateGrade(dt)
  updateStatic(dt)
  const dusk = inMenu || !W ? 0 : clamp((W.wave - 1) / 4, 0, 1)
  darkness = dusk === 0 ? 0 : damp(darkness, dusk, 0.38, dt)
  torch.intensity = inMenu ? 0 : 16 + 8 * darkness
  updateArt(clock, darkness, inMenu || !W ? undefined : hearing.mood)
  keepPace(dt, !inMenu && !!W && W.phase !== 'over' && fxDt > 0)
  drawTimed(settings.fx === 'high' ? drawHigh : drawLow)
}
const drawHigh = () => composer.render(0)
const drawLow = () => renderer.render(scene, camera)

markMode(settings.mode)
setAmbience(0.6)
fitView()
// The warm-up freezes the page for a second or two. Let the title show first.
requestAnimationFrame(() => setTimeout(() => {
  spawnShamblers()
  warmUp()
  prepareAudio()
  canvas.classList.remove('cold')
  requestAnimationFrame(frame)
}))
