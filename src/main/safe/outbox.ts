// The tray: what the team wants to send, held as the thing itself until the person presses. A press stands for exactly
// what was on the screen; anything changed since does not leave. What is on its way is written down first, so a crash
// never sends twice and never hides that something may have gone.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goesOut, outName, outShown, heldWords, type OutboxView, type OutItem, type OutPiece, type OutPress, type OutRule, type OutWhat } from '@shared/outbox'
import { readJson, uid, writeJson } from '../util'

export interface OutCall { chatId: string; agentId: string; accountId: string; service: string; tool: string; input: unknown; cwd: string }
/** The app's own connection behind a service's name, or null when it belongs to the agent's account. */
export interface OutLink { name: string; rev: string }
export interface OutHost {
  file: string
  link(service: string, accountId: string, by: 'app' | 'social'): OutLink | null
  /** Sends it over the app's own connection. Throws when it is not known whether it arrived. */
  send(item: OutItem): Promise<{ ok: boolean; text: string }>
  changed(view: OutboxView): void
  /** Tells the agent what became of its thing. */
  tell(item: OutItem, words: string): void
  now?(): number
}

/** Newest finished things kept to look back on. */
const KEEP = 120
/** Waiting in one chat. An agent that fills the tray would bury what matters. */
const MOST = 40
const MAX_PAYLOAD = 256 * 1024
const MAX_FILE = 64 * 1024 * 1024
/** How long the agent may use a press for a service of its own account. */
const GRANT_MS = 60 * 60_000

const sha = (b: string | Buffer): string => createHash('sha256').update(b).digest('hex')
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v

type OutFile = { path: string; size: number; hash: string }
/** More than anybody looks through before pressing. */
const MOST_FILES = 100
/** Read altogether for one thing. Past this, and for a very large file, a file is known by its size and times. */
const MAX_READ = 512 * 1024 * 1024

/** A file as it is now. Never read through a device or a pipe. */
function fileAt(full: string, times = false): OutFile | null {
  try {
    const s = fs.statSync(full)
    if (!s.isFile()) return null
    return { path: full, size: s.size, hash: times || s.size > MAX_FILE ? `t:${s.size}-${s.mtimeMs}-${s.ctimeMs}` : sha(fs.readFileSync(full)) }
  } catch { return null }
}
const folder = (full: string): boolean => { try { return fs.statSync(full).isDirectory() } catch { return false } }
const far = (p: string): boolean => /^[\\/]{2}/.test(p)
/** Fields that name files: also a name without a dot, and several in one line. */
const NAMES = /attach|files?(?:$|_|[A-Z])|path|upload|media|image|photo|video|document/i

/**
 * The files a thing names. They go with it, so what is in them is part of what was pressed. Words: they cannot all be
 * named beside it, so it is not put before the person at all.
 */
