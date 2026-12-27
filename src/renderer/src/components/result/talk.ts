// Pointing and talking: one microphone that stays on while the person points at one thing after the other. What is said
// after a point belongs to it until the next one, however late its words come back from the speech model. Nothing here
// touches the window or the microphone: both are handed in, so scripts/checks/point10.ts plays it with a scripted voice.
import { MARK_LIMITS } from '@shared/preview'
import { joinDictation, readSpoken, tidySpeech } from '../chat/composer/voice-commands'
import { empty, renumber, type Pin } from './logic'

/** The microphone while it is on. Times are seconds on its own clock. */
export interface Mic<A> {
  /** This moment. */
  now(): number
  /** How much has come in: a little behind now. */
  heard(): number
  /** How long ago somebody last spoke. */
  quiet(): number
  spoke(from: number, to?: number): boolean
  /** For how many seconds, without the pauses between the words. */
  voiced(from: number, to?: number): number
  /** Where to part what was said around a moment, so that no word is cut in two. */
  part(at: number, back?: number, ahead?: number): number
  piece(from: number, to: number): A
  forget(before: number): void
  close(): void
}

export interface Ears<A> {
  open(on: { sound(): void; level(level: number): void; /** It was opened elsewhere, or pulled out. */ over(): void }): Promise<Mic<A>>
  read(piece: A): Promise<{ text: string; pause?: boolean }>
}

export interface Clock { now(): number; later(fn: () => void, ms: number): void }

export interface TalkState {
  mic: 'off' | 'opening' | 'on'
  /** The points that what is said now belongs to. */
  to: string[]
  /** Said before anything was pointed at: it waits for the first point. */
  first: string
  /** Something said is still being turned into words. */
  writing: boolean
  /** Why it does not listen, in one sentence. */
  trouble: string
}

/** A stretch of speech that belongs together. The last one is open while the microphone is on. */
interface Piece<A> {
  to: string[]
  from: number
  till: number | null
  sound: A | null
  /** Its words so far. */
  shown: string
  /** Its words, once they are final. */
  text: string | null
  pause: boolean
  /** The last reading while it was open: until when, and whether a word had just ended there. */
  peek: { till: number; whole: boolean; words: string | null } | null
  /** That reading had all of it: nothing was said after. */
  heard: boolean
  /** The thing it was about was taken away. */
  off: boolean
  /** Of its words, those that stood in the box of a point, and those the person has typed over since. */
  seen: Record<string, Seen>
  typed: Record<string, Seen>
}
export interface Seen { n: number; last: string }

/** Seconds. */
const AFTER = 0.4
const PAUSE = 1.1
/** The speech model hears 30 seconds at a time. */
const LONG = 22
const IDLE = 90
/** Milliseconds: words wait this long after a key press before they join what is being typed. */
const TYPING = 1_200
/** A computer that needs longer than this for a few words shows them when they are final, not while they are said. */
const SLOW = 3_500

/** Of less than this many seconds of speech the model makes up a sentence nobody said. */
const FEW = 0.7
/** Nobody says more words than this in so many seconds of speech: the rest is the model's own. */
const most = (seconds: number): number => 2 + 6 * seconds

export const IDLE_LINE = 'Nothing was said for a while, so the microphone is off.'

const plain = (w: string | undefined): string => (w || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const split = (s: string): string[] => s.split(/\s+/).filter(Boolean)
export const seenOf = (s: string): Seen => { const w = split(s); return { n: w.length, last: plain(w[w.length - 1]) } }

/** What is new in some words after those the person has already seen and corrected. */
export function newWords(words: string, seen: Seen | undefined): string {
  if (!seen?.n) return words
  const w = split(words)
  // The last word that was seen may stand a place earlier or later in the final words.
  for (const d of [0, -1, 1, -2, 2]) {
    const i = seen.n - 1 + d
    if (i >= 0 && w[i] !== undefined && plain(w[i]) === seen.last) return w.slice(i + 1).join(' ')
  }
  return w.slice(seen.n).join(' ')
}

/** Late words without those the person did not wait for and typed: the end of what stands there says about the same. */
export function notTyped(text: string, late: string): string {
  const have = split(text)
  const w = split(late)
  for (let k = Math.min(have.length, w.length); k > 0; k--) {
    const alike = have.slice(-k).filter((x, i) => plain(x) && plain(x) === plain(w[i])).length
    if (alike * 2 >= k) return w.slice(k).join(' ')
  }
  return late
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x))
const cap = (s: string): string => (s.length > MARK_LIMITS.text ? s.slice(0, MARK_LIMITS.text).trimEnd() : s)

