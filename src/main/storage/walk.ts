import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { nodeLister, type Ent, type Lister } from './lister'

// Looks through folders for what fills them. Names and sizes; only large files of the same length are opened, for a moment.
// No link is entered, and a file that is only online is never touched, so looking downloads nothing. Runs in a thread of its own (map-worker.ts).

export interface Root {
  /** 'cache:npm', 'home', 'drive'… */
  id: string
  dir: string
  /** `sum`: one number for all of it. `sort`: sorted into kinds. */
  how: 'sum' | 'sort'
}

export interface Big { at: string; bytes: number; changed: number; /** Its length: what is acted on later has to be the same file. */ size?: number }
export interface Made { /** The project it belongs to. */ project: string; name: string; bytes: number; changed: number; packages: boolean }
export interface Found {
  /** By root id. */
  sums: Record<string, { bytes: number; files: number }>
  /** Installed packages and build results, by folder. */
  made: Made[]
  big: Big[]
  installers: Big[]
  /** What else is in the drives, by a folder a person knows. */
  areas: { at: string; bytes: number }[]
  /** Large files that look the same: as long, and the same at the start, the middle and the end. */
  same: string[][]
  online: { bytes: number; files: number }
  seen: number
}

export const nothingFound = (): Found => ({ sums: {}, made: [], big: [], installers: [], areas: [], same: [], online: { bytes: 0, files: 0 }, seen: 0 })

const MB = 1024 ** 2
export const BIG = 300 * MB
const INSTALLER = /\.(?:msi|msix|msixbundle|appx|dmg|pkg|iso|deb|rpm)$|(?:setup|install(?:er)?)[^\\/]*\.(?:exe|zip)$/i
/** Made again by the project's own tools, whoever the project belongs to. */
const PACKAGES = new Set(['node_modules', '.venv', 'venv', 'bower_components', 'Pods'])
const BUILT = new Set(['.next', '.nuxt', '.turbo', '.svelte-kit', '.parcel-cache', '.gradle', '__pycache__', '.pytest_cache', '.mypy_cache', '.dart_tool', '.angular'])
/** Only beside the file of the tool that makes them. */
const BESIDE: [RegExp, RegExp][] = [
  [/^(?:dist|build|out|release|coverage)$/, /^package\.json$/],
  [/^target$/, /^(?:Cargo\.toml|pom\.xml)$/],
  [/^build$/, /^(?:build\.gradle(?:\.kts)?|pubspec\.yaml|CMakeLists\.txt)$/],
  [/^(?:bin|obj)$/, /\.(?:cs|fs|vb)proj$/],
]
/** Never entered: the system's own, and what no program may list. */
const SYSTEM = /^(?:windows|\$recycle\.bin|system volume information|recovery|\$windows\.~bt|\$windows\.~ws|\$winreagent|documents and settings|perflogs|config\.msi|system|private|cores|dev|volumes|network|proc|sys)$/i

/** Whether a folder's name says that a tool made it. `beside`: the names next to it. */
export function madeBy(name: string, beside: readonly string[]): 'packages' | 'build' | null {
  if (PACKAGES.has(name)) return 'packages'
  if (BUILT.has(name)) return 'build'
  return BESIDE.some(([n, b]) => n.test(name) && beside.some((x) => b.test(x))) ? 'build' : null
}

export interface WalkHooks {
  /** Rests now and then, so nobody notices; false: stop. */
  rest(): Promise<boolean>
  progress(f: Found): void
  /** Folders of cloud programs that make their contents up while they are listed. */
  skip: ReadonlySet<string>
  /** From this size a file is a line of its own. */
  big?: number
  lister?: Lister
}

const key = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p).replace(/[\\/]+$/, '')
/** Folders asked for at a time. */
const BATCH = 48
/** As far down every folder of every drive is looked at before any goes deeper: large things lie near the top, and the millions of small files below. */
const NEAR = 5

interface Next { dir: string; depth: number; area: { at: string; bytes: number } | null; project: string | null }

