import * as THREE from 'three';
import { J, SIDES, Mold, Rig, byHeight, contactShadow, lump, melt, mix, pair, skeleton, smooth, speck } from './body.js';

const TAU = Math.PI * 2;
const BLOOD = new THREE.Color(0x4a0a0d);
const DRIED = new THREE.Color(0x2a0b0e);
const BONE = new THREE.Color(0xb9ae90);
const SOCKET = new THREE.Color(0x120c14);
const BRUISE = new THREE.Color(0x4a3a4c);

const blot = p => 0.5 + 0.5 * Math.sin(p[0] * 37 + 1.7 * Math.sin(p[1] * 27)) * Math.cos(p[2] * 31 + p[1] * 19);
const fold = (a, y, s) => Math.sin(a * 3 + y * 41 + s) * Math.sin(y * 63 + a * 2 + s * 2);
const steps = (from, to, n) => Array.from({ length: n }, (_, i) => mix(from, to, i / (n - 1)));

const BUILDS = {
  walker: {
    rest: skeleton({}),
    torso: melt(
      lump(0.122, [0, 1.31, -0.018], { b: [0, 1.2, -0.004], r1: 0.112, sx: 1.2, sz: 0.88 }),
      lump(0.052, [-0.165, 1.372, -0.018], { b: [0.165, 1.372, -0.018], k: 0.08 }),
      pair(0.05, [0.13, 1.26, -0.03], { k: 0.06 }),
      lump(0.1, [0, 1.07, 0], { sx: 1.14, sz: 0.86, k: 0.07 }),
      pair(0.094, [0.055, 0.93, -0.008], { k: 0.05 }),
      pair(0.09, [0.095, 0.88, -0.004], { b: [0.097, 0.72, 0], r1: 0.084, k: 0.04 }),
      pair(0.034, [0.03, 1.455, -0.035], { b: [0.13, 1.4, -0.028], r1: 0.042, k: 0.05 }),
      lump(0.056, [0, 1.38, -0.022], { b: [0, 1.53, 0.0], r1: 0.05 }),
    ),
    arm: [0.05, 0.043, 0.043, 0.031],
    leg: [0.088, 0.058, 0.06, 0.04],
    hand: 1.12,
    skull: 1,
  },
  runner: {
    rest: skeleton({ hip: 0.96, chest: 1.2, shoulder: 0.178, shoulderY: 1.38, upper: 0.32, fore: 0.32, stance: 0.088, knee: 0.5 }),
    torso: melt(
      lump(0.115, [0, 1.31, -0.022], { b: [0, 1.22, -0.004], r1: 0.106, sx: 1.18, sz: 0.9 }),
      lump(0.037, [-0.165, 1.372, -0.018], { b: [0.165, 1.372, -0.018], k: 0.06 }),
      lump(0.066, [0, 1.07, -0.03], { sx: 1.2, sz: 0.95, k: 0.07 }),
      pair(0.074, [0.055, 0.965, -0.006], { k: 0.04 }),
      pair(0.07, [0.088, 0.9, -0.004], { b: [0.088, 0.74, 0], r1: 0.064, k: 0.04 }),
      pair(0.022, [0.03, 1.45, -0.035], { b: [0.13, 1.4, -0.028], r1: 0.03, k: 0.05 }),
      pair(0.04, [0.085, 1.32, -0.085], { k: 0.03 }),
      lump(0.042, [0, 1.38, -0.022], { b: [0, 1.53, 0.0], r1: 0.042 }),
    ),
    arm: [0.037, 0.031, 0.034, 0.024],
    leg: [0.066, 0.045, 0.046, 0.031],
    hand: 1.34,
    skull: 0.97,
  },
  brute: {
    rest: skeleton({ hip: 0.9, chest: 1.17, neck: 1.41, head: 1.49, headZ: 0.05, shoulder: 0.285, shoulderY: 1.35, upper: 0.29, fore: 0.29, stance: 0.135, knee: 0.46 }),
    torso: melt(
      lump(0.185, [0, 1.27, -0.02], { b: [0, 1.15, 0.0], r1: 0.19, sx: 1.22, sz: 0.94 }),
      lump(0.2, [0, 1.03, 0.045], { sx: 1.18, sy: 0.95, sz: 0.98, k: 0.08 }),
      pair(0.135, [0.085, 0.9, -0.02], { k: 0.05 }),
      pair(0.128, [0.135, 0.84, -0.004], { b: [0.135, 0.68, 0], r1: 0.12, k: 0.05 }),
      pair(0.1, [0.06, 1.44, -0.06], { b: [0.265, 1.345, -0.02], r1: 0.1, k: 0.07 }),
      lump(0.16, [0.09, 1.47, -0.13], { k: 0.09 }),
      pair(0.08, [0.1, 1.27, 0.1], { k: 0.06 }),
      lump(0.095, [0, 1.36, 0.0], { b: [0, 1.5, 0.045], r1: 0.08 }),
    ),
    arm: [0.098, 0.074, 0.09, 0.05],
    leg: [0.125, 0.086, 0.09, 0.064],
    hand: 1.65,
    skull: 0.92,
  },
};
BUILDS.leaper = { ...BUILDS.runner, arm: [0.041, 0.035, 0.039, 0.028], hand: 1.6 };

