// Diagnose: the person says what is going wrong; Cortex finds the notes behind it and marks them as tumors.
// The engine is src/cortex/diagnose.ts (no app code in it). This file hands it what the app knows: the chats
// where the symptom came up and what the agents read in them (each chat's trace), the library's search, and
// one model call within a daily cap. Shapes: src/shared/cortex-types.ts (team board "Cortex diagnose").
import fs from 'node:fs'
import path from 'node:path'
import type { CortexDiagnosis, CortexGraphData, CortexTumor, CortexTumorAction, CortexTumorResult } from '../../shared/cortex-types'
import { evidenceOf, type TraceRecord } from '../../shared/trace'
import { act, complains, demoDiagnosis, diagnose, DiagnoseStore, resolveRef, scanLibrary, subjectTerms, topicTerms, type ChatEvidence, type DNote } from '../../cortex/diagnose'
import type { CortexCtx } from './ipc'
import type { Library } from './library'

const DAY = 86_400_000
/** Model calls Diagnose may make in a day (diagnoses and rewrite proposals together). */
export const DIAGNOSE_ASKS_PER_DAY = 30
/** What a cancelled diagnosis ends with. */
export const DIAGNOSE_CANCELLED = 'The diagnosis was cancelled; nothing was marked.'
/** How far back the chats are read, unless the person says otherwise. */
export const DIAGNOSE_DAYS = 90

/** What one chat's trace says, kept while its files do not change. */
interface TraceFacts {
  stamp: string
  reads: { ref: string; ts: number }[]
  errors: number
  retried: number
  stopped: number
  last: number
}
const traceCache = new Map<string, TraceFacts>()

function traceFiles(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((f) => /^trace(\.\d+)?\.jsonl$/.test(f)).sort((a, b) => (a === 'trace.jsonl' ? 1 : b === 'trace.jsonl' ? -1 : Number(b.split('.')[1]) - Number(a.split('.')[1])))
  } catch {
    return []
  }
}

/** The note an agent read in one tool line: vault_read names it; a plain file read names its path. */
function readOf(r: { name?: string; input?: string }): string | null {
  const name = String(r.name || '')
  const input = String(r.input || '')
  if (/vault_read$/.test(name)) {
    try {
      const o = JSON.parse(input) as { note?: string; path?: string }
      return o.note || o.path || null
    } catch {
      const m = /note: ([^·]+)/.exec(input)
      return m ? m[1].trim() : input.trim() || null
    }
  }
  if (name === 'Read' || name === 'read_file' || name === 'view') return input.split(' · ')[0].trim() || null
  return null
}

function factsOf(dir: string): TraceFacts {
  const files = traceFiles(dir)
  let stamp = ''
  for (const f of files) {
    try {
      const st = fs.statSync(path.join(dir, f))
      stamp += `${f}:${st.size}:${st.mtimeMs};`
    } catch {
      /* rotated meanwhile */
    }
  }
  const have = traceCache.get(dir)
  if (have && have.stamp === stamp) return have
  const out: TraceFacts = { stamp, reads: [], errors: 0, retried: 0, stopped: 0, last: 0 }
  for (const f of files) {
    let text = ''
    try {
      text = fs.readFileSync(path.join(dir, f), 'utf8')
    } catch {
      continue
    }
    for (const line of text.split('\n')) {
      if (!line) continue
      const isTool = line.startsWith('{"t":"tool"') && (line.includes('vault_read"') || line.includes('"name":"Read"'))
      const isEnd = line.startsWith('{"t":"turn-end"')
      const isTask = line.startsWith('{"t":"task"') && line.includes('"retried":true')
      if (!isTool && !isEnd && !isTask) continue
      try {
        const r = JSON.parse(line) as { t: string; ts: number; name?: string; input?: string; status?: string }
        out.last = Math.max(out.last, r.ts || 0)
        if (isTool) {
          const ref = readOf(r)
          if (ref) out.reads.push({ ref, ts: r.ts })
        } else if (isEnd) {
          if (r.status === 'error') out.errors++
          else if (r.status === 'interrupted') out.stopped++
        } else out.retried++
      } catch {
        /* a line cut short */
      }
    }
  }
  traceCache.set(dir, out)
  return out
}

/** The plain-words reason a reply did not finish, from the trace's own evidence classifier. */
function unfinishedIn(dir: string): string | null {
  const records: TraceRecord[] = []
  for (const f of traceFiles(dir)) {
    try {
      for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
        if (line.startsWith('{"t":"turn-end"') || line.startsWith('{"t":"task"') || line.startsWith('{"t":"turn-start"')) {
          try {
            records.push(JSON.parse(line) as TraceRecord)
          } catch {
            /* cut short */
          }
        }
      }
    } catch {
      /* gone */
    }
  }
  const e = evidenceOf(records, 0, Number.MAX_SAFE_INTEGER)
  const u = e.uncertain.find((x) => /stopped|not finish|not there yet/i.test(x.what))
  return u ? u.what : null
}

