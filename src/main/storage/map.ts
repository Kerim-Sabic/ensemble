import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { keptFor, minutesWords, winnable, type DiskView, type Piece, type Pile, type StorageLine, type Writer } from '@shared/disk-map'
import { driveName, type Promised } from '@shared/storage'
import { sizeWords } from '@shared/work-copies'
import { finish, keyOf, network, there, warmKeys, win, within } from '../copy-base'
import { readJson, writeJson } from '../util'
import { CACHES, cacheRoot, dockerBytes, foldersSaid, programAt, runProgram, stranger, type Cache, type RunProgram } from './caches'
import { precious } from './guard'
import type { FromMapWorker, MapJob } from './map-worker'
import type { Storage } from './storage'
import { fileId, nothingFound, walk, type Big, type Found, type Root } from './walk'

// What fills the drives, in piles a person knows, each with what it costs to get back; and the presses that follow from
// it. Three rules: a program's cache goes by that program's own command; a file of the person's goes only when they said
// so for this one, to the recycle bin or to another drive; and nothing is called freed that the drive does not show.

/** What this system calls it. */
const BIN = process.platform === 'darwin' ? 'Trash' : 'recycle bin'
/**
 * Deleted, and the drive does not show it. A Mac takes a Time Machine snapshot every hour and keeps it for a day
 * (support.apple.com/en-us/102154): what was deleted can still be in one, so nothing else has to be filling the drive.
 */
export const unseenWords = (bytes: number, mac = process.platform === 'darwin'): string => `${sizeWords(bytes)} is gone, but the drive does not show more room${mac ? ' yet: a Time Machine snapshot can hold it for up to a day, or something else is filling it.' : ': something else is filling it.'}`
const MB = 1024 ** 2
const GB = 1024 ** 3
const DAY = 86_400_000
/** Smaller piles are not worth a line. */
const LEAST = 50 * MB
/** An allowed kind goes once a week when it is worth it, sooner when a drive is short. */
const ALWAYS_LEAST = 500 * MB
const OLD = 30 * DAY

export interface MapHost {
  dataDir: string
  demo: boolean
  storage: Storage
  home?: string
  env?: NodeJS.ProcessEnv
  folders(): string[]
  uses(): { dir: string; why: string }[]
  busy(): boolean
  changed(): void
  toast(level: 'info' | 'warn', text: string): void
  /** To the recycle bin. Rejects when that is not possible; it never deletes for good. */
  trash?(at: string): Promise<void>
  /** How long a command usually takes in a project, when that was seen. */
  usual?(project: string, command: string): number | null
  run?: RunProgram
  /** Checks: look here and nowhere else, in this thread. */
  roots?: Root[]
  writer?: () => Promise<Writer | null>
  caches?: readonly Cache[]
  /** Checks: from which size a file is large, and a pile worth a line. */
  sizes?: { big: number; least: number }
}

/** `dirs`: where a program said that it keeps its things. */
interface Kept { v: 2; dirs: Record<string, string[]>; at: number | null; found: Found; docker: number | null; always: string[]; waiting: string[]; cleaned: Record<string, number> }
export interface Result { ok: boolean; words: string }

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const idOf = (at: string): string => createHash('sha256').update(at).digest('hex').slice(0, 16)

/** The built thread, beside this program. */
function workerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['storage-worker.js', 'storage-worker.mjs'] : []) if (fs.existsSync(path.join(here, name))) return path.join(here, name)
  return null
}

/** Folders of the desk among the pieces. */
const DESK = 'desk:'
const realOf = (at: string): string => {
  try {
    const real = fs.realpathSync.native(at)
    return network(real) ? at : real
  } catch {
    return at
  }
}

/** A disk image is an installer in the folder downloads land in. Anywhere else it can hold somebody's things. */
const image = (at: string): boolean => /\.(?:iso|dmg)$/i.test(at) && !/[\\/]downloads[\\/]/i.test(at)

export class DiskMap {
  private kept: Kept
  private looking = false
  private readonly workers = new Set<Worker>()
  private readonly quit = new AbortController()
  /** A look that broke off is not begun again by every glance at the page. */
  private brokeAt = -Infinity
  private closed = false
  private who: Writer | null = null
  private whoAt = -Infinity
  private readonly pieces = new Map<string, Big & { dir?: boolean }>()
  /** What was shown as the same as another file, and that one: it has to be there still when the first is to go. */
  private readonly twins = new Map<string, Big>()
  private acting: Promise<unknown> = Promise.resolve()
  private readonly env: NodeJS.ProcessEnv
  private readonly home: string
  private readonly caches: readonly Cache[]
  /** The scripted team's computer, with the same presses. */
  private scripted: DiskView | null = null
  now = (): number => Date.now()

