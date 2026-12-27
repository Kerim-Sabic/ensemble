import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { nodeLister, type Ent, type Lister } from './lister'

// Looks through folders for what fills them. Names and sizes; only large files of the same length are opened, and only when
// they are the same in every byte is one called a copy of another.
// No link is entered, and a file that is only online is never touched, so looking downloads nothing. Runs in a thread of its own (map-worker.ts).

export interface Root {
  /** 'cache:npm', 'home', 'drive'… */
  id: string
  dir: string
  /** `sum`: one number for all of it. `sort`: sorted into kinds. */
  how: 'sum' | 'sort'
}

export interface Big { at: string; bytes: number; changed: number; /** Its length: what is acted on later has to be the same file. */ size?: number; /** Which file it is on its drive, whatever way leads to it. */ file?: string }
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
  /** Large files that are the same, byte for byte. Two ways to one file are not two files. */
  same: string[][]
  /** Which of them were compared whole before, and what came of it: a film is not read again at every look. */
  pairs: Record<string, boolean>
  online: { bytes: number; files: number }
  seen: number
}

export const nothingFound = (): Found => ({ sums: {}, made: [], big: [], installers: [], areas: [], same: [], pairs: {}, online: { bytes: 0, files: 0 }, seen: 0 })

const MB = 1024 ** 2
export const BIG = 300 * MB
const INSTALLER = /\.(?:msi|msix|msixbundle|appx|dmg|pkg|iso|deb|rpm)$|(?:setup|install(?:er)?)[^\\/]*\.exe$/i
const PACKED = /(?:setup|install(?:er)?)[^\\/]*\.zip$/i
const DOWNLOADS = /[\\/]downloads[\\/]/i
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

/** Whether something came from its maker and can be fetched there again. In a project it may be what the person built. */
function fetched(at: string, project: string | null): boolean {
  const name = path.basename(at)
  if (!DOWNLOADS.test(at)) return INSTALLER.test(name) && !project
  return INSTALLER.test(name) || (PACKED.test(name) && packsInstaller(at))
}

