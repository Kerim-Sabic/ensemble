// One space on this computer. Everybody writes only a record of their own (one ref on the remote), so
// two people can never overwrite each other there; what everybody sees is all records laid together.
// A record always says everything its writer has to say, so a step that was cut off is simply done
// again: nothing depends on having heard every message in between, or on being online together.
import fs from 'node:fs'
import path from 'node:path'
import { DUO_LIMITS, badPath, cleanPath, clashWords, makeDuoCode, plainRemote, remoteLabel, secretName, startsThings, webRemote, type DuoClash, type DuoInfo, type DuoPart, type DuoPiece, type DuoState, type LeftOut, type PieceView } from '@shared/duo'
import { cleanName, cleanText, wrapIncoming, type RoomNote } from '@shared/rooms'
import { readJson, uid, writeJson } from '../util'
import { Box, projectAt, remoteTrouble, type Change, type Entry } from './git'
import { boxFor, newSpaceKey, openBytes, openText, personId, readBody, readHead, sealBytes, sealText, sumOf, unbox, writeRecord, type Head, type Keys } from './seal'
import { joinedWords, type JoinedFile } from '@shared/joins'

/** What a person's record holds. */
export interface Body {
  name: string
  box: string
  at: number
  /** Their computer promises to have said something new by then, if it is still on. */
  until: number
  notes: RoomNote[]
  parts: DuoPart[]
  messages: { id: string; text: string; agent?: string; at: number }[]
  pieces: DuoPiece[]
  took: Record<string, 'taken' | 'declined'>
  touching: string[]
  /** Only on the record of the one who began it. */
  space?: { name: string; members: { id: string; name: string }[]; prefix: string; branch: string | null; root: string | null }
}

interface Other {
  n: number
  oid: string
  body: Body
}
interface Seen {
  sum: string
  files: { path: string; how: Change['how'] }[]
  why?: string
  /** It could not be read yet: the commit it stands on is not here. */
  needs?: boolean
  tried?: number
}
export interface Saved {
  v: 1
  id: string
  chatId: string
  name: string
  host: string
  me: string
  keys: Keys
  /** Every key of this space so far, by number. The highest is the one in use. */
  secrets: Record<number, string>
  epoch: number
  /** The remote of the project it goes through, or an address of its own (a folder both reach). */
  url: string
  own: boolean
  folder: string
  n: number
  /** What we last put on the remote, and what it said (without the times). */
  pushed: string | null
  pushedBody: string
  pushedAt: number
  body: Body
  held: Record<string, string>
  others: Record<string, Other>
  /** The state both sides know: what is changed here beyond it was not handed over yet. */
  mark: string
  root: string | null
  state: DuoState
  detail?: string
  /** Something of the person's own that ends the space here, still to be told on the remote. */
  goodbye?: 'left' | 'ended'
  told: { messages: string[]; pieces: string[]; both: string[]; people: string[] }
  seen: Record<string, Seen>
  solved: Record<string, Record<string, { oid: string | null; mode: string; mine: string; theirs: string }>>
  /** A piece whose files were being put in place when the app stopped. */
  taking?: string
  lastSync: number
  active: number
}

export interface SpaceHost {
  /** A line the person sees in the chat; with `text`, words for the lead as well. */
  deliver(chatId: string, row: string, text?: string, from?: string): void
  changed(space: Space): void
  /** Work the app brings into the folder: a moment of its own on the line of time, and nobody else writes there meanwhile. It may wait for that, so what stands in the folder is read inside `work`. */
  bring<T>(chatId: string, about: { title: string; from: string }, work: () => Promise<T>, files: (r: T) => string[] | null): Promise<T>
  now(): number
  /** Two changes in one place were joined: kept to look at. */
  joins?(chatId: string, files: JoinedFile[]): void
}
/** A piece as it would be given now. */
export interface Draft {
  title: string
  summary?: string
  files: Change[]
  from: string
  to: string
  /** What stays here although it was meant, in words. */
  said: string
  state: string
  people: string[]
}
export interface Tuning {
  pollMs: number
  quietMs: number
  gapMs: number
  soonMs: number
  hereMs: number
  beatMs: number
  maxWaitMs: number
}

const refOf = (space: string, person: string): string => `refs/ensemble/${space}/${person}`
const byNew = <T extends { at: number }>(a: T, b: T): number => b.at - a.at
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const SKEW = 10 * 60_000

export class Space {
  readonly box: Box
  /** Files, pieces and who is where, as at the last look. */
  private pending: DuoInfo['pending'] = []
  private leftOut: LeftOut[] = []
  pieces: PieceView[] = []
  private line: Promise<unknown> = Promise.resolve()
  private timer: NodeJS.Timeout | null = null
  private fails = 0
  private stopped = false
  private judged = new Map<string, string>()
  /** Messages passed on lately, by person. */
  private passed = new Map<string, number[]>()
  /** For checks: the app "dies" at a step of this name. */
  cut: ((step: string) => void) | null = null

  constructor(
    readonly home: string,
    readonly s: Saved,
    private host: SpaceHost,
    private tuning: Tuning,
  ) {
    this.box = new Box(home, null)
  }

  static read(home: string): Saved | null {
    const s = readJson<Saved | null>(path.join(home, 'space.json'), null)
    return s && s.v === 1 && typeof s.id === 'string' && s.keys && s.body ? s : null
  }

  save(): void {
    if (!fs.existsSync(this.home)) return
    writeJson(path.join(this.home, 'space.json'), this.s)
  }

  get live(): boolean {
    return !['removed', 'ended', 'left'].includes(this.s.state)
  }
  get myId(): string {
    return personId(this.s.keys.sign)
  }
  get isHost(): boolean {
    return this.s.host === this.myId
  }
  private key(epoch = this.s.epoch): string {
    return this.s.secrets[epoch]
  }

