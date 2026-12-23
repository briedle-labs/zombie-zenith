import * as THREE from 'three';
import { mergeAndDisposeParts, pushBevelBox, pushBox, pushCyl, pushSculptedSphere, pushSphere } from './kit.js';
import { J, SIDES, Mold, Rig, byHeight, contactShadow, lump, melt, mix, pair, skeleton, smooth } from './body.js';

const TAU = Math.PI * 2;
const REST = skeleton({ hip: 0.95, chest: 1.21, neck: 1.46, head: 1.52, headZ: 0.012, shoulder: 0.192, shoulderY: 1.4, upper: 0.285, fore: 0.265, stance: 0.1, knee: 0.5 });
// The carbine hangs on the jaw joint, which people do not need.
const GUN = J.jaw;
REST[GUN] = new THREE.Vector3(0, 1.3, 0.3);
const GRIP = new THREE.Vector3(0, -0.075, -0.075);
const FOREGRIP = new THREE.Vector3(0, -0.035, 0.235);

const SQUAD = [
  { parka: 0x2c6fa1, dark: 0x1a4262, safety: 0xf29329, beanie: 0x263240, skin: 0xd9a786, hair: 0x4a2f1f },
  { parka: 0x227d78, dark: 0x144a47, safety: 0xf0c432, beanie: 0x2b363a, skin: 0x8a5a3e, hair: 0x1a1412, beard: true },
  { parka: 0xcad3e0, dark: 0x8a96aa, safety: 0xdc4a2e, beanie: 0x343a46, skin: 0xe6bd9c, hair: 0x8a5a2c },
  { parka: 0xc47e28, dark: 0x7d4c14, safety: 0x294466, beanie: 0x2c323c, skin: 0xb98260, hair: 0x241a16, beard: true },
];
const PANTS = new THREE.Color(0x2f3645);
const BOOT = new THREE.Color(0x5c4230);
const GLOVE = new THREE.Color(0x232730);
const PACK = 0x3c4452;

const crease = (a, y) => Math.sin(a * 2 + y * 47) * Math.sin(y * 71 + a);

const BODY = melt(
  lump(0.13, [0, 1.32, -0.005], { b: [0, 1.2, 0.0], r1: 0.124, sx: 1.18, sz: 0.88 }),
  lump(0.058, [-0.15, 1.39, -0.012], { b: [0.15, 1.39, -0.012], k: 0.07 }),
  lump(0.118, [0, 1.08, 0], { sx: 1.16, sz: 0.88, k: 0.07 }),
  pair(0.098, [0.058, 0.95, -0.006], { k: 0.05 }),
  pair(0.036, [0.03, 1.46, -0.02], { b: [0.13, 1.41, -0.018], r1: 0.044, k: 0.05 }),
  pair(0.102, [0.1, 0.9, 0], { b: [0.104, 0.74, 0], k: 0.04 }),
);

