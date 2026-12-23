import { parentPort, workerData } from 'node:worker_threads'
import { trials } from './batch.js'
import { loadAgent } from './jobs.js'

const { base, shared, agent } = workerData
const makeAgent = agent === undefined ? undefined : await loadAgent(agent)

parentPort.on('message', ({ from, runs }) => {
  const reply = { results: [] }
  try {
    const seed = (base.seed + from) >>> 0
    for (const result of trials({ ...base, seed }, { ...shared, makeAgent, runs })) reply.results.push(result)
  } catch (error) {
    reply.error = error
  }
  parentPort.postMessage(reply)
})