  constructor(private readonly host: MapHost) {
    this.env = host.env ?? process.env
    this.home = realOf(host.home ?? os.homedir())
    if (host.demo && !host.roots) this.scripted = demoView()
    this.caches = host.caches ?? CACHES
    const raw = readJson<Partial<Kept>>(this.file, {} as Partial<Kept>)
    const words = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => this.caches.some((c) => c.id === v)) : [])
    // What an older look found was found by other rules.
    const now = raw.v === 2 && !!raw.found && typeof raw.found === 'object'
    const dirs = raw.dirs && typeof raw.dirs === 'object' ? Object.fromEntries(Object.entries(raw.dirs).filter(([, d]) => Array.isArray(d) && d.every((x) => typeof x === 'string' && path.isAbsolute(x)))) : {}
    this.kept = { v: 2, dirs, at: now && Number.isFinite(raw.at) ? raw.at! : null, found: { ...nothingFound(), ...(now ? raw.found : {}) }, docker: Number.isFinite(raw.docker) ? raw.docker! : null, always: words(raw.always), waiting: words(raw.waiting), cleaned: raw.cleaned && typeof raw.cleaned === 'object' ? raw.cleaned : {} }
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'disk-map.json')
  }
  private save(): void {
    writeJson(this.file, this.kept)
  }
  private one<T>(f: () => Promise<T>): Promise<T> {
    const mine = this.acting.then(f, f)
    this.acting = mine.catch(() => undefined)
    return mine
  }

  // ───────────── looking ─────────────

  /** Caches first: they are what a press can win, and they are counted in seconds. */
  private quick(): Root[] {
    if (this.host.roots) return this.host.roots.filter((r) => r.how === 'sum')
    const { home, env } = this
    const out: Root[] = [{ id: 'ours', dir: this.host.dataDir, how: 'sum' }]
    for (const a of this.host.storage.places()) out.push({ id: 'ours', dir: a, how: 'sum' })
    for (const c of this.caches) for (const dir of this.kept.dirs[c.id] ?? cacheRoot(c, env, home)) out.push({ id: `cache:${c.id}`, dir, how: 'sum' })
    return out
  }
  /** Where they really are. Through a link or a second name of a drive one file would look like two. */
  private async real(roots: Root[]): Promise<Root[]> {
    return Promise.all(roots.map(async (r) => {
      const dir = await fs.promises.realpath(r.dir).catch(() => r.dir)
      return { ...r, dir: network(dir) ? r.dir : dir }
    }))
  }
  /** Last: these hold the most files and tell a person the least. */
  private temps(): Root[] {
    return this.host.roots ? [] : [{ id: 'claude-temp', dir: path.join(os.tmpdir(), 'claude'), how: 'sum' }, { id: 'temp', dir: os.tmpdir(), how: 'sum' }]
  }

  private async slow(): Promise<Root[]> {
    if (this.host.roots) return this.host.roots.filter((r) => r.how === 'sort')
    const { home } = this
    const out: Root[] = []
    if (win) {
      for (const x of ['Local', 'Roaming', 'LocalLow']) out.push({ id: 'data', dir: path.join(home, 'AppData', x), how: 'sort' })
      out.push({ id: 'home', dir: home, how: 'sort' })
      for (const d of await this.host.storage.drives()) out.push({ id: 'drive', dir: d, how: 'sort' })
    } else {
      for (const x of ['Caches', 'Application Support', 'Containers', 'Developer']) out.push({ id: 'data', dir: path.join(home, 'Library', x), how: 'sort' })
      out.push({ id: 'home', dir: home, how: 'sort' }, { id: 'drive', dir: '/Applications', how: 'sort' })
    }
    for (const f of this.host.folders()) if (!network(f)) out.push({ id: 'home', dir: f, how: 'sort' })
    return out
  }

  /** Folders of cloud programs that fetch their list while they are read. OneDrive keeps its own on the drive. */
  private async onDemand(): Promise<string[]> {
    if (this.host.roots) return []
    if (process.platform === 'darwin') return ['CloudStorage', 'Mobile Documents'].map((x) => finish(path.join(this.home, 'Library', x)))
    if (!win) return []
    const text = await new Promise<string>((done) => execFile('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\SyncRootManager', '/s'], { windowsHide: true, timeout: 10_000, maxBuffer: 4 * MB }, (_e, out) => done(String(out || ''))))
    const out: string[] = []
    let onedrive = false
    for (const l of text.split(/\r?\n/)) {
      if (/^HKEY/.test(l)) onedrive = /\\SyncRootManager\\OneDrive!/i.test(l)
      const at = /^\s+S-1-\S+\s+REG_SZ\s+(.+)$/.exec(l)?.[1]?.trim()
      if (at && !onedrive) out.push(finish(at))
    }
    return out
  }

  /** Looks again, unless it does already. Settles when the whole look is over. */
  async look(): Promise<void> {
    if (this.looking || this.closed || (this.host.demo && !this.host.roots)) return
    this.looking = true
    this.host.changed()
    try {
      void this.docker()
      const part = (found: Found): void => {
        this.kept.found = this.merge(found)
        this.host.changed()
      }
      // Side by side: what a press can win, and the large things near the top of every drive. Neither waits for the other.
      const quick = await this.real(this.quick())
      const temps = await this.real(this.temps())
      const pairs = this.kept.found.pairs
      let a = nothingFound()
      let b = nothingFound()
      const both = (): void => part({ ...b, sums: a.sums, seen: a.seen + b.seen })
      const [first, rest] = await Promise.all([
        this.walkIt({ roots: quick, skip: [] }, (f) => (a = f, both())),
        Promise.all([this.slow().then((x) => this.real(x)), this.onDemand()]).then(([roots, skip]) => this.walkIt({ roots, pairs, skip: [...skip, ...[...quick, ...temps].map((r) => finish(path.resolve(r.dir)))] }, (f) => (b = f, both()))),
      ])
      if (!first || !rest || this.closed) {
        this.brokeAt = performance.now()
        return
      }
      const most = { ...rest, sums: first.sums, seen: first.seen + rest.seen }
      this.kept.found = most
      this.twins.clear()
      this.kept.at = this.now()
      this.save()
      this.host.changed()
      const last = await this.walkIt({ roots: temps, skip: [] }, (f) => part({ ...most, sums: { ...first.sums, ...f.sums }, seen: most.seen + f.seen }))
      if (!last || this.closed) return
      const found = { ...most, sums: { ...first.sums, ...last.sums }, seen: most.seen + last.seen }
      this.kept.found = found
      this.kept.at = this.now()
      this.save()
    } finally {
      this.looking = false
      if (!this.closed) this.host.changed()
    }
  }

  /** While it looks, what was known before stays until something newer is there. */
  private merge(f: Found): Found {
    const was = this.kept.found
    if (this.kept.at === null) return f
    return { ...was, seen: f.seen, sums: { ...was.sums, ...f.sums } }
  }

  private walkIt(job: MapJob, part: (f: Found) => void): Promise<Found | null> {
    const file = this.host.roots ? null : workerFile()
    if (!file) {
      return walk(job.roots, { skip: new Set(job.skip), pairs: job.pairs, big: this.host.sizes?.big, progress: part, rest: async () => {
        await new Promise((r) => setImmediate(r))
        return !this.closed
      } })
    }
    return new Promise((done) => {
      const w = new Worker(file, { workerData: job, resourceLimits: { maxOldGenerationSizeMb: 512 } })
      this.workers.add(w)
      w.unref()
      w.on('message', (m: FromMapWorker) => {
        if (m.ev === 'part') return part(m.found)
        done(m.found)
        void w.terminate()
      })
      w.on('error', (e) => {
        console.error('[storage] looking:', e.message)
        done(null)
      })
      w.on('exit', () => {
        this.workers.delete(w)
        done(null)
      })
    })
  }

  private get least(): number {
    return this.host.sizes?.least ?? LEAST
  }
  private get run(): RunProgram {
    return this.host.run ?? runProgram
  }

  /** Docker says itself what it holds. It is asked, never started. */
  private async docker(): Promise<void> {
    if (!this.caches.some((c) => c.id === 'docker')) return
    const r = await this.run(['docker', 'system', 'df', '--format', 'json'], this.host.dataDir, 30_000)
    this.kept.docker = r.ok ? dockerBytes(r.out) : null
    this.host.changed()
  }

  private async asking(): Promise<void> {
    if (performance.now() - this.whoAt < 60_000 || (this.host.demo && !this.host.writer)) return
    this.whoAt = performance.now()
    this.who = await (this.host.writer ?? (() => import('./writers').then((w) => w.writer())))().catch(() => null)
    this.host.changed()
  }

  // ───────────── what is shown ─────────────

  private bytesOf(c: Cache): number {
    return c.id === 'docker' ? this.kept.docker ?? 0 : this.kept.found.sums[`cache:${c.id}`]?.bytes ?? 0
  }

  private piece(b: Big, offer: boolean, more: Partial<Piece> = {}): Piece {
    const id = idOf(b.at)
    if (offer) this.pieces.set(id, b)
    return { id, name: path.basename(b.at), bytes: b.bytes, at: b.at, changed: b.changed || undefined, offer, ...more }
  }

  /** What the piles do not explain: not looked at yet, and in the end what no program is let into. */
  private unseen(used: number, piles: Pile[]): Pile[] {
    // Docker's share lies in a file that is counted with the programs.
    const left = used - piles.reduce((n, p) => n + (p.id === 'cache:docker' ? 0 : p.bytes), 0)
    if (left < GB) return []
    const yet = this.looking || this.kept.at === null
    return [{ id: 'unseen', cls: 'rest', title: yet ? 'Not looked at yet' : win ? 'Windows, and what only it may open' : 'The system, and what only it may open', bytes: left, cost: yet ? 'Large things are looked for first, so this gets smaller while you wait.' : 'Its own files, its restore points and other people’s folders. Its own settings can make them smaller.', pieces: [] }]
  }

  private piles(): Pile[] {
    const f = this.kept.found
    const out: Pile[] = []
    const programs = new Map<string, boolean>()
    this.pieces.clear()
    const ours = f.sums.ours?.bytes ?? 0
    const promised = this.promised()
    if (ours > this.least || promised.length) {
      out.push({
        id: 'ours', cls: 'ours', title: 'What Ensemble keeps', bytes: ours, cost: `Chats, results and temporary work. What is finished with goes by itself.${promised.length ? ' What is listed here was promised some more days. You can let it go now.' : ''}`,
        pieces: promised.slice(0, 12).map((k) => ({ id: DESK + k.id, name: k.name, bytes: k.bytes, at: k.dir, offer: true, folder: true, stays: keptFor(k.days) })), more: Math.max(0, promised.length - 12),
      })
    }
    for (const c of this.caches) {
      const bytes = this.bytesOf(c)
      if (bytes < this.least) continue
      const name = c.command[0]
      if (!programs.has(name)) programs.set(name, !!this.host.run || !!programAt(name, this.env))
      out.push({
        id: `cache:${c.id}`, cls: programs.get(name) ? 'again' : 'rest', title: c.title, bytes, cost: programs.get(name) ? c.cost : `${name} itself is not on this computer any more, so nothing cleans this up.`, pieces: [],
        ...(programs.get(name) ? { clean: { command: c.command.join(' '), removes: c.removes, doc: c.doc, always: this.kept.always.includes(c.id), ...(this.kept.waiting.includes(c.id) ? { waits: true } : {}) } } : {}),
      })
    }
    for (const packages of [true, false]) {
      const made = f.made.filter((m) => m.packages === packages)
      const by = new Map<string, Big>()
      for (const m of made) {
        const have = by.get(m.project) ?? { at: m.project, bytes: 0, changed: 0 }
        by.set(m.project, { ...have, bytes: have.bytes + m.bytes, changed: Math.max(have.changed, m.changed) })
      }
      const projects = [...by.values()].sort((a, b) => b.bytes - a.bytes)
      const bytes = projects.reduce((n, p) => n + p.bytes, 0)
      if (bytes < this.least) continue
      const old = projects.filter((p) => p.changed && this.now() - p.changed > OLD)
      const known = projects.map((p) => (packages ? ['npm ci', 'npm install', 'pnpm install'] : ['npm run build', 'npm test', 'cargo build']).map((c) => this.host.usual?.(p.at, c) ?? null).find((x) => x !== null) ?? null).filter((x): x is number => x !== null)
      const time = known.length ? ` For ${known.length === projects.length ? 'all of them' : count(known.length, 'project')} that takes ${minutesWords(known.reduce((a, b) => a + b, 0))}.` : ''
      out.push({
        id: packages ? 'packages' : 'builds', cls: 'yours', title: `${packages ? 'Installed packages' : 'Build results'} of ${count(projects.length, 'project')}`, bytes,
        cost: `${packages ? 'Can be made again with one install in each project.' : 'Can be made again with one build in each project.'}${time}${old.length ? ` ${sizeWords(old.reduce((n, p) => n + p.bytes, 0))} of it was not touched for a month.` : ''}`,
        pieces: projects.slice(0, 8).map((p) => this.piece(p, false)), more: Math.max(0, projects.length - 8),
      })
    }
    const free = (b: Big): boolean => !this.useOf(b.at)
    const installers = f.installers.filter((x) => this.now() - x.changed > 7 * DAY && free(x) && this.personal(x.at) && !image(x.at))
    const sum = (x: Big[]): number => x.reduce((n, b) => n + b.bytes, 0)
    if (sum(installers) > this.least) out.push({ id: 'installers', cls: 'yours', title: count(installers.length, 'installer') + ' from earlier', bytes: sum(installers), cost: 'Programs stay when their installers go. Each can be downloaded again from its maker.', pieces: installers.slice(0, 12).map((b) => this.piece(b, true)), more: Math.max(0, installers.length - 12) })
    const big = f.big.filter((b) => this.personal(b.at) && !precious(path.basename(b.at), { size: b.bytes, blocks: 1, isFile: () => true }))
    if (big.length) {
      const twins = new Map<string, Big>()
      for (const g of f.same) {
        const [first, ...rest] = big.filter((b) => g.includes(b.at)).sort((x, y) => x.changed - y.changed)
        for (const b of rest) twins.set(b.at, first)
      }
      for (const [at, other] of twins) this.twins.set(idOf(at), other)
      out.push({ id: 'big', cls: 'yours', title: `${count(big.length, 'large file')} of yours`, bytes: sum(big), cost: `Only you know what they are worth.${twins.size ? ` ${count(twins.size, 'is', 'are')} there twice.` : ''}`, pieces: big.slice(0, 20).map((b) => this.piece(b, true, twins.has(b.at) ? { twin: twins.get(b.at)!.at } : {})), more: Math.max(0, big.length - 20) })
    }
    const claude = f.sums['claude-temp']?.bytes ?? 0
    if (claude > this.least) out.push({ id: 'claude-temp', cls: 'rest', title: 'What Claude’s commands left in the temp folder', bytes: claude, cost: 'From before Ensemble gave commands a temp folder of their own. New ones end by themselves.', pieces: [] })
    const temp = f.sums.temp?.bytes ?? 0
    if (temp > this.least) out.push({ id: 'temp', cls: 'rest', title: 'Temporary files of other programs', bytes: temp, cost: `${win ? 'Windows' : 'The system'} cleans these up itself when that is on in its own storage settings.`, pieces: [] })
    const apps = f.areas.filter((a) => this.isProgram(a.at))
    if (sum(apps as Big[]) > GB) out.push({ id: 'programs', cls: 'rest', title: 'Programs, games and their data', bytes: apps.reduce((n, a) => n + a.bytes, 0), cost: 'Goes when you remove the program in the system’s own settings.', pieces: apps.slice(0, 8).map((a) => this.piece({ ...a, changed: 0 }, false)), more: Math.max(0, apps.length - 8) })
    const bigSum = new Set(big.map((b) => b.at))
    const rest = f.areas.filter((a) => !this.isProgram(a.at)).map((a) => ({ ...a, bytes: a.bytes - f.big.filter((b) => bigSum.has(b.at) && within(finish(b.at), finish(a.at))).reduce((n, b) => n + b.bytes, 0) - installers.filter((b) => within(finish(b.at), finish(a.at))).reduce((n, b) => n + b.bytes, 0) })).filter((a) => a.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    const restBytes = rest.reduce((n, a) => n + a.bytes, 0)
    if (restBytes > this.least) out.push({ id: 'folders', cls: 'rest', title: 'Everything else in your folders', bytes: restBytes, cost: 'Many smaller files.', pieces: rest.slice(0, 8).map((a) => this.piece({ ...a, changed: 0 }, false)), more: Math.max(0, rest.length - 8) })
    const order = { again: 0, yours: 1, ours: 2, rest: 3 }
    return out.sort((a, b) => order[a.cls] - order[b.cls] || b.bytes - a.bytes)
  }

  /** In a folder of the person's own, not in one a program looks after. */
  private personal(at: string): boolean {
    const p = finish(at)
    const home = finish(this.home)
    if (p.split(/[\\/]/).some((x) => /^(?:\$recycle\.bin|\.trash|\.trashes|steamapps|epic games|xboxgames|wsl|virtualbox vms|hyper-v|ensemble|ollama|\.ollama)$/i.test(x))) return false
    if (within(p, home)) {
      const first = p.slice(home.length + 1).split(/[\\/]/)[0]
      return !first.startsWith('.') && !/^(?:appdata|library|scoop|miniconda3|anaconda3|miniforge3)$/i.test(first)
    }
    return !this.isProgram(at)
  }
  private isProgram(at: string): boolean {
    const p = finish(at)
    const home = finish(this.home)
    if (within(p, home)) return /^(?:\.|appdata|library|scoop|miniconda3|anaconda3|miniforge3)/i.test(p.slice(home.length + 1))
    return /^(?:program files(?: \(x86\))?|programdata|applications|windowsapps|xboxgames|steam|steamlibrary|epic games|games|wsl|\..*)$/i.test(p.split(/[\\/]/).filter(Boolean).slice(win ? 1 : 0)[0] || '')
  }

  /** Answers from what is known, and looks again when that is old. */
  async view(again = false): Promise<DiskView> {
    if (this.scripted) return structuredClone(this.scripted)
    const s = this.host.storage
    const disks = this.host.roots ? [] : (await s.drives()).map(finish)
    await s.glance([this.host.dataDir, this.home, ...disks, ...this.host.folders()])
    const { drives, did } = s.view()
    if (again || ((this.kept.at === null || this.now() - this.kept.at > DAY) && performance.now() - this.brokeAt > 10 * 60_000)) void this.look().catch((e: Error) => console.error('[storage]', e.message))
    const fills = drives.some((d) => d.perHour > GB || d.level === 'tight' || d.level === 'full')
    if (fills) void this.asking()
    const piles = this.piles()
    piles.push(...this.unseen(drives.filter((d) => disks.includes(finish(d.at))).reduce((n, d) => n + d.size - d.free, 0), piles))
    return {
      drives: drives.map(({ at, name, free, size, level, perHour }) => ({ at, name, free, size, level, perHour })), did: did.map((d) => ({ at: d.at, bytes: d.bytes, words: d.words })), piles,
      others: (await s.roomyDrives()).map((d) => ({ name: driveName(d.root), at: d.root, free: d.free })), lookedAt: this.kept.at, looking: this.looking, seen: this.kept.found.seen, writer: fills ? this.who : null,
    }
  }

  /** Folders whose days are not over, on the drives that are short. */
  private promised(): (Promised & { drive: string })[] {
    return this.host.storage.view().drives.filter((d) => d.level === 'full' || d.level === 'tight').flatMap((d) => d.kept.map((k) => ({ ...k, drive: d.name }))).filter((k) => k.bytes >= this.least)
  }

  /** For the sidebar: only what is known already. */
  line(): StorageLine | null {
    if (this.scripted) return null
    const v = this.host.storage.view()
    const short = v.drives.filter((d) => d.level === 'full' || d.level === 'tight').sort((a, b) => a.free - b.free)[0]
    if (!short) return null
    const [first, ...others] = this.promised().filter((k) => k.drive === short.name)
    return { name: short.name, free: short.free, level: short.level, win: winnable({ piles: this.piles() }), ...(first ? { kept: { name: first.name, bytes: first.bytes, days: first.days, others: others.length } } : {}) }
  }

  // ───────────── one press: a program's cache ─────────────

  always(id: string, on: boolean): void {
    const shown = this.scripted?.piles.find((p) => p.id === `cache:${id}`)?.clean
    if (shown) {
      shown.always = on
      this.host.changed()
    }
    if (this.scripted || !this.caches.some((c) => c.id === id)) return
    this.kept.always = [...this.kept.always.filter((x) => x !== id), ...(on ? [id] : [])]
    this.save()
    this.host.changed()
  }

  clean(id: string): Promise<Result> {
    const c = this.caches.find((x) => x.id === id)
    if (this.scripted) return this.play(`cache:${id}`)
    if (!c) return Promise.resolve({ ok: false, words: 'There is nothing to clean here.' })
    return this.one(async () => (c.waits && this.host.busy() ? this.later(id) : this.cleanNow(c)))
  }

  /** A press in the demo: the invented drive gets its room. */
  private async play(pile: string, piece?: string, to?: string): Promise<Result> {
    const v = this.scripted!
    const p = v.piles.find((x) => x.id === pile || (piece && x.pieces.some((y) => y.id === piece && y.offer)))
    const x = piece ? p?.pieces.find((y) => y.id === piece) : undefined
    if (!p || (piece && !x)) return { ok: false, words: 'That is not on the list any more. Look again.' }
    await new Promise((r) => setTimeout(r, 900))
    const bytes = x?.bytes ?? p.bytes
    if (x) {
      p.pieces = p.pieces.filter((y) => y !== x)
      p.bytes -= bytes
      p.title = p.title.replace(/^\d+/, String(p.pieces.length))
    } else p.bytes = 0
    if (!p.bytes || (x && !p.pieces.length)) v.piles = v.piles.filter((y) => y !== p)
    if (!x || to) v.drives[0].free += bytes
    const there = v.drives.find((d) => d.at === to)
    if (there) there.free -= bytes
    if (!x) v.did.unshift({ at: Date.now(), bytes, words: `${p.title}: cleaned with its own command` })
    this.host.changed()
    if (!x) return { ok: true, words: `Freed ${sizeWords(bytes)}.` }
    return { ok: true, words: to ? `“${x.name}” is now on ${driveName(to)}. C: has ${sizeWords(bytes)} more room.` : `“${x.name}” is in the ${BIN}. The ${sizeWords(bytes)} are free once you empty it.` }
  }

  private later(id: string): Result {
    if (!this.kept.waiting.includes(id)) this.kept.waiting.push(id)
    this.save()
    this.host.changed()
    return { ok: true, words: 'It runs as soon as nobody works: an install that is under way needs these files.' }
  }

  /** Where the program really keeps them, as it says itself, or why its command is not run there. */
  private async placesOf(c: Cache, cwd: string): Promise<string[] | { why: string }> {
    const name = c.command[0]
    const no = async (dirs: string[]): Promise<{ why: string } | null> => {
      const other = await stranger(c, dirs)
      if (other) return { why: `Not cleaned: “${other.name}” in ${other.dir} is not ${name}’s, and ${c.command.join(' ')} could delete it. Move it somewhere else first.` }
      const use = this.host.uses().find((u) => u.dir && dirs.some((d) => within(finish(path.resolve(u.dir)), finish(path.resolve(d))) || within(keyOf(u.dir), keyOf(d))))
      return use ? { why: `Not cleaned: ${use.why} works in ${name}’s folder.` } : null
    }
    // Where it is by all that is known, before the program is even asked.
    const known = cacheRoot(c, this.env, this.home)
    const why = await no(known)
    if (why || !c.ask) return why ?? known
    const said = await this.run(c.ask, cwd, 60_000, this.quit.signal)
    const dirs = said.ok ? foldersSaid(c, said.out) : []
    if (!dirs.length) return { why: `Not cleaned: ${name} did not say which folder it uses.` }
    return (await no(dirs)) ?? dirs
  }
  private async sumOf(dirs: readonly string[]): Promise<{ bytes: number; files: number }> {
    const f = await this.walkIt({ roots: dirs.map((dir) => ({ id: 'x', dir, how: 'sum' as const })), skip: [] }, () => undefined)
    return f?.sums.x ?? { bytes: 0, files: 0 }
  }

  private async cleanNow(c: Cache): Promise<Result> {
    this.kept.waiting = this.kept.waiting.filter((x) => x !== c.id)
    // An empty folder of the app's own: no project's settings change what the command does.
    const cwd = path.join(this.host.dataDir, 'empty')
    await fs.promises.mkdir(cwd, { recursive: true })
    const places = await this.placesOf(c, cwd)
    if (!Array.isArray(places)) {
      // Allowed for good, it is tried again after its week.
      this.kept.cleaned[c.id] = this.now()
      this.save()
      this.host.changed()
      return { ok: false, words: places.why }
    }
    const looked = (this.kept.dirs[c.id] ?? cacheRoot(c, this.env, this.home)).map(finish)
    // Somewhere else than where it was looked for: what is there is counted first.
    const before = places.every((d) => looked.includes(finish(d))) ? this.bytesOf(c) : (await this.sumOf(places)).bytes
    if (c.ask) this.kept.dirs[c.id] = places
    const at = places[0] ?? this.host.dataDir
    const was = await this.host.storage.freeAt(at)
    const r = await this.run(c.command, cwd, 10 * 60_000, this.quit.signal)
    const is = await this.host.storage.freeAt(at)
    let left = 0
    if (c.id === 'docker') {
      await this.docker()
      left = this.kept.docker ?? 0
    } else {
      this.kept.found.sums[`cache:${c.id}`] = await this.sumOf(places)
      left = this.bytesOf(c)
    }
    this.kept.cleaned[c.id] = this.now()
    this.save()
    const gone = Math.max(0, before - left)
    const shown = Math.min(gone, Math.max(0, is - was))
    if (shown > 0) this.host.storage.wrote(shown, `${c.title}: cleaned with its own command`)
    this.host.changed()
    if (!r.ok) return { ok: false, words: `${c.command[0]} could not finish: ${r.why}${shown > MB ? ` ${sizeWords(shown)} was freed.` : ''}` }
    if (gone > MB && shown < gone / 2 && c.inside) return { ok: true, words: `Docker gave up ${sizeWords(gone)}. It keeps that room for itself inside its own file, so the drive shows ${shown > MB ? `only ${sizeWords(shown)} more` : 'no more'} for now.` }
    return { ok: true, words: shown > MB ? `Freed ${sizeWords(shown)}.` : gone > MB ? unseenWords(gone) : 'There was nothing it could let go.' }
  }

  /** What the person allowed for good, and what waited for a quiet moment. */
  async tick(short: boolean): Promise<void> {
    if (this.closed || this.host.busy() || (this.host.demo && !this.host.roots)) return
    // A short drive is worth a look of its own, so the person finds the answer and not a search.
    if (short && (this.kept.at === null || Math.abs(this.now() - this.kept.at) > DAY)) void this.look().catch(() => undefined)
    for (const id of [...this.kept.waiting]) {
      const c = this.caches.find((x) => x.id === id)!
      // Work can have begun while the one before was cleaned.
      const r = await this.one(async () => (this.closed || this.host.busy() ? null : this.cleanNow(c)))
      if (!r) return
      this.host.toast(r.ok ? 'info' : 'warn', `${c.title}: ${r.words}`)
    }
    for (const c of this.caches) {
      if (!this.kept.always.includes(c.id) || this.bytesOf(c) < ALWAYS_LEAST || this.closed || this.host.busy()) continue
      const last = this.kept.cleaned[c.id]
      // A clock set back or ahead makes it late, never often.
      if (last !== undefined && this.now() - last < (short ? DAY : 7 * DAY)) continue
      if (!(await this.one(async () => (this.closed || this.host.busy() ? null : this.cleanNow(c))))) return
    }
  }

  // ───────────── the person's own: one at a time, only when they said so ─────────────

  private useOf(at: string): string | null {
    const p = finish(path.resolve(at))
    const u = this.host.uses().find((x) => x.dir && (within(finish(path.resolve(x.dir)), p) || within(keyOf(x.dir), p)))
    return u ? `It is in use by ${u.why}.` : null
  }

  /** The very file that was shown, unchanged, reached through no link, and nothing that must never go. */
  private async mine(id: string): Promise<{ b: Big } | { why: string }> {
    const b = this.pieces.get(id)
    if (!b) return { why: 'That is not on the list any more. Look again.' }
    const st = await fs.promises.lstat(b.at).catch(() => null)
    if (!st?.isFile()) return { why: 'It is not there any more.' }
    if (Math.abs(st.mtimeMs - b.changed) > 1 || st.size !== b.size) return { why: 'It changed since the last look. Look again first.' }
    const real = await fs.promises.realpath(b.at).catch(() => '')
    if (finish(real) !== finish(b.at)) return { why: 'It lies behind a link, so it stays.' }
    const no = precious(path.basename(b.at), st) ?? (!this.personal(b.at) ? 'it belongs to a program' : image(b.at) ? 'it is a disk image, which can hold anything' : null)
    if (no) return { why: `It stays: ${no}.` }
    const used = this.useOf(b.at)
    return used ? { why: used } : { b }
  }

  private dropped(at: string): void {
    const f = this.kept.found
    f.big = f.big.filter((x) => x.at !== at)
    f.installers = f.installers.filter((x) => x.at !== at)
    this.save()
    this.host.changed()
  }

  /** The other of two that were shown as the same: a file of its own, where it was and as it was. */
  private async twinThere(b: Big, other: Big): Promise<boolean> {
    const st = await fs.promises.lstat(other.at).catch(() => null)
    if (!st?.isFile() || st.size !== other.size || Math.abs(st.mtimeMs - other.changed) > 1) return false
    const [one, two] = [fileId(b.at), fileId(other.at)]
    return one !== two && two === other.file && finish(await fs.promises.realpath(other.at).catch(() => '')) === finish(other.at)
  }

  trash(id: string): Promise<Result> {
    if (this.scripted) return this.play('', id)
    return this.one(async () => {
      if (id.startsWith(DESK) && this.host.trash) return this.host.storage.toBin(id.slice(DESK.length), this.host.trash)
      const m = await this.mine(id)
      if ('why' in m) return { ok: false, words: m.why }
      if (!this.host.trash) return { ok: false, words: `There is no ${BIN} here.` }
      const other = this.twins.get(id)
      if (other && !(await this.twinThere(m.b, other))) {
        // Said once. After that it is a file like any other, and theirs to decide about.
        this.twins.delete(id)
        const f = this.kept.found
        f.same = f.same.filter((g) => !g.includes(m.b.at) || !g.includes(other.at))
        this.save()
        this.host.changed()
        return { ok: false, words: `It stays: ${other.at}, which was the same, is gone or has changed. So this may be the only one now. If it should go all the same, press again.` }
      }
      try {
        await this.host.trash(m.b.at)
      } catch {
        return { ok: false, words: `It was left where it is: ${win ? 'Windows' : 'the system'} could not put it into the ${BIN}. A program may have it open, or it is too large for it.` }
      }
      if (await there(m.b.at)) return { ok: false, words: `It is still there: the ${BIN} did not take it.` }
      this.dropped(m.b.at)
      return { ok: true, words: `“${path.basename(m.b.at)}” is in the ${BIN}. The ${sizeWords(m.b.bytes)} are free once you empty it.` }
    })
  }

  moveTo(id: string, drive: string): Promise<Result> {
    if (this.scripted) return this.play('', id, drive)
    return this.one(async () => {
      const m = await this.mine(id)
      if ('why' in m) return { ok: false, words: m.why }
      const to = (await this.host.storage.roomyDrives()).find((d) => finish(d.root) === finish(drive))
      if (!to) return { ok: false, words: 'That drive has no room for it now.' }
      const name = path.basename(m.b.at)
      const from = path.basename(path.dirname(m.b.at))
      const dir = path.join(to.root, 'From ' + driveName(m.b.at).replace(/[:“”]/g, ''), /^[a-z]:$|^$/i.test(from) ? '' : from)
      await warmKeys([m.b.at])
      const r = await this.host.storage.moveFile(m.b.at, path.join(dir, name))
      if (!r.ok) return { ok: false, words: r.why }
      this.dropped(m.b.at)
      return { ok: true, words: `“${name}” is now in ${dir}. ${r.bytes ? `${driveName(m.b.at)} has ${sizeWords(r.bytes)} more room.` : 'The old one could not be taken away yet, a program has it open. That is done at the next start.'}` }
    })
  }

  async dispose(): Promise<void> {
    this.closed = true
    this.quit.abort()
    await Promise.all([...this.workers].map((w) => w.terminate()))
    // A long copy does not hold the app open: it is written down, and put right at the next start.
    await Promise.race([this.acting.catch(() => undefined), new Promise((r) => setTimeout(r, 3000).unref())])
  }
}