// Everyone here worked at the station, camped below it or came up to look for someone.
const LOOKS = {
  walker: [
    { skin: 0x8f9c82, eye: 0x9dff3c, coat: 0x8a3a22, lining: 0x47211a, shirt: 0x5d5a55, stripe: 0xb9ab7c, pants: 0x2b2d38, boot: 0x1d1a1c, hem: 0.76, open: 1.35, sleeves: [0.96, 1.17], ribs: 1, hat: 'beanie', hatCol: 0x37424c },
    { skin: 0x98a08a, eye: 0x9dff3c, coat: 0x5a5f34, lining: 0x33361f, shirt: 0x3b4250, stripe: 0xd08a2c, pants: 0x34323a, boot: 0x2b211b, hem: 0.86, open: 1.5, sleeves: [1.2, 0.9], hat: 'hardhat', hatCol: 0xc9932a },
    { skin: 0x86957f, eye: 0x9dff3c, coat: 0x2f4152, lining: 0x1d2833, shirt: 0x6a5c4a, pants: 0x3a3630, boot: 0x201c1d, hem: 0.7, open: 1.0, sleeves: [0.88, 0.95], hat: 'hood', hatCol: 0x2f4152 },
    { skin: 0xa0a18c, eye: 0x9dff3c, shirt: 0x5f7078, pants: 0x3d3a45, boot: 0x2a221e, sleeves: [1.15, 1.02], braces: 0x4b2a22, hat: 'hair', hatCol: 0x2a2522, gut: 1 },
  ],
  runner: [
    { skin: 0xb0a893, eye: 0xffa028, pants: 0x2a2c33, sleeves: [2, 2], bare: 1, hat: 'mane', hatCol: 0x1e1a1b, cuffs: 0.3 },
    { skin: 0xa59c8c, eye: 0xffa028, pants: 0x5b2f26, sleeves: [2, 2], bare: 1, hat: 'scalped', cuffs: 0.22 },
  ],
  brute: [
    { skin: 0x7b7182, eye: 0xff4a1c, pants: 0x4a4636, shirt: 0x4a4636, boot: 0x1c191c, sleeves: [2, 2], bib: 1.2, braces: 0x33301f },
    { skin: 0x6f7770, eye: 0xff4a1c, pants: 0x3a2f35, shirt: 0x6b3226, boot: 0x1f1b1a, sleeves: [2, 1.2], bib: 1.12, gut: 1 },
  ],
  leaper: [
    { skin: 0xa9bcc4, eye: 0x9fe9ff, pants: 0x23262e, shirt: 0x8f979c, sleeves: [2, 2], bib: 1.16, hat: 'hood', hatCol: 0xb9c3c6, cuffs: 0.26 },
    { skin: 0xb6c4c8, eye: 0x9fe9ff, pants: 0x2e3138, sleeves: [2, 2], bare: 1, hat: 'scalped', cuffs: 0.34 },
  ],
};

function headOn(m, { rest, skull: s }, look, kind) {
  const h = rest[J.head];
  const at = (x, y, z) => [x * s, h.y + 0.09 + y * s, h.z + 0.025 + z * s];
  const skin = new THREE.Color(look.skin);
  const lean = kind === 'runner' ? 1.35 : 1;
  const jowl = kind === 'brute' ? 1.45 : 1;
  const hairy = look.hat === 'hair' || look.hat === 'mane';
  const ghost = m.glow, wide = kind === 'leaper' ? 1.45 : 1;
  const cranium = lump(0.1 * s, at(0, 0.036, -0.016), { sx: 0.87, sz: 1.06 });
  const field = melt(
    cranium,
    lump(0.068 * s, at(0, -0.03, 0.032), { sx: 0.9, sy: 1.1 }),
    lump(0.015 * s, at(-0.05, 0.02, 0.078), { b: at(0.05, 0.02, 0.078), k: 0.02 }),
    pair(0.016 * s, at(0.05, -0.022, 0.07), { b: at(0.074, -0.006, 0.012), k: 0.022 }),
    kind === 'runner' ? lump(0.013 * s, at(0, -0.02, 0.108), { cut: true, sy: 1.6, k: 0.012 }) : lump(0.01 * s, at(0, 0.008, 0.094), { b: at(0.002, -0.026, 0.11), r1: 0.0145 * s, k: 0.014 }),
    lump(0.032 * s, at(0, -0.054, 0.062), { sx: 1.15, sy: 0.8, k: 0.026 }),
    pair(0.027 * s, at(0.036, -0.003, 0.107), { cut: true, k: 0.014 }),
    pair(0.024 * s * lean, at(0.07, -0.052, 0.058), { cut: true, k: 0.032 }),
    lump(0.034 * s, at(0, -0.1, 0.078), { cut: true, sx: 1.15, k: 0.012 }),
    lump(0.045 * s, at(0, -0.075, -0.02), { b: [0, h.y - 0.01, h.z - 0.01] }),
  );
  m.ball(field, at(0, 0, 0), 27, 32, {
    front: 0.5, bind: J.head,
    paint(c, p, r, col, n) {
      const x = p[0] / s, y = (p[1] - h.y - 0.09) / s, z = (p[2] - h.z - 0.025) / s;
      c.copy(skin).lerp(BRUISE, 0.42 * smooth(0.55, 0.95, blot(p)) + 0.25 * smooth(0.02, -0.06, y));
      c.multiplyScalar(mix(0.72, 1.08, smooth(-0.5, 0.5, n.y + n.z * 0.4)));
      if (look.hat === 'scalped' && y > 0.045 + 0.05 * x + 0.012 * Math.sin(col * 2.1)) {
        c.lerp(y > 0.095 ? BONE : BLOOD, 0.85);
        return 0.8;
      }
      if (hairy && y + z * 0.35 > 0.085 + 0.008 * Math.sin(col * 2.3)) c.set(look.hatCol).multiplyScalar(0.7 + 0.5 * speck(col, r));
      if (z < 0.02) return 0;
      const eye = Math.hypot(Math.abs(x) - 0.036, y + 0.003);
      c.lerp(SOCKET, 0.94 * smooth(0.036, 0.019, eye));
      const mouth = Math.hypot(x * 0.8, y + 0.088);
      c.lerp(DRIED, 0.95 * smooth(0.05, 0.03, mouth + 0.008 * Math.sin(col * 2.7)));
      if (mouth < 0.03) c.multiplyScalar(0.35);
      if (kind === 'runner') c.lerp(SOCKET, 0.9 * smooth(0.022, 0.01, Math.hypot(x, (y + 0.02) * 0.7)));
      return smooth(0.05, 0.03, mouth);
    },
  });
  m.ball(melt(
    pair(0.013 * s * jowl, at(0.058, -0.045, 0), { b: at(0.036 * jowl, -0.1, 0.056), r1: 0.015 * s * jowl, k: 0.02 }),
    lump(0.017 * s * jowl, at(-0.018 * jowl, -0.11, 0.08), { b: at(0.018 * jowl, -0.11, 0.08), k: 0.024 }),
    lump(0.034 * s, at(0, -0.103, 0.045), { sy: 0.5, k: 0.02 }),
  ), at(0, -0.098, 0.045), 9, 16, {
    front: 0.35, bind: J.jaw,
    paint(c, p, r, col, n) {
      c.copy(skin).multiplyScalar(0.82);
      const inside = smooth(0.35, 0.75, n.y);
      c.lerp(DRIED, Math.max(inside, 0.75 * smooth(0.35, 0.7, blot(p))));
      return inside;
    },
  });
  const tooth = (x, y, z, l, w, bind) => m.strand([at(x, y, z), at(x * 0.96, y - l, z + 0.002)], w * s, w * 0.35 * s, 3, 0xbfb38e, bind);
  if (m.detail === 1) for (let t = -3; t <= 3; t++) {
    const x = t * 0.0105, z = 0.04 + Math.sqrt(0.0026 - x * x);
    tooth(x, -0.062, z, 0.014 + 0.008 * speck(t, look.skin), 0.0062, J.head);
    if (t % 3) tooth(x * 0.9, -0.103, z - 0.006, -0.013 - 0.006 * speck(t, 3), 0.0058, J.jaw);
  }
  m.glow = 1;
  for (const side of SIDES) m.ball(melt(lump((m.detail < 1 ? 0.033 : 0.0122) * s * wide, at(side * 0.036, -0.002, 0.082), { sy: 0.78 })), at(side * 0.036, -0.002, 0.082), 6, 8, { bind: J.head, paint(c) { c.set(look.eye); } });
  m.glow = ghost;

  const crown = melt(cranium, lump(0.05 * s, at(0, 0.0, 0.04)));
  const hat = new THREE.Color(look.hatCol);
  const topDown = (...ys) => ys.map(y => h.y + 0.09 + y * s);
  const cap = (ys, cols, puff, extra) => m.tube(crown, topDown(...ys), cols, { z: h.z + 0.012, bind: J.head, puff, paint(c, p) { c.copy(hat).multiplyScalar(0.8 + 0.4 * blot(p)); }, ...extra });
  if (look.hat === 'beanie') cap([0.139, 0.128, 0.1, 0.06, 0.042, 0.04, 0.008, 0.004], 18, (a, y, e, y0) => {
    const v = (y0 - h.y - 0.09) / s;
    return (v < 0.005 ? -0.004 : v < 0.041 ? 0.02 : 0.011) + 0.0025 * Math.cos(a * 9);
  });
  else if (look.hat === 'hardhat') cap([0.139, 0.126, 0.09, 0.05, 0.034, 0.031, 0.027], 18, (a, y, e, y0) => {
    const v = (y0 - h.y - 0.09) / s;
    return v < 0.03 ? 0 : v < 0.035 ? 0.034 + 0.03 * Math.max(0, Math.cos(a)) : 0.024 + (Math.abs(Math.sin(a)) < 0.2 ? 0.006 : 0);
  }, { paint(c, p, y0, col) { c.copy(hat).multiplyScalar(0.55 + 0.6 * blot(p)); if (col > 3 && col < 7) c.lerp(DRIED, 0.8); } });
  else if (look.hat === 'hood') m.tube(crown, topDown(0.158, 0.152, 0.13, 0.095, 0.05, 0.0, -0.05, -0.1, -0.15), 18, {
    z: h.z + 0.012, gap: y0 => 0.95 * smooth(0.088, 0.035, (y0 - h.y - 0.09) / s) * smooth(-0.24, -0.08, (y0 - h.y - 0.09) / s), bind: byHeight([J.head, h.y + 0.03, 0.05], [J.neck, h.y - 0.05, 0.03], [J.chest]),
    puff: (a, y, edge) => (y > h.y + 0.09 + 0.155 * s ? 0 : edge || y > h.y + 0.17 ? 0.028 : 0.012) + 0.03 * smooth(h.y + 0.08, h.y - 0.05, y) + 0.022 * Math.max(0, -Math.cos(a)) + 0.03 * smooth(1.6, 0.6, Math.min(a, TAU - a)) * smooth(h.y + 0.08, h.y + 0.17, y),
    paint(c, p, y, col) { c.copy(hat).multiplyScalar(col === 0 ? 0.4 : 0.8 + 0.3 * blot(p)); },
  });
  const locks = { hair: 17, mane: 24 }[look.hat] || 0;
  for (let i = 0; i < locks; i++) {
    const a = Math.PI + ((i + 0.5) / locks - 0.5) * (look.hat === 'mane' ? 5.3 : 4.4);
    const sx = Math.sin(a), cz = Math.cos(a), l = (look.hat === 'mane' ? 0.25 : 0.11) * (0.45 + 0.9 * speck(i, 9));
    m.strand([at(sx * 0.02, 0.136, cz * 0.03 - 0.012), at(sx * 0.082, 0.085, cz * 0.098 - 0.014), at(sx * 0.097, 0.075 - l * 0.55, cz * 0.115 - 0.012), at(sx * (0.09 + 0.02 * speck(i, 2)), 0.075 - l, cz * 0.122 - 0.008)], 0.015 * s, 0.003, 3, look.hatCol, J.head, 0.3, 0.7);
  }
}

