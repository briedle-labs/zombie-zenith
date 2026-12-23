import * as THREE from 'three';
import { getContactShadowTexture, getFabricBumpTexture } from './kit.js';

// Joint numbers. Pairs are [-x side, +x side]. In the standing pose every limb hangs straight down.
export const J = {
  hips: 0, spine: 1, chest: 2, neck: 3, head: 4, jaw: 5,
  arm: [6, 9], fore: [7, 10], hand: [8, 11], thigh: [12, 15], shin: [13, 16], foot: [14, 17],
};
const JOINTS = 18;
export const SIDES = [-1, 1];
const TAU = Math.PI * 2;

export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Joint positions for a build. Limbs are lengths; the rest are heights and offsets in metres. */
export function skeleton({ hip = 0.93, chest = 1.19, neck = 1.44, head = 1.5, headZ = 0, shoulder = 0.185, shoulderY = 1.385, upper = 0.29, fore = 0.27, stance = 0.095, knee = 0.48 }) {
  const at = [];
  const put = (i, x, y, z) => { at[i] = new THREE.Vector3(x, y, z); };
  put(J.hips, 0, hip, 0);
  put(J.spine, 0, mix(hip, chest, 0.42), -0.005);
  put(J.chest, 0, chest, -0.01);
  put(J.neck, 0, neck, headZ - 0.02);
  put(J.head, 0, head, headZ);
  put(J.jaw, 0, head + 0.045, headZ + 0.012);
  SIDES.forEach((s, i) => {
    put(J.arm[i], s * shoulder, shoulderY, -0.015);
    put(J.fore[i], s * shoulder, shoulderY - upper, -0.015);
    put(J.hand[i], s * shoulder, shoulderY - upper - fore, -0.015);
    put(J.thigh[i], s * stance, hip - 0.03, 0);
    put(J.shin[i], s * stance, knee, 0);
    put(J.foot[i], s * stance, 0.085, 0);
  });
  return at;
}

/** One lump of a soft shape: a cone with round ends, or a ball when b is left out. */
export function lump(r0, a, { b = a, r1 = r0, k = 0.04, sx = 1, sy = 1, sz = 1, cut = false } = {}) {
  const bx = (b[0] - a[0]) / sx, by = (b[1] - a[1]) / sy, bz = (b[2] - a[2]) / sz;
  const l2 = bx * bx + by * by + bz * bz;
  return { ax: a[0], ay: a[1], az: a[2], bx, by, bz, inv: l2 ? 1 / l2 : 0, r0, dr: r1 - r0, k, sx, sy, sz, m: Math.min(sx, sy, sz), cut };
}
export const pair = (r0, a, o = {}) => SIDES.map(s => lump(r0, [a[0] * s, a[1], a[2]], { ...o, b: o.b && [o.b[0] * s, o.b[1], o.b[2]] }));

/** Signed distance to lumps melted together in order. */
export function melt(...lumps) {
  const list = lumps.flat();
  return (x, y, z) => {
    let d = 1;
    for (const c of list) {
      const px = (x - c.ax) / c.sx, py = (y - c.ay) / c.sy, pz = (z - c.az) / c.sz;
      const h = Math.min(1, Math.max(0, (px * c.bx + py * c.by + pz * c.bz) * c.inv));
      const e = (Math.hypot(px - c.bx * h, py - c.by * h, pz - c.bz * h) - c.r0 - c.dr * h) * c.m;
      if (c.cut) {
        const t = Math.min(1, Math.max(0, 0.5 - (0.5 * (d + e)) / c.k));
        d = mix(d, -e, t) + c.k * t * (1 - t);
      } else {
        const t = Math.min(1, Math.max(0, 0.5 + (0.5 * (d - e)) / c.k));
        d = mix(d, e, t) - c.k * t * (1 - t);
      }
    }
    return d;
  };
}

// Distance from a point inside a shape to its outermost surface along a ray.
function cast(field, x, y, z, dx, dy, dz) {
  let t = 0.42;
  for (let i = 0; i < 36 && t > 0; i++) {
    const d = field(x + dx * t, y + dy * t, z + dz * t);
    if (d < 0.0008) return t;
    t -= d * 0.88;
  }
  return Math.max(0, t);
}

