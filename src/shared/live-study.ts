// A study as it happens: what the team opened, wrote and had checked, in the order it happened.
// The main process (src/main/live-study.ts) adds to it only when something really took place. Everything
// here is pure, so the window, the replay and the checks read the same record the same way.
import { redact } from './trace'
import type { Provider } from './types'
import { skillTitle, studyAddresses, studyLines, sourceName, type StudyLine } from './study-map'
import type { SkillCheck, SkillFile } from './skills'

export const LIVE_MAX = { beyond: 2000, sources: 300, events: 600, lines: 60, drafts: 12, links: 60, people: 40, kept: 60 } as const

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
  /** Pages their program read without saying which. */
  unnamed?: number
}

export interface LiveSource {
  id: string
  /** The page's address without what could be private (pageAddress below). Absent when a listed source has no link. */
  url?: string
  /** Part of the address was left out. Two pages that look the same without it stay two: this tells them apart, and nothing can be read back from it. */
  mark?: string
  /** From a search result with exactly this address, or from the list the skill came with. Never from the page. */
  title?: string
  /** When it first appeared, as an opened page or on a skill's list. */
  seq: number
  at: number
  /** The first time it came back to an agent. Absent: nobody is known to have seen it. */
  opened?: number
  /** Who it came back to. */
  by: string[]
  opens: number
  /** The first time a program said it went to this page without saying whether the page came back. */
  requested?: number
  /** Who only that is known of. */
  asked?: string[]
  how?: 'page' | 'video'
  /** From the person's own browser: only the site is kept. */
  own?: boolean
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
  /** A skill about something else, written along the way. It says nothing about this study, so none of it is kept here. */
  aside?: boolean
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
  | 'start' | 'join' | 'search' | 'open' | 'request' | 'unnamed' | 'missed' | 'read' | 'propose' | 'check'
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
  v: 2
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
  over: { sources: number; requested: number; events: number; links: number }
  /** Short marks of the pages beyond the limit, so that each is counted once. */
  beyond?: string[]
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
  /** Pages that came back, and pages a program only says it asked for. Never added together. */
  opened: number
  requested: number
  agents: number
  /** What was learned, when that is not the topic as it was asked. */
  learned?: string[]
  skills: { name: string; ok: boolean }[]
  note?: { path: string; undo: boolean }
  offer?: 'save' | 'library'
}

export type LivePhase = 'starting' | 'reading' | 'checking' | 'revising' | 'learned' | 'unchecked' | 'ended'

export const running = (s: { state: LiveState }): boolean => s.state === 'running' || s.state === 'waiting'

// ───────────── what may be written down ─────────────

const EMAIL = /[\w.+%-]+(?:@|%40)(?:[\w-]+\.)+[a-z]{2,}/gi
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g
/** Words from a page, a person or a model as one plain line: no control or direction characters, no keys. */
export function plain(raw: unknown, max: number): string {
  const s = redact(String(raw ?? '').slice(0, 4000).replace(CONTROL, ' ')).replace(EMAIL, '[email]').replace(/\s+/g, ' ').trim()
  const chars = Array.from(s)
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : s
}

/** Two addresses that differ only in what was left out stay two sources. The value cannot be read back from this. */
const mark = (s: string, room = 46656): string => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % room).toString(36).padStart(3, '0')
}

