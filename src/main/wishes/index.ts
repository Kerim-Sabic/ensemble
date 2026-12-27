// "Nothing of your plan expires" (10.0): keeps the person's list of wishes, and does them one after the other with what
// would run out unused (the rules are in src/shared/wishes.ts). The app has one loop that looks whether the person is
// here; this looks with it and has no timer of its own. While it is off, or the list is empty, a look ends at once.
//
// Everything is written down before it is done, so whatever ends the app in the middle, the next look finds where it was.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  LONGEST_WISH, MOST_WISHES, NO_ROOM, doneLine, nextOf, notNow, roomOf, wishTitle, type Room, type Seat, type Wish, type WishApi, type WishesView, type World,
} from '@shared/wishes'
import { readJson, uid, writeJson } from '../util'

const MIN = 60_000
/** An account is read anew at most this often while nothing goes on, and this often while a wish is at work. Neither costs anything. */
const READ = { idle: 10 * MIN, busy: 3 * MIN }
/** Taken and thrown ones are remembered this long, for "it was in the list". */
const KEEP = 30 * 24 * 60 * MIN
/** A wish that could not be begun so often waits for the person. */
const TRIES = 3

/** What the chat of a wish stands at. `resting`: put aside by this list. `theirs`: the person has it now. */
export type Stands = 'working' | 'resting' | 'theirs' | 'ready' | 'taken' | 'stopped' | 'gone' | { needs: string }

export interface WishHost {
  dataDir: string
  now(): number
  world(going?: Wish): Omit<World, 'on'>
  seats(but?: string): Seat[]
  /** Reads what an account has left. Costs none of it. */
  read(id: string): Promise<void>
  /** Where it is worked on: a copy of its own, or a folder of its own. Words: it waits, and for what. */
  place(w: Wish, save: () => boolean): Promise<string | null>
  /** Its chat begins, or goes on where it was put aside. False: that could not be done. */
  work(w: Wish, account: string, save: () => boolean): Promise<boolean>
  hold(w: Wish, why: string): Promise<void>
  stands(w: Wish): Stands
  /** The last reply in a chat, for a wish that is said in it. */
  lastSaid(chatId: string): Wish['from']
  /** The chat made for it, when the app ended before that was written here. */
  chatOf(id: string): string | undefined
  result(w: Wish): Promise<{ files?: number; says?: string }>
  take(w: Wish): Promise<string | null>
  throwAway(w: Wish): Promise<string | null>
  changed(): void
}

/** The home folder or a whole drive is where a chat stands when no project was chosen. Nothing can be copied from there. */
const noProject = (at: string): boolean => [path.resolve(os.homedir()), path.parse(at).root].some((x) => path.relative(x, at) === '')

interface Saved { v: 1; on: boolean; wishes: Wish[] }

export class Wishes implements WishApi {
  private saved: Saved
  private looking?: Promise<void>
  private readAt = new Map<string, number>()
  /** Wishes being taken or thrown away right now. */
  private deciding = new Set<string>()
  private closed = false

