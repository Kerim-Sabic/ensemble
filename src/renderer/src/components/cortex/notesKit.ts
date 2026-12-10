// Pure helpers for the Cortex window's Obsidian-style habits: the quick switcher's fuzzy match, dates and templates
// (daily note, new note from a template) and unlinked mentions. No React, no IPC, so they can be tested on their own.

// ───────────── Fuzzy match by name (the quick switcher) ─────────────

export interface Fuzzy {
  score: number
  /** Indexes in the text that matched, for highlighting. */
  hits: number[]
}

const isStart = (s: string, i: number): boolean => i === 0 || /[\s\-_/.(]/.test(s[i - 1]) || (s[i - 1] === s[i - 1].toLowerCase() && s[i] !== s[i].toLowerCase())

/**
 * Letters in order, even with gaps ("dn" matches "Daily notes"), as Obsidian's quick switcher does.
 * Higher is better: a whole-word prefix beats letters at word starts, which beat letters in a row, which beat scattered ones.
 * Returns null when the letters do not all appear in order.
 */
export function fuzzy(query: string, text: string): Fuzzy | null {
  const q = query.trim().toLowerCase()
  if (!q) return { score: 0, hits: [] }
  const t = text.toLowerCase()
  // Plain substring first: it is what people mean most of the time.
  const at = t.indexOf(q)
  if (at >= 0) {
    const hits = [...q].map((_, i) => at + i)
    return { score: 1000 - at * 2 + (at === 0 ? 300 : isStart(text, at) ? 150 : 0) - (t.length - q.length) * 0.5, hits }
  }
  const words = q.split(/\s+/).filter(Boolean)
  if (words.length > 1) {
    // Several words: each must match somewhere, in any order.
    let score = 0
    const hits: number[] = []
    for (const w of words) {
      const f = fuzzy(w, text)
      // With several words each one must be written there, or start a word and stay close together: scattered letters
      // across a long title ("tide" in "norThwInD … rElaunch") are noise.
      if (!f) return null
      const tight = t.includes(w) || (isStart(text, f.hits[0]) && f.hits[f.hits.length - 1] - f.hits[0] < w.length * 2)
      if (!tight) return null
      score += f.score
      hits.push(...f.hits)
    }
    return { score: score / words.length - 50, hits: [...new Set(hits)].sort((a, b) => a - b) }
  }
  const hits: number[] = []
  let score = 0
  let from = 0
  let prev = -2
  for (const ch of q) {
    let i = t.indexOf(ch, from)
    // Prefer the next word start that has this letter, when there is one before a long gap.
    const start = (() => {
      for (let j = i; j >= 0 && j < t.length; j = t.indexOf(ch, j + 1)) if (isStart(text, j)) return j
      return -1
    })()
    if (start >= 0 && prev + 1 !== i) i = start
    if (i < 0) return null
    score += i === prev + 1 ? 30 : isStart(text, i) ? 40 : 5
    score -= Math.min(20, i - prev - 1)
    hits.push(i)
    prev = i
    from = i + 1
  }
  return { score: score - t.length * 0.3, hits }
}

/** The notes whose names match, best first, recent notes winning ties. */
export function rankByName<T extends { path: string; title: string }>(rows: T[], query: string, recent: string[] = [], limit = 30): (T & { hits: number[] })[] {
  const order = new Map(recent.map((p, i) => [p, i]))
  if (!query.trim()) {
    return [...rows].sort((a, b) => (order.get(a.path) ?? 1e9) - (order.get(b.path) ?? 1e9)).slice(0, limit).map((r) => ({ ...r, hits: [] }))
  }
  const out: (T & { hits: number[]; s: number })[] = []
  for (const r of rows) {
    const f = fuzzy(query, r.title) ?? (() => {
      // A query with a slash means a folder: match the whole path then.
      const g = query.includes('/') ? fuzzy(query, r.path.replace(/\.md$/i, '')) : null
      return g ? { score: g.score - 100, hits: [] } : null
    })()
    if (f) out.push({ ...r, hits: f.hits, s: f.score + (order.has(r.path) ? 40 - Math.min(40, order.get(r.path)!) : 0) })
  }
  // When some names contain the words as typed, letters scattered across other names ("d…o…ck" in "Route map
  // dashboard mockup") are noise: keep only the close ones then.
  const q = query.trim().toLowerCase()
  const contiguous = (r: { title: string }): boolean => r.title.toLowerCase().includes(q)
  const close = (r: { hits: number[] }): boolean => !r.hits.length || r.hits[r.hits.length - 1] - r.hits[0] < q.length * 2
  const kept = out.some(contiguous) ? out.filter((r) => contiguous(r) || close(r)) : out
  return kept.sort((a, b) => b.s - a.s || a.title.length - b.title.length).slice(0, limit).map(({ s: _s, ...r }) => r as T & { hits: number[] })
}

// ───────────── Dates: the moment.js tokens Obsidian's daily notes and templates use ─────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const pad = (n: number, w = 2): string => String(n).padStart(w, '0')

/** Formats a date with moment.js tokens (YYYY, YY, MMMM, MMM, MM, M, DD, D, dddd, ddd, HH, H, hh, h, mm, ss, A, a, Do, ww/W) and [literal] text. */
export function formatDate(format: string, d: Date): string {
  const week = (() => {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
    const day = t.getUTCDay() || 7
    t.setUTCDate(t.getUTCDate() + 4 - day)
    return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7)
  })()
  const ord = (n: number): string => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')
  const h12 = d.getHours() % 12 || 12
  const map: Record<string, () => string> = {
    YYYY: () => String(d.getFullYear()),
    YY: () => String(d.getFullYear()).slice(-2),
    MMMM: () => MONTHS[d.getMonth()],
    MMM: () => MONTHS[d.getMonth()].slice(0, 3),
    MM: () => pad(d.getMonth() + 1),
    M: () => String(d.getMonth() + 1),
    Do: () => ord(d.getDate()),
    DD: () => pad(d.getDate()),
    D: () => String(d.getDate()),
    dddd: () => DAYS[d.getDay()],
    ddd: () => DAYS[d.getDay()].slice(0, 3),
    HH: () => pad(d.getHours()),
    H: () => String(d.getHours()),
    hh: () => pad(h12),
    h: () => String(h12),
    mm: () => pad(d.getMinutes()),
    ss: () => pad(d.getSeconds()),
    A: () => (d.getHours() < 12 ? 'AM' : 'PM'),
    a: () => (d.getHours() < 12 ? 'am' : 'pm'),
    ww: () => pad(week),
    w: () => String(week),
    WW: () => pad(week),
    W: () => String(week),
  }
  return format.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a|WW|W|ww|w/g, (tok, literal: string | undefined) => (literal !== undefined ? literal : map[tok]?.() ?? tok))
}

