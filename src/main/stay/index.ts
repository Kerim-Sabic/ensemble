// "Keep it up to date": pages, tables and reports that are made anew when their source changes, by saved steps and
// without a model. Kept in <data>/stay/<id>/ (stay.json, and the scripts in steps/). The one promise: what says it is
// current was made from the source as it is, by steps that were proven. Whatever is unlike the last good time (another
// form, a half file, a sum that is not on the page) leaves the last good one standing, and says so.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ButtonPlan } from '../../shared/button'
import { baseOf, sourceWords, type StayCard, type StaySource } from '../../shared/stay'
import { filesUnder } from '../buttons/same'
import { SENDS, FILES, FILE_CHARS } from '../buttons'
import { inside, powershellOdd, stepLine } from '../../shared/button'
import type { RunHost } from '../buttons/runner'
import { readJson, uid, writeJson } from '../util'
import { Aside } from './aside'
import { carry, odd, type Look } from './look'
import { make, prove, readSteps, stayPrompt, type Taken } from './make'
import { fetched, stamp } from './source'
import type { Anchor } from './trial'

export interface StayHost {
  dataDir: string
  run: RunHost
  changed(cards: StayCard[]): void
  /** Puts the wish to the agent that did the job, as a turn of its own; false when it cannot take one. */
  tell(chatId: string, agentId: string, text: string): boolean
  allowed(chatId: string, agentId: string, o: { steps: string[]; commands: { command: string; text: string }[]; reaches: string[] }, signal: AbortSignal): Promise<string | null>
  reach?(command: string, text: string, cwd: string): string | null
  room?(folder: string): Promise<string | undefined>
  get(url: string, signal: AbortSignal): Promise<{ status: number; type: string; body: Buffer }>
  /** The thread that reads the sources (aside.ts); without it they are read here. */
  workerFile?: string | null
  /** The results were made anew. */
  remade?(card: StayCard): void
  /** Something that was true is not any more: one quiet word, where the person is not looking. */
  say?(card: StayCard): void
  /** How long after a change it waits for the next one, and how often it looks at files and addresses. For the checks. */
  waits?: { settle: number; files: number; address: number }
}

interface Kept extends Omit<StayCard, 'state' | 'lookedAt' | 'repairing'> {
  agentId: string
  plan?: ButtonPlan
  prints: Record<string, string>
  /** Of each source, as it was for the page there is now. */
  from: Record<string, { print: string; look: Look }>
  anchors: Anchor[]
  /** Of each result as the app left it, to see whether somebody changed it by hand. */
  left: Record<string, string>
}
interface Now { state: StayCard['state']; lookedAt?: number; repairing?: boolean }
interface Making { id: string; chatId: string; agentId: string; tries: number; abort: AbortController; why?: string }

const TRIES = 3
const MOST = 40
const hashOf = (f: string): string => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') } catch { return '' } }
const flat = (p: string): string => p.replace(/\\/g, '/').toLowerCase()

export class Stay {
  private all = new Map<string, Kept>()
  private now = new Map<string, Now>()
  private making = new Map<string, Making>()
  private eyes = new Map<string, fs.FSWatcher[]>()
  private stamps = new Map<string, string>()
  private due = new Map<string, NodeJS.Timeout>()
  private busy = new Map<string, AbortController>()
  private again = new Set<string>()
  private timer?: NodeJS.Timeout
  private lookAway = 0
  private aside: Aside
  private waits: { settle: number; files: number; address: number }

  constructor(private host: StayHost) {
    this.aside = new Aside(host.workerFile || null)
    this.waits = host.waits || { settle: 1200, files: 60_000, address: 30 * 60_000 }
    if (!fs.existsSync(this.root)) return
    for (const id of fs.readdirSync(this.root)) {
      const k = readJson<Kept | null>(path.join(this.root, id, 'stay.json'), null)
      if (k?.id === id && k.plan) {
        this.all.set(id, k)
        this.now.set(id, { state: k.why ? 'stopped' : 'looking' })
      } else if (/^k[a-z0-9]+$/.test(id)) fs.rmSync(path.join(this.root, id), { recursive: true, force: true })
    }
    // After the window is there: nothing of this belongs to the start.
    if (this.all.size) setTimeout(() => this.begin(), host.waits ? 0 : 4000).unref()
  }

