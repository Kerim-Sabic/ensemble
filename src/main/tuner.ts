// It tunes itself to this person's work (10.0, G14): keeps what src/shared/tune.ts learns from, one small row for each
// job that several hands or a checker were meant for: kinds, fixed words and numbers, never a word of the person's. A job
// is followed in memory only; one the app was closed on teaches nothing.
import path from 'node:path'
import { costOf } from '@shared/prices'
import { costlyWork, type Shape } from '@shared/shape'
import { gainOf, keyOf, settle, wayFor, type Hand, type TuneRow, type TuneState, type Way } from '@shared/tune'
import { leadStartLine } from '@shared/lead-model'
import type { Chat, Task } from '@shared/types'
import type { TurnUsage } from '@shared/usage'
import { proofOf, type Evidence } from '@shared/trace'
import { kindLabel, kindOf, stakesOf } from './learning'
import { readJson, writeJson } from './util'

/** One thing it learned, for Settings. */
export interface TuneLine { id: string; text: string }
export interface TunerHost {
  chats(): Iterable<Chat>
  tasks(chatId: string): Task[]
  /** What the lead ran on last, as its program names it. '': not known, or a first message on another one. */
  model(chat: Chat): string
  lead(chat: Chat): string | undefined
  unattended(chat: Chat): boolean
  /** Whether a file was changed in the chat by one of the agents' own hands since then. */
  edited(chatId: string, since: number): boolean
  evidence(chatId: string, from: number): Promise<Evidence>
}
interface Open { row: TuneRow; lead?: string; hands: Map<string, Hand>; priced: boolean }

