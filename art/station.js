import * as THREE from 'three';
import { blocks } from '../arena.js';
import { createRng } from '../rules.js';
import { LANDMARKS } from './backdrop.js';
import {
  makeCanvas, composeMat, mergeAndDisposeParts, pushBox, pushCyl, pushSphere, pushBeam, pushCatenary, pushBevelBox, pushSculptedSphere, getContactShadowTexture,
} from './kit.js';

const YARD = 40;
const FENCE = 18.6;
const WIND = new THREE.Vector2(0.86, 0.51);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const QUARTER = Math.PI / 2;

const FLOODS = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({
  x: sx * 19.2,
  z: sz * 19.2,
  yaw: Math.atan2(-sx, -sz),
  apex: v3(sx * 19.0, 8.5, sz * 19.0),
  axis: v3(-sx * 0.52, -0.78, -sz * 0.52).normalize(),
}));

// Lamps outside the arena: x, y, z and how far their light carries.
const LAMPS = [
  [-8.1, 3.0, -19.9, 7.5],
  [17.4, 2.5, -19.6, 6.5],
  [-19.4, 2.9, 2.0, 6],
  [-11.5, 2.2, 21.2, 5],
  [12.5, 2.2, 21.0, 4.5],
  [19.8, 4.4, -11.4, 5.5],
].map((l) => new THREE.Vector4(...l));

export const station = {
  uTime: { value: 0 },
  uLamps: { value: LAMPS },
  uLampCol: { value: new THREE.Color() },
  uApex: { value: FLOODS.map((f) => f.apex) },
  uAxis: { value: FLOODS.map((f) => f.axis) },
  uFlood: { value: [1, 1, 1, 1] },
  uFloodCol: { value: new THREE.Color() },
  uPulse: { value: new THREE.Vector2() },
  uSky: { value: new THREE.Color() },
  uSunCol: { value: new THREE.Color() },
  uSunDir: { value: v3(0, 1, 0) },
  uSpindrift: { value: 0.3 },
  uSnowCol: { value: new THREE.Color() },
  uSnowfall: { value: 0.5 },
  uBeamCol: { value: new THREE.Color() },
  uBeam: { value: 0.2 },
  uHalo: { value: 0.6 },
  uWind: { value: WIND },
  uDetail: { value: null },
  uDetailN: { value: null },
  uField: { value: null },
  uMarks: { value: null },
};

const LIT = `
  uniform float uTime;
  uniform sampler2D uDetail;
  uniform sampler2D uDetailN;
  uniform vec4 uLamps[${LAMPS.length}];
  uniform vec3 uLampCol;
  uniform vec3 uApex[4];
  uniform vec3 uAxis[4];
  uniform float uFlood[4];
  uniform vec3 uFloodCol;
  varying vec3 vWp;
  varying vec3 vWn;
  varying vec2 vSurf;
  vec3 stationGlow(vec3 p, vec3 n) {
    float warm = 0.0;
    float flood = 0.0;
    for (int i = 0; i < ${LAMPS.length}; i++) {
      vec3 l = uLamps[i].xyz - p;
      float d2 = dot(l, l);
      float a = max(0.0, 1.0 - d2 / (uLamps[i].w * uLamps[i].w));
      warm += a * a * (0.25 + 0.75 * max(0.0, dot(n, l) * inversesqrt(d2 + 0.01)));
    }
    for (int i = 0; i < 4; i++) {
      vec3 l = uApex[i] - p;
      float d2 = dot(l, l);
      l *= inversesqrt(d2);
      flood += uFlood[i] * smoothstep(0.84, 0.985, dot(-l, uAxis[i])) * max(0.0, dot(n, l)) / (1.0 + d2 * 0.012);
    }
    return uLampCol * warm + uFloodCol * flood;
  }
`;

