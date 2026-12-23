// Runs inside the browser for hear-zombie-zenith.py. `make()` returns a fresh copy of the game's own sound code.
const RATE = 48000
const at = (bearing, d) => { const r = bearing * Math.PI / 180; return [Math.sin(r) * 0.8, 1 / (1 + d * 0.16), d, Math.cos(r)] }
const several = (n, gap, f) => t => Array.from({ length: n }, (_, i) => [t + i * gap, () => f(i)])

/** What to play, for a build with the new cues. Each returns [seconds, action] pairs. `s` is the sound module. */
const CUES = {
  wind: { len: 12, play: () => [] },
  shot: { len: 5, play: s => several(3, 1.4, () => s.sfxPlay.shot())(0.4) },
  burst: { len: 3.5, play: s => several(20, 0.1, () => s.sfxPlay.shot())(0.4) },
  friendshot: { len: 4.5, play: s => [...several(6, 0.1, () => s.sfxPlay.remoteShot(at(-60, 7)))(0.4), ...several(6, 0.1, () => s.sfxPlay.remoteShot(at(70, 22)))(2.2)] },
  lastrounds: { len: 2.5, play: s => several(9, 0.1, i => { s.sfxPlay.shot(); s.sfxPlay.lowAmmo(8 - i) })(0.4) },
  bodyhits: { len: 2.5, play: s => several(6, 0.2, () => { s.sfxPlay.hit(false); s.sfxPlay.shot() })(0.4) },
  headshots: { len: 2.5, play: s => several(3, 0.6, () => { s.sfxPlay.hit(true); s.sfxPlay.shot() })(0.4) },
  bodykill: { len: 3.5, play: s => several(2, 1.4, () => { s.sfxPlay.kill(false); s.sfxPlay.choke(at(0, 5), 'walker'); s.sfxPlay.hit(false); s.sfxPlay.shot() })(0.4) },
  headkill: { len: 3.5, play: s => several(2, 1.4, () => { s.sfxPlay.kill(true); s.sfxPlay.choke(at(0, 5), 'runner'); s.sfxPlay.hit(true); s.sfxPlay.shot() })(0.4) },
  walker: { len: 16, play: s => several(7, 2.2, () => s.sfxPlay.groan(at(0, 3), 'walker'))(0.4) },
  ahead: { len: 3, play: s => [[0.4, () => s.sfxPlay.groan(at(0, 4), 'walker')]] },
  left: { len: 3, play: s => [[0.4, () => s.sfxPlay.groan(at(-90, 4), 'walker')]] },
  right: { len: 3, play: s => [[0.4, () => s.sfxPlay.groan(at(90, 4), 'walker')]] },
  rear: { len: 3, play: s => [[0.4, () => s.sfxPlay.groan(at(180, 4), 'walker')]] },
  walkerfar: { len: 3, play: s => [[0.4, () => s.sfxPlay.groan(at(0, 10), 'walker')]] },
  runner: { len: 9, play: s => several(5, 1.7, () => s.sfxPlay.groan(at(0, 3), 'runner'))(0.4) },
  brute: { len: 6, play: s => several(2, 2.8, () => s.sfxPlay.groan(at(0, 3), 'brute'))(0.4) },
  behind: { len: 5.5, play: s => [[0.4, () => s.sfxPlay.behind(at(170, 3), 'walker')], [3, () => s.sfxPlay.behind(at(-160, 4), 'walker')]] },
  brutesteps: { len: 7, play: s => several(6, 0.95, i => s.sfxPlay.bruteStep(at(15, 13 - i * 2)))(0.4) },
  swipe: { len: 3, play: s => [[0.4, () => s.sfxPlay.swipe(at(-80, 1.2))], [0.76, () => s.sfxPlay.hurt(14)], [2, () => s.sfxPlay.swipe(at(100, 1.2))]] },
  hurt: { len: 3.5, play: s => [[0.4, () => s.sfxPlay.hurt(9)], [2, () => s.sfxPlay.hurt(28)]] },
  heartbeat: { len: 8, play: s => [[0.2, () => s.setCondition(false, 30)], ...[0.6, 1.4, 2.2, 2.9, 3.5, 4.1, 4.6, 5.1].map(t => [t, () => s.sfxPlay.heartbeat()]), [5.8, () => s.setCondition(false, 90)]] },
  matedown: { len: 9, play: s => [[0.4, () => s.sfxPlay.mateDown(at(-60, 8))], ...[2, 3.5, 4.7, 5.6].map(t => [t, () => s.sfxPlay.mateBeacon(at(-60, 8))]), ...several(20, 0.1, i => s.setRescue(i / 20))(6.2), [8.2, () => { s.setRescue(0); s.sfxPlay.shock(at(-60, 8)) }]] },
  matelost: { len: 3.5, play: s => [[0.4, () => s.sfxPlay.mateLost(at(40, 9))]] },
  youdown: { len: 7, play: s => [[0.4, () => { s.sfxPlay.down(); s.setCondition(true, 0) }], [1.6, () => s.sfxPlay.groan(at(20, 4), 'walker')], ...several(5, 0.1, () => s.sfxPlay.shot())(3), [5, () => { s.setCondition(false, 50); s.sfxPlay.revive() }]] },
  wavestart: { len: 6, play: s => [[0.4, () => s.sfxPlay.waveStart(3)]] },
  siren: { len: 10, play: s => [[0.4, () => s.sfxPlay.waveStart(5)]] },
  waveclear: { len: 5, play: s => [[0.4, () => s.sfxPlay.waveClear()]] },
  buy: { len: 2.5, play: s => several(2, 1, () => s.sfxPlay.buy())(0.4) },
  reload: { len: 2.5, play: s => [[0.4, () => s.sfxPlay.reload(1.35)]] },
  leaper: { len: 5, play: s => [0.4, 2.8].flatMap((t, i) => [[t, () => s.sfxPlay.leaperCoil(at(i ? 60 : -30, 7))], [t + 0.3, () => s.sfxPlay.leaperShriek(at(i ? 60 : -30, 7))], [t + 1.1, () => s.sfxPlay.leaperLand(at(i ? 60 : -30, 2))]]) },
  lineman: { len: 9, play: s => [...several(3, 0.9, i => s.sfxPlay.linemanStep(at(10, 16 - i * 2)))(0.4), [3, () => s.sfxPlay.linemanRoar(at(10, 10))], [4.6, () => s.sfxPlay.linemanAim(at(10, 9), 1.4)], [6.8, () => s.sfxPlay.linemanCrash(at(70, 6))]] },
  squelch: { len: 9, play: s => [...several(2, 1.6, () => { s.sfxPlay.shot(1, 'squelch'); s.sfxPlay.pump(0.65) })(0.4), ...several(5, 0.4, () => { s.sfxPlay.shot(1, 'squelch'); s.sfxPlay.pump(0.4) })(3.8), ...several(4, 0.35, () => s.sfxPlay.shell(0.35))(6.8)] },
  squelchfar: { len: 5, play: s => [[0.4, () => s.sfxPlay.remoteShot(at(-50, 6), 'squelch')], [1.2, () => s.sfxPlay.remoteShot(at(-50, 6), 'squelch')], [2.6, () => s.sfxPlay.remoteShot(at(60, 22), 'squelch')], [3.4, () => s.sfxPlay.remoteShot(at(60, 22), 'squelch')]] },
  longwave: { len: 8, play: s => [...several(2, 2, () => s.sfxPlay.shot(1, 'longwave'))(0.4), ...several(3, 0.5, () => s.sfxPlay.shot(1, 'longwave'))(4.4), [6.4, () => s.sfxPlay.reload(1.6)]] },
  longwavefar: { len: 5, play: s => [[0.4, () => s.sfxPlay.remoteShot(at(-50, 6), 'longwave')], [2.6, () => s.sfxPlay.remoteShot(at(60, 22), 'longwave')]] },
  swap: { len: 4, play: s => [[0.4, () => s.sfxPlay.gunSwap(1)], [1.4, () => s.sfxPlay.gunSwap(0)], [2.4, () => s.sfxPlay.locker(at(30, 3))]] },
  leapervoice: { len: 7, play: s => [[0.4, () => s.sfxPlay.groan(at(0, 5), 'leaper')], [1.9, () => s.sfxPlay.behind(at(170, 4), 'leaper')], [4.6, () => { s.sfxPlay.groan(at(0, 5), 'leaper', 1) }], [5, () => { s.sfxPlay.shot(); s.sfxPlay.kill(true); s.sfxPlay.choke(at(0, 5), 'leaper', 1) }]] },
  leapvsgun: { len: 5, play: s => [...several(30, 0.1, () => s.sfxPlay.shot())(0.4), ...[1.2, 2.6].flatMap((t, i) => leap(s, t, at(i ? 90 : -40, 6), !i))] },
  brutedeath: { len: 4, play: s => [[0.4, () => s.sfxPlay.groan(at(0, 5), 'brute', 1)], [1.4, () => { s.sfxPlay.shot(); s.sfxPlay.kill(false); s.sfxPlay.choke(at(0, 5), 'brute', 1) }]] },
  packsquad: { len: 5, play: s => [[0.4, () => s.sfxPlay.packSquad(at(-70, 24))], [2.4, () => s.sfxPlay.packSquad(at(150, 24))]] },
  hotmic: { len: 3, play: s => [[0.4, () => s.sfxPlay['drop-mic']()]] },
  primetime: { len: 3, play: s => [[0.4, () => s.sfxPlay['drop-prime']()]] },
  overclock: { len: 3, play: s => [[0.4, () => s.sfxPlay['drop-oc']()]] },
  cleartheair: { len: 4, play: s => [[0.4, () => s.sfxPlay['drop-air']()]] },
  rollcall: { len: 3.5, play: s => [[0.4, () => s.sfxPlay['drop-call']()]] },
  mast: { len: 7, play: s => [[0.4, () => s.sfxPlay.mastHum(at(0, 1), 2)], [1.6, () => s.sfxPlay.mastHush()], [2.6, () => s.sfxPlay.mastHum(at(0, 1), 2)], [4.6, () => { s.sfxPlay.mastHush(); s.sfxPlay.mastClunk(at(0, 1)) }]] },
  onair: { len: 8, play: s => [...[3, 2, 1, 0].map((n, i) => [0.4 + i, () => s.sfxPlay.onAir(n)]), [3.4, () => s.sfxPlay.waveStart(1)], [6, () => s.sfxPlay.signOff()]] },
  wave13: { len: 60, world: () => hordeScene({ wave: 13, alive: 14, shooters: 1 }) },
  wave20: { len: 30, world: () => hordeScene({ wave: 20, alive: 34, shooters: 3 }) },
  creak: { len: 5, play: s => [[0.4, () => s.sfxPlay.creak(at(-50, 18))]] },
  // The real thing, driven through hearing.js by a scripted world.
  waltz: { len: 12, world: () => breakScene(1, 10.5) },
  waltzrotten: { len: 12, world: () => breakScene(21, 10.5) },
  deadair: { len: 17, world: () => breakScene(4, 10.5) },
  pulse: { len: 16, world: pulseScene },
  fight: { len: 60, world: fightScene },
}