function torsoOn(m, kit) {
  const parka = new THREE.Color(kit.parka), dark = new THREE.Color(kit.dark), safety = new THREE.Color(kit.safety);
  const spine = byHeight([J.neck, 1.455, 0.02], [J.chest, 1.18, 0.06], [J.spine, 1.03, 0.05], [J.hips]);
  const quilts = [1.4, 1.392, 1.352, 1.312, 1.304, 1.262, 1.222, 1.214, 1.2105, 1.2065, 1.17, 1.13, 1.122, 1.08, 1.04, 1.032];
  const ys = [1.535, 1.53, 1.5, 1.452, 1.448, 1.425, ...quilts, 0.985, 0.94, 0.89, 0.842, 0.838, 0.802, 0.8];
  const seam = y => [1.396, 1.308, 1.218, 1.126, 1.036].some(s => Math.abs(y - s) < 0.006);
  m.tube(BODY, ys, 24, {
    bind(p, out) {
      spine(p, out);
      if (p[1] < 0.94) {
        out[0] = J.hips;
        out[1] = J.thigh[p[0] > 0 ? 1 : 0];
        out[2] = 0.6 * smooth(0.94, 0.8, p[1]) * smooth(0, 0.06, Math.abs(p[0]));
      }
    },
    puff(a, y, e, y0) {
      if (y0 < 0.801) return -0.03;
      if (y0 > 1.532) return -0.004;
      if (y0 > 1.45) return 0.036;
      return 0.024 + (seam(y0) ? -0.007 : 0.006) + 0.004 * crease(a, y) + 0.016 * smooth(0.98, 0.8, y0);
    },
    paint(c, p, y0, col, n) {
      c.copy(parka);
      if (y0 > 1.45) c.copy(dark).multiplyScalar(y0 > 1.532 ? 0.5 : 1);
      else if (y0 < 1.314 && y0 > 1.209) c.copy(safety);
      else if (y0 < 0.841) c.copy(dark);
      else if (Math.abs(p[0]) < 0.014 && n.z > 0.5) c.copy(dark);
      if (seam(y0)) c.multiplyScalar(0.74);
      c.multiplyScalar(0.86 + 0.16 * n.y + 0.06 * n.z);
    },
  });
  const gear = [];
  for (const s of SIDES) {
    pushBevelBox(gear, 0.036, 0.3, 0.02, 0.006, 0x2a303b, s * 0.098, 1.31, 0.148, -0.16, 0, s * 0.05);
    pushBevelBox(gear, 0.085, 0.09, 0.034, 0.01, 0x363e4b, s * 0.105, 1.085, 0.132, 0, s * 0.35, 0);
  }
  pushBevelBox(gear, 0.05, 0.095, 0.032, 0.008, 0x1d222b, 0.098, 1.345, 0.168, -0.16, 0.1, 0);
  pushCyl(gear, 0.004, 0.005, 0.15, 5, 0x14171d, 0.114, 1.45, 0.155);
  pushBevelBox(gear, 0.3, 0.39, 0.15, 0.04, PACK, 0, 1.25, -0.205);
  pushBevelBox(gear, 0.25, 0.14, 0.06, 0.02, 0x4a5464, 0, 1.17, -0.29);
  pushBevelBox(gear, 0.27, 0.05, 0.165, 0.014, kit.safety, 0, 1.36, -0.21);
  pushCyl(gear, 0.056, 0.056, 0.31, 9, kit.safety, 0, 1.485, -0.2, 0, 0, Math.PI * 0.5);
  pushCyl(gear, 0.006, 0.009, 0.42, 5, 0x23262e, -0.12, 1.6, -0.24);
  m.add(mergeAndDisposeParts(gear), J.chest);
  const belt = [];
  pushBevelBox(belt, 0.06, 0.13, 0.05, 0.012, 0x2a303b, 0.185, 0.88, 0.01, 0, 0, 0.08);
  pushBevelBox(belt, 0.07, 0.07, 0.05, 0.012, 0x363e4b, -0.17, 0.93, 0.05, 0, -0.7, 0);
  m.add(mergeAndDisposeParts(belt), J.hips);
}

