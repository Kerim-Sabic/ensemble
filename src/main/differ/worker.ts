// The thread that finds what is different (index.ts), so that the app's own thread never waits for it.
import { parentPort } from 'node:worker_threads'
import { jobs, type Jobs } from './jobs'

export interface ToDiffer { id: number; job: keyof Jobs; args: unknown[] }
export interface FromDiffer { id: number; result?: unknown }

parentPort!.on('message', (m: ToDiffer) => {
  let result: unknown
  try { result = (jobs[m.job] as (...a: unknown[]) => unknown)(...m.args) } catch { /* it cannot be read: nothing is said */ }
  parentPort!.postMessage({ id: m.id, result } satisfies FromDiffer)
})
