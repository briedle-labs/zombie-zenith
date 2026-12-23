import * as THREE from 'three';
import { createRng } from '../rules.js';
import { composeMat, makeCanvas, mergeAndDisposeParts } from './kit.js';

export const SUN_DIR = new THREE.Vector3(0.365, 0.289, -0.914).normalize();
export const MOON_DIR = new THREE.Vector3(-0.32, 0.25, -0.91).normalize();

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// world.js sets these through the sky material. Every shader here reads the same two values.
const clock = { value: 0 };
const darkness = { value: 0 };

const LATTICE = Uint8Array.from({ length: 256 }, (_, i) => i);
const GRAD_X = new Float32Array(256);
const GRAD_Y = new Float32Array(256);
{
  const rng = createRng(7717);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [LATTICE[i], LATTICE[j]] = [LATTICE[j], LATTICE[i]];
  }
  for (let i = 0; i < 256; i++) {
    GRAD_X[i] = Math.cos((i / 128) * Math.PI) * 1.5;
    GRAD_Y[i] = Math.sin((i / 128) * Math.PI) * 1.5;
  }
}

/** Gradient noise in about -1..1. It repeats every `period` cells, which must be a power of two. */
function noise(x, y, period = 256) {
  const wrap = period - 1;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const i = k & 1;
    const j = k >> 1;
    const g = LATTICE[(LATTICE[(xi + i) & wrap] + ((yi + j) & wrap)) & 255];
    sum += (GRAD_X[g] * (fx - i) + GRAD_Y[g] * (fy - j)) * (i ? u : 1 - u) * (j ? v : 1 - v);
  }
  return sum;
}

function fbm(x, y, octaves, period) {
  let sum = 0;
  let amp = 0.5;
  for (let o = 0; o < octaves; o++) {
    sum += noise(x, y, period) * amp;
    x *= 2;
    y *= 2;
    period *= 2;
    amp *= 0.5;
  }
  return sum;
}

/** Sharp crests, with finer crags only where the coarse shape is already high. */
function ridged(x, y, octaves) {
  let sum = 0;
  let total = 0;
  let amp = 1;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.min(1, Math.abs(noise(x, y)) * 1.35);
    const crest = (o ? n * n : n) * weight;
    sum += crest * amp;
    total += amp;
    weight = clamp(crest * 1.7, 0, 1);
    amp *= 0.5;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
  }
  return sum / total;
}

