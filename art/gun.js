import * as THREE from 'three';
import { createRng } from '../rules.js';
import { makeCanvas, composeMat, mergeAndDisposeParts, pushCyl, pushLimb, pushSculptedSphere } from './kit.js';

const WEAR = 1.9;

/** Lighten the bevels so every edge reads as worn metal or rubbed wood. */
function wearEdges(geo, wear) {
  const norm = geo.getAttribute('normal');
  const col = new Float32Array(norm.count * 3);
  for (let i = 0; i < norm.count; i++) {
    const flat = Math.max(Math.abs(norm.getX(i)), Math.abs(norm.getY(i)), Math.abs(norm.getZ(i)));
    col.fill(flat > 0.96 ? 1 : wear, i * 3, i * 3 + 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

function extrude(points, holes, depth, bevel) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 6,
  });
  geo.translate(0, 0, bevel - depth * 0.5);
  return geo;
}

/** A box with every edge chamfered. */
export function pushBlock(list, w, h, d, bevel, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  const X = w * 0.5, Y = h * 0.5;
  const geo = extrude([[-X + b, -Y], [X - b, -Y], [X, -Y + b], [X, Y - b], [X - b, Y], [-X + b, Y], [-X, Y - b], [-X, -Y + b]], [], d, b);
  wearEdges(geo, WEAR);
  list.push({ geo, color, matrix: composeMat(x, y, z, rx, ry, rz) });
}

/** A side silhouette of [z, y] points, `width` thick across the gun. */
export function pushProfile(list, points, width, bevel, color, x = 0, holes = []) {
  const flip = path => path.map(([z, y]) => [-z, y]);
  const geo = extrude(flip(points), holes.map(flip), width, bevel);
  const norm = geo.getAttribute('normal');
  const col = new Float32Array(norm.count * 3);
  for (let i = 0; i < norm.count; i++) {
    const side = Math.abs(norm.getZ(i));
    col.fill(side > 0.1 && side < 0.96 ? WEAR : 1, i * 3, i * 3 + 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.rotateY(Math.PI * 0.5);
  list.push({ geo, color, matrix: composeMat(x, 0, 0) });
}

/** A cross-section of [x, y] points running along the barrel from z0 to z1. */
function pushTube(list, points, z0, z1, bevel, color, holes = []) {
  const geo = extrude(points, holes, Math.abs(z1 - z0), bevel);
  wearEdges(geo, 1.35);
  list.push({ geo, color, matrix: composeMat(0, 0, (z0 + z1) * 0.5) });
}

/** Facet everything pushed since `from`, to match the low-poly world. */
function facet(list, from = 0) {
  for (let i = from; i < list.length; i++) {
    const flat = list[i].geo.toNonIndexed();
    flat.computeVertexNormals();
    list[i].geo.dispose();
    list[i].geo = flat;
  }
}

const FOLDS = [1, 1.08, 0.96, 1.03, 1.1, 0.95, 1.04, 1.09, 0.97, 1.05, 0.98, 1.06];
function pushSleeve(list, a, b, rA, rB, color) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const profile = FOLDS.map((fold, i) => {
    const t = i / (FOLDS.length - 1);
    return new THREE.Vector2((rA + (rB - rA) * t) * fold, len * (t - 0.5));
  });
  const geo = new THREE.LatheGeometry(profile, 13);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const turn = Math.atan2(pos.getZ(i), pos.getX(i));
    const crease = 1 + 0.045 * Math.sin(turn * 3 + pos.getY(i) * 46);
    pos.setXYZ(i, pos.getX(i) * crease, pos.getY(i) + 0.006 * Math.sin(turn * 2 + pos.getY(i) * 30), pos.getZ(i) * crease);
  }
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  list.push({ geo, color, matrix: new THREE.Matrix4().compose(mid, turn, new THREE.Vector3(1, 1, 1)) });
}

/** What `grain` means in a finish. */
const PLAIN = 0, WOOD = 1, CLOTH = 2, METAL = 3, VOID = 4;

