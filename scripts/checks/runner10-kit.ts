// The engine room without the rest of the app: a job and its commands in a folder, with a stand-in for the hub. For the
// checks (runner10.ts) and for the process they end in the middle (runner10-child.ts).
import fs from 'node:fs'
import path from 'node:path'
import { Engine } from '../../src/main/engine'
import type { EngineHost } from '../../src/main/engine/part'
import { Runs } from '../../src/main/engine/runs'
import type { JobEvent, Rights } from '../../src/shared/job'
import type { Chat, Task } from '../../src/shared/types'

export interface Small {
  engine: Engine
  runs: Runs
  said: JobEvent[]
  woken: { agentId: string; text: string; taskId?: string }[]
  tasks: Task[]
  busy: Set<string>
  usual: Map<string, number>
  begun: string[]
  rights: Rights
  atWork: number
  level: string
  job(): string
}

export function small(dir: string, folder: string): Small {
  const chat = { id: 'c1', title: 'Northwind shop', cwd: folder, permission: 'auto', memberIds: ['a'] } as unknown as Chat
  const s = { said: [], woken: [], tasks: [], busy: new Set(), usual: new Map(), begun: [], atWork: 0, level: 'ok', rights: { permission: 'auto', accounts: ['a', 'b'], folder } } as unknown as Small
  const host: Partial<EngineHost> = {
    dataDir: dir, demo: true,
    emit: (ev) => void s.said.push(ev),
    chat: (id) => (id === 'c1' ? chat : undefined),
    chats: () => [chat],
    lead: () => null,
    tasks: () => s.tasks,
    rights: () => s.rights,
    cut: () => [],
    baseOf: (id) => id,
    atWork: () => s.atWork,
    busy: (who) => s.busy.has(who.agentId),
    wake: (who, text, more) => {
      if (typeof s.engine.may(s.engine.jobs.of('c1')?.id ?? '') === 'string') return false
      s.woken.push({ agentId: who.agentId, text, taskId: more?.taskId })
      return true
    },
    gate: () => undefined,
    waitsFor: () => undefined,
    begin: (_c, id) => void s.begun.push(id),
    storage: () => ({ keeper: () => ({ end() {} }), level: () => s.level, untilRoom: async (_: string[], o: { signal?: AbortSignal; say?: (w: string) => void }) => { while (s.level === 'full' && !o.signal?.aborted) { o.say?.('this drive is full'); await new Promise((r) => setTimeout(r, 40)) } } }) as never,
    times: () => ({ usual: (_: string, c: string) => (s.usual.has(c) ? { key: c, label: c, usual: { mid: s.usual.get(c), hi: s.usual.get(c), n: 3 } } : null), record: (_: string, c: string, ms: number) => void s.usual.set(c, ms) }) as never,
  }
  fs.mkdirSync(folder, { recursive: true })
  s.engine = new Engine(true, host as EngineHost)
  s.runs = new Runs(s.engine)
  s.runs.times = { ...s.runs.times, tick: 150 }
  s.engine.use({ runs: s.runs })
  s.engine.start()
  s.job = () => s.engine.jobFor('c1')!.id
  return s
}

/** Starts a command as an agent's `run` does, past the question whether it may. */
export function put(s: Small, command: string, o: { again?: boolean; by?: string; taskId?: string; cwd?: string; level?: string } = {}): string {
  const made = s.runs['make'](s.engine.jobs.get(s.job())!, { by: o.by ?? 'a', taskId: o.taskId, command, cwd: o.cwd ?? s.engine.host.chat('c1')!.cwd, what: 'A command', again: !!o.again, level: o.level ?? 'auto' })
  if (typeof made === 'string') throw new Error(made)
  s.runs['wind']()
  return made.run.id
}

export const folderOf = (dir: string, jobId: string, runId: string): string => path.join(dir, 'jobs', jobId, 'runs', runId)