/** One tiling texture feeds every shader here: r soft clouds, g thin wisps, b fine grain. */
function createNoiseTexture() {
  const size = 256;
  const data = new Uint16Array(size * size * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = i / size;
      const y = j / size;
      const at = (j * size + i) * 4;
      data[at] = half(0.5 + 0.62 * fbm(x * 4, y * 4, 5, 4));
      data[at + 1] = half(1 - Math.min(1, Math.abs(fbm(x * 4 + 0.37, y * 4 + 0.71, 4, 4)) * 2.4));
      data[at + 2] = half(0.5 + 0.7 * fbm(x * 8 + 0.13, y * 8 + 0.59, 4, 8));
      data[at + 3] = half(1);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
const noiseTex = { value: createNoiseTexture() };

const SKY_UNIFORMS = {
  uNoise: noiseTex,
  uSunDir: { value: SUN_DIR },
  uMoonDir: { value: MOON_DIR },
  uTime: clock,
  uDarkness: darkness,
};

const SKY_GLSL = `
  uniform sampler2D uNoise;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform float uTime;
  uniform float uDarkness;

  vec4 tile(vec2 p) { return textureLod(uNoise, p, 0.0); }

  vec3 risenMoon() {
    return normalize(uMoonDir - vec3(0.0, 0.24 * (1.0 - smoothstep(0.35, 0.95, uDarkness)), 0.0));
  }

  float cloudDepth(vec2 p) {
    vec2 drift = vec2(uTime * 0.0007, uTime * 0.0003);
    float body = tile(p * vec2(0.085, 0.13) + drift).r;
    float wisp = tile(p * vec2(0.24, 0.42) + body * 0.10 - drift * 1.6).r;
    return body * 0.70 + wisp * 0.42;
  }
  vec2 cloudPlane(vec3 dir) { return dir.xz / (max(dir.y, 0.0) + 0.2); }
  float cloudShape(float depth, float y) {
    return smoothstep(0.55, 0.80, depth) * smoothstep(0.03, 0.17, y) * (1.0 - smoothstep(0.30, 0.80, y));
  }
`;

const DITHER_GLSL = `
  // 8-bit screens show steps in a slow gradient. Noise of one step hides them, sized for sRGB output.
  vec3 dither(vec3 c) {
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    return max(c + (n - 0.5) * 0.0088 * pow(max(c, vec3(0.0008)), vec3(0.55)), 0.0);
  }
`;

// The sky turns with the camera and never moves with it, so it sits behind everything at any distance.
const SKY_VERTEX = `
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.999999;
`;

const GALAXY_POLE = new THREE.Vector3(0.62, 0.42, -0.66).normalize();

function buildStars(scene) {
  const rng = createRng(31337);
  const count = 4200;
  const pos = new Float32Array(count * 3);
  const look = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const inBand = i % 5 < 2;
    do {
      v.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    } while (v.lengthSq() > 1 || v.lengthSq() < 0.01 || v.y < 0.02);
    v.normalize();
    if (inBand) v.addScaledVector(GALAXY_POLE, -v.dot(GALAXY_POLE) * (0.72 + rng() * 0.28)).normalize();
    v.toArray(pos, i * 3);
    look[i * 3] = inBand ? Math.pow(rng(), 6) * 0.7 : Math.pow(rng(), 4.2);
    look[i * 3 + 1] = rng();
    look[i * 3 + 2] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aLook', new THREE.BufferAttribute(look, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...SKY_UNIFORMS, uPixel: { value: 1 } },
    vertexShader: `
      ${SKY_GLSL}
      uniform float uPixel;
      attribute vec3 aLook;
      varying vec3 vColor;
      void main() {
        ${SKY_VERTEX}
        vec3 dir = position;
        float mag = aLook.x;
        float dusk = smoothstep(0.34, 0.86, dir.y) * smoothstep(0.02, 0.35, mag) * 0.8;
        dusk *= 1.0 - smoothstep(0.35, 0.9, dot(dir, uSunDir));
        float seen = mix(dusk, smoothstep(0.02, 0.26, dir.y), smoothstep(0.0, 0.85, uDarkness));
        seen *= 1.0 - 0.9 * cloudShape(cloudDepth(cloudPlane(dir)), dir.y);
        seen *= smoothstep(0.034, 0.12, distance(dir, risenMoon()) + 0.09 * (1.0 - smoothstep(0.3, 0.6, uDarkness)));
        float twinkle = 1.0 + (0.12 + 0.16 * (1.0 - dir.y)) * sin(uTime * (1.3 + 2.4 * aLook.z) + aLook.z * 97.0);
        vec3 tint = mix(vec3(0.70, 0.82, 1.0), vec3(1.0, 0.97, 0.92), smoothstep(0.1, 0.6, aLook.y));
        tint = mix(tint, vec3(1.0, 0.74, 0.50), smoothstep(0.78, 1.0, aLook.y));
        vColor = tint * (0.32 + 1.35 * mag) * seen * twinkle;
        gl_PointSize = (3.5 + 2.7 * mag) * uPixel;
        if (seen < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * exp(-d * d * 4.4) * (1.0 - smoothstep(0.8, 1.0, d)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const stars = new THREE.Points(geo, mat);
  stars.name = 'stars';
  stars.frustumCulled = false;
  stars.renderOrder = -1;
  stars.raycast = () => {};
  const viewport = new THREE.Vector4();
  stars.onBeforeRender = (renderer) => {
    mat.uniforms.uPixel.value = Math.max(1, renderer.getCurrentViewport(viewport).w / 1080);
  };
  scene.add(stars);
}

export function buildSkyAndSun(scene) {
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...SKY_UNIFORMS, uGalaxyPole: { value: GALAXY_POLE } },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        ${SKY_VERTEX}
      }
    `,
    fragmentShader: `
      ${SKY_GLSL}
      ${DITHER_GLSL}
      uniform vec3 uGalaxyPole;
      varying vec3 vDir;

      // One hanging sheet of light: sharp along its lower edge, fading upward in uneven rays.
      vec3 curtain(float turn, float y, float base, float seed) {
        float sway = tile(vec2(turn + seed, seed * 3.1 + uTime * 0.0016)).r;
        float fold = tile(vec2(turn * 3.0 - uTime * 0.0012, seed + uTime * 0.0022)).r;
        float ray = tile(vec2(turn * 9.0 + fold * 0.7 + uTime * 0.0015, seed * 5.0 + uTime * 0.0026)).b;
        float d = y - (base + (sway - 0.5) * 0.62 + (fold - 0.5) * 0.22);
        float body = smoothstep(-0.03, 0.018, d) * exp(-max(d, 0.0) * mix(11.0, 3.6, ray));
        float patchy = smoothstep(0.30, 0.62, tile(vec2(turn * 2.0 + seed * 2.0, seed + uTime * 0.001)).r);
        vec3 hue = mix(vec3(0.10, 0.86, 0.50), vec3(0.10, 0.48, 0.72), smoothstep(0.02, 0.20, d));
        hue = mix(hue, vec3(0.42, 0.20, 0.74), smoothstep(0.14, 0.42, d));
        return hue * body * (0.22 + 1.5 * ray * ray) * (0.25 + 0.75 * patchy);
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, 0.0, 1.0);
        float night = clamp(uDarkness, 0.0, 1.0);
        float skyD = night * (1.6 - 0.6 * night);
        float sunVis = 1.0 - smoothstep(0.0, 0.78, night);
        vec3 sunDir = normalize(uSunDir - vec3(0.0, 0.34 * night, 0.0));

        vec3 colZenith  = mix(vec3(0.018, 0.022, 0.095), vec3(0.0030, 0.0080, 0.0290), skyD);
        vec3 colMidHigh = mix(vec3(0.088, 0.052, 0.195), vec3(0.0075, 0.0230, 0.0680), skyD);
        vec3 colRose    = mix(vec3(0.390, 0.118, 0.215), vec3(0.0190, 0.0580, 0.1300), skyD);
        vec3 colPeach   = mix(vec3(0.950, 0.345, 0.145), vec3(0.0420, 0.1120, 0.1950), skyD);
        vec3 colGold    = vec3(1.180, 0.680, 0.260);

        vec3 sky = mix(colPeach, colRose, smoothstep(0.02, 0.24, h));
        sky = mix(sky, colMidHigh, smoothstep(0.20, 0.52, h));
        sky = mix(sky, colZenith, smoothstep(0.48, 0.92, h));

        float sunDot = max(dot(dir, sunDir), 0.0);
        float horizonGlow = exp(-abs(dir.y) * 8.5);
        float sunAzimuth = pow(max(dot(normalize(dir.xz), normalize(sunDir.xz)), 0.0), 2.1);
        sky += colGold * horizonGlow * (0.30 + 0.68 * sunAzimuth) * sunVis;
        sky += vec3(0.020, 0.052, 0.100) * horizonGlow * night;

        vec3 moonDir = risenMoon();
        float moonAway = distance(dir, moonDir);
        float moonVis = smoothstep(0.30, 0.90, night);

        if (night > 0.02) {
          float off = dot(dir, uGalaxyPole);
          vec3 along = normalize(cross(uGalaxyPole, vec3(0.0, 1.0, 0.0)));
          vec2 g = vec2(dot(dir, along), off);
          float dust = tile(g * vec2(0.55, 1.1) + 0.21).g;
          float glow = tile(g * vec2(0.35, 0.8) + 0.63).r;
          float band = exp(-off * off * 42.0) * smoothstep(0.22, 0.85, glow) * 1.25;
          float lane = smoothstep(0.55, 0.95, dust) * exp(-off * off * 120.0);
          vec3 milk = mix(vec3(0.028, 0.044, 0.090), vec3(0.105, 0.088, 0.112), exp(-off * off * 90.0) * glow);
          sky += milk * band * (1.0 - 0.75 * lane) * smoothstep(0.02, 0.40, dir.y) * smoothstep(0.35, 1.0, night);

          float turn = atan(dir.x, -dir.z) * 0.15915494;
          float north = 0.16 + 0.84 * smoothstep(-0.35, 0.65, -dir.z);
          float open = smoothstep(0.06, 0.16, dir.y) * (1.0 - smoothstep(0.70, 0.95, dir.y));
          vec3 aurora = curtain(turn, dir.y, 0.27, 0.17) + curtain(turn, dir.y, 0.44, 0.61) * 0.62;
          sky += aurora * north * open * smoothstep(0.20, 0.95, night) * 0.40;

          sky += (vec3(0.16, 0.23, 0.34) * exp(-moonAway * 7.0) + vec3(0.30, 0.38, 0.48) * exp(-moonAway * 26.0)) * moonVis * 0.55;
        }

        if (sunVis > 0.001) {
          sky += vec3(1.08, 0.48, 0.18) * pow(sunDot, 6.5) * 0.40 * sunVis;
          sky += vec3(1.30, 0.76, 0.34) * pow(sunDot, 70.0) * 0.62 * sunVis;
          sky += vec3(1.40, 0.95, 0.50) * pow(sunDot, 900.0) * 0.55 * sunVis;
        }

        vec2 plane = cloudPlane(dir);
        float depth = cloudDepth(plane);
        float cloud = cloudShape(depth, dir.y);
        if (cloud > 0.002) {
          vec2 toLight = normalize(mix(sunDir.xz, moonDir.xz, skyD));
          float edge = clamp((depth - cloudDepth(plane + toLight * 0.42)) * 3.4 + 0.42, 0.0, 1.0);
          float nearSun = pow(sunDot, 2.4);
          float nearMoon = exp(-moonAway * 3.4) * moonVis;
          vec3 shade = mix(vec3(0.150, 0.066, 0.190), vec3(0.0090, 0.0210, 0.0500), skyD);
          shade = mix(shade, vec3(0.42, 0.15, 0.17) * sunVis + shade * (1.0 - sunVis), nearSun);
          vec3 lit = mix(mix(vec3(0.72, 0.24, 0.28), vec3(1.42, 0.80, 0.40), nearSun), vec3(0.040, 0.085, 0.150) + vec3(0.26, 0.33, 0.42) * nearMoon, skyD);
          sky = mix(sky, mix(shade, lit, edge), cloud * mix(0.74, 0.55, night));
        }

        sky = mix(sky, vec3(1.75, 1.42, 0.92), smoothstep(0.99905, 0.99935, sunDot) * sunVis * (1.0 - 0.35 * cloud));

        if (night > 0.3 && moonAway < 0.05) {
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
          vec2 m = vec2(dot(dir, side), dot(dir, cross(moonDir, side))) / 0.036;
          float r2 = dot(m, m);
          float edge = fwidth(m.x) + fwidth(m.y);
          float disc = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, sqrt(r2));
          vec3 ball = vec3(m, sqrt(max(1.0 - r2, 0.0)));
          float lit = smoothstep(-0.10, 0.42, dot(ball, normalize(vec3(-0.62, 0.30, 0.66))));
          float seas = smoothstep(0.44, 0.62, tile(m * 0.085 + vec2(0.31, 0.64)).r);
          vec3 face = mix(vec3(0.80, 0.84, 0.90), vec3(0.36, 0.43, 0.55), seas) * (0.74 + 0.44 * tile(m * 0.2).b);
          sky = mix(sky, mix(sky, face, lit), disc * moonVis * (1.0 - 0.6 * cloud));
        }

        gl_FragColor = vec4(dither(sky), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(340, 32, 20), skyMat);
  skyMesh.name = 'skyDome';
  skyMesh.frustumCulled = false;
  // Last of the solid things, so the graphics card skips the sky that scenery covers.
  skyMesh.renderOrder = 2;
  skyMesh.raycast = () => {};
  scene.add(skyMesh);
  buildStars(scene);

  const mistGeo = new THREE.CylinderGeometry(79, 79, 22, 48, 1, true);
  mistGeo.translate(0, 9, 0);
  const mistMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: SKY_UNIFORMS,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldDir;
      void main() {
        vUv = uv;
        vWorldDir = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      ${SKY_GLSL}
      varying vec2 vUv;
      varying vec3 vWorldDir;
      void main() {
        float night = clamp(uDarkness, 0.0, 1.0);
        float mistD = night * (1.6 - 0.6 * night);
        float sunAlign = pow(max(dot(normalize(vWorldDir.xz), normalize(uSunDir.xz)), 0.0), 3.0);
        float moonAlign = pow(max(dot(normalize(vWorldDir.xz), normalize(uMoonDir.xz)), 0.0), 6.0) * mistD;
        float bank = tile(vec2(vUv.x * 3.0 + uTime * 0.0012, 0.13 + vUv.y * 0.10)).r;
        float wisp = tile(vec2(vUv.x * 9.0 - uTime * 0.0021, 0.57 + vUv.y * 0.32)).r;
        float top = 0.30 + 0.75 * (bank - 0.3) + 0.35 * (wisp - 0.5);
        float body = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(top * 0.35, top + 0.22, vUv.y));
        vec3 cool = mix(vec3(0.34, 0.20, 0.36), vec3(0.022, 0.056, 0.118), mistD);
        vec3 warm = mix(vec3(0.98, 0.48, 0.28), vec3(0.030, 0.070, 0.135), mistD);
        vec3 col = mix(cool, warm, sunAlign) + vec3(0.050, 0.070, 0.095) * moonAlign;
        gl_FragColor = vec4(col, body * mix(0.40 + 0.16 * sunAlign, 0.50, night));
        #include <colorspace_fragment>
      }
    `,
  });
  const mistMesh = new THREE.Mesh(mistGeo, mistMat);
  mistMesh.name = 'alpineValleyMist';
  mistMesh.raycast = () => {};
  scene.add(mistMesh);

  return { skyMat, mistMat };
}

