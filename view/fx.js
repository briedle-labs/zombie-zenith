import * as THREE from 'three'
import { ZONE_R, damp } from '../rules.js'
import { blocks } from '../arena.js'
import { finishMaterial, joinFinishes, pushBlock, pushProfile } from '../art/gun.js'
import { canvasTexture, rand, scene } from './stage.js'

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _m = new THREE.Matrix4()

/** Daylight reaching the yard, so unlit effects darken with the world. */
export const ambient = new THREE.Color(1, 1, 1)
const _grey = new THREE.Color()
let sky = null
function updateAmbient() {
  sky ??= scene.children.find(o => o.isHemisphereLight)
  if (!sky) return
  ambient.copy(sky.color).multiplyScalar(sky.intensity)
  ambient.lerp(_grey.setScalar((ambient.r + ambient.g + ambient.b) / 3), 0.6)
}

export const NOISE = `float hash(vec2 p){ return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }`

const PUFF = 0, DROP = 1, SPARK = 2, CHIP = 3
const STRIDE = 16
const MAX = 1200
/** Every loose particle in one draw. Live ones stay packed at the front of the buffer. */
const cloud = (() => {
  const data = new Float32Array(MAX * STRIDE)
  const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage)
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  ;['aPlace', 'aMove', 'aTint', 'aLife'].forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)))
  geo.instanceCount = 0
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uAmbient: { value: ambient } },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec4 aPlace, aMove, aTint, aLife; uniform vec3 uAmbient;
      varying vec2 vP; varying vec4 vTint; varying vec3 vLife;
      void main(){
        float kind = aMove.w, age = aLife.x, seed = aLife.z;
        vec4 mv = modelViewMatrix * vec4(aPlace.xyz, 1.0);
        vec2 along = (modelViewMatrix * vec4(aMove.xyz, 0.0)).xy;
        float speed = length(along);
        vec2 size = vec2(aPlace.w);
        if (kind < 0.5) { along = vec2(cos(seed * 6.3 + age), sin(seed * 6.3 + age)); size *= 0.45 + 0.75 * sqrt(age); }
        else if (kind > 2.5) along = vec2(cos(seed * 40.0 + age * 14.0), sin(seed * 40.0 + age * 14.0));
        else { along = speed > 0.01 ? along / speed : vec2(0.0, 1.0); size *= vec2(1.0 - 0.35 * age, 1.0 + speed * (kind > 1.5 ? 1.5 : 0.5)); }
        mv.xy += along * position.y * size.y + vec2(along.y, -along.x) * position.x * size.x;
        vP = position.xy; vLife = vec3(age, seed, kind); vTint = aTint;
        if (kind < 1.5 || kind > 2.5) vTint.rgb *= uAmbient + 0.22;
        if (kind < 0.5) vTint.a *= smoothstep(0.5, 1.8, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec2 vP; varying vec4 vTint; varying vec3 vLife;
      ${NOISE}
      void main(){
        float age = vLife.x, seed = vLife.y, kind = vLife.z, r = length(vP), a, glow = 0.0;
        vec3 col = vTint.rgb;
        if (kind < 0.5) {
          vec2 q = vP * 1.7 + seed * 37.0;
          float n = 0.65 * noise(q) + 0.35 * noise(q * 2.7);
          a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9) * smoothstep(age * 0.9, age * 0.9 + 0.35, n + 0.25) * (1.0 - age);
          col *= 0.8 + 0.5 * n + 0.18 * vP.y;
        } else if (kind < 1.5) {
          float w = mix(0.95, 0.35, vP.y * 0.5 + 0.5), d = abs(vP.x) / w + pow(abs(vP.y), 4.0);
          a = smoothstep(1.0, 0.72, d) * smoothstep(1.0, 0.7, age);
          col = col * (0.75 + 0.6 * smoothstep(0.7, -0.2, length(vP - vec2(-0.25, -0.35)))) + 0.16 * smoothstep(0.3, 0.0, length(vP - vec2(-0.25, -0.4)));
        } else if (kind < 2.5) {
          float line = exp(-vP.x * vP.x * 7.0) * smoothstep(1.0, 0.1, abs(vP.y));
          a = line * (1.0 - age * age); glow = 1.0;
          col = mix(col, vec3(1.0, 0.95, 0.8), line * line * (1.0 - age));
        } else {
          float turn = atan(vP.y, vP.x), edge = 0.62 + 0.3 * hash(vec2(floor(turn * 0.8 + seed * 6.0), seed));
          a = smoothstep(edge, edge - 0.12, r) * smoothstep(1.0, 0.75, age);
          col *= 0.75 + 0.5 * step(0.0, vP.x + vP.y * 0.6);
        }
        a *= vTint.a;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - glow));
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  scene.add(mesh)

  const sent = { start: 0, count: 0 }
  let live = 0
  return {
    emit(kind, size, alpha, x, y, z, vx, vy, vz, life, r, g, b, grav) {
      const k = (live < MAX ? live++ : Math.floor(Math.random() * MAX)) * STRIDE
      data[k] = x
      data[k + 1] = y
      data[k + 2] = z
      data[k + 3] = size
      data[k + 4] = vx
      data[k + 5] = vy
      data[k + 6] = vz
      data[k + 7] = kind
      data[k + 8] = r
      data[k + 9] = g
      data[k + 10] = b
      data[k + 11] = alpha
      data[k + 12] = 0
      data[k + 13] = 1 / life
      data[k + 14] = Math.random()
      data[k + 15] = grav
    },
    update(dt) {
      for (let i = 0; i < live; i++) {
        const k = i * STRIDE
        data[k + 12] += data[k + 13] * dt
        if (data[k + 12] >= 1) {
          live--
          data.copyWithin(k, live * STRIDE, (live + 1) * STRIDE)
          i--
          continue
        }
        const drag = data[k + 7] === PUFF ? Math.exp(-2.6 * dt) : 1
        data[k + 4] *= drag
        data[k + 5] = data[k + 5] * drag - data[k + 15] * dt
        data[k + 6] *= drag
        data[k] += data[k + 4] * dt
        data[k + 1] += data[k + 5] * dt
        data[k + 2] += data[k + 6] * dt
        if (data[k + 1] < 0.02 && data[k + 7] !== PUFF) {
          data[k + 1] = 0.02
          data[k + 4] *= 0.4
          data[k + 5] *= -0.25
          data[k + 6] *= 0.4
        }
      }
      geo.instanceCount = live
      if (!live) return
      sent.count = live * STRIDE
      buffer.updateRanges.push(sent)
      buffer.needsUpdate = true
    },
  }
})()

