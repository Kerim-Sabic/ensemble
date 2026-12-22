// A study as it happens: what the team opened, wrote and had checked, in the order it happened.
// The main process (src/main/live-study.ts) adds to it only when something really took place. Everything
// here is pure, so the window, the replay and the checks read the same record the same way.
import { redact } from './trace'
import type { Provider } from './types'
import { studyAddresses, studyLines, sourceName, type StudyLine } from './study-map'
import type { SkillCheck, SkillFile } from './skills'

export const LIVE_MAX = { sources: 300, events: 600, lines: 60, drafts: 12, links: 60, people: 40, kept: 60 } as const

/** Running: someone is on it. Waiting: it carries on when an allowance refills. The other three are endings. */
export type LiveState = 'running' | 'waiting' | 'finished' | 'stopped' | 'failed'

export interface LivePerson {
  id: string
  name: string
  provider: Provider
  /** The part of the study they were given. The one who leads the study has none. */
  angle?: string
  seq: number
  searches: number
  opened: number
  /** Pages their program read without saying which. */
  unnamed?: number
}

export interface LiveSource {
  id: string
  /** Without the fragment, and with anything that looks like a key left out. Absent when a listed source has no link. */
  url?: string
  /** From a search result with exactly this address, or from the list the skill came with. Never from the page. */
  title?: string
  /** When it first appeared, as an opened page or on a skill's list. */
  seq: number
  at: number
  /** The first time it was opened. Absent: it was listed and nobody was seen opening it. */
  opened?: number
  by: string[]
  opens: number
  how?: 'page' | 'video'
  /** The agent's program says it opened this page, but not whether the page came back. */
  unconfirmed?: boolean
}

export interface LiveLine {
  id: string
  text: string
  section: string
  line: number
  /** Positions in the draft's list of sources, from 0. */
  refs: number[]
  /** The check named this line. */
  bad?: boolean
}

export interface LiveCheck {
  seq: number
  at: number
  ok: boolean
  said: string
  fix: string[]
  by: string
  /** It finished after the study had been stopped. */
  late?: boolean
}

export interface LiveDraft {
  name: string
  seq: number
  at: number
  by: string
  description: string
  lines: LiveLine[]
  /** Lines beyond the ones kept here. The skill itself has them all. */
  more: number
  /** The sources it lists, in its own order, as ids in `sources`. */
  listed: { text: string; source: string }[]
  check?: LiveCheck
}

export interface LiveLink {
  id: string
  kind: 'note' | 'skill'
  ref: string
  title: string
  seq: number
  /** read: an agent read it for this study. shared: it cites a source this skill lists. saved: the study's own note. */
  why: 'read' | 'shared' | 'saved'
  by?: string
  /** The sources both sides cite. */
  sources?: string[]
  /** The study's own note was taken back at this moment. */
  gone?: number
}

export type LiveEventKind =
  | 'start' | 'join' | 'search' | 'open' | 'unnamed' | 'missed' | 'read' | 'propose' | 'check'
  | 'link' | 'saved' | 'unsaved' | 'undone' | 'pause' | 'resume' | 'end'

export interface LiveEvent {
  seq: number
  at: number
  kind: LiveEventKind
  by?: string
  /** What it is about: a source, a link or a draft (by its position). */
  ref?: string
  text?: string
}

export interface LiveNote {
  skill: string
  path: string
  title: string
  library: string
  /** Of what was written. Undo removes the file only while it still has exactly this content. */
  hash: string
  /** False when an identical note was already there: it is not this study's to remove. */
  made: boolean
  undone?: boolean
}