/** Merge `{ parts, rough, metal, grain, glow }` groups into one geometry, so a whole prop costs one draw call. */
export function joinFinishes(groups) {
  const merged = groups.filter(g => g.parts.length).map(g => ({ ...g, geo: mergeAndDisposeParts(g.parts) }));
  const total = merged.reduce((n, g) => n + g.geo.getAttribute('position').count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const all = new Float32Array(total * 3);
    let at = 0;
    for (const g of merged) {
      const { array } = g.geo.getAttribute(name);
      all.set(array, at);
      at += array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  const finish = new Float32Array(total * 4);
  let v = 0;
  for (const { geo, rough = 0.5, metal = 0, grain = PLAIN, glow = 0 } of merged) {
    for (let i = geo.getAttribute('position').count; i > 0; i--, v += 4) finish.set([rough, metal, grain, glow], v);
    geo.dispose();
  }
  out.setAttribute('aFinish', new THREE.BufferAttribute(finish, 4));
  out.computeBoundingSphere();
  return out;
}

const GRAIN = /* glsl */`
  varying vec4 vFinish; varying vec3 vPart;
  float grainHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float grainAt(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    vec2 o = vec2(0.0, 1.0);
    return mix(
      mix(mix(grainHash(i), grainHash(i + o.yxx), f.x), mix(grainHash(i + o.xyx), grainHash(i + o.yyx), f.x), f.y),
      mix(mix(grainHash(i + o.xxy), grainHash(i + o.yxy), f.x), mix(grainHash(i + o.xyy), grainHash(i + o.yyy), f.x), f.y), f.z);
  }`;

/** The material for joinFinishes geometry. `held` is for the gun in your hands: its own torch misses it and its own flash cannot bleach it. */
export function finishMaterial(held) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  mat.customProgramCacheKey = () => (held ? 'finish-held' : 'finish');
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aFinish; varying vec4 vFinish; varying vec3 vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = aFinish; vPart = position;');
    let lights = THREE.ShaderChunk.lights_fragment_begin;
    if (held) {
      lights = lights
        .replace('getPointLightInfo( pointLight, geometryPosition, directLight );', '$&\ndirectLight.color *= min( 1.0, 3.2 / max( directLight.color.r, 1e-3 ) );')
        .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', '$&\ndirectLight.color = vec3( 0.0 );');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GRAIN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float roughShift = 0.0;
        if (vFinish.z > 2.5) {
          float brushed = grainAt(vPart * vec3(330.0, 330.0, 30.0)), stain = grainAt(vPart * 38.0);
          diffuseColor.rgb *= 0.78 + 0.26 * brushed + 0.2 * stain;
          roughShift = (brushed - 0.5) * 0.22 + (stain - 0.5) * 0.2;
        } else if (vFinish.z > 1.5) {
          diffuseColor.rgb *= 0.72 + 0.36 * grainAt(vPart * 420.0) + 0.2 * grainAt(vPart * 70.0);
        } else if (vFinish.z > 0.5) {
          float ring = 0.62 * grainAt(vPart * vec3(60.0, 170.0, 9.0)) + 0.38 * grainAt(vPart * vec3(210.0, 430.0, 22.0));
          diffuseColor.rgb *= mix(vec3(0.42, 0.36, 0.32), vec3(1.5, 1.42, 1.3), ring);
          roughShift = (0.5 - ring) * 0.3;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vFinish.x + roughShift, 0.08, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor * vFinish.w;')
      .replace('#include <lights_fragment_begin>', lights)
      // The inside of a scope: no light finds its way in.
      .replace('#include <opaque_fragment>', 'if (vFinish.z > 3.5) outgoingLight = vColor;\n#include <opaque_fragment>');
  };
  return mat;
}

function makePlateTexture(mark, name, line) {
  const canvas = makeCanvas(512, 96);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const rng = createRng(90125);
  ctx.fillStyle = '#e8842f';
  ctx.beginPath();
  ctx.moveTo(6, 10);
  ctx.lineTo(300, 10);
  ctx.lineTo(268, 52);
  ctx.lineTo(6, 52);
  ctx.fill();
  for (let x = 316; x < 376; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 10);
    ctx.lineTo(x + 11, 10);
    ctx.lineTo(x - 21, 52);
    ctx.lineTo(x - 32, 52);
    ctx.fill();
  }
  ctx.fillStyle = '#171b23';
  ctx.font = 'bold 32px monospace';
  ctx.fillText(mark, 18, 42);
  ctx.font = 'bold 22px monospace';
  ctx.fillText(name, 134, 39);
  ctx.fillStyle = '#d5dce8';
  ctx.font = 'bold 19px monospace';
  ctx.fillText(line, 8, 82);
  // Chip the paint.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.3 + rng() * 0.6;
    ctx.fillRect(rng() * 400, 8 + rng() * 46, 1 + rng() * 9, 1 + rng() * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const STEEL_DARK = 0x323a48;
const STEEL_MID = 0x4a5567;
const STEEL_LIGHT = 0x8d98aa;
const BLACK = 0x14171e;
const BRASS = 0xc29e56;
const WALNUT = 0x6f452a;
const WALNUT_DARK = 0x4a2c1b;
const ORANGE = 0xe0782a;
const TEAL = 0x3df0c4;
const GLOVE = 0x2a2f3a;
const GLOVE_PAD = 0x4b5364;
const SLEEVE = 0x3d4b58;
const SLEEVE_TRIM = 0x262e39;

/** Height of the sight window's centre above the rig origin. Aiming puts it on the camera axis. */
const SIGHT_Y = 0.124;
const gunMat = finishMaterial(true);

const mirror = half => [...half, ...half.map(([x, y]) => [-x, y]).reverse()];

const metals = () => ({ steel: [], bright: [], wood: [], paint: [], rubber: [], glow: [], dark: [] });
const metalMesh = ({ steel, bright, wood, paint, rubber, glow, dark }) => new THREE.Mesh(joinFinishes([
  { parts: steel, rough: 0.42, metal: 0.72, grain: METAL },
  { parts: bright, rough: 0.27, metal: 0.92, grain: METAL },
  { parts: wood, rough: 0.46, metal: 0, grain: WOOD },
  { parts: paint, rough: 0.5, metal: 0.1 },
  { parts: rubber, rough: 0.72, metal: 0.05 },
  { parts: glow, rough: 0.4, metal: 0, glow: 1.15 },
  { parts: dark, grain: VOID },
]), gunMat);

/** The receiver, controls, bolt and rail that the carbine and LONGWAVE share. */
function pushReceiver({ steel, bright, paint, rubber }) {
  // Receivers
  pushProfile(steel, [[0.138, 0.018], [0.138, 0.036], [0.108, 0.066], [-0.126, 0.066], [-0.142, 0.054], [-0.142, 0.010], [0.128, 0.010]], 0.050, 0.005, STEEL_MID);
  pushProfile(steel, [[0.138, 0.012], [0.128, -0.014], [0.104, -0.030], [-0.030, -0.030], [-0.040, -0.062], [-0.122, -0.070], [-0.132, -0.030], [-0.142, 0.012]], 0.043, 0.004, STEEL_DARK);
  pushBlock(steel, 0.050, 0.013, 0.094, 0.004, STEEL_MID, 0, -0.066, -0.081, 0.085, 0, 0);

  // Left side controls, the side the player sees
  for (const [z, y] of [[0.118, -0.006], [0.036, -0.016], [-0.030, -0.014], [-0.126, -0.006]]) pushCyl(bright, 0.0048, 0.0048, 0.046, 8, STEEL_LIGHT, 0, y, z, 0, 0, Math.PI * 0.5);
  pushCyl(bright, 0.0095, 0.0095, 0.006, 12, STEEL_LIGHT, -0.024, -0.008, 0.082, 0, 0, Math.PI * 0.5);
  pushBlock(paint, 0.006, 0.007, 0.030, 0.002, ORANGE, -0.028, -0.004, 0.071, -0.4, 0, 0);
  pushBlock(bright, 0.006, 0.026, 0.010, 0.002, STEEL_LIGHT, -0.024, -0.004, -0.006);
  pushBlock(bright, 0.008, 0.010, 0.016, 0.002, STEEL_LIGHT, -0.024, 0.010, -0.008);

  // Ejection port, bolt and charging handle on the right
  pushBlock(rubber, 0.004, 0.024, 0.078, 0.001, BLACK, 0.0245, 0.040, -0.036);
  pushBlock(bright, 0.005, 0.017, 0.056, 0.002, BRASS, 0.0255, 0.040, -0.030);
  pushBlock(steel, 0.005, 0.030, 0.012, 0.002, STEEL_DARK, 0.026, 0.040, 0.012);
  pushLimb(bright, new THREE.Vector3(0.022, 0.046, 0.034), new THREE.Vector3(0.050, 0.050, 0.036), 0.0045, 0.0065, 8, STEEL_LIGHT, false, true);

  // Rail
  pushBlock(steel, 0.024, 0.008, 0.236, 0.002, STEEL_DARK, 0, 0.069, -0.010);
  for (let i = 0; i < 11; i++) pushBlock(steel, 0.027, 0.0065, 0.0105, 0.0016, STEEL_MID, 0, 0.0755, 0.098 - i * 0.0215);
}

/** Every gun has the same trigger, grip and stock, so one right hand fits them all. */
function pushGrip({ steel, bright, wood, paint, rubber }) {
  pushProfile(steel, [[0.066, -0.028], [-0.036, -0.028], [-0.032, -0.074], [0.046, -0.076]], 0.013, 0.002, STEEL_DARK, 0, [[[0.056, -0.034], [0.040, -0.069], [-0.026, -0.067], [-0.030, -0.034]]]);
  pushLimb(bright, new THREE.Vector3(0, -0.028, 0.014), new THREE.Vector3(0, -0.058, 0.004), 0.0045, 0.0035, 6, STEEL_LIGHT, false, true);

  pushProfile(wood, [[0.052, -0.026], [0.106, -0.022], [0.136, -0.112], [0.126, -0.126], [0.092, -0.128]], 0.034, 0.007, WALNUT);
  pushCyl(steel, 0.0135, 0.0135, 0.066, 12, STEEL_DARK, 0, 0.008, 0.168, Math.PI * 0.5, 0, 0);
  pushBlock(steel, 0.036, 0.040, 0.016, 0.004, STEEL_MID, 0, 0.010, 0.142);
  pushProfile(
    wood, [[0.190, 0.024], [0.330, 0.014], [0.340, -0.086], [0.312, -0.094], [0.232, -0.024], [0.190, -0.014]], 0.030, 0.007, WALNUT, 0,
    [[[0.246, -0.006], [0.308, -0.008], [0.312, -0.058]]],
  );
  pushBlock(paint, 0.0315, 0.038, 0.008, 0.002, ORANGE, 0, 0.005, 0.205);
  pushProfile(rubber, [[0.332, 0.018], [0.352, 0.010], [0.360, -0.090], [0.340, -0.096]], 0.032, 0.005, BLACK);
}

/** Clamped forward of the left hand. */
function pushTorch({ steel, bright, rubber, glow }) {
  pushBlock(steel, 0.018, 0.016, 0.026, 0.003, STEEL_DARK, -0.028, 0.034, -0.362);
  pushCyl(rubber, 0.0135, 0.0125, 0.070, 10, BLACK, -0.043, 0.036, -0.366, Math.PI * 0.5, 0, 0);
  pushCyl(bright, 0.0175, 0.0140, 0.024, 10, STEEL_MID, -0.043, 0.036, -0.408, -Math.PI * 0.5, 0, 0);
  pushCyl(glow, 0.0140, 0.0140, 0.003, 10, 0xffefc8, -0.043, 0.036, -0.421, Math.PI * 0.5, 0, 0);
}

function buildRightHand() {
  const cloth = [];
  const palm = new THREE.Vector3(0.010, -0.074, 0.098), wrist = new THREE.Vector3(0.040, -0.118, 0.150);
  pushSculptedSphere(cloth, 0.032, 0.040, 0.034, 8, 6, GLOVE, 0.012, -0.070, 0.098, null, null, -0.25, 0, -0.1);
  pushLimb(cloth, new THREE.Vector3(0.026, -0.046, 0.074), new THREE.Vector3(0.026, -0.042, 0.030), 0.0105, 0.0092, 7, GLOVE, true, true);
  pushLimb(cloth, new THREE.Vector3(0.026, -0.042, 0.030), new THREE.Vector3(0.006, -0.050, 0.008), 0.0090, 0.0078, 7, GLOVE_PAD, false, true);
  for (let f = 0; f < 3; f++) {
    const y = -0.066 - f * 0.020, z = 0.062 + f * 0.007;
    pushLimb(cloth, new THREE.Vector3(0.026, y, z + 0.018), new THREE.Vector3(0.020, y - 0.002, z - 0.010), 0.0110, 0.0100, 7, GLOVE, true, true);
    pushLimb(cloth, new THREE.Vector3(0.020, y - 0.002, z - 0.010), new THREE.Vector3(-0.020, y - 0.004, z - 0.008), 0.0098, 0.0088, 7, GLOVE_PAD, false, true);
  }
  pushLimb(cloth, new THREE.Vector3(-0.012, -0.030, 0.108), new THREE.Vector3(-0.025, -0.030, 0.064), 0.0115, 0.0095, 7, GLOVE, true, true);
  pushLimb(cloth, palm, wrist, 0.030, 0.034, 9, GLOVE, false, false);
  pushSleeve(cloth, new THREE.Vector3(0.037, -0.113, 0.144), new THREE.Vector3(0.190, -0.350, 0.400), 0.040, 0.066, SLEEVE);
  pushLimb(cloth, new THREE.Vector3(0.033, -0.107, 0.137), new THREE.Vector3(0.049, -0.131, 0.164), 0.043, 0.044, 11, SLEEVE_TRIM, false, false);
  facet(cloth);
  return new THREE.Mesh(joinFinishes([{ parts: cloth, rough: 0.88, metal: 0, grain: CLOTH }]), gunMat);
}

function carbineMetal() {
  const m = metals();
  const { steel, bright, wood, paint, rubber, glow } = m;
  pushReceiver(m);
  pushGrip(m);
  pushTorch(m);


  // Cocking latch and vents, the part of the receiver that faces the shooter
  pushBlock(steel, 0.040, 0.009, 0.016, 0.003, STEEL_MID, 0, 0.0635, 0.116, -0.78, 0, 0);
  pushBlock(bright, 0.012, 0.010, 0.012, 0.003, STEEL_LIGHT, -0.017, 0.0650, 0.118, -0.78, 0, 0);
  for (let i = 0; i < 3; i++) pushBlock(rubber, 0.026, 0.003, 0.004, 0.001, BLACK, 0, 0.0535 - i * 0.0062, 0.1215 + i * 0.0062, -0.78, 0, 0);

  // Reflex sight: a thin hood on a low mount, so the target stays visible around it
  pushBlock(steel, 0.036, 0.012, 0.050, 0.003, STEEL_DARK, 0, 0.084, 0.034);
  pushBlock(steel, 0.030, 0.010, 0.030, 0.003, BLACK, 0, 0.0925, 0.022);
  const hood = (w, h, cut) => mirror([[w, SIGHT_Y - h], [w, SIGHT_Y + h - cut], [w - cut, SIGHT_Y + h]]);
  pushTube(steel, hood(0.0305, 0.0265, 0.012), 0.024, 0.040, 0.0009, STEEL_DARK, [hood(0.0280, 0.0240, 0.011)]);
  pushCyl(bright, 0.006, 0.006, 0.006, 10, STEEL_LIGHT, 0.021, 0.085, 0.040, 0, 0, Math.PI * 0.5);

  // Handguard, heat shield and the band
  const guard = mirror([[0.013, -0.027], [0.024, -0.018], [0.029, -0.002], [0.029, 0.018], [0.022, 0.032]]);
  pushTube(wood, guard, -0.142, -0.344, 0.005, WALNUT);
  pushTube(wood, mirror([[0.015, -0.031], [0.0262, -0.0195], [0.0262, -0.014], [0.012, -0.014]]), -0.160, -0.330, 0.004, WALNUT_DARK);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) pushBlock(rubber, 0.004, 0.007, 0.020, 0.0015, BLACK, side * 0.0285, 0.009, -0.172 - i * 0.032);
  }
  pushTube(steel, mirror([[0.021, 0.030], [0.021, 0.044], [0.012, 0.058]]), -0.140, -0.352, 0.003, STEEL_MID);
  for (let i = 0; i < 6; i++) pushBlock(rubber, 0.018, 0.004, 0.013, 0.001, BLACK, 0, 0.0575, -0.166 - i * 0.031);
  pushTube(paint, mirror([[0.014, -0.030], [0.026, -0.020], [0.0315, -0.003], [0.0315, 0.020], [0.024, 0.034]]), -0.324, -0.336, 0.002, ORANGE);

  // Gas block, folded front sight, barrel and brake
  pushProfile(steel, [[-0.350, -0.014], [-0.350, 0.056], [-0.372, 0.050], [-0.392, 0.030], [-0.392, -0.006]], 0.034, 0.005, STEEL_DARK);
  pushBlock(steel, 0.016, 0.009, 0.034, 0.002, STEEL_MID, 0, 0.057, -0.366, 0.12, 0, 0);
  pushCyl(steel, 0.0105, 0.0115, 0.100, 12, STEEL_MID, 0, 0.014, -0.425, Math.PI * 0.5, 0, 0);
  pushCyl(steel, 0.0185, 0.0165, 0.014, 8, STEEL_LIGHT, 0, 0.014, -0.449, Math.PI * 0.5, 0, 0);
  pushCyl(steel, 0.0165, 0.0165, 0.064, 8, STEEL_MID, 0, 0.014, -0.486, Math.PI * 0.5, 0, 0);
  for (const z of [-0.470, -0.487, -0.504]) pushBlock(rubber, 0.0345, 0.012, 0.008, 0.001, BLACK, 0, 0.014, z);
  pushCyl(rubber, 0.0095, 0.0095, 0.003, 10, BLACK, 0, 0.014, -0.5185, Math.PI * 0.5, 0, 0);



  // Charge lights beside the rail
  pushBlock(rubber, 0.008, 0.013, 0.058, 0.002, BLACK, -0.0255, 0.052, 0.076);
  for (let i = 0; i < 4; i++) pushBlock(glow, 0.003, 0.0055, 0.009, 0.0006, i < 3 ? TEAL : ORANGE, -0.0295, 0.053, 0.056 + i * 0.0135);


  return metalMesh(m);
}

/** Built around the magazine well, so the reload can pull it straight out. `long` is 1 for the carbine's. */
function buildMagazine(long = 1) {
  const shell = [], ribs = [], paint = [];
  const at = i => [-0.082 - 0.052 * long * (i / 7) ** 1.8, -0.036 - 0.158 * long * (i / 7)];
  const front = [], back = [];
  for (let i = 0; i <= 7; i++) {
    const [z, y] = at(i), tilt = 0.012 * (i / 7);
    front.push([z - 0.031, y - tilt * 0.4]);
    back.push([z + 0.031, y + tilt]);
  }
  pushProfile(shell, [...back, ...front.reverse()], 0.031, 0.004, 0x39424f);
  for (let i = 3; i < 7; i++) {
    const [z, y] = at(i);
    pushBlock(ribs, 0.034, 0.005, 0.050, 0.0015, STEEL_DARK, 0, y - 0.004, z, 0.10 + i * 0.045, 0, 0);
  }
  const [z, y] = at(7);
  pushBlock(paint, 0.034, 0.012, 0.064, 0.003, ORANGE, 0, y + 0.010, z + 0.003, 0.36, 0, 0);
  pushBlock(ribs, 0.037, 0.013, 0.070, 0.004, BLACK, 0, y - 0.001, z - 0.001, 0.36, 0, 0);
  return new THREE.Mesh(joinFinishes([
    { parts: shell, rough: 0.46, metal: 0.55, grain: METAL },
    { parts: ribs, rough: 0.5, metal: 0.5, grain: METAL },
    { parts: paint, rough: 0.5, metal: 0.1 },
  ]), gunMat);
}

function buildLeftArm() {
  const cloth = [], hard = [], trim = [], glow = [];
  // Palm under the guard, thumb along the near side, fingers curling up the far side
  pushSculptedSphere(cloth, 0.036, 0.021, 0.047, 9, 7, GLOVE, -0.006, -0.040, -0.232, null, null, 0.1, 0.12, 0.15);
  pushSculptedSphere(cloth, 0.019, 0.025, 0.036, 8, 6, GLOVE, -0.032, -0.024, -0.212, null, null, 0.3, 0.1, 0.2);
  pushLimb(cloth, new THREE.Vector3(-0.036, -0.014, -0.222), new THREE.Vector3(-0.038, 0.010, -0.252), 0.0125, 0.0112, 7, GLOVE, true, true);
  pushLimb(cloth, new THREE.Vector3(-0.038, 0.010, -0.252), new THREE.Vector3(-0.033, 0.022, -0.283), 0.0108, 0.0092, 7, GLOVE_PAD, false, true);
  for (let f = 0; f < 4; f++) {
    const z = -0.196 - f * 0.0215, reach = f === 0 || f === 3 ? -0.004 : 0.002;
    pushLimb(cloth, new THREE.Vector3(0.008, -0.047, z), new THREE.Vector3(0.036, -0.026, z - 0.003), 0.0112, 0.0105, 7, GLOVE, true, true);
    pushLimb(cloth, new THREE.Vector3(0.036, -0.026, z - 0.003), new THREE.Vector3(0.039, 0.004 + reach, z - 0.006), 0.0102, 0.0090, 7, GLOVE_PAD, false, true);
  }
  const wrist = new THREE.Vector3(-0.050, -0.082, -0.140);
  pushLimb(cloth, new THREE.Vector3(-0.014, -0.044, -0.206), wrist, 0.029, 0.031, 9, GLOVE, false, false);
  pushLimb(cloth, new THREE.Vector3(-0.037, -0.068, -0.162), new THREE.Vector3(-0.060, -0.093, -0.123), 0.0345, 0.040, 11, SLEEVE_TRIM, false, false);
  pushSleeve(cloth, new THREE.Vector3(-0.057, -0.090, -0.128), new THREE.Vector3(-0.330, -0.400, 0.220), 0.036, 0.068, SLEEVE);
  facet(cloth);
  pushLimb(trim, new THREE.Vector3(-0.066, -0.1005, -0.1165), new THREE.Vector3(-0.077, -0.113, -0.102), 0.0450, 0.0455, 11, ORANGE, false, false);
  facet(trim);
  // Knuckle guard and a square field watch
  pushBlock(hard, 0.012, 0.028, 0.050, 0.004, GLOVE_PAD, -0.040, -0.040, -0.226, 0.15, 0.1, 0.5);
  const along = new THREE.Vector3(-0.505, -0.574, 0.644), up = new THREE.Vector3(0.022, 0.738, 0.675);
  const onWrist = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, along), up, along);
  const strap = height => onWrist.clone().setPosition(new THREE.Vector3(-0.047, -0.0785, -0.1445).addScaledVector(up, height));
  pushBlock(hard, 0.036, 0.012, 0.030, 0.004, BLACK);
  hard[hard.length - 1].matrix = strap(0.037);
  pushBlock(glow, 0.024, 0.003, 0.018, 0.001, TEAL);
  glow[0].matrix = strap(0.0435);
  return new THREE.Mesh(joinFinishes([
    { parts: cloth, rough: 0.88, metal: 0, grain: CLOTH },
    { parts: hard, rough: 0.45, metal: 0.35 },
    { parts: trim, rough: 0.7, metal: 0, grain: CLOTH },
    { parts: glow, rough: 0.4, metal: 0, glow: 0.55 },
  ]), gunMat);
}

