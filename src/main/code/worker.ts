// The thread that knows the projects (src/main/code). The app's own thread only sends it a question and waits no
// longer than it wants to (map.ts): reading files, asking git and ranking all happen here.
import { parentPort, workerData } from 'node:worker_threads'
import type { ProjectMapState } from '../../shared/code-map'
import { folderFor, withoutFolder } from './folder'
import { projectSignals } from '../project-signals'
import { stopGit } from './disk'
import { aboutPackage, namesFor, packagesIn } from './packages-say'
import type { Pack } from './pack'
import { Project, prune } from './project'

export type ToMap =
  | { id: number; op: 'warm'; root: string; text?: string }
  | { id: number; op: 'pack'; root: string; text: string; budget?: number; checks?: boolean; coding?: boolean }
  | { id: number; op: 'find'; root: string; question: string; about: string; budget: number }
  | { id: number; op: 'names'; root: string; text: string; file?: string }
  | { id: number; op: 'settled'; root: string }
  | { op: 'ping' }
  | { op: 'close' }
export type FromMap =
  | { ev: 'state'; state: ProjectMapState }
  /** It is there: said to every ping, and only when it is not in the middle of something. */
  | { ev: 'here' }
  /** The number a folder goes by in `at`. */
  | { ev: 'folder'; n: number; root: string }
  | { id: number; pack?: Pack | null; text?: string; state?: ProjectMapState; ms?: number }

/** Projects held in memory at a time. The others are a file away. */
const HELD = 3
/** How long a request waits for the latest look before it is answered from the one before. */
const LOOK_MS = 90

const port = parentPort!
const { dir, many, at: now, out } = workerData as { dir: string; many?: number; at?: Int32Array; out?: string[] }
const projects = new Map<string, Project>()
/** Folders that kept a thread like this one from ever answering. */
const left = new Set(out || [])
const numbers = new Map<string, number>()
const send = (m: FromMap): void => port.postMessage(m)

/** Which folder is worked on, where the app can read it even when this thread is stuck in it. */
function busyWith(root: string): void {
  let n = numbers.get(root)
  if (!n) { numbers.set(root, (n = numbers.size + 1)); send({ ev: 'folder', n, root }) }
  if (now) Atomics.store(now, 0, n)
}

function of(root: string): Project {
  let p = projects.get(root)
  if (!p) {
    p = new Project(root, dir, (state) => send({ ev: 'state', state }), many, () => busyWith(root))
    projects.set(root, p)
    if (projects.size > HELD) {
      const [old] = [...projects.values()].filter((x) => x !== p).sort((a, b) => a.used - b.used)
      if (old) { old.close(); projects.delete(old.root) }
    }
  }
  p.used = Date.now()
  return p
}

const within = <T>(work: Promise<T>, ms: number): Promise<T | undefined> => {
  let timer: NodeJS.Timeout
  return Promise.race([work, new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), ms) })]).finally(() => clearTimeout(timer))
}

port.on('message', (m: ToMap) => {
  if (m.op === 'ping') return send({ ev: 'here' })
  if (m.op === 'close') {
    for (const p of projects.values()) p.close()
    stopGit()
    port.close()
    return
  }
  void (async () => {
    const start = performance.now()
    // A chat in a folder of many projects: the one its words name.
    const at = m.op === 'pack' || m.op === 'warm' ? folderFor(m.root, m.text || '') : { root: m.root }
    if (!at) return send({ id: m.id, pack: null })
    if (left.has(at.root)) return send({ id: m.id, pack: null, text: '' })
    busyWith(at.root)
    // An error of a package: the project itself need not be known for that.
    if (m.op === 'names') return send({ id: m.id, text: (await namesFor(at.root, m.text, m.file)).join('\n') })
    const p = of(at.root)
    if (m.op === 'warm') { await p.look(); return send({ id: m.id, state: p.now() }) }
    if (m.op === 'settled') { await p.settled(); return send({ id: m.id, state: p.now() }) }
    if (m.op === 'pack') {
      const [, checks] = await Promise.all([within(p.look(), LOOK_MS), m.checks ? within(projectSignals(at.root), LOOK_MS) : ''])
      busyWith(at.root)
      const made = p.pack(withoutFolder(m.text, at.root), { budget: m.budget, coding: m.coding, within: at.within, checks: checks || undefined })
      return send({ id: m.id, pack: made, state: p.now(), ms: performance.now() - start })
    }
    // A tool can wait: for the first look too, so its answer is about the files as they are.
    await within(p.look(), 20_000)
    busyWith(at.root)
    const own = p.find(m.question, m.about, m.budget)
    // The packages it is built on, as they are installed here.
    const lib = await within((m.about ? aboutPackage(at.root, m.about) : packagesIn(at.root, m.question)).catch(() => ''), 13_000)
    send({ id: m.id, text: !lib ? own : /^Nothing in this folder is called/.test(own) ? lib : `${own}\n\n${lib}`, ms: performance.now() - start })
  })().catch(() => send({ id: m.id, pack: null, text: '' }))
})

prune(dir)
