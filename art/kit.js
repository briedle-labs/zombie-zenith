import * as THREE from 'three';
import { createRng } from '../rules.js';

export function makeCanvas(width, height) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3();
const _tmpNormalMat = new THREE.Matrix3();
const _tmpVec = new THREE.Vector3();
const _tmpColor = new THREE.Color();

export function composeMat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _tmpPos.set(x, y, z);
  _tmpEuler.set(rx, ry, rz, 'XYZ');
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_tmpPos, _tmpQuat, _tmpScale);
}

export function mergeAndDisposeParts(parts) {
  const prepared = [];
  let totalVerts = 0;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const src = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const posAttr = src.getAttribute('position');
    if (!posAttr || posAttr.count === 0) {
      if (src !== part.geo) src.dispose();
      part.geo.dispose();
      continue;
    }
    if (!src.getAttribute('normal')) {
      src.computeVertexNormals();
    }
    prepared.push({ src, orig: part.geo, color: part.color, matrix: part.matrix });
    totalVerts += posAttr.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const { src, orig, color, matrix } = prepared[i];
    const pos = src.getAttribute('position');
    const norm = src.getAttribute('normal');
    const uv = src.getAttribute('uv');
    const srcCol = src.getAttribute('color');
    const count = pos.count;

    const hasMat = !!matrix;
    if (hasMat) {
      _tmpNormalMat.getNormalMatrix(matrix);
    }

    const useFlatColor = color !== undefined;
    if (useFlatColor) {
      _tmpColor.set(color);
    }

    for (let v = 0; v < count; v++) {
      const i3 = (offset + v) * 3;
      const i2 = (offset + v) * 2;

      _tmpVec.fromBufferAttribute(pos, v);
      if (hasMat) _tmpVec.applyMatrix4(matrix);
      positions[i3] = _tmpVec.x;
      positions[i3 + 1] = _tmpVec.y;
      positions[i3 + 2] = _tmpVec.z;

      _tmpVec.fromBufferAttribute(norm, v);
      if (hasMat) _tmpVec.applyMatrix3(_tmpNormalMat).normalize();
      normals[i3] = _tmpVec.x;
      normals[i3 + 1] = _tmpVec.y;
      normals[i3 + 2] = _tmpVec.z;

      if (uv) {
        uvs[i2] = uv.getX(v);
        uvs[i2 + 1] = uv.getY(v);
      }

      if (srcCol && !useFlatColor) {
        colors[i3] = srcCol.getX(v);
        colors[i3 + 1] = srcCol.getY(v);
        colors[i3 + 2] = srcCol.getZ(v);
      } else if (srcCol && useFlatColor) {
        colors[i3] = srcCol.getX(v) * _tmpColor.r;
        colors[i3 + 1] = srcCol.getY(v) * _tmpColor.g;
        colors[i3 + 2] = srcCol.getZ(v) * _tmpColor.b;
      } else if (useFlatColor) {
        colors[i3] = _tmpColor.r;
        colors[i3 + 1] = _tmpColor.g;
        colors[i3 + 2] = _tmpColor.b;
      } else {
        colors[i3] = 1;
        colors[i3 + 1] = 1;
        colors[i3 + 2] = 1;
      }
    }

    offset += count;
    if (src !== orig) src.dispose();
    orig.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

export function pushBox(list, w, h, d, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  list.push({
    geo: new THREE.BoxGeometry(w, h, d),
    color,
    matrix: composeMat(x, y, z, rx, ry, rz),
  });
}

export function pushCyl(list, rt, rb, h, segs, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  list.push({
    geo: new THREE.CylinderGeometry(rt, rb, h, segs),
    color,
    matrix: composeMat(x, y, z, rx, ry, rz),
  });
}

export function pushSphere(list, r, ws, hs, color, x = 0, y = 0, z = 0) {
  list.push({
    geo: new THREE.SphereGeometry(r, ws, hs),
    color,
    matrix: composeMat(x, y, z),
  });
}

/** A lamp box face, 512 wide: `paint` draws the picture, then `text` goes under it at height `y` in the same fill. */
export function lampFace(height, paint, text, size, y) {
  const canvas = makeCanvas(512, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const ctx = canvas.getContext('2d'), font = `800 ${size}px "Barlow Condensed"`;
  const draw = () => {
    paint(ctx);
    ctx.font = font + ', sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 256, y);
    tex.needsUpdate = true;
  };
  draw();
  document.fonts.load(font).then(draw, () => {});
  return tex;
}

/** The length from `a` to `b`, and the matrix that stands an upright, centred shape along that line. */
export function along(a, b) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return { len, matrix: new THREE.Matrix4().compose(mid, turn, new THREE.Vector3(1, 1, 1)) };
}

export function pushBeam(list, a, b, radius, segs, color) {
  const { len, matrix } = along(a, b);
  if (len < 1e-4) return;
  list.push({ geo: new THREE.CylinderGeometry(radius, radius, len, segs), color, matrix });
}

export function pushCatenary(list, a, b, sag, segments, radius, color) {
  let prev = a.clone();
  for (let i = 1; i <= segments; i++) {
    const u = i / segments;
    const next = new THREE.Vector3().lerpVectors(a, b, u);
    next.y -= sag * 4 * u * (1 - u);
    pushBeam(list, prev, next, radius, 4, color);
    prev = next;
  }
}

export function pushBevelBox(list, w, h, d, bevel, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const b = Math.min(bevel, w * 0.28, h * 0.28, d * 0.28);
  const hw = w * 0.5 - b;
  const hh = h * 0.5 - b;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const depth = Math.max(0.002, d - b * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, -depth * 0.5);
  list.push({ geo, color, matrix: composeMat(x, y, z, rx, ry, rz) });
}

export function pushLimb(list, a, b, rA, rB, segs, color, capA = true, capB = true) {
  const { len, matrix } = along(a, b);
  if (len < 1e-4) return;
  const pts = [
    new THREE.Vector2(Math.max(0.001, rA), -len * 0.5),
    new THREE.Vector2(rA * 0.88 + rB * 0.16, -len * 0.22),
    new THREE.Vector2(rA * 0.52 + rB * 0.52, 0),
    new THREE.Vector2(rA * 0.18 + rB * 0.86, len * 0.26),
    new THREE.Vector2(Math.max(0.001, rB), len * 0.5),
  ];
  const geo = new THREE.LatheGeometry(pts, segs);
  list.push({ geo, color, matrix });
  if (capA) {
    list.push({
      geo: new THREE.SphereGeometry(rA * 0.98, segs, Math.max(5, Math.floor(segs * 0.6))),
      color,
      matrix: composeMat(a.x, a.y, a.z),
    });
  }
  if (capB) {
    list.push({
      geo: new THREE.SphereGeometry(rB * 0.98, segs, Math.max(5, Math.floor(segs * 0.6))),
      color,
      matrix: composeMat(b.x, b.y, b.z),
    });
  }
}

export function pushSculptedSphere(list, rx, ry, rz, ws, hs, color, x, y, z, deformFn, rotX = 0, rotY = 0, rotZ = 0) {
  const geo = new THREE.SphereGeometry(1, ws, hs);
  const pos = geo.getAttribute('position');
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ux = v.x;
    const uy = v.y;
    const uz = v.z;
    v.set(ux * rx, uy * ry, uz * rz);
    if (deformFn) deformFn(v, ux, uy, uz);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  list.push({ geo, color, matrix: composeMat(x, y, z, rotX, rotY, rotZ) });
}

let _sharedShadowTex = null;
export function getContactShadowTexture() {
  if (_sharedShadowTex) return _sharedShadowTex;
  const canvas = makeCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(14, 10, 24, 0.72)');
  grad.addColorStop(0.5, 'rgba(18, 13, 30, 0.42)');
  grad.addColorStop(0.8, 'rgba(22, 16, 36, 0.14)');
  grad.addColorStop(1, 'rgba(22, 16, 36, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharedShadowTex = tex;
  return tex;
}

let _fabricBumpTex = null;
export function getFabricBumpTexture() {
  if (_fabricBumpTex) return _fabricBumpTex;
  const canvas = makeCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const rng = createRng(77243);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(155,155,155,0.4)' : 'rgba(98,98,98,0.4)';
    ctx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(150,150,150,0.35)' : 'rgba(102,102,102,0.35)';
    ctx.fillRect(x, 0, 2, 128);
  }
  for (let i = 0; i < 420; i++) {
    const v = Math.floor(70 + rng() * 110);
    ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    ctx.fillRect(rng() * 128, rng() * 128, 2 + rng() * 5, 2 + rng() * 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  _fabricBumpTex = tex;
  return tex;
}
