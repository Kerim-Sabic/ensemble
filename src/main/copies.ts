import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { cleanDays, CLEAN_DAYS_DEFAULT, sizeWords, type CopiesOffer, type CopiesResult, type CopiesView, type RemovedCopy, type WorkCopy } from '@shared/work-copies'
import type { TaskWorktree } from '@shared/types'
import { readJson, uid, writeJson } from './util'
import {
  bringBack, breathe, claimOn, decide, discardCopy, folderKey, inspect, look, lossOf, Needs, pathsOf, recoverRemoval, removeCopy, repositories, strays, warmKeys,
  type Asker, type Back, type Gone, type Journal, type Known, type Loss, type Removal, type RemoveHooks,
} from './worktree-clean'
import { MIN_FREE_GB, WARN_FREE_GB } from './worktrees'

// Old work copies, looked after: what is there and why each one stays, the clean-up (by itself once a day, once the
// person has agreed to it, or from Settings) and the list of what went, each of which can come back. The rules and the
// removal are in worktree-clean.ts. Every removal, whoever asked for it, goes through here, one at a time.

const MINUTE = 60_000
const DAY = 86_400_000
/** After the app starts: long enough for chats to open and interrupted work to be picked up. */
const FIRST_MS = 8 * MINUTE
/** With little room on the drive the next look comes after this long instead of a day. The rules stay the same. */
const LOW_DISK_MS = 60 * MINUTE
const HISTORY_KEPT = 1000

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
  history: RemovedCopy[]
}

const isJournal = (j: unknown): j is Journal => !!j && typeof (j as Journal).path === 'string' && typeof (j as Journal).aside === 'string'

async function freeOn(root: string): Promise<number | null> {
  return fsp.statfs(root).then((s) => Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10, () => null)
}

export class WorkCopies {
  private saved: Saved
  private copies: WorkCopy[] = []
  private sizes = new Map<string, number>()
  private scanning: CopiesView['scanning'] = null
  private scan?: Promise<void>
  private run?: Promise<CopiesResult>
  private last: Promise<unknown> = Promise.resolve()
  private scannedAt: number | null = null
  private open: string[] = []
  private trouble?: string
  private free: number | null = null
  private timer?: ReturnType<typeof setTimeout>
  private closed = false
  private told = 0
  /** Tests stand between two steps here. */
  between?: RemoveHooks['between']
  now = (): number => Date.now()

