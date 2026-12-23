import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

import { camera, renderer, scene } from './stage.js'

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 }, uLow: { value: 0 }, uBeat: { value: 0 }, uDead: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uHurt; uniform float uLow; uniform float uBeat; uniform float uDead; uniform float uAspect;
    varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5;
      float ca = uHurt * 0.008 + uDead * 0.006;
      vec3 col = max(vec3(texture2D(tDiffuse, vUv + c * ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - c * ca).b), 0.0);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Cool shadows, warm lights, and a little more colour in the middle.
      col *= mix(vec3(0.97, 0.99, 1.06), vec3(1.04, 1.0, 0.95), smoothstep(0.02, 0.45, lum));
      col = max(mix(vec3(lum), col, 1.12), 0.0);
      // Lift the deepest shadows so nobody hides in them, then steepen the middle.
      col += vec3(0.0022, 0.0030, 0.0052) * exp(-lum * 40.0);
      col = mix(col, col * (0.80 + 0.55 * smoothstep(0.015, 0.30, lum)), 0.45);
      // Roll bright light off instead of clipping it to a flat patch.
      float peak = max(col.r, max(col.g, col.b));
      float soft = peak < 0.62 ? peak : 0.62 + 0.38 * (1.0 - exp((0.62 - peak) / 0.55));
      col = mix(col * (soft / max(peak, 1e-4)), vec3(soft), 0.55 * smoothstep(1.0, 4.0, peak));
      col = mix(col, vec3(lum) * vec3(1.06, 0.93, 0.9), clamp(uLow * 0.6 + uDead * 0.85, 0.0, 1.0));
      float r = length(c * vec2(uAspect, 1.0));
      col *= 1.0 - smoothstep(0.50, 1.15, r) * (0.30 + uDead * 0.45);
      col += vec3(0.42, 0.015, 0.0) * smoothstep(0.3, 0.95, r) * (uHurt * 0.8 + uLow * (0.12 + 0.3 * uBeat));
      // Grain hides banding in the night sky.
      vec3 h = fract(gl_FragCoord.xyx * 0.1031 + fract(uTime)); h += dot(h, h.yzx + 33.33); float n = fract((h.x + h.y) * h.z);
      col += (n - 0.5) * (0.0012 + 0.006 * smoothstep(0.0, 0.15, lum));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
}
export let composer = null
export let grade = null
export function buildComposer() {
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }))
  composer.setPixelRatio(renderer.getPixelRatio())
  composer.setSize(window.innerWidth, window.innerHeight)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.24, 0.5, 0.92)
  // One broken pixel would otherwise blur into a black screen.
  const glare = bloom.materialHighPassFilter
  glare.fragmentShader = glare.fragmentShader.replace('texture2D( tDiffuse, vUv )', 'min(max(texture2D( tDiffuse, vUv ), 0.0), 32.0)')
  composer.addPass(bloom)
  grade = new ShaderPass(GradeShader)
  composer.addPass(grade)
  composer.addPass(new OutputPass())
}
