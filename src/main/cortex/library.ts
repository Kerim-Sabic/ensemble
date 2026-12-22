// A Cortex library as the window sees it: search, tree, reading, saving with a hash lock,
// a review queue and the link graph. This is a stopgap that reads the folder itself so the window
// can be built and tested now; when the engine (src/cortex, branch cortex-engine) lands, `Library`
// keeps its methods and delegates to it. Nothing here writes into the folder except `save`.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { noteAddresses, type StudyNeighbor } from '../../shared/study-map'
import type { CortexPropertyIndexRow } from '../../shared/cortex-types'
import type {
  CortexFlag,
  CortexGraphData,
  CortexGraphEdge,
  CortexGraphNode,
  CortexHit,
  CortexLibraryInfo,
  CortexMedia,
  CortexNote,
  CortexNoteRow,
  CortexOutlineItem,
  CortexSaveResult,
  CortexSourceRef,
  CortexTreeNode,
  ReviewItem,
} from '../../shared/cortex-types'

const MEDIA_EXT: Record<string, CortexMedia['kind']> = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.svg': 'image', '.avif': 'image',
  '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.ogg': 'audio',
  '.mp4': 'video', '.webm': 'video', '.mov': 'video',
  '.pdf': 'pdf',
}
const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif' }
const SKIP_DIRS = new Set(['node_modules', '.git', '.obsidian', '.cortex', '.trash'])
const DAY = 86400e3

interface Section {
  /** "Parent > Child" */
  heading: string
  line: number
  text: string
  norm: string
}
interface Parsed {
  rel: string
  title: string
  folder: string
  size: number
  mtime: number
  /** When the file was made on this disk (a copy has the day it was copied). */
  birth: number
  hash: string
  props: Record<string, string>
  tags: string[]
  headings: CortexOutlineItem[]
  sections: Section[]
  out: { target: string; embed: boolean; line: number }[]
  resolved: Set<string>
  missing: Set<string>
  titleNorm: string
  words: number
  text: string
}