  constructor(private host: WishHost) {
    const s = readJson<Partial<Saved> | null>(this.file, null)
    this.saved = { v: 1, on: s?.on === true, wishes: Array.isArray(s?.wishes) ? s.wishes.filter((w) => w && typeof w.id === 'string' && typeof w.text === 'string') : [] }
    // Whatever was at work when the app ended is put aside: it goes on when there is room again.
    for (const w of this.saved.wishes) {
      if (!w.chatId) w.chatId = this.host.chatOf(w.id)
      if (w.state === 'working' && !w.theirs) Object.assign(w, w.chatId ? { state: 'held', why: 'Ensemble was closed.' } : { state: 'waiting' })
    }
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'wishes.json')
  }

  /** False: it is not on disk, so nothing may be begun that relies on it. */
  private save(): boolean {
    const now = this.host.now()
    this.saved.wishes = this.saved.wishes.filter((w) => (w.state !== 'taken' && w.state !== 'thrown') || now - (w.endedAt || w.at) < KEEP)
    const ok = writeJson(this.file, this.saved)
    this.host.changed()
    return ok
  }

  private find(id: string): Wish | undefined {
    return this.saved.wishes.find((w) => w.id === id)
  }

  list(): readonly Wish[] {
    return this.saved.wishes
  }

  // ───────────── the window ─────────────

  async wishes(): Promise<WishesView> {
    const now = this.host.now()
    const shown = this.saved.wishes.filter((w) => w.state !== 'taken' && w.state !== 'thrown')
    return {
      on: this.saved.on,
      wishes: shown.map(({ id, text, cwd, at, state, why, chatId, files, says, endedAt, copy }) => ({ id, text, title: wishTitle(text), cwd, at, state, why, chatId, files, says, endedAt, ...(!cwd || copy?.plain ? { bin: true as const } : {}) })),
      line: doneLine(shown, now),
    }
  }

  async addWish(input: { text: string; cwd: string | null; chatId?: string }): Promise<{ ok: true; id: string } | { ok: false; why: string }> {
    const text = typeof input?.text === 'string' ? input.text.trim() : ''
    if (!text) return { ok: false, why: 'Write what you wish for first.' }
    // Read as a command it would start a loop or change the chat with nobody here.
    if (/^\/[a-z-]+(?:\s|$)/i.test(text)) return { ok: false, why: 'A command cannot wait on the list. Say it in your own words.' }
    if (text.length > LONGEST_WISH) return { ok: false, why: 'This is too long for the list. Put the long part in a file.' }
    if (this.saved.wishes.filter((w) => w.state === 'waiting').length >= MOST_WISHES) return { ok: false, why: `There are ${MOST_WISHES} wishes on the list. Take one off first.` }
    // Said in the chat of another wish: that one's project, not its copy.
    const inside = input.chatId ? this.saved.wishes.find((x) => x.chatId === input.chatId && x.state !== 'taken' && x.state !== 'thrown') : undefined
    const at = inside ? inside.cwd : typeof input.cwd === 'string' && input.cwd ? path.resolve(input.cwd) : null
    const cwd = at && !noProject(at) ? at : null
    const from = typeof input.chatId === 'string' ? this.host.lastSaid(input.chatId) : undefined
    const w: Wish = { id: uid('w'), text, cwd, at: this.host.now(), state: 'waiting', ...(from ? { from } : {}) }
    this.saved.wishes.push(w)
    if (this.save()) return { ok: true, id: w.id }
    this.saved.wishes = this.saved.wishes.filter((x) => x !== w)
    return { ok: false, why: 'The list could not be saved. Is the drive full?' }
  }

  async removeWish(id: string): Promise<void> {
    const w = this.find(id)
    if (!w || w.state !== 'waiting') return
    // A copy that was made for it already, and never worked in.
    if (w.copy) return void (await this.throwWish(id))
    this.saved.wishes = this.saved.wishes.filter((x) => x !== w)
    this.save()
  }

  async wishesOn(on: boolean): Promise<void> {
    this.saved.on = on === true
    this.save()
    // Switched off: what is at work is put aside now, not at the next look.
    if (!this.saved.on) await this.see()
  }

  takeWish(id: string): Promise<{ ok: true } | { ok: false; why: string }> {
    return this.decide(id, 'taken', (w) => (w.state === 'done' || w.state === 'stuck' ? this.host.take(w) : Promise.resolve('It is not finished yet.')))
  }

  throwWish(id: string): Promise<{ ok: true } | { ok: false; why: string }> {
    return this.decide(id, 'thrown', (w) => this.host.throwAway(w))
  }

  private async decide(id: string, to: 'taken' | 'thrown', does: (w: Wish) => Promise<string | null>): Promise<{ ok: true } | { ok: false; why: string }> {
    const w = this.find(id)
    if (!w || w.state === 'taken' || w.state === 'thrown') return { ok: false, why: 'This wish is not on the list any more.' }
    if (this.deciding.has(id)) return { ok: false, why: 'One moment, this is being done already.' }
    this.deciding.add(id)
    try {
      // A look that is just beginning or putting aside this very wish comes to its end first.
      await this.looking
      const no = await does(w)
      if (no) return { ok: false, why: no }
      w.state = to
      w.endedAt = this.host.now()
      delete w.why
      this.save()
      return { ok: true }
    } catch (e) {
      console.error('[wishes]', (e as Error).message)
      return { ok: false, why: `That did not work: ${(e as Error).message}` }
    } finally {
      this.deciding.delete(id)
    }
  }

  // ───────────── the look ─────────────

  /** The one at work with the app's own allowance: never more than one. */
  going(): Wish | undefined {
    return this.saved.wishes.find((w) => w.state === 'working' && !w.theirs)
  }

  see(): Promise<void> {
    if (this.closed) return Promise.resolve()
    if (!this.saved.wishes.some((w) => w.state === 'working' || w.state === 'stuck' || (w.state === 'done' && w.chatId) || (this.saved.on && (w.state === 'waiting' || w.state === 'held')))) return Promise.resolve()
    return (this.looking ??= this.look()
      .catch((e) => console.error('[wishes]', (e as Error).message))
      .finally(() => { this.looking = undefined }))
  }

  private why(going?: Wish): string | null {
    return notNow({ on: this.saved.on, ...this.host.world(going), ...(this.closed ? { closing: true } : {}) })
  }

  private async look(): Promise<void> {
    for (const w of this.saved.wishes) await this.follow(w)
    const all = this.saved.wishes.filter((w) => w.state === 'working' && !w.theirs)
    for (const w of all) {
      const why = this.why(w) ?? (w === all[0] ? await this.short(w) : 'Another wish is being worked on.')
      if (why) await this.putAside(w, why)
    }
    if (all.length) return
    if (this.why()) return
    await this.begin()
  }

  /** What became of a wish that has a chat: its end, a stop, or that the person went on with it themselves. */
  private async follow(w: Wish): Promise<void> {
    if (!w.chatId || this.deciding.has(w.id) || w.state === 'waiting' || w.state === 'taken' || w.state === 'thrown') return
    const s = this.host.stands(w)
    const was = `${w.state} ${w.theirs} ${w.why}`
    if (s === 'ready') {
      if (w.state === 'done') return
      const got = await this.host.result(w)
      Object.assign(w, { state: 'done', endedAt: this.host.now(), ...got })
      delete w.why
    } else if (s === 'taken') {
      w.state = 'taken'
      w.endedAt = this.host.now()
    } else if (s === 'gone') {
      Object.assign(w, { state: 'stuck', why: 'Its chat was deleted.' })
    } else if (s === 'stopped') {
      if (w.state !== 'done') Object.assign(w, { state: 'stuck', why: 'It was stopped.' })
    } else if (s === 'theirs') {
      Object.assign(w, { state: 'working', theirs: true })
      delete w.why
    } else if (typeof s === 'object') {
      Object.assign(w, { state: 'stuck', why: s.needs })
    } else if (s === 'working' && w.state === 'stuck' && !w.theirs) {
      // What it waited for came by itself: watched like any other from now on.
      w.state = 'working'
      delete w.why
    } else if (s === 'working' && w.state === 'held') {
      await this.host.hold(w, w.why || '')
    } else if (s === 'resting' && w.state === 'working') {
      // Written down there and not here: the app ended in between.
      w.state = 'held'
    }
    if (`${w.state} ${w.theirs} ${w.why}` !== was) this.save()
  }

  private seat(w: Wish): Seat | undefined {
    return this.host.seats(w.chatId).find((s) => s.id === w.account)
  }

  /** Why the account it uses has nothing more for it. Looked at with a reading that is minutes old at most. */
  private async short(w: Wish): Promise<string | null> {
    const seat = this.seat(w)
    if (!seat) return NO_ROOM['not-ready']
    await this.reread(seat, READ.busy)
    const room = roomOf(this.seat(w) ?? seat, this.host.now(), true)
    if (typeof room !== 'string') {
      // It goes on with the next model down once this is written, and a program is started for that.
      if (room.below && !w.below) return 'What is left of the strongest model is kept for you.'
      // It refills at another time than was thought: that is when this would have run out.
      if (Math.abs((w.refill || 0) - room.refill) > MIN) { w.refill = room.refill; this.save() }
      return null
    }
    return NO_ROOM[room]
  }

  private async putAside(w: Wish, why: string): Promise<void> {
    Object.assign(w, { state: 'held', why })
    this.save()
    await this.host.hold(w, why)
  }

  private async reread(s: Seat, every: number): Promise<boolean> {
    const now = this.host.now()
    if (s.usage && now - s.usage.updatedAt < every && (s.usage.weekly?.resetsAt || 0) > now) return true
    if (now - (this.readAt.get(s.id) ?? -Infinity) < every) return false
    this.readAt.set(s.id, now)
    await this.host.read(s.id).catch(() => undefined)
    return true
  }

  /** The account with the most to lose; one it began with goes on with it when it can. */
  private async room(w: Wish): Promise<Room | null> {
    const now = this.host.now()
    // Asked again only where the answer could be yes: an account in the last day of its week, or not read for long.
    for (const s of this.host.seats(w.chatId)) if (roomOf(s, now) === 'unread') await this.reread(s, READ.idle)
    const rooms = this.host.seats(w.chatId).map((s) => ({ s, r: roomOf(s, this.host.now()) })).filter((x): x is { s: Seat; r: Room } => typeof x.r !== 'string').sort((a, b) => b.r.spare - a.r.spare || a.r.refill - b.r.refill)
    const best = rooms.find((x) => x.r.id === w.account) ?? rooms[0]
    if (!best) return null
    await this.reread(best.s, READ.busy)
    const again = this.host.seats(w.chatId).find((s) => s.id === best.s.id)
    const r = again && roomOf(again, this.host.now())
    return r && typeof r !== 'string' ? r : null
  }

  private async begin(): Promise<void> {
    const passed = new Set<string>()
    for (;;) {
      const w = nextOf(this.saved.wishes, (x) => !passed.has(x.id) && !this.deciding.has(x.id))
      if (!w) return
      const room = await this.room(w)
      if (!room) return
      if (!w.chatId) {
        const wait = await this.host.place(w, () => this.save())
        if (wait) {
          if (w.why !== wait) { w.why = wait; this.save() }
          passed.add(w.id)
          continue
        }
      }
      // Making room and a copy takes a while: they may be back.
      if (this.why() || this.deciding.has(w.id)) return
      const { state, why } = w
      Object.assign(w, { state: 'working', account: room.id, refill: room.refill, startedAt: w.startedAt ?? this.host.now() })
      if (room.below) w.below = true
      else delete w.below
      delete w.why
      if (!this.save()) return void Object.assign(w, { state, why })
      const ok = await this.host.work(w, room.id, () => this.save()).catch((e) => { console.error('[wishes]', (e as Error).message); return false })
      if (ok) return
      w.tries = (w.tries || 0) + 1
      Object.assign(w, w.tries >= TRIES ? { state: 'stuck', why: 'It could not be begun. Open its chat to see why.' } : { state: w.chatId ? 'held' : 'waiting', why: 'It could not be begun, and is tried again.' })
      this.save()
      return
    }
  }

  /** The app closes. What is at work is ended with everything else, and found as put aside at the next start. */
  dispose(): void {
    this.closed = true
  }

  /** Whether there is a list at all, without reading more than the file's name: nothing is loaded for somebody without one. */
  static any(dataDir: string): boolean {
    return fs.existsSync(path.join(dataDir, 'wishes.json'))
  }
}