export class Talk<A> {
  state: TalkState = { mic: 'off', to: [], first: '', writing: false, trouble: '' }
  private watchers = new Set<() => void>()
  private round = 0
  private mic: Mic<A> | null = null
  private pieces: Piece<A>[] = []
  private open: Piece<A> | null = null
  /** Points made whose words begin a moment later: where to part them is known once that moment has been heard. */
  private turns: { at: number; to: string[] }[] = []
  /** The words now belong to this. */
  private to: string[] = []
  private first = ''
  private mine = new Set<string>()
  private used = 0
  private reading = false
  private read = { at: 0, took: 0, upTo: 0 }
  private keys = new Map<string, number>()
  private hurry = false
  private waiting: (() => void)[] = []

  constructor(private how: {
    ears: Ears<A>
    clock: Clock
    /** The pins of its chat. They outlive the view, so the last words find their place after it is left. */
    pins(change: (pins: Pin[]) => Pin[]): void
    /** The points whose box is open: those stay, also without a word. */
    held(): string[]
    commands(): boolean
    /** "Send it", where spoken commands are on. */
    send(): void
    /** For somebody who does not see it. */
    say(words: string): void
    level?(level: number): void
  }) {}

  watch = (cb: () => void): (() => void) => {
    this.watchers.add(cb)
    return () => { this.watchers.delete(cb) }
  }
  now = (): TalkState => this.state

  private put(next: Partial<TalkState>): void {
    const s = { ...this.state, ...next }
    if ((Object.keys(s) as (keyof TalkState)[]).every((k) => (k === 'to' ? same(s.to, this.state.to) : s[k] === this.state[k]))) return
    this.state = s
    for (const cb of [...this.watchers]) cb()
  }

  /** The microphone goes on. `to`: what is open already is what it is about. */
  async start(to: string[] = []): Promise<void> {
    if (this.state.mic !== 'off') return
    const round = ++this.round
    this.to = [...to]
    for (const id of to) this.mine.add(id)
    this.put({ mic: 'opening', trouble: '', to: this.to })
    if (to.length) this.giveFirst(to)
    let mic: Mic<A>
    try {
      mic = await this.how.ears.open({
        sound: () => { if (round === this.round && this.mic) this.sound() },
        level: (l) => { if (round === this.round) this.how.level?.(l) },
        over: () => { if (round === this.round) void this.stop() },
      })
    } catch (e) {
      if (round === this.round) this.put({ mic: 'off', trouble: (e as Error)?.message || 'The microphone could not be opened.' })
      return
    }
    // Left again before it was open.
    if (round !== this.round) return mic.close()
    this.mic = mic
    this.used = 0
    this.read = { at: 0, took: 0, upTo: 0 }
    this.begin(0, this.to)
    this.put({ mic: 'on' })
    this.how.say('Listening. Point at something and say what should change. Escape stops.')
  }

  /** This moment on the microphone's clock: taken when the hand goes down, handed to point() once it is known what is there. */
  moment(): number {
    return this.mic?.now() ?? 0
  }

