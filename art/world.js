import * as THREE from 'three';
import { MOON_DIR, SUN_DIR, buildMountains, buildPineForest, buildSkyAndSun, buildTerrain } from './backdrop.js';
import {
  buildAir, buildArenaCover, buildCabinsAndOutbuildings, buildCourtyard, buildPerimeterFenceAndFloodlights,
  buildRadioTower, buildStaticContactShadows, buildStation, makeParts, station,
} from './station.js';

const _worldSunDir = new THREE.Vector3();
const { clamp, lerp } = THREE.MathUtils;

const ATMOS = {
  bgDay: new THREE.Color(0x523b5e),
  bgNight: new THREE.Color(0x0c1830),
  fogDay: new THREE.Color(0x6b4b63),
  fogNight: new THREE.Color(0x14284a),
  hemiSkyDay: new THREE.Color(0xd3a6cc),
  hemiSkyNight: new THREE.Color(0x5480c0),
  hemiGroundDay: new THREE.Color(0x4a4560),
  hemiGroundNight: new THREE.Color(0x101b33),
  sunDay: new THREE.Color(0xffb06a),
  sunNight: new THREE.Color(0x9dbcf6),
  fillDay: new THREE.Color(0x88a8f0),
  fillNight: new THREE.Color(0x4c74b8),
  floodDay: new THREE.Color(0xffdfae),
  floodNight: new THREE.Color(0xffb35c),
  lampDay: new THREE.Color(0.9, 0.42, 0.14),
  lampNight: new THREE.Color(2.3, 1.02, 0.3),
  poolDay: new THREE.Color(0.55, 0.38, 0.2),
  poolNight: new THREE.Color(5.2, 2.7, 1.0),
  poolAlarm: new THREE.Color(5.0, 0.4, 0.2),
  floodAlarm: new THREE.Color(1, 0.12, 0.06),
  beamDay: new THREE.Color(1.0, 0.8, 0.52),
  beamNight: new THREE.Color(1.0, 0.68, 0.34),
  snowDay: new THREE.Color(0.86, 0.66, 0.68),
  snowNight: new THREE.Color(0.3, 0.4, 0.6),
  skyDay: new THREE.Color(0.24, 0.14, 0.2),
  skyNight: new THREE.Color(0.05, 0.11, 0.2),
  glintDay: new THREE.Color(2.6, 1.35, 0.5),
  glintNight: new THREE.Color(0.3, 0.42, 0.66),
  windowDay: new THREE.Color(0xffdea6),
  windowNight: new THREE.Color().setRGB(1.18, 0.68, 0.24),
  white: new THREE.Color(0xffffff),
  mountainNight: [
    new THREE.Color().setRGB(0.032, 0.082, 0.21),
    new THREE.Color().setRGB(0.042, 0.108, 0.26),
    new THREE.Color().setRGB(0.052, 0.136, 0.32),
  ],
};

function buildLightingAndFog(scene) {
  const background = new THREE.Color(0x523b5e);
  const fog = new THREE.FogExp2(0x6b4b63, 0.0068);
  scene.background = background;
  scene.fog = fog;

  const hemi = new THREE.HemisphereLight(0xd9a8c8, 0x45415e, 1.15);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xffb472, 2.45);
  sunLight.position.copy(SUN_DIR).multiplyScalar(94);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  // The sun is low, so the yard is a wide, short strip seen from it. Fitting that sharpens every shadow.
  sunLight.shadow.camera.left = -27;
  sunLight.shadow.camera.right = 27;
  sunLight.shadow.camera.top = 13;
  sunLight.shadow.camera.bottom = -10;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 148;
  sunLight.shadow.bias = -0.00055;
  sunLight.shadow.normalBias = 0.032;
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0x88a8f0, 0.82);
  fillLight.position.set(-28, 22, 46);
  scene.add(fillLight);

  const floods = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => {
    const light = new THREE.PointLight(0xffdfae, 18, 28, 1.65);
    light.position.set(sx * 16.8, 7.6, sz * 16.8);
    scene.add(light);
    return light;
  });

  return { background, fog, hemi, sunLight, fillLight, floods };
}

/**
 * Populates the Three.js scene with the complete Zombie Zenith alpine outpost.
 * Returns updateWorld(timeSeconds, darkness = 0, { power, alarm }) to animate the scene and transition dusk into night.
 * `power` dims every electric light, and `alarm` turns the floodlights red.
 */
