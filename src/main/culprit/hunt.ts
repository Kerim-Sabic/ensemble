// When the app looks for the change that broke a check, and with what it already knows: its own record says when the
// check passed and how long it takes, the line of time how the folder was. Two ways lead here: a repair whose first round
// did not help (src/main/repair.ts), and an agent that asks for it through `run` (find-change).
import { checkKey } from '@shared/check-id'
import type { Culprit } from '@shared/culprit'
import type { Rights } from '@shared/job'
import { checkRuns, type TraceRecord } from '@shared/trace'
import type { Account, Chat, Item } from '@shared/types'
import type { Engine } from '../engine'
import { mayUseShell } from '../engine/shell-rights'
import type { Storage } from '../storage/storage'
import type { Undo } from '../undo'
import { findCulprit } from './index'

export interface HuntHost {
  data: string
  engine: Engine
  storage(): Storage
  undo(): Undo
  records(chatId: string, from: number): Promise<TraceRecord[]>
  /** The messages of the chat's person, and what a row is called. */
  asked(chat: Chat): Item[]
  title(chatId: string, row: string): string
}

/** As far back as a pass is looked for. */
const BACK_MS = 7 * 86_400_000
/** What the agent types in `run` to have it looked for. */
export const FIND = /^\s*find-change\s+(\S[\s\S]*)$/

const mid = (l: number[]): number | undefined => (l.length ? l.sort((a, b) => a - b)[l.length >> 1] : undefined)

export interface Known { passedAt?: number; dir?: string; said?: string; took?: number }
/** What the record says of a check: when it last passed before it began to fail, and what the failure said. */
export function knownOf(recs: TraceRecord[], command: string): Known {
  const all = checkRuns(recs)
  const last = all.findLast((r) => r.command === command && r.state === 'failed') ?? all.findLast((r) => r.command === command)
  if (!last) return {}
  const key = `${last.what}|${checkKey(last.id)}`
  const same = all.filter((r) => `${r.what}|${checkKey(r.id)}` === key)
  const passed = same.findLast((r) => r.state === 'passed' && r.at < last.at)
  return { passedAt: passed?.ts, dir: last.id.dir || undefined, said: last.state === 'failed' ? last.tail || last.summary : undefined, took: mid(same.map((r) => r.ts - r.start).filter((ms) => ms > 0)) }
}

/** Why the app may not run it by itself here, or null. It runs what this agent could run now without asking anybody. */
function barred(who: Account, chat: Chat, rights: Rights | string): string | null {
  if (typeof rights === 'string') return rights
  if (rights.permission === 'ask' || rights.permission === 'edits') return 'This chat asks before every command.'
  const may = mayUseShell(who, chat, rights.permission)
  return typeof may === 'string' ? may : may.ask ? 'This chat asks before every command.' : null
}

export async function hunt(h: HuntHost, chat: Chat, who: Account, what: { command: string; cwd?: string }, signal?: AbortSignal): Promise<Culprit | { no: string }> {
  const job = h.engine.on ? h.engine.jobFor(chat.id) : null
  const runs = h.engine.runs
  if (!job || !runs) return { no: 'Commands of the app are not on.' }
  const bar = barred(who, chat, h.engine.may(job.id))
  if (bar) return { no: bar }
  const recs = await h.records(chat.id, Date.now() - BACK_MS)
  const known = knownOf(recs, what.command)
  const r = await findCulprit({
    cwd: what.cwd || chat.cwd, data: h.data, command: what.command, ...known, signal, kept: h.undo().states(chat.id),
    request: (file, before) => {
      const step = recs.findLast((x) => x.t === 'tool' && x.ok && x.ts <= before && !!x.paths?.some((p) => p.replace(/\\/g, '/').endsWith(`/${file}`) || p.replace(/\\/g, '/') === file))
      const row = step && h.asked(chat).findLast((i) => i.ts <= step.ts)
      return (row && h.title(chat.id, row.id)) || undefined
    },
    place: async () => {
      const p = await h.storage().place({ kind: 'temporary', name: 'looking for a change', chatId: chat.id, days: 1 })
      return p.ok ? p.dir : null
    },
    run: async (command, cwd, stop) => {
      const now = h.engine.may(job.id)
      if (barred(who, chat, now)) return { code: null, tail: '' }
      const { run, tail } = await runs.check(job, { command, cwd, what: 'Looking for the change that broke it' }, stop)
      return { code: run.state === 'ended' ? run.code ?? 1 : null, tail }
    },
  })
  // For whoever looks into it; no file, command or word of the project.
  if ('no' in r) console.log(`[culprit] nothing said: ${r.no}`)
  return r
}
