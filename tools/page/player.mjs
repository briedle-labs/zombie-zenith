// One player's browser, as a worker: the real game.js on a fake page. Code from tab.mjs runs inside it.
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import { installPage } from './dom.mjs'

const ROOT = new URL('../../', import.meta.url).href
const GAME = ROOT + 'game.js'
const STAGE_FILE = new URL('tools/look-stage.js', ROOT)
const VIEW = new URL('./view.mjs', import.meta.url).href
const { patch = [], protocol, drawn, stage = false } = workerData
// game.js exports nothing. This adds a window onto its own variables and leaves its code alone, unless a test
// asks for another build with `patch` or `protocol`.
const bridge = ';globalThis.G = { get W() { return W }, me, settings, career, conn2pid, get host() { return host }, get client() { return client }, get screen() { return screen }, get lostOpen() { return lostOpen }, get combat() { return combat }, inputActive, toTitle }'
registerHooks({
  resolve(spec, context, next) {
    const file = spec.startsWith('.') && context.parentURL?.startsWith(ROOT) ? new URL(spec, context.parentURL).href.replace(ROOT, './') : ''
    if (drawn[file]) return { url: 'stub:' + file, shortCircuit: true }
    if (spec === 'peerjs') return { url: new URL('./peer.mjs', import.meta.url).href, shortCircuit: true }
    return next(spec, context)
  },
  load(url, context, next) {
    if (url.startsWith('stub:')) return { format: 'module', shortCircuit: true, source: drawn[url.slice(5)].replaceAll('VIEW', VIEW) }
    const loaded = next(url, context)
    let source = String(loaded.source)
    if (protocol && url.endsWith('/wire.js')) return { ...loaded, source: source.replace(/PROTOCOL = \d+/, 'PROTOCOL = ' + protocol) }
    if (url !== GAME) return loaded
    for (const [old, other] of patch) {
      if (!source.includes(old)) throw Error('Nothing to patch: ' + old)
      source = source.replace(old, other)
    }
    if (stage) source += '\n' + readFileSync(STAGE_FILE, 'utf8')
    return { ...loaded, source: source + bridge }
  },
})

// The page's clock runs fast, so a test can sit out a nine-second silence. `sleep` counts the page's time too.
const SPEED = 10
const now = performance.now.bind(performance), later = globalThis.setTimeout, often = globalThis.setInterval
performance.now = () => now() * SPEED
globalThis.setTimeout = (f, ms = 0, ...rest) => later(f, ms / SPEED, ...rest)
globalThis.setInterval = (f, ms = 0, ...rest) => often(f, ms / SPEED, ...rest)

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(done, ms = 8000) {
  const start = Date.now()
  while (!done()) {
    if (Date.now() - start > ms) throw Error('Timed out waiting for ' + done)
    await sleep(10)
  }
}
const page = installPage(workerData)
Object.assign(globalThis, { page, $: page.$, sleep, until })
await import(GAME)
parentPort.on('message', async ({ n, code }) => {
  try {
    parentPort.postMessage({ n, value: await (0, eval)(`(async () => { ${code} })()`) })
  } catch (error) {
    parentPort.postMessage({ n, error: error.stack })
  }
})
parentPort.postMessage({ n: 0 })