function armOn(m, { rest, arm: [r0, r1, r2, r3], hand }, look, i, kind) {
  const side = SIDES[i];
  const { x, y, z } = rest[J.arm[i]];
  const elbow = rest[J.fore[i]].y, wrist = rest[J.hand[i]].y;
  const skin = new THREE.Color(look.skin);
  const sleeve = new THREE.Color(look.coat ?? look.shirt ?? look.skin);
  const heavy = kind === 'brute' && i === 1 ? 1.4 : 1;
  const end = look.sleeves[i];
  const field = melt(
    lump(r0 * 1.2, [x, y - 0.012, z]),
    lump(r0, [x, y - 0.03, z], { b: [x, elbow, z], r1 }),
    lump(r2 * heavy, [x, elbow - 0.03, z + 0.004], { b: [x, wrist, z], r1: r3 * heavy, k: 0.03 }),
    lump(r1 * 0.75, [x, elbow, z - 0.016], { k: 0.02 }),
  );
  const top = y + r0 * 1.19 - 0.012;
  const cloth = end < top;
  const ys = [top, top - 0.008, y + 0.012, ...steps(y - 0.03, elbow + 0.05, 5), elbow + 0.018, elbow - 0.012, elbow - 0.05, ...steps(elbow - 0.11, wrist + 0.03, 3), wrist];
  if (cloth) ys.push(end, end - 0.004);
  if (look.stripe) ys.push(y - 0.092, y - 0.096, y - 0.146, y - 0.15);
  ys.sort((p, q) => q - p);
  m.tube(field, ys, 10, {
    x, z, bind: byHeight([J.chest, y + 0.035, 0.025], [J.arm[i], elbow, 0.05], [J.fore[i], wrist, 0.025], [J.hand[i]]),
    puff: (a, v, e, y0) => (y0 >= end ? 0.013 + 0.007 * fold(a, v, side) + 0.01 * smooth(end + 0.08, end, y0) : 0.002 * Math.sin(a * 3 + v * 60)),
    jag: (a, y0) => (cloth && Math.abs(y0 - end) < 0.006 ? 0.034 * (speck(a, side, end) - 0.5) : 0),
    paint(c, p, y0, col, n) {
      if (y0 >= end) {
        c.copy(sleeve).multiplyScalar(0.74 + 0.4 * blot(p) + 0.12 * n.y);
        if (look.stripe && Math.abs(y0 - y + 0.121) < 0.026) c.set(look.stripe).multiplyScalar(0.75 + 0.35 * blot(p));
        return 0;
      }
      c.copy(skin).lerp(BRUISE, 0.5 * smooth(0.5, 0.95, blot(p)));
      const red = smooth(elbow - 0.02, wrist + 0.02, p[1]) * (kind === 'runner' ? 1.1 : 0.72) + (y0 > end - 0.06 && cloth ? 0.6 : 0) - 0.45 * blot(p);
      c.lerp(BLOOD, Math.min(0.92, Math.max(0, red)));
      return Math.max(0, red);
    },
  });
  const s = hand * heavy;
  const at = (hx, hy, hz) => [x + hx * s * -side, wrist - hy * s, z + hz * s];
  const paw = (c, t) => { c.copy(skin).lerp(BLOOD, 0.35 + 0.55 * t); return 0.6; };
  m.ball(melt(lump(0.027 * s, at(0, 0.005, 0), { b: at(0, 0.055, 0), r1: 0.032 * s, sz: 0.55 })), at(0, 0.035, 0), 7, 9, { bind: J.hand[i], paint: (c, p) => paw(c, blot(p) * 0.7) });
  for (let f = 0; f < 4; f++) {
    const u = f - 1.5, long = (1 - Math.abs(f - 1.3) * 0.09) * (kind === 'brute' ? 0.66 : 1);
    m.strand([at(u * 0.0165, 0.07, 0), at(u * 0.022, 0.07 + 0.042 * long, 0.007), at(u * 0.026, 0.07 + 0.075 * long, -0.008), at(u * 0.024, 0.07 + 0.098 * long, -0.034)], (kind === 'brute' ? 0.014 : 0.0098) * s, 0.0036 * s, 4, paw, J.hand[i]);
  }
  m.strand([at(0.024, 0.022, 0), at(0.046, 0.05, -0.004), at(0.046, 0.082, -0.024)], 0.0105 * s, 0.004 * s, 4, paw, J.hand[i]);
}