/** The scripted team shows an invented computer and never looks at the real one. */
export function demoView(): DiskView {
  const at = Date.now()
  const day = (n: number): number => at - n * DAY
  const p = (name: string, gb: number, dir: string, days: number, more: Partial<Piece> = {}): Piece => ({ id: name, name, bytes: gb * GB, at: `${dir}\\${name}`, changed: day(days), offer: true, ...more })
  const cache = (id: string, gb: number, always = false): Pile => {
    const c = CACHES.find((x) => x.id === id)!
    return { id: `cache:${id}`, cls: 'again', title: c.title, bytes: gb * GB, cost: c.cost, pieces: [], clean: { command: c.command.join(' '), removes: c.removes, doc: c.doc, always } }
  }
  return {
    drives: [{ at: 'C:\\', name: 'C:', free: 46 * GB, size: 931 * GB, level: 'tight', perHour: 3 * GB }, { at: 'D:\\', name: 'D:', free: 402 * GB, size: 931 * GB, level: 'ok', perHour: 0 }],
    others: [{ name: 'D:', at: 'D:\\', free: 402 * GB }],
    did: [{ at: day(0.2), bytes: 6.4 * GB, words: '3 finished work copies' }, { at: day(2), bytes: 2.1 * GB, words: '14 finished temporary folders' }, { at: day(5), bytes: 3.8 * GB, words: 'Downloads npm keeps: cleaned with its own command' }],
    piles: [
      cache('npm', 11.2, true), cache('docker', 8.6), cache('uv', 5.3), cache('pip', 1.9),
      { id: 'packages', cls: 'yours', title: 'Installed packages of 9 projects', bytes: 14 * GB, cost: 'Can be made again with one install in each project. For 3 projects that takes about 4 minutes. 9.1 GB of it was not touched for a month.', more: 5, pieces: [p('bakery-website', 3.1, 'C:\\Projects', 64, { offer: false }), p('northwind-shop', 2.7, 'C:\\Projects', 1, { offer: false }), p('tax-calculator', 2.2, 'C:\\Projects', 91, { offer: false }), p('chess-club', 1.6, 'C:\\Projects', 40, { offer: false })] },
      { id: 'big', cls: 'yours', title: '4 large files of yours', bytes: 31 * GB, cost: 'Only you know what they are worth. 1 is there twice.', pieces: [p('wedding-raw.mov', 14.2, 'C:\\Videos', 210), p('screen-recording.mp4', 7.9, 'C:\\Videos', 33), p('trade-fair.mov', 4.6, 'C:\\Videos', 120), p('trade-fair (1).mov', 4.6, 'C:\\Downloads', 118, { twin: 'C:\\Videos\\trade-fair.mov' })] },
      { id: 'installers', cls: 'yours', title: '3 installers from earlier', bytes: 4.4 * GB, cost: 'Programs stay when their installers go. Each can be downloaded again from its maker.', pieces: [p('photo-studio-setup.exe', 2.6, 'C:\\Downloads', 150), p('printer-driver.msi', 1.1, 'C:\\Downloads', 88), p('music-player-setup.exe', 0.7, 'C:\\Downloads', 61)] },
      { id: 'ours', cls: 'ours', title: 'What Ensemble keeps', bytes: 3.2 * GB, cost: 'Chats, results and temporary work. What is finished with goes by itself. What is listed here was promised some more days. You can let it go now.', pieces: [p('trade-fair-render', 2.1, 'C:\\Ensemble\\temporary', 1, { changed: undefined, folder: true, stays: keptFor(2) })] },
      { id: 'programs', cls: 'rest', title: 'Programs, games and their data', bytes: 412 * GB, cost: 'Goes when you remove the program in the system’s own settings.', more: 21, pieces: [] },
      { id: 'folders', cls: 'rest', title: 'Everything else in your folders', bytes: 118 * GB, cost: 'Many smaller files.', more: 6, pieces: [] },
    ],
    lookedAt: at - 12 * 60_000, looking: false, seen: 184_203, writer: { name: 'node', perMinute: 0.05 * GB, folder: 'C:\\Projects\\northwind-shop\\tmp' },
  }
}