// Where the ranges dip and rise: compass angle from north, width, then a share of height for near, mid and far.
// The two passes keep the setting sun and the risen moon in view. The horn stands between them.
const SKYLINE = [
  [0.38, 0.17, -0.66, -0.60, -0.52],
  [-0.338, 0.15, -0.66, -0.60, -0.50],
  [0.02, 0.10, -0.25, 0.10, 0.42],
  [0.84, 0.21, 0.62, 0.42, 0.20],
  [-0.84, 0.23, 0.55, 0.34, 0.20],
  [1.50, 0.24, -0.30, 0.10, 0.34],
  [2.15, 0.20, 0.30, 0.28, 0.10],
  [2.75, 0.18, -0.35, -0.05, 0.40],
  [-2.80, 0.24, 0.12, 0.34, 0.10],
  [-2.15, 0.20, -0.32, 0.05, 0.36],
  [-1.55, 0.20, 0.10, 0.25, 0.15],
];

const RANGES = [
  { name: 'mountainsNear', inner: 68, outer: 128, crest: 41, foot: -7, grain: 46, segs: 430, rings: 26, haze: 0.06, detail: 1 },
  { name: 'mountainsMid', inner: 128, outer: 208, crest: 80, foot: -10, grain: 74, segs: 380, rings: 20, haze: 0.30, detail: 0.62 },
  { name: 'mountainsFar', inner: 214, outer: 304, crest: 112, foot: -14, grain: 96, segs: 340, rings: 15, haze: 0.58, detail: 0.42 },
];

