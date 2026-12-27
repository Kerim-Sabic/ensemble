// A rehearsal before what cannot be undone: while a question about a command stands, the command is played on a copy, and
// the question gets one sentence about what would happen. It decides nothing and asks nothing. Where it is not sure
// (another program, a server, a script that cannot be read, too much, too slow) the question stays as it always was.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Given, Job, Trial } from './play'

/** The sentence is there by then, or it does not come. */
const LIMIT_MS = 10_000
const ROOM = 1024 ** 3

/** `kept`: files of which a copy is made first when the person says yes. The answer comes once nothing holds the project's files. */
export type Rehearse = (job: Job, kept: () => string[], signal: AbortSignal) => Promise<string | undefined>

export function rehearseWorkerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['rehearse-worker.js', 'rehearse-worker.mjs'] : []) {
    const p = path.join(here, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

export interface RehearseHost {
  dataDir: string
  workerFile?: () => string | null
  /** Only for the checks: plays it without a thread, and hears why there is no sentence. */
  trial?(job: Given, stop: AbortSignal): Promise<Trial>
  told?(t: Trial): void
}

const roomsOf = (dataDir: string): string => path.join(dataDir, 'rehearsal')
/** Those under way. */
const live = new Set<string>()
const rid = (dir: string): Promise<void> => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }).catch(() => undefined)

/** What an app that was ended in the middle of a rehearsal left behind. */
export async function tidyRehearsals(dataDir: string): Promise<void> {
  const base = roomsOf(dataDir)
  const left = await fs.promises.readdir(base).catch(() => [] as string[])
  await Promise.all(left.filter((n) => !live.has(n)).map((n) => rid(path.join(base, n))))
}

export function rehearser(host: RehearseHost): Rehearse {
  return async (job, kept, signal) => {
    // The question first.
    await new Promise((done) => setImmediate(done))
    const start = Date.now()
    const id = randomUUID().slice(0, 13)
    const room = path.join(roomsOf(host.dataDir), id)
    live.add(id)
    let t: Trial = { why: 'it could not begin', ms: 0 }
    try {
      const s = await fs.promises.statfs(host.dataDir).catch(() => null)
      if (s && s.bavail * s.bsize < ROOM) t = { why: 'no room for a copy', ms: 0 }
      else if (!signal.aborted) {
        await fs.promises.mkdir(room, { recursive: true })
        const given = { ...job, room, kept: kept(), until: start + LIMIT_MS - 300 }
        const file = host.workerFile?.()
        if (file) t = await inThread(file, given, signal)
        else if (host.trial) t = await host.trial(given, signal)
      }
    } catch { /* the question stays as it is */ }
    void rid(room).then(() => live.delete(id))
    host.told?.({ ...t, ms: Date.now() - start })
    return signal.aborted ? undefined : t.said
  }
}

function inThread(file: string, given: Given, signal: AbortSignal): Promise<Trial> {
  return new Promise((done) => {
    let t: Trial = { why: 'the thread ended', ms: 0 }
    let late: NodeJS.Timeout | undefined
    const w = new Worker(file, { workerData: given, stdout: true, stderr: true })
    const end = (): void => { w.postMessage('stop'); late ??= setTimeout(() => void w.terminate(), 1500) }
    const timer = setTimeout(end, Math.max(0, given.until - Date.now()))
    signal.addEventListener('abort', end)
    if (signal.aborted) end()
    w.on('message', (m: Trial) => { t = m })
    w.on('error', () => undefined)
    w.on('exit', () => { clearTimeout(timer); clearTimeout(late); signal.removeEventListener('abort', end); done(t) })
  })
}