export async function walk(roots: readonly Root[], h: WalkHooks): Promise<Found> {
  const out = nothingFound()
  const least = h.big ?? BIG
  const lister = h.lister ?? nodeLister
  /** Each folder once, however many roots lead to it. */
  const done = new Set<string>(h.skip)
  let going = true
  /** The next folders of a list, with what is in them. */
  const take = async <T extends { dir: string }>(next: T[]): Promise<[T, Ent[]][]> => {
    const some: T[] = []
    while (next.length && some.length < BATCH) {
      const x = next.pop()!
      if (done.has(key(x.dir))) continue
      done.add(key(x.dir))
      some.push(x)
    }
    out.seen += some.length
    const got = await lister.list(some.map((x) => x.dir))
    h.progress(out)
    going = await h.rest()
    return some.map((x, i) => [x, got[i]])
  }
  const cloud = (e: Ent): boolean => {
    if (!e.online) return false
    out.online.bytes += e.size
    out.online.files++
    return true
  }

  /** One number for a folder, and its newest change. */
  const sum = async (dir: string): Promise<{ bytes: number; files: number; changed: number }> => {
    const t = { bytes: 0, files: 0, changed: 0 }
    const next = [{ dir }]
    while (next.length && going) {
      for (const [at, list] of await take(next)) {
        for (const e of list) {
          if (e.dir) next.push({ dir: path.join(at.dir, e.name) })
          else if (!cloud(e)) {
            t.bytes += e.size
            t.files++
            if (e.changed > t.changed) t.changed = e.changed
          }
        }
      }
    }
    return t
  }

  /** Sorts what it meets. `area`: the folder a person would name for what is only counted. */
  const sort = async (tops: readonly string[]): Promise<void> => {
    const near: Next[][] = Array.from({ length: NEAR + 1 }, () => [])
    const deep: Next[] = []
    /** Folders a tool made, counted once the large things are found. */
    const made: { dir: string; name: string; project: string; packages: boolean }[] = []
    near[0].push(...tops.map((dir) => ({ dir, depth: 0, area: null, project: null })).reverse())
    while (going) {
      const next = near.find((x) => x.length) ?? (made.length ? null : deep)
      if (!next) {
        const m = made.shift()!
        const t = await sum(m.dir)
        if (t.bytes > MB) out.made.push({ project: m.project, name: m.name, bytes: t.bytes, changed: t.changed, packages: m.packages })
        continue
      }
      if (!next.length) break
      for (const [{ dir, depth, area, project }, list] of await take(next)) {
        if (!going) return
        const names = list.map((e) => e.name)
        const mine = names.some((n) => /^(?:\.git|package\.json|Cargo\.toml|pyproject\.toml|go\.mod|pubspec\.yaml)$|\.(?:sln|csproj)$/.test(n)) ? dir : project
        for (const e of list) {
          const p = path.join(dir, e.name)
          if (e.dir) {
            if (!depth && SYSTEM.test(e.name)) continue
            const kind = madeBy(e.name, names)
            if (kind) {
              made.push({ dir: p, name: e.name, project: mine ?? dir, packages: kind === 'packages' })
              continue
            }
            let to = area
            if (!to) {
              to = { at: p, bytes: 0 }
              out.areas.push(to)
            }
            ;(near[depth + 1] ?? deep).push({ dir: p, depth: depth + 1, area: to, project: mine })
            continue
          }
          if (cloud(e)) continue
          let bytes = e.size
          let changed = e.changed
          if (bytes >= least / 60 && (bytes >= least || INSTALLER.test(e.name))) {
            // A large one is asked for itself: it may take less than it is long, and its date has to be exact.
            let st: fs.Stats | undefined
            try {
              st = fs.lstatSync(p, { throwIfNoEntry: false })
            } catch {
              // Windows does not answer for its page file. What may not be asked about is nobody's to clean either.
              continue
            }
            if (!st?.isFile() || cloud({ ...e, size: st.size, online: st.size > 4096 && st.blocks === 0 })) continue
            bytes = st.blocks ? st.blocks * 512 : st.size
            changed = st.mtimeMs
            if (INSTALLER.test(e.name)) out.installers.push({ at: p, bytes, changed, size: st.size })
            else if (bytes >= least) out.big.push({ at: p, bytes, changed, size: st.size })
          }
          if (area) area.bytes += bytes
        }
      }
    }
  }

  for (const r of roots) {
    if (!going) break
    if (r.how !== 'sum') continue
    const t = await sum(r.dir)
    const have = out.sums[r.id] ?? { bytes: 0, files: 0 }
    out.sums[r.id] = { bytes: have.bytes + t.bytes, files: have.files + t.files }
    h.progress(out)
  }
  await sort(roots.filter((r) => r.how === 'sort').map((r) => r.dir))
  // As large as each other: by name, so the list does not jump from look to look.
  const order = <T extends { bytes: number }>(list: T[], name: (x: T) => string): T[] => list.sort((a, b) => b.bytes - a.bytes || (name(a) < name(b) ? -1 : 1))
  order(out.big, (x) => x.at)
  order(out.installers, (x) => x.at)
  order(out.made, (x) => path.join(x.project, x.name))
  order(out.areas, (x) => x.at)
  out.same = twins(out.big.slice(0, 200))
  return out
}

/** Three short looks into files of the same length. They are on the drive: what is only online was left out before. */
function twins(big: readonly Big[]): string[][] {
  const by = new Map<string, string[]>()
  const lengths = new Map<number, number>()
  for (const b of big) lengths.set(b.bytes, (lengths.get(b.bytes) || 0) + 1)
  for (const b of big) {
    if (lengths.get(b.bytes)! < 2) continue
    try {
      const fd = fs.openSync(b.at, 'r')
      try {
        const length = fs.fstatSync(fd).size
        const h = createHash('sha256').update(String(length))
        const piece = Buffer.alloc(256 * 1024)
        for (const from of [0, Math.floor(length / 2), Math.max(0, length - piece.length)]) h.update(piece.subarray(0, fs.readSync(fd, piece, 0, piece.length, from)))
        const k = h.digest('hex')
        by.set(k, [...(by.get(k) || []), b.at])
      } finally {
        fs.closeSync(fd)
      }
    } catch { /* in use: it is not called a copy */ }
  }
  return [...by.values()].filter((x) => x.length > 1)
}
