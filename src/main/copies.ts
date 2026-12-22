import fs from 'node:fs'
import path from 'node:path'
import { cleanDays, CLEAN_DAYS_DEFAULT, sizeWords, type CopiesResult, type CopiesView, type RemovedCopy, type WorkCopy } from '@shared/work-copies'
import { readJson, uid, writeJson } from './util'
import { bringBack, decide, folderKey, inspect, look, madeHere, recoverRemoval, removeCopy, repositories, type Journal, type Known, type RemoveHooks } from './worktree-clean'
import { freeGb, MIN_FREE_GB, WARN_FREE_GB } from './worktrees'

// Old work copies, looked after: what is there and why each one stays, the clean-up (by itself once a day, or from
// Settings) and the list of what went, each of which can come back. The rules and the removal are in worktree-clean.ts.

const MINUTE = 60_000
const DAY = 86_400_000
/** After the app starts: long enough for chats to open and interrupted work to be picked up. */
const FIRST_MS = 8 * MINUTE
/** With little room on the drive the next look comes after this long instead of a day. The rules stay the same. */
const LOW_DISK_MS = 60 * MINUTE
const HISTORY_KEPT = 2000

export interface CopiesHost {
  dataDir: string
  /** The scripted team: never cleans up by itself, and only looks at its own throwaway projects. */
  demo: boolean
  /** Every folder that may be in a repository: the chats' folders and the projects of tasks. */
  folders(): string[]
  known(): Omit<Known, 'days' | 'now'>
  /** Setting: 7, 14, 30, or null for never. */
  days(): unknown
  /** Somebody is working, in any chat. */
  busy(): boolean
  changed(): void
  toast(level: 'info' | 'warn', text: string): void
  /** The task's own record follows what happened to its folder. */
  onRemoved(r: RemovedCopy): void
  onBack(r: RemovedCopy, at: string): void
}

interface Saved { v: 1; lastRun?: number; journal?: Journal | null; history: RemovedCopy[] }

export class WorkCopies {
  private saved: Saved
  private copies: WorkCopy[] = []
  private sizes = new Map<string, { at: number; bytes: number }>()
  private scanning: CopiesView['scanning'] = null
  private scan?: Promise<void>
  private run?: Promise<CopiesResult>
  private scannedAt: number | null = null
  private trouble?: string
  private timer?: ReturnType<typeof setTimeout>
  private closed = false
  private told = 0
  /** Tests stand between two steps here. */
  between?: RemoveHooks['between']
  now = (): number => Date.now()