const words = (part: string): string[] => part.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
/** What follows one of these in an address is a key somebody was sent, not the name of a page. */
const SENT = /^(?:reset|invit(?:e|es|ed|ation|ations)|verif(?:y|ied|ication)|magic|magiclink|confirm(?:ed|ation)?|activat(?:e|ion)|unsubscribe|recover|recovery)$/
/** And after one of these, when it looks like one: much documentation has pages under "auth" or "token". */
const MAYBE = /^(?:tokens?|auth|oauth|callback|log-?in|signin|signup|password|passwordless|share|shared|join|accept|secret|session|key|keys|code)$/
const codeLike = (part: string): boolean => part.length >= 6 && (/\d/.test(part) || /[a-z][A-Z]|[A-Z]{2}[a-z]/.test(part))
const longRun = (part: string): boolean => part.split(/[-_.]/).some((w) => w.length >= 20 && /\d/.test(w) && /[a-z]/i.test(w))
const decoded = (part: string): string => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** The numbers that say which page it is on older sites and forums. */
const PAGE_NUMBER = /^(?:id|p|pid|aid|tid|f|t|page|page_id|post|post_id|article|article_id|topic|thread|start|section|chapter|no)$/i
/** Says where a click came from or which language to show, not which page it is. */
const PASSING = /^(?:utm_\w+|gclid|fbclid|msclkid|srsltid|mc_[ce]id|ref|ref_src|source|campaign|hl|lang|locale|feature|si|pp|t|ab_channel)$/i
const pageParam = (host: string, path: string, k: string, v: string): boolean =>
  /(?:^|\.)youtube(?:-nocookie)?\.com$/.test(host) ? (k === 'v' && path === '/watch' && /^[\w-]{3,16}$/.test(v)) || (k === 'list' && path === '/playlist' && /^[\w-]{3,64}$/.test(v))
    : (PAGE_NUMBER.test(k) && /^\d{1,9}$/.test(v)) || (k === 'title' && /\/index\.php$/.test(path) && /^[\p{L}\p{N} _.,:()'-]{1,80}$/u.test(v) && redact(v) === v)

const PRIVATE_HOST = /(?:^|\.)(?:local|localhost|localdomain|internal|intranet|lan|home|corp|private|test|home\.arpa|nip\.io|sslip\.io|xip\.io)$/
const PRIVATE_NUMBER = /^(?:0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(?:1[6-9]|2\d|3[01])\.|^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^198\.1[89]\.|^(?:22[4-9]|2[345]\d)\./

/**
 * An address as the study keeps it, or null when it is not a page on the web (a local address, a file, an app link).
 * Everything after "?" is left out except the few values that say which page it is: a video's id, a page number, a
 * wiki title. Keys go by too many names there to know them all. In the path, what follows "reset", "invite" and words
 * like them is left out, and so is anything that holds an email address or looks like a key. `mark` says that something
 * was left out.
 */
export function pageAt(raw: unknown): { url: string; mark?: string } | null {
  if (typeof raw !== 'string' || raw.length > 8000) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(u.protocol)) return null
  const host = u.hostname.toLowerCase().replace(/\.+$/, '')
  if (!host.includes('.') || host.startsWith('[') || PRIVATE_HOST.test(host) || (/^[\d.]+$/.test(host) && PRIVATE_NUMBER.test(host))) return null
  u.hostname = host
  u.username = u.password = ''
  // A fragment never reaches the site, so it is the same page without it. An app that keeps its pages there is the exception.
  let left = /^#!?\//.test(u.hash)
  const whole = left ? u.href : u.href.slice(0, u.href.length - u.hash.length)
  u.hash = ''
  const query = new URLSearchParams()
  for (const [k, v] of u.searchParams) {
    if (pageParam(host, u.pathname, k, v)) query.set(k, v)
    else if (v && !PASSING.test(k)) left = true
  }
  u.search = query.toString()
  let after: 'sent' | 'maybe' | '' = ''
  const parts = u.pathname.split('/').map((p) => {
    const said = decoded(p)
    const hide = !!p && (after === 'sent' || (after === 'maybe' && codeLike(said)) || /[;=]/.test(said) || said.search(EMAIL) >= 0 || redact(said) !== said || longRun(said))
    const w = words(said)
    if (w.length < 4 && w.some((x) => SENT.test(x))) after = 'sent'
    else if (!after && w.length < 4 && w.some((x) => MAYBE.test(x))) after = 'maybe'
    left ||= hide
    return hide ? 'hidden' : p
  })
  u.pathname = parts.join('/')
  if (u.href.length > 600) return null
  return { url: u.href, ...(left ? { mark: mark(whole) } : {}) }
}
export const pageAddress = (raw: unknown): string | null => pageAt(raw)?.url ?? null

/** A results page opened in a browser is a search, not a source. */
export function searchPage(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^www\./, '')
  const engine = /^(?:google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.brave\.com|ecosia\.org|startpage\.com)$/.test(host)
  if (!engine) return null
  const q = u.searchParams.get('q')
  return q && (u.pathname === '/' || /^\/(?:search|html|sp\/search)?\/?$/.test(u.pathname)) ? q : null
}

/** Titles by address from a search answer ("Links: [{"title":…,"url":…}]"). They name a page once it is opened, nothing more. */
export function resultTitles(output: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const r of resultPairs(output)) {
    const at = pageAt(r.url)
    const title = plain(r.title, 140)
    if (at && title) found.set(at.url + (at.mark || ''), title)
    if (found.size >= 60) break
  }
  return found
}