  /** From this moment on, what is said is about these. */
  point(ids: string[], at = this.moment()): void {
    if (!ids.length) return
    const was = this.to
    this.to = [...ids]
    for (const id of ids) this.mine.add(id)
    this.used = Math.max(this.used, at)
    this.put({ to: this.to, trouble: '' })
    // What was said before the first point belongs to it.
    if (!was.length) {
      for (const p of this.pieces) if (!p.to.length) p.to = [...ids]
      for (const t of this.turns) if (!t.to.length) t.to = [...ids]
      this.giveFirst(ids)
      return this.flush()
    }
    if (same(was, ids)) return
    // One more picked with Shift: what is being said is about all of them.
    if (was.every((x) => ids.includes(x))) {
      for (const p of [...this.pieces, ...this.turns]) if (p.to.some((x) => was.includes(x))) p.to = [...new Set([...p.to, ...ids])]
      return this.flush()
    }
    if (!this.mic) return
    // Finding out what is there can take a moment, and a pause may have closed the stretch meanwhile.
    for (const p of this.pieces) if (p !== this.open && p.text === null && p.from >= at - 0.1) p.to = [...ids]
    this.turns.push({ at, to: this.to })
    this.show()
  }

  /** It listens, or something said is not at its place yet. */
  busy(): boolean {
    return this.state.mic !== 'off' || this.pieces.length > 0
  }

  /** Words may still come for this point. */
  awaits(id: string): boolean {
    return this.turns.some((t) => t.to.includes(id)) || this.pieces.some((p) => !p.off && p.to.includes(id))
  }

  /** The person typed in the box of these: what stood there is theirs now, and late words do not bring it back. */
  typed(ids: string[]): void {
    for (const id of ids) {
      this.keys.set(id, this.how.clock.now())
      for (const p of this.pieces) if (p.seen[id]) p.typed[id] = p.seen[id]
    }
    this.how.clock.later(() => this.flush(), TYPING + 30)
    this.show()
  }

  /** These were taken away, and what was said about them goes with them. */
  drop(ids: string[]): void {
    const left = (to: string[]): string[] => to.filter((x) => !ids.includes(x))
    for (const p of this.pieces) {
      if (!p.to.some((x) => ids.includes(x))) continue
      p.to = left(p.to)
      if (p.to.length) continue
      p.off = true
      if (p.till !== null) p.text ??= ''
    }
    for (const t of this.turns) t.to = left(t.to)
    this.to = left(this.to)
    if (this.open?.off && this.mic) {
      this.pieces = this.pieces.filter((p) => p !== this.open)
      this.begin(this.mic.heard(), this.to)
    }
    this.put({ to: this.to })
    this.flush()
  }

  /** The words that waited for a first point are not wanted. */
  forgetFirst(): void {
    this.first = ''
    this.pieces = this.pieces.filter((p) => p.to.length)
    if (this.mic && !this.open?.to.length) this.begin(this.mic.heard(), [])
    this.flush()
  }

  hush(): void {
    this.put({ trouble: '' })
  }

  /** Something kept it from listening. */
  trouble(line: string): void {
    this.put({ trouble: line })
  }

  /** The microphone goes off now. What was said until here is still written down. */
  stop(): Promise<void> {
    this.round++
    const mic = this.mic
    this.put({ mic: 'off' })
    if (mic) {
      mic.close()
      for (const t of this.turns.splice(0)) this.cut(t)
      this.close(mic.heard(), this.to)
      // Nothing comes after it.
      this.pieces = this.pieces.filter((p) => p !== this.open)
      this.open = null
      this.mic = null
      this.how.level?.(0)
      this.how.say('Stopped listening.')
    }
    this.flush()
    return this.settled()
  }

  /** The microphone goes off, and this is over when the last word is at its place: before all of it is sent. */
  async finish(): Promise<void> {
    this.hurry = true
    try { await this.stop() } finally { this.hurry = false }
  }

  private settled(): Promise<void> {
    return this.pieces.length ? new Promise((r) => this.waiting.push(r)) : Promise.resolve()
  }

  // ───────────── while it listens ─────────────