/** Cheap repeatable noise in 0..1. */
export const speck = (x, y, z = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Skins points to joints by height. Steps run downwards: [joint, height where it ends, softness]. */
export const byHeight = (...steps) => (p, out) => {
  for (let i = 0; i < steps.length; i++) {
    const [joint, end = -9, soft = 0.04] = steps[i];
    if (i === steps.length - 1 || p[1] > end + soft) { out[0] = out[1] = joint; out[2] = 0; return; }
    if (p[1] > end - soft) { out[0] = joint; out[1] = steps[i + 1][0]; out[2] = smooth(end + soft, end - soft, p[1]); return; }
  }
};

const _p = [0, 0, 0];
const _b = [0, 0, 0];
const _c = new THREE.Color();
const _v = new THREE.Vector3();

/** Collects sheets, tubes and loose parts into one skinned geometry. `detail` thins every sheet. */
export class Mold {
  constructor(detail = 1) {
    this.detail = detail;
    this.glow = 0;
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.kind = []; this.joint = []; this.weight = []; this.index = [];
  }

  vertex(p, nx, ny, nz, u, v, color, wet, bind) {
    if (typeof bind === 'number') { _b[0] = _b[1] = bind; _b[2] = 0; } else bind(p, _b);
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(color.r, color.g, color.b);
    this.kind.push(this.glow, wet);
    this.joint.push(_b[0], _b[1], 0, 0);
    this.weight.push(1 - _b[2], _b[2], 0, 0);
  }

  /** Rows run top to bottom and columns from the front towards +x. `at(row, col, out)` places a point. */
  sheet(rows, cols, closed, at, paint, bind, wet = 0) {
    const base = this.pos.length / 3;
    const g = new Float32Array(rows * cols * 3);
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i += 3) {
      at(r, c, _p);
      g.set(_p, i);
    }
    const id = (r, c) => (Math.min(rows - 1, Math.max(0, r)) * cols + (closed ? (c + cols) % cols : Math.min(cols - 1, Math.max(0, c)))) * 3;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const w = id(r, c - 1), e = id(r, c + 1), n = id(r - 1, c), s = id(r + 1, c), o = id(r, c);
      const ux = g[e] - g[w], uy = g[e + 1] - g[w + 1], uz = g[e + 2] - g[w + 2];
      const vx = g[s] - g[n], vy = g[s + 1] - g[n + 1], vz = g[s + 2] - g[n + 2];
      _v.set(vy * uz - vz * uy, vz * ux - vx * uz, vx * uy - vy * ux);
      if (_v.lengthSq() < 1e-16) _v.set(0, r < rows / 2 ? 1 : -1, 0);
      _v.normalize();
      _p[0] = g[o]; _p[1] = g[o + 1]; _p[2] = g[o + 2];
      const gore = paint(_c, _p, r, c, _v) || 0;
      this.vertex(_p, _v.x, _v.y, _v.z, c / cols, _p[1] * 1.3, _c, Math.max(wet, gore), bind);
    }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < (closed ? cols : cols - 1); c++) {
      const a = base + r * cols + c, b = base + r * cols + ((c + 1) % cols);
      this.index.push(a, a + cols, b, b, a + cols, b + cols);
    }
  }

  /**
   * Shrink-wraps a shape around an upright line. `ys` are the ring heights; two rings close together make a crisp edge.
   * `puff(angle, y, edge, ring)` adds cloth thickness and `jag(angle, ring)` tears a ring up or down.
   * `gap(ring)` leaves the front open by that angle on each side.
   */
  tube(field, ys, cols, { x = 0, z = 0, from = 0, span = TAU, gap, puff, jag, paint, bind, wet }) {
    const closed = !gap && span > 6.2;
    const n = Math.max(closed ? 6 : 4, Math.round(cols * this.detail));
    let rings = ys;
    if (this.detail < 1) {
      let keep = false;
      const crisp = i => Math.min(ys[i - 1] - ys[i], ys[i] - ys[i + 1]) < 0.012;
      rings = ys.filter((_, i) => i === 0 || i === ys.length - 1 || crisp(i) || (keep = !keep));
    }
    this.sheet(rings.length, n, closed, (r, c, out) => {
      const open = gap ? gap(rings[r]) : 0;
      const a = gap ? open + ((TAU - 2 * open) * c) / (n - 1) : from + (span * c) / (closed ? n : n - 1);
      const y = rings[r] + (jag ? jag(a, rings[r]) : 0);
      const dx = Math.sin(a), dz = Math.cos(a);
      const t = cast(field, x, y, z, dx, 0, dz) + (puff ? puff(a, y, closed ? 1 : Math.min(c, n - 1 - c), rings[r]) : 0);
      out[0] = x + dx * t; out[1] = y; out[2] = z + dz * t;
    }, (col, p, r, c, normal) => paint(col, p, rings[r], c, normal), bind, wet);
  }

  /** Shrink-wraps a shape from one point inside it, with most columns on the front. */
  ball(field, [x, y, z], rows, cols, { paint, bind, front = 0, wet }) {
    const nr = Math.max(5, Math.round(rows * this.detail)), nc = Math.max(6, Math.round(cols * this.detail));
    this.sheet(nr, nc, true, (r, c, out) => {
      const u = (TAU * c) / nc;
      const a = u - front * Math.sin(u);
      const v = (r / (nr - 1)) * 2 - 1;
      const e = -Math.PI * 0.5 * (v * (1 - front * 0.5) + v * v * v * front * 0.5);
      const dx = Math.sin(a) * Math.cos(e), dy = Math.sin(e), dz = Math.cos(a) * Math.cos(e);
      const t = cast(field, x, y, z, dx, dy, dz);
      out[0] = x + dx * t; out[1] = y + dy * t; out[2] = z + dz * t;
    }, paint, bind, wet);
  }

  /** A tapering, bendable strand through `points`: fingers, ribs, hair, straps. */
  strand(points, r0, r1, sides, color, bind, wet = 0, flat = 1) {
    const at = points.map(p => new THREE.Vector3(...p));
    const n = at.length;
    const dir = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
    this.sheet(n + 1, sides, true, (r, c, out) => {
      const i = Math.min(r, n - 1);
      dir.subVectors(at[Math.min(n - 1, i + 1)], at[Math.max(0, i - 1)]).normalize();
      u.set(0, 0, 1).addScaledVector(dir, -dir.z);
      if (u.lengthSq() < 0.05) u.set(1, 0, 0).addScaledVector(dir, -dir.x);
      u.normalize();
      w.crossVectors(u, dir);
      const a = (TAU * c) / sides;
      const rad = r === n ? 0 : mix(r0, r1, i / (n - 1));
      const cu = Math.cos(a) * rad * flat, cw = Math.sin(a) * rad;
      out[0] = at[i].x + u.x * cu + w.x * cw;
      out[1] = at[i].y + u.y * cu + w.y * cw;
      out[2] = at[i].z + u.z * cu + w.z * cw;
    }, (col, p, r) => {
      if (typeof color === 'function') return color(col, r / n);
      col.set(color);
    }, bind, wet);
  }

  /** Adds a finished geometry, such as gear built with kit.js. */
  add(geo, bind) {
    const base = this.pos.length / 3;
    const { position, normal, uv, color } = geo.attributes;
    for (let i = 0; i < position.count; i++) {
      _p[0] = position.getX(i); _p[1] = position.getY(i); _p[2] = position.getZ(i);
      _c.setRGB(color.getX(i), color.getY(i), color.getZ(i));
      this.vertex(_p, normal.getX(i), normal.getY(i), normal.getZ(i), uv.getX(i), uv.getY(i), _c, 0, bind);
      this.index.push(base + i);
    }
    geo.dispose();
  }

  finish() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('kind', new THREE.Float32BufferAttribute(this.kind, 2));
    geo.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.joint, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weight, 4));
    geo.setIndex(this.index);
    return geo;
  }
}