export function buildWorld(scene) {
  const shadowQuads = [];

  const sky = buildSkyAndSun(scene);
  const lights = buildLightingAndFog(scene);
  const mountainMats = buildMountains(scene);
  const parts = makeParts();
  buildCourtyard(scene);
  buildTerrain(scene);
  buildPineForest(scene);
  buildRadioTower(parts, shadowQuads);
  const cabins = buildCabinsAndOutbuildings(scene, parts, shadowQuads);
  buildPerimeterFenceAndFloodlights(scene, parts);
  buildArenaCover(scene, parts);
  buildStation(scene, parts);
  const shadowMat = buildStaticContactShadows(scene, shadowQuads);
  buildAir(scene);
  const floodLevel = station.uFlood.value;

  return function updateWorld(timeSeconds, darkness = 0, { power = 1, alarm = 0 } = {}) {
    const t = Number.isFinite(timeSeconds) ? timeSeconds : 0;
    const d = Number.isFinite(darkness) ? clamp(darkness, 0, 1) : 0;
    const dEase = d * (1.6 - 0.6 * d);

    sky.skyMat.uniforms.uTime.value = t;
    sky.skyMat.uniforms.uDarkness.value = d;
    sky.mistMat.uniforms.uTime.value = t;
    sky.mistMat.uniforms.uDarkness.value = d;

    lights.background.lerpColors(ATMOS.bgDay, ATMOS.bgNight, dEase);
    lights.fog.color.lerpColors(ATMOS.fogDay, ATMOS.fogNight, dEase);
    lights.fog.density = lerp(0.0068, 0.0115, d);

    lights.hemi.color.lerpColors(ATMOS.hemiSkyDay, ATMOS.hemiSkyNight, dEase);
    lights.hemi.groundColor.lerpColors(ATMOS.hemiGroundDay, ATMOS.hemiGroundNight, dEase);
    lights.hemi.intensity = lerp(1.15, 0.6, dEase);

    lights.sunLight.color.lerpColors(ATMOS.sunDay, ATMOS.sunNight, dEase);
    lights.sunLight.intensity = lerp(2.45, 1.25, dEase);
    _worldSunDir.lerpVectors(SUN_DIR, MOON_DIR, d).normalize();
    lights.sunLight.position.copy(_worldSunDir).multiplyScalar(94);

    lights.fillLight.color.lerpColors(ATMOS.fillDay, ATMOS.fillNight, dEase);
    lights.fillLight.intensity = lerp(0.82, 0.26, dEase);

    for (let i = 0; i < mountainMats.length; i++) {
      mountainMats[i].color.lerpColors(ATMOS.white, ATMOS.mountainNight[i], dEase);
    }

    cabins.windowMat.color.lerpColors(ATMOS.windowDay, ATMOS.windowNight, d).multiplyScalar(lerp(0.03, 1, power));
    shadowMat.opacity = lerp(0.82, 0.94, d);
    cabins.radarPivot.rotation.y = t * 0.55;

    // One tired floodlight sags now and then. It dips slowly and never goes dark, so it cannot strobe.
    const failing = THREE.MathUtils.smoothstep(Math.sin(t * 0.37) * Math.sin(t * 0.113 + 1), 0.8, 0.92);
    floodLevel.fill(power);
    floodLevel[1] *= 1 - failing * (0.3 + 0.2 * Math.sin(t * 6.1) * Math.sin(t * 2.3));
    for (let i = 0; i < lights.floods.length; i++) {
      const light = lights.floods[i];
      light.intensity = (i < 2 ? lerp(19, 33, d) : lerp(14, 28, d)) * floodLevel[i];
      light.distance = lerp(28, 36, d);
      light.color.lerpColors(ATMOS.floodDay, ATMOS.floodNight, d).lerp(ATMOS.floodAlarm, alarm);
    }

    station.uTime.value = t;
    station.uLampCol.value.lerpColors(ATMOS.lampDay, ATMOS.lampNight, d).multiplyScalar(1 + 0.04 * Math.sin(t * 7.3) + 0.025 * Math.sin(t * 19.1)).multiplyScalar(power);
    station.uFloodCol.value.lerpColors(ATMOS.poolDay, ATMOS.poolNight, d).lerp(ATMOS.poolAlarm, alarm * d);
    // The beacon blinks on every second beat of the waltz.
    station.uPulse.value.set(Math.pow(0.5 + 0.5 * Math.sin(t * 3.77), 4), Math.pow(0.5 + 0.5 * Math.sin(t * 3.77 + 1.4), 4)).multiplyScalar(power);
    station.uSky.value.lerpColors(ATMOS.skyDay, ATMOS.skyNight, dEase);
    station.uSunCol.value.lerpColors(ATMOS.glintDay, ATMOS.glintNight, dEase);
    station.uSunDir.value.copy(_worldSunDir);
    station.uSnowCol.value.lerpColors(ATMOS.snowDay, ATMOS.snowNight, dEase);
    station.uSnowfall.value = lerp(0.4, 1, d);
    station.uSpindrift.value = lerp(0.35, 0.6, d);
    station.uBeamCol.value.lerpColors(ATMOS.beamDay, ATMOS.beamNight, d).lerp(ATMOS.floodAlarm, alarm);
    station.uBeam.value = lerp(0.1, 0.28, d) * power;
    station.uHalo.value = lerp(0.75, 1, d);
  };
}
