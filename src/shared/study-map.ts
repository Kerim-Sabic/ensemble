// A view of records that already exist. Nothing here calls a model, fetches a link or infers a relationship.
import { parser } from '@lezer/markdown'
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
  page?: { number: number; pages: number; total: number }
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

/** Preserve protocol, query, path case, fragment and punctuation inside explicit links. */
function collect(line: string, found: Set<string>): void {
  for (const m of line.matchAll(/(?:^|[\s(<\[])(https?:\/\/[^\s<>"'\x60\]]{1,1024})(?=$|[\s<>"'\x60\]])/gi)) {
    const exact = m[0].startsWith('<') && line[m.index + m[0].length] === '>'
    const s = exact ? m[1] : m[1].replace(/[.,;:!?]+$/, '').replace(/\)+$/, p => {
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
}

/** Interpret citations in the same Markdown dialect as the editor. A link's label,
 * hover title and example code cannot connect a study to a different source.
 * A range replacement retains every newline so Open note goes to the right line. */
function prose(body: string, urls: boolean): string {
  if (!/[<\x60\[*]|~{3}|%%|(?:^|\n)(?: {4}|\t|>)|(?:^|\s)_/.test(body)) return body
  const result: string[] = []
  let start = 0
  const hide = (from: number, to: number, text = ' ') => {
    result.push(body.slice(start, from), text, body.slice(from, to).replace(/[^\n]/g, ''))
    start = to
    return false
  }
  parser.parse(body).iterate({enter(n) {
    const { name, from, to } = n
    switch (name) {
      case 'FencedCode': case 'CodeBlock': case 'InlineCode':
      case 'HTMLBlock': case 'HTMLTag': case 'Comment':
        return hide(from, to)
      case 'CommentBlock': {
        const end = body.indexOf('-->', from)
        return hide(from, end >= from && end < to ? end + 3 : to)
      }
      case 'EmphasisMark':
        if (urls) return hide(from, to)
        break
      case 'Image':
        if (urls) return hide(from, to)
        return false
      case 'Link': case 'LinkReference': {
        const link = n.node.getChild('URL')
        if (urls && link) {
          hide(from, link.from)
          return hide(link.from, to, '<' + body.slice(link.from, link.to).replace(/^<|>$/g, '') + '>')
        }
        if (urls && n.node.getChild('LinkLabel')) return hide(from, to)
        if (!urls && !link && n.node.getChild('LinkLabel') && !/^\[[\d,\s]+\]\[[\d,\s]+\]$/.test(body.slice(from, to))) {
          const label = n.node.getChild('LinkLabel')!
          return hide(label.from, label.to)
        }
        break
      }
    }
  }})
  result.push(body.slice(start))
  const visible = result.join('')
  // A heading can interrupt a Markdown paragraph inside an inline HTML
  // comment. Treat its explicit boundaries as private even across blocks.
  // Code ranges are already gone, so example delimiters cannot hide prose.
  if (!visible.includes('%%') && !visible.includes('<!--')) return visible
  return visible.replace(/(?<!\\)(?:%%[\s\S]*?(?<!\\)%%|<!--[\s\S]*?(?:-->|$))/g, s => s.replace(/[^\n]/g, ' '))
}

export function studyAddresses(raw: string): string[] {
  const found = new Set<string>()
  collect(prose(raw, true), found)
  return [...found]
}

export function noteAddresses(body: string): Map<string, number> {
  const found = new Map<string, number>()
  if (!/https?:\/\//i.test(body)) return found
  const urls = new Set<string>()
  prose(body, true).split(/\r?\n/).forEach((line, i) => {
    if (!/https?:\/\//i.test(line)) return
    urls.clear()
    collect(line, urls)
    for (const url of urls) if (!found.has(url)) found.set(url, i + 1)
  })
  return found
}

export function sourceName(raw: string): string {
  const prefix = raw.split(/https?:\/\//i, 1)[0].replace(/[,\s([<:–-]+$/g, '').replace(/^\[\d+\]\s*/, '')
  const href = studyAddresses(raw)[0]
  return prefix || (href ? new URL(href).hostname.replace(/^www\./, '') : raw)
}

function proseLines(body: string, visit: (s: string, line: number) => void): void {
  prose(body, false).split(/\r?\n/).forEach((line, i) => {
    if (line.trim()) visit(line, i + 1)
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
    for (const ref of s.matchAll(/(?<![!\[\\])\[(\d{1,4}(?:\s*,\s*\d{1,4})*)\](?![\](])/g)) {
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