export interface LiveStudy {
  v: 1
  id: string
  chatId: string
  /** The message that asked for it. */
  itemId: string
  topic: string
  lead: string
  startedAt: number
  endedAt?: number
  state: LiveState
  why?: string
  /** Ensemble closed while it was running. It carries on if the chat does. */
  cut?: boolean
  seq: number
  people: LivePerson[]
  sources: LiveSource[]
  drafts: LiveDraft[]
  links: LiveLink[]
  notes: LiveNote[]
  events: LiveEvent[]
  /** What happened beyond the limits above: counted, not listed. */
  over: { sources: number; events: number; links: number }
  /** The tasks that belong to it. */
  tasks: string[]
  /** What the user can do about the note: save it, or make a library first. */
  offer?: 'save' | 'library'
}

/** What a chat needs to know without holding every record. */
export interface LiveSummary {
  id: string
  chatId: string
  itemId: string
  topic: string
  state: LiveState
  phase: LivePhase
  why?: string
  startedAt: number
  endedAt?: number
  opened: number
  agents: number
  skills: { name: string; ok: boolean }[]
  note?: { path: string; undo: boolean }
  offer?: 'save' | 'library'
}

export type LivePhase = 'starting' | 'reading' | 'checking' | 'revising' | 'learned' | 'unchecked' | 'ended'

export const running = (s: { state: LiveState }): boolean => s.state === 'running' || s.state === 'waiting'

// ───────────── what may be written down ─────────────

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g
/** Words from a page, a person or a model as one plain line: no control or direction characters, no keys. */
export function plain(raw: unknown, max: number): string {
  const s = redact(String(raw ?? '').slice(0, 4000).replace(CONTROL, ' ')).replace(/\s+/g, ' ').trim()
  const chars = Array.from(s)
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : s
}

const SECRET_PARAM = /^(?:.*[_-])?(?:key|apikey|token|secret|password|passwd|pwd|auth|authorization|sig|signature|session|sessionid|sid|code|credential|jwt|ticket)$/i
/** Two addresses that differ only in a hidden value stay two sources. The value cannot be read back from this. */
const mark = (s: string): string => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 46656).toString(36).padStart(3, '0')
}

/**
 * An address as the study keeps it, or null when it is not a page on the web (a local address, a file, an app
 * link). The fragment is left out: it never reaches the site, so both forms open the same page.
 */
export function pageAddress(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(u.protocol)) return null
  const host = u.hostname.toLowerCase()
  if (!host.includes('.') || /^(?:127\.|0\.|10\.|192\.168\.|169\.254\.)/.test(host) || /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) || /\.(?:local|localhost|internal|lan)$/.test(host)) return null
  u.username = ''
  u.password = ''
  u.hash = ''
  for (const [k, v] of [...u.searchParams]) if (v && (SECRET_PARAM.test(k) || redact(v) !== v)) u.searchParams.set(k, 'hidden-' + mark(v))
  const parts = u.pathname.split('/').map((p) => (redact(p) !== p ? 'hidden-' + mark(p) : p))
  u.pathname = parts.join('/')
  return u.href.length > 600 ? null : u.href
}

/** A results page opened in a browser is a search, not a source. */
export function searchPage(url: string): string | null {
  const u = new URL(url)
  const host = u.hostname.replace(/^www\./, '')
  const engine = /^(?:google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.brave\.com|ecosia\.org|startpage\.com)$/.test(host)
  if (!engine) return null
  const q = u.searchParams.get('q')
  return q && (u.pathname === '/' || /^\/(?:search|html|sp\/search)?\/?$/.test(u.pathname)) ? q : null
}

/** Titles by address from a search answer ("Links: [{"title":…,"url":…}]"). They name a page once it is opened, nothing more. */
export function resultTitles(output: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const m of output.slice(0, 60_000).matchAll(/"title"\s*:\s*"((?:[^"\\]|\\.){1,400})"\s*,\s*"url"\s*:\s*"((?:[^"\\]|\\.){1,2000})"/g)) {
    try {
      const url = pageAddress(JSON.parse(`"${m[2]}"`))
      const title = plain(JSON.parse(`"${m[1]}"`), 140)
      if (url && title) found.set(url, title)
    } catch {
      /* cut in the middle: that result has no name here */
    }
    if (found.size >= 60) break
  }
  return found
}

