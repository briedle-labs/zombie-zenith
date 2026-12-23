import { availableParallelism } from 'node:os'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { playRun } from './runner.js'

const POOL = 'zombie-zenith-runs'

/** Play full runs on up to `jobs` cores. Results come back in the order of `tasks`, whatever the job count. */
export async function playRuns(tasks, { jobs = 1 } = {}) {
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw new RangeError('Choose 1 or more jobs')
  const count = Math.min(jobs, availableParallelism(), tasks.length)
  if (count <= 1) return tasks.map(task => playRun(task))
  const results = new Array(tasks.length)
  let next = 0
  const workers = Array.from({ length: count }, () => new Worker(new URL(import.meta.url), { workerData: POOL, execArgv: [] }))
  try {
    await Promise.all(workers.map(worker => new Promise((resolve, reject) => {
      const feed = () => (next < tasks.length ? worker.postMessage({ index: next, task: tasks[next++] }) : resolve())
      worker.on('error', reject)
      worker.on('exit', () => reject(new Error('A worker exited before finishing its runs')))
      worker.on('message', ({ index, result, error }) => {
        if (error) return reject(error)
        results[index] = result
        feed()
      })
      feed()
    })))
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()))
  }
  return results
}

if (!isMainThread && workerData === POOL) {
  parentPort.on('message', ({ index, task }) => {
    try {
      parentPort.postMessage({ index, result: playRun(task) })
    } catch (error) {
      parentPort.postMessage({ index, error })
    }
  })
}