export const particle = (x, y, z, vx, vy, vz, l, r, g, b, gr) => cloud.emit(SPARK, 0.022, 1, x, y, z, vx, vy, vz, l, r, g, b, gr)
export const puffs = { emit: (x, y, z, vx, vy, vz, l, r, g, b, gr) => cloud.emit(PUFF, 0.42, 0.34, x, y, z, vx * 1.9, vy, vz * 1.9, l, r, g, b, gr) }
export const smoke = (x, y, z, vx, vy, vz, l, size, alpha) => cloud.emit(PUFF, size, alpha, x, y, z, vx, vy, vz, l, 0.62, 0.6, 0.62, -0.5)

export function bloodBurst(p, dir, head) {
  for (let i = head ? 22 : 11; i > 0; i--) {
    // Most of it leaves with the bullet, the rest comes back at the shooter.
    const s = rand(1.4, head ? 5 : 3.8) * (Math.random() < 0.68 ? 1 : -0.45)
    const shade = rand(0.7, 1.25)
    cloud.emit(DROP, rand(0.012, head ? 0.032 : 0.027), 1, p.x, p.y, p.z, dir.x * s + rand(-1.1, 1.1), rand(-0.2, head ? 3.4 : 2.1), dir.z * s + rand(-1.1, 1.1), rand(0.28, 0.6), 0.27 * shade, 0.012, 0.014, 9.8)
  }
  for (let i = head ? 4 : 2; i > 0; i--) cloud.emit(PUFF, rand(0.13, head ? 0.32 : 0.2), 0.62, p.x, p.y, p.z, dir.x * rand(0.4, 2.2) + rand(-0.5, 0.5), rand(-0.1, 0.8), dir.z * rand(0.4, 2.2) + rand(-0.5, 0.5), rand(0.16, 0.3), 0.24, 0.012, 0.015, 1.5)
}

const COVER = { generator: 'metal', relay: 'metal', tank: 'metal', transformer: 'metal', supplies: 'wood', pallet: 'wood', sandbags: 'stone', barricade: 'stone' }
function surfaceAt(p, ground) {
  if (ground) return Math.max(Math.abs(p.x), Math.abs(p.z)) > 18.5 ? 'snow' : 'stone'
  for (const b of blocks) if (Math.abs(p.x - b.x) < b.w / 2 + 0.1 && Math.abs(p.z - b.z) < b.d / 2 + 0.1) return COVER[b.kind]
  return 'metal'
}
// What flies off each surface: [red, green, blue] of the chips, how many, their size, the dust colour, its size and strength, and sparks.
const DEBRIS = {
  metal: { chip: [0.2, 0.21, 0.25], chips: 2, size: 0.014, dust: [0.42, 0.42, 0.46], cloud: 0.15, alpha: 0.3, sparks: 11 },
  wood: { chip: [0.3, 0.16, 0.07], chips: 10, size: 0.03, dust: [0.5, 0.38, 0.26], cloud: 0.22, alpha: 0.42, sparks: 0 },
  stone: { chip: [0.17, 0.155, 0.17], chips: 8, size: 0.017, dust: [0.46, 0.42, 0.47], cloud: 0.26, alpha: 0.46, sparks: 3 },
  snow: { chip: [0.85, 0.9, 1], chips: 9, size: 0.022, dust: [0.85, 0.9, 1], cloud: 0.34, alpha: 0.6, sparks: 0 },
}
export function impactBurst(p, kind) {
  // Another player's shot always arrives as 'box'.
  const ground = kind === 'ground' || p.y < 0.03
  const d = DEBRIS[surfaceAt(p, ground)]
  const up = ground ? 1 : 0.35
  for (let i = 0; i < d.chips; i++) {
    const shade = rand(0.7, 1.2)
    cloud.emit(CHIP, d.size * rand(0.6, 1.5), 1, p.x, p.y + 0.02, p.z, rand(-1.4, 1.4), rand(0.4, 3) * up + 0.4, rand(-1.4, 1.4), rand(0.3, 0.6), d.chip[0] * shade, d.chip[1] * shade, d.chip[2] * shade, 9.8)
  }
  for (let i = 0; i < d.sparks; i++) cloud.emit(SPARK, rand(0.006, 0.013), 1, p.x, p.y + 0.02, p.z, rand(-3.4, 3.4), rand(-0.4, 3.6), rand(-3.4, 3.4), rand(0.1, 0.32), 1, 0.52, 0.14, 8)
  if (d.sparks > 5) cloud.emit(SPARK, 0.1, 0.8, p.x, p.y, p.z, 0, 0, 0, 0.07, 1, 0.6, 0.25, 0)
  for (let i = 0; i < 3; i++) cloud.emit(PUFF, d.cloud * (0.6 + i * 0.3), d.alpha, p.x, p.y + 0.04, p.z, rand(-0.5, 0.5), rand(0.5, 1.9) * up + i * 0.35 * up, rand(-0.5, 0.5), rand(0.28, 0.55), d.dust[0], d.dust[1], d.dust[2], 0.6)
  if (ground) stamp(p.x, p.z, rand(0.13, 0.2), 3, 14)
}
export function riseDust(x, z) {
  for (let i = 0; i < 14; i++) cloud.emit(CHIP, rand(0.018, 0.05), 1, x + rand(-0.45, 0.45), 0.05, z + rand(-0.45, 0.45), rand(-1, 1), rand(1.2, 3), rand(-1, 1), rand(0.5, 0.9), 0.24, 0.2, 0.23, 8)
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    cloud.emit(PUFF, rand(0.4, 0.6), 0.36, x + Math.cos(a) * 0.3, 0.14, z + Math.sin(a) * 0.3, Math.cos(a) * 1.1, rand(0.2, 0.7), Math.sin(a) * 1.1, rand(0.7, 1.2), 0.46, 0.41, 0.48, -0.1)
  }
}