  private sound(): void {
    const m = this.mic!
    const t = m.heard()
    while (this.turns.length && t >= this.turns[0].at + AFTER) this.cut(this.turns.shift()!)
    const p = this.open
    if (!p || !this.mic || this.turns.length) return
    if (m.spoke(p.from)) {
      this.used = t
      if (m.quiet() >= PAUSE) this.close(t - m.quiet() + 0.35, p.to)
      else if (t - p.from > LONG) this.close(Math.max(p.from + 1, m.part(t - 3, 4, 2.5)), p.to)
      else this.peek(p)
    } else if (t - p.from > 3) {
      p.from = t - 1
      m.forget(p.from)
    }
    if (t - this.used > IDLE) {
      void this.stop()
      this.put({ trouble: IDLE_LINE })
    }
  }

  private begin(at: number, to: string[]): void {
    this.open = { to: [...to], from: at, till: null, sound: null, shown: '', text: null, pause: false, peek: null, heard: false, off: false, seen: {}, typed: {} }
    this.pieces.push(this.open)
  }

  private cut(turn: { at: number; to: string[] }): void {
    const from = this.open!.from
    this.close(Math.max(from, Math.min(this.mic!.heard(), this.mic!.part(turn.at))), turn.to)
  }

  private close(at: number, next: string[]): void {
    const p = this.open!
    const m = this.mic!
    p.till = at
    if (!m.spoke(p.from, at)) p.text = ''
    else {
      p.sound = m.piece(p.from, at)
      // Nothing was said after the last reading: that is all of it, and the model need not read it twice.
      p.heard = !!p.peek?.whole && p.peek.till <= at && !m.spoke(p.peek.till, at)
      if (p.heard && p.peek!.words !== null) p.text = p.peek!.words
    }
    m.forget(at)
    this.begin(at, next)
    this.read.upTo = at
    void this.work()
    this.flush()
  }

  /** The words so far of what is being said, while the speech model has nothing better to do. */
  private peek(p: Piece<A>): void {
    const m = this.mic!
    const t = m.heard()
    const now = this.how.clock.now()
    if (this.reading || this.read.took > SLOW || now - this.read.at < Math.max(450, this.read.took * 0.6)) return
    const spoken = m.voiced(p.from, t)
    if (spoken < FEW || !m.spoke(Math.max(p.from, this.read.upTo))) return
    this.reading = true
    this.read.upTo = t
    const peek: Piece<A>['peek'] = (p.peek = { till: t, whole: m.quiet() >= 0.2, words: null })
    void this.how.ears.read(m.piece(p.from, t)).then((r) => {
      this.read.took = this.how.clock.now() - now
      const words = tidySpeech(r.text)
      if (split(words).length > most(spoken)) { peek.whole = p.heard = false; return }
      peek.words = words
      p.pause = !!r.pause
      if (p.off || p.text !== null) return
      // Parted since, before the end of what was read: some of these words belong to the next point.
      if ((p.till === null || p.till >= t - 0.05) && !this.turns.some((x) => x.at < t)) p.shown = words
      if (p.heard) p.text = words
    }, () => { this.read.took = SLOW + 1; p.heard = false }).then(() => {
      this.read.at = this.how.clock.now()
      this.reading = false
      this.flush()
      void this.work()
    })
  }

  private async work(): Promise<void> {
    if (this.reading) return
    for (;;) {
      const p = this.pieces.find((x) => x.text === null && x.till !== null)
      if (!p) return
      this.reading = true
      const at = this.how.clock.now()
      try {
        const r = await this.how.ears.read(p.sound!)
        p.pause = !!r.pause
        p.text = tidySpeech(r.text)
      } catch (e) {
        // What could be seen stays, and it says why there is no more.
        p.text = p.shown
        if (this.state.mic !== 'off') void this.stop()
        this.put({ trouble: (e as Error)?.message || '' })
      }
      p.sound = null
      this.read = { ...this.read, at: this.how.clock.now(), took: this.how.clock.now() - at }
      this.reading = false
      this.flush()
    }
  }

  // ───────────── words to their places ─────────────

  private typing(id: string): boolean {
    return !this.hurry && this.how.clock.now() - (this.keys.get(id) ?? -Infinity) < TYPING
  }

