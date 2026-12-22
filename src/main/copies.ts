import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  cleanDays, CLEAN_DAYS_DEFAULT, HELD_DAYS, sizeWords, type CopiesOffer, type CopiesResult, type CopiesView, type DropResult, type HeldFiles, type RemovedCopy, type WorkCopy,
} from '@shared/work-copies'
import type { TaskWorktree } from '@shared/types'
import { finish, git, keyOf, there } from './copy-base'
import { clearPlace, dropHeld, holdingOf, recoverStep, strays, unpin } from './set-aside'
import { readJson, uid, writeJson } from './util'
import {
  bringBack, breathe, claimOn, decide, discardCopy, inspect, look, lossOf, Needs, pathsOf, removeCopy, repositories, warmKeys,
  type Asker, type Back, type Gone, type Journal, type Known, type Loss, type Removal, type RemoveHooks,
} from './worktree-clean'
import { MIN_FREE_GB, WARN_FREE_GB } from './worktrees'

// Old work copies, looked after: what is there and why each one stays, the clean-up (by itself once a day, once the
// person has agreed to it, or from Settings), the list of what went, each of which can come back, and the 30 days for
// which everything git does not have is set aside. The rules are in worktree-clean.ts, the moving in set-aside.ts. Every
// removal, whoever asked for it, goes through here, one at a time.

const MINUTE = 60_000
const DAY = 86_400_000
/** After the app starts: long enough for chats to open and interrupted work to be picked up. */
const FIRST_MS = 8 * MINUTE
/** With little room on the drive the next look comes after this long instead of a day. The rules stay the same. */
const LOW_DISK_MS = 60 * MINUTE
const HISTORY_KEPT = 1000
/** Only this much of the time the computer was off is counted at once: the clock is the only witness of it. */
const OFF_MS = DAY

export interface CopiesHost {
  dataDir: string
  /** The scripted team: never cleans up by itself, and only looks at its own throwaway projects. */
  demo: boolean
  /** Reads what `known` and `folders` need into memory, a little at a time. */
  load?(): Promise<void>
  /** Every folder that may be in a repository: the chats' folders and the projects of tasks. */
  folders(): string[]
  /** The records as they are this moment. Never waits. */
  known(): Omit<Known, 'days' | 'now'>
  /** Setting: 7, 14 or 30 once agreed to; null for never; undefined while nothing was chosen. */
  days(): unknown
  /** Somebody is working, in any chat. */
  busy(): boolean
  changed(): void
  toast(level: 'info' | 'warn', text: string): void
  /** The task's own record follows what happened to its folder. */
  onRemoved(r: RemovedCopy): void
  onBack(r: RemovedCopy, at: string): void
}

interface Saved {
  v: 2
  lastRun?: number
  lastLook?: number
  /** The one-time notice was answered or put away. */
  offered?: boolean
  journals: Journal[]
  /** The clock and the time since the computer started, when time was last counted. */
  clock?: { wall: number; up: number; gift: number }
  history: RemovedCopy[]
}

const isJournal = (j: unknown): j is Journal => !!j && typeof (j as Journal).path === 'string' && typeof (j as Journal).held === 'string' && typeof (j as Journal).key === 'string'

/** Set aside, or discarded with its commit still marked, and the 30 days are not over. */
const running = (r: RemovedCopy): boolean => !r.endedAt && (!!(r.held && !r.held.goneAt) || !!r.discarded) && !!r.key
const needs30 = (r: RemovedCopy): number => HELD_DAYS * DAY + (r.trusted || 0) - (r.aged || 0)

async function freeOn(root: string): Promise<number | null> {
  return fsp.statfs(root).then((s) => Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10, () => null)
}

