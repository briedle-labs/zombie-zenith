import * as THREE from 'three'
import { clamp, damp } from '../rules.js'
import { makeGun } from '../art/gun.js'
import { NOISE, ambient, makeDebris, smoke } from './fx.js'
import { camera, rand, renderer, scene } from './stage.js'

const _v = new THREE.Vector3()
const _side = new THREE.Vector3()

export const torch = new THREE.SpotLight(0xfff0d3, 0, 30, 0.54, 0.85, 1.25)
torch.position.set(0.12, -0.12, -0.75)
torch.target.position.set(0, -0.12, -6)
camera.add(torch, torch.target)

export const gunRig = new THREE.Group()
camera.add(gunRig)
const gun = makeGun()
gunRig.add(gun)
gunRig.visible = false
export const { muzzle, rig: sightRig } = gun.userData
const { port, magazine, leftArm, gunMat, sightY } = gun.userData
const hipPos = sightRig.position.clone()
const hipRot = sightRig.rotation.clone()
export const ADS_FOV = 54

// Steel needs something to reflect: a small dusk sky with the sun low in the north.
gunMat.envMap = (() => {
  const W = 128, H = 64
  const data = new Uint16Array(W * H * 4)
  const at = new THREE.Vector3(), sun = new THREE.Vector3(0.365, 0.289, -0.914).normalize()
  const ground = new THREE.Color(0x2a2233), low = new THREE.Color(0xff9a5c), high = new THREE.Color(0x4a4f8c), c = new THREE.Color()
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const lat = ((y + 0.5) / H - 0.5) * Math.PI, lon = ((x + 0.5) / W - 0.5) * Math.PI * 2
      at.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon))
      const facing = Math.max(0, at.dot(sun))
      if (at.y < 0) c.copy(ground).multiplyScalar(1 + at.y * 0.6)
      else c.copy(low).lerp(high, Math.min(1, at.y * 2.4 + (1 - facing) * 0.35)).multiplyScalar(0.8 + 0.7 * facing + 6 * facing ** 60)
      const k = (y * W + x) * 4
      data[k] = THREE.DataUtils.toHalfFloat(c.r)
      data[k + 1] = THREE.DataUtils.toHalfFloat(c.g)
      data[k + 2] = THREE.DataUtils.toHalfFloat(c.b)
      data[k + 3] = THREE.DataUtils.toHalfFloat(1)
    }
  }
  const sky = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping)
  sky.minFilter = sky.magFilter = THREE.LinearFilter
  sky.needsUpdate = true
  const maker = new THREE.PMREMGenerator(renderer)
  const { texture } = maker.fromEquirectangular(sky)
  maker.dispose()
  sky.dispose()
  return texture
})()

/** One card facing the shooter and two along the barrel. The shader draws a different flame for each shot. */
const flashUniforms = { uSeed: { value: 0 }, uAge: { value: 0 } }
export const flash = (() => {
  const verts = [], uvs = [], jet = []
  const card = (corners, kind) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      verts.push(...corners[i])
      uvs.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0)
      jet.push(kind)
    }
  }
  const R = 0.19, L = 0.42, S = 0.075
  card([[-R, -R, 0], [R, -R, 0], [R, R, 0], [-R, R, 0]], 0)
  card([[0, -S, 0.03], [0, -S, -L], [0, S, -L], [0, S, 0.03]], 1)
  card([[-S, 0, 0.03], [-S, 0, -L], [S, 0, -L], [S, 0, 0.03]], 1)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('aJet', new THREE.Float32BufferAttribute(jet, 1))
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: flashUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float aJet; varying vec2 vUv; varying float vJet; void main(){ vUv = uv; vJet = aJet; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; varying float vJet; uniform float uSeed; uniform float uAge;
      ${NOISE}
      void main(){
        float heat;
        if (vJet > 0.5) {
          float x = vUv.x, y = abs(vUv.y * 2.0 - 1.0);
          float reach = 0.55 + 0.45 * hash(vec2(uSeed, 3.0));
          float width = 0.002 + sqrt(clamp(x * 7.0, 0.0, 1.0)) * (1.0 - smoothstep(0.1, reach, x)) * (0.75 + 0.5 * noise(vec2(x * 9.0 - uSeed * 7.0, uSeed)));
          heat = smoothstep(width, width * 0.15, y) * (1.0 - smoothstep(0.2, reach, x)) * 0.85;
        } else {
          vec2 p = vUv * 2.0 - 1.0; float r = length(p) * (1.0 + 0.5 * uAge), turn = atan(p.y, p.x);
          // Gas leaves the brake through ports on both sides and the top.
          float ports = pow(abs(cos(turn)), 5.0) + 0.75 * pow(max(0.0, sin(turn)), 9.0);
          float tongues = 0.30 + 0.42 * ports * (0.6 + 0.8 * hash(vec2(floor(turn * 0.955), uSeed))) + 0.34 * noise(vec2(turn * 2.2 + uSeed * 17.0, uSeed * 5.0));
          heat = pow(clamp(1.0 - r / tongues, 0.0, 1.0), 1.25) * (0.75 + 0.5 * noise(p * 5.0 + uSeed * 29.0));
          heat += 0.9 * exp(-r * r * 42.0) + 0.07 * smoothstep(1.0, 0.0, r);
        }
        heat *= 1.0 - uAge * 0.75;
        vec3 col = mix(vec3(1.0, 0.24, 0.04), vec3(1.0, 0.62, 0.20), smoothstep(0.05, 0.45, heat));
        col = mix(col, vec3(1.0, 0.95, 0.82), smoothstep(0.45, 0.95, heat));
        gl_FragColor = vec4(col, clamp(heat * 1.5, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 5
  return mesh
})()
muzzle.add(flash)
export const muzzleLight = new THREE.PointLight(0xffa35a, 0, 10, 2)
// Hiding a light with the gun forces new shaders when a player starts spectating.
scene.add(muzzleLight)

const brass = makeDebris(new THREE.CylinderGeometry(0.0028, 0.0034, 0.017, 7), 16, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.35 }), 0.01)