  constructor(private readonly host: CopiesHost) {
    const raw = readJson<Partial<Saved>>(this.file, {})
    this.saved = { v: 1, lastRun: typeof raw.lastRun === 'number' ? raw.lastRun : undefined, journal: raw.journal ?? null, history: Array.isArray(raw.history) ? raw.history.filter((r) => r && typeof r.path === 'string' && typeof r.sha === 'string') : [] }
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'work-copies.json')
  }

  private save(): boolean {
    this.saved.history = this.saved.history.slice(-HISTORY_KEPT)
    return writeJson(this.file, this.saved)
  }

  private known(): Known {
    return { ...this.host.known(), days: cleanDays(this.host.days()) ?? CLEAN_DAYS_DEFAULT, now: this.now() }
  }

  private changed(force = false): void {
    if (this.closed || (!force && Date.now() - this.told < 700)) return
    this.told = Date.now()
    this.host.changed()
  }

  /** A removal the app was closed in the middle of is put right first. */
  async recover(): Promise<void> {
    const j = this.saved.journal
    if (!j) return
    const left = await recoverRemoval(j, () => {
      this.saved.journal = null
      this.save()
    })
    this.trouble = left ?? undefined
    if (left) this.host.toast('warn', left)
  }

  start(): void {
    void this.recover().catch(() => undefined)
    if (this.host.demo) return
    const next = (ms: number): void => {
      if (this.closed) return
      this.timer = setTimeout(() => void this.tick().catch(() => undefined).finally(() => next(10 * MINUTE)), ms)
      this.timer.unref?.()
    }
    next(FIRST_MS)
  }

  /** Whether an automatic clean-up is due now. */
  due(): boolean {
    if (this.closed || this.host.demo || cleanDays(this.host.days()) === null || this.host.busy() || this.run) return false
    const since = this.now() - (this.saved.lastRun ?? 0)
    // A clock set back leaves a last run in the future: count it as long ago.
    if (since < 0 || since >= DAY) return true
    const free = this.lowest()
    return free !== null && free < WARN_FREE_GB && since >= LOW_DISK_MS
  }

  private lowest(): number | null {
    const at = [this.host.known().root, this.host.dataDir, ...this.host.folders().slice(0, 50)].filter((x): x is string => !!x && !/^[\\/]{2}/.test(x))
    const seen = [...new Set(at.map((x) => path.parse(path.resolve(x)).root))].map((r) => freeGb(r)).filter((x): x is number => x !== null)
    return seen.length ? Math.min(...seen) : null
  }

  async tick(): Promise<CopiesResult | null> {
    if (!this.due()) return null
    this.saved.lastRun = this.now()
    this.save()
    const r = await this.clean(true)
    if (r.removed) this.host.toast('info', `Cleaned up ${r.removed === 1 ? '1 finished work copy' : `${r.removed} finished work copies`} and freed ${sizeWords(r.bytes)}. The work is kept: see Settings, Work copies.`)
    return r
  }

  view(): CopiesView {
    return { copies: this.copies, history: [...this.saved.history].reverse().slice(0, 200), freeGb: this.lowest(), scanning: this.scanning, cleaning: !!this.run, scannedAt: this.scannedAt, trouble: this.trouble }
  }

  /** What Settings shows. Starts a look in the background when the last one is old; never waits for it. */
  show(refresh = false): CopiesView {
    if (!this.scan && !this.run && (refresh || !this.scannedAt || Date.now() - this.scannedAt > 5 * MINUTE)) void this.look().catch(() => undefined)
    return this.view()
  }

  look(): Promise<void> {
    return (this.scan ??= this.lookNow().finally(() => {
      this.scan = undefined
      this.scanning = null
      this.changed(true)
    }))
  }

  private async lookNow(): Promise<void> {
    const known = this.known()
    const all = (await repositories(this.host.folders())).flatMap((repo) => repo.worktrees.filter((w) => !w.main).map((w) => ({ repo, w, ours: madeHere(w, repo, known).ours })))
    // Its own copies first: those are what the person came to see.
    all.sort((a, b) => Number(b.ours) - Number(a.ours))
    const found: WorkCopy[] = new Array(all.length)
    this.scanning = { done: 0, total: all.length }
    this.changed(true)
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < all.length && !this.closed) {
        const i = next++
        const { repo, w } = all[i]
        const r = await inspect(w, repo, known, { stop: () => this.closed })
        const d = decide(r.facts, known.days, known.now)
        const key = folderKey(w.path)
        if (r.tree) this.sizes.set(key, { at: Date.now(), bytes: r.tree.bytes })
        found[i] = {
          path: w.path, repo: repo.main, branch: r.facts.branch, head: r.facts.head, ours: r.facts.ours, title: r.task?.title, ...d,
          bytes: this.sizes.get(key)?.bytes ?? null, lastActive: Number.isFinite(r.facts.lastActive) ? r.facts.lastActive : null,
        }
        this.scanning = { done: this.scanning!.done + 1, total: all.length }
        this.copies = found.filter(Boolean)
        this.changed()
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    if (this.closed) return
    this.copies = found.filter(Boolean)
    this.scannedAt = Date.now()
    this.changed(true)
    // The size of the ones that stay, one after the other, while nobody works.
    for (const c of this.copies) {
      if (!c.ours || c.bytes !== null || c.code === 'missing') continue
      if (this.closed || this.host.busy() || this.run) return
      try {
        c.bytes = (await look(c.path, () => this.closed || !!this.run)).bytes
        this.sizes.set(folderKey(c.path), { at: Date.now(), bytes: c.bytes })
        this.changed()
      } catch {
        /* not measured */
      }
    }
  }

  /** Removes what is safe, one after the other. Each is looked at in full again first; the first surprise ends the run. */
  clean(auto = false): Promise<CopiesResult> {
    return (this.run ??= this.cleanNow(auto).finally(() => {
      this.run = undefined
      this.changed(true)
    }))
  }

  private async cleanNow(auto: boolean): Promise<CopiesResult> {
    const out: CopiesResult = { removed: 0, bytes: 0, skipped: [] }
    this.trouble = undefined
    await this.recover()
    if (this.saved.journal) return { ...out, error: this.trouble }
    await this.look()
    this.changed(true)
    const hold = (): string | null => (this.closed ? 'The app is closing.' : auto && this.host.busy() ? 'Somebody started working.' : auto && cleanDays(this.host.days()) === null ? 'Cleaning up was turned off.' : null)
    for (const c of [...this.copies].filter((x) => x.verdict === 'safe')) {
      const wait = hold()
      if (wait) break
      const task = this.known().tasks.find((t) => folderKey(t.worktree.path) === folderKey(c.path))
      const entry: RemovedCopy = { id: uid('wc'), at: this.now(), path: c.path, repo: c.repo, branch: '', sha: '', bytes: 0, auto, title: task?.title, chatId: task?.chatId, taskId: task?.taskId }
      let r: Awaited<ReturnType<typeof removeCopy>>
      try {
        r = await removeCopy({ path: c.path, repo: c.repo }, {
          known: () => this.known(),
          hold,
          journal: (j) => {
            this.saved.journal = j
            return this.save()
          },
          record: (x) => {
            Object.assign(entry, x)
            this.saved.history.push(entry)
            if (this.save()) return true
            this.saved.history.pop()
            return false
          },
          between: this.between,
        })
      } catch (e) {
        r = { ok: false, why: (e as Error).message, stop: true }
      }
      if (entry.sha) this.host.onRemoved(entry)
      if (r.ok) {
        out.removed++
        out.bytes += r.bytes
        this.copies = this.copies.filter((x) => x !== c)
        this.sizes.delete(folderKey(c.path))
        this.changed()
        continue
      }
      out.skipped.push({ path: c.path, why: r.why })
      Object.assign(c, { verdict: 'keep', code: 'in-use', why: r.why })
      if (r.stop && !hold()) {
        out.error = this.trouble = r.why
        break
      }
      if (r.stop) break
    }
    return out
  }

  async back(id: string): Promise<{ ok: boolean; path?: string; error?: string }> {
    const r = this.saved.history.find((x) => x.id === id)
    if (!r) return { ok: false, error: 'It is not in the list any more.' }
    if (r.backAt && r.backPath && fs.existsSync(r.backPath)) return { ok: false, error: `It is back already, at ${r.backPath}.` }
    if (this.run) return { ok: false, error: 'Wait for the clean-up to finish.' }
    const free = freeGb(path.dirname(r.path))
    if (free !== null && free < MIN_FREE_GB) return { ok: false, error: `Only ${free} GB is free on that drive.` }
    const made = await bringBack(r)
    if (!made.ok) return made
    r.backAt = this.now()
    r.backPath = made.path
    this.save()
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
    await this.scan?.catch(() => undefined)
  }
}
