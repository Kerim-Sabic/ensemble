// The thread of the search for everything: it holds what engine.ts knows, and the app's own thread only passes letters in
// and lines out (index.ts).
import { parentPort, workerData } from 'node:worker_threads'
import type { FindAnswer } from '@shared/find'
import { Finder, type FindWorld } from './engine'

export type ToFind = { id: number; op: 'know'; world: FindWorld } | { id: number; op: 'find'; typed: string; now: number } | { op: 'close' }
export interface FromFind { id: number; answer?: FindAnswer; error?: string }

const clock = (): number => performance.timeOrigin + performance.now()
const port = parentPort!
const finder = new Finder((workerData as { dataDir: string }).dataDir)
port.on('message', (m: ToFind) => {
  if (m.op === 'close') {
    finder.close()
    port.close()
    return
  }
  const { id } = m, got = clock()
  const work = m.op === 'know' ? finder.know(m.world).then(() => undefined) : finder.find(m.typed, m.now).then((a) => ({ ...a, steps: [got, clock()] }))
  void work.then((answer) => port.postMessage({ id, answer } satisfies FromFind), (e: Error) => port.postMessage({ id, error: e.message } satisfies FromFind))
})
