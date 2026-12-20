// A view of records that already exist. Nothing here calls a model, fetches a link or infers a relationship.
import type { SkillFile, SkillInfo } from './skills'

export interface StudyRevision {
  n: number
  role: 'past' | 'current' | 'proposal'
  file: SkillFile
}

export interface StudyNeighbor {
  title: string
  /** Vault path for a note, unique name for a skill. */
  ref: string
  kind: 'note' | 'skill'
  /** Exact addresses present on both sides. Never a host or a guessed topic. */
  urls: string[]
  line?: number
  /** Line per URL in the note. A link for the previous version might have moved. */
  locations?: number[]
  /** An exported snapshot declares its parent skill, even when it has no public sources. */
  copy?: boolean
  revision?: number
}

export interface StudySnapshot {
  skill: SkillInfo
  revisions: StudyRevision[]
  missing: number
  neighbors: StudyNeighbor[]
  extra: number
  library?: string
  /** Preview generated alongside the evidence. The main process must compare it again before writing. */
  preview?: { path: string; content: string; fingerprint: string }
}
export type StudySaved = { ok: true; path: string; existing: boolean } | { ok: false; error: string }

export interface StudyLine {
  text: string
  section: string
  line: number
  refs: number[]
  invalid: number[]
}

export function skillTitle(name: string): string {
  return name.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())
}

/** A citation is a link, not proof of the claim. Preserve protocol, query, path case and fragment.
 * Trim only prose punctuation. Do not connect malformed URLs, embedded credentials or links in code. */
export function studyAddresses(raw: string): string[] {
  const found = new Set<string>()
  for (const m of raw.matchAll(/(?:^|[\s(<\[])(https?:\/\/[^\s<>"'\x60\]]{1,1024})(?=$|[\s<>"'\x60\]])/gi)) {
    const s = m[1].replace(/[.,;:!?]+$/, '').replace(/\)+$/, p => {
      const opens = m[1].split('(').length - 1
      const closes = m[1].split(')').length - 1
      return p.slice(0, Math.max(0, p.length - Math.max(0, closes - opens)))
    })
    if (!/^https?:\/\/[^/]/i.test(s) || /[\\\u0000-\u001f]/.test(s)) continue
    try {
      const u = new URL(s)
      if (u.hostname && !u.username && !u.password && /^https?:$/.test(u.protocol)) found.add(u.href)
    } catch { /* The source still appears as recorded, without an inferred link. */ }
  }
  return [...found]
}

export function sourceName(raw: string): string {
  const prefix = raw.split(/https?:\/\//i, 1)[0].replace(/[,\s([<:–-]+$/g, '').replace(/^\[\d+\]\s*/, '')
  const href = studyAddresses(raw)[0]
  return prefix || (href ? new URL(href).hostname.replace(/^www\./, '') : raw)
}

/** Ignore examples in fenced and inline code, including a shorter nested fence. */
export function proseLines(body: string, visit: (s: string, line: number) => void): void {
  let fence = ''
  let comment = false
  body.split(/\r?\n/).forEach((line, i) => {
    if (fence) {
      if (line.trim().startsWith(fence) && /^(\x60+|~+)$/.test(line.trim())) fence = ''
      return
    }
    const start = /^\s*(\x60{3,}|~{3,})/.exec(line)
    if (start && !comment) {
      fence = start[1]
      return
    }
    let rest = line.replace(/(\x60+)[^\x60]*?\1/g, ' ')
    let out = ''
    while (rest) {
      const mark = comment ? '-->' : '<!--'
      const at = rest.indexOf(mark)
      if (!comment) out += at < 0 ? rest : rest.slice(0, at)
      if (at < 0) break
      rest = rest.slice(at + mark.length)
      comment = !comment
    }
    if (out.trim()) visit(out, i + 1)
  })
}

export function studyLines(file: SkillFile): StudyLine[] {
  const out: StudyLine[] = []
  let section = 'Method'
  let bibliography = false
  proseLines(file.body, (s, line) => {
    const header = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(s)
    if (header) {
      section = header[1].replace(/[*_]/g, '')
      bibliography = /^(sources?|references?|citations?|bibliography|further reading|works cited|izvori)\b/i.test(section)
      return
    }
    if (bibliography || /^\s*\[\d+\]\s*[:(]/.test(s)) return
    const refs = new Set<number>()
    const invalid = new Set<number>()
    for (const ref of s.matchAll(/(?<![!\\])\[(\d{1,4}(?:\s*,\s*\d{1,4})*)\](?!\()/g)) {
      for (const r of ref[1].split(',').map(Number)) (r > 0 && r <= file.meta.sources.length ? refs : invalid).add(r)
    }
    const text = s.trim().replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
    if (text && !/^[-*_ ]+$/.test(text)) out.push({ text, section, line, refs: [...refs], invalid: [...invalid] })
  })
  return out
}

export function studyDelta(now: SkillFile, prior?: SkillFile) {
  const lines = studyLines(now)
  const before = prior ? studyLines(prior) : []
  // Match occurrences, so two identical bullets cannot count as the same change.
  const matched = new Set<number>()
  const added = lines.filter(l => {
    const at = before.findIndex((b, i) => !matched.has(i) && l.section === b.section && l.text === b.text)
    if (at === -1) return true
    matched.add(at)
    return false
  })
  const old = prior?.meta.sources || []
  const sources = now.meta.sources
  return {
    lines, added, removed: before.filter((_, i) => !matched.has(i)),
    sourcesAdded: sources.filter(s => !old.includes(s)),
    sourcesRemoved: old.filter(s => !sources.includes(s)),
  }
}

/** Empty until a real source overlaps, except for an explicitly attributed copy. */
export function relatedStudies(rev: StudyRevision, all: StudyNeighbor[]): (StudyNeighbor & { refs: number[] })[] {
  const refs = rev.file.meta.sources.map(studyAddresses)
  return all.flatMap(n => {
    const matches = refs.flatMap((urls, i) => urls.some(u => n.urls.includes(u)) ? [i + 1] : [])
    const copy = !!n.copy && n.revision === rev.n && rev.role !== 'proposal'
    const address = n.urls.findIndex(u => matches.some(i => refs[i - 1].includes(u)))
    const line = n.locations ? n.locations[address] : n.line
    return matches.length || copy ? [{ ...n, copy, line, refs: matches }] : []
  }).sort((a, b) => Number(!!b.copy) - Number(!!a.copy) || b.refs.length - a.refs.length || a.title.localeCompare(b.title) || a.ref.localeCompare(b.ref))
}