  constructor(private readonly host: CopiesHost) {
    const raw = readJson<Partial<Saved> & { journal?: unknown }>(this.file, {} as Partial<Saved>)
    this.saved = {
      v: 2, lastRun: typeof raw.lastRun === 'number' ? raw.lastRun : undefined, lastLook: typeof raw.lastLook === 'number' ? raw.lastLook : undefined, offered: raw.offered === true || undefined,
      journals: [...(Array.isArray(raw.journals) ? raw.journals : []), raw.journal].filter(isJournal),
      history: Array.isArray(raw.history) ? raw.history.filter((r) => r && typeof r.path === 'string' && typeof r.sha === 'string') : [],
    }
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'work-copies.json')
  }

  private save(): boolean {
    if (this.saved.history.length > HISTORY_KEPT) this.saved.history = this.saved.history.slice(-HISTORY_KEPT)
    return writeJson(this.file, this.saved)
  }

  private known(): Known {
    return { ...this.host.known(), days: cleanDays(this.host.days()) ?? CLEAN_DAYS_DEFAULT, now: this.now() }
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
      const said = await recoverRemoval(j, () => {
        this.saved.journals = this.saved.journals.filter((x) => x !== j)
        this.save()
      })
      if (said) left.push(said)
    }
    const fresh = left.filter((x) => !this.open.includes(x))
    this.open = left
    if (fresh.length) this.host.toast('warn', fresh[0])
  }

  start(): void {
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
    if (this.saved.journals.length && !this.run) await this.recover()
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
    if (r.removed) this.host.toast('info', `Cleaned up ${r.removed === 1 ? '1 finished work copy' : `${r.removed} finished work copies`} and freed ${sizeWords(r.bytes)}. The committed work is kept: see Settings, Work copies.`)
    return r
  }

  private async room(): Promise<void> {
    const at = [this.host.known().root, this.host.dataDir, ...this.host.folders().slice(0, 50)].filter((x): x is string => !!x && !/^[\\/]{2}/.test(x))
    const seen = (await Promise.all([...new Set(at.map((x) => path.parse(path.resolve(x)).root))].map(freeOn))).filter((x): x is number => x !== null)
    this.free = seen.length ? Math.min(...seen) : null
  }

  view(): CopiesView {
    return {
      copies: this.copies, history: this.saved.history.slice(-200).reverse(), freeGb: this.free, scanning: this.scanning, cleaning: !!this.run, scannedAt: this.scannedAt,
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
    return safe.length || loose.length ? { count: safe.length, bytes: sum(safe), loose: loose.length, looseBytes: sum(loose) } : null
  }

  /** The notice was answered, whatever the answer: it does not come again. */
  answered(): void {
    if (this.saved.offered) return
    this.saved.offered = true
    this.save()
    this.changed(true)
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
    const left = await strays(repos, this.saved.journals)
    this.open = [...this.open.filter((x) => !x.startsWith('Left over')), ...left.map((x) => `Left over from a clean-up that was cut off: ${x}`)]
    const all: { repo: (typeof repos)[number]; w: (typeof repos)[number]['worktrees'][number]; ours: boolean; needs: Needs }[] = []
    for (const repo of repos) {
      const needs = new Needs(repo, known)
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
        if (r.tree) this.sizes.set(w.path, r.tree.bytes)
        found[i] = {
          path: w.path, repo: repo.main, branch: r.facts.branch, head: r.facts.head, ours: r.facts.claim !== 'none', title: r.task?.title, ...d,
          bytes: this.sizes.get(w.path) ?? null, lastActive: Number.isFinite(r.facts.lastActive) ? r.facts.lastActive : null,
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
        this.sizes.set(c.path, c.bytes)
        this.changed()
      } catch {
        /* not measured */
      }
    }
  }

  /**
   * One removal with its journal and its line in the history. The line is written in the same write that lets the
   * deletion begin; when that write fails, neither is there.
   */
  private async one(at: { path: string; repo: string }, asker: Asker, hold: () => string | null, needs?: Needs, meta: Partial<RemovedCopy> = {}): Promise<Removal> {
    let mine: Journal | null = null
    const task = this.known().tasks.find((t) => !t.worktree.cleanedAt && folderKey(t.worktree.path) === folderKey(at.path))
    const entry: RemovedCopy = { id: uid('wc'), at: this.now(), path: at.path, repo: at.repo, branch: '', sha: '', bytes: 0, auto: asker === 'app' && !meta.merged, title: task?.title, chatId: task?.chatId, taskId: task?.taskId, ...meta }
    let r: Removal
    try {
      r = await removeCopy(at, {
        known: () => this.known(),
        hold,
        journal: (j, gone) => {
          const was = this.saved.journals
          this.saved.journals = [...was.filter((x) => x !== mine), ...(j ? [j] : [])]
          if (gone) this.saved.history.push(Object.assign(entry, gone))
          if (this.save()) {
            mine = j
            return true
          }
          this.saved.journals = was
          if (gone) {
            this.saved.history.pop()
            entry.sha = ''
          }
          return false
        },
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
    const out: CopiesResult = { removed: 0, bytes: 0, skipped: [] }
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
        if (repo) needs.set(c.repo, (n = new Needs(repo, this.known())))
      }
      const r = await this.alone(() => this.one(c, wanted ? 'person' : 'app', hold, n, { auto }))
      if (r.ok) {
        out.removed++
        out.bytes += r.bytes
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
  settle(wt: TaskWorktree): Promise<Removal> {
    return this.alone(async () => {
      if (!(await fsp.access(wt.path).then(() => true, () => false))) return { ok: false, why: 'Its folder was not there any more.' }
      await this.prepared()
      const r = await this.one({ path: wt.path, repo: wt.repo }, 'merge', () => (this.closed ? 'The app is closing.' : null), undefined, { auto: false, merged: true })
      this.scannedAt = null
      this.changed(true)
      return r
    })
  }

  /** What the person's own Discard would delete for good. */
  loss(wt: TaskWorktree): Promise<Loss> {
    return lossOf(wt)
  }

  discard(wt: TaskWorktree, stamp?: string): Promise<{ ok: boolean; error?: string; loss?: Loss }> {
    return this.alone(async () => {
      let mine: Journal | null = null
      const r = await discardCopy(wt, stamp, {
        known: () => this.known(),
        journal: (j: Journal | null, _gone?: Gone) => {
          const was = this.saved.journals
          this.saved.journals = [...was.filter((x) => x !== mine), ...(j ? [j] : [])]
          if (this.save()) {
            mine = j
            return true
          }
          this.saved.journals = was
          return false
        },
        between: this.between,
      })
      this.scannedAt = null
      this.changed(true)
      return r
    })
  }

  /** Makes a removed folder again, with exactly the commit it had. `anew`: on a new branch, when its own has moved on. */
  back(id: string, anew = false): Promise<Back> {
    return this.alone(async () => {
      const r = this.saved.history.find((x) => x.id === id)
      if (!r) return { ok: false, error: 'It is not in the list any more.' }
      if (r.backAt && r.backPath && (await fsp.access(r.backPath).then(() => true, () => false))) return { ok: false, error: `It is back already, at ${r.backPath}.` }
      const free = await freeOn(path.parse(path.resolve(r.path)).root)
      if (free !== null && free < MIN_FREE_GB) return { ok: false, error: `Only ${free} GB is free on that drive.` }
      const made = await bringBack(r, anew)
      if (!made.ok) return made
      Object.assign(r, { backAt: this.now(), backPath: made.path, backBranch: made.branch === r.branch ? undefined : made.branch })
      this.save()
      this.host.onBack(r, made.path)
      this.scannedAt = null
      this.changed(true)
      return made
    })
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