function headOn(m, kit) {
  const h = REST[J.head];
  const at = (x, y, z) => [x, h.y + 0.09 + y, h.z + 0.02 + z];
  const skin = new THREE.Color(kit.skin), hair = new THREE.Color(kit.hair), wool = new THREE.Color(kit.beanie), safety = new THREE.Color(kit.safety);
  const cranium = lump(0.1, at(0, 0.034, -0.014), { sx: 0.88, sz: 1.04 });
  m.ball(melt(
    cranium,
    lump(0.072, at(0, -0.034, 0.03), { sx: 0.92, sy: 1.12 }),
    lump(0.011, at(-0.042, 0.02, 0.086), { b: at(0.042, 0.02, 0.086), k: 0.024 }),
    lump(0.0095, at(0, 0.008, 0.094), { b: at(0, -0.024, 0.112), r1: 0.0135, k: 0.014 }),
    lump(0.03, at(0, -0.06, 0.066), { sx: 1.1, sy: 0.8, k: 0.03 }),
    lump(0.024, at(-0.012, -0.104, 0.058), { b: at(0.012, -0.104, 0.058), k: 0.036 }),
    pair(0.019, at(0.035, -0.002, 0.108), { cut: true, k: 0.018 }),
    pair(0.017, at(0.092, -0.012, -0.012), { sx: 0.5, sy: 1.4, k: 0.012 }),
    lump(0.055, at(0, -0.09, -0.012), { b: [0, h.y - 0.02, 0] }),
  ), at(0, 0, 0), 25, 30, {
    front: 0.5, bind: J.head,
    paint(c, p, r, col, n) {
      const x = p[0], y = p[1] - h.y - 0.09, z = p[2] - h.z - 0.02;
      c.copy(skin).multiplyScalar(0.8 + 0.2 * smooth(-0.6, 0.4, n.y + n.z * 0.5));
      if (z < 0.02 && y > -0.055 + z * 0.4) c.copy(hair);
      if (kit.beard && z > 0.02 && y < -0.045 && Math.hypot(x, y + 0.068) > 0.018) c.lerp(hair, 0.75);
      if (z < 0.05) return;
      const brow = Math.hypot((Math.abs(x) - 0.036) * 0.55, y - 0.023);
      c.lerp(hair, 0.85 * smooth(0.0145, 0.008, brow));
      c.lerp(GLOVE, 0.35 * smooth(0.026, 0.012, Math.hypot(Math.abs(x) - 0.036, y + 0.002)));
      c.lerp(LIPS, 0.6 * smooth(0.02, 0.01, Math.hypot(x * 0.6, (y + 0.066) * 1.7)));
    },
  });
  // Calm, dark eyes in whites: nothing on this side of the wire glows yellow.
  for (const s of SIDES) {
    m.ball(melt(lump(0.0135, at(s * 0.035, -0.001, 0.08), { sx: 1.1 })), at(s * 0.035, -0.001, 0.08), 7, 10, {
      front: 0.6, bind: J.head,
      paint(c, p, r, col, n) { c.set(n.z > 0.76 ? 0x1a1410 : 0xe8e2d8); },
    });
  }
  m.tube(melt(cranium), [0.139, 0.13, 0.106, 0.08, 0.068, 0.065, 0.034, 0.03].map(y => h.y + 0.09 + y), 18, {
    z: h.z + 0.008, bind: J.head,
    puff(a, y, e, y0) {
      const v = y0 - h.y - 0.09;
      return (v < 0.032 ? -0.002 : v < 0.066 ? 0.019 : 0.012) + 0.0022 * Math.cos(a * 9);
    },
    paint(c, p, y0) { c.copy(y0 - h.y - 0.09 < 0.0665 ? safety : wool).multiplyScalar(0.9); },
  });
  const gear = [];
  for (const s of SIDES) pushCyl(gear, 0.034, 0.036, 0.03, 10, 0x22262e, s * 0.098, h.y + 0.082, h.z + 0.004, 0, 0, Math.PI * 0.5);
  pushCyl(gear, 0.02, 0.024, 0.03, 9, 0x2a2f3a, 0, h.y + 0.14, h.z + 0.134, Math.PI * 0.5, 0, 0);
  pushBox(gear, 0.006, 0.006, 0.075, 0x22262e, -0.09, h.y + 0.05, h.z + 0.045, 0.35, 0.42, 0);
  m.add(mergeAndDisposeParts(gear), J.head);
}

