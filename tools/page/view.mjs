// Stand-ins for the graphics, sound and Lab screens that game.js uses for more than calling them.
// Every other export of those modules becomes `anything`.
import * as THREE from 'three'

const nothing = () => {}
/** Call it, read from it, write to it or loop over it. Nothing happens. */
export const anything = new Proxy(function () {}, {
  get: (_, key) => (key === 'then' || key === 'prototype' ? undefined
    : key === Symbol.toPrimitive ? () => 0
    : key === Symbol.iterator ? () => [].values()
    : anything),
  set: () => true,
  apply: () => anything,
  construct: () => anything,
})
const group = () => new THREE.Group()
const body = () => {
  const root = group()
  root.userData.animate = nothing
  return root
}
export const rand = (a, b) => a + Math.random() * (b - a)
export const canvas = document.getElementById('view')
export const renderer = {
  shadowMap: {}, getContext: () => ({ getExtension: () => null }),
  setPixelRatio: nothing, setSize: nothing, render: nothing, compile: nothing, setRenderTarget: nothing,
}
export const scene = new THREE.Scene()
export const camera = new THREE.PerspectiveCamera(72, 1.6, 0.04, 600)
export let composer = null
export const grade = null
export const buildComposer = () => { composer = { render: nothing, setPixelRatio: nothing, setSize: nothing } }
export const ADS_FOV = 50
export const flash = group(), gunRig = group(), muzzle = group(), zoneGroup = group()
export const muzzleLight = { position: new THREE.Vector3(), intensity: 0 }, torch = { intensity: 0 }
export const puffs = { emit: nothing }
export const crateViews = new Map(), zViews = new Map(), headKills = new Set()
export const crateView = crate => {
  const view = { root: group() }
  crateViews.set(crate.id, view)
  return view
}
export const acquireZView = () => ({ root: group(), art: body(), animT: 0 })
export const buildWorld = () => nothing
export const makeSurvivor = body
export const sfxPlay = new Proxy({}, { get: () => nothing })
export const mountLab = () => ({ open: nothing, close: nothing })