/** Sight glass. The dot is drawn on the camera axis, like a real reflex sight, so it always marks where the shot goes. A scope adds cross hairs. */
function buildSightGlass(shape, y, z, hairs = 0) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHairs: { value: hairs } },
    transparent: true,
    depthWrite: false,
    vertexShader: 'varying vec3 vView; varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec3 vView; varying vec2 vUv; uniform float uHairs;
      void main(){
        vec2 p = vView.xy / -vView.z; float r = length(p); float px = fwidth(p.y);
        float dot_ = 1.0 - smoothstep(0.0042 - px, 0.0042 + px, r);
        float ring = 1.0 - smoothstep(px * 0.55, px * 1.5, abs(r - 0.034));
        ring *= smoothstep(0.30, 0.36, abs(abs(p.x) - abs(p.y)) / max(r, 1e-4));
        float mark = max(dot_, ring * 0.72);
        vec2 q = abs(p);
        mark = max(mark, uHairs * 0.8 * (1.0 - smoothstep(px * 0.5, px * 1.4, min(q.x, q.y))) * step(0.045, max(q.x, q.y)));
        float halo = 0.22 * exp(-r * r * 16000.0);
        float sheen = 0.012 + 0.07 * smoothstep(0.85, 1.2, vUv.y + vUv.x * 0.25);
        gl_FragColor = vec4(mix(vec3(0.42, 0.62, 0.85), vec3(1.0, 0.16, 0.05), max(mark, halo / (halo + sheen))), max(mark, halo + sheen));
        #include <colorspace_fragment>
      }`,
  });
  const glass = new THREE.Mesh(shape, mat);
  glass.position.set(0, y, z);
  return glass;
}


/** A closed ring of `n` sides around the sight line at height `y`, as pushTube wants it. */
const circle = (r, y, n = 14) => Array.from({ length: n }, (_, i) => [Math.cos(((i + 0.5) * Math.PI * 2) / n) * r, y + Math.sin(((i + 0.5) * Math.PI * 2) / n) * r]);

function buildCarbine() {
  const magazine = buildMagazine();
  const plate = namePlate('KR-07', 'ZENITH', 'ALPINE RELAY DEFENSE   5.56 HV');
  return {
    parts: [carbineMetal(), magazine, plate, buildSightGlass(new THREE.PlaneGeometry(0.057, 0.049), SIGHT_Y, 0.030)],
    magazine, muzzle: [0, 0.014, -0.520], port: [0.030, 0.042, -0.030], sightY: SIGHT_Y,
  };
}

/** SQUELCH 12: a pump shotgun with five spare shells on the side you see. */
function buildSquelch() {
  const m = metals(), sightY = 0.088;
  const { steel, bright, paint, rubber } = m;
  pushGrip(m);
  pushProfile(steel, [[0.138, -0.024], [0.138, 0.028], [0.108, 0.052], [-0.090, 0.052], [-0.100, 0.044], [-0.100, -0.024], [-0.088, -0.032], [0.108, -0.032]], 0.046, 0.005, STEEL_MID);
  for (const [z, y] of [[0.112, 0.012], [-0.080, -0.018]]) pushCyl(bright, 0.0048, 0.0048, 0.049, 8, STEEL_LIGHT, 0, y, z, 0, 0, Math.PI * 0.5);
  pushBlock(rubber, 0.004, 0.022, 0.070, 0.001, BLACK, 0.0225, 0.028, -0.036);
  pushBlock(bright, 0.005, 0.015, 0.050, 0.002, BRASS, 0.0235, 0.028, -0.030);

  // Barrel over tube, tied together near the end
  pushCyl(steel, 0.0135, 0.0135, 0.42, 14, STEEL_DARK, 0, 0.030, -0.310, Math.PI * 0.5, 0, 0);
  pushCyl(steel, 0.0185, 0.0170, 0.030, 10, STEEL_LIGHT, 0, 0.030, -0.530, Math.PI * 0.5, 0, 0);
  pushCyl(rubber, 0.0115, 0.0115, 0.003, 12, BLACK, 0, 0.030, -0.5455, Math.PI * 0.5, 0, 0);
  pushBlock(steel, 0.010, 0.006, 0.400, 0.002, STEEL_MID, 0, 0.0465, -0.310);
  pushBlock(paint, 0.005, 0.009, 0.010, 0.002, ORANGE, 0, 0.0535, -0.505);
  pushCyl(steel, 0.0125, 0.0125, 0.36, 12, STEEL_MID, 0, 0.002, -0.280, Math.PI * 0.5, 0, 0);
  pushCyl(bright, 0.0150, 0.0150, 0.022, 10, STEEL_LIGHT, 0, 0.002, -0.466, Math.PI * 0.5, 0, 0);
  pushTube(steel, mirror([[0.010, -0.014], [0.018, -0.004], [0.018, 0.036], [0.010, 0.046]]), -0.428, -0.446, 0.003, STEEL_DARK);
  pushTube(paint, mirror([[0.011, -0.015], [0.019, -0.005], [0.019, 0.037], [0.011, 0.047]]), -0.434, -0.440, 0.001, ORANGE);

  // Spare shells
  pushBlock(rubber, 0.006, 0.030, 0.118, 0.002, BLACK, -0.0245, 0.010, 0.026);
  for (let i = 0; i < 5; i++) {
    const z = 0.072 - i * 0.0225;
    pushCyl(paint, 0.0092, 0.0092, 0.042, 10, ORANGE, -0.0345, 0.004, z);
    pushCyl(paint, 0.0098, 0.0098, 0.012, 10, BRASS, -0.0345, 0.031, z);
  }

  // Ring sight
  pushBlock(steel, 0.024, 0.012, 0.034, 0.003, STEEL_DARK, 0, 0.056, 0.032);
  pushTube(steel, circle(0.0285, sightY, 28), 0.024, 0.040, 0.0009, STEEL_DARK, [circle(0.0255, sightY, 28)]);

  const grip = metals();
  pushTube(grip.wood, mirror([[0.013, -0.027], [0.024, -0.018], [0.029, -0.004], [0.029, 0.007], [0.021, 0.018]]), -0.160, -0.300, 0.005, WALNUT);
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) pushBlock(grip.rubber, 0.003, 0.020, 0.005, 0.001, BLACK, side * 0.0288, 0.001, -0.176 - i * 0.0215);
  pushBlock(grip.steel, 0.030, 0.016, 0.008, 0.002, STEEL_MID, 0, 0.004, -0.157);
  pushBlock(grip.steel, 0.006, 0.008, 0.070, 0.002, STEEL_LIGHT, 0.017, 0.012, -0.125);
  const pump = metalMesh(grip);
  return {
    parts: [metalMesh(m), pump, buildSightGlass(new THREE.CircleGeometry(0.0258, 28), sightY, 0.030)],
    pump, magazine: new THREE.Object3D(), muzzle: [0, 0.030, -0.545], port: [0.030, 0.030, -0.030], sightY, kick: 1.9,
  };
}

/** LONGWAVE: the carbine's receiver behind a barrel wound like an aerial, with a scope on the rail. */
function buildLongwave() {
  const m = metals(), sightY = 0.134;
  const { steel, bright, paint, rubber, dark } = m, INK = 0x06080b;
  pushReceiver(m);
  pushGrip(m);
  pushTube(rubber, mirror([[0.013, -0.027], [0.023, -0.019], [0.028, -0.004], [0.028, 0.012], [0.018, 0.026]]), -0.142, -0.312, 0.005, 0x20262f);
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) pushBlock(steel, 0.004, 0.009, 0.022, 0.0015, STEEL_DARK, side * 0.0275, 0.006, -0.170 - i * 0.036);
  pushTube(paint, mirror([[0.014, -0.029], [0.0245, -0.020], [0.030, -0.004], [0.030, 0.013], [0.019, 0.028]]), -0.296, -0.308, 0.002, TEAL);

  // Scope: hollow, so aiming looks through it
  const round = r => circle(r, sightY, 40);
  for (const [r, from, to] of [[0.0360, 0.000, 0.018], [0.0330, 0.016, 0.062], [0.0360, 0.060, 0.074]]) pushTube(rubber, round(r), from, to, 0.001, INK, [round(0.0304)]);
  // The bore and the eyepiece rim, which fill most of the screen while you aim.
  const bore = new THREE.LatheGeometry([[0.0358, 0.0746], [0.0300, 0.0746], [0.0300, 0.0005]].map(([r, z]) => new THREE.Vector2(r, z)), 40);
  bore.rotateX(Math.PI * 0.5);
  dark.push({ geo: bore, color: 0x030405, matrix: composeMat(0, sightY, 0) });
  for (const z of [0.012, 0.056]) pushTube(steel, [[-0.012, 0.078], [0.012, 0.078], [0.016, 0.104], [-0.016, 0.104]], z + 0.007, z - 0.007, 0.002, STEEL_MID);
  pushCyl(bright, 0.0095, 0.0095, 0.012, 10, STEEL_LIGHT, 0, sightY + 0.037, 0.034);
  pushCyl(bright, 0.0095, 0.0095, 0.012, 10, STEEL_LIGHT, 0.037, sightY, 0.034, 0, 0, Math.PI * 0.5);

  const aerial = metals();
  pushCyl(aerial.steel, 0.0110, 0.0125, 0.520, 12, STEEL_MID, 0, 0.014, -0.400, Math.PI * 0.5, 0, 0);
  pushCyl(aerial.steel, 0.0175, 0.0175, 0.018, 8, STEEL_DARK, 0, 0.014, -0.332, Math.PI * 0.5, 0, 0);
  for (let i = 0; i < 5; i++) pushCyl(aerial.bright, 0.020, 0.020, 0.010, 14, BRASS, 0, 0.014, -0.385 - i * 0.048, Math.PI * 0.5, 0, 0);
  pushLimb(aerial.bright, new THREE.Vector3(0, 0.032, -0.385), new THREE.Vector3(0, 0.032, -0.577), 0.0022, 0.0022, 6, BRASS, true, true);
  pushCyl(aerial.steel, 0.0165, 0.0145, 0.044, 8, STEEL_LIGHT, 0, 0.014, -0.638, Math.PI * 0.5, 0, 0);
  pushCyl(aerial.rubber, 0.0085, 0.0085, 0.003, 10, BLACK, 0, 0.014, -0.6605, Math.PI * 0.5, 0, 0);
  const barrel = metalMesh(aerial), magazine = buildMagazine(0.5);
  return {
    parts: [metalMesh(m), barrel, magazine, namePlate('LW-2', 'LONGWAVE', 'ALPINE RELAY SURVEY   198 KHZ'), buildSightGlass(new THREE.CircleGeometry(0.0302, 40), sightY, 0.006, 1)],
    barrel, magazine, muzzle: [0, 0.014, -0.662], port: [0.030, 0.042, -0.030], sightY, aimZ: 0.345, kick: 2.2,
  };
}

function namePlate(mark, name, line) {
  const map = makePlateTexture(mark, name, line);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.192, 0.036),
    new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.07, transparent: true, depthWrite: false, roughness: 0.5 }),
  );
  plate.position.set(-0.0254, 0.034, -0.040);
  plate.rotation.y = -Math.PI * 0.5;
  return plate;
}

const BUILDERS = [buildCarbine, buildSquelch, buildLongwave];
let hands = null;

/**
 * A camera-space group for one entry of WEAPONS. userData has the rig to pose, its moving parts, the muzzle and ejection
 * port, the sight height, how far aiming pulls it back and how hard it kicks. Only a shotgun has a `pump`, and only a
 * scoped rifle a `barrel` to lower out of the scope.
 */
export function makeGun(kind = 0) {
  const root = new THREE.Group();
  root.name = 'firstPersonGun';
  const rig = new THREE.Group();
  rig.position.set(0.225, -0.178, -0.49);
  rig.rotation.set(0.014, 0.064, -0.020);
  root.add(rig);

  const { parts, muzzle: tip, port: eject, barrel = null, pump = null, aimZ = 0.05, kick = 1, ...rest } = BUILDERS[kind]();
  hands ??= [buildRightHand(), buildLeftArm()];
  const [rightHand, leftArm] = hands.map(hand => hand.clone());
  rig.add(...parts, rightHand, leftArm);

  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(...tip);
  (barrel ?? rig).add(muzzle);
  const port = new THREE.Object3D();
  port.position.set(...eject);
  rig.add(port);

  root.traverse(o => { o.frustumCulled = false; });
  root.userData = { rig, muzzle, port, leftArm, gunMat, barrel, pump, aimZ, kick, ...rest };
  return root;
}