/** Some programs answer a refused, moved or missing page in ordinary words. Those words are not the page. */
export function pageCameBack(output: string): boolean {
  const s = output.trim()
  return !!s && !/^(?:REDIRECT DETECTED|The server returned HTTP [45]\d\d|HTTP (?:error )?[45]\d\d\b|Request failed with status|Error:? |Unable to (?:fetch|verify)|Failed to fetch|Not allowed)/i.test(s)
}

export const hostOf = (url?: string): string => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

export function sourceLabel(s: Pick<LiveSource, 'title' | 'url'>): string {
  if (s.title) return s.title
  if (!s.url) return 'Unnamed source'
  const u = new URL(s.url)
  let last = u.pathname.split('/').filter(Boolean).pop() || ''
  try {
    last = decodeURIComponent(last)
  } catch {
    /* left as it is */
  }
  last = last.replace(/\.(?:html?|php|aspx?|md)$/i, '').replace(/[-_]+/g, ' ')
  return plain(hostOf(s.url) + (last ? ' · ' + last : ''), 90)
}

// ───────────── the record ─────────────

export function newStudy(o: { id: string; chatId: string; itemId: string; topic: string; at: number; lead: Pick<LivePerson, 'id' | 'name' | 'provider'> }): LiveStudy {
  const s: LiveStudy = {
    v: 1, id: o.id, chatId: o.chatId, itemId: o.itemId, topic: plain(o.topic, 160) || 'Something new', lead: o.lead.id, startedAt: o.at, state: 'running',
    seq: 0, people: [], sources: [], drafts: [], links: [], notes: [], events: [], over: { sources: 0, events: 0, links: 0 }, tasks: [],
  }
  log(s, 'start', o.at, { by: o.lead.id })
  person(s, o.lead, s.seq)
  return s
}

/** The next moment in the record. Every moment has its own number, also when the list of events is full. */
export function log(s: LiveStudy, kind: LiveEventKind, at: number, e: Pick<LiveEvent, 'by' | 'ref' | 'text'> = {}): number {
  const seq = ++s.seq
  // The clock of a computer can be set back. The order of events cannot.
  const last = s.events[s.events.length - 1]?.at || 0
  const minor = kind === 'search' || kind === 'open' || kind === 'missed' || kind === 'unnamed' || kind === 'read'
  // Room is kept for what decides the study, however much was read before it.
  if (s.events.length >= LIVE_MAX.events + (minor ? 0 : 100)) s.over.events++
  else s.events.push({ seq, at: Math.max(at, last), kind, ...e })
  return seq
}

export function person(s: LiveStudy, who: Pick<LivePerson, 'id' | 'name' | 'provider'>, seq = s.seq, angle?: string): LivePerson {
  let p = s.people.find((x) => x.id === who.id)
  if (!p) {
    p = { id: who.id, name: plain(who.name, 60) || 'An agent', provider: who.provider, seq, searches: 0, opened: 0 }
    if (s.people.length < LIVE_MAX.people) s.people.push(p)
  }
  if (angle && !p.angle) p.angle = plain(angle, 100)
  return p
}

/** A page an agent really opened. The same address again only adds who. Returns true when it is new to the study. */
export function opened(s: LiveStudy, who: LivePerson, url: string, at: number, o: { title?: string; how?: 'page' | 'video'; unconfirmed?: boolean } = {}): boolean {
  let src = s.sources.find((x) => x.url === url)
  if (src?.opened) {
    src.opens++
    if (!o.unconfirmed) delete src.unconfirmed
    if (!src.title && o.title) src.title = plain(o.title, 140)
    if (!src.by.includes(who.id)) {
      src.by.push(who.id)
      who.opened++
    }
    return false
  }
  if (!src && s.sources.length >= LIVE_MAX.sources) {
    s.over.sources++
    return false
  }
  const seq = log(s, 'open', at, { by: who.id })
  if (!src) {
    src = { id: 's' + (s.sources.length + 1), url, seq, at, by: [], opens: 0 }
    s.sources.push(src)
  }
  src.opened = seq
  src.opens = 1
  src.by = [who.id]
  if (o.title && !src.title) src.title = plain(o.title, 140)
  if (o.how === 'video') src.how = 'video'
  if (o.unconfirmed) src.unconfirmed = true
  who.opened++
  const e = s.events[s.events.length - 1]
  if (e?.seq === seq) e.ref = src.id
  return true
}

