// The thread that looks for what fills the drives (walk.ts). It works a little and rests as long, so a busy computer
// does not notice it.
import { parentPort, workerData } from 'node:worker_threads'
import { nodeLister, windowsLister } from './lister'
import { nothingFound, walk, type Found, type Root } from './walk'

export interface MapJob { roots: Root[]; skip: string[]; pairs?: Record<string, boolean> }
export type FromMapWorker = { ev: 'part'; found: Found } | { ev: 'end'; found: Found }

const port = parentPort!
const { roots, skip, pairs } = workerData as MapJob
let worked = performance.now()
let told = 0

const slim = (f: Found): Found => ({ ...nothingFound(), sums: f.sums, seen: f.seen, online: f.online, made: [...f.made].sort((a, b) => b.bytes - a.bytes).slice(0, 400), big: [...f.big].sort((a, b) => b.bytes - a.bytes).slice(0, 200), same: f.same, pairs: f.pairs, installers: [...f.installers].sort((a, b) => b.bytes - a.bytes).slice(0, 200), areas: f.areas.filter((a) => a.bytes > 50 * 1024 ** 2).sort((a, b) => b.bytes - a.bytes).slice(0, 200) })

const lister = (await windowsLister()) ?? nodeLister
void walk(roots, {
  lister,
  skip: new Set(skip),
  pairs,
  rest: async () => {
    if (performance.now() - worked > 40) {
      await new Promise((r) => setTimeout(r, 25))
      worked = performance.now()
    }
    return true
  },
  progress: (f) => {
    if (performance.now() - told < 1000) return
    told = performance.now()
    port.postMessage({ ev: 'part', found: slim(f) } satisfies FromMapWorker)
  },
}).finally(() => lister.end()).then((f) => port.postMessage({ ev: 'end', found: slim(f) } satisfies FromMapWorker))
