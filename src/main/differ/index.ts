// What is different in a thing on show between two moments, or between a moment and now: found by looking at both, never
// by asking a model, and nothing is written anywhere. Pages are opened out of sight (preview/both.ts); what they showed,
// and tables and documents, are compared in a thread that starts with the first question and goes again soon after.
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Differs } from '@shared/differ/shown'
import type { Results } from '../preview/results'
import type { Undo } from '../undo'
import { shownThen } from '../undo/thing'
import { jobs, READ, type Jobs } from './jobs'
import type { FromDiffer, ToDiffer } from './worker'

const REST = 15_000, LATE = 8_000, LARGE = 12 * 1024 * 1024, TEXT = 200_000
/** So many moments back it is looked for a difference that can be seen. */
const BACK = 3

function workerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['differ-worker.js', 'differ-worker.mjs'] : []) if (fs.existsSync(path.join(here, name))) return path.join(here, name)
  return null
}

let worker: Worker | null = null, next = 1, idle: NodeJS.Timeout | undefined
const waits = new Map<number, (r: unknown) => void>()
function stop(): void {
  const w = worker
  worker = null
  for (const done of waits.values()) done(undefined)
  waits.clear()
  void w?.terminate()
}
async function aside<K extends keyof Jobs>(job: K, ...args: Parameters<Jobs[K]>): Promise<ReturnType<Jobs[K]> | null> {
  const file = workerFile()
  if (!file) return (jobs[job] as (...a: unknown[]) => ReturnType<Jobs[K]>)(...args)
  clearTimeout(idle)
  if (!worker) {
    const w = (worker = new Worker(file, { resourceLimits: { maxOldGenerationSizeMb: 1024 } }))
    w.unref()
    w.on('message', (m: FromDiffer) => { waits.get(m.id)?.(m.result); waits.delete(m.id) })
    w.on('error', () => { if (worker === w) stop() })
  }
  const id = next++
  // Something that takes this long is not waited for: a quiet line is not worth it.
  const late = setTimeout(stop, LATE)
  const r = await new Promise<unknown>((done) => { waits.set(id, done); worker!.postMessage({ id, job, args } satisfies ToDiffer) })
  clearTimeout(late)
  if (!waits.size) { clearTimeout(idle); idle = setTimeout(stop, REST); idle.unref?.() }
  return (r as ReturnType<Jobs[K]> | undefined) ?? null
}

/** `then`: the moments it may be held against, nearest first. `now`: a moment, or empty for how things are. */
export async function timeDiffer(undo: Undo, results: Results, chatId: string, then: string[], now: string, shownId: string, size: { w: number; h: number }): Promise<Differs | null> {
  const shown = results.store.list(chatId).find((s) => s.id === shownId)
  const top = then.length ? undo.then(chatId, then[0])?.root : undefined
  if (!shown?.full || !top) return null
  const b = await shownThen(undo, chatId, shown, now, top)
  if (!b) return null
  let tries = 0
  for (const id of then.slice(0, 40)) {
    const a = await shownThen(undo, chatId, shown, id, top)
    // What was not kept cannot be held against anything, and neither can what is older.
    if (!a) return null
    if (a.key === b.key) { if (then.length === 1) return { then: id, things: [] }; continue }
    const found = await differ(shown.kind === 'page', shown.full, a, b, size)
    if (!found) return null
    if (found.things.length || found.texts || then.length === 1 || ++tries >= BACK) return { then: id, ...found }
  }
  return null
}

type Shown = NonNullable<Awaited<ReturnType<typeof shownThen>>>
async function differ(page: boolean, name: string, a: Shown, b: Shown, size: { w: number; h: number }): Promise<Omit<Differs, 'then'> | null> {
  if (page) {
    if (!a.site || !b.site) return null
    const { seeBoth } = await import('../preview/both')
    const both = await seeBoth(a.site, b.site, size)
    return both && aside('page', both.then, both.now)
  }
  const [x, y] = [a.bytes?.(), b.bytes?.()]
  if (!x || !y || x.length > LARGE || y.length > LARGE) return null
  if (/\.(?:md|markdown)$/i.test(name)) return x.length > TEXT || y.length > TEXT ? null : { things: [], texts: { then: x.toString('utf8'), now: y.toString('utf8') } }
  return READ.test(name) ? aside('file', name, x, y) : null
}