const person = (id, rx, rz, more) => ({ id, rx, rz, state: 'up', hp: 100, bleed: 0, revive: 0, ...more })
const blank = more => ({ phase: 'break', wave: 1, timer: 10, zombies: new Map(), players: new Map([['me', person('me', 0, 9)]]), lab: null, ...more })

function breakScene(wave, timer) {
  const W = blank({ wave, timer })
  return { W, events: s => [[timer, () => { W.phase = 'wave'; W.wave++; s.sfxPlay.waveStart(W.wave) }]] }
}
function pulseScene() {
  const W = blank({ phase: 'wave', wave: 9 })
  return { W, warm: true, each(t) { for (let i = W.zombies.size; i < t * 1.6; i++) W.zombies.set(i, { id: i, type: 'walker', rx: 20, rz: -40, st: 'rise', pdead: 0 }) }, events: () => [] }
}

/** A minute: the break after wave 4, dead air, wave 5, runners behind you, a brute, a friend falls, and the next break. */
function fightScene() {
  const W = blank({ wave: 4, timer: 10 })
  const mate = person('b', -7, 4)
  W.players.set('b', mate)
  const me = W.players.get('me')
  // Who walks from where to where, from when until it dies.
  const horde = [
    ['walker', [-6, -12], [-1, 6], 11.5, 18.4], ['walker', [8, -8], [2, 6.5], 12, 20.6], ['walker', [-14, 0], [-2, 8], 13, 25.0],
    ['walker', [12, 4], [2, 9], 15, 24.6], ['runner', [3, 26], [0.5, 10], 17.4, 21.8], ['walker', [-3, -14], [0, 6], 19, 29.4],
    ['brute', [5, -13], [0.5, 7], 22, 35.9], ['runner', [-9, -14], [-1, 7], 26, 29.9], ['walker', [14, 12], [3, 10], 26, 38.1],
    ['runner', [10, 22], [1, 10.4], 32, 38.5], ['walker', [-12, -8], [-1, 7], 32, 42.2], ['walker', [6, -14], [1, 6], 34, 42.7], ['walker', [-5, 20], [-0.5, 10.6], 36, 45.4],
  ].map(([type, from, to, start, end], i) => ({ id: i + 1, type, from, to, start, end }))
  const p = s => s.sfxPlay
  const bursts = [[17.7, 8], [19.9, 8], [21.4, 5], [24.2, 9], [28.8, 7], [29.6, 4], [33.4, 9], [35, 10], [37.6, 6], [38.2, 4], [41.7, 6], [42.5, 3], [44.6, 9]]
  return {
    W,
    each(t) {
      for (const z of horde) {
        const k = (t - z.start) / (z.end - z.start)
        if (k < 0 || k > 1) W.zombies.delete(z.id)
        else W.zombies.set(z.id, { id: z.id, type: z.type, rx: z.from[0] + (z.to[0] - z.from[0]) * k, rz: z.from[1] + (z.to[1] - z.from[1]) * k, st: 'walk', pdead: 0 })
      }
      if (mate.state === 'down') mate.bleed -= 1 / 60
      if (t > 37 && t < 40) mate.revive = (t - 37) / 3
    },
    events: (s, hearing) => [
      [0, () => p(s).waveClear()], [4.5, () => p(s).buy()],
      [10, () => { W.phase = 'wave'; W.wave = 5; p(s).waveStart(5) }],
      ...bursts.flatMap(([t, n]) => several(n, 0.1, i => { if (i % 3 === 1) p(s).hit(i % 6 === 4); p(s).shot() })(t)),
      ...horde.map(z => [z.end - 0.01, () => { p(s).kill(z.id % 3 === 0); hearing?.die(z.id, { x: 0, z: 9, yaw: 0 }) }]),
      [22.8, () => p(s).reload(1.35)], [39, () => p(s).reload(1.35)],
      ...several(7, 0.1, () => p(s).remoteShot(place(-7, -5)))(23), ...several(6, 0.1, () => p(s).remoteShot(place(-7, -5)))(27.4),
      [25.6, () => p(s).swipe(place(-0.8, 0.9))], [25.96, () => { p(s).hurt(28); me.hp = 26 }], [32, () => { me.hp = 90 }],
      [31, () => { Object.assign(mate, { state: 'down', hp: 0, bleed: 24 }); p(s).mateDown(place(-7, -5)) }],
      [40, () => { Object.assign(mate, { state: 'up', hp: 50, revive: 0 }); p(s).shock(place(-7, -5)) }],
      [46, () => { Object.assign(W, { phase: 'break', timer: 10 }); p(s).waveClear() }], [50.5, () => p(s).buy()],
    ],
  }
}
const leap = (s, t, from, mine) => [[t, () => s.sfxPlay.leaperCoil(from, mine)], [t + 0.3, () => s.sfxPlay.leaperShriek(from, mine)], [t + 1.1, () => s.sfxPlay.leaperLand([from[0], 0.8, 1.5, from[3]], mine)]]