function filesIn(input: unknown, cwd: string): OutFile[] | string {
  const out = new Map<string, OutFile>()
  let read = 0
  const look = (v: string, key: string): string | null => {
    const named = NAMES.test(key)
    if (v.length < 3 || v.length > (named ? 20_000 : 1000) || /\0/.test(v)) return null
    const one = (x: string): string | boolean => {
      const name = x.trim().replace(/^file:\/\/\/?/i, '').replace(/^~(?=[\\/])/, os.homedir())
      if (!name || name.length > 1000 || /[\n\r]|^[a-z][a-z0-9+.-]+:\/\//i.test(name)) return false
      const full = path.resolve(cwd, name)
      // Only to look at a file on another computer tells that computer who is signed in here.
      if (far(full) && !(far(cwd) && path.parse(full).root === path.parse(path.resolve(cwd)).root)) return named && 'it names a file on another computer'
      if (out.has(full)) return true
      const f = fileAt(full, read > MAX_READ)
      if (!f) return /attach|files?$|upload/i.test(key) && folder(full) && 'it names a whole folder. Name each file in it, or pack them into one'
      if (out.size >= MOST_FILES) return `more than ${MOST_FILES} files go along with it. Pack them into one file, or send less at once`
      out.set(full, f)
      if (!f.hash.startsWith('t:')) read += f.size
      return true
    }
    if (!named && !/[\\/.]/.test(v)) return null
    const whole = one(v)
    if (typeof whole === 'string') return whole
    if (!whole && named) for (const x of v.split(/[,;|\n\r]+/)) { const r = one(x); if (typeof r === 'string') return r }
    return null
  }
  const walk = (v: unknown, key: string, depth: number): string | null => {
    if (typeof v === 'string') return look(v, key)
    if (!v || typeof v !== 'object') return null
    if (depth > 40) return 'it is packed too deep to be shown'
    for (const [k, x] of Object.entries(v)) { const no = walk(x, Array.isArray(v) ? key : k, depth + 1); if (no) return no }
    return null
  }
  return walk(input, '', 0) ?? [...out.values()]
}

const digestOf = (i: Pick<OutItem, 'service' | 'tool' | 'payload' | 'by' | 'rev' | 'files' | 'piece' | 'accountId'>): string =>
  sha(JSON.stringify([i.accountId, i.service, i.tool, sorted(JSON.parse(i.payload)), i.by, i.rev ?? null, (i.files || []).map((f) => [f.path, f.hash]), ...(i.piece ? [i.piece.space, i.piece.from, i.piece.to, i.piece.state] : [])]))

/** Kinds nobody can allow for good. */
const NEVER = /^(?:money|delete)$/
const CHANGED = 'The connection or a file changed after this was put here, so it was not sent. Ask for it again if you still want it.'
const NEWER = 'The files or the people changed after this was put here, so nothing was sent. This is how it stands now: look again, then press Send.'
const LOST = 'Ensemble closed while this was being sent. It may have gone out: look at the service before you send it again.'
const NO_WORD = 'The service did not say whether it arrived. Look there before you send it again.'

export class Outbox {
  private items: OutItem[]
  private rules: OutRule[]
  private readonly going = new Set<string>()
  constructor(private readonly host: OutHost) {
    const kept = readJson<Partial<OutboxView>>(host.file, {})
    this.items = Array.isArray(kept.items) ? kept.items.filter((i) => i && typeof i.id === 'string' && typeof i.payload === 'string' && typeof i.digest === 'string') : []
    this.rules = Array.isArray(kept.rules) ? kept.rules.filter((r) => r && [r.service, r.tool, r.what, r.accountId].every((x) => typeof x === 'string') && !NEVER.test(r.what)) : []
    let was = false
    for (const i of this.items) {
      if (i.state === 'sending') { i.state = 'unsure'; i.done = this.now; i.note = LOST; was = true }
      // The agent's turn it was given for is over.
      if (i.state === 'granted') { i.state = 'waiting'; delete i.done; was = true }
    }
    if (was) this.save()
  }

  private get now(): number { return this.host.now?.() ?? Date.now() }
  view(): OutboxView { return { items: structuredClone(this.items), rules: structuredClone(this.rules) } }
  get waiting(): number { return this.items.filter((i) => i.state === 'waiting').length }

  private save(): boolean {
    const open = this.items.filter((i) => /^(?:waiting|sending|granted)$/.test(i.state))
    const past = this.items.filter((i) => !open.includes(i)).slice(-KEEP)
    this.items = this.items.filter((i) => open.includes(i) || past.includes(i))
    const ok = writeJson(this.host.file, { items: this.items, rules: this.rules })
    this.host.changed(this.view())
    return ok
  }

  private rule(i: Pick<OutRule, 'service' | 'tool' | 'accountId' | 'what'>): OutRule | undefined {
    return NEVER.test(i.what) ? undefined : this.rules.find((r) => r.service === i.service && r.tool === i.tool && r.accountId === i.accountId && r.what === i.what)
  }

  /** A step is about to leave. Words: it was put in the tray, and the agent hears them. Null: it may go now. */
  hold(call: OutCall): string | null {
    const what = goesOut(call.service, call.tool, call.input)
    if (!what) return null
    const link = this.host.link(call.service, call.accountId, 'app')
    return this.put({ ...call, what, by: link ? 'app' : 'agent', serviceName: link?.name || nice(call.service), ...(link ? { rev: link.rev } : {}) })
  }

  /** What was not answered in the chat in time waits here instead of being lost. */
  put(call: OutCall & { what: OutWhat; by: OutItem['by']; serviceName: string; rev?: string; piece?: OutPiece }): string | null {
    let payload: string
    try { payload = JSON.stringify(call.input ?? {}) } catch { return 'Not sent: what you gave cannot be shown to the person.' }
    if (payload.length > MAX_PAYLOAD) return 'Not sent: this is too large to show to the person first (256 KB at most). Send less at once, or give a link.'
    const at = this.now
    const files = call.piece ? [] : filesIn(JSON.parse(payload), call.cwd)
    if (typeof files === 'string') return `Not sent, and not put in the tray: ${files}.`
    const base = { accountId: call.accountId, service: call.service, tool: call.tool, payload, by: call.by, rev: call.rev, ...(files.length ? { files } : {}), ...(call.piece ? { piece: call.piece } : {}) }
    const digest = digestOf(base)
    const mine = this.items.find((i) => i.digest === digest && i.chatId === call.chatId && /^(?:waiting|sending|granted)$/.test(i.state))
    if (mine?.state === 'granted' && at - (mine.done || 0) < GRANT_MS) {
      // Used up before it leaves: a second one needs a second press.
      Object.assign(mine, { state: 'sent', done: at, note: 'Handed over to the agent’s own connection.' })
      if (this.save()) return null
      Object.assign(mine, { state: 'waiting', done: undefined, note: undefined })
      return 'Not sent: the computer could not write down that it leaves. Tell the person that the drive may be full.'
    }
    if (mine) return heldWords(call.what, call.serviceName, true)
    // Handed in once more after further work: the newer one takes the place of what still waits.
    const older = call.piece && this.items.find((i) => i.piece?.space === call.piece!.space && i.chatId === call.chatId && i.state === 'waiting' && !this.going.has(i.id) && outShown(i.payload).title === outShown(payload).title)
    if (older) {
      const was = { ...older }
      Object.assign(older, base, { digest, agentId: call.agentId, at, note: 'The team changed it after it was put here. This is the newer one.' })
      if (this.save()) return heldWords(call.what, call.serviceName)
      Object.assign(older, was)
      return 'The newer one could not be written down; the earlier one still waits. Tell the person that the drive may be full.'
    }
    const item: OutItem = { id: uid('o'), chatId: call.chatId, agentId: call.agentId, at, serviceName: call.serviceName, what: call.what, ...base, digest, state: 'waiting' }
    if (call.by !== 'social' && call.by !== 'duo' && this.rule(call)) {
      Object.assign(item, { state: 'sent', done: at, standing: true, note: 'You allowed this kind for good.' })
      this.items.push(item)
      this.save()
      return null
    }
    if (this.items.filter((i) => i.chatId === call.chatId && i.state === 'waiting').length >= MOST) return `Not sent, and not put in the tray: ${MOST} things of this chat wait there already. Tell the person, and send nothing more until they have looked.`
    this.items.push(item)
    if (!this.save()) {
      this.items = this.items.filter((i) => i !== item)
      return 'Not sent: the computer could not write it down. Tell the person that the drive may be full.'
    }
    return heldWords(call.what, call.serviceName)
  }

  /** One press, for the things named and only as they were shown. They leave one after another, oldest first. */
  async send(presses: OutPress[]): Promise<{ sent: number; not: number }> {
    const asked = new Map((Array.isArray(presses) ? presses : []).filter((p) => p && typeof p.id === 'string' && typeof p.digest === 'string').map((p) => [p.id, p.digest]))
    const list = this.items.filter((i) => asked.get(i.id) === i.digest && i.state === 'waiting' && !this.going.has(i.id))
    for (const i of list) this.going.add(i.id)
    let sent = 0
    try {
      for (const i of list) if (await this.sendOne(i)) sent++
    } finally { for (const i of list) this.going.delete(i.id) }
    return { sent, not: asked.size - sent }
  }

  private async sendOne(i: OutItem): Promise<boolean> {
    const end = (state: OutItem['state'], note: string): boolean => {
      Object.assign(i, { state, done: this.now, note })
      this.save()
      const what = `${outName(i.what)} over ${i.serviceName} (${i.tool})`
      this.host.tell(i, state === 'sent' ? `${what}: the person pressed Send and it went out.${note ? ` The service answered: ${note.slice(0, 1500)}` : ''}`
        : state === 'granted' ? `${what}: the person allowed it. Call the tool again now with exactly the same input; it works once.`
          : state === 'unsure' ? `${what}: it is not known whether it went out. Do not send it again.`
            : `${what}: it was not sent. ${note.slice(0, 600)}`)
      return state === 'sent' || state === 'granted'
    }
    // Dropped, or sent by another press, while the ones before it were on their way.
    if (i.state !== 'waiting') return false
    const linked = i.by === 'app' || i.by === 'social'
    const link = i.by === 'app' || i.by === 'social' ? this.host.link(i.service, i.accountId, i.by) : null
    const files = (i.files || []).map((f) => fileAt(f.path, f.hash.startsWith('t:')))
    if ((linked && (!link || link.rev !== i.rev)) || files.some((f, n) => f?.hash !== i.files![n].hash) || digestOf(i) !== i.digest) return end('failed', CHANGED)
    if (i.by === 'agent') return end('granted', 'The agent may send exactly this, once.')
    Object.assign(i, { state: 'sending', done: this.now })
    if (!this.save()) {
      Object.assign(i, { state: 'waiting', done: undefined, note: 'Not sent: the computer could not write down that it leaves. Is the drive full?' })
      return false
    }
    try {
      const r = await this.host.send(structuredClone(i))
      return end(r.ok ? 'sent' : 'failed', r.text)
    } catch (e) {
      if (e instanceof Newer) {
        // Nothing left. It waits again as it is now, and the press that was meant for the old one is used up.
        Object.assign(i, { payload: JSON.stringify(e.input), piece: e.piece, state: 'waiting', done: undefined, note: NEWER })
        i.digest = digestOf(i)
        this.save()
        return false
      }
      return e instanceof NotSent ? end('failed', e.message) : end('unsure', NO_WORD)
    }
  }

  /** Not to be sent. The agent hears it only for what it still waits for. */
  drop(ids: string[]): void {
    for (const i of this.items) {
      if (!ids.includes(i.id) || (i.state !== 'waiting' && i.state !== 'granted') || this.going.has(i.id)) continue
      Object.assign(i, { state: 'dropped', done: this.now, note: 'You did not want this sent.' })
      this.host.tell(i, `${outName(i.what)} over ${i.serviceName} (${i.tool}): the person does not want this sent. Do not send it another way.`)
    }
    this.save()
  }

  /** This kind may go for good, from the thing in front of the person. It opens nothing for another kind, tool, service or account. */
  allow(press: OutPress): boolean {
    const i = this.items.find((x) => x.id === press?.id && x.digest === press.digest)
    if (!i || i.by === 'social' || i.by === 'duo' || NEVER.test(i.what)) return false
    if (!this.rule(i)) this.rules.push({ service: i.service, serviceName: i.serviceName, accountId: i.accountId, tool: i.tool, what: i.what, at: this.now })
    return this.save()
  }

  /** Taken back: for one account and kind, or for all of this tool. */
  forbid(service: string, tool: string, accountId?: string, what?: string): void {
    this.rules = this.rules.filter((r) => r.service !== service || r.tool !== tool || (accountId !== undefined && r.accountId !== accountId) || (what !== undefined && r.what !== what))
    this.save()
  }

  /** Takes finished things off the list. What waits stays. */
  clear(): void {
    this.items = this.items.filter((i) => /^(?:waiting|sending|granted)$/.test(i.state))
    this.save()
  }

  item(id: string): OutItem | undefined { return this.items.find((i) => i.id === id) }

  /** After a start: for what was cut off while it left, `gave` may know whether it did. Null: nobody knows. */
  settle(gave: (item: OutItem) => boolean | null): void {
    let was = false
    for (const i of this.items) {
      if (i.state !== 'unsure' || i.note !== LOST) continue
      const g = gave(i)
      if (g === null) continue
      Object.assign(i, g ? { state: 'sent', note: 'It had gone out before Ensemble closed.' } : { state: 'waiting', done: undefined, note: 'Ensemble closed before this was sent. Nothing left; it waits for you again.' })
      was = true
    }
    if (was) this.save()
  }

  /** A chat was deleted: what it still wanted to send does not go. */
  forget(chatId: string): void {
    const n = this.items.length
    this.items = this.items.filter((i) => i.chatId !== chatId || !/^(?:waiting|granted)$/.test(i.state))
    if (this.items.length !== n) this.save()
  }
}

/** Certain that nothing left this computer. */
export class NotSent extends Error {}
/** Nothing left either: the thing is not any more what was shown, and this is what it is now. */
export class Newer extends Error {
  constructor(readonly input: Record<string, unknown>, readonly piece: OutPiece) { super('changed') }
}

const nice = (s: string): string => s.replace(/^claude_ai_/i, '').replace(/[_-]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()) || s