const TRACERS = 18
const tracerLine = new THREE.InstancedInterleavedBuffer(new Float32Array(TRACERS * 8), 8, 1).setUsage(THREE.DynamicDrawUsage)
const tracerMesh = (() => {
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  geo.setAttribute('aFrom', new THREE.InterleavedBufferAttribute(tracerLine, 4, 0))
  geo.setAttribute('aTo', new THREE.InterleavedBufferAttribute(tracerLine, 4, 4))
  geo.instanceCount = TRACERS
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    // A streak that leaves the muzzle and stretches out to the hit, instead of a solid rod.
    vertexShader: `attribute vec4 aFrom, aTo; varying vec2 vP; varying float vFade;
      void main(){
        float t = aFrom.w, len = max(distance(aFrom.xyz, aTo.xyz), 0.01);
        float head = min(1.0, t * 1.5), tail = clamp(t * 1.5 - 0.55, 0.0, 1.0);
        vec4 a = modelViewMatrix * vec4(mix(aFrom.xyz, aTo.xyz, tail), 1.0);
        vec4 b = modelViewMatrix * vec4(mix(aFrom.xyz, aTo.xyz, head), 1.0);
        vec4 mv = mix(a, b, position.y);
        vec3 side = normalize(cross(b.xyz - a.xyz + vec3(1e-5), mv.xyz));
        mv.xyz += side * position.x * (0.008 + 0.0022 * -mv.z);
        vP = position.xy; vFade = t < 1.0 ? 1.0 - t * t : 0.0;
        gl_Position = t < 1.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `varying vec2 vP; varying float vFade;
      void main(){
        float core = exp(-vP.x * vP.x * 14.0), glow = exp(-vP.x * vP.x * 3.5) - 0.03;
        float a = vFade * smoothstep(0.0, 0.85, vP.y) * smoothstep(1.0, 0.97, vP.y);
        gl_FragColor = vec4(mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.92, 0.74), core), a * (core * 0.95 + glow * 0.4));
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 4
  scene.add(mesh)
  return mesh
})()
tracerLine.array.fill(1)
let tracerNext = 0
export function tracer(a, b) {
  const k = tracerNext * 8
  tracerNext = (tracerNext + 1) % TRACERS
  tracerLine.array.set([a.x, a.y, a.z, 0, b.x, b.y, b.z, 0], k)
  tracerMesh.visible = true
}
function updateTracers(dt) {
  if (!tracerMesh.visible) return
  let live = false
  for (let k = 3; k < tracerLine.array.length; k += 8) {
    if (tracerLine.array[k] >= 1) continue
    live = true
    tracerLine.array[k] = Math.min(1, tracerLine.array[k] + dt / 0.085)
  }
  tracerMesh.visible = live
  tracerLine.needsUpdate = true
}