function legOn(m, { rest, leg: [r0, r1, r2, r3] }, look, i) {
  const side = SIDES[i];
  const { x, y } = rest[J.thigh[i]];
  const knee = rest[J.shin[i]].y;
  const skin = new THREE.Color(look.skin), pants = new THREE.Color(look.pants);
  const field = melt(
    lump(r0, [x, y - 0.04, -0.004], { b: [x, knee, 0.006], r1 }),
    lump(r2, [x, knee - 0.1, -0.016], { b: [x, 0.09, 0], r1: r3, k: 0.05 }),
    lump(r1 * 0.8, [x, knee, 0.02], { k: 0.03 }),
  );
  const end = look.cuffs && i ? look.cuffs + 0.12 : look.cuffs || 0.105;
  const torn = !look.cuffs && i === 0;
  const ys = [y + 0.05, ...steps(y - 0.02, knee + 0.07, 5), knee + 0.025, knee - 0.02, knee - 0.07, 0.31, 0.22, 0.15, 0.085, end, end - 0.004].sort((p, q) => q - p);
  m.tube(field, ys, 11, {
    x, bind: byHeight([J.hips, y - 0.015, 0.05], [J.thigh[i], knee, 0.055], [J.shin[i], 0.1, 0.02], [J.foot[i]]),
    puff: (a, v, e, y0) => (y0 >= end ? 0.012 + 0.008 * fold(a, v, side * 2) * smooth(0.75, 0.5, v) + 0.012 * smooth(0.26, 0.12, v) : 0),
    jag: (a, y0) => (Math.abs(y0 - end) < 0.006 ? 0.05 * (speck(a, side, 5) - 0.4) : 0),
    paint(c, p, y0, col, n) {
      if (y0 < end) { c.copy(skin).lerp(DRIED, 0.4 * blot(p)); return 0; }
      c.copy(pants).multiplyScalar(0.72 + 0.42 * blot(p) + 0.1 * n.z);
      if (Math.abs(Math.abs(p[0] - x) - 0.07) < 0.03 && Math.abs(p[1] - knee - 0.17) < 0.05) c.multiplyScalar(0.62);
      const hole = torn ? smooth(0.075, 0.045, Math.hypot(p[0] - x, (p[1] - knee - 0.01) * 0.8) + (n.z < 0.3 ? 1 : 0)) : 0;
      c.lerp(BLOOD, hole);
      return hole;
    },
  });
  const boot = new THREE.Color(look.boot ?? look.skin);
  const w = r3 / 0.04;
  const foot = melt(
    lump(0.044 * w, [x, 0.13, 0], { b: [x, 0.06, -0.012] }),
    lump(0.045 * w, [x, 0.043, -0.03], { b: [x + side * 0.008, 0.03, 0.118 * Math.sqrt(w)], r1: 0.037 * w, k: 0.03 }),
  );
  m.ball((px, py, pz) => Math.max(foot(px, py, pz), 0.002 - py), [x, 0.055, 0.03], 9, 12, {
    bind: byHeight([J.shin[i], 0.115, 0.02], [J.foot[i]]),
    paint(c, p) {
      c.copy(boot).multiplyScalar((p[1] < 0.018 ? 0.5 : 0.85) + 0.3 * blot(p));
      if (!look.boot) c.lerp(DRIED, 0.55 * blot(p));
    },
  });
}