function rangeHeight(l, x, z) {
  const { inner, outer, crest, foot, grain } = RANGES[l];
  const u = clamp((Math.hypot(x, z) - inner) / (outer - inner), 0, 1);
  const az = Math.atan2(x, -z);
  let rise = 1;
  for (const [at, width, ...share] of SKYLINE) {
    const off = Math.atan2(Math.sin(az - at), Math.cos(az - at)) / width;
    rise += share[l] * Math.exp(-off * off);
  }
  const wx = x + noise(x / grain + 3.1, z / grain + l * 11) * grain * 0.3;
  const wz = z + noise(x / grain + 7.7, z / grain - l * 7) * grain * 0.3;
  const crag = ridged(wx / grain + l * 5.3, wz / grain + l * 2.9, 4);
  const peak = 0.86 + 0.42 * noise(x / (grain * 1.7) + 21, z / (grain * 1.7) - l * 9);
  const climb = u < 0.74 ? Math.pow(u / 0.74, 1.1) : 1 - ((u - 0.74) / 0.26) * 0.4;
  return foot + crest * rise * peak * climb * (0.36 + 0.92 * crag);
}

export function buildMountains(scene) {
  const rng = createRng(40819);
  return RANGES.map((range, l) => {
    const { segs, rings, inner, outer } = range;
    const count = segs * rings;
    const pos = new Float32Array(count * 3);
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const theta = ((s + (rng() - 0.5) * 0.75) / segs) * Math.PI * 2;
        const rad = lerp(inner, outer, clamp((r + (rng() - 0.5) * 0.7) / (rings - 1), 0, 1));
        const x = Math.cos(theta) * rad;
        const z = Math.sin(theta) * rad;
        pos.set([x, rangeHeight(l, x, z), z], (r * segs + s) * 3);
      }
    }

    // x: how far a point stands out from its neighbours. y: how close it is to the skyline seen from the yard.
    const form = new Float32Array(count * 2);
    const slope = new Float32Array(count);
    for (let i = 0; i < count; i++) slope[i] = pos[i * 3 + 1] / Math.hypot(pos[i * 3], pos[i * 3 + 2]);
    for (let s = 0; s < segs; s++) {
      let top = -1;
      for (let r = 0; r < rings; r++) top = Math.max(top, slope[r * segs + s]);
      for (let r = 0; r < rings; r++) {
        const i = r * segs + s;
        const beside = (d) => pos[(r * segs + ((s + d + segs) % segs)) * 3 + 1];
        const out = pos[(Math.min(r + 1, rings - 1) * segs + s) * 3 + 1];
        const near = pos[(Math.max(r - 1, 0) * segs + s) * 3 + 1];
        const y = pos[i * 3 + 1];
        form[i * 2] = clamp((y - (beside(-2) + beside(2) + beside(-1) + beside(1) + out + near) / 6) / (range.crest * 0.05), -1, 1);
        form[i * 2 + 1] = smoothstep(slope[i], top - 0.055, top);
      }
    }

    // Split each cell along its flatter diagonal so triangles follow the ridges. Skip faces the yard never sees.
    const index = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const face = (i, j, k) => {
      a.fromArray(pos, i * 3);
      b.fromArray(pos, j * 3).sub(a);
      c.fromArray(pos, k * 3).sub(a);
      b.cross(c).normalize();
      if (b.dot(a.normalize()) < 0.35) index.push(i, j, k);
    };
    for (let r = 0; r < rings - 1; r++) {
      for (let s = 0; s < segs; s++) {
        const near0 = r * segs + s;
        const near1 = r * segs + ((s + 1) % segs);
        const far0 = near0 + segs;
        const far1 = near1 + segs;
        const y = (i) => pos[i * 3 + 1];
        if (Math.abs(y(near0) - y(far1)) < Math.abs(y(near1) - y(far0))) {
          face(near0, near1, far1);
          face(near0, far1, far0);
        } else {
          face(near0, near1, far0);
          face(near1, far1, far0);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aForm', new THREE.BufferAttribute(form, 2));
    geo.setIndex(index);

    const tint = new THREE.Color(1, 1, 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...SKY_UNIFORMS,
        uTint: { value: tint },
        uRange: { value: new THREE.Vector4(range.foot, range.crest, (inner + outer) / 2, range.haze) },
        uDetail: { value: range.detail },
      },
      vertexShader: `
        attribute vec2 aForm;
        varying vec3 vPos;
        varying vec2 vForm;
        void main() {
          vPos = position;
          vForm = aForm;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        ${SKY_GLSL}
        ${DITHER_GLSL}
        uniform vec3 uTint;
        uniform vec4 uRange;
        uniform float uDetail;
        varying vec3 vPos;
        varying vec2 vForm;
        void main() {
          float night = clamp(uDarkness * (1.6 - 0.6 * uDarkness), 0.0, 1.0);
          vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
          vec2 away = normalize(vPos.xz);
          float toSun = pow(max(dot(away, normalize(uSunDir.xz)), 0.0), 5.0);
          float toMoon = pow(max(dot(away, normalize(uMoonDir.xz)), 0.0), 7.0);

          // Rock beds dip to one side. Snow settles on whatever is flat, high or sheltered.
          vec2 q = vec2(abs(n.x) > abs(n.z) ? vPos.z : vPos.x, vPos.y);
          q.y += q.x * 0.16;
          float bed = texture2D(uNoise, q * vec2(0.016, 0.050) * uDetail).r;
          float grain = texture2D(uNoise, q * 0.045 * uDetail).b;
          float high = (vPos.y - uRange.x) / uRange.y;
          float hold = n.y * 1.35 + (bed - 0.5) * 0.85 + (grain - 0.5) * 0.55 + (high - 0.5) * 0.50 - vForm.x * 0.10;
          float snow = smoothstep(0.755, 0.825, hold);
          vec3 rock = mix(vec3(0.070, 0.062, 0.098), vec3(0.205, 0.165, 0.215), clamp(bed * 0.7 + grain * 0.7 - 0.2 + vForm.x * 0.2, 0.0, 1.0));
          vec3 albedo = mix(rock, vec3(0.80, 0.82, 0.90), snow);
          float open = 0.72 + 0.28 * smoothstep(-0.7, 0.5, vForm.x);

          // The light comes from the gap where the sun or moon stands, so the slopes around it catch it side on.
          float day = 1.0 - night;
          // Slopes opposite it get the light from further round, or they would look flat.
          vec3 sunLamp = uSunDir * 1.15 + vec3(1.2 * smoothstep(0.3, -0.7, dot(away, normalize(uSunDir.xz))), 0.0, 0.0);
          vec3 moonLamp = uMoonDir * 1.15 - vec3(1.2 * smoothstep(0.3, -0.7, dot(away, normalize(uMoonDir.xz))), 0.0, 0.0);
          float sunKey = smoothstep(0.08, 0.80, dot(n, normalize(sunLamp * uRange.z - vPos)));
          float moonKey = smoothstep(0.08, 0.80, dot(n, normalize(moonLamp * uRange.z - vPos)));
          float sky = 0.55 + 0.45 * n.y;
          vec3 light = mix(vec3(0.25, 0.23, 0.58), vec3(0.80, 0.78, 0.76), night) * uTint * sky;
          light += vec3(0.17, 0.07, 0.13) * max(dot(n.xz, -normalize(uSunDir.xz)), 0.0) * day;
          light += vec3(1.62, 0.76, 0.40) * sunKey * day;
          light += vec3(0.105, 0.185, 0.320) * moonKey * night;
          vec3 col = albedo * light * open;
          float rim = vForm.y * vForm.y * (0.35 + 0.65 * snow);
          col += (vec3(1.50, 0.68, 0.30) * (0.10 + toSun) * day + vec3(0.130, 0.190, 0.270) * (0.12 + toMoon) * night) * rim;

          vec3 haze = mix(mix(vec3(0.47, 0.20, 0.31), vec3(1.10, 0.55, 0.28), toSun), vec3(0.014, 0.043, 0.098) + vec3(0.045, 0.066, 0.092) * toMoon, night);
          float low = exp(-max(vPos.y - uRange.x, 0.0) / (uRange.y * 0.26));
          col = mix(col, haze, clamp(uRange.w + low * 0.48 + toSun * 0.08, 0.0, 0.94));
          gl_FragColor = vec4(dither(col), 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    mat.color = tint;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = range.name;
    mesh.renderOrder = 1;
    mesh.raycast = () => {};
    scene.add(mesh);
    return mat;
  });
}

export const LANDMARKS = {
  radioTower: { x: 6, z: -19, r: 8.2 },
  relayCabin: { x: -9.5, z: -23.5, r: 8.6 },
  generatorShed: { x: 16.5, z: -22.5, r: 6.8 },
  guardhouse: { x: 21.8, z: -12.0, r: 6.6 },
  garage: { x: -23.5, z: 2.0, r: 7.6 },
  southTrailer: { x: -11.5, z: 23.5, r: 7.0 },
  southShed: { x: 12.5, z: 23.5, r: 7.0 },
  guyAnchor: { x: 6, z: -29.5, r: 4.5 },
};
const BUILT = Object.values(LANDMARKS);

function terrainHeight(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge < 20.4) return -0.05;
  const hills =
    Math.sin(x * 0.048 + 0.6) * Math.cos(z * 0.052 - 0.3) * 3.4 +
    Math.sin(x * 0.11 - z * 0.09) * 1.45 +
    Math.max(0, (Math.hypot(x, z) - 55) * 0.11);
  let open = smoothstep(edge, 20.4, 23.5);
  for (const b of BUILT) open = Math.min(open, smoothstep(Math.hypot(x - b.x, z - b.z), b.r * 0.78, b.r * 1.2));
  // Wind piles the snow into long banks.
  const bank = 1 - Math.hypot(noise(x * 0.052 + z * 0.03, z * 0.12 - x * 0.055), 0.16);
  const ripple = noise(x * 0.10 + z * 0.06 + 40, z * 0.21 - x * 0.10);
  return -0.04 + smoothstep(edge, 26, 46) * hills + open * (bank * bank * 1.35 + ripple * 0.12 - 0.28);
}

let _forest = null;
/** Where every tree stands. The terrain needs this too, for the shadows on the snow. */
function plantForest() {
  if (_forest) return _forest;
  const rng = createRng(88421);
  _forest = [];
  for (let attempt = 0; attempt < 4200 && _forest.length < 330; attempt++) {
    const angle = rng() * Math.PI * 2;
    const dist = 23 + Math.pow(rng(), 0.72) * 54;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const chance = rng();
    const size = rng();
    if (Math.abs(x) < 22.4 && Math.abs(z) < 22.4) continue;
    if (chance > 0.30 + noise(x / 17 + 5, z / 17) * 0.95 + (dist - 24) / 60) continue;
    if (BUILT.some((b) => Math.hypot(x - b.x, z - b.z) < b.r)) continue;
    const inPass = [SUN_DIR, MOON_DIR].some((d) => x * d.x + z * d.z > 0 && Math.abs(x * d.z - z * d.x) < 8);
    if (inPass && dist < 52) continue;
    const scale = (0.42 + 1.05 * Math.pow(size, 0.75)) * (inPass ? 0.75 : 1);
    if (_forest.some((t) => Math.hypot(x - t.x, z - t.z) < 1.5 + 1.15 * (t.scale + scale))) continue;
    _forest.push({ x, z, y: terrainHeight(x, z) - 0.15, scale, dist, slim: rng() < 0.45, rng: rng() });
  }
  return _forest;
}

const SHADE_SPAN = 150;
/** Long tree shadows on the snow: red for the sun, green for the moon, blue for the hollow under each tree. */
function createShadeTexture(rocks) {
  const size = 1024;
  const canvas = makeCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const scale = size / SHADE_SPAN;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.setTransform(scale, 0, 0, scale, size / 2, size / 2);
  ctx.globalCompositeOperation = 'lighten';
  const cast = (x, z, height, width, dir, rgb, teeth) => {
    const flat = Math.hypot(dir.x, dir.z);
    const dx = -dir.x / flat;
    const dz = -dir.z / flat;
    const len = (height * flat) / dir.y;
    const fade = ctx.createLinearGradient(x, z, x + dx * len, z + dz * len);
    fade.addColorStop(0, `rgba(${rgb},0.95)`);
    fade.addColorStop(0.5, `rgba(${rgb},0.7)`);
    fade.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = fade;
    ctx.beginPath();
    const point = (along, side) => ctx.lineTo(x + dx * along * len - dz * side, z + dz * along * len + dx * side);
    for (let i = 0; i <= teeth; i++) {
      point(0.06 + (i / teeth) * 0.94, width * (1 - i / teeth));
      point(0.06 + ((i + 0.7) / teeth) * 0.94, width * (1 - i / teeth) * 0.55);
    }
    for (let i = teeth; i >= 0; i--) {
      point(0.06 + ((i + 0.7) / teeth) * 0.94, -width * (1 - i / teeth) * 0.55);
      point(0.06 + (i / teeth) * 0.94, -width * (1 - i / teeth));
    }
    ctx.fill();
  };
  const hollow = (x, z, r, strength) => {
    const g = ctx.createRadialGradient(x, z, 0, x, z, r);
    g.addColorStop(0, `rgba(0,0,255,${strength})`);
    g.addColorStop(1, 'rgba(0,0,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, z - r, r * 2, r * 2);
  };
  for (const t of plantForest()) {
    const wide = (t.slim ? 1.5 : 2.1) * t.scale;
    cast(t.x, t.z, 9.4 * t.scale, wide, SUN_DIR, '255,0,0', 6);
    cast(t.x, t.z, 9.4 * t.scale, wide, MOON_DIR, '0,255,0', 6);
    hollow(t.x, t.z, wide * 1.7, 0.85);
  }
  for (const r of rocks) {
    cast(r.x, r.z, r.size * 0.8, r.size, SUN_DIR, '255,0,0', 2);
    cast(r.x, r.z, r.size * 0.8, r.size, MOON_DIR, '0,255,0', 2);
    hollow(r.x, r.z, r.size * 1.7, 0.7);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'copy';
  ctx.filter = 'blur(1.6px)';
  ctx.drawImage(canvas, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

/** A boulder with flat faces. Snow sits on the ones that look up. */
function boulderGeometry(seed) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(0.86 + 0.34 * noise(v.x * 1.3 + seed * 7.3, v.y * 1.1 + v.z * 1.7 + seed * 3.1));
    pos.setXYZ(i, v.x, Math.max(v.y, -0.45), v.z);
  }
  geo.computeVertexNormals();
  const normal = geo.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    if (normal.getY(i) > 0.52) c.set(0xd9deee);
    else c.set(0x6a6678).multiplyScalar(0.72 + 0.4 * noise(Math.floor(i / 3) * 0.37 + seed, 0.5) + 0.2 * normal.getY(i));
    c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function buildTerrain(scene) {
  const rng = createRng(55211);
  const rocks = [];
  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * Math.PI * 2 + (rng() - 0.5) * 0.2;
    const radius = 25 + rng() * 40;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const size = 0.45 + Math.pow(rng(), 2.2) * 2.2;
    const turn = rng() * Math.PI * 2;
    const squash = 0.62 + rng() * 0.4;
    if (Math.abs(x) < 23.5 && Math.abs(z) < 23.5) continue;
    if (BUILT.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + 0.5)) continue;
    if (plantForest().some((t) => Math.hypot(x - t.x, z - t.z) < size + 0.6)) continue;
    rocks.push({ x, z, size, turn, squash });
  }

  // Close rows of points where the player can see the snow, wide ones under the mountains, none under the yard.
  const half = [19.9];
  while (half.at(-1) < 145) half.push(half.at(-1) + (half.at(-1) < 47 ? 1.35 : half.at(-1) < 74 ? 2.6 : 9));
  const axis = [...half.map((v) => -v).reverse(), -12, 0, 12, ...half];
  const n = axis.length;
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const cHollow = new THREE.Color(0x8f9cc6);
  const cSnow = new THREE.Color(0xd6d9e8);
  const cCrest = new THREE.Color(0xf0eef4);
  const c = new THREE.Color();
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = axis[i];
      const z = axis[j];
      const at = (j * n + i) * 3;
      const y = terrainHeight(x, z);
      pos.set([x, y, z], at);
      const around = (terrainHeight(x - 1.6, z) + terrainHeight(x + 1.6, z) + terrainHeight(x, z - 1.6) + terrainHeight(x, z + 1.6)) / 4;
      const proud = Math.max(Math.abs(x), Math.abs(z)) < 22 ? 0 : clamp((y - around) * 5, -1, 1);
      c.copy(cSnow).lerp(proud < 0 ? cHollow : cCrest, Math.abs(proud));
      c.toArray(col, at);
    }
  }
  const index = [];
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      if (Math.max(Math.abs(axis[i] + axis[i + 1]), Math.abs(axis[j] + axis[j + 1])) < 39) continue;
      const a = j * n + i;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  terrainGeo.setIndex(index);
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.02 });
  const shade = createShadeTexture(rocks);
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uShade = { value: shade };
    shader.uniforms.uNoise = noiseTex;
    shader.uniforms.uDarkness = darkness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uShade;
        uniform sampler2D uNoise;
        uniform float uDarkness;
        varying vec2 vGround;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 shade = texture2D(uShade, vec2(0.5 + vGround.x / ${SHADE_SPAN}.0, 0.5 - vGround.y / ${SHADE_SPAN}.0)).rgb;
        float dim = mix(shade.r, shade.g, smoothstep(0.3, 0.8, uDarkness));
        dim *= smoothstep(20.0, 23.0, max(abs(vGround.x), abs(vGround.y)));
        float crust = texture2D(uNoise, vec2(vGround.x + vGround.y * 0.6, vGround.y - vGround.x * 0.6) * vec2(0.028, 0.10)).r;
        float grain = texture2D(uNoise, vGround * 0.11).b;
        diffuseColor.rgb *= 0.80 + 0.30 * crust + 0.12 * grain;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.36, 0.43, 0.78), dim * 0.88);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.48, 0.66), shade.b * 0.8);`);
  };
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = 'exteriorTerrain';
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  const rockGeo = mergeAndDisposeParts(rocks.map(({ x, z, size, turn, squash }, i) => ({
    geo: boulderGeometry(i),
    matrix: composeMat(x, terrainHeight(x, z) + size * squash * 0.18, z, 0, turn, 0, size * 1.15, size * squash, size),
  })));
  const rockMesh = new THREE.Mesh(
    rockGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.04, flatShading: true })
  );
  rockMesh.name = 'alpineBoulders';
  rockMesh.receiveShadow = true;
  scene.add(rockMesh);
}