// ───────────── Templates and the daily note ─────────────

/** What Obsidian's Templates and Daily notes plugins keep in .obsidian/templates.json and daily-notes.json. */
export interface NoteSettings {
  daily?: { folder?: string; format?: string; template?: string }
  templates?: { folder?: string; dateFormat?: string; timeFormat?: string }
}

/** Fills {{title}}, {{date}}, {{time}}, {{date:FORMAT}} and {{time:FORMAT}} the way Obsidian's Templates plugin does. */
export function fillTemplate(text: string, o: { title: string; date: Date; dateFormat?: string; timeFormat?: string }): string {
  return text.replace(/\{\{\s*(title|date|time)\s*(?::\s*([^}]*?)\s*)?\}\}/gi, (_m, what: string, fmt: string | undefined) => {
    const k = what.toLowerCase()
    if (k === 'title') return o.title
    if (k === 'date') return formatDate(fmt || o.dateFormat || 'YYYY-MM-DD', o.date)
    return formatDate(fmt || o.timeFormat || 'HH:mm', o.date)
  })
}

const cleanFolder = (f?: string): string => (f || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim()

/** Where today's note lives: the folder and date format from the daily-notes settings (YYYY-MM-DD in the library's root by default). */
export function dailyPath(s: NoteSettings['daily'] | undefined, d: Date): string {
  const name = formatDate((s?.format || '').trim() || 'YYYY-MM-DD', d)
  const folder = cleanFolder(s?.folder)
  return (folder ? folder + '/' : '') + name + '.md'
}

/** The note a template setting points at, as a library path ("Templates/Daily" → "Templates/Daily.md"). */
export function templatePath(ref: string | undefined): string | null {
  const r = cleanFolder(ref)
  return r ? (r.toLowerCase().endsWith('.md') ? r : r + '.md') : null
}

/** The folder templates come from: the Templates plugin's setting, else a top-level folder called Templates. */
export function templatesFolder(s: NoteSettings | null | undefined, folders: string[]): string | null {
  const set = cleanFolder(s?.templates?.folder)
  if (set) return set
  return folders.find((f) => /^templates?$/i.test(f)) ?? null
}

// ───────────── Unlinked mentions ─────────────

export interface Mention {
  /** Where in the text the mention starts, and how long it is. */
  index: number
  length: number
  /** 1-based line. */
  line: number
  /** The words around it, for the list. */
  before: string
  text: string
  after: string
}

/** Ranges that must not be touched: frontmatter, code, existing [[links]] and ![[embeds]], [text](urls), bare URLs, and #tags. */
function protectedRanges(s: string): [number, number][] {
  const out: [number, number][] = []
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(s)
  if (fm) out.push([0, fm[0].length])
  for (const re of [/```[\s\S]*?```/g, /~~~[\s\S]*?~~~/g, /`[^`\n]*`/g, /!?\[\[[^\]\n]*\]\]/g, /\[[^\]\n]*\]\([^)\n]*\)/g, /https?:\/\/\S+/g, /(^|\s)#[\p{L}\p{N}_/-]+/gu]) {
    for (const m of s.matchAll(re)) out.push([m.index!, m.index! + m[0].length])
  }
  return out
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Places where a note's name (or one of its aliases) is written as plain text, not as a link: Obsidian's "unlinked mentions".
 * Whole words only, any case; never inside code, frontmatter, links, URLs or tags. Names shorter than 3 letters are ignored (too many false hits).
 */
export function findMentions(content: string, names: string[], max = 20): Mention[] {
  const wanted = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))].sort((a, b) => b.length - a.length)
  if (!wanted.length) return []
  const guard = protectedRanges(content)
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(${wanted.map(escapeRe).join('|')})(?![\\p{L}\\p{N}_])`, 'giu')
  const out: Mention[] = []
  for (const m of content.matchAll(re)) {
    const a = m.index!
    const b = a + m[0].length
    if (guard.some(([x, y]) => a < y && b > x)) continue
    const lineStart = content.lastIndexOf('\n', a - 1) + 1
    const lineEnd = content.indexOf('\n', b) < 0 ? content.length : content.indexOf('\n', b)
    const line = content.slice(0, a).split('\n').length
    const strip = (t: string): string => t.replace(/^\s*(?:[-*+]|\d+\.|#{1,6}|>)\s+/, '').replace(/[*_]{1,2}/g, '')
    const before = strip(content.slice(lineStart, a))
    out.push({ index: a, length: m[0].length, line, before: before.length > 60 ? '…' + before.slice(-60) : before, text: m[0], after: content.slice(b, lineEnd).slice(0, 70) + (lineEnd - b > 70 ? '…' : '') })
    if (out.length >= max) break
  }
  return out
}

/**
 * Turns one mention into a link: "Isaac Newton" → [[Isaac Newton]], "isaac newton" → [[Isaac Newton|isaac newton]].
 * `target` is what goes inside the brackets: the note's name, or its path (without .md) when another note has the same name.
 * Returns null when the text at that place is no longer the mention (the note changed), so nothing wrong is written.
 */
export function linkMention(content: string, m: Pick<Mention, 'index' | 'length' | 'text'>, target: string): string | null {
  if (content.slice(m.index, m.index + m.length) !== m.text) return null
  const name = target.split('/').pop() || target
  const link = m.text === target || (m.text === name && target === name) ? `[[${target}]]` : `[[${target}|${m.text}]]`
  return content.slice(0, m.index) + link + content.slice(m.index + m.length)
}

/** The inside of [[…]] for a note: its name, or its path when the name alone would point at another note too. */
export function linkTarget(path: string, allPaths: string[]): string {
  const base = (p: string): string => (p.replace(/\.md$/i, '').split('/').pop() || '').toLowerCase()
  const name = path.replace(/\.md$/i, '').split('/').pop() || path
  const same = allPaths.filter((p) => base(p) === name.toLowerCase())
  return same.length > 1 ? path.replace(/\.md$/i, '') : name
}