function chatTitles(chatsDir: string): Map<string, string> {
  const out = new Map<string, string>()
  try {
    for (const c of JSON.parse(fs.readFileSync(path.join(path.dirname(chatsDir), 'chats.json'), 'utf8')) as { id: string; title?: string }[]) out.set(c.id, c.title || '')
  } catch {
    /* no list: chats show by id */
  }
  return out
}

/** The chats of the last `days` days, each with what the symptom and its trace say. */
export async function gatherChats(ctx: Pick<CortexCtx, 'chatsDir' | 'chats'>, notes: Map<string, DNote>, root: string, symptom: string, days: number, now: number, progress?: (done: number, total: number) => void): Promise<ChatEvidence[]> {
  const chatsDir = ctx.chatsDir
  if (!chatsDir) return []
  let ids: string[] = []
  try {
    ids = fs.readdirSync(chatsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  } catch {
    return []
  }
  const since = now - days * DAY
  const titles = chatTitles(chatsDir)
  // Where the symptom came up: the chat index, by its words.
  const subject = subjectTerms(symptom)
  const hits = ctx.chats ? await ctx.chats(symptom, 120).catch(() => []) : []
  const bySymptom = new Map<string, { said?: string; complaint: boolean; ts: number; title: string }>()
  for (const h of hits) {
    const have = topicTerms(h.text)
    const covered = subject.filter((t) => [...have].some((w) => w === t || (t.length >= 5 && (w.startsWith(t) || t.startsWith(w))))).length
    // Most of the symptom's own words, not just one of them: "answers about pricing" is not every chat that mentions pricing.
    if (!subject.length || covered < Math.max(1, Math.ceil(subject.length * 0.6))) continue
    const e = bySymptom.get(h.chatId) || { complaint: false, ts: 0, title: h.title }
    const user = h.user
    if (user && !e.said) e.said = h.text
    // The symptom is a complaint already: the person restating most of a several-word symptom is complaining too.
    if (complains(h.text, user) || (user && subject.length >= 2 && covered / subject.length >= 0.75)) e.complaint = true
    e.ts = Math.max(e.ts, h.ts)
    bySymptom.set(h.chatId, e)
  }
  const out: ChatEvidence[] = []
  let done = 0
  for (const id of ids) {
    const dir = path.join(chatsDir, id)
    const f = factsOf(dir)
    progress?.(++done, ids.length)
    const s = bySymptom.get(id)
    const last = Math.max(f.last, s?.ts || 0)
    if (last && last < since) continue
    if (!f.reads.length && !s) continue
    const reads = [...new Set(f.reads.filter((r) => r.ts >= since).map((r) => resolveRef(notes, r.ref, root)).filter(Boolean) as string[])]
    // Bad means the symptom came up AND someone said it went wrong. Errors, retries and stops alone are too
    // often a usage limit or a network hiccup to blame a note for; they are told as context.
    const bad = !!s && s.complaint
    const why: string[] = []
    if (bad) {
      why.push(s!.said ? 'You said it went wrong' : 'An agent owned up to a mistake about it')
      if (f.retried) why.push(`${f.retried} ${f.retried === 1 ? 'task was' : 'tasks were'} retried`)
      if (f.errors) why.push(`${f.errors} ${f.errors === 1 ? 'turn' : 'turns'} ended in an error`)
      const u = unfinishedIn(dir)
      if (u) why.push(u)
    }
    out.push({ id, title: titles.get(id) || s?.title || id, at: last, matched: !!s, bad, why: bad ? why : [], reads, said: s?.said })
    if (done % 8 === 0) await new Promise((r) => setImmediate(r))
  }
  return out
}

/** A daily cap on Diagnose's model calls, kept in the app's own folder. */
function capped(ctx: CortexCtx): ((system: string, prompt: string) => Promise<string | null>) | null {
  if (!ctx.ask) return null
  const file = path.join(ctx.stateDir, 'diagnose-asks.json')
  return async (system, prompt) => {
    const day = new Date().toISOString().slice(0, 10)
    let s = { day, count: 0 }
    try {
      const r = JSON.parse(fs.readFileSync(file, 'utf8')) as typeof s
      if (r.day === day) s = r
    } catch {
      /* first today */
    }
    if (s.count >= (ctx.asksPerDay ?? DIAGNOSE_ASKS_PER_DAY)) return null
    s.count++
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(s))
    } catch {
      /* the cap is best effort */
    }
    return ctx.ask!(system, prompt)
  }
}