let _material = null;
/**
 * One material for every body, so a crowd shares one program. Each body's last bone slot is not a joint:
 * three wounds (standing-pose position, size) and then flash, grime, shade.
 */
function bodyMaterial() {
  if (_material) return _material;
  _material = new THREE.MeshStandardMaterial({ vertexColors: true, bumpMap: getFabricBumpTexture(), bumpScale: 0.6, roughness: 0.86, metalness: 0.02 });
  _material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 kind;
varying vec2 vKind;
varying vec3 vRest;
flat varying mat4 vBody;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vKind = kind;
vRest = position;
vBody = getBoneMatrix(${JOINTS}.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vKind;
varying vec3 vRest;
flat varying mat4 vBody;
float cell(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float grain(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f *= f * (3. - 2. * f);
  vec2 e = vec2(0., 1.);
  return mix(mix(mix(cell(i), cell(i + e.yxx), f.x), mix(cell(i + e.xyx), cell(i + e.yyx), f.x), f.y),
    mix(mix(cell(i + e.xxy), cell(i + e.yxy), f.x), mix(cell(i + e.xyy), cell(i + e.yyy), f.x), f.y), f.z);
}
float wound(vec4 w, float n) {
  vec3 q = vRest - w.xyz;
  q.y *= q.y < 0. ? .42 : 1.;
  return smoothstep(1., .72, length(q) / max(w.w, 1e-4) + (n - .5) * 1.1);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float grit = grain(vRest * vec3(34., 21., 34.));
float grime = vBody[3].y;
float gore = max(wound(vBody[0], grit), max(wound(vBody[1], grit), wound(vBody[2], grit))) * step(vKind.x, .5);
diffuseColor.rgb *= vBody[3].z * mix(1., .66 + .62 * grit, grime);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105, .006, .008), gore);`)
      // Your torch is made to reach across the yard. Within arm's length it would burn a coat to plain yellow.
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', '$&\ndirectLight.color *= min( 1.0, 3.6 / max( directLight.color.r, 1e-3 ) );'))
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, .42, max(gore, vKind.y * smoothstep(.2, .6, grit)));`)
      .replace('#include <opaque_fragment>', `float edge = 1. - abs(dot(normal, normalize(vViewPosition)));
edge *= edge * edge;
outgoingLight += vec3(.03, .05, .085) * edge;
if (vBody[3].x > 0.) {
  float hit = distance(vRest, vBody[0].xyz);
  outgoingLight += vBody[3].x * (vec3(1.5, .46, .16) * exp(-hit * hit * 150.) + vec3(.55, .2, .12) * edge);
}
outgoingLight = mix(outgoingLight, vColor.rgb * 1.9, vKind.x);
#include <opaque_fragment>`)
      .replace('#include <fog_fragment>', `vec3 lit = gl_FragColor.rgb;
#include <fog_fragment>
gl_FragColor.rgb = mix(gl_FragColor.rgb, lit, vKind.x);`);
  };
  return _material;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