// One lit material whose colour, relief and glow come from GLSL in world space.
function worldMaterial(name, pars, body, options) {
  const material = new THREE.MeshStandardMaterial(options);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, station);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nvarying vec3 vWn;\nvarying vec2 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = position;\nvWn = normal;\nvSurf = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LIT}\n${pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sNormal, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += sGlow;')
      // Snow an arm's length from the weapon light would burn out to a white disc beside the sights.
      .replace('#include <opaque_fragment>', `float peak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        outgoingLight *= min(1.0, (0.62 + 0.36 * (1.0 - exp((0.62 - peak) * 0.9))) / max(peak, 0.001));
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => name;
  return material;
}

// Periodic value noise in 0..1, so the texture repeats without a seam.
function tileNoise(size, octaves, rng) {
  const out = new Float32Array(size * size);
  let total = 0;
  for (const [cells, amp] of octaves) {
    total += amp;
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rng();
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const gy = Math.floor(y / step);
      let fy = y / step - gy;
      fy *= fy * (3 - 2 * fy);
      const r0 = gy * cells;
      const r1 = ((gy + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const gx = Math.floor(x / step);
        let fx = x / step - gx;
        fx *= fx * (3 - 2 * fx);
        const gx1 = (gx + 1) % cells;
        const top = grid[r0 + gx] + (grid[r0 + gx1] - grid[r0 + gx]) * fx;
        const low = grid[r1 + gx] + (grid[r1 + gx1] - grid[r1 + gx]) * fx;
        out[y * size + x] += amp * (top + (low - top) * fy);
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function dataTexture(data, size, wrap) {
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = wrap;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Detail: concrete, snow, pits and scratches, clouds. DetailN: the slope of the first two.
function buildDetailTextures() {
  const n = 512;
  const rng = createRng(70421);
  const grit = tileNoise(n, [[16, 0.5], [64, 0.7], [128, 0.9], [256, 1.1]], rng);
  const snow = tileNoise(n, [[8, 1.2], [16, 1], [32, 0.8], [64, 0.35], [256, 0.22]], rng);
  const clouds = tileNoise(n, [[4, 1], [8, 0.8], [16, 0.55], [32, 0.4], [64, 0.25]], rng);
  const pits = tileNoise(n, [[128, 1]], rng);
  const a = new Uint8Array(n * n * 4);
  const b = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    const down = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const right = y * n + ((x + 1) % n);
      const below = down + x;
      a[i * 4] = 255 * smoothstep(grit[i], 0.22, 0.78);
      a[i * 4 + 1] = 255 * smoothstep(snow[i], 0.2, 0.8);
      a[i * 4 + 2] = 255 * smoothstep(pits[i], 0.1, 0.9);
      a[i * 4 + 3] = 255 * smoothstep(clouds[i], 0.24, 0.76);
      b[i * 4] = 127.5 + 760 * (grit[i] - grit[right]);
      b[i * 4 + 1] = 127.5 + 760 * (grit[i] - grit[below]);
      b[i * 4 + 2] = 127.5 + 1500 * (snow[i] - snow[right]);
      b[i * 4 + 3] = 127.5 + 1500 * (snow[i] - snow[below]);
    }
  }
  station.uDetail.value = dataTexture(a, n, THREE.RepeatWrapping);
  station.uDetailN.value = dataTexture(b, n, THREE.RepeatWrapping);
}

const outside = (v, centre, half) => Math.max(0, Math.abs(v - centre) - half);

// Where snow lies, where meltwater froze and where cover shades the ground.
function buildGroundField() {
  const n = 256;
  const rng = createRng(3307);
  const patches = tileNoise(n, [[8, 1], [16, 0.7], [32, 0.35]], rng);
  const puddles = tileNoise(n, [[8, 0.8], [16, 1]], rng);
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * YARD;
      const z = ((j + 0.5) / n - 0.5) * YARD;
      let near = 9;
      let lee = 0;
      for (const b of blocks) {
        near = Math.min(near, Math.hypot(outside(x, b.x, b.w / 2), outside(z, b.z, b.d / 2)));
        const drift = Math.hypot(outside(x, b.x + WIND.x * 1.1, b.w / 2), outside(z, b.z + WIND.y * 1.1, b.d / 2));
        lee = Math.max(lee, 1 - drift / 2.1);
      }
      const reach = Math.max(Math.abs(x), Math.abs(z));
      const edge = FENCE - reach;
      const patch = (patches[j * n + i] - 0.5) * 2;
      const snow = 0.3 + patch * 0.78 + lee * 0.34 + 0.24 * (1 - smoothstep(near, 0, 0.9)) + 0.62 * (1 - smoothstep(edge, 0.2, 4.6)) - 0.12 * (1 - smoothstep(Math.hypot(x, z), 3, 8));
      const o = (j * n + i) * 4;
      data[o] = 255 * Math.min(1, Math.max(0, snow));
      data[o + 1] = 255 * smoothstep(puddles[j * n + i], 0.42, 0.78);
      data[o + 2] = 255 * Math.min(1, Math.exp(-near * 3.2) * 0.95 + Math.exp(-Math.abs(edge) * 2.6) * 0.35);
      data[o + 3] = 255;
    }
  }
  station.uField.value = dataTexture(data, n, THREE.ClampToEdgeWrapping);
}

// Red holds paint, green holds tyre tracks and footprints, blue holds joints and cracks.
function buildGroundMarks() {
  const size = 2048;
  const ctx = makeCanvas(size, size).getContext('2d');
  const rng = createRng(5120);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.setTransform(size / YARD, 0, 0, size / YARD, size / 2, size / 2);
  ctx.globalCompositeOperation = 'lighter';
  const line = (...points) => {
    ctx.beginPath();
    points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.stroke();
  };

  ctx.strokeStyle = ctx.fillStyle = '#f00';
  ctx.lineWidth = 0.34;
  ctx.beginPath();
  ctx.arc(0, 0, 4.8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.arc(0, 0, 4.36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 0.46;
  line([-1.3, -1.8], [-1.3, 1.8]);
  line([1.3, -1.8], [1.3, 1.8]);
  line([-1.07, 0], [1.07, 0]);
  ctx.lineWidth = 0.16;
  line([-16.9, -16.9], [16.9, -16.9], [16.9, 16.9], [-16.9, 16.9], [-16.9, -16.98]);
  ctx.setLineDash([1.3, 1.1]);
  for (const x of [-3.5, 3.5]) {
    line([x, -16.4], [x, -5.6]);
    line([x, 5.6], [x, 16.4]);
  }
  ctx.setLineDash([]);
  ctx.textAlign = 'center';
  ctx.font = 'bold 1.5px sans-serif';
  ctx.fillText('RELAY 07', 0, 8.2);
  ctx.font = 'bold 0.72px sans-serif';
  ctx.fillText('KEEP CLEAR', -7.2, -4.75);
  ctx.fillText('KEEP CLEAR', -6.8, 7.1);
  for (const b of [blocks[0], blocks[5]]) {
    const w = b.w / 2 + 0.62;
    const d = b.d / 2 + 0.62;
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x - w, b.z - d, w * 2, d * 2);
    ctx.clip();
    ctx.lineWidth = 0.17;
    for (let i = -4; i <= 4; i += 0.52) line([b.x + i - 2, b.z - 2], [b.x + i + 2, b.z + 2]);
    ctx.restore();
  }

  const tyre = (from, c1, c2, to) => {
    for (const side of [-0.82, 0.82]) {
      for (const [width, shade, dash] of [[0.27, '#005000', []], [0.24, '#009000', [0.05, 0.07]]]) {
        ctx.strokeStyle = shade;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(from[0] + side, from[1]);
        ctx.bezierCurveTo(c1[0] + side, c1[1], c2[0] + side, c2[1], to[0] + side, to[1]);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  };
  tyre([-1.5, 20], [-0.5, 8], [3.5, -6], [2.2, -20]);
  tyre([2.6, 20], [1.4, 9], [-4.4, 2], [-3.6, -20]);
  tyre([14.6, 20], [15.6, 6], [14, -4], [15.2, -20]);

  ctx.fillStyle = '#00b400';
  const walk = (x, z, heading, steps, dragging) => {
    for (let i = 0; i < steps; i++) {
      heading += (rng() - 0.5) * 0.28;
      x += Math.sin(heading) * 0.62;
      z -= Math.cos(heading) * 0.62;
      const side = i % 2 ? 0.13 : -0.13;
      ctx.save();
      ctx.translate(x + Math.cos(heading) * side, z + Math.sin(heading) * side);
      ctx.rotate(heading + side * 0.8);
      ctx.beginPath();
      ctx.ellipse(0, -0.06, 0.06, 0.1, 0, 0, Math.PI * 2);
      ctx.ellipse(0, 0.11, 0.045, 0.055, 0, 0, Math.PI * 2);
      ctx.fill();
      if (dragging && i % 2) ctx.fillRect(-0.035, 0.1, 0.07, 0.52);
      ctx.restore();
    }
  };
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    walk(Math.sin(a) * 17.5, -Math.cos(a) * 17.5, a + Math.PI + (rng() - 0.5), 16 + rng() * 26, i % 3 === 0);
  }

  ctx.strokeStyle = '#0000c0';
  ctx.lineWidth = 0.045;
  for (let p = -17.5; p <= 17.5; p += 5) {
    line([p, -20], [p, 20]);
    line([-20, p], [20, p]);
  }
  for (let i = 0; i < 34; i++) {
    let x = (rng() - 0.5) * 36;
    let z = (rng() - 0.5) * 36;
    let heading = rng() * 7;
    ctx.lineWidth = 0.022 + rng() * 0.026;
    const points = [[x, z]];
    for (let s = 0; s < 12; s++) {
      heading += (rng() - 0.5) * 1.3;
      x += Math.cos(heading) * 0.34;
      z += Math.sin(heading) * 0.34;
      points.push([x, z]);
    }
    line(...points);
  }

  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.flipY = false;
  tex.anisotropy = 8;
  station.uMarks.value = tex;
}

const GROUND_PARS = `
  uniform sampler2D uField;
  uniform sampler2D uMarks;
  uniform vec2 uWind;
  uniform vec3 uSky;
  uniform vec3 uSunCol;
  uniform vec3 uSunDir;
  uniform float uSpindrift;
`;

const GROUND_BODY = `
  vec2 w = vWp.xz;
  vec3 toEye = cameraPosition - vWp;
  float away = length(toEye);
  toEye /= away;
  vec4 field = texture2D(uField, w / ${YARD}.0 + 0.5);
  vec4 marks = texture2D(uMarks, w / ${YARD}.0 + 0.5);
  const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  vec4 fine = texture2D(uDetail, w * 0.47);
  vec4 wide = texture2D(uDetail, turn * w * 0.113 + 0.31);
  vec4 fineN = texture2D(uDetailN, w * 0.47) * 2.0 - 1.0;
  vec4 wideN = texture2D(uDetailN, turn * w * 0.113 + 0.31) * 2.0 - 1.0;

  float depth = field.r + vSurf.x + (wide.a - 0.5) * 0.44 + (fine.g - 0.5) * 0.2 - marks.g * 0.4;
  float soft = min(0.16, away * 0.005);
  float snow = smoothstep(0.46 - soft, 0.55 + soft, depth);
  float thick = smoothstep(0.5, 1.0, depth);
  float wet = smoothstep(0.26, 0.46, depth) * (1.0 - snow);
  float ice = smoothstep(0.6, 0.74, field.g + (wide.g - 0.5) * 0.36) * (1.0 - snow);

  vec3 slab = vec3(0.1, 0.114, 0.15) * (0.82 + 0.36 * fine.r) * (0.62 + 0.76 * wide.a);
  slab *= 1.0 - 0.7 * marks.b * (0.5 + 0.5 * fine.b);
  float edge = clamp(fwidth(w.x + w.y) * 14.0, 0.14, 0.5);
  float paint = smoothstep(0.5 - edge, 0.5 + edge, marks.r) * smoothstep(0.16, 0.34, fine.r * 0.55 + wide.b * 0.3 + wide.a * 0.25);
  slab = mix(slab, vec3(0.62, 0.35, 0.07) * (0.75 + 0.4 * fine.r), paint * 0.86);
  slab *= 1.0 - 0.42 * wet;
  slab = mix(slab, vec3(0.075, 0.115, 0.17) * (0.55 + 0.9 * fine.a), ice * 0.8);
  vec3 cover = mix(vec3(0.37, 0.375, 0.46), vec3(0.6, 0.62, 0.73), thick) * (0.86 + 0.24 * fine.g) * (1.0 - 0.22 * marks.g);

  vec2 along = vec2(dot(w, uWind), dot(w, vec2(-uWind.y, uWind.x)));
  float gust = texture2D(uDetail, vec2(along.x * 0.028 - uTime * 0.085, along.y * 0.23 + 0.05 * sin(along.x * 0.23 + uTime * 0.4))).a;
  float veil = smoothstep(0.58, 0.95, gust) * uSpindrift;

  diffuseColor.rgb = mix(mix(slab, cover, snow), vec3(0.6, 0.62, 0.73), veil);
  diffuseColor.rgb *= 1.0 - field.b * 0.72 * (1.0 - 0.45 * vSurf.x);
  float sMetal = 0.0;
  float sRough = mix(0.93 - 0.36 * wet, 0.86, snow);
  sRough = max(mix(sRough, 0.2, ice * (1.0 - veil)), min(0.42, away * 0.014));

  vec2 tilt = mix(fineN.xy * 0.18 + vec2(dot(wideN.xy, turn[0]), dot(wideN.xy, turn[1])) * 0.2, fineN.zw * 0.36 + vec2(dot(wideN.zw, turn[0]), dot(wideN.zw, turn[1])) * 0.4, snow);
  vec3 sNormal = normalize(normalize(vWn) + vec3(tilt.x, 0.0, tilt.y) * (1.0 - 0.8 * ice));
  // Snow has thickness: compare its depth a step towards the sun and lean the surface by the difference.
  vec2 sunward = normalize(uSunDir.xz) * 0.035;
  vec2 w2 = w + sunward;
  float depth2 = field.r + vSurf.x + (texture2D(uDetail, turn * w2 * 0.113 + 0.31).a - 0.5) * 0.44 + (texture2D(uDetail, w2 * 0.47).g - 0.5) * 0.2 - texture2D(uMarks, w2 / ${YARD}.0 + 0.5).g * 0.4;
  float lift = smoothstep(0.42, 0.62, depth) - smoothstep(0.42, 0.62, depth2) + (depth - depth2) * 0.8;
  sNormal = normalize(sNormal + vec3(sunward.x, 0.0, sunward.y) * lift * 26.0 * (1.0 - smoothstep(10.0, 22.0, away)));

  vec3 sGlow = diffuseColor.rgb * stationGlow(vWp, sNormal);
  vec3 bounce = reflect(-toEye, sNormal);
  float sheen = pow(1.0 - max(0.0, dot(toEye, sNormal)), 5.0) * (ice * (0.35 + 0.65 * fine.a) + wet * 0.2);
  sGlow += sheen * (uSky + uSunCol * pow(max(0.0, dot(bounce, uSunDir)), 70.0));
`;

function flagged(geo, x, y) {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, x, y);
  return geo;
}

// A closed band of snow. Each row is one loop of points around the thing it leans on.
function pushBand(list, rows, segs, place) {
  const pos = new Float32Array(rows * (segs + 1) * 3);
  const uv = new Float32Array(rows * (segs + 1) * 2);
  const index = [];
  for (let r = 0; r < rows; r++) {
    for (let s = 0; s <= segs; s++) {
      const a = r * (segs + 1) + s;
      uv[a * 2] = place(r, (s % segs) / segs, pos, a * 3);
      if (r < rows - 1 && s < segs) index.push(a, a + 1, a + segs + 1, a + 1, a + segs + 2, a + segs + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  list.push({ geo, color: 0xffffff });
}

export function buildCourtyard(scene) {
  buildDetailTextures();
  buildGroundField();
  buildGroundMarks();

  const parts = [{ geo: flagged(new THREE.PlaneGeometry(YARD, YARD).rotateX(-Math.PI / 2), 0, 0), color: 0xffffff }];
  // Drifts stay inside the 0.35 m that collision keeps clear around cover and along the fence.
  const skirt = [[-0.1, 1, 1], [0.05, 0.86, 0.9], [0.15, 0.5, 0.6], [0.25, 0.18, 0.3], [0.36, -0.04, 0]];
  for (const b of blocks) {
    pushBand(parts, skirt.length, 44, (r, u, out, o) => {
      const a = u * Math.PI * 2;
      const cx = Math.cos(a) * (b.w / 2 + 0.8);
      const cz = Math.sin(a) * (b.d / 2 + 0.8);
      const qx = clamp(cx, -b.w / 2, b.w / 2);
      const qz = clamp(cz, -b.d / 2, b.d / 2);
      const l = Math.hypot(cx - qx, cz - qz) || 1;
      const nx = (cx - qx) / l;
      const nz = (cz - qz) / l;
      const tall = 0.13 + 0.15 * Math.max(0, nx * WIND.x + nz * WIND.y) + 0.06 * Math.sin(a * 3 + b.x) + 0.03 * Math.sin(a * 7 + b.z);
      out[o] = b.x + qx + nx * skirt[r][0];
      out[o + 1] = tall * skirt[r][1];
      out[o + 2] = b.z + qz + nz * skirt[r][0];
      return skirt[r][2];
    });
  }
  const bank = [[17.85, -0.03], [18.05, 0.1], [18.3, 0.5], [18.6, 0.9], [18.9, 1], [19.3, 0.72], [19.7, 0.34], [20, 0.05]];
  pushBand(parts, bank.length, 176, (r, u, out, o) => {
    const side = Math.floor(u * 4);
    const t = (u * 4 - side) * 2 - 1;
    const [e, h] = bank[r];
    const [x, z] = [[1, t], [-t, 1], [-1, -t], [t, -1]][side];
    const run = side * 40 + t * 18;
    const tall = 0.24 + 0.1 * Math.sin(run * 0.41) + 0.07 * Math.sin(run * 1.07 + 2) + 0.12 * Math.max(0, x * WIND.x + z * WIND.y);
    out[o] = x * e;
    out[o + 1] = tall * h;
    out[o + 2] = z * e;
    return h > 0.4 ? 0.6 : 0.2;
  });

  const ground = new THREE.Mesh(mergeAndDisposeParts(parts), worldMaterial('station-ground', GROUND_PARS, GROUND_BODY));
  ground.name = 'arenaGround';
  ground.receiveShadow = true;
  scene.add(ground);
}

// Props merge into one mesh. What each is made of rides in uv: roughness (plus 2 for bare metal) and a pattern.
const SURFACES = {
  paint: [0.62, 0], steel: [2.42, 0], ribs: [0.72, 1], wood: [0.88, 2], concrete: [0.92, 3], cloth: [0.97, 4], snow: [0.9, 5], ice: [0.12, 6],
};
export const makeParts = () => Object.fromEntries(Object.keys(SURFACES).map((key) => [key, []]));

const PROP_BODY = `
  vec3 wn = normalize(vWn);
  vec3 an = abs(wn);
  bool top = an.y > 0.62;
  bool side = an.x > an.z;
  vec2 q = top ? vWp.xz : side ? vWp.zy : vWp.xy;
  vec2 fw = fwidth(q);
  float kind = floor(vSurf.y + 0.5);
  float sMetal = vSurf.x > 1.5 ? 0.55 : 0.05;
  float sRough = vSurf.x > 1.5 ? vSurf.x - 2.0 : vSurf.x;
  vec4 fine = texture2D(uDetail, q * 0.6);
  vec4 wide = texture2D(uDetail, kind == 2.0 ? q * vec2(0.16, 1.7) : top ? q * 0.21 : q * vec2(0.55, 0.075) + 0.37);
  vec4 slope = texture2D(uDetailN, q * 0.6) * 2.0 - 1.0;
  vec2 bump = slope.xy * 0.2;
  float bare = 1.0;
  if (kind == 1.0) {
    float u = (top ? vWp.z : q.x) * 19.63;
    float seen = 1.0 - smoothstep(0.5, 2.2, 19.63 * max(fw.x, fw.y));
    diffuseColor.rgb *= 1.0 + 0.26 * cos(u) * seen;
    bump.x += 0.85 * sin(u) * seen;
  } else if (kind == 2.0) {
    float plank = q.y * 5.6;
    float gap = smoothstep(0.88, 0.97, abs(fract(plank) - 0.5) * 2.0) * (1.0 - smoothstep(0.1, 0.5, fw.y * 5.6));
    diffuseColor.rgb *= (0.66 + 0.56 * wide.a) * (0.84 + 0.32 * fract(sin(floor(plank) * 12.9) * 437.5)) * (1.0 - 0.7 * gap);
  } else if (kind == 3.0) {
    diffuseColor.rgb *= (0.7 + 0.5 * fine.r) * (0.72 + 0.5 * wide.a);
    bump = slope.xy * 0.42;
  } else if (kind == 4.0) {
    diffuseColor.rgb *= 0.74 + 0.5 * fine.b;
    bump = slope.zw * 0.3;
  } else if (kind == 5.0) {
    diffuseColor.rgb *= 0.88 + 0.2 * fine.g;
    bump = slope.zw * 0.4;
    bare = 0.0;
  } else if (kind == 6.0) {
    bare = 0.0;
  }
  if (kind < 2.0) {
    float rust = smoothstep(kind == 1.0 ? 0.72 : 0.64, 0.86, wide.a * 0.72 + fine.b * 0.2 + fine.a * 0.16);
    diffuseColor.rgb *= 0.8 + 0.34 * wide.a;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.062, 0.026) * (0.6 + fine.r), rust * 0.72);
    sRough = mix(sRough, 0.95, rust);
    sMetal *= 1.0 - rust;
  }
  diffuseColor.rgb *= 0.62 + 0.38 * smoothstep(0.0, 0.5, vWp.y);
  float settled = smoothstep(0.5, 0.74, wn.y * 0.88 + (fine.a - 0.5) * 0.36);
  float splashed = smoothstep(0.4, 0.02, vWp.y + (fine.a - 0.5) * 0.44) * 0.8;
  float snow = max(settled, splashed) * bare;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.6, 0.71) * (0.86 + 0.24 * fine.g), snow);
  sRough = mix(sRough, 0.9, snow);
  sMetal *= 1.0 - snow;
  bump = mix(bump, slope.zw * 0.4, snow);
  vec3 across = side && !top ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 up = top ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  vec3 sNormal = normalize(wn + across * bump.x + up * bump.y);
  vec3 high = vWp - vec3(${LANDMARKS.radioTower.x}.0, 17.7, ${LANDMARKS.radioTower.z}.0);
  vec3 mid = high + vec3(0.5, 7.1, -0.9);
  float red = uPulse.x / (0.5 + dot(high, high)) + uPulse.y / (0.5 + dot(mid, mid));
  vec3 sGlow = diffuseColor.rgb * (stationGlow(vWp, sNormal) + vec3(1.7, 0.1, 0.05) * red);