/** Everything at once: a full yard, a Pack, both bought guns, friends firing, drops and someone on the ground. */
function hordeScene({ wave, alive, shooters }) {
  const W = blank({ phase: 'wave', wave })
  const me = W.players.get('me'), mates = [['b', -7, 3], ['c', 8, 12], ['d', -2, 16]].slice(0, shooters).map(([id, x, z]) => person(id, x, z))
  for (const m of mates) W.players.set(m.id, m)
  const long = wave === 13, end = long ? 60 : 30
  // A ring that closes in. Each one that dies is replaced from the fence.
  const spawn = (id, t) => { const a = id * 2.399, type = id % 11 === 3 ? 'brute' : id % 4 === 1 ? 'runner' : id % 5 === 2 ? 'leaper' : 'walker'; W.zombies.set(id, { id, type, a, d: 19 + id % 5, born: t, rx: 0, rz: 0, st: 'walk', pdead: 0 }) }
  let next = 0
  const pace = { walker: 1.7, runner: 3.2, brute: 1.5, leaper: 2.4 }
  const p = s => s.sfxPlay, once = id => place(...[W.players.get(id)].flatMap(m => [m.rx, m.rz - 9]))
  let last = 0
  return {
    W, warm: true,
    each(t) {
      const dt = t - last
      last = t
      while (W.zombies.size < Math.min(alive, 4 + t * 3)) spawn(next++, t)
      for (const z of W.zombies.values()) {
        z.d = Math.max(1.4, z.d - pace[z.type] * dt)
        z.rx = Math.cos(z.a) * z.d
        z.rz = 9 + Math.sin(z.a) * z.d
      }
      for (const m of mates) if (m.state === 'down') m.bleed -= dt
    },
    events(s, hearing) {
      const nearest = () => [...W.zombies.values()].sort((a, b) => a.d - b.d)[0]
      const die = () => { const z = nearest(); if (!z) return; p(s).kill(z.id % 3 === 0); hearing?.die(z.id, { x: 0, z: 9, yaw: 0 }); W.zombies.delete(z.id) }
      const list = [[0, () => { hearing.since = 0; p(s).waveStart(long ? 13 : 19) }]]
      // Your own gun: carbine, then the shotgun, then the long rifle.
      for (let t = 3; t < end - 4; t += 2.1) {
        const gun = ['carbine', 'carbine', 'squelch', 'longwave'][Math.floor(t / (long ? 9 : 5)) % 4], n = gun === 'carbine' ? 11 : 4, gap = gun === 'carbine' ? 0.1 : 0.42
        for (let i = 0; i < n; i++) list.push([t + i * gap, () => { if (i % 3 === 1) p(s).hit(i % 2 === 0); p(s).shot(1, gun); if (gun === 'squelch') p(s).pump(gap) }])
        for (const at of [0.45, 0.95, 1.5]) list.push([t + at, die])
      }
      mates.forEach((m, k) => {
        for (let t = 4 + k * 0.7; t < end - 5; t += 2.6 + k * 0.5) {
          const gun = ['carbine', 'squelch', 'carbine'][k]
          for (let i = 0; i < (k === 1 ? 3 : 8); i++) list.push([t + i * (k === 1 ? 0.5 : 0.1), () => { if (m.state === 'up') p(s).remoteShot(once(m.id), gun) }])
        }
      })
      const leaps = long ? [14, 21, 33, 44] : [6, 10, 14.5, 18, 22]
      leaps.forEach((t, i) => list.push(...leap(s, t, place(i % 2 ? 6 : -5, i % 3 ? -3 : 4), i % 3 !== 2)))
      const b = mates[0]
      const at = long ? { squad: 5, mic: 17, call: 41, prime: 27, oc: 36, air: 51, hurt: 23, down: 29.5 } : { squad: 3, mic: 5, prime: 12, oc: 0, call: 24, air: 26.5, hurt: 9, down: 16 }
      list.push([at.squad, () => p(s).packSquad(place(-18, -14))], [at.mic, () => p(s)['drop-mic']()], [at.prime, () => p(s)['drop-prime']()], [at.air, () => { p(s)['drop-air'](); for (const z of [...W.zombies.values()]) if (z.d < 14) { hearing.die(z.id, { x: 0, z: 9, yaw: 0 }); W.zombies.delete(z.id) } }])
      if (at.oc) list.push([at.oc, () => p(s)['drop-oc']()])
      list.push([at.hurt, () => { p(s).hurt(24); me.hp = 28 }], [at.hurt + 6, () => { me.hp = 90 }])
      list.push([at.down, () => { Object.assign(b, { state: 'down', hp: 0, bleed: 22 }); p(s).mateDown(once('b')) }], [at.call, () => { p(s)['drop-call'](); Object.assign(b, { state: 'up', hp: 50 }) }])
      if (long) list.push([54, () => { W.zombies.clear(); alive = 0; Object.assign(W, { phase: 'break', timer: 10 }); p(s).waveClear() }])
      return list.sort((x, y) => x[0] - y[0])
    },
  }
}
/** Same maths as ears.js, for a player at the middle who faces north. */
function place(dx, dz) { const d = Math.hypot(dx, dz); return [dx / d * 0.8, 1 / (1 + d * 0.16), d, -dz / d] }

