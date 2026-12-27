// What a button reads, as copies in its work folder. The steps never learn where the files themselves are, so whatever a
// script or a library does with them (a database, a program in C a fence cannot see into), the person's stay as they are.
// The copies stand under the paths they have in the project, so that a script finds them the way it did before.
import fs from 'node:fs'
import path from 'node:path'

/** More than this is no saved step any more: the team takes over. */
export const COPY_LIMITS = { files: 20_000, bytes: 4 * 1024 ** 3 }
/** Never read by a job, and most of what lies in a folder. */
const HEAVY = /^(?:\.git|node_modules)$/i
const mb = (n: number): string => (n < 1024 ** 3 ? `${Math.max(1, Math.round(n / 1024 ** 2))} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`)

export interface Copied { /** The folder that stands for the project. */ project: string; /** Where the copy of a path is. */ at(full: string): string }

/** One sentence instead, when it cannot be done. `files`: what the person chose; `uses`: what every run reads. */
export async function copied(o: { project: string; work: string; files: Record<string, string>; uses: string[]; signal: AbortSignal; limits?: typeof COPY_LIMITS }): Promise<Copied | { why: string }> {
  const most = o.limits || COPY_LIMITS
  const project = path.join(o.work, 'project', path.basename(o.project) || 'project')
  const places = new Map<string, string>()
  const inProject = (full: string): string | null => {
    const rel = path.relative(o.project, full)
    return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) ? null : rel
  }
  const wanted: [string, string][] = []
  const want = (full: string, id: string): void => {
    const rel = inProject(full)
    const to = rel === null ? path.join(o.work, 'given', id, path.basename(full) || 'folder') : path.join(project, rel)
    places.set(path.resolve(full), to)
    wanted.push([full, to])
  }
  for (const [id, full] of Object.entries(o.files)) want(full, id)
  for (const u of o.uses) want(path.join(o.project, u), 'uses')

  // Counted first: half a copy helps nobody, and a full disk nobody either.
  const list: { from: string; to: string; st: fs.Stats }[] = []
  let bytes = 0
  const taken = new Set<string>()
  const file = async (from: string, to: string, st: fs.Stats): Promise<void> => {
    if (taken.has(to)) return
    taken.add(to)
    list.push({ from, to, st })
    bytes += st.size
  }
  /** A database keeps its newest rows in a file beside it. */
  const beside = async (from: string, to: string): Promise<void> => {
    for (const end of ['-wal', '-journal']) {
      const st = await fs.promises.stat(from + end).catch(() => null)
      if (st?.isFile() && st.size) await file(from + end, to + end, st)
    }
  }
  const walk = async (dir: string, to: string, above: string[]): Promise<void> => {
    // A link that leads back up would never end.
    const real = await fs.promises.realpath(dir)
    if (above.includes(real)) return
    for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (list.length > most.files || bytes > most.bytes || o.signal.aborted) return
      if (HEAVY.test(e.name)) continue
      const from = path.join(dir, e.name)
      const st = e.isDirectory() ? null : await fs.promises.stat(from).catch(() => null)
      if (e.isDirectory() || st?.isDirectory()) await walk(from, path.join(to, e.name), [...above, real])
      else if (st?.isFile()) await file(from, path.join(to, e.name), st)
    }
    // An empty folder is there too.
    await fs.promises.mkdir(to, { recursive: true })
  }
  await fs.promises.mkdir(project, { recursive: true })
  for (const [from, to] of wanted) {
    // The shape of what is missing was looked at before; a step says itself what it lacks.
    const st = await fs.promises.stat(from).catch(() => null)
    if (st?.isDirectory()) await walk(from, to, [])
    else if (st?.isFile()) { await file(from, to, st); await beside(from, to) }
  }
  if (o.signal.aborted) return { why: 'Stopped.' }
  if (list.length > most.files) return { why: `There are more than ${most.files.toLocaleString('en')} files to read, and a saved step takes no more than that.` }
  if (bytes > most.bytes) return { why: `There is more than ${mb(most.bytes)} to read, and a saved step takes no more than that.` }
  const room = await fs.promises.statfs(o.work).catch(() => null)
  if (room && room.bavail * room.bsize < bytes + 512 * 1024 ** 2) return { why: `There is no room on the disk for the ${mb(bytes)} it reads.` }

  let next = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < list.length && !o.signal.aborted) {
      const { from, to, st } = list[next++]
      await fs.promises.mkdir(path.dirname(to), { recursive: true })
      await fs.promises.copyFile(from, to, fs.constants.COPYFILE_FICLONE)
      // Its day may be what a step goes by; that nobody may write to it says nothing about a copy.
      if (!(st.mode & 0o200)) await fs.promises.chmod(to, 0o644)
      await fs.promises.utimes(to, st.atime, st.mtime)
    }
  }))
  if (o.signal.aborted) return { why: 'Stopped.' }
  return { project, at: (full) => places.get(path.resolve(full)) || full }
}

/** SQLite writes to a second database, or into a new file, past every fence there is: a script opens each by itself. */
export const secondBase = (texts: string[]): boolean => texts.some((t) => /sqlite/i.test(t)) && texts.some((t) => /\battach\b/i.test(t) || /\bvacuum\b[^;]{0,80}\binto\b/i.test(t))

/** A path from the top of a drive, written into a script. */
const OUTRIGHT = /["'`](?:file:\/*)?(?:[a-z]:[\\/]+[^\s"'`\\/]|\/(?:Users|home|Volumes|mnt|media)\/|\\\\\\?\\?[\w.-]+\\)/i

/** Whether a script names a place on this computer outright, instead of taking it from in.json. */
export function namesPlace(text: string, places: string[]): boolean {
  const flat = (t: string): string => t.replace(/[\\/]+/g, '/').toLowerCase()
  if (OUTRIGHT.test(text)) return true
  const all = flat(text)
  return places.map((p) => flat(p).replace(/\/$/, '')).some((p) => p.length > 3 && all.includes(p))
}