/** Four stains in a 2x2 sheet: three blood splashes and a bullet scar. */
const stainTex = canvasTexture(512, (g, s) => {
  const half = s / 2
  for (let cell = 0; cell < 4; cell++) {
    g.save()
    g.translate((cell % 2) * half + half / 2, (cell >> 1) * half + half / 2)
    if (cell === 3) {
      const gr = g.createRadialGradient(0, 0, 2, 0, 0, half * 0.4)
      gr.addColorStop(0, 'rgba(12,10,14,0.95)')
      gr.addColorStop(0.3, 'rgba(24,20,26,0.7)')
      gr.addColorStop(1, 'rgba(30,26,34,0)')
      g.fillStyle = gr
      g.fillRect(-half / 2, -half / 2, half, half)
      g.strokeStyle = 'rgba(12,10,14,0.85)'
      for (let i = 0; i < 9; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0.2, 0.44) * half
        g.lineWidth = rand(1.5, 4)
        g.beginPath()
        g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8)
        g.lineTo(Math.cos(a + 0.18) * r * 0.55, Math.sin(a + 0.18) * r * 0.55)
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
        g.stroke()
      }
    } else {
      // A lopsided pool, short runs the way it was thrown, and drops beyond them.
      const blobs = []
      const heading = rand(0, Math.PI * 2)
      const at = (a, d, r) => blobs.push([Math.cos(a) * d * half, Math.sin(a) * d * half, r * half])
      for (let i = 0; i < 16; i++) at(heading + rand(-1.3, 1.3), rand(0, 0.15), rand(0.05, 0.12))
      for (let i = 0; i < 6; i++) {
        const a = heading + rand(-0.8, 0.8), far = rand(0.2, 0.32), thick = rand(0.024, 0.045)
        for (let d = 0.08; d < far; d += thick * 0.4) at(a, d, thick * (1 - (0.45 * d) / far))
      }
      for (let i = 0; i < 26; i++) at(heading + rand(-1, 1) * (i < 16 ? 0.9 : Math.PI), rand(0.2, 0.45), rand(0.005, 0.024))
      // The dried rim, then the wet middle.
      for (const [colour, inset] of [['#26020a', 0], ['#4f0410', 2.2], ['#690613', 7]]) {
        g.fillStyle = colour
        for (const [x, y, r] of blobs) {
          if (r <= inset) continue
          g.beginPath()
          g.arc(x, y, r - inset, 0, Math.PI * 2)
          g.fill()
        }
      }
    }
    g.restore()
  }
})
stainTex.anisotropy = 4
const DECALS = 72
const stains = Array.from({ length: DECALS }, () => ({ x: 0, z: 0, size: 0, wide: 1, turn: 0, age: 1, life: 0 }))
const stainInfo = new THREE.InstancedBufferAttribute(new Float32Array(DECALS * 2), 2).setUsage(THREE.DynamicDrawUsage)
const stainMesh = (() => {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  geo.setAttribute('aStain', stainInfo)
  const mat = new THREE.MeshLambertMaterial({ map: stainTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
  mat.customProgramCacheKey = () => 'stain'
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aStain; varying float vFade;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFade = aStain.x; vMapUv = (uv + vec2(mod(aStain.y, 2.0), 1.0 - floor(aStain.y * 0.5))) * 0.5;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vFade;')
  }
  const mesh = new THREE.InstancedMesh(geo, mat, DECALS)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.instanceMatrix.array.fill(0)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  mesh.renderOrder = 1
  mesh.visible = false
  scene.add(mesh)
  return mesh
})()
let decalNext = 0
function placeStain(i) {
  const s = stains[i]
  // Blood spreads for a moment after it lands.
  const grown = s.size * (0.55 + 0.45 * Math.min(1, s.age / 0.22))
  _m.compose(_a.set(s.x, 0.012 + i * 0.0001, s.z), _q.setFromEuler(_e.set(0, s.turn, 0)), _b.set(grown, 1, grown * s.wide))
  _m.toArray(stainMesh.instanceMatrix.array, i * 16)
  stainInfo.array[i * 2] = Math.min(1, s.life / 5) * 0.94
}
function stamp(x, z, size, cell, life) {
  if (Math.abs(x) > 19 || Math.abs(z) > 19) return
  const i = decalNext
  decalNext = (decalNext + 1) % DECALS
  Object.assign(stains[i], { x, z, size, wide: rand(0.75, 1.25), turn: Math.random() * Math.PI * 2, age: 0, life })
  stainInfo.array[i * 2 + 1] = cell
  placeStain(i)
  stainMesh.instanceMatrix.needsUpdate = stainInfo.needsUpdate = true
  stainMesh.visible = true
}
export const splat = (x, z, size) => stamp(x, z, size * 1.35, Math.floor(Math.random() * 3), 45)
function updateDecals(dt) {
  if (!stainMesh.visible) return
  let live = false
  for (let i = 0; i < DECALS; i++) {
    const s = stains[i]
    if (s.life <= 0) continue
    live = true
    s.life -= dt
    s.age += dt
    if (s.life < 5 || s.age < 0.3) {
      placeStain(i)
      stainMesh.instanceMatrix.needsUpdate = stainInfo.needsUpdate = true
    }
  }
  stainMesh.visible = live
}

/** Small solid things that tumble and land: gore and spent brass. */
export function makeDebris(geo, count, material, ground, onLand) {
  const mesh = new THREE.InstancedMesh(geo, material, count)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.instanceMatrix.array.fill(0)
  mesh.setColorAt(0, new THREE.Color(1, 1, 1))
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage)
  // Visible until the first update, so the warm-up frame in game.js reaches it.
  mesh.frustumCulled = false
  scene.add(mesh)
  const items = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, spin: 0, size: 1, life: 0, landed: false }))
  let next = 0
  return {
    mesh,
    throw(x, y, z, vx, vy, vz, spin, size, life, r, g, b) {
      const m = items[next]
      mesh.instanceColor.array[next * 3] = r
      mesh.instanceColor.array[next * 3 + 1] = g
      mesh.instanceColor.array[next * 3 + 2] = b
      mesh.instanceColor.needsUpdate = true
      next = (next + 1) % count
      m.x = x
      m.y = y
      m.z = z
      m.vx = vx
      m.vy = vy
      m.vz = vz
      m.rx = Math.random() * 6
      m.ry = Math.random() * 6
      m.rz = Math.random() * 6
      m.spin = spin
      m.size = size
      m.life = life
      m.landed = false
      mesh.visible = true
    },
    update(dt) {
      if (!mesh.visible) return
      let live = false
      for (let i = 0; i < count; i++) {
        const m = items[i]
        if (m.life <= 0) continue
        live = true
        m.life -= dt
        m.vy -= 9.8 * dt
        m.x += m.vx * dt
        m.y += m.vy * dt
        m.z += m.vz * dt
        if (m.y < ground) {
          m.y = ground
          m.vy *= -0.3
          m.vx *= 0.55
          m.vz *= 0.55
          m.spin *= 0.5
          if (!m.landed) {
            m.landed = true
            onLand?.(m)
          }
        }
        m.rx += m.spin * dt
        m.rz += m.spin * 0.7 * dt
        _m.compose(_a.set(m.x, m.y, m.z), _q.setFromEuler(_e.set(m.rx, m.ry, m.rz)), _b.setScalar(m.size * Math.max(0, Math.min(1, m.life / 0.35))))
        _m.toArray(mesh.instanceMatrix.array, i * 16)
      }
      mesh.instanceMatrix.needsUpdate = true
      mesh.visible = live
    },
  }
}