/** The same results as they were written, address and name both still raw: for a reader that cleans them itself. */
export function* resultPairs(output: string): Generator<{ url: string; title: string }> {
  for (const m of output.slice(0, 60_000).matchAll(/"title"\s*:\s*"((?:[^"\\]|\\.){1,400})"\s*,\s*"url"\s*:\s*"((?:[^"\\]|\\.){1,2000})"/g)) {
    try {
      yield { url: JSON.parse(`"${m[2]}"`) as string, title: JSON.parse(`"${m[1]}"`) as string }
    } catch {
      /* cut in the middle: that result has no name here */
    }
  }
}

/**
 * Some programs answer a refused, moved or missing page in ordinary words. Those words are not the page. Only the
 * programs' own sentences count, and all of what came back: a page may well begin with "Error" or be about a 404.
 */
export function pageCameBack(output: string): boolean {
  const s = output.trim()
  if (!s) return false
  if (/^(?:REDIRECT DETECTED:|The server returned HTTP [45]\d\d\b|Request failed with status(?: code)? [45]\d\d\b|Not fetched: |Web fetch is not available here)/.test(s)) return false
  return s.length > 400 || !/^(?:HTTP (?:error )?[45]\d\d(?: [A-Z][A-Za-z ]{0,30})?|(?:Claude Code is )?unable to (?:fetch from \S+|verify (?:if|whether|that) (?:the )?domain \S+ .*)|(?:Error: )?Failed to fetch(?: https?:\S+)?(?::.*)?|(?:Error: )?(?:connect|getaddrinfo|read) E[A-Z]+\b.*|Not allowed)\.?$/is.test(s)
}

/**
 * A browser shows something for a page that is missing or closed to it too. Its title says so, unless the page is
 * about exactly that (its address has the number, or the title goes on to name a site and a section).
 */
export function pageRefused(title: string, url: string): boolean {
  const t = title.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim()
  if (/^(?:just a moment|one moment,? please|attention required!?|checking your browser|verif(?:y|ying) (?:that )?you are (?:a )?human|are you (?:a )?(?:human|robot)|robot or human|pardon our interruption|security (?:check|verification)|human verification|access (?:to this page has been )?denied|please wait|captcha|ddos-guard)\b[^|–—]{0,24}(?:[|–—-] ?[^|–—]{1,40})?$/i.test(t)) return true
  const m = /^(?:error:? ?|http ?)?(40[0134589]|410|429|451|50[0234]|52\d)?\b[\s:|–—-]*(?:error[\s:|–—-]*)?((?:(?:the |this )?page |file )?(?:not found|(?:could not|cannot|can.t) be found|does ?n.t exist|no longer exists)|forbidden|unauthori[sz]ed|bad gateway|service (?:temporarily )?unavailable|gateway time-?out|internal server error|too many requests|gone|error)?!?\.?(?:\s*[|–—-]\s*([^|–—]{1,40}))?$/i.exec(t)
  if (!m || (!m[1] && !m[2]) || (m[1] && !m[2] && t.length > 24)) return /^(?:problem loading page|this site can.t be reached|page (?:unavailable|not available))$/i.test(t)
  return !(m[1] && decoded(url).includes(m[1]))
}

export const hostOf = (url?: string): string => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

/** What a page is called, next to its site: the title a search or the browser gave it, else the last words of its address. */
export function sourceTitle(s: Pick<LiveSource, 'title' | 'url' | 'how'>): string {
  if (s.title) return s.title
  if (!s.url) return ''
  const u = new URL(s.url)
  if (s.how === 'video') return plain('Video ' + (u.searchParams.get('v') || u.pathname.split('/').pop() || ''), 60)
  const last = u.pathname.split('/').filter((p) => p && p !== 'hidden').pop() || ''
  return plain(decoded(last).replace(/\.(?:html?|php|aspx?|md)$/i, '').replace(/[-_+]+/g, ' ').trim(), 80)
}

export function sourceLabel(s: Pick<LiveSource, 'title' | 'url' | 'how'>): string {
  if (s.title) return s.title
  if (!s.url) return 'Unnamed source'
  const title = sourceTitle(s)
  return hostOf(s.url) + (title ? ' · ' + title : '')
}