let _depth = null;
let _shadow = null;

/** Poses one body. Joint positions and turns are in the body's own space, so posing costs no scene objects. */
export class Rig {
  constructor(rest, geometry) {
    this.rest = rest;
    this.p = Array.from({ length: JOINTS }, () => new THREE.Vector3());
    this.q = Array.from({ length: JOINTS }, () => new THREE.Quaternion());
    this.headScale = 1;
    const bones = new THREE.Skeleton(Array(JOINTS + 1).fill(null));
    bones.computeBoneTexture();
    bones.update = () => { bones.boneTexture.needsUpdate = true; };
    this.out = bones.boneMatrices;
    // The last slot: three wounds, then flash, grime, shade.
    this.data = this.out.subarray(JOINTS * 16, JOINTS * 16 + 16);
    this.data.fill(0);
    this.data[14] = 1;
    _depth ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    this.mesh = new THREE.SkinnedMesh(geometry, bodyMaterial());
    this.mesh.name = 'body';
    this.mesh.bindMode = 'detached';
    this.mesh.bind(bones, new THREE.Matrix4());
    this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = _depth;
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
  }

  /** Hang a joint from its parent, turned by local angles. */
  attach(i, parent, rx = 0, ry = 0, rz = 0) {
    this.q[i].copy(this.q[parent]).multiply(_q.setFromEuler(_e.set(rx, ry, rz)));
    this.p[i].subVectors(this.rest[i], this.rest[parent]).applyQuaternion(this.q[parent]).add(this.p[parent]);
  }

  turn(i, rx, ry = 0, rz = 0) {
    this.q[i].multiply(_q.setFromEuler(_e.set(rx, ry, rz)));
  }