/** An archive is one only when an installer lies in it: “Installation Biennale.zip” is somebody's photos. */
export function packsInstaller(at: string): boolean {
  try {
    const fd = fs.openSync(at, 'r')
    try {
      const length = fs.fstatSync(fd).size
      const read = (from: number, bytes: number): Buffer => {
        const b = Buffer.alloc(bytes)
        return b.subarray(0, fs.readSync(fd, b, 0, bytes, from))
      }
      const tail = read(Math.max(0, length - 65_557), Math.min(length, 65_557))
      const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
      if (end < 0 || end + 22 > tail.length) return false
      const [bytes, from] = [tail.readUInt32LE(end + 12), tail.readUInt32LE(end + 16)]
      if (bytes > 8 * MB || from + bytes > length) return false
      const list = read(from, bytes)
      for (let i = 0; i + 46 <= list.length && list.readUInt32LE(i) === 0x02014b50;) {
        const n = list.readUInt16LE(i + 28)
        if (INSTALLER.test(list.toString('utf8', i + 46, i + 46 + n))) return true
        i += 46 + n + list.readUInt16LE(i + 30) + list.readUInt16LE(i + 32)
      }
      return false
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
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
  /** What was compared at earlier looks. */
  pairs?: Readonly<Record<string, boolean>>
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
  /** Each large file once, whatever names and ways lead to it. */
  const files = new Set<string>()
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
          if (bytes >= least / 60 && (bytes >= least || INSTALLER.test(e.name) || PACKED.test(e.name))) {
            // A large one is asked for itself: it may take less than it is long, and its date has to be exact.
            let st: fs.Stats | undefined
            try {
              st = fs.lstatSync(p, { throwIfNoEntry: false })
            } catch {
              // Windows does not answer for its page file. What may not be asked about is nobody's to clean either.
              continue
            }
            if (!st?.isFile() || cloud({ ...e, size: st.size, online: st.size > 4096 && st.blocks === 0 })) continue
            const file = fileId(p)
            if (file && files.has(file)) continue
            if (file) files.add(file)
            bytes = st.blocks ? st.blocks * 512 : st.size
            changed = st.mtimeMs
            const it: Big = { at: p, bytes, changed, size: st.size, file }
            if (fetched(p, mine)) out.installers.push(it)
            else if (bytes >= least) out.big.push(it)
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
  h.progress(out)
  Object.assign(out, await alike(out.big.slice(0, 200), h.pairs ?? {}, async () => (going &&= await h.rest())))
  return out
}

/** The drive and the number of a file on it. Nothing: the drive does not number them. */
export function fileId(at: string): string | undefined {
  try {
    const st = fs.lstatSync(at, { bigint: true })
    return st.ino ? `${st.dev}:${st.ino}` : undefined
  } catch {
    return undefined
  }
}

/** So much is read whole at one look; what is left waits for the next. */
const READ_MOST = 16 * 1024 * MB
const CHUNK = MB

/** What three short looks into a file say. Two that differ here need not be read whole. */
function glimpse(b: Big): string | null {
  try {
    const fd = fs.openSync(b.at, 'r')
    try {
      const length = fs.fstatSync(fd).size
      if (length !== b.size) return null
      const h = createHash('sha256').update(String(length))
      const piece = Buffer.alloc(256 * 1024)
      for (const from of [0, Math.floor(length / 2), Math.max(0, length - piece.length)]) h.update(piece.subarray(0, fs.readSync(fd, piece, 0, piece.length, from)))
      return h.digest('hex')
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    // In use: it is not called a copy.
    return null
  }
}

/** Every byte of both. Null: it could not be told. */
async function equal(a: Big, b: Big, rest: () => Promise<boolean>): Promise<boolean | null> {
  const open: fs.promises.FileHandle[] = []
  try {
    for (const x of [a, b]) open.push(await fs.promises.open(x.at, 'r'))
    const unchanged = async (): Promise<boolean> => (await Promise.all(open.map((h) => h.stat()))).every((st, i) => st.size === [a, b][i].size && Math.abs(st.mtimeMs - [a, b][i].changed) <= 1)
    const [p, q] = [Buffer.alloc(CHUNK), Buffer.alloc(CHUNK)]
    const fill = async (h: fs.promises.FileHandle, into: Buffer, at: number, want: number): Promise<boolean> => {
      for (let n = 0; n < want;) {
        const { bytesRead } = await h.read(into, n, want - n, at + n)
        if (!bytesRead) return false
        n += bytesRead
      }
      return true
    }
    for (let at = 0; at < a.size!; at += CHUNK) {
      const want = Math.min(CHUNK, a.size! - at)
      if (!(await rest())) return null
      if (!(await fill(open[0], p, at, want)) || !(await fill(open[1], q, at, want))) return null
      if (p.compare(q, 0, want, 0, want)) return false
    }
    return (await unchanged()) ? true : null
  } catch {
    return null
  } finally {
    await Promise.all(open.map((h) => h.close().catch(() => undefined)))
  }
}

/**
 * Which large files are the same: as long, alike at the start, the middle and the end, and then in every byte. Two ways
 * to one file are not two files. They are on the drive: what is only online was left out before.
 */
export async function alike(big: readonly Big[], known: Readonly<Record<string, boolean>>, rest: () => Promise<boolean>, most = READ_MOST): Promise<Pick<Found, 'same' | 'pairs'>> {
  const pairs: Record<string, boolean> = {}
  const by = new Map<string, Big[]>()
  const sizes = new Map<number, number>()
  for (const b of big) if (b.size) sizes.set(b.size, (sizes.get(b.size) || 0) + 1)
  for (const b of big) {
    if (!b.size || sizes.get(b.size)! < 2) continue
    const k = glimpse(b)
    if (k) by.set(k, [...(by.get(k) || []), b])
  }
  const stamp = (b: Big): string => `${key(b.at)}|${b.size}|${b.changed}|${b.file ?? ''}`
  const same: string[][] = []
  let read = 0
  // The small ones first: more of them are known sooner.
  for (const list of [...by.values()].filter((x) => x.length > 1).sort((a, b) => a[0].size! - b[0].size!)) {
    const kinds: Big[][] = []
    for (const b of list) {
      if (b.file && list.some((o) => o !== b && o.file === b.file && list.indexOf(o) < list.indexOf(b))) continue
      let home: Big[] | undefined
      for (const k of kinds) {
        const id = createHash('sha256').update([stamp(k[0]), stamp(b)].sort().join('\n')).digest('hex').slice(0, 24)
        let is: boolean | null = known[id] ?? null
        if (is === null && read + 2 * b.size! <= most) {
          read += 2 * b.size!
          is = await equal(k[0], b, rest)
        }
        if (is !== null) pairs[id] = is
        if (is) {
          home = k
          break
        }
      }
      if (home) home.push(b)
      else kinds.push([b])
    }
    same.push(...kinds.filter((x) => x.length > 1).map((x) => x.map((b) => b.at)))
  }
  return { same, pairs }
}
