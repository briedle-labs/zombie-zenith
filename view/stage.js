import * as THREE from 'three'
import { EYE } from '../rules.js'

export const rand = (a, b) => a + Math.random() * (b - a)

export const canvas = document.getElementById('view')
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
renderer.setSize(window.innerWidth, window.innerHeight, false)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
export const scene = new THREE.Scene()
export const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.04, 600)
camera.rotation.order = 'YXZ'
camera.position.set(0, EYE, 10)
scene.add(camera)

export function canvasTexture(size, draw) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  draw(c.getContext('2d'), size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
