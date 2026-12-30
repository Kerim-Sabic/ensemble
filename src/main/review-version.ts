// The exact version a review is about: the app's own digests of the files it was handed and of the
// stored reports of the tasks under review. Taken when the review starts, and taken again whenever
// its acceptance is relied on (src/main/hub.ts). Only content counts: a file that keeps its name,
// size and dates and says something else is another version.
//
// Reads stay inside the folders they are given (the chat's folder and the worktrees of the tasks
// under review), by the real path of each file. Nothing is written, and nothing is allowed by it.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ReviewedFile, ReviewVersion, TaskReview } from '../shared/types'

/** Up to this many bytes in all are read at once, in the same breath as the scheduler's decision. More is read as a stream, and the decision follows. */
export const SMALL_BYTES = 16 * 1024 * 1024
/** The most files one review may name. */
export const MAX_FILES = 40

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')

/** `p` lies inside `root` (not `root` itself). Both whole paths. */
export function within(root: string, p: string): boolean {
  const rel = path.relative(root, p)
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** A folder as the file system knows it, or as it is written when it is not there. */
function realOf(dir: string): string {
  try {
    return fs.realpathSync(dir)
  } catch {
    return path.resolve(dir)
  }
}

/** Where a path really lies. What is not there yet lies in the nearest folder above it that is. */
function placeOf(p: string): string {
  try {
    return fs.realpathSync(p)
  } catch {
    const up = path.dirname(p)
    return up === p ? p : path.join(placeOf(up), path.basename(p))
  }
}

/** Not there, as opposed to there and unreadable right now. */
const gone = (e: unknown): boolean => {
  const code = (e as NodeJS.ErrnoException)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Where the files a review names are: a whole path as it is, a name in the first of `roots` that
 * has it, else in the last (the chat's folder), so that a file that is not there yet is still
 * looked for in one place. Refused in words when a path leaves every root.
 */
export function placeFiles(names: readonly string[], roots: readonly string[]): { paths: string[] } | { error: string } {
  const folders = roots.filter(Boolean).map((r) => path.resolve(r))
  if (!folders.length) return { error: 'This chat has no folder, so there are no files the app could take as a reviewed version. Name the tasks under review in review.of.' }
  if (names.length > MAX_FILES) return { error: `A review names at most ${MAX_FILES} files. Name the ones the decision rests on.` }
  const real = folders.map(realOf)
  const paths: string[] = []
  for (const raw of names) {
    const name = String(raw ?? '').trim()
    if (!name || name.length > 400 || name.includes('\0')) return { error: 'review.files takes file paths: whole paths, or names inside the chat folder or a reviewed task\'s worktree.' }
    const full = path.isAbsolute(name)
      ? path.resolve(name)
      : folders.map((r) => path.resolve(r, name)).find((p) => fs.existsSync(p)) || path.resolve(folders[folders.length - 1], name)
    const actual = placeOf(full)
    if (![...folders, ...real].some((r) => within(r, full)) || !real.some((r) => within(r, actual))) {
      return { error: `"${name}" is not inside this chat's folder or the worktree of a task under review, so the app cannot take it as part of a reviewed version.` }
    }
    if (!paths.includes(full)) paths.push(full)
  }
  return { paths }
}

/** A file's name for a note: from the folder it lies in, with forward slashes; its last part when it lies in none. */
export function shortName(file: string, roots: readonly string[]): string {
  for (const r of roots) if (r && within(path.resolve(r), file)) return path.relative(path.resolve(r), file).replace(/\\/g, '/')
  return path.basename(file)
}

export interface Digests {
  files: ReviewedFile[]
  /** Not there, not a plain file, or outside the folders given. */
  missing: string[]
  /** There, and could not be read right now. */
  unread: string[]
}

/**
 * The sha256 of each file's content. `done` is called before this returns when everything is small
 * (SMALL_BYTES in all), so a scheduler step that depends on it stays one step; with more to read it
 * is called once the streams are through.
 */
export function digestFiles(paths: readonly string[], roots: readonly string[], done: (d: Digests) => void): void {
  const out: Digests = { files: [], missing: [], unread: [] }
  const real = roots.filter(Boolean).map(realOf)
  const todo: { path: string; real: string }[] = []
  let total = 0
  for (const p of paths.slice(0, MAX_FILES)) {
    try {
      const actual = fs.realpathSync(p)
      const st = fs.statSync(actual)
      if (!st.isFile() || !real.some((r) => within(r, actual))) {
        out.missing.push(p)
        continue
      }
      todo.push({ path: p, real: actual })
      total += st.size
    } catch (e) {
      ;(gone(e) ? out.missing : out.unread).push(p)
    }
  }
  if (total <= SMALL_BYTES) {
    for (const f of todo) {
      try {
        const data = fs.readFileSync(f.real)
        out.files.push({ path: f.path, sha256: sha256(data), bytes: data.length })
      } catch (e) {
        ;(gone(e) ? out.missing : out.unread).push(f.path)
      }
    }
    done(out)
    return
  }
  void (async () => {
    for (const f of todo) {
      try {
        const hash = createHash('sha256')
        let bytes = 0
        for await (const chunk of fs.createReadStream(f.real)) {
          hash.update(chunk as Buffer)
          bytes += (chunk as Buffer).length
        }
        out.files.push({ path: f.path, sha256: hash.digest('hex'), bytes })
      } catch (e) {
        ;(gone(e) ? out.missing : out.unread).push(f.path)
      }
    }
  })()
    .then(() => done(out))
    .catch((e) => console.error('[review-version]', (e as Error).message))
}

/** An interrupted or older save may lack part of the reviewed version. A
 * verdict without its evidence cannot authorize work or earn a positive tick. */
export function hasReviewVersion(r: TaskReview): r is TaskReview & { version: ReviewVersion } {
  const v = r.version
  if (!v || !v.digest || v.missing?.length || !Array.isArray(r.of) ||
      !Array.isArray(v.files) || !Array.isArray(v.reports)) return false
  if (!v.files.length && (!r.of.length || r.files?.length)) return false
  if (v.files.length > MAX_FILES || !v.files.every(f =>
    f && typeof f.path === 'string' && path.isAbsolute(f.path) && /^[a-f0-9]{64}$/.test(f.sha256))) return false
  return v.reports.length === r.of.length &&
    r.of.every(id => v.reports.some(entry => entry?.task === id && /^[a-f0-9]{64}$/.test(entry.sha256)))
}

/** The digests of the stored reports of the tasks under review. */
export function reportDigests(tasks: readonly { id: string; result?: string }[]): ReviewVersion['reports'] {
  return tasks.map((t) => ({ task: t.id, sha256: sha256(t.result || '') }))
}

/** A version from what was read. A file that was named and could not be read is kept as missing: such a version is never accepted. */
export function versionOf(at: number, d: Digests, reports: ReviewVersion['reports']): ReviewVersion {
  const missing = [...d.missing, ...d.unread]
  const digest = sha256(JSON.stringify([d.files.map((f) => [f.path, f.sha256, f.bytes]), missing, reports.map((r) => [r.task, r.sha256])]))
  return { at, digest, files: d.files, ...(missing.length ? { missing } : {}), reports }
}

/**
 * What is no longer as a version has it. `changed`: files whose content differs or that are gone,
 * and reports that were replaced. `unsure`: files that could not be read right now, which says
 * nothing about them either way.
 */
export function changedSince(v: ReviewVersion, now: Digests, reports: ReviewVersion['reports']): { changed: string[]; unsure: string[] } {
  const changed: string[] = []
  const unsure: string[] = []
  for (const f of v.files) {
    const read = now.files.find((x) => x.path === f.path)
    if (read) {
      if (read.sha256 !== f.sha256) changed.push(f.path)
    } else if (now.unread.includes(f.path)) unsure.push(f.path)
    else changed.push(f.path)
  }
  for (const r of v.reports) {
    const cur = reports.find((x) => x.task === r.task)
    if (!cur || cur.sha256 !== r.sha256) changed.push(`the report of ${r.task}`)
  }
  return { changed, unsure }
}
