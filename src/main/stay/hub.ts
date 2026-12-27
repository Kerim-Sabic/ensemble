// What "Keep it up to date" needs of the app, kept out of hub.ts. The asking, the permission and the rule against
// reaching further than the project are the buttons' own (buttons/hub.ts).
import fs from 'node:fs'
import path from 'node:path'
import type { HubEvent, Item } from '@shared/types'
import { baseOf, ofOneTime, PAGE, sourcesOf, type StaySource } from '../../shared/stay'
import type { ButtonsHost } from '../buttons'
import type { AgentSession } from '../session'
import { stayWorkerFile } from './aside'
import type { StayHost } from './index'

interface Needs {
  kept: ButtonsHost
  emit(ev: HubEvent): void
  session(chatId: string, agentId: string): AgentSession | undefined
  wants(session: AgentSession): void
  ended(chatId: string, agentId: string, said: string): void
  /** A result stands there anew: its picture and its rows are the old ones. */
  remade(chatId: string, file: string): void
  say(title: string, body: string, chatId: string): void
}

const MOST = 80 * 1024 * 1024
async function get(url: string, signal: AbortSignal): Promise<{ status: number; type: string; body: Buffer }> {
  const r = await fetch(url, { redirect: 'follow', headers: { accept: '*/*' }, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) })
  const parts: Uint8Array[] = []
  let n = 0
  for await (const p of (r.body || []) as AsyncIterable<Uint8Array>) {
    n += p.length
    if (n > MOST) throw new Error('too large')
    parts.push(p)
  }
  return { status: r.status, type: r.headers.get('content-type') || '', body: Buffer.concat(parts) }
}

export function stayHost(n: Needs): StayHost {
  const { kept } = n
  return {
    dataDir: kept.dataDir,
    run: kept.run,
    changed: (stays) => n.emit({ type: 'stays', stays }),
    tell: (chatId, agentId, text) => {
      const s = n.session(chatId, agentId)
      if (!s) return false
      n.wants(s)
      s.enqueue({ kind: 'auto', text, origin: { kind: 'human' }, itemIds: [], onDone: (ev) => n.ended(chatId, agentId, ev.status === 'done' ? ev.resultText : 'It was stopped before it could be tried.') })
      return true
    },
    allowed: kept.allowed,
    reach: kept.reach,
    room: kept.room,
    get,
    workerFile: stayWorkerFile(),
    remade: (c) => { for (const m of c.made) n.remade(c.chatId, path.join(c.cwd, m)) },
    say: (c) => n.say(`${baseOf(c.made[0])} is not up to date any more`, `${c.why} The last good one stays.`, c.chatId),
  }
}

/**
 * A file or a folder of the project that was there before the job. What the job wrote on its way, such as a download
 * of an address, is no source: it would never change again, and the page would call itself current for ever.
 */
export const kindIn = (cwd: string, start: number, end: number) => (rel: string): 'file' | 'folder' | null => {
  try {
    const st = rel ? fs.statSync(path.join(cwd, rel)) : null
    const within = (t: number): boolean => t >= start && t <= end + 1000
    if (!st || within(st.birthtimeMs) || (st.isFile() && within(st.mtimeMs))) return null
    return st.isDirectory() ? 'folder' : 'file'
  } catch {
    return null
  }
}

/** What a finished job read and made, from its record. */
export function stayFrom(items: Item[], turnId: string, cwd: string, made: string[]): { reads: StaySource[]; made: string[] } | null {
  const end = items.find((i) => i.id === turnId)
  if (!end || end.kind !== 'turn') return null
  const asked = items.findLast((i) => i.kind === 'user' && i.ts <= end.ts && !i.withdrawn)
  const root = path.resolve(cwd).toLowerCase() + path.sep
  const mine = [...new Set(made.map((m) => path.resolve(cwd, m)).filter((m) => m.toLowerCase().startsWith(root)).map((m) => path.relative(cwd, m)))]
  const pages = mine.filter((m) => PAGE.test(m) && fs.existsSync(path.join(cwd, m)))
  if (!pages.length || pages.length > 4) return null
  const steps = items.filter((i) => i.kind === 'tool' && i.ts >= (asked?.ts || 0) && i.ts <= end.ts + 5000).map((i) => (i.kind === 'tool' ? { name: i.name, input: i.input } : { name: '', input: null }))
  const reads = sourcesOf(steps, asked?.kind === 'user' ? asked.text : '', cwd, mine, kindIn(cwd, asked?.ts || 0, end.ts))
  // Named for one week or month, it stays as it is, and the next is another file: that is a job for a button.
  return reads.length && !reads.some(ofOneTime) ? { reads, made: pages } : null
}
