import fs from 'node:fs'
import path from 'node:path'

// Looks through folders for what fills them. Names and sizes only: no file is opened, no link is entered, and a file that
// is only online is counted as nothing, so looking downloads nothing. Runs in a thread of its own (map-worker.ts).

export interface Root {
  /** 'cache:npm', 'home', 'drive'… */
  id: string
  dir: string
  /** `sum`: one number for all of it. `sort`: sorted into kinds. */
  how: 'sum' | 'sort'
}

export interface Big { at: string; bytes: number; changed: number }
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
  online: { bytes: number; files: number }
  seen: number
}

export const nothingFound = (): Found => ({ sums: {}, made: [], big: [], installers: [], areas: [], online: { bytes: 0, files: 0 }, seen: 0 })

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
}

const key = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p).replace(/[\\/]+$/, '')

export async function walk(roots: readonly Root[], h: WalkHooks): Promise<Found> {
  const out = nothingFound()
  /** Each folder once, however many roots lead to it. */
  const done = new Set<string>(h.skip)
  let entries = 0
  let going = true
  const breathe = async (): Promise<void> => {
    if (!going || ++entries % 400) return
    going = await h.rest()
  }
  const read = (dir: string): fs.Dirent[] => {
    out.seen++
    try {
      return fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return []
    }
  }
  const sizeOf = (at: string): fs.Stats | null => {
    const st = fs.lstatSync(at, { throwIfNoEntry: false })
    if (!st || st.isSymbolicLink()) return null
    if (st.isFile() && st.size > 4096 && st.blocks === 0) {
      out.online.bytes += st.size
      out.online.files++
      return null
    }
    return st
  }
  const size = (st: fs.Stats): number => (st.nlink > 1 ? Math.round((st.blocks * 512 || st.size) / st.nlink) : st.blocks ? st.blocks * 512 : st.size)

  /** One number for a folder, and its newest change. */
  const sum = async (dir: string): Promise<{ bytes: number; files: number; changed: number }> => {
    const t = { bytes: 0, files: 0, changed: 0 }
    const next = [dir]
    while (next.length && going) {
      const at = next.pop()!
      if (done.has(key(at))) continue
      done.add(key(at))
      for (const d of read(at)) {
        await breathe()
        if (!going) break
        if (d.isSymbolicLink()) continue
        const p = path.join(at, d.name)
        if (d.isDirectory()) next.push(p)
        else {
          let st: fs.Stats | null = null
          try { st = sizeOf(p) } catch { /* in use or not allowed */ }
          if (!st) continue
          t.bytes += size(st)
          t.files++
          if (st.mtimeMs > t.changed) t.changed = st.mtimeMs
        }
      }
    }
    return t
  }

  /** Sorts what it meets. `area`: the folder a person would name for what is only counted. */
  const sort = async (top: string): Promise<void> => {
    const next: { dir: string; depth: number; area: { at: string; bytes: number } | null; project: string | null }[] = [{ dir: top, depth: 0, area: null, project: null }]
    while (next.length && going) {
      const { dir, depth, area, project } = next.pop()!
      if (done.has(key(dir))) continue
      done.add(key(dir))
      const list = read(dir)
      const names = list.map((d) => d.name)
      const mine = names.some((n) => n === '.git' || n === 'package.json' || n === 'Cargo.toml' || n === 'pyproject.toml' || n === 'go.mod' || n === 'pubspec.yaml' || /\.(?:sln|csproj)$/.test(n)) ? dir : project
      for (const d of list) {
        await breathe()
        if (!going) return
        if (d.isSymbolicLink()) continue
        const p = path.join(dir, d.name)
        if (d.isDirectory()) {
          if (!depth && SYSTEM.test(d.name)) continue
          const kind = madeBy(d.name, names)
          if (kind) {
            const t = await sum(p)
            if (t.bytes > MB) out.made.push({ project: mine ?? dir, name: d.name, bytes: t.bytes, changed: t.changed, packages: kind === 'packages' })
            continue
          }
          let to = area
          if (!to) {
            to = { at: p, bytes: 0 }
            out.areas.push(to)
          }
          next.push({ dir: p, depth: depth + 1, area: to, project: mine })
          continue
        }
        let st: fs.Stats | null = null
        try { st = sizeOf(p) } catch { /* in use or not allowed */ }
        if (!st) continue
        const bytes = size(st)
        const one = { at: p, bytes, changed: st.mtimeMs }
        if (INSTALLER.test(d.name) && bytes > 5 * MB) out.installers.push(one)
        else if (bytes >= BIG) out.big.push(one)
        if (area) area.bytes += bytes
      }
    }
  }

  for (const r of roots) {
    if (!going) break
    if (r.how === 'sum') {
      const t = await sum(r.dir)
      const have = out.sums[r.id] ?? { bytes: 0, files: 0 }
      out.sums[r.id] = { bytes: have.bytes + t.bytes, files: have.files + t.files }
    } else await sort(r.dir)
    h.progress(out)
  }
  out.big.sort((a, b) => b.bytes - a.bytes)
  out.installers.sort((a, b) => b.bytes - a.bytes)
  out.made.sort((a, b) => b.bytes - a.bytes)
  out.areas.sort((a, b) => b.bytes - a.bytes)
  return out
}