function torsoOn(m, { rest, torso }, look, kind) {
  const skin = new THREE.Color(look.skin);
  const shirt = new THREE.Color(look.shirt ?? look.skin);
  const pants = new THREE.Color(look.pants);
  const waist = rest[J.hips].y + 0.05, hipY = rest[J.hips].y;
  const big = kind === 'brute';
  const trunk = byHeight([J.head, rest[J.head].y + 0.01, 0.02], [J.neck, rest[J.neck].y, 0.03], [J.chest, rest[J.chest].y - 0.02, 0.06], [J.spine, rest[J.spine].y - 0.03, 0.05], [J.hips]);
  // Hems and the seat of the trousers follow the thighs.
  const spine = (p, out) => {
    trunk(p, out);
    if (p[1] > hipY - 0.01) return;
    out[0] = J.hips;
    out[1] = J.thigh[p[0] > 0 ? 1 : 0];
    out[2] = 0.7 * smooth(hipY, hipY - 0.16, p[1]) * smooth(0, 0.06, Math.abs(p[0]));
  };
  const neckY = rest[J.neck].y;
  const cloth = look.bib ?? (look.bare ? waist : neckY - 0.02);
  const hole = look.ribs || look.gut ? { x: look.ribs ? 0.045 : -0.03, y: look.ribs ? 1.24 : 1.08, r: big ? 0.11 : 0.085 } : null;
  const open = p => (hole && p[2] > 0 ? smooth(1.15, 0.75, Math.hypot(p[0] - hole.x, (p[1] - hole.y) * 0.8) / hole.r + 0.2 * (blot(p) - 0.5)) : 0);
  const ribs = look.bare ? steps(1.335, 1.125, 13) : steps(neckY - 0.07, rest[J.spine].y + 0.02, big ? 9 : 8);
  const ys = [rest[J.head].y + 0.02, neckY + 0.03, neckY - 0.005, neckY - 0.035, ...ribs, waist + 0.06, waist + 0.02, waist, waist - 0.004, hipY - 0.02, hipY - 0.07, hipY - 0.13, hipY - 0.17, hipY - 0.174];
  if (look.bib) ys.push(look.bib, look.bib - 0.004);
  ys.sort((p, q) => q - p);
  const front = look.coat ? { from: -1.5, span: 3 } : {};
  m.tube(torso, ys, look.coat ? 13 : big ? 24 : 20, {
    ...front, bind: spine,
    puff(a, y, e, y0) {
      if (y0 < hipY - 0.172) return -0.03;
      const p = [Math.sin(a) * 0.15, y, Math.cos(a)];
      let d = y0 <= waist ? 0.012 : y0 <= cloth ? 0.008 + 0.005 * fold(a, y, 1) : 0;
      if (look.bare && y < 1.345 && y > 1.12) d += 0.0045 * (Math.round((1.335 - y0) / 0.0175) % 2 ? -1 : 1) * smooth(2.9, 1.9, Math.abs(((a + Math.PI) % TAU) - Math.PI));
      return d - 0.03 * open(p);
    },
    jag: (a, y0) => (look.bib && Math.abs(y0 - look.bib) < 0.006 ? 0.07 * (speck(a, 2) - 0.5) + 0.05 * Math.sin(a) : 0),
    paint(c, p, y0, col, n) {
      const mottled = 0.72 + 0.42 * blot(p) + 0.12 * n.y;
      if (y0 <= waist) c.copy(pants).multiplyScalar(y0 > waist - 0.035 ? 0.45 : mottled);
      else if (y0 <= cloth) c.copy(shirt).multiplyScalar(mottled);
      else {
        c.copy(skin).lerp(BRUISE, 0.55 * smooth(0.45, 0.95, blot(p)));
        c.multiplyScalar(0.84 + 0.2 * n.y);
        if (look.bare && y0 < 1.345 && y0 > 1.12 && Math.round((1.335 - y0) / 0.0175) % 2) c.multiplyScalar(0.5);
      }
      c.multiplyScalar(mix(1, 0.5, smooth(neckY, neckY + 0.06, p[1]) * smooth(0, 0.6, n.z)));
      if (look.braces && Math.abs(Math.abs(p[0]) - 0.085) < 0.022 && y0 > waist && y0 < neckY) c.set(look.braces);
      const spill = n.z > 0 ? smooth(0.5, 0.8, smooth(0.2, 0.0, Math.abs(p[0] - 0.02)) * 0.5 + smooth(1.02, neckY, p[1]) * 0.55 + 0.5 * (blot(p) - 0.5)) : 0;
      const raw = open(p);
      c.lerp(BLOOD, Math.min(1, Math.max(raw, spill * 0.85)));
      if (raw > 0.6) c.multiplyScalar(0.45);
      return Math.max(raw, spill * 0.45);
    },
  });

  if (look.ribs) for (let r = 0; r < 4; r++) {
    const y = hole.y + 0.058 - r * 0.034;
    m.strand(steps(-0.42, 1.0, 5).map(a => {
      const yy = y - 0.018 * Math.abs(a - 0.2);
      const t = 0.112 + 0.02 * Math.abs(Math.sin(a));
      return [Math.sin(a) * t, yy, Math.cos(a) * t - 0.012 - 0.004 * r];
    }), 0.0085, 0.0065, 4, 0xa3937a, J.chest, 0.4);
  }
  if (look.gut) {
    const w = hole.r * 0.5, z = big ? 0.215 : 0.072;
    m.strand(steps(0, 1, 19).map(u => {
      const a = u * 14.5;
      return [hole.x + w * Math.sin(a) * (1 - 0.6 * u), hole.y + 0.03 - 0.05 * u - (big ? 0.28 : 0.2) * u * u * u, z + 0.016 * Math.cos(a * 1.9) + 0.012 * Math.sin(u * 3)];
    }), 0.0145 * (big ? 1.4 : 1), 0.008, 5, 0x7a3234, J.spine, 1);
  }


  // What is left when the head goes.
  m.strand([[0, rest[J.head].y - 0.02, rest[J.head].z - 0.004], [0, rest[J.head].y + 0.018, rest[J.head].z], [0.008, rest[J.head].y + 0.034, rest[J.head].z]], big ? 0.066 : 0.043, 0.02, 7, 0x3d070a, J.neck, 1);

  if (!look.coat) return;
  const coat = new THREE.Color(look.coat), lining = new THREE.Color(look.lining);
  const { hem } = look;
  const rows = [neckY + 0.045, neckY + 0.04, neckY + 0.005, neckY - 0.04, ...steps(neckY - 0.085, hipY + 0.05, 8), 1.262, 1.258, 1.222, 1.218, ...steps(hipY, hem, 4), hem - 0.003].sort((p, q) => q - p);
  m.tube(torso, rows, 23, {
    gap: y => (look.open / 2) * (0.75 + 0.5 * smooth(neckY, hipY, y)) + 0.1 * Math.sin(y * 47 + hem * 30),
    puff(a, y, edge, y0) {
      if (y0 < hem - 0.001 || y0 > neckY + 0.042) return -0.012;
      const part = Math.sin(a) > 0 ? 1 : 0.4;
      return (edge ? 0.021 + 0.007 * fold(a, y, look.hem * 9) : -0.004) + 0.024 * smooth(neckY - 0.06, neckY + 0.04, y) + 0.045 * smooth(hipY + 0.08, hem, y) * (0.6 + 0.4 * part);
    },
    jag: (a, y0) => (y0 < hem + 0.01 ? 0.1 * (speck(Math.round(a * 4), hem) - 0.45) : 0) + (y0 < hipY ? 0.03 * Math.sin(a * 2 + hem * 20) : 0),
    bind: spine,
    paint(c, p, y0, col, n) {
      c.copy(coat).lerp(lining, 0.55 * smooth(0.3, 0.9, blot(p)) + 0.3 * smooth(0.2, -0.6, n.z));
      c.multiplyScalar(0.9 + 0.18 * n.y);
      if (y0 < hem - 0.001 || y0 > neckY + 0.042) c.copy(lining).multiplyScalar(0.5);
      else if (look.stripe && y0 < 1.26 && y0 > 1.22) c.set(look.stripe).multiplyScalar(0.7 + 0.4 * blot(p));
      if (n.z > 0.2) c.lerp(DRIED, 0.75 * smooth(0.2, 0.09, Math.abs(p[0]) + 0.1 * blot(p)) * smooth(0.95, 1.35, p[1]));
    },
  });
}