`;

export function buildStation(scene, parts) {
  const all = [];
  for (const [key, list] of Object.entries(parts)) {
    for (const part of list) {
      flagged(part.geo, ...SURFACES[key]);
      all.push(part);
    }
  }
  const mesh = new THREE.Mesh(
    mergeAndDisposeParts(all),
    worldMaterial('station-props', 'uniform vec2 uPulse;', PROP_BODY, { vertexColors: true })
  );
  mesh.name = 'station';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

const DARK = 0x2a2e38;

// A pillow of settled snow: rounded edges, uneven top.
function pushSnow(parts, w, d, h, x, y, z, rx = 0, ry = 0, rz = 0) {
  const nx = clamp(Math.round(w * 1.6), 5, 16);
  const nz = clamp(Math.round(d * 1.6), 5, 10);
  const geo = new THREE.PlaneGeometry(2, 2, nx, nz).rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const spread = (u) => Math.sign(u) * (1 - (1 - Math.abs(u)) ** 1.9);
  for (let i = 0; i < pos.count; i++) {
    const px = spread(pos.getX(i)) * w * 0.5;
    const pz = spread(pos.getZ(i)) * d * 0.5;
    const e = Math.min(1, Math.min(w * 0.5 - Math.abs(px), d * 0.5 - Math.abs(pz)) / (h * 1.5));
    const lump = Math.sin(px * 2.3 + x * 3) * Math.cos(pz * 2.9 + z) * 0.16;
    const reach = 1 + (1 - e) * 0.05 * Math.sin((px + pz) * 5 + x);
    pos.setXYZ(i, px * reach, h * Math.sqrt(1 - (1 - e) ** 2) * (0.88 + lump) - (e < 0.01 ? 0.03 : 0), pz * reach);
  }
  geo.computeVertexNormals();
  parts.snow.push({ geo, color: 0xdce0ee, matrix: composeMat(x, y, z, rx, ry, rz) });
}

function pushIcicles(parts, from, to, count, longest, rng) {
  for (let i = 0; i < count; i++) {
    const len = longest * (0.25 + 0.75 * rng() ** 2);
    const p = new THREE.Vector3().lerpVectors(from, to, (i + rng() * 0.8) / count);
    parts.ice.push({
      geo: new THREE.ConeGeometry(0.018 + len * 0.045, len, 5, 1, true),
      color: 0xb9d2e6,
      matrix: composeMat(p.x, p.y - len * 0.5 + 0.02, p.z, Math.PI, 0, 0),
    });
  }
}

export function buildRadioTower(parts, shadowQuads) {
  const { x: tx, z: tz } = LANDMARKS.radioTower;
  const { paint, steel, concrete } = parts;
  const RED = 0xd9352c;
  const WHITE = 0xedeae3;
  const PLATE = 0x353944;
  const at = (x, y, z) => v3(tx + x, y, tz + z);

  pushBox(concrete, 1.55, 0.55, 1.55, 0x7b7c86, tx, 0.275, tz);
  pushBox(paint, 1.15, 0.16, 1.15, PLATE, tx, 0.62, tz);
  pushBevelBox(paint, 0.72, 0.95, 0.48, 0.04, 0x5c6670, tx, 0.95, tz - 0.92);
  pushBox(paint, 0.54, 0.18, 0.05, 0xe8a828, tx, 1.18, tz - 0.66);
  for (const [bx, bz] of [[-0.92, 0.68], [0.92, 0.68], [-0.92, -0.92], [0.92, -0.92]]) {
    pushCyl(paint, 0.08, 0.085, 0.78, 8, WHITE, tx + bx, 0.39, tz + bz);
    pushCyl(paint, 0.086, 0.086, 0.2, 8, RED, tx + bx, 0.62, tz + bz);
  }

  const rails = [[at(-0.48, 0.65, 0.24), at(-0.22, 13, 0.12)], [at(-0.16, 0.65, 0.44), at(0.02, 13, 0.28)]];
  for (const [low, high] of rails) pushBeam(steel, low, high, 0.02, 5, PLATE);
  for (let i = 1; i <= 24; i++) pushBeam(steel, ...rails.map(([low, high]) => low.clone().lerp(high, i / 25)), 0.012, 4, 0x565d6c);

  const tiers = 6;
  const leg = (f, c) => {
    const a = QUARTER + (c * Math.PI * 2) / 3;
    const r = lerp(0.88, 0.34, f / tiers);
    return at(Math.cos(a) * r, 0.65 + f * 2.4, Math.sin(a) * r);
  };
  for (let t = 0; t < tiers; t++) {
    const colour = t % 2 ? WHITE : RED;
    const bar = (f0, c0, f1, c1, r) => pushBeam(paint, leg(t + f0, c0), leg(t + f1, c1), r, 5, colour);
    for (let c = 0; c < 3; c++) {
      const n = (c + 1) % 3;
      bar(0, c, 1, c, 0.054);
      bar(0, c, 0, n, 0.028);
      bar(0.5, c, 0.5, n, 0.024);
      if (t === tiers - 1) bar(1, c, 1, n, 0.028);
      for (const f of [0, 0.5]) {
        bar(f, c, f + 0.5, n, 0.021);
        bar(f, n, f + 0.5, c, 0.021);
      }
    }
  }

  for (const [y, r] of [[9.8, 1.05], [13, 0.85]]) {
    pushCyl(steel, r, r, 0.1, 6, PLATE, tx, y, tz);
    for (let c = 0; c < 6; c++) {
      const rim = (i, up) => at(Math.cos(i * Math.PI / 3) * r, y + up, Math.sin(i * Math.PI / 3) * r);
      pushBeam(steel, rim(c, 0), rim(c, 0.72), 0.022, 5, PLATE);
      pushBeam(steel, rim(c, 0.72), rim(c + 1, 0.72), 0.022, 5, PLATE);
    }
  }

  pushCyl(paint, 0.62, 0.62, 0.34, 18, 0xe8e4dc, tx - 0.85, 10.5, tz + 0.45, QUARTER, 0, -0.35);
  pushCyl(paint, 0.56, 0.56, 0.08, 18, 0xd4382e, tx - 0.92, 10.5, tz + 0.61, QUARTER, 0, -0.35);
  pushCyl(paint, 0.52, 0.52, 0.3, 18, 0xe8e4dc, tx + 0.78, 13.55, tz + 0.32, QUARTER, 0, 0.48);
  pushCyl(steel, 0.03, 0.03, 2, 6, 0xb8c0ca, tx + 0.95, 11.8, tz - 0.2);
  for (let i = 0; i < 4; i++) {
    pushBox(steel, 0.46, 0.03, 0.03, 0xc8d0da, tx + 1.15, 11.1 + i * 0.48, tz - 0.2);
    const a = i * QUARTER + 0.4;
    pushBeam(steel, at(0, 17.15, 0), at(Math.cos(a) * 0.58, 17.45, Math.sin(a) * 0.58), 0.016, 5, 0xc2cad4);
  }
  pushCyl(paint, 0.075, 0.11, 1.35, 8, WHITE, tx, 15.72, tz);
  pushCyl(paint, 0.045, 0.075, 1.25, 8, RED, tx, 17.02, tz);

  for (const foot of [at(-9.2, 0.35, -4.4), at(9.2, 0.35, -4.4), at(0, 0.35, -10.4)]) {
    pushBox(concrete, 0.95, 0.65, 0.95, 0x7b7c86, foot.x, 0.32, foot.z);
    pushBox(steel, 0.22, 0.35, 0.22, PLATE, foot.x, 0.72, foot.z);
    pushBeam(steel, foot, at(0, 14.2, 0), 0.018, 4, 0x262933);
    pushBeam(steel, foot, at(0, 9.2, 0), 0.016, 4, 0x262933);
    const ball = foot.clone().lerp(at(0, 14.2, 0), 0.58);
    pushSphere(paint, 0.22, 8, 6, 0xeb4c2a, ball.x, ball.y, ball.z);
  }
  for (const [x, y, z, r] of [[0, 17.72, 0, 0.18], [-0.52, 10.55, 0.52, 0.15]]) pushSphere(steel, r, 10, 8, 0xff5040, tx + x, y, tz + z);
  shadowQuads.push({ x: tx, z: tz, w: 3.4, d: 3.4 });
}

function drawSign(ctx, title, subtitle, theme) {
  const [back, band, bands, ink, small, edge, y0, y1] = {
    hazard: ['#e5a928', '#1b1d24', [[0, 54]], '#171920', '#171920', '#1b1d24', 134, 198],
    red: ['#eee8dc', '#c4322a', [[0, 96]], '#f8f5ef', '#20222a', '#252630', 72, 178],
    station: ['#242c38', '#d9692b', [[0, 24], [232, 24]], '#f5ede0', '#f3b162', '#d4d0c6', 126, 186],
  }[theme];
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = band;
  for (const [y, h] of bands) ctx.fillRect(0, y, 512, h);
  ctx.strokeStyle = back;
  ctx.lineWidth = 18;
  if (theme === 'hazard') for (let x = -40; x < 540; x += 46) ctx.stroke(new Path2D(`M${x} 54L${x + 22} 0`));
  ctx.strokeStyle = edge;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 240);
  ctx.textAlign = 'center';
  ctx.fillStyle = ink;
  ctx.font = 'bold 50px sans-serif';
  ctx.fillText(title, 256, y0, 470);
  ctx.fillStyle = small;
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(subtitle, 256, y1, 470);
  const rng = createRng(title.length * 1337 + 19);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(30,26,34,0.16)' : 'rgba(245,238,230,0.14)';
    ctx.fillRect(rng() * 512, rng() * 256, 2 + rng() * 7, 2 + rng() * 4);
  }
}

function createChainLinkTexture() {
  const ctx = makeCanvas(128, 128).getContext('2d');
  ctx.strokeStyle = '#9aa5b5';
  ctx.lineWidth = 3.2;
  for (let i = -128; i <= 256; i += 32) ctx.stroke(new Path2D(`M${i} 0l128 128M${i + 128} 0l-128 128`));
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 2.4);
  tex.anisotropy = 8;
  return tex;
}

// Left half: a curtained window. Right half: the inside of a lit doorway.
function createInteriorTexture() {
  const canvas = makeCanvas(512, 256);
  const ctx = canvas.getContext('2d');
  const wall = ctx.createLinearGradient(0, 0, 0, 256);
  wall.addColorStop(0, '#ffd48a');
  wall.addColorStop(0.45, '#ffbb62');
  wall.addColorStop(0.85, '#e88b3a');
  wall.addColorStop(1, '#b85c22');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = 'rgba(96, 42, 16, 0.42)';
  ctx.fillRect(22, 168, 72, 76);
  ctx.fillRect(40, 138, 10, 40);
  ctx.fillRect(162, 184, 72, 60);
  ctx.fillRect(176, 152, 34, 34);
  ctx.fillStyle = 'rgba(134, 62, 26, 0.5)';
  for (const [x, w] of [[14, 30], [214, 28]]) {
    ctx.fillRect(x, 14, w, 228);
    for (let i = 4; i < w; i += 9) ctx.fillRect(x + i, 14, 3, 228);
  }
  const glow = ctx.createRadialGradient(128, 92, 6, 128, 92, 120);
  glow.addColorStop(0, 'rgba(255, 250, 220, 0.85)');
  glow.addColorStop(1, 'rgba(255, 210, 120, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#1d1e27';
  for (const r of [[0, 0, 256, 14], [0, 242, 256, 14], [0, 0, 14, 256], [242, 0, 14, 256], [123, 0, 10, 256], [0, 122, 256, 9]]) ctx.fillRect(...r);

  ctx.fillStyle = 'rgba(70, 30, 14, 0.62)';
  ctx.fillRect(270, 70, 84, 186);
  ctx.fillRect(420, 150, 80, 106);
  ctx.fillRect(438, 104, 40, 48);
  ctx.fillStyle = 'rgba(255, 196, 110, 0.55)';
  for (const y of [88, 126, 164, 202]) ctx.fillRect(276, y, 72, 5);
  const bulb = ctx.createRadialGradient(392, 40, 4, 392, 40, 130);
  bulb.addColorStop(0, 'rgba(255, 255, 236, 1)');
  bulb.addColorStop(0.12, 'rgba(255, 238, 180, 0.8)');
  bulb.addColorStop(1, 'rgba(255, 205, 120, 0)');
  ctx.fillStyle = bulb;
  ctx.fillRect(256, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// A plane showing one rectangle of a texture sheet.
function sheetPlane(w, h, u0, v0, u1, v1) {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
  return geo;
}

export function buildCabinsAndOutbuildings(scene, parts, shadowQuads) {
  const { paint, steel, ribs, wood, concrete } = parts;
  const rng = createRng(9912);
  const litParts = [];
  const BLUE = 0x55657a;
  const OLIVE = 0x59634f;
  const TRIM = 0x23262f;
  const RED = 0x8d352d;

  // (x, z) faces out along ry. Local offsets keep frames and sills square to the wall.
  const wallAt = (x, y, z, ry) => (dx, dy, dz) => [x + Math.cos(ry) * dx + Math.sin(ry) * dz, y + dy, z - Math.sin(ry) * dx + Math.cos(ry) * dz];
  const addLitWindow = (x, y, z, w, h, ry = 0, tint = 0xffffff) => {
    const at = wallAt(x, y, z, ry);
    litParts.push({ geo: sheetPlane(w, h, 0, 0, 0.5, 1), color: tint, matrix: composeMat(x, y, z, 0, ry, 0) });
    for (const s of [-1, 1]) {
      pushBevelBox(paint, 0.1, h + 0.2, 0.14, 0.02, TRIM, ...at(s * (w * 0.5 + 0.04), 0, 0.02), 0, ry, 0);
    }
    pushBevelBox(paint, w + 0.26, 0.12, 0.2, 0.02, TRIM, ...at(0, h * 0.5 + 0.06, 0.04), 0, ry, 0);
    pushBevelBox(paint, w + 0.3, 0.1, 0.26, 0.02, TRIM, ...at(0, -h * 0.5 - 0.05, 0.07), 0, ry, 0);
    pushSnow(parts, w + 0.24, 0.24, 0.1, ...at(0, -h * 0.5, 0.08), 0, ry, 0);
  };
  const corners = (cx, cz, w, d, y0, h, colour) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) pushBevelBox(paint, 0.2, h, 0.2, 0.03, colour, cx + sx * w * 0.5, y0 + h * 0.5, cz + sz * d * 0.5);
  };
  const lampOver = (x, y, z, ry) => {
    const at = wallAt(x, y, z, ry);
    pushBeam(steel, v3(...at(0, 0.12, -0.1)), v3(...at(0, 0.16, 0.26)), 0.025, 6, TRIM);
    pushCyl(paint, 0.07, 0.2, 0.16, 10, 0x39503f, ...at(0, 0.1, 0.28));
    litParts.push({ geo: sheetPlane(0.24, 0.24, 0.74, 0.8, 0.79, 0.88), color: 0xffffff, matrix: composeMat(...at(0, 0.015, 0.28), QUARTER, 0, 0) });
  };

  {
    const { x: cx, z: cz } = LANDMARKS.relayCabin;
    const w = 9.4;
    const d = 5.4;
    const h = 3.5;
    const front = cz + d * 0.5;
    const roofY = 0.45 + h;
    pushBevelBox(concrete, w + 0.5, 0.45, d + 0.5, 0.05, 0x72737f, cx, 0.225, cz);
    pushBox(ribs, w, h, d, BLUE, cx, 0.45 + h * 0.5, cz);
    corners(cx, cz, w, d, 0.45, h, 0x3a4657);
    pushBevelBox(paint, w + 0.12, 0.2, d + 0.12, 0.03, 0xc9632f, cx, 1.28, cz);
    pushBevelBox(paint, w + 0.9, 0.22, d + 1.0, 0.04, RED, cx, roofY + 0.1, cz);
    const slope = d * 0.58 + 0.45;
    for (const s of [-1, 1]) {
      pushBox(paint, w + 0.85, 0.2, slope, 0x56393c, cx, roofY + 0.82, cz + s * d * 0.25, s * 0.38, 0, 0);
      pushSnow(parts, w + 0.95, slope + 0.1, 0.3, cx, roofY + 0.88, cz + s * d * 0.255, s * 0.38, 0, 0);
      pushBox(ribs, 0.25, 1.3, d * 0.56, 0x3b4554, cx + s * w * 0.5, roofY + 0.62, cz);
    }
    pushIcicles(parts, v3(cx - w * 0.5, roofY, front + 0.48), v3(cx + 0.1, roofY, front + 0.48), 30, 0.62, rng);

    const dx = cx + 1.4;
    pushBox(wood, 3.2, 0.16, 1.5, 0x6a5342, dx, 0.42, front + 0.72);
    pushBox(wood, 3.0, 0.14, 0.55, 0x5c483a, dx, 0.18, front + 1.55);
    pushBox(paint, 3.5, 0.12, 1.65, 0x7c342e, dx, 3.32, front + 0.75, 0.16, 0, 0);
    pushSnow(parts, 3.55, 1.65, 0.2, dx, 3.37, front + 0.75, 0.16, 0, 0);
    pushIcicles(parts, v3(dx - 1.7, 3.16, front + 1.56), v3(dx + 1.7, 3.16, front + 1.56), 13, 0.4, rng);
    for (const px of [-1.5, 1.5]) {
      pushBevelBox(wood, 0.13, 2.8, 0.13, 0.02, 0x4a3b31, dx + px, 1.85, front + 1.34);
      pushBeam(wood, v3(dx + px, 1.3, front + 0.1), v3(dx + px, 1.3, front + 1.34), 0.035, 5, 0x4a3b31);
    }
    // The door stands ajar and the light is still on.
    litParts.push({ geo: sheetPlane(1.16, 2.2, 0.5, 0, 1, 1), color: 0xffffff, matrix: composeMat(dx, 1.62, front + 0.03) });
    for (const s of [-1, 1]) pushBevelBox(paint, 0.14, 2.4, 0.2, 0.02, TRIM, dx + s * 0.65, 1.68, front + 0.06);
    pushBevelBox(paint, 1.44, 0.14, 0.2, 0.02, TRIM, dx, 2.82, front + 0.06);
    pushBevelBox(paint, 1.12, 2.16, 0.08, 0.02, 0xa9482f, dx + 0.94, 1.6, front + 0.56, 0, -1.12, 0);
    pushSphere(steel, 0.05, 8, 6, 0xcfd3da, dx + 1.1, 1.6, front + 1.02);
    lampOver(dx - 1.0, 2.55, front, 0);

    addLitWindow(cx - 2.75, 2.35, front + 0.04, 1.9, 1.25);
    addLitWindow(cx - 0.65, 2.35, front + 0.04, 1.25, 1.25, 0, 0xe8b080);
    addLitWindow(cx + 3.6, 2.35, front + 0.04, 1.35, 1.25);
    addLitWindow(cx + w * 0.5 + 0.04, 2.35, cz + 0.3, 1.6, 1.2, QUARTER);

    pushCyl(steel, 0.2, 0.22, 2.1, 10, 0x4b505c, cx - 3.2, roofY + 1.45, cz - 0.8);
    pushCyl(steel, 0.34, 0.22, 0.24, 10, 0x3a3e49, cx - 3.2, roofY + 2.52, cz - 0.8);
    pushBevelBox(paint, 1.1, 0.8, 0.5, 0.05, 0x8b93a0, cx - 4.0, 0.95, front + 0.3);
    pushCyl(steel, 0.27, 0.27, 0.04, 16, DARK, cx - 4.0, 0.95, front + 0.56, QUARTER, 0, 0);
    for (const [ox, oh] of [[-2.2, 2.4], [2.9, 3.4], [3.3, 1.9]]) {
      pushCyl(steel, 0.02, 0.03, oh, 5, 0x9aa2ae, cx + ox, roofY + 1.3 + oh * 0.5, cz);
      for (let i = 0; i < 3; i++) pushBox(steel, 0.5 - i * 0.12, 0.025, 0.025, 0x9aa2ae, cx + ox, roofY + 1.6 + oh * (0.5 + i * 0.16), cz);
    }
    shadowQuads.push({ x: cx, z: cz, w: w + 2.2, d: d + 2.6 });
  }

  {
    const { x: gx, z: gz } = LANDMARKS.generatorShed;
    const w = 5.6;
    const d = 4.4;
    const h = 3.1;
    const front = gz + d * 0.5;
    pushBevelBox(concrete, w + 0.4, 0.36, d + 0.4, 0.05, 0x73747e, gx, 0.18, gz);
    pushBox(ribs, w, h, d, OLIVE, gx, 0.36 + h * 0.5, gz);
    corners(gx, gz, w, d, 0.36, h, 0x3b4437);
    pushBox(paint, w + 0.7, 0.22, d + 0.8, 0x454a54, gx, 0.71 + h, gz, 0.18, 0, 0);
    pushSnow(parts, w + 0.8, d + 0.9, 0.28, gx, 0.8 + h, gz, 0.18, 0, 0);
    pushIcicles(parts, v3(gx - w * 0.5 - 0.3, 3.0, front + 0.34), v3(gx + w * 0.5 + 0.3, 3.0, front + 0.34), 34, 0.55, rng);
    pushCyl(steel, 0.14, 0.14, 1.8, 10, 0x3b3f4a, gx - 1.6, 1.26 + h, gz - 0.6);
    pushCyl(steel, 0.14, 0.14, 1.4, 10, 0x3b3f4a, gx - 1.0, 1.06 + h, gz - 0.6);

    // A roller door stuck halfway, light spilling under it.
    const rx = gx + 1.2;
    litParts.push({ geo: sheetPlane(2.2, 1.15, 0.5, 0, 1, 0.55), color: 0xffd9a8, matrix: composeMat(rx, 0.94, front + 0.03) });
    for (let i = 0; i < 6; i++) pushBevelBox(paint, 2.2, 0.17, 0.1, 0.02, i === 0 ? 0xd9952b : 0x77808a, rx, 1.6 + i * 0.175, front + 0.06);
    for (const s of [-1, 1]) pushBevelBox(paint, 0.16, 2.3, 0.2, 0.02, TRIM, rx + s * 1.18, 1.5, front + 0.07);
    pushBevelBox(paint, 2.6, 0.26, 0.34, 0.04, TRIM, rx, 2.76, front + 0.12);
    lampOver(rx - 1.55, 2.35, front, 0);
    addLitWindow(gx - 1.45, 2.15, front + 0.04, 1.3, 0.9, 0, 0xf0c090);

    const wire = 0x1d2029;
    const cable = (a, b, sag, r) => pushCatenary(steel, v3(...a), v3(...b), sag, 9, r, wire);
    cable([gx - 2.6, 3.4, gz + 1.1], [6.2, 4.1, -19.2], 0.52, 0.036);
    cable([gx - 2.6, 3.1, gz + 1.1], [6.2, 3.7, -19.2], 0.62, 0.028);
    cable([-4.9, 4.6, -22.2], [5.8, 5.4, -19.1], 0.85, 0.032);
    cable([gx + 1.8, 3.4, gz + 1.5], [20.6, 5.3, -12.6], 0.68, 0.028);
    cable([19.2, 8.1, -19.2], [gx + 0.8, 3.7, gz + 1.2], 0.42, 0.024);
    cable([-19.2, 8.1, -19.2], [-13.8, 4.5, -21.8], 0.46, 0.024);
    shadowQuads.push({ x: gx, z: gz, w: w + 1.8, d: d + 1.8 });
  }

  {
    const { x: wx, z: wz } = LANDMARKS.guardhouse;
    const deck = 3.2;
    const post = (dx, dz) => v3(wx + dx, 0, wz + dz);
    for (const dx of [-1.5, 1.5]) for (const dz of [-1.5, 1.5]) {
      pushBevelBox(steel, 0.22, deck, 0.22, 0.03, 0x474d5b, wx + dx, deck * 0.5, wz + dz);
      pushBevelBox(concrete, 0.5, 0.3, 0.5, 0.05, 0x74757f, wx + dx, 0.12, wz + dz);
    }
    for (const [a, b] of [[post(-1.5, -1.5), post(-1.5, 1.5)], [post(-1.5, 1.5), post(1.5, 1.5)]]) {
      pushBeam(steel, a.clone().setY(0.2), b.clone().setY(deck), 0.045, 6, 0x474d5b);
      pushBeam(steel, a.clone().setY(deck), b.clone().setY(0.2), 0.045, 6, 0x474d5b);
    }
    pushBox(wood, 4.3, 0.2, 4.3, 0x6a5545, wx, deck + 0.1, wz);
    pushBox(ribs, 3.2, 2.5, 3.2, 0x536072, wx, deck + 1.48, wz);
    corners(wx, wz, 3.2, 3.2, deck + 0.2, 2.5, 0x36414f);
    for (const [ax, az, bx, bz] of [[-2.05, -2.05, -2.05, 2.05], [-2.05, 2.05, 2.05, 2.05]]) {
      for (const y of [0.55, 1.0]) pushBeam(steel, v3(wx + ax, deck + y, wz + az), v3(wx + bx, deck + y, wz + bz), 0.025, 5, 0x5d6472);
      for (let i = 0; i <= 4; i++) pushCyl(steel, 0.025, 0.025, 1, 5, 0x5d6472, wx + ax + (bx - ax) * i / 4, deck + 0.55, wz + az + (bz - az) * i / 4);
    }
    pushBevelBox(paint, 3.9, 0.24, 3.9, 0.04, RED, wx, deck + 2.86, wz, 0, 0, -0.1);
    pushSnow(parts, 4.0, 4.0, 0.3, wx, deck + 2.96, wz, 0, 0, -0.1);
    pushIcicles(parts, v3(wx - 1.92, deck + 2.96, wz - 1.9), v3(wx - 1.92, deck + 2.96, wz + 1.9), 18, 0.5, rng);
    addLitWindow(wx - 1.63, deck + 1.65, wz, 2.35, 1.15, -QUARTER);
    addLitWindow(wx, deck + 1.65, wz + 1.63, 2.1, 1.15);
    shadowQuads.push({ x: wx, z: wz, w: 4.8, d: 4.8 });
  }

  {
    const { x: qx, z: qz } = LANDMARKS.garage;
    const arch = (r, len, z, list, colour) => {
      const geo = new THREE.CylinderGeometry(r, r, len, 20, 1, false, 0, Math.PI);
      list.push({ geo: geo.rotateZ(QUARTER).rotateY(QUARTER), color: colour, matrix: composeMat(qx, 0.25, z) });
    };
    arch(3.4, 8.6, qz, ribs, 0x5d6a7c);
    for (const dz of [-4.3, -1.7, 1.7, 4.3]) arch(3.47, 0.16, qz + dz, paint, 0x333b48);
    pushSnow(parts, 3.6, 8.7, 0.34, qx, 3.36, qz);
    pushBevelBox(paint, 0.5, 2.7, 3.5, 0.05, 0x4b5563, qx + 3.2, 1.4, qz);
    for (let i = 0; i < 5; i++) pushBox(paint, 0.05, 0.05, 3.2, 0x2f3641, qx + 3.47, 0.55 + i * 0.48, qz);
    pushBevelBox(paint, 0.56, 0.28, 3.7, 0.04, 0xe2a22b, qx + 3.22, 2.82, qz);
    pushSnow(parts, 0.7, 3.8, 0.16, qx + 3.24, 2.95, qz);
    lampOver(qx + 3.48, 3.2, qz, QUARTER);
    addLitWindow(qx + 3.4, 1.95, qz - 2.7, 1.25, 0.9, QUARTER);
    shadowQuads.push({ x: qx, z: qz, w: 7.4, d: 9.6 });
  }

  {
    const { x, z } = LANDMARKS.southTrailer;
    const front = z - 1.7;
    pushBevelBox(concrete, 7.6, 0.4, 3.8, 0.05, 0x6f707b, x, 0.2, z);
    pushBox(ribs, 7.2, 2.9, 3.4, OLIVE, x, 1.85, z);
    corners(x, z, 7.2, 3.4, 0.4, 2.9, 0x3b4437);
    pushBevelBox(paint, 7.6, 0.2, 3.8, 0.04, 0x3c4350, x, 3.38, z);
    pushSnow(parts, 7.7, 3.9, 0.36, x, 3.46, z);
    pushIcicles(parts, v3(x - 3.8, 3.3, front - 0.2), v3(x + 3.8, 3.3, front - 0.2), 36, 0.6, rng);
    addLitWindow(x - 1.5, 2.05, front - 0.03, 1.6, 0.95, Math.PI);
    addLitWindow(x + 1.5, 2.05, front - 0.03, 1.6, 0.95, Math.PI, 0xe0a878);
    shadowQuads.push({ x, z, w: 8.6, d: 4.8 });
  }

  {
    const { x, z } = LANDMARKS.southShed;
    const front = z - 2.0;
    pushBevelBox(concrete, 6.2, 0.4, 4.4, 0.05, 0x6f707b, x, 0.2, z);
    pushBox(ribs, 5.8, 3.2, 4.0, BLUE, x, 2.0, z);
    corners(x, z, 5.8, 4.0, 0.4, 3.2, 0x3a4657);
    pushBevelBox(paint, 6.4, 0.24, 4.6, 0.04, 0x7c3630, x, 3.74, z, -0.14, 0, 0);
    pushSnow(parts, 6.5, 4.7, 0.32, x, 3.84, z, -0.14, 0, 0);
    pushIcicles(parts, v3(x - 3.2, 3.3, front - 0.28), v3(x + 3.2, 3.3, front - 0.28), 30, 0.5, rng);
    addLitWindow(x, 2.15, front - 0.03, 1.75, 1.0, Math.PI);
    // Boarded from the outside.
    for (const [dy, tilt] of [[0.22, 0.09], [-0.2, -0.13]]) pushBox(wood, 2.3, 0.2, 0.05, 0x8a6d52, x, 2.15 + dy, front - 0.16, 0, 0, tilt);
    shadowQuads.push({ x, z, w: 7.4, d: 5.4 });
  }

  buildRelics(parts, litParts, shadowQuads);

  const windowMat = new THREE.MeshBasicMaterial({ map: createInteriorTexture(), vertexColors: true, color: 0xffdea6 });
  const windows = new THREE.Mesh(mergeAndDisposeParts(litParts), windowMat);
  windows.name = 'cabinLitWindows';
  scene.add(windows);

  const radarPivot = new THREE.Group();
  radarPivot.name = 'cabinRadarDish';
  radarPivot.position.set(-7.2, 5.25, -23.5);
  const dishParts = [];
  pushCyl(dishParts, 0.14, 0.18, 0.85, 8, 0x363b47, 0, 0.35, 0);
  pushCyl(dishParts, 1.05, 0.42, 0.32, 18, 0xe7e3da, 0, 0.98, 0.22, Math.PI * 0.38, 0, 0);
  pushCyl(dishParts, 0.05, 0.05, 0.72, 6, 0x2d313b, 0, 1.12, 0.48, Math.PI * 0.38, 0, 0);
  pushSphere(dishParts, 0.11, 8, 6, 0xd9422e, 0, 1.24, 0.72);
  const dish = new THREE.Mesh(mergeAndDisposeParts(dishParts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.38 }));
  radarPivot.add(dish);
  scene.add(radarPivot);

  return { radarPivot, windowMat };
}

// What the last crew left beyond the fence.
function buildRelics(parts, litParts, shadowQuads) {
  const { paint, steel, wood } = parts;
  {
    const x = 20.75;
    const z = 4.6;
    const body = 0x7c3a2c;
    pushBevelBox(paint, 1.7, 0.42, 4.5, 0.1, body, x, 0.72, z);
    pushBevelBox(paint, 1.6, 0.5, 1.3, 0.12, body, x, 1.0, z - 1.5);
    pushBevelBox(paint, 1.56, 0.62, 1.35, 0.16, 0x1b2029, x, 1.36, z - 0.25);
    pushBevelBox(paint, 1.5, 0.12, 1.2, 0.05, body, x, 1.68, z - 0.22);
    for (const s of [-1, 1]) {
      pushBevelBox(paint, 0.1, 0.36, 1.75, 0.03, body, x + s * 0.78, 1.06, z + 1.32);
      for (const dz of [-1.45, 1.4]) pushCyl(steel, 0.36, 0.36, 0.22, 14, 0x16181e, x + s * 0.78, 0.34, z + dz, 0, 0, QUARTER);
    }
    pushBevelBox(steel, 1.75, 0.16, 0.16, 0.03, 0x555b66, x, 0.6, z - 2.3);
    pushBevelBox(steel, 1.75, 0.16, 0.16, 0.03, 0x555b66, x, 0.6, z + 2.3);
    pushSnow(parts, 1.5, 1.24, 0.2, x, 1.73, z - 0.22);
    pushSnow(parts, 1.62, 1.2, 0.18, x, 1.22, z - 1.52);
    pushSnow(parts, 1.5, 1.75, 0.34, x, 0.98, z + 1.32);
    shadowQuads.push({ x, z, w: 3, d: 6 });
  }
  for (const [x, z, colour, down] of [[-20.6, 9.2, 0x9a3b2d, 0], [-20.1, 10.0, 0x3f5a74, 0], [-20.9, 10.3, 0x9a3b2d, 1], [2.6, 20.7, 0x4d6152, 0], [3.4, 20.5, 0x9a3b2d, 1]]) {
    pushCyl(paint, 0.32, 0.32, 0.92, 16, colour, x, down ? 0.36 : 0.48, z, down ? QUARTER : 0, down * 0.6, 0);
    for (const dy of [-0.2, 0.16]) if (!down) pushCyl(paint, 0.335, 0.335, 0.05, 16, DARK, x, 0.5 + dy, z);
  }
  for (let i = 0; i < 4; i++) pushBox(wood, 1.3, 0.12, 1.1, 0x7a5f48, -2.4, 0.1 + i * 0.17, 20.8, 0, i * 0.07, 0);
  pushSnow(parts, 1.3, 1.1, 0.2, -2.4, 0.76, 20.8, 0, 0.2, 0);
  shadowQuads.push({ x: -20.5, z: 9.8, w: 3, d: 3 }, { x: -2.4, z: 20.8, w: 2.4, d: 2.2 });
}

export function buildPerimeterFenceAndFloodlights(scene, parts) {
  const { paint, steel, concrete } = parts;
  const fenceH = 2.65;
  const bays = 10;
  const span = (FENCE * 2) / bays;
  const meshParts = [];
  const post = 0x59606e;

  for (let s = 0; s < 4; s++) {
    const ry = [0, Math.PI, QUARTER, -QUARTER][s];
    const alongX = s < 2;
    const fixed = s % 2 ? FENCE : -FENCE;
    const at = (along, y, out = 0) => {
      const f = fixed + Math.sign(fixed) * out;
      return alongX ? v3(along, y, f) : v3(f, y, along);
    };
    for (let i = 0; i <= bays; i++) {
      const along = -FENCE + i * span;
      const p = at(along, 0);
      pushCyl(steel, 0.05, 0.055, fenceH, 8, post, p.x, fenceH * 0.5, p.z);
      pushSphere(steel, 0.07, 8, 5, post, p.x, fenceH, p.z);
      pushBevelBox(concrete, 0.3, 0.5, 0.3, 0.04, 0x7a7b86, p.x, 0.16, p.z);
      pushBeam(steel, at(along, fenceH - 0.05), at(along, fenceH + 0.4, 0.34), 0.025, 5, post);
      if (i === bays) continue;
      const m = at(along + span * 0.5, fenceH * 0.5 + 0.04);
      meshParts.push({ geo: new THREE.PlaneGeometry(span, fenceH - 0.22), color: 0xffffff, matrix: composeMat(m.x, m.y, m.z, 0, ry, 0) });
    }
    for (const y of [fenceH - 0.08, fenceH * 0.52]) pushBeam(steel, at(-FENCE, y), at(FENCE, y), 0.028, 6, post);
    for (const f of [0.35, 0.68, 1]) pushBeam(steel, at(-FENCE, fenceH - 0.05 + 0.45 * f, 0.34 * f), at(FENCE, fenceH - 0.05 + 0.45 * f, 0.34 * f), 0.011, 3, 0x7d8592);
  }

  const lensParts = [];
  for (const { x, z, yaw } of FLOODS) {
    pushBevelBox(concrete, 0.8, 0.7, 0.8, 0.08, 0x7a7b86, x, 0.3, z);
    pushCyl(steel, 0.09, 0.15, 8.2, 10, 0x474e5c, x, 4.4, z);
    pushBox(paint, 0.34, 0.5, 0.2, 0xd9952b, x + Math.sin(yaw) * 0.18, 1.7, z + Math.cos(yaw) * 0.18, 0, yaw, 0);
    parts.steel.push({ geo: new THREE.BoxGeometry(1.45, 0.12, 0.14), color: 0x3a404d, matrix: composeMat(x, 8.55, z, 0, yaw, 0) });
    for (const off of [-0.45, 0.45]) {
      const hx = x + Math.cos(yaw) * off + Math.sin(yaw) * 0.18;
      const hz = z - Math.sin(yaw) * off + Math.cos(yaw) * 0.18;
      // Euler order XYZ would roll the tilt, so the head turns first and then tips.
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.75, yaw, 0, 'YXZ'));
      const head = (geo, colour, list, dz) => list.push({
        geo: geo.translate(0, 0, dz),
        color: colour,
        matrix: new THREE.Matrix4().compose(v3(hx, 8.5, hz), turn, v3(1, 1, 1)),
      });
      head(new THREE.BoxGeometry(0.56, 0.4, 0.2), 0x2c313c, paint, 0);
      head(new THREE.BoxGeometry(0.62, 0.05, 0.36), 0x2c313c, paint, 0.1);
      head(new THREE.PlaneGeometry(0.48, 0.3), 0xfff3d4, lensParts, 0.108);
    }
  }

  const chain = new THREE.Mesh(
    mergeAndDisposeParts(meshParts),
    new THREE.MeshStandardMaterial({
      map: createChainLinkTexture(), color: 0xc2ccd8, transparent: true, alphaTest: 0.32, opacity: 0.85, roughness: 0.55, metalness: 0.55, side: THREE.DoubleSide,
    })
  );
  chain.name = 'perimeterChainLink';
  scene.add(chain);

  const lenses = new THREE.Mesh(mergeAndDisposeParts(lensParts), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  lenses.name = 'floodlightLenses';
  scene.add(lenses);

  buildSigns(scene, paint);
}

function buildSigns(scene, paint) {
  const canvas = makeCanvas(1024, 1024);
  const ctx = canvas.getContext('2d');
  const signParts = [];
  const sheet = (col, row, w, h, x, y, z, ry) => signParts.push({
    geo: sheetPlane(w, h, col / 2, 1 - (row + 1) / 4, (col + 1) / 2, 1 - row / 4),
    color: 0xffffff,
    matrix: composeMat(x, y, z, 0, ry, 0),
  });
  [
    ['RELAY STATION 07', 'ZENITH RIDGE — ELEV 2,840M', 'station', -4.6, 2.35, -18.42, 3.1, 1.35, 0],
    // Bolted to the near leg of the tower, which stands in front of the fence here.
    ['HIGH VOLTAGE', 'RF TOWER — KEEP CLEAR', 'hazard', 5.1, 1.85, -17.97, 2.0, 0.98, 0],
    ['RESTRICTED', 'EVAC SECTOR B', 'red', 18.42, 1.75, -3.2, 1.9, 0.92, -QUARTER],
    ['WARNING', 'NO SIGNAL BEYOND FENCE', 'hazard', -18.42, 1.75, -2.6, 1.95, 0.92, QUARTER],
  ].forEach(([title, sub, theme, x, y, z, w, h, ry], i) => {
    ctx.save();
    ctx.translate((i % 2) * 512, Math.floor(i / 2) * 256);
    drawSign(ctx, title, sub, theme);
    ctx.restore();
    sheet(i % 2, Math.floor(i / 2), w, h, x, y, z, ry);
    pushBevelBox(paint, w + 0.1, h + 0.1, 0.06, 0.02, DARK, x - Math.sin(ry) * 0.04, y, z - Math.cos(ry) * 0.04, 0, ry, 0);
  });

  // Sprayed on the south buildings, facing whoever stayed inside the fence.
  const spray = (text, col, row, tilt) => {
    ctx.save();
    ctx.translate(col * 512 + 256, row * 256 + 128);
    ctx.rotate(tilt);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 86px sans-serif';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(236, 228, 208, 0.3)';
    ctx.lineWidth = 16;
    ctx.fillStyle = '#efe7d2';
    text.split('|').forEach((line, i, all) => {
      const y = (i - (all.length - 1) / 2) * 92;
      ctx.strokeText(line, 0, y, 470);
      ctx.fillText(line, 0, y, 470);
    });
    ctx.restore();
  };
  spray('THEY HEAR IT', 0, 2, -0.05);
  spray('TURN IT|OFF', 1, 2, 0.04);
  sheet(0, 2, 3.0, 1.5, LANDMARKS.southTrailer.x, 1.0, 21.74, Math.PI);
  sheet(1, 2, 2.5, 1.25, LANDMARKS.southShed.x + 1.75, 1.3, 21.44, Math.PI);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const signs = new THREE.Mesh(mergeAndDisposeParts(signParts), new THREE.MeshStandardMaterial({ map, roughness: 0.66, metalness: 0.1, transparent: true, alphaTest: 0.04 }));
  signs.name = 'stationSigns';
  scene.add(signs);
}

// Bodies collide with the boxes in arena.js and bullets with the closer fit in cover.js. Change a shape here and cover.test.js says if they part.
export function buildArenaCover(scene, parts) {
  const { paint, steel, wood, concrete, cloth } = parts;
  const emissive = [];
  const rng = createRng(1177);

  const sandbag = (x, y, z, len, ry, colour) => pushSculptedSphere(
    cloth, len * 0.5, 0.12, 0.18, 10, 7, colour, x, y, z,
    (v, ux, uy) => {
      if (uy < 0) v.y *= 0.6;
      v.y *= 1 - ux * ux * 0.3;
      v.z *= 1 - ux * ux * 0.18;
      v.y += Math.sin(ux * 7 + x) * 0.008;
    },
    null, 0, ry, 0
  );
  const crate = (x, y, z, w, h, d, main, frame) => {
    pushBox(wood, w - 0.08, h - 0.06, d - 0.08, main, x, y, z);
    for (const sy of [-1, 1]) {
      const fy = y + sy * (h * 0.5 - 0.05);
      for (const s of [-1, 1]) {
        pushBevelBox(wood, w, 0.1, 0.06, 0.012, frame, x, fy, z + s * (d * 0.5 - 0.03));
        pushBevelBox(wood, 0.06, 0.1, d, 0.012, frame, x + s * (w * 0.5 - 0.03), fy, z);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pushBevelBox(wood, 0.1, h, 0.1, 0.012, frame, x + sx * (w * 0.5 - 0.05), y, z + sz * (d * 0.5 - 0.05));
      pushBox(steel, 0.112, 0.12, 0.112, DARK, x + sx * (w * 0.5 - 0.055), y + h * 0.5 - 0.06, z + sz * (d * 0.5 - 0.055));
    }
    const tilt = Math.atan2(h - 0.2, w - 0.2);
    for (const s of [-1, 1]) pushBox(wood, Math.hypot(w - 0.24, h - 0.24) * 0.96, 0.08, 0.04, frame, x, y, z + s * (d * 0.5 - 0.035), 0, 0, s * tilt);
  };

  for (const { kind, x, z, w, d, h } of blocks) {
    if (kind === 'generator') {
      for (const s of [-1, 1]) pushBevelBox(steel, w, 0.18, 0.24, 0.03, 0x3a3f4b, x, 0.09, z + s * d * 0.36);
      pushBevelBox(paint, w - 0.1, 1.06, d - 0.12, 0.07, 0xc98a2a, x, 0.71, z);
      pushBevelBox(paint, w - 0.04, 0.12, d - 0.04, 0.03, DARK, x, 0.24, z);
      pushBevelBox(paint, w - 0.02, 0.16, d - 0.02, 0.05, 0xd9a040, x, 1.27, z);
      for (const s of [-1, 1]) {
        const face = z + s * (d * 0.5 - 0.05);
        for (const ox of [-1.02, 0, 1.02]) pushBevelBox(paint, 0.9, 0.8, 0.05, 0.015, ox ? 0xb87a24 : 0x2f343f, x + ox, 0.76, face);
        for (let i = 0; i < 7; i++) pushBox(steel, 0.84, 0.055, 0.03, 0x59606d, x, 0.46 + i * 0.095, face + s * 0.03, s * 0.5, 0, 0);
        for (const ox of [-0.72, 0.72]) pushBox(steel, 0.05, 0.16, 0.05, 0xc3c9d2, x + ox, 0.72, face + s * 0.04);
      }
      pushBevelBox(paint, 0.12, 0.6, 0.8, 0.025, DARK, x + w * 0.5 - 0.07, 0.72, z);
      pushBox(emissive, 0.03, 0.12, 0.26, 0x45ffae, x + w * 0.5 - 0.008, 0.86, z - 0.18);
      pushBox(emissive, 0.03, 0.06, 0.06, 0xffa634, x + w * 0.5 - 0.008, 0.88, z + 0.12);
      pushBox(emissive, 0.03, 0.06, 0.06, 0xff4030, x + w * 0.5 - 0.008, 0.88, z + 0.26);
      pushCyl(steel, 0.1, 0.1, 0.16, 12, 0x3a3f4b, x - w * 0.34, h - 0.07, z - d * 0.22);
      pushBevelBox(paint, 1.1, 0.1, 1.0, 0.03, 0x3a3f4b, x + 0.75, 1.36, z);
      pushSnow(parts, 1.04, 0.94, 0.05, x + 0.75, 1.4, z);
      pushSnow(parts, 1.6, d - 0.14, 0.1, x - 0.65, 1.34, z);
      pushCatenary(steel, v3(x + 0.4, 0.05, z - d * 0.5), v3(-8.6, 0.04, -20.6), 0.012, 8, 0.03, 0x15171d);
    } else if (kind === 'relay') {
      pushBevelBox(concrete, w, 0.34, d, 0.05, 0x7e808b, x, 0.17, z);
      const sx = x - 0.75;
      for (const s of [-1, 1]) {
        pushCyl(wood, 0.4, 0.4, 0.08, 20, 0x8f6d4c, sx + s * 0.42, 0.74, z, 0, 0, QUARTER);
        pushCyl(steel, 0.1, 0.1, 0.1, 10, DARK, sx + s * 0.42, 0.74, z, 0, 0, QUARTER);
      }
      for (let i = 0; i < 9; i++) pushCyl(cloth, 0.33, 0.33, 0.07, 18, i % 2 ? 0x1d2027 : 0x2b2f39, sx - 0.3 + i * 0.075, 0.74, z, 0, 0, QUARTER);
      const jx = x + 0.78;
      pushBevelBox(paint, 1.44, h - 0.42, d - 0.2, 0.05, 0xc9632d, jx, 0.35 + (h - 0.42) * 0.5, z);
      pushBevelBox(paint, 1.52, 0.09, d - 0.1, 0.025, 0x3a3f4b, jx, h - 0.06, z);
      for (const s of [-1, 1]) {
        const face = z + s * (d * 0.5 - 0.1);
        for (const ox of [-0.35, 0.35]) pushBevelBox(paint, 0.64, h - 0.6, 0.04, 0.012, 0xb85526, jx + ox, 0.36 + (h - 0.46) * 0.5, face);
        pushBox(steel, 0.05, 0.18, 0.05, 0xc3c9d2, jx, 0.7, face + s * 0.03);
        pushBox(emissive, 0.3, 0.06, 0.03, 0xffaa38, jx, h - 0.17, face + s * 0.01);
      }
      pushSnow(parts, 1.46, d - 0.16, 0.09, jx, h - 0.03, z);
      pushSnow(parts, 0.7, 0.3, 0.05, sx, 1.08, z);
      pushCatenary(steel, v3(x + 0.3, 0.05, z - d * 0.5), v3(5.4, 0.04, -18.3), 0.012, 6, 0.03, 0x15171d);
    } else if (kind === 'sandbags' || kind === 'barricade') {
      const half = (w - 0.06) / 2;
      const profile = new THREE.Shape([[-0.32, 0], [0.32, 0], [0.32, 0.1], [0.2, 0.42], [0.15, h - 0.03], [-0.15, h - 0.03], [-0.2, 0.42], [-0.32, 0.1]].map(([a, b]) => new THREE.Vector2(a * d, b)));
      for (const s of [-1, 1]) {
        const cx = x + s * (half * 0.5 + 0.015);
        const geo = new THREE.ExtrudeGeometry(profile, { depth: half - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 });
        geo.translate(0, 0, -(half - 0.08) * 0.5).rotateY(QUARTER);
        concrete.push({ geo, color: 0x8f909b, matrix: composeMat(cx, 0.02, z) });
        for (const f of [-1, 1]) {
          for (let i = -1; i <= 1; i++) {
            pushBox(paint, 0.3, 0.17, 0.02, i ? 0xd9952b : 0xc9ccd4, cx + i * 0.44, h - 0.3, z + f * (d * 0.17 + 0.036), f * -0.085, 0, 0.32);
          }
        }
        pushCyl(steel, 0.03, 0.03, 0.3, 6, 0x6a4a38, cx + s * 0.4, h - 0.12, z, 0, 0, QUARTER);
      }
      for (const f of [-1, 1]) {
        for (let row = 0; row < 3; row++) {
          const n = 5 - row;
          for (let i = 0; i < n; i++) {
            if (kind === 'barricade' && f > 0 && row && i < 2) continue;
            const bx = x + (i - (n - 1) / 2) * 0.62 + (rng() - 0.5) * 0.05;
            sandbag(bx, 0.12 + row * 0.19, z + f * (d * 0.5 - 0.19 - row * 0.085), 0.66, (rng() - 0.5) * 0.22, [0x9a8a6d, 0x877a62, 0xa7977a][(i + row) % 3]);
          }
        }
      }
      if (kind === 'barricade') {
        pushBevelBox(paint, 0.7, 0.36, 0.36, 0.04, 0x4c6353, x - 0.7, 0.5, z + d * 0.3);
        pushBox(steel, 0.3, 0.03, 0.05, DARK, x - 0.7, 0.7, z + d * 0.3);
        pushBox(emissive, 0.14, 0.05, 0.02, 0x4cffba, x - 0.7, 0.56, z + d * 0.3 + 0.185);
      }
      pushSnow(parts, w - 0.16, d * 0.33, 0.07, x, h - 0.03, z);
    } else if (kind === 'supplies' || kind === 'pallet') {
      for (let i = 0; i < 5; i++) pushBox(wood, w, 0.04, d * 0.15, 0x7d6149, x, 0.15, z + (i - 2) * d * 0.21);
      for (const rz of [-0.42, 0, 0.42]) pushBox(wood, w * 0.96, 0.12, 0.14, 0x644c39, x, 0.06, z + rz * d);
      const army = kind === 'supplies';
      crate(x, 0.52, z - d * 0.22, w * 0.94, 0.7, d * 0.5, army ? 0x5d7058 : 0x5c6b80, army ? 0x43523f : 0x434f61);
      crate(x, 0.5, z + d * 0.26, w * 0.9, 0.66, d * 0.44, 0x8a6b4d, 0x66503a);
      crate(x - w * 0.06, 0.87 + (h - 0.89) * 0.5, z - d * 0.16, w * 0.74, h - 0.89, d * 0.48, 0x667759, 0x495640);
      const cy = 0.83 + (h - 0.93) * 0.5;
      pushBevelBox(paint, w * 0.52, h - 0.93, d * 0.36, 0.06, 0xcf642c, x + w * 0.12, cy, z + d * 0.26);
      pushBevelBox(paint, w * 0.54, 0.05, d * 0.38, 0.015, DARK, x + w * 0.12, cy + 0.08, z + d * 0.26);
      for (const s of [-0.6, 0.6]) pushBox(steel, 0.09, 0.12, 0.04, 0xc3c9d2, x + w * 0.12 + s * w * 0.32, cy + 0.07, z + d * 0.26 + d * 0.19);
      pushSnow(parts, w * 0.7, d * 0.44, 0.08, x - w * 0.06, h - 0.05, z - d * 0.16);
      pushSnow(parts, w * 0.46, d * 0.3, 0.05, x + w * 0.12, h - 0.11, z + d * 0.26);
    } else if (kind === 'tank') {
      pushBevelBox(steel, w * 0.92, 0.16, d * 0.96, 0.03, 0x434955, x, 0.08, z);
      const tx = x - 0.16;
      const tz = z - 0.38;
      for (const dz of [-0.47, 0.53]) {
        pushBevelBox(steel, w * 0.62, 0.36, 0.16, 0.025, 0x4a5160, tx, 0.32, tz + dz);
        pushCyl(steel, 0.54, 0.54, 0.09, 26, 0x3a404c, tx, 0.84, tz + dz, QUARTER, 0, 0);
      }
      pushCyl(paint, 0.52, 0.52, 1.5, 26, 0xa9afba, tx, 0.84, tz, QUARTER, 0, 0);
      for (const s of [-1, 1]) pushSculptedSphere(paint, 0.52, 0.52, 0.26, 20, 10, 0x9ca3af, tx, 0.84, tz + s * 0.75, null, null);
      pushCyl(paint, 0.53, 0.53, 0.26, 26, 0xc23f2f, tx, 0.84, tz + 0.03, QUARTER, 0, 0);
      pushCyl(steel, 0.14, 0.14, 0.05, 14, 0x5a6170, tx, 1.35, tz - 0.3);
      pushCyl(steel, 0.05, 0.05, 0.1, 10, 0xc2a03a, tx, 1.35, tz + 0.32);
      pushBeam(steel, v3(tx + 0.3, 0.42, tz - 0.88), v3(x + 0.72, 0.18, tz - 0.88), 0.035, 8, 0x5a6170);
      for (const [dx, colour] of [[-0.42, 0xb8402f], [0.42, 0x46688a]]) {
        pushCyl(paint, 0.34, 0.34, 0.92, 20, colour, x + dx, 0.62, z + 0.96);
        for (const y of [0.18, 0.48, 0.78, 1.07]) pushCyl(paint, 0.355, 0.355, 0.05, 20, colour, x + dx, y, z + 0.96);
        pushCyl(steel, 0.05, 0.05, 0.03, 8, 0x8a919d, x + dx + 0.16, 1.1, z + 0.88);
        pushSnow(parts, 0.5, 0.5, 0.06, x + dx - 0.02, 1.07, z + 0.98);
      }
      pushSnow(parts, 0.62, 0.62, 0.08, tx, 1.31, tz - 0.62, 0, 0, 0);
    } else if (kind === 'transformer') {
      pushBevelBox(concrete, w, 0.26, d, 0.05, 0x7a7c87, x, 0.13, z);
      pushBevelBox(paint, w - 0.5, h - 0.5, d - 0.5, 0.05, 0x5d6f7a, x, 0.24 + (h - 0.5) * 0.5, z);
      for (const s of [-1, 1]) for (let f = -5; f <= 5; f++) {
        if (s < 0 && Math.abs(f) < 2) continue;
        pushBevelBox(paint, 0.05, h - 0.74, 0.2, 0.012, 0x4a5a64, x + f * 0.21, 0.28 + (h - 0.62) * 0.5, z + s * (d * 0.5 - 0.18));
      }
      const face = z - d * 0.5 + 0.13;
      pushBevelBox(paint, 0.6, 0.72, 0.16, 0.03, 0x6b7f8b, x, 0.74, face + 0.04);
      pushBox(paint, 0.34, 0.34, 0.02, 0xe5a828, x, 0.8, face - 0.045, 0, 0, Math.PI * 0.25);
      pushBox(paint, 0.05, 0.2, 0.02, 0x15171d, x, 0.81, face - 0.055, 0, 0, 0.3);
      for (const dx of [-0.72, 0, 0.72]) {
        pushCyl(concrete, 0.07, 0.1, 0.24, 12, 0x9c6f56, x + dx, h - 0.14, z);
        for (const y of [0.2, 0.13, 0.06]) pushCyl(concrete, 0.12, 0.13, 0.03, 14, 0xb98468, x + dx, h - y, z);
        pushCyl(steel, 0.03, 0.03, 0.06, 8, 0xc2a03a, x + dx, h - 0.03, z);
      }
      pushBox(emissive, 0.12, 0.06, 0.03, 0xff8d2c, x + 0.18, 1.02, face - 0.05);
      for (const dx of [-0.36, 0.36]) pushSnow(parts, 0.5, d - 0.56, 0.08, x + dx, h - 0.27, z);
    }
  }

  const lights = new THREE.Mesh(mergeAndDisposeParts(emissive), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  lights.name = 'arenaCoverIndicators';
  scene.add(lights);
}

export function buildStaticContactShadows(scene, shadowQuads) {
  const parts = shadowQuads.map((q) => ({ geo: new THREE.PlaneGeometry(q.w, q.d), color: 0xffffff, matrix: composeMat(q.x, 0.014, q.z, -QUARTER, 0, 0) }));
  const mat = new THREE.MeshBasicMaterial({ map: getContactShadowTexture(), transparent: true, opacity: 0.82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const mesh = new THREE.Mesh(mergeAndDisposeParts(parts), mat);
  mesh.name = 'contactShadows';
  scene.add(mesh);
  return mat;
}

const glsl = (options) => {
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...options });
  material.uniforms = { ...options.uniforms, ...station };
  return material;
};

const BEAM_REACH = 11.6;
const BEAM_SPREAD = 0.36;

// Each cone is drawn from its far wall, and the shader adds up the lit air between there and the eye.
function buildBeams(scene) {
  const parts = FLOODS.map(({ apex, axis }, i) => {
    const geo = new THREE.ConeGeometry(BEAM_REACH * BEAM_SPREAD * 1.02, BEAM_REACH, 28, 1, true).translate(0, -BEAM_REACH / 2, 0);
    const turn = new THREE.Quaternion().setFromUnitVectors(v3(0, -1, 0), axis);
    return { geo: flagged(geo, i, 0), color: 0xffffff, matrix: new THREE.Matrix4().compose(apex, turn, v3(1, 1, 1)) };
  });
  const beams = new THREE.Mesh(mergeAndDisposeParts(parts), glsl({
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform vec3 uApex[4];
      uniform vec3 uAxis[4];
      uniform float uFlood[4];
      varying vec3 vWp;
      varying vec3 vApex;
      varying vec3 vAxis;
      varying float vLevel;
      void main() {
        int i = int(uv.x + 0.5);
        vWp = position;
        vApex = uApex[i];
        vAxis = uAxis[i];
        vLevel = uFlood[i];
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBeamCol;
      uniform float uBeam;
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vApex;
      varying vec3 vAxis;
      varying float vLevel;
      void main() {
        vec3 ray = vWp - cameraPosition;
        float far = length(ray);
        ray /= far;
        vec3 eye = cameraPosition - vApex;
        const float wall = 1.0 / (1.0 + ${(BEAM_SPREAD * BEAM_SPREAD).toFixed(4)});
        float rd = dot(ray, vAxis);
        float ed = dot(eye, vAxis);
        float a = rd * rd - wall;
        float c = ed * ed - dot(eye, eye) * wall;
        // The two walls a ray crosses multiply to c / a, and the far one is this pixel.
        float near = c / (a * far);
        if (abs(a) < 1e-4 || near < 0.0 || near > far) near = 0.0;
        float stride = (far - near) / 8.0;
        float light = 0.0;
        for (int i = 0; i < 8; i++) {
          float t = near + (float(i) + 0.5) * stride;
          vec3 p = cameraPosition + ray * t;
          vec3 from = p - vApex;
          float s = dot(from, vAxis);
          if (s <= 0.0) continue;
          float r2 = max(0.0, dot(from, from) - s * s) / (s * s * ${(BEAM_SPREAD * BEAM_SPREAD).toFixed(4)});
          float core = max(0.0, 1.0 - r2);
          float haze = 0.72 + 0.28 * sin(p.x * 0.9 + uTime * 0.5 + 1.4 * sin(p.y * 1.3 - uTime * 0.36)) * sin(p.z * 1.1 - uTime * 0.31 + p.y * 0.7);
          light += core * core * haze * smoothstep(0.6, 4.2, p.y) * (1.0 - smoothstep(0.55, 1.0, s / ${BEAM_REACH})) * smoothstep(0.6, 5.0, t) / (1.0 + s * s * 0.06);
        }
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        float glow = 1.0 - exp(-light * stride * uBeam * vLevel);
        gl_FragColor = vec4(uBeamCol, max(0.0, glow + grain * 0.004));
      }
    `,
  }));
  beams.name = 'floodlightBeams';
  scene.add(beams);
}