/** Which lines a failed check is about: only the ones it names by step, by line, or by quoting them. */
export function blamed(lines: StudyLine[], body: string, fix: string[]): Set<StudyLine> {
  const raw = body.split(/\r?\n/)
  const out = new Set<StudyLine>()
  const norm = (t: string): string => t.toLowerCase().replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim()
  for (const f of fix) {
    const steps = new Set<number>()
    for (const m of f.matchAll(/\bsteps?\s+(\d{1,3})(?:\s*(?:,|and|&|to|[-–])\s*(\d{1,3}))?/gi)) {
      steps.add(Number(m[1]))
      if (m[2]) steps.add(Number(m[2]))
    }
    const at = new Set([...f.matchAll(/\bline\s+(\d{1,4})\b/gi)].map((m) => Number(m[1])))
    const said = [...f.matchAll(/["“”]([^"“”]{10,300})["“”]/g)].map((m) => norm(m[1]).replace(/[.…]+$/, ''))
    for (const l of lines) {
      const n = /^\s*(\d{1,3})[.)]\s/.exec(raw[l.line - 1] || '')
      if ((n && steps.has(Number(n[1]))) || at.has(l.line) || said.some((q) => norm(l.text).includes(q))) out.add(l)
    }
  }
  return out
}

/** A skill as it was proposed: its lines, the sources they cite, and which of those somebody was seen opening. */
export function proposed(s: LiveStudy, who: LivePerson, file: SkillFile, at: number): LiveDraft {
  const seq = log(s, 'propose', at, { by: who.id, ref: String(s.drafts.length), text: file.meta.name })
  const listed = file.meta.sources.map((raw) => {
    const text = plain(raw, 260)
    const urls = studyAddresses(raw).map(pageAddress).filter((x): x is string => !!x)
    const label = plain(sourceName(raw), 140)
    const have = s.sources.find((x) => (x.url && urls.includes(x.url)) || (!urls.length && !x.url && x.title === label))
    if (have) {
      if (!have.title) have.title = label
      return { text, source: have.id }
    }
    if (s.sources.length >= LIVE_MAX.sources + 20) s.over.sources++
    else {
      const src: LiveSource = { id: 's' + (s.sources.length + 1), title: label || undefined, seq, at, by: [], opens: 0 }
      if (urls[0]) src.url = urls[0]
      s.sources.push(src)
      return { text, source: src.id }
    }
    return { text, source: '' }
  })
  const all = studyLines(file)
  const n = s.drafts.length
  const lines = all.slice(0, LIVE_MAX.lines).map((l, i): LiveLine => ({
    id: `d${n}l${i}`, text: plain(l.text.replace(/\s*\[[\d, ]+\]/g, '').replace(/[*_]{1,3}/g, ''), 200), section: plain(l.section, 60), line: l.line, refs: l.refs.map((r) => r - 1),
  }))
  const draft: LiveDraft = { name: file.meta.name, seq, at, by: who.id, description: plain(file.meta.description, 240), lines, more: all.length - lines.length, listed }
  s.drafts.push(draft)
  // The oldest attempts give up their lines first. That they were made, and how they ended, stays.
  if (s.drafts.length > LIVE_MAX.drafts) for (const d of s.drafts.slice(0, -LIVE_MAX.drafts)) { d.more += d.lines.length; d.lines = [] }
  return draft
}

export function checked(s: LiveStudy, draft: LiveDraft, file: SkillFile, c: SkillCheck, late = false): void {
  const seq = log(s, 'check', c.at, { ref: String(s.drafts.indexOf(draft)), text: c.ok ? 'passed' : 'failed' })
  const bad = c.ok ? new Set<StudyLine>() : blamed(studyLines(file), file.body, c.fix)
  const lines = new Set([...bad].map((l) => l.line))
  for (const l of draft.lines) if (lines.has(l.line)) l.bad = true
  draft.check = { seq, at: c.at, ok: c.ok, said: plain(c.said, 600), fix: c.fix.slice(0, 12).map((f) => plain(f, 300)), by: plain(c.by, 60), ...(late ? { late } : {}) }
}

export function linked(s: LiveStudy, l: Omit<LiveLink, 'id' | 'seq'>, at: number): LiveLink | null {
  const have = s.links.find((x) => x.kind === l.kind && x.ref === l.ref)
  if (have) {
    if (l.why === 'saved') {
      delete have.gone
      have.why = 'saved'
      log(s, 'saved', at, { ref: have.id })
      return have
    }
    // Read first, then found to share a source: one note, both facts.
    if (l.sources?.length && !have.sources) {
      have.sources = l.sources
      log(s, 'link', at, { ref: have.id })
      return have
    }
    return null
  }
  if (s.links.length >= LIVE_MAX.links && l.why !== 'saved') {
    s.over.links++
    return null
  }
  const id = 'k' + (s.links.length + 1)
  const seq = log(s, l.why === 'read' ? 'read' : l.why === 'saved' ? 'saved' : 'link', at, { by: l.by, ref: id })
  const link: LiveLink = { ...l, title: plain(l.title, 140), id, seq }
  s.links.push(link)
  return link
}

// ───────────── reading it ─────────────

/** The newest attempt at each skill of the study. */
export function latestDrafts(s: LiveStudy, seq = Infinity): LiveDraft[] {
  const by = new Map<string, LiveDraft>()
  for (const d of s.drafts) if (d.seq <= seq) {
    by.delete(d.name)
    by.set(d.name, d)
  }
  return [...by.values()]
}

const passed = (d: LiveDraft, seq: number): boolean => !!d.check?.ok && d.check.seq <= seq

/** Where the study stood at one moment of its record. "Learned" is only ever said once a check passed. */
export function phaseAt(s: LiveStudy, seq = Infinity): LivePhase {
  const drafts = latestDrafts(s, seq)
  const over = !running(s) && seq >= s.seq
  const open = drafts.find((d) => !d.check || d.check.seq > seq)
  if (open) return over ? 'unchecked' : 'checking'
  if (drafts.some((d) => !passed(d, seq))) return over ? 'ended' : 'revising'
  if (drafts.length) return 'learned'
  if (over) return 'ended'
  return s.sources.some((x) => x.opened && x.opened <= seq) || s.links.some((l) => l.seq <= seq) ? 'reading' : 'starting'
}

export function summary(s: LiveStudy): LiveSummary {
  const note = [...s.notes].reverse().find((n) => !n.undone)
  return {
    id: s.id, chatId: s.chatId, itemId: s.itemId, topic: s.topic, state: s.state, phase: phaseAt(s), why: s.why, startedAt: s.startedAt, endedAt: s.endedAt,
    opened: s.sources.filter((x) => x.opened).length + s.over.sources, agents: s.people.length,
    skills: latestDrafts(s).map((d) => ({ name: d.name, ok: !!d.check?.ok })),
    note: note && { path: note.path, undo: note.made }, offer: s.offer,
  }
}

export const count = (n: number, one: string, many = one + 's'): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

/** The study's one line in its chat. */
export function studyLine(s: LiveSummary): { lead: string; rest: string } {
  const read = s.opened ? count(s.opened, 'source') + ' opened' : ''
  if (s.state === 'waiting') return { lead: 'Learning ' + s.topic, rest: read ? read + ' · waiting for allowance' : 'waiting for allowance' }
  if (running(s)) {
    const now = s.phase === 'checking' ? 'being checked' : s.phase === 'revising' ? 'revising after the check' : s.phase === 'learned' ? 'check passed' : ''
    return { lead: 'Learning ' + s.topic, rest: [read || 'getting started', now].filter(Boolean).join(' · ') }
  }
  if (s.state === 'finished') return { lead: 'Learned ' + s.topic, rest: [read, s.note ? 'saved in Cortex' : ''].filter(Boolean).join(' · ') }
  return { lead: (s.state === 'stopped' ? 'Stopped learning ' : 'Not learned yet: ') + s.topic, rest: read }
}

/** What the agents' programs could not tell the app, in plain words. Empty when there is nothing to say. */
export function blindSpots(s: LiveStudy): string[] {
  const out: string[] = []
  const names = (l: LivePerson[]): string => (l.length < 3 ? l.map((p) => p.name).join(' and ') : count(l.length, 'agent'))
  const unnamed = s.people.filter((p) => p.unnamed)
  if (unnamed.length) out.push(`${names(unnamed)} read ${count(unnamed.reduce((n, p) => n + (p.unnamed || 0), 0), 'page')} without the program saying which.`)
  const quiet = s.people.filter((p) => p.provider !== 'claude' && p.searches > 0 && !p.opened && !p.unnamed)
  if (quiet.length) out.push(`${names(quiet)} searched the web, and no opened page was reported. Pages may be missing here.`)
  if (s.sources.some((x) => x.unconfirmed)) out.push('ChatGPT reports the pages it opens, but not whether they loaded.')
  return out
}

/** One event in words, for the timeline and a screen reader. */
export function eventText(s: LiveStudy, e: LiveEvent): string {
  const who = s.people.find((p) => p.id === e.by)?.name || 'The team'
  const src = s.sources.find((x) => x.id === e.ref)
  const link = s.links.find((x) => x.id === e.ref)
  const draft = e.kind === 'propose' || e.kind === 'check' ? s.drafts[Number(e.ref)] : undefined
  const tries = draft ? s.drafts.filter((d) => d.name === draft.name && d.seq <= draft.seq).length : 0
  switch (e.kind) {
    case 'start': return `${who} started the study`
    case 'join': return `${who} joined${e.text ? ': ' + e.text : ''}`
    case 'search': return `${who} searched “${e.text}”`
    case 'open': return `${who} ${src?.how === 'video' ? 'watched' : 'opened'} ${src ? sourceLabel(src) : 'a page'}`
    case 'unnamed': return `${who} read a page. The program did not say which`
    case 'missed': return `${who} could not open ${e.text || 'a page'}`
    case 'read': return `${who} read ${link?.kind === 'skill' ? 'the skill' : 'the note'} ${link?.title || ''}`.trim()
    case 'propose': return `${who} ${tries > 1 ? 'revised the method' : 'wrote the method'}${draft ? ` · ${count(draft.lines.length + draft.more, 'line')}, ${count(draft.listed.length, 'source')}` : ''}`
    case 'check': return draft?.check?.ok ? (draft.check.late ? 'The check that was already running passed' : 'The check passed') : 'The check did not pass'
    case 'link': return link ? `${link.title} cites ${link.sources?.length === 1 ? 'one of the same sources' : `${link.sources?.length || 0} of the same sources`}` : 'A shared source was found'
    case 'saved': return `Saved as a note: ${link?.title || ''}`
    case 'unsaved': return `No note was saved. ${e.text || ''}`.trim()
    case 'undone': return 'The note was removed'
    case 'pause': return e.text || 'Paused'
    case 'resume': return 'The study carried on'
    case 'end': return s.state === 'finished' ? 'The study finished' : e.text || (s.state === 'stopped' ? 'The study was stopped' : 'The study ended')
  }
}