function limbsOn(m, kit) {
  const parka = new THREE.Color(kit.parka), dark = new THREE.Color(kit.dark), safety = new THREE.Color(kit.safety);
  for (let i = 0; i < 2; i++) {
    const s = SIDES[i];
    const { x, y, z } = REST[J.arm[i]], elbow = REST[J.fore[i]].y, wrist = REST[J.hand[i]].y;
    const arm = melt(
      lump(0.064, [x, y - 0.012, z]), lump(0.054, [x, y - 0.03, z], { b: [x, elbow, z], r1: 0.047 }),
      lump(0.047, [x, elbow - 0.02, z], { b: [x, wrist, z], r1: 0.036, k: 0.03 }),
    );
    const ys = [y + 0.052, y + 0.046, y + 0.014, y - 0.03, y - 0.066, y - 0.07, y - 0.116, y - 0.12, y - 0.17, elbow + 0.06, elbow + 0.024, elbow - 0.012, elbow - 0.05, elbow - 0.1, elbow - 0.16, wrist + 0.052, wrist + 0.048, wrist + 0.004, wrist];
    m.tube(arm, ys, 11, {
      x, z, bind: byHeight([J.chest, y + 0.035, 0.025], [J.arm[i], elbow, 0.05], [J.fore[i], wrist, 0.02], [J.hand[i]]),
      puff: (a, v, e, y0) => (y0 < wrist + 0.05 ? 0.014 : 0.014 + 0.007 * crease(a + i, v)),
      paint(c, p, y0, col, n) {
        c.copy(y0 < wrist + 0.05 ? GLOVE : y0 < y - 0.068 && y0 > y - 0.118 ? safety : y0 < elbow + 0.03 ? dark : parka).multiplyScalar(0.84 + 0.2 * n.y);
      },
    });
    const glove = c => { c.copy(GLOVE).multiplyScalar(1.25); };
    m.ball(melt(lump(0.032, [x, wrist - 0.004, z], { b: [x, wrist - 0.055, z], r1: 0.035, sz: 0.6 })), [x, wrist - 0.03, z], 7, 9, { bind: J.hand[i], paint: glove });
    // Fingers closed round a grip.
    for (let f = 0; f < 4; f++) {
      const u = x + (f - 1.5) * 0.0165;
      m.strand([[u, wrist - 0.075, z], [u, wrist - 0.104, z - 0.022], [u, wrist - 0.084, z - 0.052]], 0.0105, 0.0085, 4, glove, J.hand[i]);
    }
    m.strand([[x - s * 0.026, wrist - 0.03, z - 0.004], [x - s * 0.036, wrist - 0.062, z - 0.03]], 0.0115, 0.0085, 4, glove, J.hand[i]);

    const hip = REST[J.thigh[i]], knee = REST[J.shin[i]].y;
    const leg = melt(
      lump(0.092, [hip.x, hip.y - 0.04, -0.002], { b: [hip.x, knee, 0.006], r1: 0.062 }),
      lump(0.063, [hip.x, knee - 0.1, -0.014], { b: [hip.x, 0.1, 0], r1: 0.046, k: 0.05 }),
    );
    m.tube(leg, [hip.y + 0.04, hip.y - 0.03, hip.y - 0.12, hip.y - 0.2, knee + 0.11, knee + 0.07, knee + 0.066, knee, knee - 0.056, knee - 0.06, knee - 0.12, 0.28, 0.232, 0.228, 0.16, 0.12], 12, {
      x: hip.x, bind: byHeight([J.hips, hip.y - 0.015, 0.05], [J.thigh[i], knee, 0.055], [J.shin[i], 0.1, 0.02], [J.foot[i]]),
      puff: (a, v, e, y0) => (y0 < 0.23 ? 0.016 : 0.012 + 0.006 * crease(a, v)) + (y0 < knee + 0.068 && y0 > knee - 0.058 && Math.cos(a) > 0.2 ? 0.014 : 0),
      paint(c, p, y0, col, n) {
        if (y0 < 0.23) c.copy(BOOT);
        else if (y0 < knee + 0.068 && y0 > knee - 0.058 && n.z > 0.1) c.copy(GLOVE);
        else c.copy(PANTS);
        c.multiplyScalar(0.86 + 0.14 * n.z);
      },
    });
    const boot = melt(
      lump(0.054, [hip.x, 0.15, 0], { b: [hip.x, 0.07, -0.01] }),
      lump(0.052, [hip.x, 0.046, -0.03], { b: [hip.x + s * 0.01, 0.036, 0.122], r1: 0.043, k: 0.03 }),
    );
    m.ball((px, py, pz) => Math.max(boot(px, py, pz), 0.002 - py), [hip.x, 0.06, 0.03], 9, 13, {
      bind: byHeight([J.shin[i], 0.12, 0.02], [J.foot[i]]),
      paint(c, p) { c.copy(BOOT).multiplyScalar(p[1] < 0.022 ? 0.35 : 1); },
    });
  }
}

function carbine(m, kit) {
  const { x, y, z } = REST[GUN];
  const parts = [];
  const DARK = 0x2b303c, WOOD = 0x7a4e30;
  pushBevelBox(parts, 0.054, 0.08, 0.33, 0.012, DARK, x, y, z);
  pushBevelBox(parts, 0.045, 0.076, 0.21, 0.012, WOOD, x, y - 0.018, z - 0.245);
  pushBevelBox(parts, 0.056, 0.06, 0.25, 0.014, WOOD, x, y, z + 0.265);
  pushBox(parts, 0.058, 0.02, 0.13, kit.safety, x, y + 0.014, z);
  pushCyl(parts, 0.013, 0.015, 0.2, 9, 0x222630, x, y + 0.01, z + 0.45, Math.PI * 0.5, 0, 0);
  pushCyl(parts, 0.022, 0.019, 0.08, 9, 0x454c5a, x, y + 0.01, z + 0.56, Math.PI * 0.5, 0, 0);
  pushBevelBox(parts, 0.038, 0.17, 0.066, 0.008, 0x222630, x, y - 0.115, z + 0.075, 0.22, 0, 0);
  pushBevelBox(parts, 0.036, 0.1, 0.046, 0.008, 0x242830, x, y - 0.08, z - 0.085, -0.25, 0, 0);
  pushCyl(parts, 0.018, 0.018, 0.07, 9, 0x3b404c, x, y + 0.062, z - 0.01, Math.PI * 0.5, 0, 0);
  m.add(mergeAndDisposeParts(parts), GUN);
}