// ───────────── the record ─────────────

export function newStudy(o: { id: string; chatId: string; itemId: string; topic: string; at: number; lead: Pick<LivePerson, 'id' | 'name' | 'provider'> }): LiveStudy {
  const s: LiveStudy = {
    v: 2, id: o.id, chatId: o.chatId, itemId: o.itemId, topic: plain(o.topic, 160) || 'Something new', lead: o.lead.id, startedAt: o.at, state: 'running',
    seq: 0, people: [], sources: [], drafts: [], links: [], notes: [], events: [], over: { sources: 0, requested: 0, events: 0, links: 0 }, tasks: [],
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
  const minor = kind === 'search' || kind === 'open' || kind === 'request' || kind === 'missed' || kind === 'unnamed' || kind === 'read'
  // Room is kept for what decides the study, however much was read before it.
  if (s.events.length >= LIVE_MAX.events + (minor ? 0 : 100)) s.over.events++
  else s.events.push({ seq, at: Math.max(at, last), kind, ...e })
  return seq
}

export function person(s: LiveStudy, who: Pick<LivePerson, 'id' | 'name' | 'provider'>, seq = s.seq, angle?: string): LivePerson {
  let p = s.people.find((x) => x.id === who.id)
  if (!p) {
    p = { id: who.id, name: plain(who.name, 60) || 'An agent', provider: who.provider, seq, searches: 0 }
    if (s.people.length < LIVE_MAX.people) s.people.push(p)
  }
  if (angle && !p.angle) p.angle = plain(angle, 100)
  return p
}

const pageKey = (at: { url?: string; mark?: string }): string => (at.url || '') + (at.mark || '')

/**
 * A page an agent opened, or with `asked` one its program only says it went to. The same address again only adds who.
 * Returns true when that is new to the study.
 */
export function opened(s: LiveStudy, who: LivePerson, page: string | { url: string; mark?: string }, at: number, o: { title?: string; how?: 'page' | 'video'; asked?: boolean; own?: boolean } = {}): boolean {
  const { url, mark: left } = typeof page === 'string' ? { url: page, mark: undefined } : page
  const key = pageKey({ url, mark: left })
  let src = s.sources.find((x) => x.url === url && x.mark === left)
  if (!src && s.sources.length >= LIVE_MAX.sources) {
    // Counted once each, as opened or as requested. What was only requested and then opened is not counted again.
    const m = mark(key, 2 ** 32)
    s.beyond ??= []
    if (s.beyond.includes(m) || s.beyond.length >= LIVE_MAX.beyond) return false
    s.beyond.push(m)
    if (o.asked) s.over.requested++
    else s.over.sources++
    return false
  }
  if (src && o.title && !src.title) src.title = plain(o.title, 140)
  const first = o.asked ? !src?.requested && !src?.opened : !src?.opened
  const seq = first ? log(s, o.asked ? 'request' : 'open', at, { by: who.id }) : 0
  if (!src) {
    src = { id: 's' + (s.sources.length + 1), url, ...(left ? { mark: left } : {}), seq, at, by: [], opens: 0 }
    if (o.title) src.title = plain(o.title, 140)
    if (o.how === 'video') src.how = 'video'
    if (o.own) src.own = true
    s.sources.push(src)
  }
  if (o.asked) {
    if (first) src.requested = seq
    if (!src.by.includes(who.id) && !src.asked?.includes(who.id)) (src.asked ??= []).push(who.id)
  } else {
    if (first) src.opened = seq
    src.opens++
    if (!src.by.includes(who.id)) src.by.push(who.id)
    if (src.asked) src.asked = src.asked.filter((x) => x !== who.id)
  }
  const e = s.events[s.events.length - 1]
  if (first && e?.seq === seq) e.ref = src.id
  return first
}

/** What one agent is known to have opened, and what its program only says it asked for. */
export const pagesOf = (s: LiveStudy, id: string): { opened: number; requested: number } => ({
  opened: s.sources.filter((x) => x.by.includes(id)).length, requested: s.sources.filter((x) => x.asked?.includes(id)).length,
})

/** How a source stands at one moment. */
export const standing = (x: LiveSource, seq = Infinity): 'opened' | 'requested' | 'listed' => (x.opened && x.opened <= seq ? 'opened' : x.requested && x.requested <= seq ? 'requested' : 'listed')

const FILLER = new Set('how to the an of for in on with and or from by use using do does make my your our this that it is are be as at into about best way ways learn learning study when what why which who where skill guide method basics introduction get work works need good better new well'.split(' '))
/** The words that carry a subject, without their endings: "Testing checkouts" and "test-checkout" are the same two. */
export function subject(text: string): string[] {
  const all = text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+/gu) || []
  return [...new Set(all.filter((w) => w.length > 1 && !FILLER.has(w)).map((w) => (w.length > 4 ? w.replace(/(?:ing|ed|es|er|e|s)$/, '') : w.length > 3 ? w.replace(/[es]$/, '') : w)))]
}
export const sharesSubject = (a: string[], b: string[]): boolean => a.some((x) => b.some((y) => x === y || (x.length > 4 && y.length > 4 && (x.startsWith(y) || y.startsWith(x)))))

