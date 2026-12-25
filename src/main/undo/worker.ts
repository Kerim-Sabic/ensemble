// The thread that keeps copies of the chats' folders (engine.ts). One job after another, in the order asked.
import { parentPort, workerData } from 'node:worker_threads'
import { Engine, type EngineOptions } from './engine'
import { stopGit } from '../code/disk'

export interface ToUndo { id: number; op: string; args: unknown[] }
export interface FromUndo { id: number; ok: boolean; result?: unknown; error?: string }

const engine = new Engine(workerData as EngineOptions)
let chain: Promise<unknown> = Promise.resolve()

parentPort?.on('message', (m: ToUndo | 'stop') => {
  if (m === 'stop') {
    stopGit()
    return
  }
  chain = chain.then(async () => {
    try {
      parentPort!.postMessage({ id: m.id, ok: true, result: await engine.run(m.op, m.args) } satisfies FromUndo)
    } catch (e) {
      parentPort!.postMessage({ id: m.id, ok: false, error: (e as Error).message } satisfies FromUndo)
    }
  })
})