// Glows around lamps. Channel picks what drives each one: the four floods, steady lamps, or a beacon.
function buildHalos(scene) {
  const spots = [
    ...FLOODS.map(({ apex }, i) => [apex.x, apex.y, apex.z, 3.4, 0xffc27a, i]),
    ...[[-9.1, 2.56, -20.5], [16.15, 2.36, -20.0], [-19.74, 3.21, 2]].map((at) => [...at, 1.3, 0xffa850, 4]),
    [LANDMARKS.radioTower.x, 17.72, LANDMARKS.radioTower.z, 3.6, 0xff2a18, 5],
    [LANDMARKS.radioTower.x - 0.52, 10.55, LANDMARKS.radioTower.z + 0.52, 2.8, 0xff2a18, 6],
  ];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = spots.length;
  const tint = new THREE.Color();
  geo.setAttribute('aSpot', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => s.slice(0, 4))), 4));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => [...tint.set(s[4]).toArray(), s[5]])), 4));
  const halos = new THREE.Mesh(geo, glsl({
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec4 aSpot;
      attribute vec4 aTint;
      uniform float uFlood[4];
      uniform vec2 uPulse;
      uniform float uHalo;
      varying vec2 vAt;
      varying vec4 vTint;
      void main() {
        int i = int(aTint.w + 0.5);
        float level = i < 4 ? uFlood[i] : i == 4 ? 0.6 : i == 5 ? uPulse.x : uPulse.y;
        vec4 mv = viewMatrix * vec4(aSpot.xyz, 1.0);
        mv.xyz *= 1.0 - 0.5 / max(2.0, length(mv.xyz));
        mv.xy += position.xy * aSpot.w * (0.75 + 0.25 * level);
        vAt = position.xy;
        vTint = vec4(aTint.rgb, level * uHalo);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec2 vAt;
      varying vec4 vTint;
      void main() {
        float r = length(vAt);
        float fade = max(0.0, 1.0 - r);
        float core = exp(-r * r * 90.0);
        gl_FragColor = vec4(mix(vTint.rgb, vec3(1.0, 0.95, 0.86), core * 0.7), vTint.a * (core + 0.5 * exp(-r * 7.0) * fade + 0.1 * fade * fade));
      }
    `,
  }));
  halos.name = 'lampHalos';
  halos.frustumCulled = false;
  scene.add(halos);
}

// Snow falls in a box that wraps around the camera, placed entirely by the vertex shader.
function buildSnowfall(scene) {
  const count = 4200;
  const rng = createRng(314159);
  const seeds = new Float32Array(count * 3).map(() => rng());
  const extra = new Float32Array(count * 3).map(() => rng());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(extra, 3));
  const uPixels = { value: 450 };
  const snow = new THREE.Points(geo, glsl({
    uniforms: { uPixels },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uSnowfall;
      uniform float uPixels;
      uniform vec2 uWind;
      uniform vec3 uApex[4];
      uniform vec3 uAxis[4];
      uniform float uFlood[4];
      uniform vec3 uSnowCol;
      uniform vec3 uFloodCol;
      varying vec4 vCol;
      void main() {
        const vec3 box = vec3(30.0, 12.0, 30.0);
        float blown = uTime + 1.7 * sin(uTime * 0.29) + 0.6 * sin(uTime * 0.83);
        vec3 p = position * box;
        p.xz += uWind * blown * (0.9 + 0.8 * aSeed.x);
        p.x += sin(uTime * (0.6 + aSeed.y) + aSeed.z * 6.28) * 0.3;
        p.z += cos(uTime * (0.5 + aSeed.z) + aSeed.y * 6.28) * 0.3;
        p.y = mod(p.y - uTime * (0.7 + 0.7 * aSeed.x), box.y);
        p.xz = mod(p.xz - cameraPosition.xz, box.xz) - box.xz * 0.5 + cameraPosition.xz;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float away = length(mv.xyz);
        float size = uPixels * projectionMatrix[1][1] * (0.012 + 0.018 * aSeed.z) * 2.0 / max(0.1, -mv.z);
        gl_PointSize = clamp(size, 1.5, 0.014 * uPixels);
        float seen = smoothstep(1.4, 3.6, away) * (1.0 - smoothstep(11.0, 14.6, away)) * smoothstep(0.0, 0.4, p.y);
        seen *= min(1.0, size * size / 2.25) * step(aSeed.y, uSnowfall);
        float lit = 0.0;
        for (int i = 0; i < 4; i++) {
          vec3 l = p - uApex[i];
          float d2 = dot(l, l);
          lit += uFlood[i] * smoothstep(0.86, 0.97, dot(l, uAxis[i]) * inversesqrt(d2)) / (1.0 + d2 * 0.02);
        }
        vCol = vec4(uSnowCol + uFloodCol * lit * 0.5, seen * (0.62 + 0.38 * min(1.0, lit)));
        gl_Position = projectionMatrix * mv;
        if (seen < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec4 vCol;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vCol.rgb, vCol.a * (1.0 - smoothstep(0.35, 1.0, r)));
        #include <colorspace_fragment>
      }
    `,
  }));
  const size = new THREE.Vector2();
  snow.onBeforeRender = (renderer) => {
    uPixels.value = renderer.getDrawingBufferSize(size).y / 2;
  };
  snow.name = 'snowfall';
  snow.frustumCulled = false;
  scene.add(snow);
}

export function buildAir(scene) {
  buildBeams(scene);
  buildHalos(scene);
  buildSnowfall(scene);
}