export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ß/g, 'ss')
const tokens = (q: string): string[] => fold(q).split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 2 || /\d/.test(t))
const sha = (s: string | Buffer): string => crypto.createHash('sha1').update(s).digest('hex')
const trim = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/** Adds one tag cleaned: no leading #, lower case, letters, digits, _, - and /, with at least one non-digit (Obsidian's rule). */
function addTag(into: Set<string>, raw: string): void {
  const t = raw.trim().replace(/^#+/, '').replace(/\/+$/, '').toLowerCase()
  if (/^[\p{L}\p{N}_][\p{L}\p{N}_/-]*$/u.test(t) && /\D/.test(t)) into.add(t)
}

export function parseFrontmatter(raw: string): { props: Record<string, string>; body: string; bodyLine: number } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw)
  if (!m) return { props: {}, body: raw, bodyLine: 0 }
  const props: Record<string, string> = {}
  let key = ''
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w -]*):\s*(.*)$/.exec(line)
    if (kv) {
      key = kv[1].trim().toLowerCase()
      let v = kv[2].trim()
      if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1)
      props[key] = v.replace(/^["']|["']$/g, '').trim()
    } else if (key && /^\s*-\s+/.test(line)) {
      const item = line.replace(/^\s*-\s+/, '').replace(/^["']|["']$/g, '').trim()
      props[key] = props[key] ? `${props[key]}, ${item}` : item
    }
  }
  return { props, body: raw.slice(m[0].length), bodyLine: m[0].split('\n').length - 1 }
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Badges from the facts a note carries: a link with a date nearby, graded by the words around it. */
export function sourcesIn(lines: string[], from = 0): CortexSourceRef[] {
  const out: CortexSourceRef[] = []
  lines.forEach((line, i) => {
    const links = [...line.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)]
    if (!links.length) return
    const date = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(line)?.[1]
    const kind: CortexSourceRef['kind'] = /\bunverified\b|\bno (?:official|primary) (?:notice|source)\b/i.test(line) ? 'unverified' : /\bsecondary\b|search snippet|helper read|\(H\)|roundup|reportedly/i.test(line) ? 'secondary' : 'primary'
    for (const l of links.slice(0, 2)) out.push({ kind, who: domainOf(l[1]), date, line: from + i })
  })
  return out
}

/** A note says a claim is contested or superseded when it marks it so, not whenever the word appears. */
const CONTESTED = /(\*\*(?:contested|disputed)\b(?!\s+or\b)|\b(?:contested|disputed):|[(\[](?:contested|disputed)\b|\b(?:is|are|was|were|remains|remain) (?:still )?(?:contested|disputed)\b|\*\*conflict\b)/i
const SUPERSEDED = /(\*\*superseded\b|\bsuperseded (?:by|on)\b|[(\[]superseded\b|\bsuperseded:)/i

/** One line of Markdown as plain words. */
export const plainLine = (s: string): string =>
  s.replace(/!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, a, b) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^[\s>*+-]+|^\d+\.\s+/g, '').replace(/[*_`#|]+/g, ' ').replace(/\s+/g, ' ').trim()

export function flagsOf(props: Record<string, string>, lines: string[], today = Date.now()): CortexFlag[] {
  const flags: CortexFlag[] = []
  if (props.superseded_by) flags.push({ kind: 'superseded', label: 'Superseded', detail: `by ${props.superseded_by}` })
  const until = props.valid_until || props['valid-until'] || props.expires
  if (until && /^\d{4}-\d{2}-\d{2}/.test(until)) {
    const left = Math.ceil((Date.parse(until) - today) / DAY)
    if (left < 0) flags.push({ kind: 'expired', label: 'Expired', detail: `on ${until}` })
    else if (left <= 45) flags.push({ kind: 'expiring', label: `Expires in ${left} days`, detail: `on ${until}` })
  }
  lines.forEach((l, i) => {
    if (/^\s*(#|\|)/.test(l) || plainLine(l).length < 30) return
    if (CONTESTED.test(l) && flags.filter((f) => f.kind === 'contested').length < 3) flags.push({ kind: 'contested', label: 'Contested', line: i })
    if (SUPERSEDED.test(l) && !props.superseded_by && flags.filter((f) => f.kind === 'superseded').length < 2) flags.push({ kind: 'superseded', label: 'Superseded', line: i })
  })
  return flags
}

function parse(root: string, abs: string, st: fs.Stats): Parsed {
  const raw = fs.readFileSync(abs, 'utf8')
  const rel = path.relative(root, abs).split(path.sep).join('/')
  const { props, body, bodyLine } = parseFrontmatter(raw)
  const lines = body.split(/\r?\n/)
  const headings: CortexOutlineItem[] = []
  const sections: Section[] = []
  const stack: { level: number; text: string }[] = []
  let cur: { heading: string; line: number; buf: string[] } = { heading: '', line: bodyLine, buf: [] }
  const flush = (): void => {
    const text = cur.buf.join('\n').trim()
    if (text || cur.heading) sections.push({ heading: cur.heading, line: cur.line, text, norm: fold(text) })
  }
  const out: Parsed['out'] = []
  let fence = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (!fence) {
      const h = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line)
      if (h) {
        flush()
        const level = h[1].length
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
        stack.push({ level, text: h[2].replace(/[*_`]/g, '') })
        headings.push({ level, text: h[2].replace(/[*_`]/g, ''), line: bodyLine + i })
        cur = { heading: stack.map((s) => s.text).join(' > '), line: bodyLine + i, buf: [] }
        return
      }
      for (const m of line.matchAll(/(!?)\[\[([^\]|#\n]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) out.push({ target: m[2].trim().replace(/\\$/, ''), embed: m[1] === '!', line: bodyLine + i })
    }
    cur.buf.push(line)
  })
  flush()
  const tagProp = props.tags || props.tag || ''
  const tags = [...new Set([...tagProp.split(/[,\s]+/).map((t) => t.replace(/^#/, '')).filter(Boolean)])]
  const title = path.basename(rel, '.md')
  return {
    rel, title, folder: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '', size: st.size, mtime: st.mtimeMs, birth: st.birthtimeMs, hash: sha(raw), props, tags, headings, sections, out,
    resolved: new Set(), missing: new Set(), titleNorm: fold(title), words: (body.match(/\S+/g) || []).length, text: raw,
  }
}

export interface LibraryOptions {
  /** Where review decisions are kept. Never inside the library. */
  stateDir?: string
  /** Extra folders to look in for pictures that are not inside the library. */
  mediaRoots?: string[]
  now?: () => number
}

/** What time travel (time.ts) needs of a note. */
export type DatedNote = Pick<Parsed, 'rel' | 'title' | 'mtime' | 'birth' | 'hash' | 'props' | 'text'> & { readonly resolved: ReadonlySet<string> }

export class Library {
  /** Told when notes appeared, changed or went, and which one the person saved here. Set by time.ts. */
  onNotes?: (saved?: string) => void
  *dated(): Iterable<DatedNote> {
    yield* this.notes.values()
  }
  /** Constructed only for a person looking at a study. Replacing a parsed note drops its old URLs. */
  private studyLinks = new WeakMap<Parsed, Map<string, number>>()
  private preparingLinks?: Promise<void>
  private linksReady = false
  private notes = new Map<string, Parsed>()
  private byName = new Map<string, string[]>()
  private inlinks = new Map<string, Set<string>>()
  private seen = 0
  private mediaIndex: Map<string, string> | null = null
  private builtAt = 0

  constructor(readonly root: string, private opts: LibraryOptions = {}) {}

  get name(): string {
    return path.basename(this.root)
  }
  private now(): number {
    return this.opts.now ? this.opts.now() : Date.now()
  }

  /** Walks the folder and re-reads only what changed. Cheap enough to call before every answer. */
  refresh(force = false): void {
    if (!force && this.now() - this.seen < 3000 && this.notes.size) return
    this.seen = this.now()
    const live = new Set<string>()
    let changed = false
    const walk = (dir: string): void => {
      let ents: fs.Dirent[]
      try {
        ents = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of ents) {
        if (e.name.startsWith('.') && e.isDirectory()) continue
        const abs = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (!SKIP_DIRS.has(e.name)) walk(abs)
        } else if (e.name.toLowerCase().endsWith('.md')) {
          const rel = path.relative(this.root, abs).split(path.sep).join('/')
          live.add(rel)
          try {
            const st = fs.statSync(abs)
            const have = this.notes.get(rel)
            if (!have || have.mtime !== st.mtimeMs || have.size !== st.size) {
              this.notes.set(rel, parse(this.root, abs, st))
              changed = true
            }
          } catch {
            /* vanished while scanning */
          }
        }
      }
    }
    walk(this.root)
    for (const k of [...this.notes.keys()]) if (!live.has(k)) { this.notes.delete(k); changed = true }
    const first = !this.builtAt
    if (changed || first) this.link()
    this.builtAt = this.now()
    if (changed || first) this.onNotes?.()
  }

  private link(): void {
    this.linksReady = false
    this.byName.clear()
    this.inlinks.clear()
    const byPath = new Map<string, string>()
    for (const n of this.notes.values()) {
      const k = n.title.toLowerCase()
      this.byName.set(k, [...(this.byName.get(k) || []), n.rel])
      byPath.set(n.rel.toLowerCase().replace(/\.md$/, ''), n.rel)
    }
    for (const n of this.notes.values()) {
      n.resolved = new Set()
      n.missing = new Set()
      for (const l of n.out) {
        if (l.embed && MEDIA_EXT[path.extname(l.target).toLowerCase()]) continue
        const hit = byPath.get(l.target.toLowerCase().replace(/\.md$/, '')) || this.byName.get(l.target.split('/').pop()!.toLowerCase().replace(/\.md$/, ''))?.[0]
        if (hit && hit !== n.rel) {
          n.resolved.add(hit)
          this.inlinks.set(hit, (this.inlinks.get(hit) || new Set()).add(n.rel))
        } else if (!hit) n.missing.add(l.target)
      }
    }
  }

  resolve(ref: string): string | null {
    this.refresh()
    const clean = ref.replace(/\\/g, '/').replace(/\.md$/i, '')
    if (this.notes.has(clean + '.md')) return clean + '.md'
    if (this.notes.has(ref)) return ref
    return this.byName.get(clean.split('/').pop()!.toLowerCase())?.[0] || null
  }

  /** Share the first, lazy scan between requests. Let Stop, user input and the
   * other agents run between batches of Markdown. A warm view needs no repeat. */
  prepareStudyLinks(): Promise<void> {
    this.refresh()
    if (this.preparingLinks) return this.preparingLinks
    if (this.linksReady) return Promise.resolve()
    this.preparingLinks = this.warmLinks().finally(() => { this.preparingLinks = undefined })
    return this.preparingLinks
  }

  private async warmLinks(): Promise<void> {
    let start = performance.now()
    for (const note of this.notes.values()) {
      if (!this.studyLinks.has(note)) this.studyLinks.set(note, noteAddresses(note.text))
      if (performance.now() - start >= 6) {
        await new Promise<void>(done => setImmediate(done))
        start = performance.now()
      }
    }
    this.linksReady = true
  }

  *studyNotes(name: string, sought: ReadonlySet<string>): Iterable<StudyNeighbor> {
    this.refresh()
    for (const note of this.notes.values()) {
      const copy = note.props.ensemble_skill === name
      if (!copy && !sought.size) continue
      let addresses = this.studyLinks.get(note)
      if (!addresses) {
        this.studyLinks.set(note, addresses = noteAddresses(note.text))
      }
      const urls = [...addresses.keys()].filter(url => sought.has(url))
      if (urls.length || copy) yield {
        kind: 'note', ref: note.rel, title: note.title, urls, locations: urls.map(url => addresses.get(url)!),
        copy, revision: copy ? Number(note.props.revision) : undefined,
      }
    }
  }

  /**
   * Tags and property names of every note, from the cached index (the text kept by refresh; no file is opened).
   * Tags: YAML tags (read by propertyYaml, falling back to the simple header parse for a malformed or unsupported
   * value) plus inline #tags in the body, with code and comments left out. Lower case, nested as a/b, deduplicated.
   */
  propertyIndex(): CortexPropertyIndexRow[] {
    this.refresh()
    const rows: CortexPropertyIndexRow[] = []
    for (const n of this.notes.values()) {
      // Property names: every top-level key in the header, quoted or plain (parseFrontmatter skips quoted keys).
      const head = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(n.text)
      const names = new Set<string>()
      for (const line of head ? head[1].split(/\r?\n/) : []) {
        const k = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z_][\w -]*))\s*:/.exec(line)
        if (k) names.add((k[1] ?? k[2] ?? k[3]).trim())
      }
      // YAML tags from the simple header parse, with a trailing comment removed. A list that is not closed is malformed: this note's YAML tags are left out.
      const tags = new Set<string>()
      const value = (n.props.tags ?? n.props.tag ?? '').replace(/\s+#.*$/, '').trim()
      if (!(value.startsWith('[') && !value.endsWith(']'))) {
        for (const item of value.replace(/^\[|\]$/g, '').split(/[,\s]+/)) addTag(tags, item.replace(/^["']|["']$/g, ''))
      }
      // Inline #tags in the body, with code and comments left out.
      const { body } = parseFrontmatter(n.text)
      const prose = body.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[ \t]*$/gm, ' ').replace(/`[^`\n]*`/g, ' ').replace(/%%[\s\S]*?%%/g, ' ')
      // An inline #word of exactly 3, 6 or 8 hex characters with a digit is a colour (#f26b3a), not a tag; #facade and #bed stay tags. YAML tags are always tags.
      for (const m of prose.matchAll(/(?:^|[\s(,;>])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gmu)) {
        if (/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(m[1]) && /\d/.test(m[1])) continue
        addTag(tags, m[1])
      }
      rows.push({ path: n.rel, title: n.title, folder: n.folder, tags: [...tags].sort(), propertyNames: [...names].sort() })
    }
    return rows.sort((a, b) => a.path.localeCompare(b.path))
  }

  info(): CortexLibraryInfo {
    this.refresh()
    return { name: this.name, path: this.root, notes: this.notes.size, indexedAt: this.builtAt }
  }

  tree(): CortexTreeNode {
    this.refresh()
    const root: CortexTreeNode = { name: this.name, path: '', count: 0, children: [] }
    const at = (p: string): CortexTreeNode => {
      let node = root
      let acc = ''
      for (const part of p ? p.split('/') : []) {
        acc = acc ? `${acc}/${part}` : part
        let kid = node.children.find((c) => c.name === part)
        if (!kid) node.children.push((kid = { name: part, path: acc, count: 0, children: [] }))
        node = kid
      }
      return node
    }
    for (const n of this.notes.values()) {
      let node = root
      node.count++
      let acc = ''
      for (const part of n.folder ? n.folder.split('/') : []) {
        acc = acc ? `${acc}/${part}` : part
        let kid = node.children.find((c) => c.name === part)
        if (!kid) node.children.push((kid = { name: part, path: acc, count: 0, children: [] }))
        kid.count++
        node = kid
      }
    }
    void at
    const sort = (t: CortexTreeNode): void => {
      t.children.sort((a, b) => (a.name.startsWith('_') ? 1 : 0) - (b.name.startsWith('_') ? 1 : 0) || b.count - a.count || a.name.localeCompare(b.name))
      t.children.forEach(sort)
    }
    sort(root)
    return root
  }

  list(folder: string, limit = 200): CortexNoteRow[] {
    this.refresh()
    const rows = [...this.notes.values()].filter((n) => n.folder === folder).map(rowOf)
    return rows.sort((a, b) => b.mtime - a.mtime || a.title.localeCompare(b.title)).slice(0, limit)
  }

  recent(limit = 12): CortexNoteRow[] {
    this.refresh()
    return [...this.notes.values()].map(rowOf).sort((a, b) => b.mtime - a.mtime).slice(0, limit)
  }

  search(query: string, opts: { limit?: number; folder?: string } = {}): CortexHit[] {
    this.refresh()
    const toks = tokens(query)
    const limit = opts.limit ?? 20
    if (!toks.length) return this.recent(limit).map((r) => ({ path: r.path, title: r.title, folder: r.folder, snippet: '', score: 0, type: r.type, updated: r.updated, kind: 'note' as const }))
    const hits: CortexHit[] = []
    for (const n of this.notes.values()) {
      if (opts.folder && !(n.folder === opts.folder || n.folder.startsWith(opts.folder + '/'))) continue
      let score = 0
      let all = true
      const pathNorm = fold(n.rel)
      let best: Section | null = null
      let bestScore = -1
      for (const t of toks) {
        let s = 0
        if (n.titleNorm.includes(t)) s += new RegExp(`(^|[^\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(n.titleNorm) ? 12 : 7
        if (pathNorm.includes(t)) s += 2
        let body = 0
        for (const sec of n.sections) {
          const hc = fold(sec.heading).includes(t) ? 5 : 0
          let c = 0
          for (let i = sec.norm.indexOf(t); i >= 0 && c < 6; i = sec.norm.indexOf(t, i + t.length)) c++
          body += c
          s += hc
        }
        s += Math.min(body, 6)
        if (!s) all = false
        score += s
      }
      if (!score) continue
      for (const sec of n.sections) {
        let sc = 0
        for (const t of toks) {
          if (fold(sec.heading).includes(t)) sc += 3
          if (sec.norm.includes(t)) sc += 2
        }
        if (sc > bestScore) { bestScore = sc; best = sec }
      }
      if (all) score *= 1.6
      score *= 1 + Math.max(0, 1 - (this.now() - n.mtime) / (400 * DAY)) * 0.15
      hits.push({ path: n.rel, title: n.title, folder: n.folder, heading: best?.heading || undefined, snippet: snippetOf(best, toks), score, type: n.props.type, status: n.props.status, updated: n.props.updated || undefined, kind: 'note' })
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit)
  }

  read(ref: string, maxChars = 400_000): CortexNote | null {
    const rel = this.resolve(ref)
    if (!rel) return null
    const n = this.notes.get(rel)!
    let raw = n.text
    try {
      raw = fs.readFileSync(path.join(this.root, rel), 'utf8')
    } catch {
      /* use the parsed copy */
    }
    const hash = sha(raw)
    const { props, body, bodyLine } = parseFrontmatter(raw)
    const lines = body.split(/\r?\n/)
    const back = [...(this.inlinks.get(rel) || [])].map((p) => this.notes.get(p)!).filter(Boolean)
    return {
      path: rel, title: n.title, folder: n.folder, content: raw.length > maxChars ? raw.slice(0, maxChars) : raw, truncated: raw.length > maxChars || undefined, mtime: n.mtime, hash,
      props: Object.entries(props).filter(([k]) => ['type', 'status', 'created', 'updated', 'author', 'area', 'tags', 'source', 'valid_until', 'superseded_by', 'brain_region'].includes(k)),
      outline: n.headings,
      links: [...n.resolved].map((p) => ({ path: p, title: this.notes.get(p)?.title || p })),
      backlinks: back.map((b) => ({ path: b.rel, title: b.title, snippet: contextOf(b.text, n.title) })).slice(0, 40),
      missing: [...n.missing].slice(0, 30),
      sources: sourcesIn(lines, bodyLine),
      flags: flagsOf(props, lines, this.now()).map((f) => (f.line !== undefined ? { ...f, line: f.line + bodyLine } : f)),
      media: this.mediaOf(n),
      words: n.words,
    }
  }

  save(ref: string, content: string, expectedHash: string | null): CortexSaveResult {
    const rel = this.resolve(ref) || (ref.endsWith('.md') ? ref : null)
    if (!rel || rel.includes('..') || path.isAbsolute(rel)) return { ok: false, error: 'That path is not inside the library.' }
    const abs = path.join(this.root, rel)
    let onDisk: string | null = null
    try {
      onDisk = fs.readFileSync(abs, 'utf8')
    } catch {
      onDisk = null
    }
    if (onDisk !== null && expectedHash !== null && sha(onDisk) !== expectedHash) return { ok: false, conflict: true, theirsHash: sha(onDisk), theirs: onDisk }
    try {
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      const tmp = `${abs}.cortex-${process.pid}.tmp`
      fs.writeFileSync(tmp, content, 'utf8')
      fs.renameSync(tmp, abs)
      const st = fs.statSync(abs)
      this.notes.set(rel, parse(this.root, abs, st))
      this.link()
      this.onNotes?.(rel)
      return { ok: true, hash: sha(content), mtime: st.mtimeMs }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }

  // ── media
  private buildMediaIndex(): Map<string, string> {
    if (this.mediaIndex) return this.mediaIndex
    const idx = new Map<string, string>()
    const walk = (dir: string, base: string, depth: number): void => {
      if (depth > 6) return
      let ents: fs.Dirent[] = []
      try {
        ents = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of ents) {
        if (e.name.startsWith('.')) continue
        const abs = path.join(dir, e.name)
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(abs, base, depth + 1) }
        else if (MEDIA_EXT[path.extname(e.name).toLowerCase()] && !idx.has(e.name.toLowerCase())) idx.set(e.name.toLowerCase(), abs)
      }
    }
    walk(this.root, this.root, 0)
    for (const r of this.opts.mediaRoots || []) walk(r, r, 0)
    return (this.mediaIndex = idx)
  }

  /** Absolute path of a picture or file the note refers to, or null. Only paths inside the library or a media root. */
  mediaPath(ref: string, fromNote?: string): string | null {
    const clean = ref.replace(/\\/g, '/').split('#')[0].split('|')[0].trim()
    if (!clean || /^[a-z]+:\/\//i.test(clean)) return null
    const tries: string[] = []
    if (fromNote) tries.push(path.join(this.root, path.dirname(fromNote), clean))
    tries.push(path.join(this.root, clean))
    for (const t of tries) {
      const abs = path.resolve(t)
      if (abs.startsWith(path.resolve(this.root) + path.sep) && fs.existsSync(abs)) return abs
    }
    return this.buildMediaIndex().get(path.basename(clean).toLowerCase()) || null
  }

  private mediaOf(n: Parsed): CortexMedia[] {
    const out: CortexMedia[] = []
    const seen = new Set<string>()
    const add = (ref: string): void => {
      const ext = path.extname(ref.split('#')[0]).toLowerCase()
      const kind = MEDIA_EXT[ext]
      if (!kind || seen.has(ref)) return
      seen.add(ref)
      const abs = this.mediaPath(ref, n.rel)
      let bytes: number | undefined
      try {
        if (abs) bytes = fs.statSync(abs).size
      } catch {
        /* gone */
      }
      out.push({ ref, path: abs ? path.relative(this.root, abs).split(path.sep).join('/').replace(/^\.\.\/.*/, abs) : null, name: path.basename(ref), kind, bytes })
    }
    for (const l of n.out) if (l.embed) add(l.target)
    for (const m of n.text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) add(decodeURI(m[1]))
    return out.slice(0, 60)
  }

  /** A picture as a data URL, for the window. Pictures over 6 MB are not sent. */
  asset(ref: string, fromNote?: string): { mime: string; url: string; bytes: number } | null {
    const abs = this.mediaPath(ref, fromNote)
    if (!abs) return null
    const mime = MIME[path.extname(abs).toLowerCase()]
    if (!mime) return null
    try {
      const st = fs.statSync(abs)
      if (st.size > 6 * 1024 * 1024) return null
      return { mime, url: `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}`, bytes: st.size }
    } catch {
      return null
    }
  }

  // ── graph
  /** `orphans`: include notes with no links at all (the brain view shows them and can list only them). */
  graph(opts: { focus?: string; depth?: 1 | 2 | 3; max?: number; orphans?: boolean } = {}): CortexGraphData {
    this.refresh()
    const max = opts.max ?? (opts.focus ? 90 : 2500)
    const degree = (p: string): number => (this.notes.get(p)?.resolved.size || 0) + (this.inlinks.get(p)?.size || 0)
    let ids: string[]
    if (opts.focus) {
      const focus = this.resolve(opts.focus)
      if (!focus) return { nodes: [], edges: [], totals: this.totals() }
      const dist = new Map([[focus, 0]])
      let frontier = [focus]
      for (let d = 1; d <= (opts.depth ?? 2); d++) {
        const cand = new Set<string>()
        for (const p of frontier) for (const q of [...(this.notes.get(p)?.resolved || []), ...(this.inlinks.get(p) || [])]) if (!dist.has(q)) cand.add(q)
        const pick = [...cand].sort((a, b) => degree(b) - degree(a)).slice(0, d === 1 ? Math.floor(max * 0.6) : Math.max(0, max - dist.size))
        for (const q of pick) dist.set(q, d)
        frontier = pick
      }
      ids = [...dist.keys()]
    } else ids = [...this.notes.keys()].filter((p) => opts.orphans || degree(p) > 0).sort((a, b) => degree(b) - degree(a)).slice(0, max)
    const set = new Set(ids)
    const nodes: CortexGraphNode[] = ids.map((p) => this.nodeOf(p))
    const edges: CortexGraphEdge[] = []
    for (const p of ids) for (const q of this.notes.get(p)!.resolved) if (set.has(q)) edges.push({ source: p, target: q })
    // notes that link to a note that does not exist yet, shown as ghosts
    const ghost = new Map<string, string[]>()
    for (const p of ids) for (const t of this.notes.get(p)!.missing) ghost.set(t, [...(ghost.get(t) || []), p])
    for (const [t, from] of [...ghost.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, opts.focus ? 10 : 60)) {
      const id = `ghost:${t}`
      nodes.push({ id, title: t.split('/').pop()!, folder: '', tags: [], links: 0, inlinks: from.length, ghost: true })
      for (const f of from.slice(0, 3)) edges.push({ source: f, target: id })
    }
    // suggested links: notes that are not linked but share two or more distinctive words in their titles
    if (opts.focus) {
      const real = nodes.filter((n) => !n.ghost)
      const words = new Map(real.map((n) => [n.id, new Set(fold(n.title).split(/[^a-z0-9]+/).filter((w) => w.length > 4))]))
      let k = 0
      for (let i = 0; i < real.length && k < 6; i++) for (let j = i + 1; j < real.length && k < 6; j++) {
        const a = real[i], b = real[j]
        if (this.notes.get(a.id)!.resolved.has(b.id) || this.notes.get(b.id)!.resolved.has(a.id)) continue
        const shared = [...words.get(a.id)!].filter((w) => words.get(b.id)!.has(w))
        if (shared.length >= 2) { edges.push({ source: a.id, target: b.id, suggested: true, weight: Math.min(0.95, 0.6 + shared.length * 0.1) }); k++ }
      }
    }
    return { nodes, edges, totals: this.totals() }
  }

  private nodeOf(p: string): CortexGraphNode {
    const n = this.notes.get(p)!
    const links = n.resolved.size
    const inl = this.inlinks.get(p)?.size || 0
    return { id: p, title: n.title, folder: n.folder, type: n.props.type, status: n.props.status || undefined, region: n.props.brain_region || undefined, tags: n.tags, created: n.props.created, updated: n.props.updated, links, inlinks: inl, orphan: !links && !inl }
  }

  /** Links that point nowhere: how many, and how many different names. */
  missingStats(): { links: number; targets: number } {
    this.refresh()
    let links = 0
    const names = new Set<string>()
    for (const n of this.notes.values()) for (const m of n.missing) { links++; names.add(m.toLowerCase()) }
    return { links, targets: names.size }
  }

  private totals(): CortexGraphData['totals'] {
    let links = 0, orphans = 0
    const miss = new Set<string>()
    for (const [p, n] of this.notes) {
      links += n.resolved.size
      if (!n.resolved.size && !this.inlinks.get(p)?.size) orphans++
      for (const m of n.missing) miss.add(m)
    }
    return { notes: this.notes.size, links, missing: miss.size, orphans }
  }

  // ── review queue
  review(): ReviewItem[] {
    this.refresh()
    const state = this.reviewState()
    const items: ReviewItem[] = []
    const now = this.now()
    const push = (i: Omit<ReviewItem, 'state'>): void => {
      const st = state[i.id]
      if (st && st.until && st.until < now) delete state[i.id]
      items.push({ ...i, state: state[i.id]?.state === 'snoozed' && state[i.id].until && state[i.id].until! > now ? 'snoozed' : state[i.id]?.state === 'dismissed' || state[i.id]?.state === 'accepted' ? state[i.id].state : 'open' })
    }
    for (const n of this.notes.values()) {
      const { props, body, bodyLine } = parseFrontmatter(n.text)
      const lines = body.split(/\r?\n/)
      const at = Date.parse(props.updated || '') || n.mtime
      for (const f of flagsOf(props, lines, now)) {
        const id = `${f.kind}:${n.rel}:${f.line ?? 0}`
        const quote = f.line !== undefined ? plainLine(lines[f.line]) : ''
        if (f.kind === 'contested') push({ id, kind: 'conflict', title: trim(quote || `${n.title} has a contested claim`, 140), why: 'The note itself says this is contested, but nothing settles it.', path: n.rel, line: bodyLine + (f.line || 0), suggest: 'Re-read both sources, keep the one that is right, and link the other as superseded.', by: 'Cortex', at })
        else if (f.kind === 'superseded') push({ id, kind: 'superseded', title: trim(quote || `${n.title} is marked superseded`, 140), why: f.detail ? `Superseded ${f.detail}.` : 'A later note or measurement replaces this.', path: n.rel, line: bodyLine + (f.line || 0), suggest: 'Mark the old figure superseded_by the newer note and keep both dates.', by: 'Cortex', at })
        else if (f.kind === 'expiring' || f.kind === 'expired') push({ id, kind: 'expiring', title: `${n.title}: ${f.label.toLowerCase()}`, why: 'Facts with a validity date need re-reading before they lapse.', path: n.rel, suggest: 'Re-read the source and set a new valid_until, or let it lapse.', by: 'Cortex', at })
      }
      if ((props.type === 'source' || props.type === 'research') && !sourcesIn(lines).length && n.words > 80) push({ id: `unsourced:${n.rel}`, kind: 'unsourced', title: `${n.title} has no source link`, why: 'A source note should say where each claim came from, with a link and a date.', path: n.rel, suggest: 'Add the source and the date you read it, or mark the claims unverified.', by: 'Cortex', at })
      else if (props.status === 'active' && at && now - at > 240 * DAY && n.words > 120) push({ id: `stale:${n.rel}`, kind: 'stale', title: `${n.title} has not been updated for ${Math.round((now - at) / DAY)} days`, why: 'It is marked active, but nothing in it changed for a long time.', path: n.rel, suggest: 'Confirm it is still true, or set its status to archived.', by: 'Cortex', at })
    }
    const orphans = [...this.notes.values()].filter((n) => !n.resolved.size && !this.inlinks.get(n.rel)?.size)
    if (orphans.length) push({ id: 'orphans', kind: 'orphans', title: `${orphans.length} notes link to nothing, and nothing links to them`, why: 'Notes with no links in or out are hard to find again.', group: orphans.slice(0, 200).map((n) => n.rel), suggest: 'Open each in the graph, link it to a note it belongs with, or archive it.', by: 'Cortex', at: now })
    const miss = new Map<string, number>()
    for (const n of this.notes.values()) for (const m of n.missing) miss.set(m, (miss.get(m) || 0) + 1)
    if (miss.size) push({ id: 'missing', kind: 'missing', title: `${[...miss.values()].reduce((a, b) => a + b, 0)} links point to ${miss.size} notes that do not exist yet`, why: 'They show as ghost notes in the graph. Some are typos, some are notes you meant to write.', group: [...miss.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([t, c]) => `${t} (${c})`), suggest: 'Create the ones that matter. Fix the rest.', by: 'Cortex', at: now })
    const order: Record<string, number> = { conflict: 0, unsourced: 1, superseded: 2, expiring: 3, stale: 4, missing: 5, orphans: 6 }
    return items.sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || order[a.kind] - order[b.kind] || b.at - a.at)
  }

  private stateFile(): string | null {
    return this.opts.stateDir ? path.join(this.opts.stateDir, 'review-state.json') : null
  }
  private reviewState(): Record<string, { state: ReviewItem['state']; until?: number }> {
    const f = this.stateFile()
    if (!f) return this.memState
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'))
    } catch {
      return {}
    }
  }
  private memState: Record<string, { state: ReviewItem['state']; until?: number }> = {}
  decide(id: string, state: ReviewItem['state'], snoozeDays = 7): void {
    const s = this.reviewState()
    s[id] = state === 'snoozed' ? { state, until: this.now() + snoozeDays * DAY } : { state }
    const f = this.stateFile()
    if (!f) { this.memState = s; return }
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, JSON.stringify(s))
  }
}

function rowOf(n: Parsed): CortexNoteRow {
  return { path: n.rel, title: n.title, folder: n.folder, type: n.props.type, updated: n.props.updated, mtime: n.mtime }
}

function snippetOf(sec: Section | null, toks: string[]): string {
  if (!sec || !sec.text) return ''
  const flat = sec.text.replace(/!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#>*_`|]+/g, ' ').replace(/(?:\s*-{3,}\s*)+/g, ' · ').replace(/\s+/g, ' ').trim()
  const f = fold(flat)
  let at = -1
  for (const t of toks) { const i = f.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i }
  const start = Math.max(0, at - 70)
  return (start > 0 ? '…' : '') + flat.slice(start, start + 220).trim() + (start + 220 < flat.length ? '…' : '')
}

function contextOf(text: string, title: string): string {
  const i = text.toLowerCase().indexOf(`[[${title.toLowerCase()}`)
  if (i < 0) return ''
  const from = text.lastIndexOf('\n', i) + 1
  const to = text.indexOf('\n', i)
  return text.slice(from, to < 0 ? undefined : to).replace(/[#>*_`|]+/g, ' ').replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, a, b) => b || a).replace(/\s+/g, ' ').trim().slice(0, 160)
}