let _bodies = null;
/** Every look of every kind, sculpted once: { rest, near, far }. */
export function zombieBodies() {
  if (_bodies) return _bodies;
  _bodies = {};
  for (const kind in LOOKS) {
    const build = BUILDS[kind];
    _bodies[kind] = LOOKS[kind].map(look => {
      const sculpt = detail => {
        const m = new Mold(detail);
        // A Leaper is the one to shoot first, so its skin shows pale where the others are only shapes in the dark.
        m.glow = kind === 'leaper' ? 0.16 : 0;
        torsoOn(m, build, look, kind);
        headOn(m, build, look, kind);
        for (let i = 0; i < 2; i++) {
          armOn(m, build, look, i, kind);
          legOn(m, build, look, i);
        }
        return m.finish();
      };
      return { rest: build.rest, near: sculpt(1), far: sculpt(0.5) };
    });
  }
  return _bodies;
}

// Strides are in body heights of travel, so feet stay planted at any speed. `lame` drags the second leg.
const GAITS = {
  walker: { stride: [0.62, 0.34], duty: 0.56, lift: 0.1, hip: -0.05, bob: 0.02, sway: 0.04, lean: 0.24, roll: 0.09, twist: 0.2, loll: 0.3, lame: 1, spread: 1 },
  runner: { stride: [0.9, 0.36], duty: 0.33, lift: 0.3, hip: -0.13, bob: -0.045, sway: 0.015, lean: 0.62, roll: 0.05, twist: 0.34, loll: 0.1, lame: 0, spread: 0.8 },
  brute: { stride: [0.75, 0.34], duty: 0.6, lift: 0.12, hip: -0.06, bob: 0.03, sway: 0.075, lean: 0.2, roll: 0.13, twist: 0.2, loll: 0.06, lame: 0, spread: 1.15 },
};
GAITS.leaper = { ...GAITS.runner, lean: 0.72 };
// Hand positions from the shoulder: [out, up, forward].
const ARMS = {
  walker: { wind: [0.09, 0.2, 0.26], hit: [-0.09, -0.1, 0.55] },
  runner: { wind: [0.2, 0.24, 0.02], hit: [-0.17, -0.16, 0.6] },
  brute: { wind: [-0.1, 0.46, 0.12], hit: [-0.13, -0.36, 0.44] },
};
ARMS.leaper = ARMS.runner;
// How a Leaper holds itself: spine, hips and head pitch, jaw, where the head sits, how far the feet trail, then the hands.
// The coiling and flying heads stay inside the sphere that counts as a headshot.
const POSES = {
  coil: { lean: 0.62, hip: -0.26, look: -0.3, jaw: 0.4, headY: 1.42, headZ: 0.22, trail: 0.05, hand: [0.34, 0.12, -0.5] },
  leap: { lean: 1.1, hip: 0, look: -0.45, jaw: 0.55, headY: 1.5, headZ: 0.24, trail: 0.6, hand: [0.1, 0.12, 0.62] },
  land: { lean: 1.35, hip: -0.48, look: -0.35, jaw: 0.2, headY: 0.78, headZ: 0.42, trail: 0.35, hand: [0.24, -0.5, 0.42] },
};
const LIMP = { lean: 0, hip: 0, look: 0, jaw: 0, headY: 0, headZ: 0, trail: 0, hx: 0, hy: 0, hz: 0 };
const HEAD_Y = 1.58, HEAD_Z = 0.14;
// Rough flesh around the joints, to find where a bullet went in: joint, offset, radius.
const FLESH = [
  [J.head, 0, 0.09, 0.025, 0.105], [J.neck, 0, 0.03, 0, 0.06], [J.chest, 0, 0.12, 0, 0.13], [J.chest, 0.08, 0.1, 0, 0.1], [J.chest, -0.08, 0.1, 0, 0.1],
  [J.spine, 0, 0.03, 0, 0.12], [J.hips, 0, 0, 0, 0.12],
  ...J.arm.map(j => [j, 0, -0.14, 0, 0.055]), ...J.fore.map(j => [j, 0, -0.13, 0, 0.045]), ...J.thigh.map(j => [j, 0, -0.18, 0, 0.09]), ...J.shin.map(j => [j, 0, -0.17, 0, 0.06]),
];
const _euler = new THREE.Euler();
const _h = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _f = { z: 0, y: 0, pitch: 0 };

function footfall(phase, g, stride, lift) {
  const f = phase - Math.floor(phase), reach = stride * g.duty;
  if (f < g.duty) {
    const u = f / g.duty;
    _f.pitch = 0.6 * smooth(0.6, 1, u);
    _f.z = reach * (0.5 - u);
    _f.y = 0;
  } else {
    const u = (f - g.duty) / (1 - g.duty);
    _f.pitch = mix(0.6, -0.28, smooth(0, 0.8, u));
    _f.z = reach * (smooth(0, 1, u) - 0.5);
    _f.y = lift * Math.sin(Math.PI * Math.pow(u, 0.8));
  }
}

/** Moves one zombie: its gait, its attack, how it climbs out of the snow and how it takes a bullet. */
class Shambler {
  constructor(rig) {
    this.rig = rig;
    this.hands = [new THREE.Vector3(), new THREE.Vector3()];
    // Chest pitch, yaw, roll, then head pitch, yaw, roll. Each springs back after a hit.
    this.jolt = new Float32Array(6);
    this.speed = new Float32Array(6);
    this.dress('walker', 0);
  }

  dress(kind, look, seed = look * 0.37) {
    this.kind = kind;
    this.body = zombieBodies()[kind][look % LOOKS[kind].length];
    this.rig.rest = this.body.rest;
    this.rig.mesh.geometry = this.body.near;
    this.rig.headScale = 1;
    this.seed = seed;
    this.t = this.phase = seed * 10;
    this.gait = 0;
    this.jolt.fill(0);
    this.speed.fill(0);
    this.rig.data.fill(0);
    this.rig.data[13] = 1;
    this.rig.data[14] = 0.88 + 0.24 * speck(seed, 4);
    this.fresh = true;
    this.held = 0;
    this.stance = { ...LIMP };
  }

