// File names that cannot be created as written on the destination, and the clashes between names
// that look different to Obsidian but not to Windows or macOS. Pure functions, no I/O.

import { extOf } from './fsx'

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i
const ILLEGAL = /[<>:"|?*\u0000-\u001f]/g
const HAS_ILLEGAL = /[<>:"|?*\u0000-\u001f]/
const SEGMENT_MAX = 200 // NTFS allows 255 UTF-16 units, ext4 255 bytes; stay well inside both

export interface NameProblem {
  rel: string
  problem: 'reserved-name' | 'illegal-character' | 'trailing-dot-or-space' | 'name-too-long' | 'path-too-long'
  detail?: string
}

export const caseKey = (p: string): string => p.normalize('NFC').toLowerCase()

/** Makes one path segment safe for the destination. Returns the same string when nothing needs fixing. */
export function safeSegment(seg: string, windows: boolean): { name: string; reasons: string[] } {
  let name = seg
  const reasons: string[] = []
  if (windows) {
    if (HAS_ILLEGAL.test(name)) {
      name = name.replace(ILLEGAL, '_')
      reasons.push('illegal-character')
    }
    if (/[. ]$/.test(name)) {
      name = name.replace(/[. ]+$/, (m) => '_'.repeat(m.length))
      reasons.push('trailing-dot-or-space')
    }
    const base = name.split('.')[0].trim()
    if (RESERVED.test(base)) {
      name = base.length === name.length ? name + '_' : base + '_' + name.slice(base.length)
      reasons.push('reserved-name')
    }
  }
  if (name.length > SEGMENT_MAX) {
    const ext = extOf(name)
    const dot = ext ? ext.length + 1 : 0
    let h = 0
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
    name = name.slice(0, SEGMENT_MAX - dot - 9) + '-' + h.toString(16).padStart(8, '0') + (dot ? name.slice(name.length - dot) : '')
    reasons.push('name-too-long')
  }
  return { name, reasons }
}

export interface MapperOptions {
  /** The destination is Windows, so reserved names and the characters Windows forbids are replaced. */
  windows: boolean
  /** The destination file system ignores case (NTFS, APFS and HFS+ by default). */
  caseInsensitive: boolean
}

export interface Mapped {
  dest: string
  reasons: string[]
}

/** Decides the destination path of each source path, one at a time, in a stable order. */
export class DestMapper {
  private taken = new Map<string, string>() // folded dest path -> source path that owns it
  private dirCase = new Map<string, string>() // folded folder path -> first-seen spelling

  constructor(private opts: MapperOptions) {}

  private key(p: string): string {
    return this.opts.caseInsensitive ? caseKey(p) : p
  }

  /** Registers a path that is already in the manifest so new files cannot take its name. */
  seed(src: string, dest: string): void {
    this.taken.set(this.key(dest), src)
    this.rememberDirs(dest)
  }

  private rememberDirs(dest: string): void {
    const parts = dest.split('/')
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/')
      const k = this.key(dir)
      if (!this.dirCase.has(k)) this.dirCase.set(k, dir)
    }
  }

  /** The destination folder for a source folder. */
  mapDir(rel: string): string {
    return this.dirOf(rel, [])
  }

  private dirOf(rel: string, reasons: string[]): string {
    let out = ''
    for (const seg of rel.split('/')) {
      const s = safeSegment(seg, this.opts.windows)
      for (const r of s.reasons) if (!reasons.includes(r)) reasons.push(r)
      let next = out ? `${out}/${s.name}` : s.name
      const k = this.key(next)
      const known = this.dirCase.get(k)
      if (known) next = known
      else this.dirCase.set(k, next)
      out = next
    }
    return out
  }

  map(rel: string): Mapped {
    const reasons: string[] = []
    const slash = rel.lastIndexOf('/')
    const dir = slash >= 0 ? this.dirOf(rel.slice(0, slash), reasons) : ''
    const leaf = safeSegment(rel.slice(slash + 1), this.opts.windows)
    for (const r of leaf.reasons) if (!reasons.includes(r)) reasons.push(r)
    let dest = dir ? `${dir}/${leaf.name}` : leaf.name
    if (this.taken.has(this.key(dest)) && this.taken.get(this.key(dest)) !== rel) {
      const ext = extOf(leaf.name)
      const stem = ext ? leaf.name.slice(0, leaf.name.length - ext.length - 1) : leaf.name
      for (let n = 2; ; n++) {
        const candidate = `${stem} (name clash ${n})${ext ? '.' + ext : ''}`
        dest = dir ? `${dir}/${candidate}` : candidate
        if (!this.taken.has(this.key(dest))) break
      }
      reasons.push('name-clash')
    }
    this.taken.set(this.key(dest), rel)
    return { dest, reasons }
  }
}

/** Names the destination would have to change, plus groups that differ only in case or Unicode form. */
export function findNameProblems(
  paths: readonly string[],
  opts: { windows: boolean; caseInsensitive: boolean; destRootLength?: number },
): { problems: NameProblem[]; caseClashes: string[][]; maxPathLength: number } {
  const problems: NameProblem[] = []
  const groups = new Map<string, string[]>()
  let maxPathLength = 0
  const root = opts.destRootLength ?? 0
  for (const rel of paths) {
    for (const seg of rel.split('/')) {
      const s = safeSegment(seg, opts.windows)
      for (const reason of s.reasons) {
        const problem = reason as NameProblem['problem']
        if (!problems.some((p) => p.rel === rel && p.problem === problem)) problems.push({ rel, problem, detail: seg })
      }
    }
    const total = root + 1 + rel.length
    if (total > maxPathLength) maxPathLength = total
    if (opts.windows && total > 259) problems.push({ rel, problem: 'path-too-long', detail: `${total} characters` })
    const k = caseKey(rel)
    const g = groups.get(k)
    if (g) g.push(rel)
    else groups.set(k, [rel])
  }
  const caseClashes = [...groups.values()].filter((g) => g.length > 1)
  return { problems, caseClashes, maxPathLength }
}