  /** One thing at a time per space: they share an index, a box and the person's folder. */
  inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.line.then(work, work)
    this.line = next.catch(() => {})
    return next
  }

  async open(): Promise<void> {
    await this.box.make()
    this.box.project = await projectAt(this.s.folder)
  }
  /** Right after a start the folder may not have been opened yet. */
  async ready(): Promise<void> {
    if (!this.box.project) await this.open()
    if (!this.box.project) throw new Error('The project folder cannot be opened right now.')
  }

  // ----- the rhythm -----

  go(ms: number): void {
    if (this.stopped || !(this.live || this.s.goodbye)) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.inTurn(() => this.tick()).catch((e) => console.error('[space]', (e as Error).message)).finally(() => this.timer || this.go(this.pace()))
    }, ms)
    this.timer.unref?.()
  }
  private pace(): number {
    if (this.fails) return Math.min(this.tuning.maxWaitMs, this.tuning.pollMs * 2 ** Math.min(this.fails - 1, 6))
    if (this.changedBody()) return Math.max(this.tuning.soonMs, this.s.pushedAt + this.tuning.gapMs - this.host.now())
    return this.people().some((p) => !p.me && p.online) ? this.tuning.pollMs : this.tuning.quietMs
  }
  /** Something was written here: it goes out soon, together with whatever else is written in the same breath. */
  soon(): void {
    this.s.active = this.host.now()
    this.save()
    this.host.changed(this)
    this.go(Math.max(this.tuning.soonMs, this.s.pushedAt + this.tuning.gapMs - this.host.now()))
  }
  async stop(): Promise<void> {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    await Promise.race([this.line, new Promise((r) => setTimeout(r, 5_000).unref?.())])
  }

  private async carrier(): Promise<{ from: string; to: string; env: Record<string, string> } | null> {
    if (this.s.own) return { from: this.s.url, to: this.s.url, env: {} }
    const p = this.box.project
    // The project's remote may have been changed since: Git goes to nothing but an address on the network.
    return p?.remote && webRemote(plainRemote(p.remote.url)) && webRemote(plainRemote(p.remote.push)) ? { from: p.remote.url, to: p.remote.push, env: p.signIn } : null
  }

  /** Everything once: hear, look at the folder, say. */
  async tick(asked = false): Promise<void> {
    const s = this.s
    if (this.stopped) return
    if (s.goodbye) return this.sayGoodbye(asked)
    if (!this.live) return
    this.box.project = await projectAt(s.folder)
    if (!this.box.project) return this.pause('The project folder is not where it was. Put it back, and it goes on by itself.')
    const c = await this.carrier()
    if (!c) return this.pause('The project has no Git remote on the network any more (https or SSH), and that is what carries this space.')
    // Hearing and reading the folder do not touch each other: side by side.
    const files = s.taking ? null : this.box.snapshot()
    files?.catch(() => {})
    const got = await this.box.fetch(c.from, s.id, c.env, asked)
    if (!got.ok) {
      const t = remoteTrouble(got.err, c.from)
      this.fails++
      s.state = 'offline'
      s.detail = t.said
    } else {
      this.fails = 0
      s.lastSync = this.host.now()
      s.state = 'connected'
      s.detail = undefined
      await this.hear()
      if (!this.live) {
        await files?.catch(() => null)
        return this.end()
      }
    }
    await this.look(files)
    if (got.ok && this.live && (s.state as DuoState) !== 'paused') await this.say(c, asked)
    this.save()
    this.host.changed(this)
  }
  private pause(why: string): void {
    this.s.state = 'paused'
    this.s.detail = why
    this.save()
    this.host.changed(this)
  }

  // ----- hearing -----

  private async record(person: string, oid: string): Promise<{ head: Head; box: Buffer } | null> {
    const r = await this.box.run(['cat-file', 'blob', `${oid}:record`], { max: DUO_LIMITS.recordBytes })
    return r.ok ? readHead(this.s.id, person, r.out) : null
  }

  private async hear(): Promise<void> {
    const s = this.s
    const there = await this.box.arrived()
    // The one who began it speaks first: who is in, and which key counts.
    if (!this.isHost) {
      const oid = there.get(s.host)
      const known = s.others[s.host]
      const unchanged = !!oid && known?.oid === oid
      const got = oid && !unchanged ? await this.record(s.host, oid) : null
      if (unchanged) {
        /* heard before */
      } else if (!got || (known && got.head.n < known.n)) {
        s.detail = 'The space is not complete on the remote at the moment. It comes back when the one who began it is online.'
      } else {
        if (got.head.gone === 'ended') return this.over('ended')
        if (got.head.e > s.epoch) {
          const mine = got.head.hand?.[this.myId]
          const secret = mine ? unbox(s.keys.boxKey, s.id, mine) : null
          if (!secret) return this.over('removed')
          s.secrets[got.head.e] = secret
          s.epoch = got.head.e
        }
        this.earlier(got.head)
        const body = this.key(got.head.e) ? readBody<Body>(this.key(got.head.e), s.id, s.host, got.head.n, got.box, DUO_LIMITS.recordBytes) : null
        if (body) this.take_in(s.host, got.head.n, oid!, body)
      }
    }
    const members = this.isHost ? s.body.space!.members : s.others[s.host]?.body.space?.members || []
    if (!this.isHost && s.others[s.host] && !members.some((m) => m.id === this.myId) && s.told.people.includes(this.myId)) return this.over('removed')
    if (!this.isHost && members.some((m) => m.id === this.myId) && !s.told.people.includes(this.myId)) s.told.people.push(this.myId)
    for (const [id, oid] of there) {
      if (id === this.myId || id === s.host || !/^[a-f0-9]{24}$/.test(id)) continue
      const isIn = members.some((m) => m.id === id)
      if (!this.isHost && !isIn) continue
      const known = s.others[id]
      if (known?.oid === oid) continue
      const got = await this.record(id, oid)
      if (!got || (known && got.head.n < known.n)) continue
      if (got.head.gone === 'left') {
        if (this.isHost && isIn) await this.without(id, 'left')
        continue
      }
      // Somebody new proves with the key of today that they were invited; who is in may still speak with an earlier one.
      if (!isIn && got.head.e !== s.epoch) continue
      const key = this.key(got.head.e)
      const body = key ? readBody<Body>(key, s.id, id, got.head.n, got.box, DUO_LIMITS.recordBytes) : null
      if (!body) continue
      if (!isIn) {
        if (members.length >= DUO_LIMITS.people - 1) continue
        const base = cleanName(String(body.name || ''), DUO_LIMITS.name) || 'Guest'
        let name = base
        for (let k = 2; [s.me, ...members.map((m) => m.name)].some((x) => x.toLowerCase() === name.toLowerCase()); k++) name = `${base} ${k}`
        members.push({ id, name })
        this.host.deliver(s.chatId, `${name} is here now. You both work on "${s.name}", each on your own computer.`)
      }
      this.take_in(id, got.head.n, oid, body)
    }
    for (const id of Object.keys(s.others)) if (id !== s.host && !members.some((m) => m.id === id)) delete s.others[id]
    await this.pass()
  }
  private earlier(head: Head): void {
    if (!head.prev || head.e !== this.s.epoch) return
    try {
      const all = JSON.parse(openText(this.key(head.e), this.s.id, head.prev) || '{}') as Record<string, unknown>
      for (const [e, k] of Object.entries(all)) if (/^\d{1,6}$/.test(e) && typeof k === 'string' && /^[A-Za-z0-9_-]{43}$/.test(k)) this.s.secrets[Number(e)] ||= k
    } catch {
      /* without them only the oldest pieces stay closed */
    }
  }

  /** Another person's record, as far as it may be believed: bounded, one-line names, times that are not in the future. */
  private take_in(id: string, n: number, oid: string, b: Body): void {
    const s = this.s
    const late = this.host.now() + SKEW
    const at = (v: unknown): number => Math.min(Number(v) || 0, late)
    const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])
    const idOf = (v: unknown): string => (/^[A-Za-z0-9_-]{1,40}$/.test(String(v)) ? String(v) : '')
    const files = (v: unknown, max: number): string[] => (Array.isArray(v) ? v : []).map((f) => cleanPath(String(f))).filter(Boolean).slice(0, max)
    const name = (id === s.host ? '' : (this.isHost ? s.body.space! : s.others[s.host]?.body.space)?.members.find((m) => m.id === id)?.name) || cleanName(String(b.name || ''), DUO_LIMITS.name) || 'Guest'
    const body: Body = {
      name,
      box: String(b.box || '').slice(0, 200),
      at: at(b.at),
      until: Math.min(at(b.at) + this.tuning.hereMs, Number(b.until) || 0),
      notes: arr(b.notes).slice(0, DUO_LIMITS.notes).map((x) => ({ id: idOf(x.id), title: cleanName(String(x.title), DUO_LIMITS.noteTitle), body: cleanText(String(x.body), DUO_LIMITS.noteBody), by: cleanName(String(x.by), DUO_LIMITS.name), agent: x.agent ? cleanName(String(x.agent), DUO_LIMITS.name) : undefined, at: at(x.at) })).filter((x) => x.id && x.title),
      parts: arr(b.parts).slice(0, DUO_LIMITS.parts).map((x): DuoPart => ({ id: idOf(x.id), what: cleanName(String(x.what), DUO_LIMITS.partWhat), state: x.state === 'done' ? 'done' : x.state === 'doing' ? 'doing' : 'open', who: x.who ? idOf(x.who) : undefined, name: x.name ? cleanName(String(x.name), DUO_LIMITS.name) : undefined, agent: x.agent ? cleanName(String(x.agent), DUO_LIMITS.name) : undefined, files: files(x.files, 50), at: at(x.at), by: id })).filter((x) => x.id && x.what),
      messages: arr(b.messages).slice(-DUO_LIMITS.messages).map((x) => ({ id: idOf(x.id), text: cleanText(String(x.text || ''), DUO_LIMITS.message), agent: x.agent ? cleanName(String(x.agent), DUO_LIMITS.name) : undefined, at: at(x.at) })).filter((x) => x.id && x.text),
      pieces: arr(b.pieces).slice(-DUO_LIMITS.pieces).map((x): DuoPiece => ({ id: idOf(x.id), title: cleanName(String(x.title), 120) || 'A piece of work', summary: x.summary ? cleanText(String(x.summary), 2_000) : undefined, agent: x.agent ? cleanName(String(x.agent), DUO_LIMITS.name) : undefined, at: at(x.at), first: x.first === true && id === s.host, root: x.root ? String(x.root) : null, base: String(x.base), head: String(x.head), after: (Array.isArray(x.after) ? x.after : []).map(idOf).filter(Boolean).slice(0, DUO_LIMITS.pieces), bytes: Number(x.bytes) || 0, sum: String(x.sum), epoch: Number(x.epoch) || 0 })).filter((x) => x.id && /^[0-9a-f]{40,64}$/.test(x.base) && /^[0-9a-f]{40,64}$/.test(x.head) && (x.root === null || /^[0-9a-f]{40,64}$/.test(x.root)) && x.bytes <= DUO_LIMITS.pieceBytes),
      took: Object.fromEntries(Object.entries(b.took && typeof b.took === 'object' ? b.took : {}).filter(([k, v]) => idOf(k) && (v === 'taken' || v === 'declined')).slice(-400)),
      touching: files(b.touching, DUO_LIMITS.touching),
    }
    if (id === s.host && b.space && typeof b.space === 'object')
      body.space = { name: cleanName(String(b.space.name), 80) || s.name, members: arr(b.space.members).slice(0, DUO_LIMITS.people).map((m) => ({ id: idOf(m.id), name: cleanName(String(m.name), DUO_LIMITS.name) || 'Guest' })).filter((m) => m.id), prefix: String(b.space.prefix || ''), branch: b.space.branch ? String(b.space.branch) : null, root: b.space.root ? String(b.space.root) : null }
    s.others[id] = { n, oid, body }
    if (body.space) s.name = body.space.name
  }

  private nameOf(id: string): string {
    return id === this.myId ? this.s.me : this.s.others[id]?.body.name || 'Somebody'
  }

  /** What is new for the person and the lead here: messages, each once, and never more than a few a minute from one person. */
  private async pass(): Promise<void> {
    const s = this.s
    for (const [id, o] of Object.entries(s.others)) {
      const lately = (this.passed.get(id) || []).filter((t) => this.host.now() - t < 60_000)
      for (const m of o.body.messages) {
        if (s.told.messages.includes(m.id)) continue
        if (lately.length >= DUO_LIMITS.messagesPerMinute) break
        lately.push(this.host.now())
        s.told.messages.push(m.id)
        this.host.deliver(s.chatId, `Message from ${o.body.name}'s team${m.agent ? ` (${m.agent})` : ''}: ${m.text}`, wrapIncoming({ project: s.name, from: o.body.name, agent: m.agent, text: m.text }), `${o.body.name}'s team`)
      }
      this.passed.set(id, lately)
    }
    if (s.told.messages.length > 1_000) s.told.messages.splice(0, s.told.messages.length - 1_000)
    // Two took the same part at the same time: the later word counts, and the other is told.
    for (const mine of s.body.parts) {
      const now = this.parts().find((p) => p.id === mine.id)
      if (mine.state === 'doing' && mine.who === this.myId && now && now.who !== this.myId && now.state === 'doing') {
        this.host.deliver(s.chatId, `${now.name || 'Somebody else'} took "${now.what}" at the same time as you. The list now has it with ${now.name || 'them'}; talk to each other if that is not right.`)
        s.body.parts = s.body.parts.filter((p) => p !== mine)
      }
    }
  }

  private over(how: 'removed' | 'ended'): void {
    const s = this.s
    s.state = how
    s.detail = undefined
    this.host.deliver(s.chatId, how === 'removed' ? `You are no longer in the shared project "${s.name}". Nothing more is sent or received. Your files stay as they are, and the notes stay readable here.` : `"${s.name}" was ended by ${this.nameOf(s.host)}. Nothing more is sent or received. Your files stay as they are, and the notes stay readable here.`)
  }
  private async end(): Promise<void> {
    // Our own record goes from the remote, if it is still there.
    const c = await this.carrier().catch(() => null)
    const was = (await this.box.arrived()).get(this.myId)
    if (c && was) await this.box.push(c.to, [{ ref: refOf(this.s.id, this.myId), to: null, was }], c.env)
    this.s.secrets = {}
    this.save()
    this.host.changed(this)
  }

  // ----- the folder here -----

  /** What stands here, what was not handed over, and how every piece of the others would go together with it. */
  async look(read: Promise<{ tree: string; left: LeftOut[] }> | null = null): Promise<string | null> {
    const s = this.s
    const p = this.box.project
    if (!p) return null
    if (s.taking) {
      const id = s.taking
      // The person had taken it; the app stopped while its files went into place. Doing it again ends the same.
      const r = await this.takeNow(id, true)
      if (!r.ok) this.host.deliver(s.chatId, `Ensemble stopped while a piece was being put in place, and it could not be finished: ${r.said} Files already written are on the line of time.`)
      s.taking = undefined
    }
    const right = await this.standsRight()
    const files = await (read || this.box.snapshot())
    if (!right) {
      this.pause('This folder is on another line of the project than when you began working together. Go back to it, and everything goes on by itself.')
      return null
    }
    if (s.state === 'paused') s.state = 'connected'
    const { tree, left } = files
    const { go, left: more } = await this.box.allowed(await this.box.changes(s.mark, tree))
    this.pending = go.map((c) => ({ path: c.path, how: c.how }))
    this.leftOut = [...new Map([...left, ...more].map((l) => [l.path, l])).values()]
    const touching = this.pending.slice(0, DUO_LIMITS.touching).map((c) => c.path)
    if (!same(touching, s.body.touching)) {
      s.body.touching = touching
      s.active = this.host.now()
    }
    await this.judge(tree)
    this.warn()
    return tree
  }

  /** The commit both know moves on when the person pulls or pushes in the ordinary way; what came that way is no change of theirs. */
  private async standsRight(): Promise<boolean> {
    const s = this.s
    const p = this.box.project!
    if (s.own && !s.root) return true
    const now = p.remote ? await this.box.root(p.remote.name) : null
    if (now === s.root || !now) return now === s.root || !s.root
    if (s.root) {
      if ((await this.box.run(['merge-base', '--is-ancestor', now, s.root])).ok) return true
      if (!(await this.box.run(['merge-base', '--is-ancestor', s.root, now])).ok) return false
    }
    const before = await this.box.commit(s.root ? await this.box.treeOf(s.root) : await this.box.empty())
    const after = await this.box.commit(await this.box.treeOf(now), [before])
    s.mark = await this.onto(s.mark, before, after)
    s.root = now
    this.save()
    return true
  }

  /** `tree` with a step added; where the two do not go together, the step's version. */
  private async onto(tree: string, base: string, head: string): Promise<string> {
    const r = await this.box.together(tree, base, head)
    if (!r.clashes.length) return r.tree
    const files = r.clashes.map((c) => c.file)
    const theirs = await this.box.entries(head, files)
    // From the clean tree with the step's own files laid over it: nothing with conflict marks stays.
    const zero = '0'.repeat(r.tree.length)
    return this.box.withEntries(r.tree, files.map((f): Entry => theirs.get(f) || { path: f, mode: '0', oid: zero }))
  }

  /** Two are changing one file, and neither handed it over: said once, while there is still time to talk. */
  private warn(): void {
    const s = this.s
    for (const b of this.bothNow()) {
      for (const n of b.names) {
        const k = `${n}:${b.path}`
        if (s.told.both.includes(k)) continue
        s.told.both.push(k)
        this.host.deliver(s.chatId, `You and ${n} are both changing ${b.path}. Better talk before one of you hands it over.`)
      }
    }
    // When it is over it may be said again another time.
    const open = new Set(this.bothNow().flatMap((b) => b.names.map((n) => `${n}:${b.path}`)))
    s.told.both = s.told.both.filter((k) => open.has(k))
  }
  private bothNow(): DuoInfo['both'] {
    const mine = new Set(this.pending.map((p) => p.path))
    const out = new Map<string, string[]>()
    for (const o of Object.values(this.s.others)) for (const f of o.body.touching) if (mine.has(f)) out.set(f, [...(out.get(f) || []), o.body.name])
    return [...out].map(([p, names]) => ({ path: p, names }))
  }

  // ----- pieces of the others -----

  private theirs(): { piece: DuoPiece; from: string }[] {
    return Object.entries(this.s.others).flatMap(([id, o]) => o.body.pieces.map((piece) => ({ piece, from: id })))
  }
  private find(id: string): { piece: DuoPiece; from: string } | undefined {
    return this.theirs().find((x) => x.piece.id === id)
  }

  /** Opens a piece and looks at it as at something a stranger sent: nothing it says about itself is believed. */
  private async examine(piece: DuoPiece, from: string): Promise<Seen> {
    const s = this.s
    const before = s.seen[piece.id]
    if (before && before.sum === piece.sum && !before.needs) return before
    if (before?.needs && this.host.now() - (before.tried || 0) < Math.min(300_000, this.tuning.quietMs)) return before
    const seen = await (async (): Promise<Seen> => {
      const no = (why: string): Seen => ({ sum: piece.sum, files: [], why })
      const secret = this.key(piece.epoch)
      if (!secret) return no('It is sealed with a key this computer never had.')
      const at = `${s.others[from]?.oid}:p-${piece.id}`
      const file = await this.box.run(['cat-file', 'blob', at], { max: DUO_LIMITS.pieceBytes + 64 })
      if (!file.ok) return file.code === -1 ? no('It is larger than Ensemble takes.') : { ...no('It is not on the remote any more.'), needs: true, tried: this.host.now() }
      const sealed = file.out
      if (sumOf(sealed) !== piece.sum) return no('It was changed on the way.')
      const pack = openBytes(secret, s.id, `${from}:${piece.id}`, sealed)
      if (!pack) return no('It was changed on the way.')
      if (piece.root) {
        const c = await this.carrier()
        if (!c || !(await this.box.bring(c.from, piece.root, c.env))) return { ...no('It stands on a newer state of the project than yours. Get the latest from the remote first (git pull), then it fits by itself.'), needs: true, tried: this.host.now() }
      }
      const bad = await this.box.unpack(pack)
      if (bad) return no('Git found something in it that does not belong into a project.')
      // The steps have to be exactly what was said: root, then base, then head.
      const line = await this.box.run(['rev-list', '--parents', '-n', '2', piece.head])
      if (!line.ok || line.text.trim() !== [`${piece.head} ${piece.base}`, `${piece.base}${piece.root ? ` ${piece.root}` : ''}`].join('\n')) return no('It does not say truthfully where it begins.')
      const all = await this.box.changes(piece.base, piece.head)
      if (all.length > DUO_LIMITS.pieceFiles) return no(`It changes more than ${DUO_LIMITS.pieceFiles} files.`)
      const sizes = await this.box.sizes(all.filter((c) => c.how !== 'gone').map((c) => c.to.oid).concat(piece.head))
      for (const c of all) {
        const out = badPath(c.path, this.box.project!.prefix)
        if (out) return no(`It would write to ${out}.`)
        if (secretName(c.path)) return no('It holds a file that is for keys and passwords. Those never travel.')
        if (c.how !== 'gone' && c.to.mode !== '100644' && c.to.mode !== '100755') return no('It holds a link to somewhere else, not a file.')
        if (c.how !== 'gone' && !((sizes.get(c.to.oid) ?? Infinity) <= DUO_LIMITS.fileBytes)) return no('It holds a file that is larger than Ensemble takes.')
      }
      const names = all.map((c) => c.path.toLowerCase())
      if (new Set(names).size !== names.length) return no('Two of its files have the same name on this computer.')
      return { sum: piece.sum, files: all.map((c) => ({ path: c.path, how: c.how })) }
    })().catch((e): Seen => ({ sum: piece.sum, files: [], why: cleanName((e as Error).message, 200), needs: true, tried: this.host.now() }))
    s.seen[piece.id] = seen
    return seen
  }

  /** A piece with the earlier ones it stands on, in order, without those that are here already. */
  private chain(id: string, seen = new Set<string>(), all = false): { piece: DuoPiece; from: string }[] {
    const x = this.find(id)
    const took = this.s.body.took[id]
    // What was turned down does not come in behind another, and neither does what only that one needed.
    if (!x || seen.has(id) || (seen.size && (took === 'taken' || (took === 'declined' && !all)))) return []
    seen.add(id)
    return [...x.piece.after.flatMap((a) => this.chain(a, seen, all)), x]
  }
  /** The same with those that were turned down: what a warning has to look at. */
  private under(id: string): { piece: DuoPiece; from: string }[] {
    return this.chain(id, new Set(), true)
  }

  /** How the folder would be with a piece in it. Writes nothing. */
  private async fit(tree: string, id: string): Promise<{ tree: string; clashes: DuoClash[]; at: string; chain: { piece: DuoPiece; from: string }[]; stop?: PieceView['state']; why?: string; joined?: JoinedFile[] }> {
    const chain = this.chain(id)
    let now = tree
    const joined: JoinedFile[] = []
    for (const x of chain) {
      const seen = await this.examine(x.piece, x.from)
      if (seen.why) return { tree, clashes: [], at: x.piece.id, chain, stop: seen.needs ? 'needs' : 'refused', why: x.piece.id === id ? seen.why : `It needs "${x.piece.title}" first. ${seen.why}` }
      const r = await this.box.together(now, x.piece.base, x.piece.head, true)
      joined.push(...(r.joined || []))
      if (r.clashes.length) {
        const files = r.clashes.map((c) => c.file)
        const zero = '0'.repeat(now.length)
        const [mine, theirs] = [await this.box.entries(now, files), await this.box.entries(x.piece.head, files)]
        const set: Entry[] = []
        const clashes = r.clashes.map((c): DuoClash => {
          const a = this.s.solved[x.piece.id]?.[c.file]
          const fits = !!a && a.mine === (mine.get(c.file)?.oid || zero) && a.theirs === (theirs.get(c.file)?.oid || zero)
          if (fits) set.push({ path: c.file, mode: a.mode, oid: a.oid || zero })
          return { ...c, solved: fits }
        })
        if (set.length < clashes.length) return { tree, clashes, at: x.piece.id, chain, stop: 'clash', why: x.piece.id === id ? undefined : `It needs "${x.piece.title}" first, and that one does not go together with your files yet.` }
        now = await this.box.withEntries(r.tree, set)
        if (x.piece.id === id) return { tree: now, clashes, at: id, chain, joined }
      } else now = r.tree
    }
    return { tree: now, clashes: [], at: id, chain, joined }
  }

  /** A file of the person's that Git ignores (or that stays here for another reason) and a piece would write over. */
  private hidden(moves: Change[]): DuoClash[] {
    const top = this.box.project!.top
    const real = fs.realpathSync(top)
    const out: DuoClash[] = []
    for (const c of moves) {
      const full = path.join(top, c.path)
      if (c.how === 'new' && fs.lstatSync(full, { throwIfNoEntry: false })) out.push({ file: c.path, why: 'hidden' })
      // A folder on the way that is really a link leads somewhere else: out of the project, or into its own Git.
      let dir = path.dirname(full)
      while (!fs.existsSync(dir)) dir = path.dirname(dir)
      if (path.relative(path.join(real, path.relative(top, dir)), fs.realpathSync(dir))) throw new Error(`${c.path} would land outside the project, through a linked folder.`)
    }
    return out
  }

  private async judge(tree: string): Promise<void> {
    const s = this.s
    const views: PieceView[] = []
    for (const { piece, from } of this.theirs()) {
      const took = s.body.took[piece.id]
      const base = { id: piece.id, title: piece.title, summary: piece.summary, from: this.nameOf(from), mine: false, agent: piece.agent, at: piece.at, first: piece.first }
      const files = s.seen[piece.id]?.files || []
      if (took) {
        views.push({ ...base, files, state: took })
        continue
      }
      const key = `${tree}:${piece.sum}:${JSON.stringify(s.solved[piece.id] || 0)}:${this.under(piece.id).map((x) => `${x.piece.sum}${s.body.took[x.piece.id] || ''}${JSON.stringify(s.solved[x.piece.id] || 0)}`).join()}`
      const kept = this.judged.get(piece.id)
      const was = this.pieces.find((v) => v.id === piece.id)
      if (kept === key && was && was.state !== 'needs') {
        views.push({ ...was, ...base })
        continue
      }
      let v: PieceView
      try {
        const f = await this.fit(tree, piece.id)
        const seen = s.seen[piece.id]
        const moves = f.stop ? [] : await this.box.changes(tree, f.tree)
        const hid = this.hidden(moves)
        const clashes = [...f.clashes, ...hid]
        const starts = (x: { piece: DuoPiece }): string[] => (s.seen[x.piece.id]?.files || []).filter((y) => y.how !== 'gone' && startsThings(y.path)).map((y) => y.path)
        const under = this.under(piece.id)
        for (const x of under) await this.examine(x.piece, x.from)
        const come = new Set(f.chain.map((x) => x.piece.id))
        const out = under.filter((x) => !come.has(x.piece.id))
        const coming = new Set(f.chain.flatMap(starts))
        const stays = [...new Set(out.flatMap(starts))].filter((x) => !coming.has(x))
        v = { ...base, files: seen?.files || [], state: f.stop || (hid.length ? 'clash' : moves.length ? 'fits' : 'here'), why: f.why, clashes: clashes.length ? clashes : undefined, starts: [...coming, ...stays], stays: stays.length ? stays : undefined, with: f.chain.slice(0, -1).map((x) => x.piece.title), without: out.length ? out.map((x) => x.piece.title) : undefined }
      } catch (e) {
        v = { ...base, files: [], state: 'refused', why: cleanName((e as Error).message, 200) }
      }
      this.judged.set(piece.id, key)
      views.push(v)
      if (!s.told.pieces.includes(piece.id) && v.state !== 'needs') {
        s.told.pieces.push(piece.id)
        const n = v.files.length
        const what = `${v.from} ${piece.first ? `shared the project as it stands there` : `finished "${v.title}"`}: ${n} ${n === 1 ? 'file' : 'files'}.`
        this.host.deliver(s.chatId, v.state === 'clash' ? `${what} It does not go together with your files yet: ${v.clashes?.slice(0, 3).map((c) => clashWords(c, v.from)).join(' ') || v.why} Nothing was changed here.` : v.state === 'refused' ? `${what} Ensemble does not take it: ${v.why}` : v.state === 'here' ? `${what} You have all of it already.` : `${what} It fits with your files. Look at it and take it when you like; nothing was changed here.`)
      }
    }
    for (const piece of s.body.pieces) {
      const takenBy = Object.values(s.others).filter((o) => o.body.took[piece.id] === 'taken').map((o) => o.body.name)
      views.push({ id: piece.id, title: piece.title, summary: piece.summary, from: s.me, mine: true, agent: piece.agent, at: piece.at, first: piece.first, files: s.seen[piece.id]?.files || [], state: (JSON.parse(s.pushedBody || '{}') as { pieces?: string[] }).pieces?.includes(piece.id) ? 'sent' : 'waiting', takenBy })
    }
    this.pieces = views.sort(byNew)
  }

  // ----- what the person and the agents do -----

  /** Puts a piece of the other's into the folder here. Only ever asked for by the person. */
  async takeNow(id: string, again = false): Promise<{ ok: boolean; said: string }> {
    const x = this.find(id)
    if (!x) return { ok: false, said: 'That piece is not there any more.' }
    if (this.s.body.took[id] === 'taken') return { ok: true, said: 'You have it already.' }
    // From the first look at the folder to the last file: work of the own team that comes in meanwhile waits, and so does this.
    let came: string[] | null = null
    return this.host.bring(this.s.chatId, { title: x.piece.title, from: this.nameOf(x.from) }, () => this.takeAlone(x, again, (files) => (came = files)), () => came)
  }

  private async takeAlone(x: { piece: DuoPiece; from: string }, again: boolean, came: (files: string[]) => void): Promise<{ ok: boolean; said: string }> {
    const s = this.s
    const id = x.piece.id
    const from = this.nameOf(x.from)
    const { tree } = await this.box.snapshot()
    const f = await this.fit(tree, id)
    if (f.stop) return { ok: false, said: f.stop === 'clash' ? `Nothing was changed. ${f.clashes.filter((c) => !c.solved).slice(0, 5).map((c) => clashWords(c, from)).join(' ')}${f.why ? ` ${f.why}` : ''}` : `Nothing was changed. ${f.why}` }
    const moves = await this.box.changes(tree, f.tree)
    const may = new Set(f.chain.flatMap((c) => s.seen[c.piece.id].files.map((y) => y.path)))
    if (moves.some((m) => !may.has(m.path))) return { ok: false, said: 'Nothing was changed. It would touch files it does not name.' }
    const hid = this.hidden(moves)
    if (hid.length) return { ok: false, said: `Nothing was changed. ${hid.slice(0, 5).map((c) => clashWords(c, from)).join(' ')}` }
    if (moves.length) {
      s.taking = id
      this.save()
      this.cut?.('taking')
      const top = this.box.project!.top
      if (moves.some((m) => /(^|\/)\.gitignore$/.test(m.path))) await this.box.keepRules(tree)
      const r = await this.box.checkout(tree, f.tree)
      if (r.ok) came(moves.map((m) => path.join(top, m.path)))
      this.cut?.('taken')
      if (!r.ok) {
        s.taking = undefined
        this.save()
        return { ok: false, said: /not uptodate|would be overwritten|overwritten by/i.test(r.err) ? 'Nothing was changed: a file here was being written at the same moment. Try again.' : `It could not be put in place: ${r.err.trim().split('\n').pop()?.slice(0, 200)}` }
      }
    }
    for (const c of f.chain) {
      s.mark = await this.onto(s.mark, c.piece.base, c.piece.head)
      s.body.took[c.piece.id] = 'taken'
      delete s.solved[c.piece.id]
    }
    s.taking = undefined
    this.save()
    if (!again || moves.length) this.host.deliver(s.chatId, `"${x.piece.title}" from ${from} is in your project now${f.chain.length > 1 ? `, with ${f.chain.length - 1} earlier ${f.chain.length === 2 ? 'piece' : 'pieces'} it stands on` : ''}: ${moves.length} ${moves.length === 1 ? 'file' : 'files'}.${f.joined?.length ? ` ${joinedWords(f.joined.map((j) => j.file))}` : ''}`)
    if (f.joined?.length) this.host.joins?.(s.chatId, f.joined)
    return { ok: true, said: moves.length ? `${moves.length} ${moves.length === 1 ? 'file is' : 'files are'} in place.` : 'You had all of it already.' }
  }

  /** What a piece would hold right now, with nothing given yet. `only`: exactly these files; `files`: these and what is in them. */
  async draft(o: { title: string; summary?: string; files?: string[]; only?: string[]; first?: boolean }): Promise<string | Draft> {
    const s = this.s
    const title = cleanName(o.title, 120)
    if (!title) return 'A piece needs a title: what is finished, in a few words.'
    if (!o.first && !(await this.standsRight())) return 'This folder is on another line of the project than when you began working together. Go back to it first.'
    const { tree, left: aside } = await this.box.snapshot()
    const { go, left: more } = await this.box.allowed(await this.box.changes(s.mark, tree))
    const left = [...new Map([...aside, ...more].map((l) => [l.path, l])).values()]
    const want = (o.files || []).map((f) => cleanPath(f).replace(/\/+$/, '')).filter(Boolean)
    const only = o.only && new Set(o.only)
    const prefix = this.box.project!.prefix
    const wanted = (p: string): boolean => (only ? only.has(p) : !want.length || want.some((w) => [w, prefix ? `${prefix}/${w}` : w].some((v) => p === v || p.startsWith(`${v}/`))))
    const files = go.filter((c) => wanted(c.path))
    const kept = left.filter((l) => wanted(l.path) && l.why !== 'link')
    const stay = (why: (l: LeftOut) => boolean, words: string): string => {
      const l = kept.filter(why)
      return l.length ? ` ${l.slice(0, 5).map((x) => x.path).join(', ')}${l.length > 5 ? ` and ${l.length - 5} more` : ''} ${l.length === 1 ? 'stays' : 'stay'} here (${words}).` : ''
    }
    const said = stay((l) => l.why !== 'ignored', `${kept.some((l) => l.why === 'secret') ? 'keys and passwords' : 'very large files'} never travel`) + stay((l) => l.why === 'ignored', 'Git ignored it here; only the person can let it go along, in the shared project’s window')
    if (!files.length) return `Nothing to hand over: ${want.length || only ? 'those files are' : 'everything here is'} as the others have it.${said}`
    if (files.length > DUO_LIMITS.pieceFiles) return `That is ${files.length} files; a piece holds ${DUO_LIMITS.pieceFiles} at most. Hand over a part of them, or leave folders out of Git that are made again by a build.`
    const people = Object.entries(s.others).map(([id, x]) => ({ id, name: x.body.name }))
    const state = sumOf(Buffer.from(JSON.stringify([people.map((p) => p.id).sort(), files.map((c) => [c.path, c.from.mode, c.from.oid, c.to.mode, c.to.oid])])))
    return { title, summary: o.summary ? cleanText(o.summary, 2_000) : undefined, files, from: s.mark, to: await this.box.withEntries(s.mark, files.map((c) => c.to)), said, state, people: people.map((p) => p.name) }
  }

  /** Hands over what was changed here since the last time, or some of its files, as one finished piece. */
  async offer(o: { title: string; summary?: string; files?: string[]; agent?: string; first?: boolean }): Promise<string> {
    const d = await this.draft(o)
    return typeof d === 'string' ? d : this.give(d, o)
  }

  /** Gives exactly what the draft holds. */
  async give(d: Draft, o: { id?: string; agent?: string; first?: boolean } = {}): Promise<string> {
    const s = this.s
    const { title, files, to, said } = d
    const id = o.id || uid('w')
    if (s.body.pieces.some((p) => p.id === id)) return `Handed over already: "${title}".`
    const base = await this.box.commit(s.mark, s.root ? [s.root] : [])
    const head = await this.box.commit(to, [base])
    const pack = await this.box.pack(s.root, head)
    if (pack.length > DUO_LIMITS.pieceBytes) return `That is ${Math.round(pack.length / 1024 / 1024)} MB packed; a piece holds ${DUO_LIMITS.pieceBytes / 1024 / 1024} MB at most. Leave the large files out, or put them into the project's own Git.`
    const sealed = sealBytes(this.key(), s.id, `${this.myId}:${id}`, pack)
    const names = new Set(files.map((c) => c.path))
    const before = [...s.body.pieces, ...this.theirs().filter((x) => s.body.took[x.piece.id] === 'taken').map((x) => x.piece)]
    const after = before.filter((b) => s.seen[b.id]?.files.some((f) => names.has(f.path))).map((b) => b.id)
    const piece: DuoPiece = { id, title, summary: d.summary, agent: o.agent, at: this.host.now(), first: o.first, root: s.root, base, head, after, bytes: sealed.length, sum: sumOf(sealed), epoch: s.epoch }
    s.held[id] = await this.box.keep(sealed)
    s.seen[id] = { sum: piece.sum, files: files.map((c) => ({ path: c.path, how: c.how })) }
    s.body.pieces.push(piece)
    s.mark = to
    // The oldest go when there are too many: their work is in everybody's folder or was turned down long ago.
    for (let sum = s.body.pieces.reduce((n, p) => n + p.bytes, 0); s.body.pieces.length > 1 && (s.body.pieces.length > DUO_LIMITS.pieces || sum > DUO_LIMITS.heldBytes); ) {
      const gone = s.body.pieces.shift()!
      sum -= gone.bytes
      delete s.held[gone.id]
    }
    this.save()
    this.cut?.('offered')
    return `Handed over: "${title}", ${files.length} ${files.length === 1 ? 'file' : 'files'}.${said}`
  }

  parts(): DuoPart[] {
    return this.merged((b) => b.parts, (p) => p.id)
  }
  notes(): RoomNote[] {
    return this.merged((b) => b.notes, (n) => n.title.toLowerCase())
  }
  /** Of everything written about one thing, the latest word; on the same moment, always the same one everywhere. */
  private merged<T extends { at: number; by: string }>(of: (b: Body) => T[], key: (x: T) => string): T[] {
    const out = new Map<string, T>()
    for (const b of [this.s.body, ...Object.values(this.s.others).map((o) => o.body)])
      for (const x of of(b)) {
        const had = out.get(key(x))
        if (!had || x.at > had.at || (x.at === had.at && JSON.stringify(x) > JSON.stringify(had))) out.set(key(x), x)
      }
    return [...out.values()].sort(byNew)
  }
  /** Written now, and later than what it replaces, whatever the clocks say. */
  after(at?: number): number {
    return Math.max(this.host.now(), (at || 0) + 1)
  }
  /** Our own record keeps only what still counts. */
  private tidy(): void {
    const s = this.s
    const notes = new Set(this.notes())
    const parts = new Set(this.parts())
    s.body.notes = s.body.notes.filter((n) => notes.has(n)).slice(-DUO_LIMITS.notes)
    s.body.parts = s.body.parts.filter((p) => parts.has(p)).slice(-DUO_LIMITS.parts)
    s.body.messages = s.body.messages.slice(-DUO_LIMITS.messages)
  }

  /** The state a piece meets here: this folder, with the earlier pieces it stands on already in it. */
  private async meets(tree: string, f: { chain: { piece: DuoPiece }[] }): Promise<string> {
    let now = tree
    for (const y of f.chain.slice(0, -1)) now = (await this.box.together(now, y.piece.base, y.piece.head, true)).tree
    return now
  }

  /** What each side changed in one file since the version both had, and their whole file when it is asked for. */
  async versions(id: string, file: string, whole = false): Promise<{ mine: string; theirs: string; from: string } | null> {
    const x = this.find(id)
    if (!x || !(await this.examine(x.piece, x.from)).files.some((f) => f.path === file)) return null
    const { tree } = await this.box.snapshot()
    const now = await this.meets(tree, { chain: this.chain(id) })
    const there = async (t: string): Promise<Entry | undefined> => (await this.box.entries(t, [file])).get(file)
    const [had, here, sent] = await Promise.all([there(x.piece.base), there(now), there(x.piece.head)])
    const changed = async (to: string, e: Entry | undefined): Promise<string> => {
      if (!e) return had ? '(deleted)' : '(not there)'
      if (had?.oid === e.oid) return '(not changed)'
      const r = await this.box.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '-U6', x.piece.base, to, '--', file], { max: 4 * 1024 * 1024 })
      const at = r.text.indexOf('\n@@')
      return !r.ok ? '(too large to show)' : at < 0 ? '(not a text file)' : r.text.slice(at + 1)
    }
    const all = async (e: Entry | undefined): Promise<string> => {
      const b = e && (await this.box.blob(e.oid, DUO_LIMITS.fileBytes * 2))
      return b ? (b.includes(0) ? '(not a text file)' : b.toString('utf8')) : '(deleted)'
    }
    const [mine, theirs] = await Promise.all([changed(now, here), whole ? all(sent) : changed(x.piece.head, sent)])
    return { mine, theirs, from: this.nameOf(x.from) }
  }

  /** A proposal for one clashing file. Kept beside the piece; the file here changes only when the person takes it. */
  async propose(id: string, file: string, made: string | null | { old: string; new: string }[]): Promise<string> {
    const s = this.s
    const x = this.find(id)
    if (!x) return 'There is no such piece. Call shared_work with do: "look".'
    const { tree } = await this.box.snapshot()
    const f = await this.fit(tree, id)
    const c = f.at === id ? f.clashes.find((y) => y.file === file) : undefined
    if (!c) return `"${file}" does not clash in this piece.${f.clashes.length ? ` These do: ${f.clashes.map((y) => y.file).join(', ')}.` : ''}`
    const now = await this.meets(tree, f)
    const zero = '0'.repeat(tree.length)
    const mine = (await this.box.entries(now, [file])).get(file)
    let text: string | null
    if (Array.isArray(made)) {
      // Exact changes to the version here: each old text once, all or none.
      const was = mine && (await this.box.blob(mine.oid, DUO_LIMITS.fileBytes * 2))
      if (!was || was.includes(0)) return 'There is no text file here to change. Give the whole file as text.'
      text = was.toString('utf8')
      const ends = text.includes('\r\n') ? '\r\n' : '\n'
      const fit = (t: string): string => t.replace(/\r?\n/g, ends)
      for (const [n, c] of made.entries()) {
        const old = fit(c.old)
        const count = old ? text.split(old).length - 1 : 0
        if (count !== 1) return `Nothing was kept. Change ${n + 1}: the text in "old" is ${count ? `there ${count} times. Give more of the text around it` : 'not in the version here. Copy it exactly'}.`
        text = text.split(old).join(fit(c.new))
      }
    } else text = made
    if (text !== null && /^(<{7} |={7}\r?$|>{7} )/m.test(text)) return 'There are conflict marks left in that text (<<<<<<<). Hand in the finished file.'
    if (text !== null && Buffer.byteLength(text) > DUO_LIMITS.fileBytes) return 'That file is too large.'
    // Line ends as Git keeps them for this file: on Windows an agent reads the file with others than its history has.
    if (text !== null && mine && /\r\n/.test(text) && !(await this.box.blob(mine.oid))?.includes('\r\n')) text = text.replace(/\r\n/g, '\n')
    const theirs = (await this.box.entries(x.piece.head, [file])).get(file)
    ;(s.solved[id] ||= {})[file] = { oid: text === null ? null : await this.box.keep(Buffer.from(text, 'utf8')), mode: mine?.mode || theirs?.mode || '100644', mine: mine?.oid || zero, theirs: theirs?.oid || zero }
    this.save()
    await this.judge(tree)
    this.host.changed(this)
    const open = this.pieces.find((v) => v.id === id)?.clashes?.filter((y) => !y.solved) || []
    if (open.length) return `Kept. Still open: ${open.map((y) => y.file).join(', ')}.`
    this.host.deliver(s.chatId, `A version of "${x.piece.title}" that holds both is ready. Look at it, and take it if it is right. Nothing was changed yet.`)
    return 'Kept. All files of this piece go together now; your user can look at it and take it.'
  }

  async diff(id: string, file: string): Promise<string> {
    const x = this.find(id)
    const own = this.s.body.pieces.find((p) => p.id === id)
    const p = x?.piece || own
    if (!p || !this.s.seen[id]?.files.some((f) => f.path === file)) return ''
    let [from, to] = [p.base, p.head]
    if (x && !this.s.body.took[id]) {
      const { tree } = await this.box.snapshot()
      const f = await this.fit(tree, id)
      // With a proposal, what would really change here; otherwise what the other person changed.
      if (!f.stop) [from, to] = [tree, f.tree]
    }
    return this.between(from, to, file)
  }
  /** One file in two states, as a change to read. */
  async between(from: string, to: string, file: string): Promise<string> {
    const r = await this.box.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', from, to, '--', file], { max: 4 * 1024 * 1024 })
    return r.ok ? r.text : 'This file is too large to show here.'
  }

  // ----- saying -----

  private changedBody(): boolean {
    return this.s.pushedBody !== this.bodyWords()
  }
  private bodyWords(): string {
    const { at: _a, until: _u, pieces, ...rest } = this.s.body
    return JSON.stringify({ ...rest, pieces: pieces.map((p) => p.id), epoch: this.s.epoch })
  }

  private async say(c: { from: string; to: string; env: Record<string, string> }, asked: boolean): Promise<void> {
    const s = this.s
    this.tidy()
    const there = (await this.box.arrived()).get(this.myId) || null
    const now = this.host.now()
    const beat = now - s.pushedAt > this.tuning.beatMs && now - s.active < 30 * 60_000
    // Somebody put our record back or took it away: what we say is what counts.
    if (!this.changedBody() && there === s.pushed && there && !beat) return
    if (!asked && this.changedBody() && there === s.pushed && now - s.pushedAt < this.tuning.gapMs) return
    s.n = Math.max(s.n + 1, now)
    s.body.at = now
    s.body.until = now + this.tuning.hereMs
    const words = this.bodyWords()
    const head: Omit<Head, 'v' | 'k'> = { e: s.epoch, n: s.n }
    if (this.isHost && s.epoch > 1) {
      head.hand = Object.fromEntries(s.body.space!.members.filter((m) => s.others[m.id]).map((m) => [m.id, boxFor(s.others[m.id].body.box, s.id, this.key())]))
      head.prev = sealText(this.key(), s.id, JSON.stringify(Object.fromEntries(Object.entries(s.secrets).filter(([e]) => Number(e) < s.epoch))))
    }
    const record = await this.box.keep(writeRecord(s.keys, s.id, this.key(), head, s.body))
    const rows = [`100644 blob ${record}\trecord`, ...s.body.pieces.filter((p) => s.held[p.id]).map((p) => `100644 blob ${s.held[p.id]}\tp-${p.id}`)]
    const tree = (await this.box.run(['mktree'], { input: `${rows.join('\n')}\n` })).text.trim()
    const commit = await this.box.commit(tree)
    this.save()
    this.cut?.('pushing')
    const r = await this.box.push(c.to, [{ ref: refOf(s.id, this.myId), to: commit, was: there }], c.env, asked)
    this.cut?.('pushed')
    if (r.ok) {
      s.pushed = commit
      s.pushedBody = words
      s.pushedAt = now
      await this.box.know(this.myId, commit)
      for (const v of this.pieces) if (v.mine) v.state = 'sent'
      return
    }
    if (/stale info/i.test(r.err + r.text)) return this.go(this.tuning.soonMs)
    const t = remoteTrouble(r.err + r.text, c.to)
    this.fails++
    s.state = 'offline'
    s.detail = t.said
  }

  // ----- leaving, removing, ending -----

  /** Host only: somebody is out. A new key, handed to those who stay; their record goes from the remote. */
  async without(id: string, how: 'removed' | 'left'): Promise<void> {
    const s = this.s
    const m = s.body.space?.members.find((x) => x.id === id)
    if (!m) return
    // What they wrote for both stays with the one who began it.
    const o = s.others[id]
    if (o) {
      const [notes, parts] = [this.notes(), this.parts()]
      s.body.notes.push(...o.body.notes.filter((n) => notes.includes(n)))
      s.body.parts.push(...o.body.parts.filter((p) => parts.includes(p)).map((p) => (p.who === id && p.state === 'doing' ? { ...p, state: 'open' as const, who: undefined, name: undefined, agent: undefined, at: this.after(p.at) } : p)))
    }
    s.body.space!.members = s.body.space!.members.filter((x) => x.id !== id)
    delete s.others[id]
    s.epoch++
    s.secrets[s.epoch] = newSpaceKey()
    this.save()
    this.host.deliver(s.chatId, `${m.name} ${how === 'left' ? 'left' : 'was removed from'} the shared project. Everything from now on is sealed with a new key, and the old code no longer works.${how === 'removed' ? ` ${m.name} may still have access to the project at ${remoteLabel(s.url)}; that is taken back there.` : ''}`)
    const c = await this.carrier()
    const was = (await this.box.arrived()).get(id)
    if (c && was) {
      const r = await this.box.push(c.to, [{ ref: refOf(s.id, id), to: null, was }], c.env, true)
      if (r.ok) await this.box.know(id, null)
    }
  }

  /** The last word on the remote: "left", or "ended" with everybody's records taken away. Said again until it got there. */
  private async sayGoodbye(asked: boolean): Promise<void> {
    const s = this.s
    this.box.project = await projectAt(s.folder)
    const c = await this.carrier()
    if (!c) return
    const got = await this.box.fetch(c.from, s.id, c.env, asked)
    const there = got.ok ? await this.box.arrived() : null
    let ok = false
    if (there) {
      s.n = Math.max(s.n + 1, this.host.now())
      const record = await this.box.keep(writeRecord(s.keys, s.id, '', { e: s.epoch, n: s.n, gone: s.goodbye }, null))
      const commit = await this.box.commit((await this.box.run(['mktree'], { input: `100644 blob ${record}\trecord\n` })).text.trim())
      const rest = s.goodbye === 'ended' ? [...there].filter(([id]) => id !== this.myId) : []
      ok = (await this.box.push(c.to, [{ ref: refOf(s.id, this.myId), to: commit, was: there.get(this.myId) || null }, ...rest.map(([id, was]) => ({ ref: refOf(s.id, id), to: null, was }))], c.env, asked)).ok
    }
    if (ok) {
      s.goodbye = undefined
      s.secrets = {}
      this.fails = 0
    } else this.fails++
    this.save()
    this.host.changed(this)
  }
  bye(how: 'left' | 'ended'): void {
    this.s.state = how
    this.s.goodbye = how
    this.s.detail = undefined
    this.save()
  }

  // ----- what the window shows -----

  people(): DuoInfo['people'] {
    const s = this.s
    const doing = (id: string): string[] => this.parts().filter((p) => p.state === 'doing' && p.who === id).map((p) => p.what)
    const others = Object.entries(s.others).map(([id, o]) => ({ id, name: o.body.name, host: id === s.host, online: this.live && this.host.now() < o.body.until, seen: o.body.at, touching: o.body.touching, doing: doing(id) }))
    return [{ id: this.myId, name: s.me, me: true, host: this.isHost, online: true, seen: this.host.now(), touching: this.pending.map((p) => p.path), doing: doing(this.myId) }, ...others.sort((a, b) => Number(!!b.host) - Number(!!a.host) || a.name.localeCompare(b.name))]
  }
  code(): string | undefined {
    const s = this.s
    return this.isHost && this.live && s.pushed ? makeDuoCode({ p: s.id, n: s.name, u: plainRemote(s.url), o: s.host, e: s.epoch, s: this.key() }) : undefined
  }
  info(): DuoInfo {
    const s = this.s
    return { space: s.id, chatId: s.chatId, name: s.name, role: this.isHost ? 'host' : 'member', state: s.state, detail: s.detail, code: this.code(), remote: remoteLabel(s.url), folder: s.folder, people: this.people(), notes: this.notes(), parts: this.parts(), messages: this.messages(), pieces: this.pieces, pending: this.pending, leftOut: this.leftOut, both: this.live ? this.bothNow() : [], waiting: this.live && this.changedBody(), lastSync: s.lastSync }
  }
  private messages(): DuoInfo['messages'] {
    const s = this.s
    const mine = s.body.messages.map((m) => ({ id: m.id, from: s.me, mine: true, agent: m.agent, text: m.text, at: m.at }))
    // Only what was passed on here: a flood shows no more than the chat does.
    const theirs = Object.values(s.others).flatMap((o) => o.body.messages.filter((m) => s.told.messages.includes(m.id)).map((m) => ({ id: m.id, from: o.body.name, mine: false, agent: m.agent, text: m.text, at: m.at })))
    return [...mine, ...theirs].sort((a, b) => a.at - b.at).slice(-100)
  }
  /** Before a file is changed here: who else is at it. One sentence, or nothing. */
  about(file: string): string | null {
    if (!this.live) return null
    const f = cleanPath(file)
    const who = Object.entries(this.s.others).filter(([, o]) => o.body.touching.includes(f)).map(([, o]) => o.body.name)
    const part = this.parts().find((p) => p.state === 'doing' && p.who !== this.myId && p.files?.some((x) => f === x || f.startsWith(`${x.replace(/\/+$/, '')}/`)))
    // The part's title is the other person's text, and this line reaches an agent as the app's own words.
    if (part) return `${part.name || 'Somebody else'} is working on a part of the project, and ${f} belongs to it.`
    return who.length ? `${who.join(' and ')} changed ${f} too and did not hand it over yet.` : null
  }
}