  /** Take a bullet heading along `dir`. `at` is where it met the hit volume, and moves onto the body itself. All in the body's own space. */
  wound(at, dir, head) {
    const { rig } = this, { p, q, data } = rig;
    const girth = this.kind === 'brute' ? 1.45 : 1;
    let best = Infinity, joint = J.chest;
    for (const [j, x, y, z, r] of FLESH) {
      if (head !== (j === J.head)) continue;
      _h.set(x * girth, y, z).applyQuaternion(q[j]).add(p[j]).sub(at);
      const along = _h.dot(dir), miss = Math.sqrt(Math.max(0, _h.lengthSq() - along * along)), size = r * girth;
      const enter = miss < size ? along - Math.sqrt(size * size - miss * miss) : 1 + miss - size;
      if (enter < best) { best = enter; joint = j; _spot.copy(at).addScaledVector(dir, miss < size ? enter : along); }
    }
    at.copy(_spot);
    rig.toRest(_spot, joint);
    data.copyWithin(4, 0, 8);
    data[0] = _spot.x; data[1] = _spot.y; data[2] = _spot.z;
    data[3] = (0.05 + 0.02 * speck(this.t, 3)) * girth;
    data[12] = 1;
    this.flinch(dir.x, dir.z, at.x, at.z, head);
  }

  flinch(dx, dz, x, z, head) {
    const heft = this.kind === 'brute' ? 0.45 : 1;
    const s = this.speed;
    s[0] += dz * 4.5 * heft;
    s[1] += (z * dx - x * dz) * 34 * heft;
    s[2] -= dx * 4 * heft;
    const snap = (head ? 15 : 4) * heft;
    s[3] += dz * snap;
    s[4] += (z * dx - x * dz) * snap * 5;
    s[5] -= dx * snap;
  }

  /** Ease into a pose, from one to the next, and out again. */
  hold(pose, dt) {
    const { stance } = this;
    if (pose) {
      const { hand: [hx, hy, hz], ...to } = pose;
      const k = this.held < 0.02 ? 1 : 1 - Math.exp(-20 * dt);
      for (const [name, v] of Object.entries({ ...to, hx, hy, hz })) stance[name] += (v - stance[name]) * k;
    }
    this.held += ((pose ? 1 : 0) - this.held) * (1 - Math.exp(-(pose ? 20 : 9) * dt));
    if (!pose && this.held < 0.005) this.held = 0;
    return this;
  }