/** The same cues on v0.6.0, whose sounds took fewer facts. A cue it never had is silent. */
function asBefore(s) {
  const p = s.sfxPlay, spot = f => (at, ...more) => f(at[0], at[1], ...more)
  const none = () => {}
  const pitch = { walker: 1, runner: 1.35, brute: 0.6 }
  return { ...s, setCondition: none, setRescue: none, sfxPlay: {
    ...p, shot: () => p.shot(), groan: (at, type) => p.groan(at[0], at[1], pitch[type]), swipe: spot((a, b) => p.swipe(a, b)), shock: spot((a, b) => p.shock(a, b)),
    remoteShot: spot((a, b) => p.remoteShot(a, b)), hurt: () => p.hurt(), hit: h => p.hit(h), kill: h => p.kill(h), waveStart: n => p.waveStart(n), waveClear: () => p.waveClear(),
    heartbeat: () => p.heartbeat(), down: () => p.down(), revive: () => p.revive(), buy: () => p.buy(), reload: d => p.reload(d),
    lowAmmo: none, choke: none, leaperCoil: none, leaperShriek: none, leaperLand: none, linemanStep: none, linemanRoar: none, linemanAim: none, linemanCrash: none, behind: (at, type) => p.groan(at[0], at[1], pitch[type]), bruteStep: none, mateDown: none, mateBeacon: none, mateLost: none, creak: none } }
}