/** A spruce built from single drooping boughs. `fine` gives each one a notched edge for trees near the fence. */
function spruceGeometry({ seed, height, reach, boughs, fine }) {
  const rng = createRng(seed);
  const pos = [];
  const col = [];
  const under = new THREE.Color(0x173330);
  const inner = new THREE.Color(0x17332e);
  const tip = new THREE.Color(0x3a6655);
  const snow = new THREE.Color(0xe4eaf6);
  const snowEdge = new THREE.Color(0xb4c3dd);
  const bark = new THREE.Color(0x3d2e28);
  const tri = (a, b, c, ca, cb, cc) => {
    pos.push(...a, ...b, ...c);
    col.push(...ca.toArray(), ...cb.toArray(), ...cc.toArray());
  };
  const trunk = fine ? 6 : 4;
  for (let i = 0; i < trunk; i++) {
    const at = (k, r, y) => [Math.sin((k / trunk) * Math.PI * 2) * r, y, Math.cos((k / trunk) * Math.PI * 2) * r];
    const top = [0, height * 0.9, 0];
    tri(at(i, 0.24, -0.6), at(i + 1, 0.24, -0.6), top, bark, bark, bark);
    tri(at(i, reach * 0.42, height * 0.17), at(i + 1, reach * 0.42, height * 0.17), top, under, under, inner);
  }
  for (let i = 0; i < boughs; i++) {
    const t = (i + 0.5) / boughs;
    const yaw = i * 2.39996 + (rng() - 0.5) * 0.5;
    const y0 = height * (0.13 + 0.83 * Math.pow(t, 0.80)) + (rng() - 0.5) * 0.2;
    const len = reach * (Math.pow(1 - Math.pow(t, 0.80), 0.86) + 0.085) * (0.80 + rng() * 0.36);
    const wide = len * (0.34 + 0.10 * rng()) + 0.05;
    const droop = len * lerp(0.52, 0.05, t) * (0.8 + rng() * 0.4);
    const thick = 0.03 + len * 0.10;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const at = (along, side, lift) => {
      const out = along * len;
      const y = y0 + lift - droop * Math.pow(along, 1.5) - Math.abs(side) * 0.30;
      return [sin * out + cos * side, y, cos * out - sin * side];
    };
    const jag = () => 0.86 + rng() * 0.28;
    const edge = fine
      ? [[0.02, 0], [0.36 * jag(), wide * jag()], [0.50, wide * 0.52], [0.74 * jag(), wide * 0.68 * jag()], [1, 0],
        [0.72 * jag(), -wide * 0.68 * jag()], [0.52, -wide * 0.5], [0.38 * jag(), -wide * jag()]]
      : [[0.02, 0], [0.42, wide], [1, 0], [0.46, -wide]];
    const crown = at(0.46, 0, thick);
    const keel = at(0.40, 0, -thick * 1.2);
    const shade = (p) => (p[0] > 0.3 ? tip : inner);
    for (let k = 0; k < edge.length; k++) {
      const p = edge[k];
      const q = edge[(k + 1) % edge.length];
      const a = at(p[0], p[1], 0);
      const b = at(q[0], q[1], 0);
      tri(crown, b, a, inner, shade(q), shade(p));
      tri(keel, a, b, under, inner, inner);
    }
    if (rng() < 0.86) {
      const load = 0.62 + rng() * 0.22;
      const cap = at(0.52, 0, thick + 0.02 + len * 0.055);
      const rim = [[0.16, 0], [0.42, wide * load * 0.9], [0.70, wide * load * 0.55], [0.95 * load + 0.1, 0], [0.70, -wide * load * 0.55], [0.44, -wide * load * 0.9]]
        .filter((p) => fine || p[0] !== 0.70);
      for (let k = 0; k < rim.length; k++) {
        const p = rim[k];
        const q = rim[(k + 1) % rim.length];
        tri(cap, at(q[0], q[1], thick * 0.62), at(p[0], p[1], thick * 0.62), snow, snowEdge, snowEdge);
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const at = (k, r, y) => [Math.sin((k / 4) * Math.PI * 2) * r, y, Math.cos((k / 4) * Math.PI * 2) * r];
    tri(at(i, 0.24, height * 0.78), at(i + 1, 0.24, height * 0.78), [0, height, 0], under, under, tip);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** The far tree line, a few pixels tall: four ragged skirts with snow along their lower edge. */
function distantSpruceGeometry() {
  const pos = [];
  const col = [];
  const top = [0.016, 0.040, 0.042];
  const hem = [[0.030, 0.064, 0.064], [0.13, 0.17, 0.22]];
  for (const [radius, low, high] of [[2.3, 0.5, 3.6], [1.8, 2.0, 5.0], [1.3, 3.5, 6.5], [0.8, 5.0, 8.2]]) {
    const rim = (k) => {
      const a = (k / 8) * Math.PI * 2 + low;
      const out = radius * (k % 2 ? 0.62 : 1);
      return [Math.sin(a) * out, low + (k % 2 ? 0.45 : 0), Math.cos(a) * out];
    };
    for (let k = 0; k < 8; k++) {
      pos.push(0, high, 0, ...rim(k), ...rim(k + 1));
      col.push(...top, ...hem[k % 2], ...hem[(k + 1) % 2]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

export function buildPineForest(scene) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz;
        float bend = transformed.y * transformed.y * 0.0011;
        transformed.x += bend * sin(uTime * 1.1 + root.x * 0.21 + root.y * 0.13);
        transformed.z += bend * 0.7 * sin(uTime * 0.83 + root.y * 0.27);`);
  };
  const kinds = {
    full: spruceGeometry({ seed: 19407, height: 9.2, reach: 2.55, boughs: 54, fine: true }),
    slim: spruceGeometry({ seed: 5150, height: 10.4, reach: 1.80, boughs: 54, fine: true }),
    farFull: spruceGeometry({ seed: 818, height: 9.2, reach: 2.45, boughs: 34, fine: false }),
    farSlim: spruceGeometry({ seed: 919, height: 10.4, reach: 1.80, boughs: 34, fine: false }),
    distant: distantSpruceGeometry(),
  };

  const rng = createRng(6021);
  const trees = plantForest().map((t) => ({ ...t, kind: t.dist < 42 ? (t.slim ? 'slim' : 'full') : t.slim ? 'farSlim' : 'farFull' }));
  for (let i = 0; i < 2600; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 70 + rng() * 34;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const chance = rng();
    const y = Math.max(terrainHeight(x, z), rangeHeight(0, x, z));
    if (y > 15 || chance > 0.62 + noise(x / 15, z / 15 + 9) * 1.1 - Math.max(0, y - 4) / 14) continue;
    trees.push({ x, y: y - 0.4, z, dist, scale: 0.5 + rng() * 0.65, rng: rng(), kind: 'distant' });
  }

  // Slices of the compass, so trees behind the player cost nothing.
  const groves = new Map();
  for (const t of trees) {
    const slices = t.kind === 'distant' ? 6 : 8;
    const key = t.kind + '-' + Math.floor(((Math.atan2(t.z, t.x) / Math.PI + 1) / 2) * slices * 0.9999);
    if (!groves.has(key)) groves.set(key, []);
    groves.get(key).push(t);
  }
  const tint = new THREE.Color();
  for (const [key, grove] of groves) {
    const mesh = new THREE.InstancedMesh(kinds[grove[0].kind], material, grove.length);
    mesh.name = 'spruce-' + key;
    grove.forEach((t, i) => {
      const lean = (t.rng - 0.5) * 0.07;
      const tall = t.scale * (0.9 + ((t.rng * 7.3) % 1) * 0.3);
      mesh.setMatrixAt(i, composeMat(t.x, t.y, t.z, lean, t.rng * 40, -lean, t.scale, tall, t.scale));
      const warm = (t.rng * 13.7) % 1;
      mesh.setColorAt(i, tint.setRGB(0.80 + 0.22 * warm, 0.88 + 0.12 * warm, 1.02 - 0.16 * warm));
    });
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}