  /** `travel` is the ground covered since the last call, `strike` the seconds into an attack or -1, `rise` 0..1 out of the ground and `sunk` how deep it still is. `act` names a pose to hold. */
  pose(dt, travel, moving, strike = -1, rise = 1, sunk = 0, act = '') {
    const { rig, kind, jolt, speed, hands, seed } = this;
    const { p, q, rest } = rig;
    const g = GAITS[kind], arms = ARMS[kind];
    this.t += dt;
    const t = this.t;
    this.gait += ((moving ? 1 : 0) - this.gait) * (1 - Math.exp(-9 * dt));
    const pace = dt > 0 ? Math.min(7, travel / dt) : 0;
    this.pace = this.fresh ? pace : mix(this.pace, pace, 1 - Math.exp(-6 * dt));
    const stride = g.stride[0] + g.stride[1] * this.pace;
    this.phase += travel / stride;
    const go = this.gait * smooth(0.05, 0.5, this.pace), ph = this.phase * TAU;
    for (let i = 0; i < 6; i++) {
      speed[i] += (-210 * jolt[i] - 17 * speed[i]) * Math.min(dt, 0.033);
      jolt[i] = Math.max(-0.9, Math.min(0.9, jolt[i] + speed[i] * Math.min(dt, 0.033)));
    }
    const wind = strike < 0 ? 0 : smooth(0, 0.2, strike) * (1 - smooth(0.24, 0.36, strike));
    const land = strike < 0 ? 0 : smooth(0.24, 0.36, strike) * (1 - smooth(0.46, 0.8, strike));
    const climb = 1 - smooth(0.45, 0.95, rise);
    const lameDip = g.lame * go * Math.max(0, Math.sin(ph + 1.2)) * 0.09;
    const quick = kind === 'runner' || kind === 'leaper';
    const { held, stance } = this.hold(POSES[act], dt);
    const breath = Math.sin(t * 2.1 + seed * 9), twitch = Math.pow(Math.max(0, Math.sin(t * 1.3 + seed * 20)), 14) * Math.sin(t * 31);

    // Spine, from the hips up.
    const lean = mix(mix(g.lean * 0.55, g.lean, go) + 0.03 * breath + lameDip - 0.16 * wind + 0.22 * land + 0.42 * climb, stance.lean, held);
    const roll = go * g.roll * Math.cos(ph) + g.lame * 0.07;
    const twist = go * g.twist * Math.sin(ph) + climb * 0.35 * Math.sin(t * 13) + (quick ? 0.35 * (wind - land) : 0);
    q[J.hips].setFromEuler(_euler.set(lean * 0.45 + jolt[0] * 0.2, -twist * 0.45 + jolt[1] * 0.15, roll * 0.6));
    p[J.hips].copy(rest[J.hips]);
    p[J.hips].x += go * g.sway * Math.cos(ph - g.duty * Math.PI) + jolt[2] * -0.08;
    p[J.hips].y += g.hip * mix(0.5, 1, go) + go * g.bob * Math.cos(2 * ph - TAU * g.duty) - lameDip * 0.3 + stance.hip * held;
    p[J.hips].z += jolt[0] * 0.1;
    rig.attach(J.spine, J.hips, lean * 0.25 + jolt[0] * 0.3, twist * 0.5 + jolt[1] * 0.35, -roll * 0.6 + jolt[2] * 0.4);
    rig.attach(J.chest, J.spine, lean * 0.3 + jolt[0] * 0.5, twist * 0.7 + jolt[1] * 0.5, -roll * 0.5 + jolt[2] * 0.6);
    const loll = g.loll * (seed % 1 > 0.5 ? 1 : -1);
    rig.attach(J.neck, J.chest, -lean * 0.42 - 0.3 * climb + jolt[3] * 0.4, -twist * 0.35 + jolt[4] * 0.4, loll * 0.45 + jolt[5] * 0.4);
    rig.attach(J.head, J.neck, -lean * 0.42 + 0.05 * Math.sin(2 * ph + 1) * go - 0.25 * wind + 0.2 * twitch + jolt[3] * 0.6 + stance.look * held, -twist * 0.3 + 0.16 * Math.sin(t * 0.9 + seed * 7) * (1 - go) + jolt[4] * 0.6, loll * 0.55 + 0.07 * Math.sin(ph + 2) * go + 0.25 * twitch + jolt[5] * 0.6);
    rig.attach(J.jaw, J.head, 0.34 + stance.jaw * held + 0.1 * Math.sin(t * 2.7 + seed * 5) + 0.34 * wind + 0.2 * climb - 0.5 * land + 0.15 * Math.abs(jolt[3]), 0, loll * 0.3);

    // Shots are judged against a fixed head and trunk, so the hips give way instead of the head drifting off its mark.
    _h.set(0, 0.09, 0.025).applyQuaternion(q[J.head]).add(p[J.head]);
    const ex = -_h.x * 0.75, ey = mix((HEAD_Y - _h.y) * 0.7, stance.headY - _h.y, held), ez = mix((HEAD_Z + 0.05 * land - _h.z) * 0.85, stance.headZ - _h.z, held);
    for (let i = J.hips; i <= J.jaw; i++) { p[i].x += ex; p[i].y += ey; p[i].z += ez; }

    for (let i = 0; i < 2; i++) {
      const s = SIDES[i];
      // Legs
      _h.subVectors(rest[J.thigh[i]], rest[J.hips]).applyQuaternion(q[J.hips]).add(p[J.hips]);
      p[J.thigh[i]].copy(_h);
      const lame = g.lame && i === 1;
      footfall(this.phase + (i ? (lame ? 0.45 : 0.5) : 0), g, stride, g.lift * (lame ? 0.22 : 1) * Math.min(1, 0.4 + this.pace * 0.4));
      const a = go * (lame ? Math.max(0.12, _f.pitch) : _f.pitch);
      const plant = i ? smooth(0.2, 0.42, rise) * climb : 0;
      const fx = rest[J.thigh[i]].x * g.spread + s * (1 - go) * 0.025;
      const fy = rest[J.foot[i]].y + go * (1 - held) * _f.y + 0.11 * Math.sin(Math.max(0, a)) + sunk * plant;
      const fz = p[J.hips].z * 0.35 + 0.03 + go * (1 - held) * _f.z + (1 - go) * (i ? -0.11 : 0.09) + plant * 0.16 - stance.trail * held;
      const out = s * (lame ? 0.5 : 0.16);
      rig.reach(J.thigh[i], fx, fy, fz, out, 0, 1, 1);
      q[J.foot[i]].setFromEuler(_euler.set(a + climb * (1 - plant) * 0.9, out * 0.7, 0, 'YXZ'));
      _euler.order = 'XYZ';

      // Arms
      rig.attach(J.arm[i], J.chest);
      const beat = Math.sin(ph + (i ? 0 : Math.PI));
      let hx, hy, hz;
      if (quick) { hx = 0.1 - 0.06 * beat * go; hy = -0.3 + 0.2 * beat * go; hz = 0.24 + 0.3 * beat * go; }
      else if (kind === 'brute') { hx = 0.13; hy = -0.5 + 0.03 * Math.abs(beat) * go; hz = 0.12 + 0.17 * beat * go; }
      else if (seed % 1 < 0.35 || (seed % 1 < 0.7 && i === (seed % 0.2 > 0.1 ? 1 : 0))) { hx = -0.05 + 0.02 * breath; hy = -0.1 - 0.12 * (seed * 3.1 % 1) * i + 0.05 * Math.sin(ph * 0.5 + i * 2 + t); hz = 0.47 + 0.04 * beat; }
      else { hx = 0.07; hy = -0.52; hz = 0.05 + 0.12 * beat * go + 0.08 * twitch; }
      const lag = quick && i ? 0.09 : 0;
      const w1 = lag ? smooth(lag, 0.2 + lag, strike) * (1 - smooth(0.24 + lag, 0.36 + lag, strike)) : wind;
      const w2 = lag ? smooth(0.24 + lag, 0.36 + lag, strike) * (1 - smooth(0.5, 0.8, strike)) : land;
      hx = mix(mix(hx, arms.wind[0], w1), arms.hit[0], w2);
      hy = mix(mix(hy, arms.wind[1], w1), arms.hit[1], w2);
      hz = mix(mix(hz, arms.wind[2], w1), arms.hit[2], w2);
      hx = mix(hx, stance.hx, held);
      hy = mix(hy, stance.hy, held);
      hz = mix(hz, stance.hz, held);
      const sh = p[J.arm[i]];
      _h.set(sh.x + s * hx, sh.y + hy, sh.z + hz);
      if (rise < 1) {
        // Claw at the sky, then slap down and push.
        const grab = 1 - smooth(0.12, 0.24, rise), push = smooth(0.12, 0.24, rise) * (1 - smooth(0.42, 0.72, rise));
        _h.x = mix(mix(_h.x, sh.x + s * 0.1 + 0.07 * Math.sin(t * 17 + i * 2), grab), s * 0.4, push);
        _h.y = mix(mix(_h.y, sh.y + 0.52, grab), sunk + 0.05, push);
        _h.z = mix(mix(_h.z, 0.16 + 0.08 * Math.cos(t * 15 + i), grab), 0.36, push);
      }
      const hand = hands[i];
      if (this.fresh) hand.copy(_h);
      else hand.lerp(_h, 1 - Math.exp(-(strike >= 0 || rise < 1 || held > 0.01 ? 34 : 13) * dt));
      rig.reach(J.arm[i], hand.x, hand.y, hand.z, s * 0.55, -0.6, -0.45, -1);
      rig.turn(J.hand[i], 0.35 * w2 - 0.5 * w1 + 0.12 * Math.sin(t * 3 + i * 2 + seed * 8) - (hy > -0.3 ? 0.3 : 0), 0, s * 0.1);
    }
    this.fresh = false;
    rig.write();
  }
}


/** Faces +Z with feet at y = 0. `userData.zombie` poses it in a fight and `userData.animate(seconds, moving, attacking)` is the simple way. */
export function makeZombie(kind = 'walker', look = 0) {
  const { rest, near } = zombieBodies()[kind][look];
  const rig = new Rig(rest, near);
  const zombie = new Shambler(rig);
  const root = new THREE.Group();
  root.name = 'zombie';
  const shadow = contactShadow(1);
  root.add(shadow, rig.mesh);
  zombie.shadow = shadow;
  zombie.dress(kind, look);
  let last = 0;
  root.userData.zombie = zombie;
  root.userData.animate = (seconds, moving, attacking) => {
    const dt = Math.min(0.1, Math.max(0, seconds - last));
    last = seconds;
    zombie.pose(dt, moving ? dt * 0.6 : 0, moving, attacking ? (seconds % 1.1) : -1);
  };
  zombie.pose(0, 0, false);
  return root;
}
