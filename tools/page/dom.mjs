// Just enough of a browser page for game.js, career-ui.js and net.js. Nothing is drawn.
const ANY = () => {}

class El {
  constructor(id = '', tagName = 'DIV') {
    const classes = new Set(), css = {}
    Object.assign(this, {
      id, tagName, hidden: false, textContent: '', innerHTML: '', value: '', disabled: false, open: false, isConnected: true,
      width: 800, height: 450, selectedIndex: -1, dataset: {}, attributes: {}, children: [], listeners: {},
      style: new Proxy(css, { get: (_, key) => (key === 'setProperty' ? (name, value) => (css[name] = value) : css[key] ?? '') }),
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle: (name, on = !classes.has(name)) => (on ? classes.add(name) : classes.delete(name), on),
      },
    })
  }

  addEventListener(kind, listener) { (this.listeners[kind] ??= []).push(listener) }
  fire(kind, detail = {}) {
    const event = { target: this, preventDefault() { this.defaultPrevented = true }, ...detail }
    for (const listener of this.listeners[kind] ?? []) listener(event)
    return event
  }
  click() { if (!this.disabled) this.fire('click') }
  setAttribute(name, value) { this.attributes[name] = value }
  removeAttribute(name) { delete this.attributes[name] }
  hasAttribute(name) { return name in this.attributes }
  appendChild(child) { this.children.push(child); return child }
  append(...children) { this.children.push(...children) }
  replaceChildren(...children) {
    this.children = children
    this.textContent = children.map(child => child.textContent ?? child).join('')
  }
  add(child) { this.children.push(child) }
  get firstChild() { return this.children[0] && { remove: () => this.children.shift() } }
  prepend(...children) { this.children.unshift(...children) }
  getAttribute(name) { return this.attributes[name] ?? null }
  toggleAttribute(name, on = !this.hasAttribute(name)) { on ? this.setAttribute(name, '') : this.removeAttribute(name) }
  getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 } }
  before() {}
  after() {}
  remove() {}
  focus() {}
  blur() {}
  select() {}
  animate() {}
  getAnimations() { return [] }
  querySelector() { return new El('', 'SPAN') }
  querySelectorAll() { return [] }
  insertRow() { return new El() }
  insertCell() { return new El() }
  showModal() { this.open = true }
  close() { this.open = false }
  getContext() {
    const image = () => ({ data: new Uint8ClampedArray(4) })
    return new Proxy({}, { get: (own, key) => (key === 'createImageData' ? image : own[key] ?? ANY), set: () => true })
  }
  requestPointerLock() {
    document.pointerLockElement = this
    document.fire('pointerlockchange')
    return Promise.resolve()
  }
}

const INPUTS = ['callsign', 'joinCode', 'sens', 'vol']
const kept = saved => ({ getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = String(value) } })

export function installPage({ storage = {}, session = {}, hash = '' }) {
  const byId = new Map()
  const $ = id => {
    if (!byId.has(id)) byId.set(id, new El(id, INPUTS.includes(id) ? 'INPUT' : /^btn|^watch|InvertY$/.test(id) ? 'BUTTON' : 'DIV'))
    return byId.get(id)
  }
  $('cross').children = Array.from({ length: 5 }, () => new El())
  $('dirs').children = Array.from({ length: 4 }, () => new El())
  const modes = ['survival', 'uplink'].map(mode => Object.assign(new El('', 'BUTTON'), { dataset: { mode } }))
  const modeBox = new El()
  const doc = Object.assign(new El('document'), {
    hidden: false, documentElement: new El(), pointerLockElement: null, modes, fonts: { load: async () => [], ready: Promise.resolve() },
    getElementById: $, createElement: tag => new El('', tag.toUpperCase()),
    querySelector: () => modeBox, querySelectorAll: () => modes,
    exitPointerLock() {
      doc.pointerLockElement = null
      doc.fire('pointerlockchange')
    },
  })
  const win = Object.assign(new El('window'), {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, prompt() {}, matchMedia: query => ({ matches: query.includes('fine') }),
  })
  const frames = []
  Object.assign(globalThis, {
    document: doc, window: win, location: { href: 'https://zombie-zenith.pages.dev/' + hash, hash },
    localStorage: kept(storage), sessionStorage: kept(session), requestAnimationFrame: draw => frames.push(draw),
    Option: class {}, OffscreenCanvas: El, confirm: () => true,
    Worker: class { constructor() { setInterval(() => this.onmessage?.(), 50).unref() } },
  })
  URL.createObjectURL = () => 'blob:x'
  // game.js moves at most 50 ms a frame, so draw that often on the fast clock.
  setInterval(() => { for (const draw of frames.splice(0)) draw(performance.now()) }, 40).unref()
  const key = (code, target = doc) => win.fire('keydown', { code, target })
  return { doc, win, storage, session, key, $ }
}