const held = { dt: 0, sprint: 0, breath: 0, yaw: 0, roll: 0, yawTo: 0, rollTo: 0, reviving: 0, ads: 0 }
const ease = (t, a, b) => {
  const k = clamp((t - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}
const bump = (t, at, rise, fall) => ease(t, at - rise, at) - ease(t, at, at + fall)

/** Hold the gun where this frame's movement, aim and reload put it. */
export function poseGun(me, state, bobX, bobY) {
  const { dt } = held
  const a = held.ads = me.ads
  const hip = 1 - 0.85 * a
  held.sprint = damp(held.sprint, me.sprint ? 1 : 0, 11, dt)
  held.reviving = damp(held.reviving, me.reviving || me.using ? 1 : 0, 9, dt)
  held.yaw = damp(held.yaw, held.yawTo, 34, dt)
  held.roll = damp(held.roll, held.rollTo, 34, dt)
  held.yawTo = damp(held.yawTo, 0, 13, dt)
  held.rollTo = damp(held.rollTo, 0, 13, dt)
  held.breath += dt
  const run = held.sprint
  const swayX = clamp(me.swayX, -140, 140), swayY = clamp(me.swayY, -140, 140)

  gunRig.position.set(
    (bobX * (0.5 + run * 0.7) - swayX * 0.0004 + Math.sin(held.breath * 0.9) * 0.0016) * hip,
    (bobY * (0.6 + run * 0.5) + swayY * 0.0003 + Math.sin(held.breath * 1.7) * 0.0022) * hip - me.raise * 0.42 - held.reviving * 0.22,
    me.kick * 0.035,
  )
  gunRig.rotation.set(me.kick * 0.045 * hip, swayX * 0.0006 * hip, 0)

  // The reload sound clicks at 62% and 90%: the new magazine seats, then the bolt goes home.
  const t = me.reload > 0 ? 1 - me.reload / me.reloadLen : 0
  const tilt = ease(t, 0, 0.16) - ease(t, 0.76, 0.98)
  const grab = ease(t, 0.02, 0.13) - ease(t, 0.68, 0.86)
  const away = ease(t, 0.12, 0.32) - ease(t, 0.38, 0.62)
  const seat = bump(t, 0.63, 0.03, 0.09), bolt = bump(t, 0.9, 0.03, 0.08)

  sightRig.position.set(
    hipPos.x * (1 - a) - tilt * 0.035 - run * 0.035,
    hipPos.y + (-sightY - hipPos.y) * a + tilt * 0.030 + seat * 0.016 - bolt * 0.006 - run * 0.045,
    hipPos.z + a * 0.05 + tilt * 0.02 + run * 0.05 + bolt * 0.014,
  )
  sightRig.rotation.set(
    hipRot.x * (1 - a) + tilt * 0.17 + seat * 0.045 + bolt * 0.03 - run * 0.20,
    hipRot.y * (1 - a) - tilt * 0.10 + run * 0.52 + held.yaw * hip,
    hipRot.z * (1 - a) - tilt * 0.40 - seat * 0.05 + run * 0.16 + held.roll * hip,
  )
  magazine.position.set(-0.10 * away, -0.34 * away, 0.05 * away)
  magazine.rotation.set(0.35 * away, 0, 0.5 * away)
  leftArm.position.set(-0.012 * grab - 0.10 * away, -0.118 * grab - 0.34 * away, 0.118 * grab + 0.05 * away)
  leftArm.rotation.set(0.10 * grab, 0, -0.10 * grab)

  gunRig.visible = state !== 'dead'
  gunMat.envMapIntensity = 0.1 + ambient.r * 1.45
  flash.scale.setScalar(1 - 0.35 * a)
}

export function fireFlash() {
  flash.visible = true
  flashUniforms.uSeed.value = Math.random()
  flashUniforms.uAge.value = 0
  muzzleLight.intensity = rand(28, 40)
  held.yawTo = rand(-0.022, 0.022)
  held.rollTo = rand(-0.05, 0.03)

  camera.getWorldDirection(_v)
  _side.set(-_v.z, 0, _v.x).normalize()
  const { x: fx, y: fy, z: fz } = _v
  muzzle.getWorldPosition(_v)
  // Smoke drifts away from the aim point, and thins out behind the sight.
  const thin = 1 - 0.65 * held.ads
  for (let i = 0; i < 2; i++) {
    const push = rand(0.5, 1.6), out = rand(0.2, 0.7)
    smoke(_v.x, _v.y, _v.z, fx * push + _side.x * out, fy * push + rand(-0.1, 0.25), fz * push + _side.z * out, rand(0.25, 0.5), rand(0.06, 0.12), 0.3 * thin)
  }
  port.getWorldPosition(_v)
  const out = rand(1.6, 2.4), back = rand(-0.7, -0.1)
  brass.throw(_v.x, _v.y, _v.z, _side.x * out + fx * back, rand(1.1, 1.9), _side.z * out + fz * back, rand(-26, 26), 1, 1.3, 0.85, 0.56, 0.2)
}

export function updateFlash(me, dt) {
  held.dt = dt
  const age = (me.time - me.firedAt) / 0.05
  flashUniforms.uAge.value = clamp(age, 0, 1)
  if (flash.visible && age > 1) flash.visible = false
  muzzleLight.intensity = damp(muzzleLight.intensity, 0, 30, dt)
  brass.update(dt)
}