export class WorkCopies {
  private saved: Saved
  private copies: WorkCopy[] = []
  private sizes = new Map<string, { bytes: number; later: number | null }>()
  private scanning: CopiesView['scanning'] = null
  private scan?: Promise<void>
  private run?: Promise<CopiesResult>
  private last: Promise<unknown> = Promise.resolve()
  private scannedAt: number | null = null
  private open: string[] = []
  /** Why each one that was cut off is not put right yet. */
  private stuck = new Map<string, string>()
  private trouble?: string
  private free: number | null = null
  private timer?: ReturnType<typeof setTimeout>
  private closed = false
  private told = 0
  /** Tests stand between two steps here. */
  between?: RemoveHooks['between']
  now = (): number => Date.now()
  /** Milliseconds since the computer started. Nobody sets this one. */
  up = (): number => os.uptime() * 1000
  private readonly owner: string

  constructor(private readonly host: CopiesHost) {
    this.owner = createHash('sha256').update(finish(path.resolve(host.dataDir))).digest('hex').slice(0, 12)
    const raw = readJson<Partial<Saved>>(this.file, {} as Partial<Saved>)
    this.saved = {
      v: 2, lastRun: typeof raw.lastRun === 'number' ? raw.lastRun : undefined, lastLook: typeof raw.lastLook === 'number' ? raw.lastLook : undefined, offered: raw.offered === true || undefined,
      journals: (Array.isArray(raw.journals) ? raw.journals : []).filter(isJournal),
      clock: raw.clock && [raw.clock.wall, raw.clock.up, raw.clock.gift].every((x) => Number.isFinite(x)) ? raw.clock : undefined,
      history: Array.isArray(raw.history) ? raw.history.filter((r) => r && typeof r.path === 'string' && typeof r.sha === 'string') : [],
    }
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'work-copies.json')
  }

  private save(): boolean {
    const extra = this.saved.history.length - HISTORY_KEPT
    // What still has something set aside is never dropped from the list.
    if (extra > 0) this.saved.history = this.saved.history.filter((r, i) => i >= extra || running(r))
    return writeJson(this.file, this.saved)
  }

  private known(): Known {
    return { ...this.host.known(), folders: this.host.folders(), days: cleanDays(this.host.days()) ?? CLEAN_DAYS_DEFAULT, now: this.now() }
  }

  /** The same, with every path in it already resolved in the background. */
  private async prepared(): Promise<Known> {
    await this.host.load?.()
    const known = this.known()
    await warmKeys(pathsOf(known))
    return known
  }

  private changed(force = false): void {
    if (this.closed || (!force && Date.now() - this.told < 700)) return
    this.told = Date.now()
    this.host.changed()
  }

  /** One removal, or one bringing back, at a time. Never held for a whole clean-up: a Merge in between waits for one folder, not for hundreds. */
  private alone<T>(f: () => Promise<T>): Promise<T> {
    const mine = this.last.then(f, f)
    this.last = mine.catch(() => undefined)
    return mine
  }

  /** Removals the app was closed in the middle of are put right first. What cannot be yet stays written down. */
  recover(): Promise<void> {
    return this.alone(() => this.recoverNow())
  }

  private async recoverNow(): Promise<void> {
    const left: string[] = []
    for (const j of [...this.saved.journals]) {
      // Deleting can take its time, and waits until nobody works.
      if (this.closed || (j.step === 'dropping' && this.host.busy())) continue
      const got = await recoverStep(j, () => this.closed)
      if (got.open) {
        left.push(got.open)
        this.stuck.set(j.key, got.open)
        continue
      }
      this.stuck.delete(j.key)
      const r = this.saved.history.find((x) => x.key === j.key)
      this.saved.journals = this.saved.journals.filter((x) => x !== j)
      if (r && got.gone) r.held = got.gone.held
      if (r && got.back) this.isBack(r, got.back)
      if (r?.held && j.step === 'dropping') Object.assign(r.held, got.whole ? { goneAt: undefined, goneBy: undefined } : { goneAt: r.held.goneAt ?? this.now() })
      this.save()
      if (r && got.gone) this.host.onRemoved(r)
      if (got.back) await clearPlace(j.held)
      if (r && got.back) this.host.onBack(r, got.back.path)
    }
    const fresh = left.filter((x) => !this.open.includes(x))
    this.open = left
    if (fresh.length && !this.closed) this.host.toast('warn', fresh[0])
  }

  private isBack(r: RemovedCopy, b: { path: string; branch: string }): void {
    Object.assign(r, { apart: undefined, backAt: this.now(), backPath: b.path, backBranch: b.branch === r.branch ? undefined : b.branch, held: r.held?.goneAt ? r.held : undefined })
  }

  // ───────────── the 30 days ─────────────

  /**
   * Counts the time that has surely passed. While the computer runs, its own running time says so, whatever happens to
   * the clock. For the time it was off there is only the clock, so at most one day of that counts at once, and the
   * longest such stretch is waited for once more. A clock that is wrong or was changed makes this late, never early.
   */
  private count(): void {
    const wall = this.now()
    const up = this.up()
    const was = this.saved.clock
    const list = this.saved.history.filter(running)
    this.saved.clock = { wall, up, gift: was?.gift ?? 0 }
    if (!was || !list.length) return
    const sure = up >= was.up ? up - was.up : up
    const off = up >= was.up ? 0 : Math.min(OFF_MS, Math.max(0, wall - was.wall - sure))
    if (up < was.up) this.saved.clock.gift = off
    // The clock went back while the computer ran: it had been ahead, and what it was believed for is taken back.
    const wrong = up >= was.up && wall - was.wall < sure - 3_600_000 ? was.gift : 0
    if (wrong) this.saved.clock.gift = 0
    for (const r of list) {
      r.aged = Math.max(0, (r.aged || 0) - wrong) + sure + off
      if (off) r.trusted = Math.max(r.trusted || 0, off)
    }
  }

  /** While nobody works: takes note of how each folder set aside looks, and deletes the ones whose time is over. */
  private async expire(): Promise<void> {
    const free = (): boolean => !this.closed && !this.host.busy() && !this.run
    for (const r of this.saved.history.filter(running)) {
      if (this.closed) return
      // That it is away is seen while somebody works too. It takes a look at two folders.
      const away = await this.apart(r)
      if (!free()) continue
      if (r.held && !r.held.goneAt && !r.held.mark) await this.alone(() => this.note(r).then(() => void this.save(), () => undefined))
      if (away) continue
      if (r.apart) {
        // Seen again: 30 days from now, however long it was away.
        Object.assign(r, { apart: undefined, aged: 0, trusted: 0 })
        this.save()
      }
      if (needs30(r) > 0) continue
      const why = await this.alone(() => this.end(r, 'time', () => (free() ? null : 'Somebody started working.')))
      if (why === null) this.changed(true)
    }
  }

  /**
   * Why it could not be brought back now, whatever anybody did: its project is away, the drive with its files, or its
   * commit. Nothing is deleted while that is so, and it is written down, so that its 30 days start again once
   * it is over. The commit is asked for only when it matters: that takes a git of its own.
   */
  private async apart(r: RemovedCopy, all = !!r.apart || needs30(r) <= 0): Promise<string | null> {
    const base = r.held && !r.held.goneAt ? path.dirname(path.dirname(path.dirname(r.held.dir))) : null
    const why = !(await there(r.repo)) ? `The project folder ${r.repo} is not there now.`
      : base && !(await there(base)) ? `The drive or folder ${base} is not there now.`
        : all && (await git(r.repo, ['cat-file', '-e', `${r.sha}^{commit}`])).code !== 0 ? `Its last commit, ${r.sha.slice(0, 10)}, is not in the project now.` : null
    if (why && !r.apart) {
      r.apart = true
      this.save()
    }
    return why
  }

  private async note(r: RemovedCopy): Promise<boolean> {
    if (!r.held || r.backAt) return false
    const { mark } = await look(r.held.dir, () => this.closed)
    const same = r.held.mark === mark
    r.held.mark = mark
    return same
  }

  /** Deletes what was set aside for one copy. Null when done, or why not. */
  private async end(r: RemovedCopy, by: 'time' | 'person', hold: () => string | null): Promise<string | null> {
    const said = hold()
    if (said) return said
    if (this.saved.journals.some((j) => j.key === r.key)) return 'It is still being put right.'
    const away = by === 'time' ? await this.apart(r) : null
    if (away) return away
    const h = r.held
    if (h && !h.goneAt && !r.backAt) {
      const base = path.dirname(path.dirname(path.dirname(h.dir)))
      const there = await fsp.access(h.dir).then(() => true, () => false)
      if (!there && !(await fsp.access(base).then(() => true, () => false))) return `The drive or folder ${base} is not there now.`
      if (there && by === 'time') {
        // Somebody put something in it, or changed a file: 30 days from now.
        const same = await this.note(r).catch((e: Error) => e.message)
        if (same !== true) {
          Object.assign(r, { aged: 0, trusted: 0 })
          this.save()
          return typeof same === 'string' ? same : 'Something in it changed, so its 30 days start again.'
        }
      }
      const j: Journal = { step: 'dropping', key: r.key!, path: r.path, held: h.dir, repo: r.repo, branch: r.branch, sha: r.sha }
      Object.assign(h, { goneAt: this.now(), goneBy: by })
      this.saved.journals.push(j)
      const close = (): void => {
        this.saved.journals = this.saved.journals.filter((x) => x !== j)
      }
      if (!this.save()) {
        close()
        Object.assign(h, { goneAt: undefined, goneBy: undefined })
        return 'Nothing can be written to disk.'
      }
      const no = await dropHeld(h.dir, { between: this.between, stop: () => this.closed }).catch((e: Error) => ({ why: e.message, begun: true }))
      if (!no) close()
      else if (!no.begun) {
        close()
        Object.assign(h, { goneAt: undefined, goneBy: undefined })
      }
      this.save()
      if (no) return no.why
    }
    if (by === 'time') {
      if (r.discarded && r.key) await unpin(r.repo, r.key)
      r.endedAt = this.now()
      this.save()
    }
    return null
  }

  /** The person needs the space now. Only what is set aside goes; the commits stay as they were. */
  async drop(ids: string[]): Promise<DropResult> {
    const out: DropResult = { deleted: 0, bytes: 0, left: [] }
    for (const id of ids) {
      const r = this.saved.history.find((x) => x.id === id)
      if (!r?.held || r.held.goneAt || r.backAt) continue
      const { bytes } = r.held
      // Its turn may come after it was brought back.
      const why = await this.alone(async () => (r.backAt ? `It is back already, at ${r.backPath}.` : this.end(r, 'person', () => (this.closed ? 'The app is closing.' : null)))).catch((e: Error) => e.message)
      if (why === null) {
        out.deleted++
        out.bytes += bytes
      } else out.left.push({ path: r.path, why })
      this.changed()
    }
    void this.room()
    this.changed(true)
    return out
  }

  start(): void {
    this.count()
    if (this.saved.journals.length) void this.recover().catch(() => undefined)
    if (this.host.demo) return
    const next = (ms: number): void => {
      if (this.closed) return
      this.timer = setTimeout(() => void this.tick().catch(() => undefined).finally(() => next(10 * MINUTE)), ms)
      this.timer.unref?.()
    }
    next(FIRST_MS)
  }

  /** Whether an automatic clean-up is due now. Never before the person has agreed to it. */
  due(): boolean {
    if (this.closed || this.host.demo || cleanDays(this.host.days()) === null || this.host.busy() || this.run) return false
    const since = this.now() - (this.saved.lastRun ?? 0)
    // A clock set back leaves a last run in the future: count it as long ago.
    return since < 0 || since >= DAY || (this.free !== null && this.free < WARN_FREE_GB && since >= LOW_DISK_MS)
  }

  /** Whether to look, only look, so that the one-time notice can say what there is. */
  private wondering(): boolean {
    const since = this.now() - (this.saved.lastLook ?? 0)
    return !this.closed && !this.host.demo && this.host.days() === undefined && !this.saved.offered && !this.host.busy() && !this.run && (since < 0 || since >= DAY)
  }

  async tick(): Promise<CopiesResult | null> {
    await this.room()
    this.count()
    if (this.saved.history.some(running)) this.save()
    if (this.saved.journals.length && !this.run) await this.recover()
    await this.expire()
    if (this.wondering()) {
      this.saved.lastLook = this.now()
      this.save()
      await this.look()
      return null
    }
    if (!this.due()) return null
    this.saved.lastRun = this.now()
    this.save()
    const r = await this.clean('app')
    if (r.removed) this.host.toast('info', `Cleaned up ${r.removed === 1 ? '1 finished work copy' : `${r.removed} finished work copies`} and freed ${sizeWords(r.bytes)}.${r.later ? ` ${sizeWords(r.later)} more is kept for ${HELD_DAYS} days in Settings, Work copies, then deleted.` : ' You can bring them back in Settings, Work copies.'}`)
    return r
  }

  private async room(): Promise<void> {
    const at = [this.host.known().root, this.host.dataDir, ...this.host.folders().slice(0, 50)].filter((x): x is string => !!x && !/^[\\/]{2}/.test(x))
    const seen = (await Promise.all([...new Set(at.map((x) => path.parse(path.resolve(x)).root))].map(freeOn))).filter((x): x is number => x !== null)
    this.free = seen.length ? Math.min(...seen) : null
  }

  /** When what was set aside goes, at the earliest. */
  dueOf(r: RemovedCopy): number {
    return this.now() + (r.apart ? HELD_DAYS * DAY : Math.max(0, needs30(r)))
  }

  view(): CopiesView {
    return {
      copies: this.copies, history: this.saved.history.filter((r, i, l) => i >= l.length - 200 || running(r)).reverse().map((r) => (running(r) ? { ...r, due: this.dueOf(r) } : r)), freeGb: this.free, scanning: this.scanning, cleaning: !!this.run, scannedAt: this.scannedAt,
      trouble: [...this.open, this.trouble].filter(Boolean).join(' ') || undefined, automatic: cleanDays(this.host.days()) !== null,
    }
  }

  /** What Settings shows. Starts a look in the background when the last one is old; never waits for it. */
  show(refresh = false): CopiesView {
    if (!this.scan && !this.run && (refresh || !this.scannedAt || Date.now() - this.scannedAt > 5 * MINUTE)) void this.look().catch(() => undefined)
    return this.view()
  }

  /** The one-time notice, or null when there is nothing to offer or it was answered. */
  offer(): CopiesOffer | null {
    if (this.host.days() !== undefined || this.saved.offered || !this.scannedAt || this.scanning) return null
    const sum = (l: WorkCopy[]): number => l.reduce((n, c) => n + (c.bytes || 0), 0)
    const safe = this.copies.filter((c) => c.verdict === 'safe')
    const loose = this.copies.filter((c) => c.code === 'unclaimed')
    return safe.length || loose.length ? { count: safe.length, bytes: sum(safe), later: safe.reduce((n, c) => n + (c.later || 0), 0), loose: loose.length, looseBytes: sum(loose) } : null
  }

  /** The notice was answered, whatever the answer: it does not come again. */
  answered(): void {
    if (this.saved.offered) return
    this.saved.offered = true
    this.save()
    this.changed(true)
  }

  /** Folders this Ensemble set aside that its own list lost: they are put back, or on the list again with 30 days from now. */
  private async adopt(repos: { worktrees: { path: string }[] }[]): Promise<void> {
    const parents = new Map<string, string>()
    for (const x of repos) for (const w of x.worktrees) if (!parents.has(path.dirname(w.path))) parents.set(path.dirname(w.path), w.path)
    const holds = (await Promise.all([...parents.values()].map((p) => holdingOf(p, this.host.dataDir)))).flat()
    const found = await strays(holds, this.owner, new Set([...this.saved.history.map((r) => r.key), ...this.saved.journals.map((j) => j.key)].filter((k): k is string => !!k)))
    if (!found.length) return
    this.count()
    for (const { journal: j, at, discarded } of found) {
      if (this.saved.journals.some((x) => x.key === j.key) || this.saved.history.some((x) => x.key === j.key)) continue
      if (j.step === 'emptying') this.saved.history.push({ id: uid('wc'), at, path: j.path, repo: j.repo, branch: j.branch, sha: j.sha, bytes: 0, auto: false, key: j.key, discarded, aged: 0, held: { dir: j.held, bytes: 0, files: 0, items: [], more: 0 } })
      this.saved.journals.push(j)
    }
    if (this.save()) await this.recover()
  }

  look(): Promise<void> {
    return (this.scan ??= this.lookNow().finally(() => {
      this.scan = undefined
      this.scanning = null
      this.changed(true)
    }))
  }

  private async lookNow(): Promise<void> {
    void this.room()
    const known = await this.prepared()
    const repos = await repositories(this.host.folders())
    await this.adopt(repos)
    const everywhere = repos.flatMap((x) => x.worktrees.map((w) => w.path))
    const all: { repo: (typeof repos)[number]; w: (typeof repos)[number]['worktrees'][number]; ours: boolean; needs: Needs }[] = []
    for (const repo of repos) {
      const needs = new Needs(repo, known, everywhere)
      for (const w of repo.worktrees) {
        if (!w.main) all.push({ repo, w, needs, ours: claimOn(w, repo, known).claim !== 'none' })
        if (all.length % 25 === 0) await breathe()
      }
      await breathe()
    }
    // Its own copies first: those are what the person came to see.
    all.sort((a, b) => Number(b.ours) - Number(a.ours))
    const found: WorkCopy[] = new Array(all.length)
    this.scanning = { done: 0, total: all.length }
    this.changed(true)
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < all.length && !this.closed) {
        const i = next++
        const { repo, w, needs } = all[i]
        const r = await inspect(w, repo, known, { stop: () => this.closed, needs })
        const d = decide(r.facts, known.days, known.now)
        if (r.tree) this.sizes.set(w.path, { bytes: r.tree.bytes, later: [...r.tree.items.values()].reduce((n, x) => n + x.bytes, 0) })
        found[i] = {
          path: w.path, repo: repo.main, branch: r.facts.branch, head: r.facts.head, ours: r.facts.claim !== 'none', title: r.task?.title, ...d,
          bytes: this.sizes.get(w.path)?.bytes ?? null, later: this.sizes.get(w.path)?.later ?? null, lastActive: Number.isFinite(r.facts.lastActive) ? r.facts.lastActive : null,
        }
        this.scanning = { done: this.scanning!.done + 1, total: all.length }
        this.changed()
        await breathe()
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    if (this.closed) return
    this.copies = found.filter(Boolean)
    this.scannedAt = Date.now()
    this.scanning = null
    this.changed(true)
    // The size of the ones that stay, one after the other, while nobody works.
    for (const c of this.copies) {
      if (!c.ours || c.bytes !== null || c.code === 'missing') continue
      if (this.closed || this.host.busy() || this.run) return
      try {
        c.bytes = (await look(c.path, () => this.closed || !!this.run)).bytes
        this.sizes.set(c.path, { bytes: c.bytes, later: null })
        this.changed()
      } catch {
        /* not measured */
      }
    }
  }

  /**
   * The journal of one removal. With `gone` the copy's line in the history is written in the same write; when that write
   * fails, neither is there.
   */
  private book(entry: RemovedCopy): RemoveHooks['journal'] {
    let mine: Journal | null = null
    return (j: Journal | null, gone?: Gone) => {
      const was = this.saved.journals
      this.saved.journals = [...was.filter((x) => x !== mine), ...(j ? [j] : [])]
      if (gone) {
        // Time is counted up to this moment first: none of it is this one's.
        this.count()
        this.saved.history.push(Object.assign(entry, gone, { aged: 0 }))
      }
      if (this.save()) {
        mine = j
        return true
      }
      this.saved.journals = was
      if (gone) {
        this.saved.history.pop()
        Object.assign(entry, { sha: '', key: undefined, held: undefined })
      }
      return false
    }
  }

  /**
   * One removal with its journal and its line in the history. The line is written in the same write that lets the
   * deletion begin; when that write fails, neither is there.
   */
  private async one(at: { path: string; repo: string }, asker: Asker, hold: () => string | null, needs?: Needs, meta: Partial<RemovedCopy> = {}): Promise<Removal> {
    await warmKeys([at.path])
    const key = keyOf(at.path)
    // From the paths resolved in the background: hundreds of records must not hold the app up.
    const task = this.known().tasks.find((t) => !t.worktree.cleanedAt && keyOf(t.worktree.path) === key)
    const entry: RemovedCopy = { id: uid('wc'), at: this.now(), path: at.path, repo: at.repo, branch: '', sha: '', bytes: 0, auto: asker === 'app' && !meta.merged, title: task?.title, chatId: task?.chatId, taskId: task?.taskId, ...meta }
    let r: Removal
    try {
      r = await removeCopy(at, {
        known: () => this.known(),
        hold,
        journal: this.book(entry),
        owner: this.owner,
        spare: this.host.dataDir,
        between: this.between,
      }, { asker, needs })
    } catch (e) {
      r = { ok: false, why: (e as Error).message, stop: true }
    }
    if (entry.sha) this.host.onRemoved(entry)
    return r
  }

  /**
   * Removes copies, one after the other, each looked at in full again first; the first surprise ends the run. By itself
   * and with the first button: the ones that are certain. `only`: folders the person saw listed as looking like the
   * app's, and chose to remove.
   */
  clean(by: 'app' | 'button', only?: string[]): Promise<CopiesResult> {
    return (this.run ??= this.cleanNow(by === 'app', only).finally(() => {
      this.run = undefined
      this.changed(true)
    }))
  }

  private async cleanNow(auto: boolean, only?: string[]): Promise<CopiesResult> {
    const out: CopiesResult = { removed: 0, bytes: 0, later: 0, skipped: [] }
    this.trouble = undefined
    await this.recover()
    const wanted = only && new Set(only.map((x) => path.resolve(x)))
    if (this.scan) await this.scan
    else await this.look()
    this.changed(true)
    const hold = (): string | null => (this.closed ? 'The app is closing.' : auto && this.host.busy() ? 'Somebody started working.' : auto && cleanDays(this.host.days()) === null ? 'Cleaning up was turned off.' : null)
    const needs = new Map<string, Needs>()
    for (const c of this.copies.filter((x) => (wanted ? x.code === 'unclaimed' && wanted.has(path.resolve(x.path)) : x.verdict === 'safe'))) {
      if (hold()) break
      await this.prepared()
      let n = needs.get(c.repo)
      if (!n) {
        const [repo] = await repositories([c.repo])
        if (repo) needs.set(c.repo, (n = new Needs(repo, this.known(), this.copies.map((x) => x.path))))
      }
      const r = await this.alone(() => this.one(c, wanted ? 'person' : 'app', hold, n, { auto }))
      if (r.ok) {
        out.removed++
        out.bytes += r.bytes
        out.later += r.held?.bytes || 0
        this.copies = this.copies.filter((x) => x !== c)
        this.sizes.delete(c.path)
        this.changed()
        continue
      }
      out.skipped.push({ path: c.path, why: r.why })
      Object.assign(c, { verdict: 'keep', code: 'in-use', why: r.why })
      if (r.stop) {
        if (!hold()) out.error = this.trouble = r.why
        break
      }
    }
    return out
  }

  /** After the person merged a task: its folder goes by the same careful steps, or stays with the reason. */
  settle(wt: TaskWorktree): Promise<Removal & { due?: number }> {
    return this.alone(async () => {
      if (!(await fsp.access(wt.path).then(() => true, () => false))) return { ok: false, why: 'Its folder was not there any more.' }
      await this.prepared()
      const r = await this.one({ path: wt.path, repo: wt.repo }, 'merge', () => (this.closed ? 'The app is closing.' : null), undefined, { auto: false, merged: true })
      this.scannedAt = null
      this.changed(true)
      return r.ok ? { ...r, due: this.dueOf({ aged: 0 } as RemovedCopy) } : r
    })
  }

  /** What is only in a copy, before the person discards it. */
  loss(wt: TaskWorktree): Promise<Loss> {
    return lossOf(wt)
  }

  discard(wt: TaskWorktree, stamp?: string, who: { chatId?: string; taskId?: string; title?: string } = {}): Promise<{ ok: boolean; error?: string; loss?: Loss; held?: HeldFiles; due?: number }> {
    return this.alone(async () => {
      const entry: RemovedCopy = { id: uid('wc'), at: this.now(), path: wt.path, repo: wt.repo, branch: '', sha: '', bytes: 0, auto: false, discarded: true, ...who }
      const r = await discardCopy(wt, stamp, { known: () => this.known(), journal: this.book(entry), between: this.between, owner: this.owner, spare: this.host.dataDir })
      this.scannedAt = null
      this.changed(true)
      // Set aside and written down: what is left to free does not make it any less discarded.
      return entry.sha ? { ...r, ok: true, error: undefined, due: this.dueOf(entry) } : r
    })
  }

  /** Makes a removed folder again, with exactly the commit it had. `anew`: on a new branch, when its own has moved on. */
  back(id: string, anew = false): Promise<Back> {
    return this.alone(async () => {
      const r = this.saved.history.find((x) => x.id === id)
      if (!r) return { ok: false, error: 'It is not in the list any more.' }
      let got: Back | undefined
      try {
        return (got = await this.backNow(r, anew))
      } finally {
        // Somebody wants it and could not have it, whatever the reason was: 30 days from now, so that there is time for a way.
        if (!got?.ok) {
          Object.assign(r, { aged: 0, trusted: 0 })
          this.save()
        }
      }
    })
  }

  private async backNow(r: RemovedCopy, anew: boolean): Promise<Back> {
    if (r.backAt && r.backPath && (await fsp.access(r.backPath).then(() => true, () => false))) return { ok: false, error: `It is back already, at ${r.backPath}.` }
    const free = await freeOn(path.parse(path.resolve(r.path)).root)
    if (free !== null && free < MIN_FREE_GB) return { ok: false, error: `Only ${free} GB is free on that drive.` }
    const cut = this.saved.journals.find((j) => j.key && j.key === r.key)
    if (cut) {
      // It was cut off before. Pressing it again is asking for the rest of it.
      await this.recoverNow()
      if (cut.step === 'returning' && r.backAt && r.backPath && (await fsp.access(r.backPath).then(() => true, () => false))) {
        this.scannedAt = null
        this.changed(true)
        return { ok: true, path: r.backPath, branch: r.backBranch || r.branch, files: cut.held ? 'back' : r.held ? 'gone' : 'none' }
      }
      if (this.saved.journals.some((j) => j.key === r.key)) return { ok: false, error: this.stuck.get(r.key!) || 'It is still being put right. Try again in a few minutes.' }
    }
    const made = await bringBack(r, anew, { journal: this.book({} as RemovedCopy), between: this.between })
    if (!made.ok) {
      // Told that its files stay: from now on that is so, even if no round of the app comes by meanwhile.
      await this.apart(r, true)
      return made
    }
    // The way back is over in the same write that says so.
    this.saved.journals = this.saved.journals.filter((j) => !j.key || j.key !== r.key)
    const from = r.held?.dir
    this.isBack(r, made)
    this.save()
    if (from && made.files === 'back') await clearPlace(from)
    this.host.onBack(r, made.path)
    this.scannedAt = null
    this.changed(true)
    return made
  }

  async dispose(): Promise<void> {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    // A folder on its way out is finished or put back; the next ones wait for another day.
    await this.run?.catch(() => undefined)
    await this.last.catch(() => undefined)
    await this.scan?.catch(() => undefined)
  }
}
