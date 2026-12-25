// The thread that knows the projects (src/main/code). The app's own thread only sends it a question and waits no
// longer than it wants to (map.ts): reading files, asking git and ranking all happen here.
import { parentPort, workerData } from 'node:worker_threads'
import type { ProjectMapState } from '../../shared/code-map'
import { folderFor, withoutFolder } from './folder'
import { projectSignals } from '../project-signals'
import { stopGit } from './disk'
import type { Pack } from './pack'
import { Project, prune } from './project'

export type ToMap =
  | { id: number; op: 'warm'; root: string; text?: string }
  | { id: number; op: 'pack'; root: string; text: string; budget?: number; checks?: boolean; coding?: boolean }
  | { id: number; op: 'find'; root: string; question: string; about: string; budget: number }
  | { id: number; op: 'settled'; root: string }
  | { op: 'close' }
export type FromMap =
  | { ev: 'state'; state: ProjectMapState }
  | { id: number; pack?: Pack | null; text?: string; state?: ProjectMapState; ms?: number }

/** Projects held in memory at a time. The others are a file away. */
const HELD = 3
/** How long a request waits for the latest look before it is answered from the one before. */
const LOOK_MS = 90

const port = parentPort!
const { dir, many } = workerData as { dir: string; many?: number }
const projects = new Map<string, Project>()
const send = (m: FromMap): void => port.postMessage(m)

function of(root: string): Project {
  let p = projects.get(root)
  if (!p) {
    p = new Project(root, dir, (state) => send({ ev: 'state', state }), many)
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
    const p = of(at.root)
    if (m.op === 'warm') { await p.look(); return send({ id: m.id, state: p.now() }) }
    if (m.op === 'settled') { await p.settled(); return send({ id: m.id, state: p.now() }) }
    if (m.op === 'pack') {
      const [, checks] = await Promise.all([within(p.look(), LOOK_MS), m.checks ? within(projectSignals(at.root), LOOK_MS) : ''])
      const made = p.pack(withoutFolder(m.text, at.root), { budget: m.budget, coding: m.coding, within: at.within, checks: checks || undefined })
      return send({ id: m.id, pack: made, state: p.now(), ms: performance.now() - start })
    }
    // A tool can wait: for the first look too, so its answer is about the files as they are.
    await within(p.look(), 20_000)
    send({ id: m.id, text: p.find(m.question, m.about, m.budget), ms: performance.now() - start })
  })().catch(() => send({ id: m.id, pack: null, text: '' }))
})

prune(dir)