  private get root(): string { return path.join(this.host.dataDir, 'stay') }
  private dir(id: string): string { return path.join(this.root, id, 'steps') }

  private card(k: Kept): StayCard {
    const { agentId: _a, plan: _p, prints: _r, from: _f, anchors: _c, left: _l, ...rest } = k
    return { ...rest, ...this.now.get(k.id)! }
  }
  list(): StayCard[] {
    return [...this.all.values()].map((k) => this.card(k))
  }
  get(id: string): StayCard | undefined {
    const k = this.all.get(id)
    return k && this.card(k)
  }
  private set(k: Kept, now: Partial<Now>, save = false): void {
    this.now.set(k.id, { ...(this.now.get(k.id) || { state: 'making' }), ...now })
    if (save) writeJson(path.join(this.root, k.id, 'stay.json'), k)
    this.host.changed(this.list())
  }

  // ───────────── from the press to the proof ─────────────

  keep(o: { chatId: string; agentId: string; turnId: string; cwd: string; reads: StaySource[]; made: string[] }): { ok: true; id: string } | { ok: false; why: string } {
    if ([...this.making.values()].some((m) => m.chatId === o.chatId)) return { ok: false, why: 'This chat is already at one.' }
    if (this.all.size >= MOST) return { ok: false, why: `${MOST} things are kept up to date already.` }
    if (!o.reads.length || !o.made.length || !o.made.every(inside)) return { ok: false, why: 'What it was made from is not known any more.' }
    for (const k of [...this.all.values()]) if (this.now.get(k.id)?.state === 'failed' || (flat(k.cwd) === flat(o.cwd) && k.made.some((m) => o.made.some((x) => flat(x) === flat(m))))) this.remove(k.id)
    const id = uid('k').replace(/[^a-z0-9]/gi, '').toLowerCase()
    const k: Kept = { id, made: o.made, reads: o.reads, cwd: o.cwd, chatId: o.chatId, turnId: o.turnId, agentId: o.agentId, madeAt: Date.now(), asOf: Date.now(), times: 0, prints: {}, from: {}, anchors: [], left: {} }
    fs.mkdirSync(this.dir(id), { recursive: true })
    this.all.set(id, k)
    if (!this.ask(k)) {
      this.fail(id, 'The agent that made it cannot take this on right now.')
      return { ok: false, why: 'The agent that made it cannot take this on right now.' }
    }
    this.set(k, { state: 'making' })
    return { ok: true, id }
  }

  private ask(k: Kept, why?: string): boolean {
    this.making.set(k.id, { id: k.id, chatId: k.chatId, agentId: k.agentId, tries: 0, abort: new AbortController(), why })
    if (this.host.tell(k.chatId, k.agentId, stayPrompt(k.reads, k.made, why))) return true
    this.making.delete(k.id)
    return false
  }

  /** The team looks at a source the steps do not fit any more. */
  repair(id: string): { ok: true } | { ok: false; why: string } {
    const k = this.all.get(id)
    if (!k?.plan || !k.why) return { ok: false, why: 'There is nothing to repair.' }
    if (this.making.has(id)) return { ok: false, why: 'The team is at it already.' }
    if (!this.ask(k, k.why)) return { ok: false, why: 'The agent that made it is not free. Try again in a moment.' }
    this.set(k, { repairing: true })
    return { ok: true }
  }