/** Render one cue. Returns 16-bit stereo as base64. */
async function render(make, name, takes, still, only, without) {
  // Same dice every time, so a change you hear is a change in the code.
  let seed = 7
  Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const { len, play, world } = CUES[name]
  // Time for the wind to fade in.
  const lead = 3
  const ctx = new OfflineAudioContext(2, (len + lead) * RATE, RATE)
  window.AudioContext = function () { return ctx }
  const raw = make()
  const fresh = 'buildAudio' in raw
  raw.setAmbience(still ? 0 : 0.42)
  if (still) raw.setMusic?.(0)
  if (fresh) await raw.buildAudio(ctx)
  else raw.prepareAudio()
  // Let Chrome finish loading its ear shapes. An offline render doesn't wait for them.
  await new Promise(done => setTimeout(done, 400))
  if (takes) for (const [k, v] of Object.entries(takes)) await raw.addTake(k, v)
  const s = fresh ? raw : asBefore(raw)
  for (const sounds of Object.values(raw.FEATURES ?? {})) raw.addSounds(sounds)
  for (const k of Object.keys(raw.sfxPlay)) if ((only.length && !only.includes(k)) || without.includes(k)) raw.sfxPlay[k] = () => () => {}
  const when = new Map()
  const plan = (t, f) => { const k = Math.round((t + lead) * RATE / 128); when.set(k, [...(when.get(k) ?? []), f]) }
  if (world) {
    const scene = world()
    const hearing = fresh ? new raw.Hearing(raw) : null
    if (fresh) {
      if (scene.warm) hearing.phase = 'break'
      let last = 0
      for (let i = 0; i < len * 60; i++) plan(i / 60, () => {
        const t = i / 60
        scene.each?.(t)
        if (scene.W.phase === 'break') scene.W.timer -= t - last
        last = t
        hearing.update(1 / 60, scene.W, { x: 0, z: 9, yaw: 0 }, scene.W.players.get('me'))
      })
    } else {
      // v0.6.0 picked any zombie at random, near or far.
      let next = 12
      for (let i = 0; i < len * 60; i++) plan(i / 60, () => {
        scene.each?.(i / 60)
        const list = [...scene.W.zombies.values()]
        if (i / 60 < next || !list.length) return
        const z = list[Math.floor(Math.random() * list.length)]
        s.sfxPlay.groan(place(z.rx, z.rz - 9), z.type)
        next = i / 60 + (0.6 + Math.random() * 1.2) / Math.sqrt(Math.max(1, list.length / 4))
      })
    }
    for (const [t, f] of scene.events(s, hearing)) plan(t, f)
  } else for (const [t, f] of play(s)) plan(t, f)
  let broke = null
  for (const [k, fs] of when) if (k * 128 < ctx.length) ctx.suspend(k * 128 / RATE).then(() => { try { for (const f of fs) f() } catch (e) { broke ??= e } ctx.resume() })
  const done = await ctx.startRendering()
  if (broke) throw broke
  const [l, r] = [0, 1].map(c => done.getChannelData(c).subarray(lead * RATE))
  const pcm = new Int16Array(l.length * 2)
  for (let i = 0; i < l.length; i++) {
    pcm[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767
    pcm[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767
  }
  const bytes = new Uint8Array(pcm.buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}
