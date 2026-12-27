// The thread that reads the sources of what is kept up to date (aside.ts starts it and lets it go).
import { parentPort } from 'node:worker_threads'
import { jobs } from './jobs'

export interface ToStay { id: number; job: keyof typeof jobs; args: unknown[] }
export interface FromStay { id: number; ok: boolean; result?: unknown; error?: string }

let chain: Promise<unknown> = Promise.resolve()
parentPort?.on('message', (m: ToStay) => {
  chain = chain.then(async () => {
    try {
      const result = await (jobs[m.job] as (...a: unknown[]) => unknown)(...m.args)
      parentPort!.postMessage({ id: m.id, ok: true, result } satisfies FromStay)
    } catch (e) {
      parentPort!.postMessage({ id: m.id, ok: false, error: (e as Error).message } satisfies FromStay)
    }
  })
})