  /** What is final joins the words of its point, in the order it was said. */
  private flush(): void {
    let act: 'send' | 'stop' | null = null
    while (this.pieces.length && this.pieces[0].text !== null && !this.pieces[0].to.some((id) => this.typing(id))) {
      const p = this.pieces.shift()!
      if (p.off || !p.text) continue
      const h = readSpoken(p.text, this.how.commands(), { pause: p.pause })
      const mine = h.command === 'send' || h.command === 'stop'
      const words = mine ? h.text : p.text
      if (words && p.to.length) this.give(p.to, (id, text) => (p.typed[id] ? notTyped(text, newWords(words, p.typed[id])) : words))
      else if (words) this.first = cap(joinDictation(this.first, words))
      // Only the last thing said, and only while it listens: a word from before the next point sends nothing.
      if (mine && this.state.mic === 'on' && same(p.to, this.to) && !this.turns.length) act = h.command as 'send' | 'stop'
    }
    this.show()
    this.tidy()
    if (!this.pieces.length) for (const r of this.waiting.splice(0)) r()
    if (act === 'stop') void this.stop()
    else if (act === 'send') this.how.send()
  }

  private give(ids: string[], words: (id: string, text: string) => string): void {
    const told: string[] = []
    this.how.pins((pins) => {
      let any = false
      const next = pins.map((p) => {
        const add = ids.includes(p.id) && p.state === 'draft' ? words(p.id, p.text) : ''
        if (!add) return p
        any = true
        told.push(`Change ${p.n}: ${add}`)
        return { ...p, text: cap(joinDictation(p.text, add)), spoken: true }
      })
      return any ? next : pins
    })
    if (told.length) this.how.say(told[0])
  }

  private giveFirst(ids: string[]): void {
    const words = this.first
    this.first = ''
    if (words) this.give(ids, () => words)
    this.put({ first: '' })
  }

  /** What is being said stands at its point while it is said, after the words that are there for good. */
  private show(): void {
    const live = new Map<string, { hearing: string; due: boolean }>()
    let first = this.first
    let writing = false
    const texts = new Map<string, string>()
    if (this.pieces.some((p) => Object.keys(p.typed).length)) this.how.pins((pins) => { for (const p of pins) texts.set(p.id, p.text); return pins })
    for (const p of this.pieces) {
      if (p.off) continue
      const words = p.text ?? p.shown
      const due = p.text === null && (p.till !== null || !!this.mic?.spoke(p.from))
      if (p.till !== null && p.text === null) writing = true
      if (!p.to.length) first = joinDictation(first, words)
      for (const id of p.to) {
        const l = live.get(id) || { hearing: '', due: false }
        live.set(id, l)
        l.due ||= due
        if (this.typing(id)) continue
        l.hearing = joinDictation(l.hearing, p.typed[id] ? notTyped(texts.get(id) || '', newWords(words, p.typed[id])) : words)
        if (words) p.seen[id] = seenOf(words)
      }
    }
    this.how.pins((pins) => {
      let any = false
      const next = pins.map((p) => {
        if (!this.mine.has(p.id) || p.state !== 'draft') return p
        const l = live.get(p.id)
        const hearing = l?.hearing || undefined
        const due = l?.due || undefined
        if (p.hearing === hearing && p.due === due) return p
        any = true
        const { hearing: _h, due: _d, ...rest } = p
        return { ...rest, ...(hearing ? { hearing, spoken: true } : {}), ...(due ? { due } : {}) }
      })
      return any ? next : pins
    })
    this.put({ first, writing })
  }

  /** A point that nothing was said about goes by itself, as it does when nothing is typed. */
  private tidy(): void {
    const stay = new Set([...this.how.held(), ...(this.mic ? this.to : []), ...this.turns.flatMap((t) => t.to), ...this.pieces.flatMap((p) => p.to)])
    this.how.pins((pins) => {
      const next = pins.filter((p) => !this.mine.has(p.id) || p.state !== 'draft' || stay.has(p.id) || !empty(p))
      return next.length === pins.length ? pins : renumber(next)
    })
  }
}
