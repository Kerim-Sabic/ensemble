// The facts behind "what did this job make" (src/shared/thing.ts), for every chat and without an agent's help: from the
// list of what can be looked at (results.ts), from the chat's own record (trace) and from what the lead said last.
//
// The start page asks for the newest few chats of maybe hundreds, so an answer is kept until its chat changes, every
// read is bounded and goes on beside the app, and a chat from before there was a list is not read whole for it.
import fs from 'node:fs'
import path from 'node:path'
import type { Chat, HubEvent, Item } from '@shared/types'
import { codeFile, runOf, runSummary, runVerdict, type TraceRecord } from '@shared/trace'
import type { Shown } from '@shared/preview'
import { HANDED_IN } from '@shared/button'
import { askedOf } from '@shared/next-steps'
import { sepOf, sheetOf, tableOf, thingOf, type Thing } from '@shared/thing'

export interface ThingsHost {
  dataDir: string
  emit(ev: HubEvent): void
  chats(): Chat[]
  chat(chatId: string): Chat | undefined
  busy(chatId: string): boolean
  lead(chat: Chat): { id: string; name: string } | undefined
  /** The lead's rows, when the engine has them in memory. */
  rows(chatId: string, accountId: string): Item[] | undefined
  records(chatId: string, from: number, budget: number): Promise<TraceRecord[]>
  writtenAt(chatId: string): Promise<number>
  /** What there is to look at. Null: this chat never had a list. */
  made(chatId: string): Promise<Shown[] | null>
}

/** How many chats are answered for when none is named. */
const NEWEST = 9
const ASK_MOST = 40
const RECORD_BYTES = 256 * 1024
/** A transcript larger than this is not read for it: parsing it would hold the app. The record has the start of the last reply. */
const ROWS_MAX = 512 * 1024
const HEAD = 12 * 1024
const COUNT_MAX = 4 * 1024 * 1024
const MONTH = 30 * 24 * 3600_000
/** What a page can have wrong and still look like itself. Without its styles, empty or with a broken script it may not. */
const SMALL = new Set(['wide', 'viewport', 'overlap'])

/**
 * Its pictures that are still on this computer. When none is, the newest older one of the same thing: old pictures are cleared
 * away, and a thing should still be recognised. One without faults first, then one whose faults leave it recognisable.
 */
async function onDisk(looks: string[], shown?: Shown): Promise<string[]> {
  const there = (file: string): Promise<boolean> => fs.promises.stat(file).then((s) => s.isFile(), () => false)
  const kept = await Promise.all(looks.map(there))
  const left = looks.filter((_, i) => kept[i])
  if (left.length || shown?.kind === 'picture') return left
  const older = [...(shown?.versions || [])].reverse().filter((v) => v.look && !looks.includes(v.look) && (v.found || []).every((f) => SMALL.has(f.kind)))
  for (const v of [...older.filter((v) => !v.found?.length), ...older.filter((v) => v.found?.length)]) if (await there(v.look!)) return [v.look!]
  return []
}

interface Kept { key: string; thing: Thing | null }

export class Things {
  private kept = new Map<string, Kept>()
  private going = new Map<string, Promise<Thing | null>>()
  private timers = new Map<string, NodeJS.Timeout>()
  private told = new Map<string, string>()
  private over = false

  constructor(private host: ThingsHost) {}

  /** The thing of each of these chats, or of the newest ones. Chats with nothing to show are left out. */
  async of(chatIds?: string[]): Promise<Thing[]> {
    const ids = chatIds?.length
      ? [...new Set(chatIds)].slice(0, ASK_MOST)
      : this.host.chats().filter((c) => !c.watchId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, NEWEST).map((c) => c.id)
    return (await Promise.all(ids.map((id) => this.one(id).catch(() => null)))).filter((t): t is Thing => !!t)
  }

  /** `anew`: something has changed since, so an answer on its way, which may still say "at work", will not do. */
  one(chatId: string, anew = false): Promise<Thing | null> {
    const now = this.going.get(chatId)
    if (now && !anew) return now
    const run: Promise<Thing | null> = (now ? now.catch(() => null).then(() => this.read(chatId)) : this.read(chatId)).finally(() => { if (this.going.get(chatId) === run) this.going.delete(chatId) })
    this.going.set(chatId, run)
    return run
  }

