import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { buildSync } from 'esbuild'

const ROOT = new URL('../../', import.meta.url)
const { outputs } = buildSync({
  absWorkingDir: fileURLToPath(ROOT), entryPoints: ['view/*.js', 'art/*.js', 'sound.js', 'lab/controls.js', 'lab/scorecard.js', 'tools/page/view.mjs'],
  outdir: 'unused', outbase: '.', format: 'esm', write: false, metafile: true,
}).metafile
const exported = Object.fromEntries(Object.values(outputs).map(o => [o.entryPoint, o.exports]))
const stands = new Set(exported['tools/page/view.mjs'])
/** What game.js gets instead of each module that draws or plays sound. */
const drawn = Object.fromEntries(Object.entries(exported)
  .filter(([file]) => file !== 'tools/page/view.mjs')
  .map(([file, names]) => ['./' + file, names.map(name => `export { ${stands.has(name) ? name : 'anything as ' + name} } from 'VIEW'`).join('\n')]))

/**
 * Open game.js in its own fake page until test `t` ends. `run` evaluates code inside it, with G for the game's own
 * state, $ for an element, `page`, `sleep` and `until`. An error in the page fails whatever is run next.
 * Options: storage, session, hash, and patch or protocol to imitate another build.
 */
export async function tab(t, options = {}) {
  const worker = new Worker(new URL('./player.mjs', import.meta.url), { workerData: { ...options, drawn } })
  t.after(() => worker.terminate())
  const waiting = new Map()
  let n = 0
  let crash = null
  worker.on('message', ({ n, value, error }) => {
    const [resolve, reject] = waiting.get(n)
    waiting.delete(n)
    if (error) reject(Error(error))
    else resolve(value)
  })
  worker.on('error', error => {
    crash = error
    for (const [, reject] of waiting.values()) reject(error)
    waiting.clear()
  })
  await new Promise((resolve, reject) => waiting.set(0, [resolve, reject]))
  return {
    run: code => new Promise((resolve, reject) => {
      if (crash) return reject(crash)
      waiting.set(++n, [resolve, reject])
      worker.postMessage({ n, code })
    }),
    close: () => worker.terminate(),
  }
}

const named = name => ({ storage: { 'deadair.name': JSON.stringify(name) } })

export async function hostRoom(t, name, options = {}) {
  const host = await tab(t, { ...named(name), ...options })
  await host.run(`$('btnHost').click(); await until(() => $('codeText').textContent.length === 4 && !$('btnStart').disabled)`)
  host.code = await host.run(`return $('codeText').textContent`)
  return host
}

/** Ask to join without waiting for an answer. */
export async function knock(t, host, name, options = {}) {
  const guest = await tab(t, { ...named(name), ...options })
  await guest.run(`$('joinCode').value = '${host.code}'; $('joinForm').fire('submit')`)
  return guest
}

export async function join(t, host, name, options) {
  const guest = await knock(t, host, name, options)
  await guest.run('await until(() => G.W?.players.size > 1)')
  return guest
}

/** A room already playing, host first. */
export async function playing(t, names) {
  const host = await hostRoom(t, 'BEN')
  const guests = []
  for (const name of names) guests.push(await join(t, host, name))
  await host.run(`$('btnStart').click(); await until(() => G.screen === 'game')`)
  for (const guest of guests) await guest.run(`await until(() => G.screen === 'game')`)
  return [host, ...guests]
}