const gibGeo = (() => {
  const geo = new THREE.IcosahedronGeometry(0.05, 1)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const lump = 1 + 0.3 * Math.sin(x * 90 + 1) * Math.cos(z * 80) + 0.2 * Math.sin(y * 110)
    pos.setXYZ(i, x * lump * 1.25, y * lump * 0.7, z * lump * 0.85)
  }
  const norm = geo.getAttribute('normal')
  for (let i = 0; i < pos.count; i++) {
    _a.fromBufferAttribute(pos, i).normalize()
    norm.setXYZ(i, _a.x, _a.y, _a.z)
  }
  return geo
})()
const gore = makeDebris(gibGeo, 54, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 0.03, m => {
  if (Math.random() < 0.6) splat(m.x, m.z, rand(0.2, 0.36))
})
export function gibBurst(x, y, z) {
  for (let i = 0; i < 9; i++) {
    const bone = i % 4 === 3, shade = rand(0.7, 1.3)
    gore.throw(
      x + rand(-0.1, 0.1), y, z + rand(-0.1, 0.1), rand(-2.4, 2.4), rand(1.5, 4.5), rand(-2.4, 2.4), rand(-12, 12), rand(0.4, 1.05) * (bone ? 0.7 : 1), rand(1.4, 2.4),
      (bone ? 0.42 : 0.15) * shade, (bone ? 0.33 : 0.008) * shade, (bone ? 0.25 : 0.01) * shade,
    )
  }
  _a.set(x, y, z)
  _b.set(0, 1, 0)
  bloodBurst(_a, _b, true)
}