const LIPS = new THREE.Color(0x8a4a42);
const _v = new THREE.Vector3();
const _e = new THREE.Euler();
const _handle = new THREE.Vector3();
let _cache = null;

function squadCache() {
  if (_cache) return _cache;
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  // Brightest where a flame faces you and nothing at its edges, so it reads as gas and not as petals.
  const flash = new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vP = mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec3 vN; varying vec3 vP;
      void main(){
        float core = abs(dot(normalize(vN), normalize(vP)));
        gl_FragColor = vec4(mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.90, 0.66), core * core), core * core * 0.9);
        #include <colorspace_fragment>
      }`,
  });
  const lit = (r, color) => { const parts = []; pushSphere(parts, r, 8, 6, color); return mergeAndDisposeParts(parts); };
  const burst = [];
  pushSculptedSphere(burst, 0.14, 0.032, 0.032, 8, 6, 0xffe48a, 0, 0, 0, null, null);
  pushSculptedSphere(burst, 0.032, 0.14, 0.032, 8, 6, 0xffe48a, 0, 0, 0, null, null);
  pushSculptedSphere(burst, 0.042, 0.042, 0.18, 8, 6, 0xffaa42, 0, 0, 0.06, null, null);
  _cache = {
    glow, flash,
    beacon: lit(0.02, 0xffffff),
    lamp: lit(0.019, 0xffe6a0),
    burst: mergeAndDisposeParts(burst),
    bodies: SQUAD.map(kit => {
      const m = new Mold();

      torsoOn(m, kit);
      headOn(m, kit);
      limbsOn(m, kit);
      carbine(m, kit);
      return m.finish();
    }),

  };
  return _cache;
}

const BEACON_AT = new THREE.Vector3(0.05, 1.3, -0.285);
const LAMP_AT = new THREE.Vector3(0, REST[J.head].y + 0.14, REST[J.head].z + 0.148);
const MUZZLE_AT = new THREE.Vector3(REST[GUN].x, REST[GUN].y + 0.01, REST[GUN].z + 0.64);

/** The squad slot sets the uniform. Faces +Z. Call userData.animate(seconds, moving, attacking) each frame. */
export function makeSurvivor(slot = 0) {
  const cache = squadCache();
  const rig = new Rig(REST, cache.bodies[slot % cache.bodies.length]);
  const { p, q } = rig;
  const root = new THREE.Group();
  root.name = 'survivor';
  const beacon = new THREE.Mesh(cache.beacon, cache.glow);
  beacon.name = 'friendlyBeacon';
  const lamp = new THREE.Mesh(cache.lamp, cache.glow);
  lamp.name = 'headlamp';
  const flash = new THREE.Mesh(cache.burst, cache.flash);
  flash.name = 'survivorMuzzleFlash';
  flash.visible = false;
  root.add(contactShadow(0.92), rig.mesh, beacon, lamp, flash);

  let last = 0, go = 0, aim = 0, phase = slot * 0.3;
  const hold = (i, spot, s) => {
    _handle.copy(spot).applyQuaternion(q[GUN]).add(p[GUN]);
    // The palm sits a little past the wrist.
    _v.subVectors(_handle, p[J.arm[i]]).normalize().multiplyScalar(-0.055);
    _handle.add(_v);
    rig.attach(J.arm[i], J.chest);
    rig.reach(J.arm[i], _handle.x, _handle.y, _handle.z, s * 0.5, -0.8, -0.2, -1);
  };

  const pose = (seconds, moving, attacking) => {
    const t = Number.isFinite(seconds) ? seconds : 0;
    const dt = Math.min(0.1, Math.max(0, t - last));
    last = t;
    go += ((moving ? 1 : 0) - go) * (1 - Math.exp(-10 * dt));
    aim += ((attacking ? 1 : 0) - aim) * (1 - Math.exp(-(attacking ? 22 : 5) * dt));
    phase += dt * 1.75;
    const ph = phase * TAU, beat = Math.sin(ph), breath = Math.sin(t * 1.9 + slot);
    const kick = attacking ? Math.abs(Math.sin(t * 28)) : 0;
    // A downed teammate is laid on their back by the game, so they curl up, draw a knee in and keep the carbine level.
    const down = root.parent ? Math.min(1, Math.max(0, -root.parent.rotation.x / 1.25)) : 0;
    const lean = 0.07 + 0.13 * go + 0.06 * aim + 0.75 * down;

    p[J.hips].copy(REST[J.hips]);
    p[J.hips].y += -0.035 - 0.03 * go + 0.022 * go * Math.cos(2 * ph) + 0.004 * breath;
    p[J.hips].z = -0.02 - 0.05 * go;
    // A rifle stance is bladed: the support side leads.
    q[J.hips].setFromEuler(_e.set(lean * 0.4, -0.12 - 0.14 * beat * go, 0.04 * Math.cos(ph) * go));
    rig.attach(J.spine, J.hips, lean * 0.3, -0.06 + 0.1 * beat * go, -0.03 * Math.cos(ph) * go);
    rig.attach(J.chest, J.spine, lean * 0.3 + 0.012 * breath - 0.03 * kick, -0.08 + 0.09 * beat * go, 0);
    const look = (1 - aim) * (1 - go) * 0.26 * Math.sin(t * 0.6 + slot * 2);
    rig.attach(J.neck, J.chest, -lean * 0.4 + 0.08 * aim, 0.12 + look * 0.4, 0.05 * aim);
    rig.attach(J.head, J.neck, -lean * 0.35 + 0.06 * aim, 0.12 + look * 0.6, 0.1 * aim);

    // Low ready while moving, up to the shoulder to fire.
    q[GUN].setFromEuler(_e.set(mix(mix(0.42, -0.03 * kick, aim) + 0.05 * beat * go, 1.02 - 0.03 * kick, down), mix(0.3, 0.02, aim), mix(-0.12, 0, aim)));
    p[GUN].set(mix(0.03, -0.075, aim), mix(mix(1.17, 1.41, aim), 1.12 + 0.03 * kick, down) + 0.014 * Math.sin(2 * ph) * go + 0.006 * breath, mix(mix(0.27, 0.33, aim) - 0.045 * kick, 0.42, down)).add(_v.set(p[J.hips].x, p[J.hips].y - REST[J.hips].y, 0));
    hold(0, GRIP, -1);
    hold(1, FOREGRIP, 1);
    for (let i = 0; i < 2; i++) {
      q[J.hand[i]].copy(q[GUN]);
      rig.turn(J.hand[i], -1.2, 0, SIDES[i] * (i ? -1.2 : 0.35));
      const s = SIDES[i];
      _v.subVectors(REST[J.thigh[i]], REST[J.hips]).applyQuaternion(q[J.hips]).add(p[J.hips]);
      p[J.thigh[i]].copy(_v);
      const f = (((phase + (i ? 0.5 : 0)) % 1) + 1) % 1;
      const swing = f < 0.42 ? 0 : (f - 0.42) / 0.58;
      const z = f < 0.42 ? 0.36 * (1 - (2 * f) / 0.42) : 0.36 * (2 * smooth(0, 1, swing) - 1);
      const heel = go * (f < 0.42 ? 0.7 * smooth(0.55, 1, f / 0.42) : mix(0.7, -0.3, smooth(0, 0.85, swing)));
      const fy = REST[J.foot[i]].y + go * 0.2 * Math.sin(Math.PI * swing) + 0.11 * Math.sin(Math.max(0, heel));
      rig.reach(J.thigh[i], REST[J.thigh[i]].x + s * mix(0.035 * (1 - go), 0.06, down), mix(fy, i ? 0.12 : 0.42, down), mix(go * z + (1 - go) * (i ? 0.13 : -0.13), i ? 0.07 : -0.01, down), s * 0.18, 0, 1, 1);
      q[J.foot[i]].setFromEuler(_e.set(mix(heel, i ? 0.2 : 1.1, down), s * 0.14 - 0.1, 0));
    }
    rig.write();
    rig.carry(beacon, J.chest, BEACON_AT);
    rig.carry(lamp, J.head, LAMP_AT);
    rig.carry(flash, GUN, MUZZLE_AT);
    flash.visible = !!attacking && Math.sin(t * 56) > 0.15;
    if (flash.visible) {
      flash.rotateZ(t * 19);
      flash.scale.setScalar(0.8 + kick * 0.45);
    }
  };
  pose(0, false, false);
  root.userData.animate = pose;
  return root;
}