/** Puts the open tumors on the graph's nodes (drawn red). */
export function tumorsOnGraph(root: string | null, data: CortexGraphData): CortexGraphData {
  if (!root || !data.nodes.length) return data
  let open: CortexTumor[] = []
  try {
    open = new DiagnoseStore(root).open()
  } catch {
    return data
  }
  if (!open.length) return data
  const byPath = new Map<string, CortexTumor>()
  for (const t of open) if (!byPath.has(t.path) || byPath.get(t.path)!.likelihood < t.likelihood) byPath.set(t.path, t)
  return { ...data, nodes: data.nodes.map((n) => (byPath.has(n.id) ? { ...n, tumor: { id: byPath.get(n.id)!.id, likelihood: byPath.get(n.id)!.likelihood, kind: byPath.get(n.id)!.kind } } : n)) }
}

export function diagnoseApi(ctx: CortexCtx, lib: () => Library | null) {
  const root = (): string | null => lib()?.root ?? null
  const send = (p: { phase: 'chats' | 'notes' | 'judging' | 'done' | 'error'; done: number; total: number; message?: string }): void => {
    try {
      ctx.send('cortex:diagnose', p)
    } catch {
      /* the window is closed */
    }
  }
  let running: Promise<CortexDiagnosis> | null = null
  let abort: AbortController | null = null
  return {
    cortexDiagnose: async (symptom: string, opts?: { days?: number }): Promise<CortexDiagnosis> => {
      const r = root()
      const text = String(symptom || '').trim().slice(0, 600)
      if (!r) throw new Error('There is no library open.')
      if (!text) throw new Error('Say what is going wrong first.')
      if (running) throw new Error('A diagnosis is already under way.')
      const days = Math.max(1, Math.min(3650, Number(opts?.days) || DIAGNOSE_DAYS))
      const ac = new AbortController()
      abort = ac
      // Cancelled: stop at the next step, and mark nothing.
      const guard = (): void => {
        if (ac.signal.aborted) throw new Error(DIAGNOSE_CANCELLED)
      }
      const asker = capped(ctx)
      const ask = asker
        ? (system: string, prompt: string): Promise<string | null> =>
            Promise.race([asker(system, prompt), new Promise<null>((res) => ac.signal.addEventListener('abort', () => res(null), { once: true }))])
        : null
      running = (async () => {
        const now = Date.now()
        const store = new DiagnoseStore(r)
        const notes = scanLibrary(r)
        // The scripted demo team has no history to read: its demo vault gets a realistic, fixed diagnosis.
        if (ctx.demo && path.basename(r) === 'Demo vault') {
          const d = demoDiagnosis(text, notes, now)
          store.record(d)
          send({ phase: 'done', done: 1, total: 1 })
          return d.diagnosis
        }
        send({ phase: 'chats', done: 0, total: 0, message: 'Reading what happened in the chats' })
        const chats = await gatherChats(ctx, notes, r, text, days, now, (done, total) => {
          guard()
          if (done % 5 === 0 || done === total) send({ phase: 'chats', done, total })
        })
        guard()
        let searched: { path: string; score: number }[] = []
        try {
          searched = ((await ctx.find?.(text, { limit: 20 })) || []).map((h) => ({ path: h.path, score: h.score }))
        } catch {
          /* the engine is busy: words alone */
        }
        guard()
        const st = store.load()
        const res = await diagnose({
          symptom: text, notes, chats, searched, ask, now, dismissed: st.dismissed,
          progress: (p) => {
            guard()
            send(p)
          },
        })
        guard()
        store.record(res)
        send({ phase: 'done', done: 1, total: 1, message: res.diagnosis.verdict })
        return res.diagnosis
      })()
      try {
        return await running
      } catch (e) {
        send({ phase: 'error', done: 0, total: 0, message: (e as Error).message })
        throw e
      } finally {
        running = null
        if (abort === ac) abort = null
      }
    },
    /** Stops the diagnosis under way: it ends with an error saying so, and nothing is marked. */
    cortexDiagnoseCancel: async (): Promise<void> => {
      const run = running
      abort?.abort()
      await run?.catch(() => undefined)
    },
    cortexDiagnosisLast: async (): Promise<CortexDiagnosis | null> => {
      const r = root()
      return r ? new DiagnoseStore(r).load().last : null
    },
    cortexTumors: async (): Promise<CortexTumor[]> => {
      const r = root()
      return r ? new DiagnoseStore(r).open() : []
    },
    cortexTumorAct: async (id: string, action: CortexTumorAction): Promise<CortexTumorResult> => {
      const l = lib()
      if (!l) throw new Error('There is no library open.')
      return act(
        {
          store: new DiagnoseStore(l.root),
          // Through the window's library: hash-locked, and its own view of the note stays right.
          save: (rel, text, hash) => {
            const s = l.save(rel, text, hash)
            return s.ok ? { ok: true, hash: s.hash } : s.conflict ? { ok: false, conflict: true } : { ok: false, error: 'error' in s ? s.error : undefined }
          },
          ask: capped(ctx),
          changed: (rel) => {
            try {
              l.refresh(true)
              ctx.noted?.(rel)
            } catch {
              /* the watcher picks it up */
            }
          },
        },
        String(id || ''),
        action,
      )
    },
  }
}