const zoneUniforms = { uTime: { value: 0 }, uCharge: { value: 0 }, uHot: { value: 0 } }
const ZONE_VERTEX = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
export const zoneGroup = new THREE.Group()
const zoneDisc = new THREE.Mesh(
  new THREE.CircleGeometry(ZONE_R, 72),
  new THREE.ShaderMaterial({
    uniforms: zoneUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: ZONE_VERTEX,
    fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uCharge; uniform float uHot;
      float line(float d, float w){ float px = fwidth(d); return 1.0 - smoothstep(w, w + px * 1.5, abs(d)); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
        float turn = (atan(p.y, p.x) + 3.14159265) / 6.2831853;
        float edge = line(r - 0.975, 0.012);
        float glow = smoothstep(0.55, 0.97, r) * 0.16;
        // Sixty lamps around the rim fill as the transmission goes out.
        float lamp = smoothstep(0.10, 0.18, abs(fract(turn * 60.0) - 0.5) * -1.0 + 0.5) * smoothstep(0.012, 0.0, abs(r - 0.905) - 0.022);
        float lit = step(floor(turn * 60.0) / 60.0, uCharge - 0.001);
        float tip = lit * smoothstep(0.05, 0.0, uCharge - turn);
        // Radio waves spreading from the middle.
        float wave = fract(r * 2.2 - uTime * (0.35 + 0.45 * uHot));
        float pulse = smoothstep(0.70, 0.97, wave) * smoothstep(1.0, 0.97, wave) * smoothstep(0.88, 0.60, r) * smoothstep(0.06, 0.20, r);
        float mast = line(r - 0.075, 0.010) + smoothstep(0.034, 0.024, r);
        float a = edge * 0.95 + glow + lamp * (0.16 + 0.84 * lit) + tip * lamp * 0.6 + pulse * (0.26 + 0.24 * uHot) + mast * 0.5;
        vec3 col = mix(vec3(1.0, 0.25, 0.07), vec3(1.0, 0.44, 0.15), clamp(lamp * lit + pulse * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  }),
)
zoneDisc.rotation.x = -Math.PI / 2
zoneDisc.position.y = 0.04
const zoneWallGeo = new THREE.CylinderGeometry(ZONE_R, ZONE_R, 3.2, 72, 1, true)
zoneWallGeo.translate(0, 1.6, 0)
const zoneWall = new THREE.Mesh(
  zoneWallGeo,
  new THREE.ShaderMaterial({
    uniforms: zoneUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: ZONE_VERTEX,
    fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uHot;
      float hash(float n){ return fract(sin(n * 127.1) * 43758.5453); }
      void main(){
        float y = clamp(vUv.y, 0.0, 1.0), id = floor(vUv.x * 120.0), x = abs(fract(vUv.x * 120.0) - 0.5);
        // A row of signal bars that jump with the broadcast.
        float beat = floor(uTime * 9.0), k = fract(uTime * 9.0);
        float level = mix(hash(id + beat * 0.37), hash(id + (beat + 1.0) * 0.37), k) * (0.5 + 0.5 * sin(id * 0.21 + uTime * 2.2));
        float top = 0.03 + (0.09 + 0.17 * uHot) * level;
        float bar = smoothstep(0.36, 0.26, x) * smoothstep(top, top - 0.008, y) * (0.35 + 0.65 * y / top);
        float rise = fract(y * 1.6 - uTime * (0.25 + 0.3 * uHot));
        // Fades out below eye level, or it would sweep a band across the view from inside the ring.
        float ripple = smoothstep(0.80, 0.93, rise) * smoothstep(1.0, 0.93, rise) * smoothstep(0.42, 0.1, y);
        float haze = pow(1.0 - y, 5.0) * (0.07 + 0.06 * uHot);
        gl_FragColor = vec4(mix(vec3(1.0, 0.27, 0.08), vec3(1.0, 0.42, 0.14), bar), bar * (0.42 + 0.2 * uHot) + ripple * (0.13 + 0.16 * uHot) + haze);
        #include <colorspace_fragment>
      }`,
  }),
)
zoneGroup.add(zoneDisc, zoneWall)
zoneGroup.visible = false
scene.add(zoneGroup)

const CREAM = 0xbdb6a8, TEAL = 0x35d9bb, SLATE = 0x2b3340, EMBER = 0xff6a1c, LIVE = 0xff2a1a, ICE = 0x86b6ff

function medkitGeo() {
  const shell = [], trim = [], glow = []
  for (const y of [-0.105, 0.105]) pushBlock(shell, 0.62, 0.196, 0.30, 0.045, CREAM, 0, y, 0)
  pushBlock(trim, 0.60, 0.03, 0.285, 0.006, SLATE)
  for (const x of [-0.27, 0.27]) for (const y of [-0.165, 0.165]) pushBlock(trim, 0.10, 0.09, 0.315, 0.03, 0x1f8f7c, x, y, 0)
  for (const x of [-0.10, 0.10]) pushBlock(trim, 0.03, 0.075, 0.035, 0.008, SLATE, x, 0.24, 0)
  pushBlock(trim, 0.25, 0.034, 0.045, 0.012, SLATE, 0, 0.272, 0)
  for (const side of [-1, 1]) {
    for (const x of [-0.19, 0.19]) pushBlock(trim, 0.045, 0.075, 0.02, 0.006, 0x8b97a6, x, 0, side * 0.152)
    pushBlock(trim, 0.215, 0.215, 0.012, 0.004, 0xffffff, 0, 0, side * 0.153)
    pushBlock(glow, 0.165, 0.056, 0.012, 0.003, TEAL, 0, 0, side * 0.160)
    pushBlock(glow, 0.056, 0.165, 0.012, 0.003, TEAL, 0, 0, side * 0.160)
  }
  return joinFinishes([{ parts: shell, rough: 0.55, glow: 0.10 }, { parts: trim, rough: 0.5, metal: 0.1, glow: 0.05 }, { parts: glow, rough: 0.4, glow: 1.2 }])
}

function overclockGeo() {
  const shell = [], trim = [], glow = []
  pushBlock(shell, 0.52, 0.34, 0.30, 0.03, 0x39424f, 0, -0.04, 0)
  pushBlock(shell, 0.55, 0.075, 0.33, 0.02, 0x4b5667, 0, 0.155, 0)
  for (const y of [-0.185, 0.06]) pushBlock(trim, 0.535, 0.028, 0.315, 0.006, 0x1b2028, 0, y, 0)
  for (const x of [-0.10, 0.10]) pushBlock(trim, 0.028, 0.06, 0.03, 0.007, 0x1b2028, x, 0.215, 0)
  pushBlock(trim, 0.24, 0.028, 0.04, 0.01, 0x8d98aa, 0, 0.25, 0)
  pushBlock(trim, 0.03, 0.12, 0.09, 0.008, 0x8d98aa, 0.275, 0.09, 0)
  // Charged cells down both ends
  for (const x of [-0.262, 0.262]) for (let i = -1; i <= 1; i++) pushBlock(glow, 0.02, 0.15, 0.05, 0.008, EMBER, x, -0.065, i * 0.085)
  const bolt = [[0.030, 0.105], [-0.062, -0.022], [-0.008, -0.022], [-0.030, -0.125], [0.066, 0.018], [0.010, 0.018]]
  for (const side of [-1, 1]) {
    pushBlock(trim, 0.23, 0.215, 0.012, 0.004, 0x1b2028, 0, -0.063, side * 0.150)
    const from = glow.length
    pushProfile(glow, bolt.map(([x, y]) => [x, y * 0.82 - 0.054]), 0.014, 0.003, 0xffa03a, side * 0.158)
    for (const part of glow.slice(from)) part.matrix.premultiply(_m.makeRotationY(-Math.PI / 2))
    for (const x of [-0.185, 0.185]) for (let i = 0; i < 3; i++) pushBlock(trim, 0.075, 0.016, 0.012, 0.003, EMBER, x, -0.115 + i * 0.05, side * 0.151, 0, 0, 0.5)
  }
  return joinFinishes([{ parts: shell, rough: 0.45, metal: 0.45, glow: 0.12 }, { parts: trim, rough: 0.5, metal: 0.2, glow: 0.12 }, { parts: glow, rough: 0.4, glow: 1.3 }])
}

/** A flat eight-sided slab, standing in for a cylinder. */
function pushDisc(list, r, h, color, x, y, z) {
  const from = list.length
  const rim = Array.from({ length: 8 }, (_, i) => (i + 0.5) * Math.PI / 4)
  pushProfile(list, rim.map(a => [Math.cos(a) * r, Math.sin(a) * r]), h, Math.min(0.008, h * 0.25), color)
  for (const part of list.slice(from)) part.matrix.premultiply(_m.makeRotationZ(Math.PI / 2)).premultiply(_m.makeTranslation(x, y, z))
}

function micGeo() {
  const shell = [], trim = [], glow = []
  pushDisc(shell, 0.16, 0.04, 0x39424f, 0, -0.26, 0)
  pushDisc(shell, 0.028, 0.2, 0x8d98aa, 0, -0.15, 0)
  // An old broadcast microphone: a slotted head that is round at both ends, held in a yoke, with its red light on.
  pushBlock(trim, 0.34, 0.035, 0.05, 0.012, SLATE, 0, -0.055, 0)
  for (const x of [-0.165, 0.165]) pushBlock(trim, 0.028, 0.2, 0.045, 0.01, SLATE, x, 0.035, 0)
  for (const [i, r] of [0.085, 0.125, 0.14, 0.14, 0.14, 0.14, 0.125, 0.085].entries()) {
    const y = -0.005 + i * 0.045
    if (i === 3) pushDisc(glow, 0.148, 0.045, LIVE, 0, y, 0)
    else pushDisc(shell, r, 0.03, 0x7c8694, 0, y, 0)
    pushDisc(trim, r * 0.86, 0.046, 0x171b23, 0, y, 0)
  }
  return joinFinishes([{ parts: shell, rough: 0.35, metal: 0.6, glow: 0.14 }, { parts: trim, rough: 0.5, metal: 0.2, glow: 0.1 }, { parts: glow, rough: 0.4, glow: 0.9 }])
}

function coinsGeo() {
  const coin = [], edge = []
  for (const [x, z, n] of [[-0.12, 0.05, 6], [0.13, 0.08, 4], [0.03, -0.14, 8]]) {
    for (let i = 0; i < n; i++) pushDisc(i % 2 ? edge : coin, i % 2 ? 0.112 : 0.122, 0.045, i % 2 ? 0xb8620c : 0xc98f22, x, -0.22 + i * 0.045, z)
  }
  return joinFinishes([{ parts: coin, rough: 0.35, metal: 0.5, glow: 0.35 }, { parts: edge, rough: 0.4, glow: 0.5 }])
}

function towerGeo() {
  const steel = [], glow = []
  pushBlock(steel, 0.44, 0.04, 0.44, 0.01, 0x39424f, 0, -0.27, 0)
  for (const x of [-1, 1]) for (const z of [-1, 1]) pushBlock(steel, 0.032, 0.68, 0.032, 0.006, 0x7c8694, x * 0.1, 0.07, z * 0.1, z * -0.2, 0, x * 0.2)
  for (const [y, w] of [[-0.12, 0.3], [0.05, 0.23], [0.22, 0.16]]) {
    for (const side of [-1, 1]) {
      pushBlock(steel, w, 0.024, 0.024, 0.005, 0x66707e, 0, y, side * w / 2)
      pushBlock(steel, 0.024, 0.024, w, 0.005, 0x66707e, side * w / 2, y, 0)
    }
  }
  pushBlock(steel, 0.024, 0.16, 0.024, 0.005, 0x7c8694, 0, 0.44, 0)
  pushDisc(glow, 0.05, 0.08, ICE, 0, 0.54, 0)
  for (const [y, r] of [[0.4, 0.13], [0.47, 0.09]]) pushDisc(glow, r, 0.018, ICE, 0, y, 0)
  return joinFinishes([{ parts: steel, rough: 0.45, metal: 0.45, glow: 0.16 }, { parts: glow, rough: 0.4, glow: 1 }])
}

function crossGeo() {
  const shell = [], glow = []
  pushBlock(shell, 0.2, 0.6, 0.16, 0.03, 0x8f897e)
  pushBlock(shell, 0.6, 0.2, 0.155, 0.03, 0x8f897e)
  for (const side of [-1, 1]) {
    pushBlock(glow, 0.12, 0.52, 0.02, 0.005, TEAL, 0, 0, side * 0.08)
    pushBlock(glow, 0.52, 0.12, 0.02, 0.005, TEAL, 0, 0, side * 0.08)
  }
  return joinFinishes([{ parts: shell, rough: 0.55, glow: 0.05 }, { parts: glow, rough: 0.4, glow: 0.9 }])
}

const crateGeo = medkitGeo()
const beaconTime = { value: 0 }
/** A column of light that thins out overhead, and rings spreading over the ground. */
const beaconGeo = (() => {
  const verts = [], parts = []
  const N = 20
  const push = (a, r, y, kind) => {
    verts.push(Math.cos(a) * r, y, Math.sin(a) * r)
    parts.push(kind, kind ? r / 0.95 : y / 5)
  }
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2
    for (const [t, top] of [[a, 0], [a, 1], [b, 0], [b, 0], [a, 1], [b, 1]]) push(t, top ? 0.3 : 0.13, top * 5, 0)
    for (const [t, r] of [[a, 0], [b, 0.95], [a, 0.95]]) push(t, r, 0.035, 1)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 2))
  return geo
})()
/** `shine` makes the column brighter and carries it higher, for something worth crossing the yard for. */
const beaconMaterial = (hex, shine = 1) => new THREE.ShaderMaterial({
  uniforms: { uTime: beaconTime, uColor: { value: new THREE.Color(hex) }, uShine: { value: shine } },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec2 aPart; varying vec2 vPart; varying float vEdge;
    void main(){
      vPart = aPart; vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * vec3(position.x, 0.0, position.z) + vec3(1e-5));
      vEdge = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `varying vec2 vPart; varying float vEdge; uniform float uTime; uniform vec3 uColor; uniform float uShine;
    void main(){
      float v = clamp(vPart.y, 0.0, 1.0), a;
      if (vPart.x > 0.5) {
        float ring = fract(v - uTime * 0.45);
        a = (1.0 - v) * (0.16 + 0.75 * smoothstep(0.8, 0.98, ring) * smoothstep(1.0, 0.98, ring));
      } else {
        float mote = smoothstep(0.90, 1.0, fract(v * 3.0 - uTime * 0.4));
        // It starts above the thing it points at, or it would wash the colour and shape out of it.
        a = pow(1.0 - v, 2.2 / uShine) * vEdge * vEdge * (0.20 + 0.22 * mote) * uShine * smoothstep(0.07, 0.24, v);
      }
      gl_FragColor = vec4(uColor, a);
      #include <colorspace_fragment>
    }`,
})
const crateMat = finishMaterial(false)
const CRATE_LOOK = {
  med: { geo: crateGeo, beacon: beaconMaterial(TEAL) },
  oc: { geo: overclockGeo(), beacon: beaconMaterial(0xff8a2e), column: beaconMaterial(0xff7a1e, 2.4) },
  mic: { geo: micGeo(), column: beaconMaterial(0xff2a22, 2.4) },
  prime: { geo: coinsGeo(), column: beaconMaterial(0xffd21e, 2.4) },
  air: { geo: towerGeo(), column: beaconMaterial(0x5c9dff, 2.4) },
  call: { geo: crossGeo(), column: beaconMaterial(TEAL, 2.4) },
}
/** Something to walk over, and the light that says where it is. `squad` is a drop, with a column that carries across the yard. */
export function crateModel(kind, squad = false) {
  const look = CRATE_LOOK[kind] || CRATE_LOOK.med
  const root = new THREE.Group()
  const box = new THREE.Mesh(look.geo, crateMat)
  box.position.y = 0.45
  box.castShadow = true
  const beacon = new THREE.Mesh(beaconGeo, squad ? look.column : look.beacon)
  // Tall enough to be seen over a crowd.
  if (squad) {
    beacon.scale.set(1.5, 1.8, 1.5)
    box.scale.setScalar(1.3)
  }
  root.add(box, beacon)
  return { root, box }
}
export const crateViews = new Map()
export function crateView(c) {
  let v = crateViews.get(c.id)
  if (v) return v
  const { root, box } = crateModel(c.kind)
  root.position.set(c.x, 0, c.z)
  scene.add(root)
  v = { root, box }
  crateViews.set(c.id, v)
  return v
}

export function updateCrates(W, clock, dt) {
  beaconTime.value = clock
  for (const c of W.crates.values()) {
    const v = crateView(c)
    v.box.position.y = 0.45 + Math.sin(clock * 2 + c.id) * 0.05
    v.box.rotation.y += dt * 0.9
  }
  for (const [id, v] of crateViews) {
    if (W.crates.has(id)) continue
    scene.remove(v.root)
    crateViews.delete(id)
  }
}

export function updateZone(W, clock, dt) {
  zoneGroup.visible = !!W.zone
  if (W.zone) {
    zoneGroup.position.x = damp(zoneGroup.position.x, W.zone.x, 6, dt)
    zoneGroup.position.z = damp(zoneGroup.position.z, W.zone.z, 6, dt)
    if (Math.hypot(zoneGroup.position.x - W.zone.x, zoneGroup.position.z - W.zone.z) > 6) zoneGroup.position.set(W.zone.x, 0, W.zone.z)
    zoneUniforms.uTime.value = clock
    zoneUniforms.uCharge.value = W.zone.charge
    zoneUniforms.uHot.value = damp(zoneUniforms.uHot.value, W.zone.hot ? 1 : 0, 5, dt)
  }
}

export function updateFx(dt) {
  updateAmbient()
  cloud.update(dt)
  updateDecals(dt)
  gore.update(dt)
  updateTracers(dt)
}