  /** Point joint i's bone along `dir` with its hinge near `hinge`. */
  aim(i, dir, hinge) {
    _y.copy(dir).multiplyScalar(-1).normalize();
    _x.copy(hinge).addScaledVector(_y, -hinge.dot(_y)).normalize();
    _z.crossVectors(_x, _y);
    this.q[i].setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  }

  /** Bend a limb so its end reaches (x, y, z) with the middle joint pushed towards (px, py, pz). `bend` is 1 for knees, -1 for elbows. */
  reach(i, x, y, z, px, py, pz, bend) {
    const a = this.p[i], mid = this.p[i + 1], end = this.p[i + 2];
    const l1 = this.rest[i].y - this.rest[i + 1].y, l2 = this.rest[i + 1].y - this.rest[i + 2].y;
    _d.set(x, y, z).sub(a);
    const far = Math.max(1e-4, _d.length());
    _d.divideScalar(far);
    const len = Math.min((l1 + l2) * 0.995, Math.max(Math.abs(l1 - l2) + 0.08, far));
    const cos = Math.min(1, (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len));
    _u.set(px, py, pz);
    _u.addScaledVector(_d, -_u.dot(_d)).normalize();
    mid.copy(a).addScaledVector(_d, l1 * cos).addScaledVector(_u, l1 * Math.sqrt(1 - cos * cos));
    end.copy(a).addScaledVector(_d, len);
    this.bones(i, _u.cross(_d).multiplyScalar(bend));
  }

  /** Turn a limb's two bones to run through its three joint positions. */
  bones(i, hinge) {
    const h = _v.copy(hinge);
    this.aim(i, _d.subVectors(this.p[i + 1], this.p[i]), h);
    this.aim(i + 1, _d.subVectors(this.p[i + 2], this.p[i + 1]), h);
    this.q[i + 2].copy(this.q[i + 1]);
  }

  /** Carry an ordinary object along with a joint. */
  carry(object, i, offset) {
    object.quaternion.copy(this.q[i]);
    object.position.copy(offset).sub(this.rest[i]).applyQuaternion(this.q[i]).add(this.p[i]);
  }

  /** Where a point on the posed body sits in the standing pose. */
  toRest(point, i) {
    return point.sub(this.p[i]).applyQuaternion(_q.copy(this.q[i]).invert()).add(this.rest[i]);
  }

  write() {
    const { out, p, q, rest } = this;
    for (let i = 0, o = 0; i < JOINTS; i++, o += 16) {
      const { x, y, z, w } = q[i], r = rest[i];
      const s = i === J.head || i === J.jaw ? this.headScale : 1;
      const x2 = x + x, y2 = y + y, z2 = z + z;
      const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
      const a = (1 - yy - zz) * s, b = (xy + wz) * s, c = (xz - wy) * s;
      const d = (xy - wz) * s, e = (1 - xx - zz) * s, f = (yz + wx) * s;
      const g = (xz + wy) * s, h = (yz - wx) * s, k = (1 - xx - yy) * s;
      out[o] = a; out[o + 1] = b; out[o + 2] = c; out[o + 3] = 0;
      out[o + 4] = d; out[o + 5] = e; out[o + 6] = f; out[o + 7] = 0;
      out[o + 8] = g; out[o + 9] = h; out[o + 10] = k; out[o + 11] = 0;
      out[o + 12] = p[i].x - a * r.x - d * r.y - g * r.z;
      out[o + 13] = p[i].y - b * r.x - e * r.y - h * r.z;
      out[o + 14] = p[i].z - c * r.x - f * r.y - k * r.z;
      out[o + 15] = 1;
    }
  }
}

export function contactShadow(size) {
  _shadow ??= {
    geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5),
    mat: new THREE.MeshBasicMaterial({ map: getContactShadowTexture(), transparent: true, opacity: 0.72, depthWrite: false }),
  };
  const shadow = new THREE.Mesh(_shadow.geo, _shadow.mat);
  shadow.name = 'contactShadow';
  shadow.scale.setScalar(size);
  shadow.position.y = 0.015;
  shadow.raycast = () => {};
  return shadow;
}
