import { on } from 'node:events'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { experiment, trials } from './batch.js'

const CHUNKS_PER_WORKER = 8

export async function loadAgent(path) {
  const { makeAgent } = await import(pathToFileURL(resolve(path)).href)
  if (typeof makeAgent !== 'function') throw new Error('Agent module must export makeAgent')
  return makeAgent
}

/** Stream trials in seed order. For multiple workers pass an agent module path instead of a function. */
export async function* fights(input, { jobs = 1, agent, signal, ...options } = {}) {
  signal?.throwIfAborted()
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw new RangeError('Choose 1 or more jobs')
  if (jobs > 1 && options.makeAgent) throw new Error('Pass an agent file path to use more than 1 job')
  if (agent !== undefined && options.makeAgent) throw new Error('Choose one of agent and makeAgent')
  const { base, ...shared } = experiment(input, options)
  const { runs } = shared
  const count = Math.min(jobs, availableParallelism(), runs)
  if (count === 1) {
    if (agent !== undefined) options.makeAgent = await loadAgent(agent)
    for (const result of trials(input, options)) {
      signal?.throwIfAborted()
      yield result
    }
    return
  }

  const size = Math.min(4, Math.ceil(runs / count / CHUNKS_PER_WORKER))
  // Workers inherit Node flags by default, and --input-type from a `node -e` caller stops them loading a file.
  const setup = { workerData: { base, shared, agent }, execArgv: [] }
  const workers = []
  let stopped
  const stop = () => stopped ??= Promise.all(workers.map(worker => worker.terminate()))
  const owner = from => (from / size) % count
  const send = from => {
    if (from < runs) workers[owner(from)].postMessage({ from, runs: Math.min(size, runs - from) })
  }
  try {
    const inboxes = []
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL('./worker.js', import.meta.url), setup)
      workers.push(worker)
      inboxes.push(on(worker, 'message', { close: ['exit'] }))
    }
    signal?.addEventListener('abort', stop, { once: true })
    for (let i = 0; i < count * CHUNKS_PER_WORKER; i++) send(i * size)
    for (let from = 0; from < runs; from += size) {
      const { value, done } = await inboxes[owner(from)].next()
      signal?.throwIfAborted()
      if (done) throw new Error('A worker exited before finishing its fights')
      const [reply] = value
      send(from + count * CHUNKS_PER_WORKER * size)
      for (const result of reply.results) {
        signal?.throwIfAborted()
        yield result
      }
      if ('error' in reply) throw reply.error
    }
  } finally {
    signal?.removeEventListener('abort', stop)
    await stop()
  }
}