/** Whether a skill is about this study: by its words, or because it lists a page the study went to. */
function belongs(s: LiveStudy, file: SkillFile): boolean {
  const topic = subject(s.topic)
  if (!topic.length || sharesSubject(topic, subject(file.meta.name + ' ' + file.meta.description))) return true
  const went = new Set(s.sources.filter((x) => standing(x) !== 'listed').map((x) => x.url))
  // A program that never names its pages leaves nothing to compare, so the doubt goes the other way.
  return file.meta.sources.some((raw) => studyAddresses(raw).some((a) => went.has(pageAddress(a) || ''))) || s.people.some((p) => p.unnamed)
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
  if (!belongs(s, file)) {
    const other: LiveDraft = { name: file.meta.name, seq, at, by: who.id, description: '', lines: [], more: 0, listed: [], aside: true }
    s.drafts.push(other)
    return other
  }
  const listed = file.meta.sources.map((raw) => {
    const text = plain(raw, 260)
    const pages = studyAddresses(raw).map(pageAt).filter((x): x is { url: string; mark?: string } => !!x)
    const label = plain(sourceName(raw), 140)
    const have = s.sources.find((x) => (x.url && pages.some((a) => a.url === x.url && a.mark === x.mark)) || (!pages.length && !x.url && x.title === label))
    if (have) {
      if (!have.title) have.title = label
      return { text, source: have.id }
    }
    if (s.sources.length >= LIVE_MAX.sources + 20) s.over.sources++
    else {
      const src: LiveSource = { id: 's' + (s.sources.length + 1), title: label || undefined, seq, at, by: [], opens: 0 }
      Object.assign(src, pages[0])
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
  for (const d of s.drafts) if (d.seq <= seq && !d.aside) {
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
  return s.sources.some((x) => standing(x, seq) !== 'listed') || s.links.some((l) => l.seq <= seq) ? 'reading' : 'starting'
}

/** Pages that came back and pages that were only asked for, at one moment. */
export function pageCounts(s: LiveStudy, seq = Infinity): { opened: number; requested: number } {
  const now = s.sources.map((x) => standing(x, seq))
  const over = seq >= s.seq
  return { opened: now.filter((x) => x === 'opened').length + (over ? s.over.sources : 0), requested: now.filter((x) => x === 'requested').length + (over ? s.over.requested : 0) }
}
export const pagesText = (n: { opened: number; requested: number }): string =>
  [n.opened || !n.requested ? count(n.opened, 'source') + ' opened' : '', n.requested ? count(n.requested, 'page') + ' requested' : ''].filter(Boolean).join(' · ')

export function summary(s: LiveStudy): LiveSummary {
  const note = [...s.notes].reverse().find((n) => !n.undone)
  const drafts = latestDrafts(s)
  // Named when it is not what was asked for word by word: the topic is what the person wanted, this is what the team has.
  const names = drafts.filter((d) => d.check?.ok).map((d) => skillTitle(d.name))
  const same = names.length === 1 && subject(names[0]).sort().join(' ') === subject(s.topic).sort().join(' ')
  return {
    id: s.id, chatId: s.chatId, itemId: s.itemId, topic: s.topic, state: s.state, phase: phaseAt(s), why: s.why, startedAt: s.startedAt, endedAt: s.endedAt,
    ...pageCounts(s), agents: s.people.length, ...(names.length && !same ? { learned: names } : {}),
    skills: drafts.map((d) => ({ name: d.name, ok: !!d.check?.ok })),
    note: note && { path: note.path, undo: note.made }, offer: s.offer,
  }
}

export const count = (n: number, one: string, many = one + 's'): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

/** The study's one line in its chat. */
export function studyLine(s: LiveSummary): { lead: string; rest: string } {
  const read = s.opened || s.requested ? pagesText(s) : ''
  if (s.state === 'waiting') return { lead: 'Learning ' + s.topic, rest: read ? read + ' · waiting for allowance' : 'waiting for allowance' }
  if (running(s)) {
    const now = s.phase === 'checking' ? 'being checked' : s.phase === 'revising' ? 'revising after the check' : s.phase === 'learned' ? 'check passed' : ''
    return { lead: 'Learning ' + s.topic, rest: [read || (now ? '' : 'getting started'), now].filter(Boolean).join(' · ') }
  }
  if (s.state === 'finished') return { lead: 'Learned ' + (!s.learned ? s.topic : s.learned.length > 2 ? count(s.learned.length, 'skill') : s.learned.join(' and ')), rest: [read, s.note ? 'saved in Cortex' : ''].filter(Boolean).join(' · ') }
  return { lead: (s.state === 'stopped' ? 'Stopped learning ' : 'Not learned yet: ') + s.topic, rest: read }
}

/** What the agents' programs could not tell the app, in plain words. Empty when there is nothing to say. */
export function blindSpots(s: LiveStudy): string[] {
  const out: string[] = []
  const names = (l: LivePerson[]): string => (l.length < 3 ? l.map((p) => p.name).join(' and ') : count(l.length, 'agent'))
  const unnamed = s.people.filter((p) => p.unnamed)
  if (unnamed.length) out.push(`${names(unnamed)} read ${count(unnamed.reduce((n, p) => n + (p.unnamed || 0), 0), 'page')} without the program saying which.`)
  const quiet = s.people.filter((p) => p.provider !== 'claude' && p.searches > 0 && !p.unnamed && !s.sources.some((x) => x.by.includes(p.id) || x.asked?.includes(p.id)))
  if (quiet.length) out.push(`${names(quiet)} searched the web, and no opened page was reported. Pages may be missing here.`)
  const asked = s.people.filter((p) => s.sources.some((x) => !x.opened && x.asked?.includes(p.id)))
  if (asked.length) out.push(`“Requested” means the program of ${names(asked)} said it went to the page, but not whether the page loaded.`)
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
    case 'open': return `${who} ${src?.how === 'video' ? 'watched' : 'opened'} ${src ? sourceLabel(src) : 'a page'}${src?.own ? ' in your browser' : ''}`
    case 'request': return `${who} requested ${src ? sourceLabel(src) : 'a page'}`
    case 'unnamed': return `${who} read a page. The program did not say which`
    case 'missed': return `${who} could not open ${e.text || 'a page'}`
    case 'read': return `${who} read ${link?.kind === 'skill' ? 'the skill' : 'the note'} ${link?.title || ''}`.trim()
    case 'propose': if (draft?.aside) return `${who} also wrote “${skillTitle(draft.name)}”, which is about something else`
      return `${who} ${tries > 1 ? 'revised the method' : 'wrote the method'}${draft ? ` · ${count(draft.lines.length + draft.more, 'line')}, ${count(draft.listed.length, 'source')}` : ''}`
    case 'check': return draft?.aside ? `The check of “${skillTitle(draft.name)}” ${draft.check?.ok ? 'passed' : 'did not pass'}` : draft?.check?.ok ? (draft.check.late ? 'The check that was already running passed' : 'The check passed') : draft?.check?.late ? 'The check that was already running did not pass' : 'The check did not pass'
    case 'link': return link ? `${link.title} cites ${link.sources?.length === 1 ? 'one of the same sources' : `${link.sources?.length || 0} of the same sources`}` : 'A shared source was found'
    case 'saved': return `Saved as a note: ${link?.title || ''}`
    case 'unsaved': return `No note was saved. ${e.text || ''}`.trim()
    case 'undone': return 'The note was removed'
    case 'pause': return e.text || 'Paused'
    case 'resume': return 'The study carried on'
    case 'end': return e.text || 'The study finished'
  }
}