  private async read(chatId: string): Promise<Thing | null> {
    const chat = /^[\w-]+$/.test(chatId) ? this.host.chat(chatId) : undefined
    if (!chat) return null
    const busy = this.host.busy(chatId)
    const lead = this.host.lead(chat)
    const [shown, recorded] = await Promise.all([this.host.made(chatId).then((s) => s || []), this.host.writtenAt(chatId)])
    const held = lead && this.host.rows(chatId, lead.id)
    // The rows and the start of a table or a text are read from the file, and the file may be another by now.
    const written = shown.filter((s) => s.full && (s.kind === 'table' || s.kind === 'document')).slice(-3).map((s) => fs.promises.stat(s.full!).then((x) => x.mtimeMs, () => 0))
    const key = [...(await Promise.all(written)), chat.title, chat.updatedAt, busy, chat.recovery?.at || 0, chat.toReview?.n || 0, chat.repair?.at || 0, recorded, held?.length ?? -1, ...shown.map((s) => `${s.id}.${s.version}.${s.at}.${s.versions?.at(-1)?.looked || 0}.${s.versions?.at(-1)?.look || ''}`)].join('|')
    const had = this.kept.get(chatId)
    if (had?.key === key) return had.thing

    const [rows, recs] = await Promise.all([
      held || (lead ? this.file(chatId, lead.id) : null),
      this.host.records(chatId, Math.max(0, chat.updatedAt - MONTH), RECORD_BYTES).catch(() => [] as TraceRecord[]),
    ])
    const last = lastWords(rows || [], recs, lead?.id)
    const files = new Set<string>()
    const checks = new Map<string, boolean>()
    let ended: { at: number; status: 'done' | 'interrupted' | 'error' } | undefined
    for (const r of recs) {
      if (r.ts < last.since) continue
      if (r.t === 'tool') {
        for (const p of r.paths || []) files.add(p)
        // A check that passed says nothing about what was changed after it.
        if (r.paths?.some(codeFile)) for (const [what, passed] of checks) if (passed) checks.delete(what)
        // Told as the finish card tells it, so the two never say different things.
        const what = r.command && runOf(r.command)
        const state = what && runVerdict(r.command!, r.ok, r.run?.summary || (r.tail ? runSummary(r.tail) : undefined)).state
        if (what && (state === 'passed' || state === 'failed')) checks.set(what, state === 'passed')
      // Stopped while the lead waited for the others: its own words had ended well, the job has not.
      } else if (r.t === 'turn-end' && (!lead || r.agent === lead.id || r.status === 'interrupted')) ended = { at: r.ts, status: r.status }
    }
    const thing = thingOf({
      chatId,
      chat: chat.title,
      busy,
      since: last.since,
      ended: ended?.at || last.at,
      status: ended?.status,
      cut: !!chat.recovery,
      request: last.request,
      said: last.said,
      asked: rows && lead && !busy ? askedOf(rows, lead.name)?.text : undefined,
      shown,
      files: [...files],
      checks: [...checks].map(([what, passed]) => ({ what, passed })),
      review: chat.toReview?.n || 0,
      ...(chat.repair && chat.repair.state !== 'active' && (chat.repair.at || 0) >= last.since ? { repair: chat.repair.how } : {}),
    })
    // Work that was cut off may have ended before the picture of its last version was taken: then the one before it is shown.
    if (thing?.looks.length || (thing?.state === 'stopped' && thing.shownId)) thing.looks = await onDisk(thing.looks, shown.find((s) => s.id === thing.shownId))
    if (thing?.full && thing.kind === 'document') Object.assign(thing, await sheetFrom(thing.full))
    if (thing?.full && thing.kind === 'table') Object.assign(thing, await tableFrom(thing.full))
    this.kept.set(chatId, { key, thing })
    if (this.kept.size > 300) this.kept.delete(this.kept.keys().next().value as string)
    return thing
  }

  /** A lead's rows from its file, when that is small and whole. */
  private async file(chatId: string, accountId: string): Promise<Item[] | null> {
    if (!/^[\w.-]+$/.test(accountId) || accountId.includes('..')) return null
    const file = path.join(this.host.dataDir, 'chats', chatId, `${accountId}.json`)
    try {
      if ((await fs.promises.stat(file)).size > ROWS_MAX) return null
      if (await fs.promises.stat(`${file}.log`).then((s) => s.size > 0, () => false)) return null
      const v = JSON.parse(await fs.promises.readFile(file, 'utf8')) as unknown
      return Array.isArray(v) ? (v as Item[]) : null
    } catch {
      return null
    }
  }