  private fail(id: string, why: string): void {
    const k = this.all.get(id)
    const m = this.making.get(id)
    m?.abort.abort()
    this.making.delete(id)
    if (!k) return
    if (k.plan) {
      // A repair that came to nothing: it stays as it was, with what the team found.
      k.why = why
      this.set(k, { state: 'stopped', repairing: false }, true)
      return
    }
    k.why = why
    this.set(k, { state: 'failed' })
    fs.rmSync(path.join(this.root, id), { recursive: true, force: true })
  }

  turnEnded(chatId: string, agentId: string, said: string): void {
    for (const m of [...this.making.values()]) if (m.chatId === chatId && m.agentId === agentId) this.fail(m.id, said.trim().split(/(?<=[.!?])\s/).slice(0, 2).join(' ').slice(0, 300) || 'No steps came that make it again.')
  }

  /** The steps come in through the tool of the buttons. Null: this agent was not asked for any. */
  take(chatId: string, agentId: string, button: string, files: { name: string; text: string }[]): Promise<{ text: string; isError?: boolean }> | null {
    const m = [...this.making.values()].find((x) => x.chatId === chatId && x.agentId === agentId)
    return m ? this.taken(m, button, files) : null
  }

  private async taken(m: Making, button: string, files: { name: string; text: string }[]): Promise<{ text: string; isError?: boolean }> {
    const k = this.all.get(m.id)!
    let mended = !!k.plan
    const trial = path.join(this.root, k.id, 'new')
    const again = (wrong: string[]): { text: string; isError: boolean } => {
      if (++m.tries < TRIES) return { text: `The app tried the steps. This does not hold yet:\n${wrong.slice(0, 12).map((w) => `- ${w}`).join('\n')}\n\nRepair it and call keep_button again (files: only those that change; the others are kept). Do not try them out; the app does.`, isError: true }
      this.fail(k.id, mended ? 'The team could not make steps that fit the source as it is now.' : 'It could not be made again without the team: the steps did not come to the same result.')
      return { text: `That is the last try, and the user is told so. Answer only: ${mended ? 'Not repaired.' : 'Not kept.'}`, isError: true }
    }
    const odd = files.filter((f) => !f || !inside(String(f.name)) || /[\\/]/.test(f.name) || f.name === 'button.json' || String(f.text).length > FILE_CHARS)
    if (odd.length || files.length > FILES) return again([`At most ${FILES} files, each a plain name without a folder and under ${FILE_CHARS} characters.`])
    fs.mkdirSync(trial, { recursive: true })
    for (const f of files) fs.writeFileSync(path.join(trial, f.name), String(f.text))
    const names = filesUnder(trial)
    const scripts = names.map((f) => ({ f, text: fs.readFileSync(path.join(trial, f), 'utf8') }))
    const far = scripts.map((s) => (SENDS.test(s.text) ? `${s.f} sends or changes something elsewhere.` : this.host.reach?.(`${/\.ps1$/i.test(s.f) ? 'powershell -File' : /\.py$/i.test(s.f) ? 'python' : 'node'} ${s.f}`, s.text, k.cwd))).find(Boolean)
    if (far) return again([far])
    const shell = scripts.map((s) => (/\.psm?1$/i.test(s.f) ? powershellOdd(s.text, []) : null) && `${s.f} ${powershellOdd(s.text, [])}`).find(Boolean)
    if (shell) return again([shell])
    const steps = readSteps(button, names, k.reads, k.made)
    if ('wrong' in steps) return again(steps.wrong)
    const no = await this.host.allowed(m.chatId, m.agentId, { steps: steps.plan.steps.map(stepLine), commands: scripts.map((s) => ({ command: s.f, text: s.text })), reaches: [] }, m.abort.signal)
    if (no) {
      this.fail(k.id, no)
      return { text: `${no} Answer only: Not kept.`, isError: true }
    }
    const tmp = this.tmp(k.id)
    try {
      const at = Date.now()
      const got = await this.copies(k, tmp, m.abort.signal)
      if ('why' in got) {
        this.fail(k.id, got.why)
        return { text: `${got.why} Answer only: Not kept.`, isError: true }
      }
      // Somebody worked on the page and the source is the same: the steps have to come to the page as it is now.
      if (k.hand && k.reads.every((r) => got.from[r.id].print === k.from[r.id]?.print)) mended = false
      const now = k.made.map((rel) => ({ rel, at: path.join(k.cwd, rel) }))
      const lost = now.find((n) => !fs.existsSync(n.at))
      if (lost) return again([`${lost.rel} is not in the project any more.`])
      const p = await prove({ plan: steps.plan, dir: trial, inputs: got.inputs, now, tmp: path.join(tmp, 'try'), signal: m.abort.signal, reads: k.reads, unused: steps.unused, mended, cwd: k.cwd }, this.host.run, this.aside.do)
      if (!this.making.has(k.id)) return { text: 'The user stopped it. Answer only: Stopped.', isError: true }
      if (!p.ok) return again(p.wrong)
      fs.rmSync(this.dir(k.id), { recursive: true, force: true })
      fs.renameSync(trial, this.dir(k.id))
      Object.assign(k, { plan: p.plan, anchors: p.anchors, prints: this.printsOf(k.id) })
      if (p.unused.length < k.reads.length) k.reads = k.reads.filter((r) => !p.unused.includes(r.id))
      this.put(k, p.out, got.from, at)
      this.making.delete(k.id)
      this.set(k, { state: 'current', repairing: false, lookedAt: at }, true)
      this.watch(k)
      this.begin()
      // Something may have changed while the steps were being written.
      this.soon(k.id)
      return { text: `It repeats the result and follows a changed copy of the source, so it is kept up to date from now on. The app shows that to the user. Answer only: ${mended ? 'Repaired.' : 'Kept.'}` }
    } catch (e) {
      return again([(e as Error).message.split('\n')[0].slice(0, 300)])
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  }

  private printsOf(id: string): Record<string, string> {
    return Object.fromEntries(filesUnder(this.dir(id)).map((f) => [f, hashOf(path.join(this.dir(id), f))]))
  }
  private tmp(id: string): string {
    const t = path.join(this.root, id, `run-${uid('w')}`)
    fs.mkdirSync(t, { recursive: true })
    return t
  }

  /** Every source as it stands now, copied and looked at. */
  private async copies(k: Kept, tmp: string, signal: AbortSignal): Promise<{ inputs: Record<string, string>; from: Kept['from'] } | { why: string; away?: boolean }> {
    const inputs: Record<string, string> = {}
    const from: Kept['from'] = {}
    for (const s of k.reads) {
      const known = k.from[s.id]
      const to = path.join(tmp, 'source')
      const c = s.kind === 'address' ? await fetched(s, to, this.host.get, signal) : await this.aside.do('take', s, k.cwd, to, known?.print)
      if (!c.ok) return { why: c.why, away: c.away }
      inputs[s.id] = c.at
      from[s.id] = { print: c.print, look: known?.print === c.print ? known.look : 'look' in c && c.look ? (c.look as Look) : await this.aside.do('look', c.at) }
    }
    return { inputs, from }
  }

  /** The new results take the place of the old, each in one move. */
  private put(k: Kept, out: Taken[], from: Kept['from'], at: number): void {
    for (const rel of k.made) {
      const src = out.find((o) => flat(o.rel) === flat(rel))!.at
      const to = path.join(k.cwd, rel)
      if (hashOf(src) !== hashOf(to)) {
        fs.mkdirSync(path.dirname(to), { recursive: true })
        const beside = `${to}.${process.pid}.new`
        try {
          fs.copyFileSync(src, beside)
          fs.renameSync(beside, to)
        } catch (e) {
          fs.rmSync(beside, { force: true })
          if (['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code || '')) throw new Error(`${baseOf(rel)} is open in another program, so it could not be written. It is tried again every minute.`)
          throw e
        }
      }
      k.left[rel] = hashOf(to)
    }
    Object.assign(k, { from, asOf: at })
    delete k.why
    delete k.hand
  }

  // ───────────── staying true ─────────────

  private begin(): void {
    if (this.timer || !this.all.size) return
    // One after another, so that forty of them do not hold the window together.
    let n = 0
    for (const k of this.all.values()) if (k.plan) {
      this.watch(k)
      this.soon(k.id, 40 * n++)
    }
    for (const k of this.all.values()) for (const d of fs.readdirSync(path.join(this.root, k.id))) if (/^(?:run-|new$)/.test(d) && !this.making.has(k.id) && !this.busy.has(k.id)) fs.rmSync(path.join(this.root, k.id, d), { recursive: true, force: true })
    this.lookAway = Date.now()
    // The disk tells most changes at once; a network folder may not, and an address never does.
    this.timer = setInterval(() => {
      const away = Date.now() - this.lookAway >= this.waits.address
      if (away) this.lookAway = Date.now()
      for (const k of this.all.values()) if (k.plan && ((away && k.reads.some((r) => r.kind === 'address')) || this.moved(k))) this.soon(k.id, 0)
    }, this.waits.files)
    this.timer.unref()
  }

  private moved(k: Kept): boolean {
    return this.places(k).some((at) => this.stamps.get(`${k.id}/${at}`) !== stamp(at))
  }

  /** The files and folders on this computer it stands on: its sources, and the results, which somebody may change too. */
  private places(k: Kept): string[] {
    return [...k.reads.filter((r) => r.kind !== 'address').map((r) => r.at), ...k.made].map((p) => path.join(k.cwd, p))
  }

  private watch(k: Kept): void {
    this.blind(k.id)
    const list: fs.FSWatcher[] = []
    const folders = new Set(k.reads.filter((r) => r.kind === 'folder').map((r) => path.join(k.cwd, r.at)))
    for (const at of this.places(k)) {
      // A program that saves often puts a new file in the place of the old one: the folder sees both.
      const [dir, name] = folders.has(at) ? [at, ''] : [path.dirname(at), path.basename(at).toLowerCase()]
      try {
        const w = fs.watch(dir, { persistent: false }, (_e, f) => {
          if ((name && f && f.toString().toLowerCase() !== name) || this.busy.has(k.id) || this.stamps.get(`${k.id}/${at}`) === stamp(at)) return
          if (this.now.get(k.id)?.state === 'current') this.set(k, { state: 'looking' })
          this.soon(k.id)
        })
        w.on('error', () => w.close())
        list.push(w)
      } catch { /* the look every minute finds it */ }
    }
    this.eyes.set(k.id, list)
  }
  private blind(id: string): void {
    for (const w of this.eyes.get(id) || []) w.close()
    this.eyes.delete(id)
  }

  private soon(id: string, ms = this.waits.settle): void {
    clearTimeout(this.due.get(id))
    this.due.set(id, setTimeout(() => { this.due.delete(id); void this.look(id) }, ms))
  }

  /** Looks at the sources, and makes the page anew when they are not those it was made from. */
  async look(id: string): Promise<void> {
    const k = this.all.get(id)
    if (!k?.plan || this.making.has(id)) return
    if (this.busy.has(id)) {
      this.again.add(id)
      return
    }
    const abort = new AbortController()
    this.busy.set(id, abort)
    const tmp = this.tmp(id)
    let held = false
    const stop = (why: string, hand = false): void => {
      if (!this.all.has(id) || abort.signal.aborted) return
      const news = k.why !== why
      k.why = why
      if (hand) k.hand = true
      else delete k.hand
      this.set(k, { state: 'stopped' }, news)
      if (news) this.host.say?.(this.card(k))
    }
    try {
      for (const p of this.places(k)) this.stamps.set(`${id}/${p}`, stamp(p))
      if (!fs.existsSync(k.cwd)) return stop('The project’s folder is not there.')
      const at = Date.now()
      const got = await this.copies(k, tmp, abort.signal)
      if (abort.signal.aborted || !this.all.has(id)) return
      if ('why' in got) return stop(got.why)
      if (k.reads.some((r) => r.kind === 'address')) this.set(k, { lookedAt: at })
      const whole = k.made.every((m) => fs.existsSync(path.join(k.cwd, m)))
      const hand = whole && k.made.find((m) => hashOf(path.join(k.cwd, m)) !== k.left[m])
      const same = k.reads.every((r) => got.from[r.id].print === k.from[r.id]?.print)
      if (hand) return stop(same ? `${baseOf(hand)} was changed by hand or by the team since, so it is left as it is.` : `${k.reads.map(sourceWords).join(' or ')} changed, but ${baseOf(hand)} was changed by hand or by the team too, so it is left as it is.`, true)
      if (same && whole) {
        delete k.hand
        delete k.why
        return this.set(k, { state: 'current' }, true)
      }
      if (JSON.stringify(this.printsOf(id)) !== JSON.stringify(k.prints)) return stop('The saved steps are not the ones that were proven: a file was changed.')
      for (const r of k.reads) {
        const why = k.from[r.id] && odd(sourceWords(r), k.from[r.id].look, got.from[r.id].look)
        if (why) return stop(why)
      }
      this.set(k, { state: 'busy' })
      const full = await this.host.room?.(k.cwd)
      if (full) return stop(full)
      const r = await make({ plan: k.plan, dir: this.dir(id), inputs: got.inputs, work: path.join(tmp, 'work'), signal: abort.signal }, this.host.run)
      if (abort.signal.aborted || !this.all.has(id)) return
      if (!r.ok) return stop(r.why)
      const lacks = k.anchors.length ? await this.aside.do('lacks', k.anchors, got.inputs, r.out.map((x) => x.at)) : null
      if (abort.signal.aborted || !this.all.has(id)) return
      if (lacks) return stop(lacks)
      // Someone may have opened and saved it in the meantime.
      if (whole && k.made.some((m) => hashOf(path.join(k.cwd, m)) !== k.left[m])) return stop(`${baseOf(k.made[0])} was changed by hand or by the team since, so it is left as it is.`, true)
      this.put(k, r.out, Object.fromEntries(Object.entries(got.from).map(([s, f]) => [s, { ...f, look: carry(k.from[s]?.look, f.look) }])), at)
      for (const m of k.made) this.stamps.set(`${id}/${path.join(k.cwd, m)}`, stamp(path.join(k.cwd, m)))
      k.times++
      this.set(k, { state: 'current' }, true)
      this.host.remade?.(this.card(k))
    } catch (e) {
      const why = (e as Error).message.split('\n')[0].slice(0, 200)
      stop(/is open in another program/.test(why) ? why : `It could not be made anew: ${why}`)
      // Nobody will touch the source for it: the next look goes by itself.
      for (const p of this.places(k)) this.stamps.delete(`${id}/${p}`)
      held = true
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
      this.busy.delete(id)
      if (this.again.delete(id) || (!held && this.all.has(id) && this.moved(k))) this.soon(id)
    }
  }

  /** The person wants to know now. */
  check(id: string): void {
    if (this.all.has(id)) this.soon(id, 0)
  }

  remove(id: string): void {
    this.busy.get(id)?.abort()
    this.making.get(id)?.abort.abort()
    this.making.delete(id)
    clearTimeout(this.due.get(id))
    this.due.delete(id)
    this.blind(id)
    this.now.delete(id)
    if (!this.all.delete(id)) return
    fs.rmSync(path.join(this.root, id), { recursive: true, force: true })
    if (!this.all.size) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    this.host.changed(this.list())
  }

  dispose(): void {
    clearInterval(this.timer)
    for (const t of this.due.values()) clearTimeout(t)
    for (const a of this.busy.values()) a.abort()
    for (const m of this.making.values()) m.abort.abort()
    for (const id of [...this.eyes.keys()]) this.blind(id)
    this.aside.stop()
  }
}