const MOST = 300
const WAYS: readonly unknown[] = ['alone', 'split', 'checked']
const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 1000) / 1000 : undefined)
/** Everything that goes into the file and comes out of it: known fields only, so no title, name or word can end up there. */
export function cleanRow(raw: unknown): TuneRow | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const at = num(r.at, 0, 1e14), kind = String(r.kind || ''), model = String(r.model || '')
  if (!at || !/^[a-z-]{1,24}$/.test(kind) || !/^[a-z0-9._-]{1,60}$/.test(model) || !WAYS.includes(r.usual) || !WAYS.includes(r.way)) return null
  const gain = num(r.gain, -3, 3), share = num(r.share, 0, 1)
  return {
    at, kind, model, usual: r.usual as Way, way: r.way as Way, ...(r.trial === true ? { trial: true as const } : {}), ...(r.held === true ? { held: true as const } : {}),
    ...(gain !== undefined ? { gain } : {}), ...(share !== undefined ? { share } : {}), ...(typeof r.found === 'boolean' ? { found: r.found } : {}), ...(typeof r.bad === 'boolean' ? { bad: r.bad } : {}),
  }
}
const modelName = (m: string): string => m.toLowerCase().replace(/\[.*$/, '').replace(/[^a-z0-9._-]+/g, '-').slice(0, 60)

export class Tuner {
  private data?: { rows: TuneRow[]; state: TuneState; leadSince?: number }
  private readonly open = new Map<string, Open>()
  /** The last job of a chat, for what the person says to it next. */
  private readonly last = new Map<string, TuneRow>()
  private readonly file: string
  /** `made`: a made-up history for the demo, only to be read in Settings. Nothing goes by it, and it is never written down. */
  constructor(dataDir: string, private readonly host: TunerHost, private readonly now: () => number = Date.now, private made?: TuneRow[]) { this.file = path.join(dataDir, 'tuned.json') }

  private get d(): { rows: TuneRow[]; state: TuneState; leadSince?: number } {
    if (!this.data) {
      const raw = readJson<{ rows?: unknown; state?: unknown; leadSince?: unknown }>(this.file, {})
      const rows = (Array.isArray(raw?.rows) ? raw.rows : []).flatMap((r) => cleanRow(r) ?? []).slice(-MOST)
      const known = new Set(rows.map(keyOf))
      this.data = { rows, state: Object.fromEntries(Object.entries((raw?.state && typeof raw.state === 'object' ? raw.state : {}) as TuneState).filter(([k, w]) => known.has(k) && WAYS.includes(w))), leadSince: num(raw?.leadSince, 0, 1e14) }
    }
    return this.data
  }
  private save(): void { writeJson(this.file, this.d) }
  /** What is forgotten is not left in the copy kept beside the file either. */
  private wipe(): void { this.save(); this.save() }

  /** Chats that began lower count from here on (src/shared/lead-model.ts). */
  get leadSince(): number { return this.d.leadSince ?? 0 }

  /** A message of the person's to the lead: what was under way is no longer one job to learn from. */
  begin(chatId: string): void { this.open.delete(chatId) }

  /** The shape its words propose, or the one that proved better for this person's work of its kind. */
  shape(chat: Chat, text: string, said: Shape): Shape {
    if (said.kind === 'alone') return said
    const model = modelName(this.host.model(chat))
    if (!model) return said
    const [title, ...rest] = text.trim().split('\n'), kind = kindOf(title.slice(0, 300), rest.join('\n'))
    const stakes = !!stakesOf(title, rest.join('\n'), kind) || costlyWork(text) || this.host.unattended(chat)
    const t = wayFor(this.d.rows, this.d.state, { kind, model, usual: said.kind, stakes }, this.now())
    const row = cleanRow({ at: this.now(), kind, model, usual: said.kind, ...t })
    if (row) this.open.set(chat.id, { row, lead: this.host.lead(chat), hands: new Map(), priced: true })
    if (t.trial) return { ...said, why: `${said.why} It did not pay the last times; this is a try whether it does by now.` }
    if (t.way === said.kind) return said
    const line = this.line(keyOf({ kind, model, usual: said.kind }))
    return { kind: 'alone', atOnce: 1, parts: [], why: said.kind === 'split' ? `One at work, though the parts stand apart: ${line?.why ?? 'several did not pay the last times'}.` : `One at work, without a checker: ${line?.why ?? 'it found nothing the last times'}.` }
  }

  /** A reply ended: what it took and what it read. */
  turn(chatId: string, agentId: string, model: string | undefined, ms: number, usage: TurnUsage | undefined): void {
    const o = this.open.get(chatId)
    if (!o) return
    const usd = usage ? costOf(usage, model) : null, read = usage ? costOf({ ...usage, output: 0 }, model) : null
    if (usd === null || read === null) { o.priced = false; return }
    const h = o.hands.get(agentId) ?? { lead: agentId === o.lead, ms: 0, read: 0, usd: 0 }
    o.hands.set(agentId, { lead: h.lead, ms: h.ms + Math.max(0, ms), read: h.read + read, usd: h.usd + usd })
    // The model that did it, not the one that was expected.
    if (h.lead && model) o.row.model = modelName(model)
  }

  /** The person's request and all it set off are over. `more`: messages that came in on the way. */
  end(chat: Chat, ms: number, waited: number, more: number, cut: boolean): void {
    const o = this.open.get(chat.id)
    this.open.delete(chat.id)
    if (!o || cut || more) return
    const { row } = o, hands = [...o.hands.values()], usd = hands.reduce((a, h) => a + h.usd, 0)
    // Waiting for the person is neither anybody's work nor time several could have saved.
    if (row.way === 'split' && o.priced && waited < ms / 10) row.gain = gainOf(hands, ms - waited)
    const checks = row.way === 'checked' ? this.host.tasks(chat.id).filter((t) => t.createdAt >= row.at && t.to !== o.lead && t.status === 'done' && t.finishedAt && (t.kind || kindOf(t.title, t.brief)) === 'review') : []
    if (checks.length && o.priced && usd > 0) {
      row.share = [...new Set(checks.map((t) => t.to))].reduce((a, id) => a + (o.hands.get(id)?.usd ?? 0), 0) / usd
      row.found = this.host.edited(chat.id, Math.min(...checks.map((t) => t.finishedAt!)))
    }
    const kept = cleanRow(row)
    if (!kept) return
    const mended = !!chat.repair && chat.repair.from >= kept.at - 1000 && chat.repair.how !== 'before' && chat.repair.how !== 'luck'
    if (mended) kept.bad = true
    this.d.rows.push(kept)
    if (this.d.rows.length > MOST) this.d.rows.splice(0, this.d.rows.length - MOST)
    this.last.set(chat.id, kept)
    this.save()
    // Right only where the project's own checks said so.
    if (kept.usual === 'checked' && kept.way === 'alone' && !mended) void this.host.evidence(chat.id, kept.at).then((e) => {
      const p = proofOf(e)
      if (kept.bad || !p || (p === 'pass' && (e.uncertain.length || !e.passed.length))) return
      kept.bad = p === 'fail'
      this.save()
    }, () => undefined)
  }

  /** "That's wrong", said to the job before. */
  corrected(chatId: string): void {
    const r = this.last.get(chatId)
    if (!r || this.now() - r.at > 24 * 3_600_000 || r.bad) return
    r.bad = true
    this.save()
  }

  private get told(): TuneRow[] { return this.d.rows.length || !this.made ? this.d.rows : this.made }

  /** What one kind of work taught, once there is enough of it to say so. */
  private line(key: string): { text: string; why: string; learned: boolean; n: number } | null {
    const known = this.told, rows = known.filter((r) => keyOf(r) === key).slice(-20), first = rows[0]
    if (!first) return null
    const way = settle(known, key, this.d.state[key] || first.usual, this.now())
    const what = kindLabel(first.kind), name = what[0].toUpperCase() + what.slice(1)
    if (first.usual === 'split') {
      const g = rows.flatMap((r) => r.gain ?? []), by = Math.round((Math.exp(g.reduce((a, x) => a + x, 0) / (g.length || 1)) - 1) * 100)
      if (g.length < 4) return null
      const jobs = `${g.length} jobs like this`
      if (way === 'alone' && by > 0) return { n: g.length, learned: true, why: `in ${jobs} several took ${by} % more than one would have, time and allowance together`, text: `${name} in several parts: one agent does it alone. In ${jobs}, several took ${by} % more than one would have, time and allowance together.` }
      return way === 'split' && by < 0 ? { n: g.length, learned: false, why: '', text: `${name} in several parts: several at once. In ${jobs}, that took ${-by} % less than one would have, time and allowance together.` } : null
    }
    const f = rows.flatMap((r) => (r.found === undefined ? [] : [r.found])), hit = f.filter(Boolean).length
    if (f.length < 5) return null
    return way === 'alone'
      ? { n: f.length, learned: true, why: `in ${f.length - hit} of ${f.length} jobs like this a checker found nothing to change`, text: `${name} with a fault that hides: no checker any more. In ${f.length - hit} of ${f.length} jobs it found nothing to change.` }
      : { n: f.length, learned: false, why: '', text: `${name} with a fault that hides: a checker looks at it afterwards. In ${hit} of ${f.length} jobs something was changed after that.` }
  }

  /** At most five sentences, what it changed first. */
  lines(): TuneLine[] {
    const newest = new Map<string, string>()
    for (const r of this.told) newest.set(`${r.kind}|${r.usual}`, keyOf(r))
    const all = [...newest.values()].flatMap((id) => { const l = this.line(id); return l ? [{ id, ...l }] : [] }).sort((a, b) => Number(b.learned) - Number(a.learned) || b.n - a.n)
    const lead = leadStartLine(this.host.chats(), this.leadSince)
    return [...all.slice(0, lead ? 4 : 5).map(({ id, text }) => ({ id, text })), ...(lead ? [{ id: 'lead', text: lead }] : [])]
  }

  forget(id: string): void {
    if (id === 'lead') this.d.leadSince = this.now()
    else {
      const [kind, , usual] = String(id).split('|')
      this.made = this.made?.filter((r) => r.kind !== kind || r.usual !== usual)
      // Under every model: the sentence stands for the kind of work.
      this.d.rows = this.d.rows.filter((r) => r.kind !== kind || r.usual !== usual)
      for (const k of Object.keys(this.d.state)) if (k.startsWith(`${kind}|`) && k.endsWith(`|${usual}`)) delete this.d.state[k]
      this.last.clear()
    }
    this.wipe()
  }

  reset(): void {
    this.made = undefined
    this.data = { rows: [], state: {}, leadSince: this.now() }
    this.open.clear()
    this.last.clear()
    this.wipe()
  }
}

/** The demo's: code in parts did not pay, texts in parts did, and a checker of hidden faults keeps finding something. */
export const demoTuned = (now = Date.now()): TuneRow[] => [
  ...[0.2, 0.31, 0.12, 0.24, 0.18, 0.09, 0.22].map((gain, i) => ({ kind: 'code', usual: 'split', way: 'split', gain, i })),
  ...[-0.31, -0.22, -0.4, -0.28, -0.35, -0.19].map((gain, i) => ({ kind: 'writing', usual: 'split', way: 'split', gain, i })),
  ...[true, false, true, false, false, true, false].map((found, i) => ({ kind: 'code', usual: 'checked', way: 'checked', found, share: 0.22, i })),
].flatMap(({ i, ...r }) => cleanRow({ ...r, at: now - (8 - i) * 86_400_000, model: 'claude-opus-5-6', ...(i % 3 === 1 ? { held: true } : {}) }) ?? [])