  /** Every event of the hub passes here. A chat whose work or things moved is looked at again a moment later. */
  observe(ev: HubEvent): void {
    if (this.over) return
    if (ev.type === 'result') this.soon(ev.result.chatId)
    else if (ev.type === 'item' && (ev.item.kind === 'turn' || (ev.item.kind === 'user' && !ev.item.queued))) this.soon(ev.chatId)
  }

  /** Something no event tells of: the app has finished looking, or has made the thing anew itself. */
  again(chatId: string): void {
    if (!this.over) this.soon(chatId)
  }

  private soon(chatId: string): void {
    if (this.timers.has(chatId)) return
    const t = setTimeout(() => {
      this.timers.delete(chatId)
      void this.one(chatId, true).then((thing) => {
        const said = JSON.stringify(thing)
        if (this.over || this.told.get(chatId) === said) return
        this.told.set(chatId, said)
        this.host.emit({ type: 'thing', chatId, thing })
      }, () => undefined)
    }, 350)
    t.unref?.()
    this.timers.set(chatId, t)
  }

  forget(chatId: string): void {
    clearTimeout(this.timers.get(chatId))
    this.timers.delete(chatId)
    this.kept.delete(chatId)
    this.told.delete(chatId)
  }

  dispose(): void {
    this.over = true
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }
}

/** What the person asked last, when, and what the lead said to it: from its rows, or from the record where they were not read. */
function lastWords(rows: Item[], recs: TraceRecord[], leadId?: string): { since: number; at: number; request: string; said: string } {
  let from = -1
  for (let i = rows.length - 1; i >= 0 && from < 0; i--) {
    const it = rows[i]
    if (it.kind === 'user' && !it.queued && !it.steered && !it.withdrawn) from = i
  }
  if (rows.length) {
    let said = ''
    let at = 0
    for (let i = rows.length - 1; i > from; i--) {
      const it = rows[i]
      if (it.kind !== 'assistant' || !it.text?.trim() || HANDED_IN.test(it.text)) continue
      said = it.text
      at = it.ts
      break
    }
    const ask = from >= 0 ? rows[from] : undefined
    return { since: ask?.ts || 0, at, request: ask?.kind === 'user' ? ask.text : '', said }
  }
  let since = 0
  let said = ''
  let at = 0
  for (const r of recs) {
    if (r.t === 'turn-start' && r.kind === 'user' && (!leadId || r.agent === leadId)) {
      since = r.ts
      said = ''
    } else if (r.t === 'turn-end' && r.said && !HANDED_IN.test(r.said) && (!leadId || r.agent === leadId)) {
      said = r.said
      at = r.ts
    }
  }
  return { since, at, request: '', said }
}

async function head(file: string, bytes = HEAD): Promise<{ text: string; whole: boolean }> {
  const h = await fs.promises.open(file, 'r')
  try {
    const size = (await h.stat()).size
    const b = Buffer.alloc(Math.min(bytes, size))
    const n = (await h.read(b, 0, b.length, 0)).bytesRead
    return { text: b.toString('utf8', 0, n), whole: n >= size }
  } finally {
    await h.close()
  }
}

/** The start of a document written as text. Word files and PDFs are opened by the window itself. */
async function sheetFrom(file: string): Promise<Partial<Thing>> {
  if (!/\.(md|markdown|txt|rtf)$/i.test(file) || /\.rtf$/i.test(file)) return {}
  try {
    const sheet = sheetOf((await head(file)).text)
    return sheet.length ? { sheet } : {}
  } catch {
    return {}
  }
}

async function tableFrom(file: string): Promise<Partial<Thing>> {
  if (!/\.(csv|tsv)$/i.test(file)) return {}
  try {
    const { text, whole } = await head(file, COUNT_MAX)
    const rows = tableOf(text.slice(0, 40_000), sepOf(text))
    if (!rows.length) return {}
    // Line ends inside a cell are rare; where there are quotes the number is left out rather than guessed.
    const count = whole && !text.includes('"') ? Math.max(0, text.split('\n').filter((l) => l.trim()).length - 1) : undefined
    return { table: { rows, ...(count !== undefined ? { count } : {}) } }
  } catch {
    return {}
  }
}
