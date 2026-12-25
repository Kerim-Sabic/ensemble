// Where an answer comes from, worked out from what the agents' programs recorded: every search, every page
// that came back, and the words that were read. Nothing here fetches anything or asks a model. A page is
// "opened" only when a step shows it, and a quote is only ever words that are really in what an agent read.
import { hostOf, pageAt, pageCameBack, pageRefused, plain, resultPairs, searchPage } from './live-study'
import type { Item, Provider, Task } from './types'

export interface Who { id: string; name: string; provider: Provider }
export interface AgentRows { who: Who; rows: readonly Item[] }

export type How = 'page' | 'browser' | 'own' | 'video' | 'command' | 'connector'
/** `confirmed`: the program showed that the page came back. ChatGPT only says it went there. */
export interface Visit { by: string; at: number; how: How; confirmed: boolean }
export interface Listing { by: string; at: number; query?: string; via?: string }
export interface WebSource {
  /** One per page: http and https, www and tracking words make no difference. */
  key: string
  url: string
  site: string
  title?: string
  /** Only a date the page or the search said. */
  date?: string
  visits: Visit[]
  listed: Listing[]
  /** What an agent was given back for the page, cut to size. The only words a quote may come from. */
  read?: { by: string; text: string }
  /** Other addresses on the same site that said the very same words. */
  also?: string[]
}
/** One thing an agent did on the web, for the board that shows research while it runs. */
export interface Step { id: string; by: string; at: number; kind: 'search' | 'read'; query?: string; key?: string; running: boolean; failed?: boolean }
export interface ChatSources {
  sources: Map<string, WebSource>
  /** Address asked for → the page it led to. */
  alias: Map<string, string>
  /** Addresses met outside research: in the person's words, a command's output, a file. Links to them are just links. */
  elsewhere: Set<string>
  steps: Step[]
  /** Agents whose program read pages without saying which. */
  unnamed: Set<string>
}

export const READ_MAX = 12_000
const TITLE_MAX = 140
const ADDRESS = /https?:\/\/[^\s<>"'`\\\])|]+/gi
const trimAddress = (u: string): string => u.replace(/[.,;:!?*_]+$/, '')
const addresses = (text: string, most = 60): string[] => [...new Set((text.slice(0, 40_000).match(ADDRESS) || []).map(trimAddress))].slice(0, most)

// The same address comes up again and again; working it out means parsing and checking it for keys.
const known = new Map<string, { key: string; url: string; site: string } | null>()
export function address(raw: unknown): { key: string; url: string; site: string } | null {
  if (typeof raw !== 'string' || !raw) return null
  let out = known.get(raw)
  if (out !== undefined) return out
  const page = pageAt(raw)
  if (!page) out = null
  else {
    const u = new URL(page.url)
    const site = u.hostname.replace(/^www\./, '')
    const path = u.pathname.replace(/\/(?:index\.(?:html?|php))?$/i, '')
    out = { key: site + path + u.search + (page.mark ? '~' + page.mark : ''), url: page.url, site }
  }
  if (known.size > 4000) known.clear()
  known.set(raw, out)
  return out
}

const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)'
const DATED = new RegExp(`(?:published|updated|posted|last (?:updated|modified)|dated?)\\b[^\\n\\d]{0,14}?(\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ${MONTH} \\d{4}|${MONTH} \\d{1,2}, \\d{4})`, 'i')
export const dateSaid = (text: string): string | undefined => DATED.exec(text.slice(0, 4000))?.[1]

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const SEARCH = /^(?:WebSearch|web_search|google_web_search|search_web)$/i
const FETCH = /^(?:WebFetch|web_fetch|url_context)$/i
const SHELL = /^(?:Bash|PowerShell|Shell)$/
const GETS = /(?:^|[\s;&|(])(?:curl|curl\.exe|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)(?=\s)/i
/** Sending something is not reading a page. */
const SENDS = /\s(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data(?:-\w+)?|-d\s|-Method\s+(?:Post|Put|Patch|Delete)|-F\s|--form|-I\b|--head)/i
const REDIRECT = /(?:Original URL:\s*(\S+)[\s\S]{0,200}?)?Redirect(?:ed)? URL:\s*(\S+)/i

export function collect(agents: readonly AgentRows[]): ChatSources {
  const out: ChatSources = { sources: new Map(), alias: new Map(), elsewhere: new Set(), steps: [], unnamed: new Set() }
  const source = (at: { key: string; url: string; site: string }): WebSource => {
    let s = out.sources.get(at.key)
    if (!s) out.sources.set(at.key, (s = { key: at.key, url: at.url, site: at.site, visits: [], listed: [] }))
    // The safer address of the two is the one offered to open.
    else if (s.url.startsWith('http:') && at.url.startsWith('https:')) s.url = at.url
    return s
  }
  const named = (s: WebSource, title: unknown): void => {
    const t = plain(title, TITLE_MAX)
    if (t && !s.title) s.title = t
  }
  const list = (raw: string, l: Listing, title?: string): void => {
    const at = address(raw)
    if (!at) return
    const s = source(at)
    named(s, title)
    if (!s.listed.some((x) => x.by === l.by && x.query === l.query && x.via === l.via)) s.listed.push(l)
  }
  const visit = (at: { key: string; url: string; site: string }, v: Visit, text?: string, title?: string): WebSource => {
    const s = source(at)
    named(s, title)
    s.visits.push(v)
    const words = (text || '').slice(0, READ_MAX).trim()
    if (words) {
      // The fuller account is the one quoted from.
      if (!s.read || words.length > s.read.text.length) s.read = { by: v.by, text: words }
      s.date ??= dateSaid(words)
    }
    return s
  }
  const mentioned = (text: string): void => {
    for (const a of addresses(text)) {
      const at = address(a)
      if (at) out.elsewhere.add(at.key)
    }
  }

  for (const { who, rows } of agents) {
    let page = ''
    for (const row of rows) {
      if (row.kind === 'user') {
        mentioned(row.text)
        continue
      }
      if (row.kind !== 'tool') continue
      const input = (row.input && typeof row.input === 'object' ? row.input : {}) as Record<string, unknown>
      const output = str(row.output)
      const running = row.status === 'running'
      const failed = row.status === 'error'
      const by = who.id
      const step = (kind: Step['kind'], more: Partial<Step> = {}): void => void out.steps.push({ id: row.id, by, at: row.ts, kind, running, ...(failed ? { failed } : {}), ...more })
      const name = row.name
      const team = /^(?:mcp__team__)?(browser|your_browser|watch_video)$/.exec(name)?.[1]

      if (SEARCH.test(name)) {
        // ChatGPT opens pages with the tool it searches with, and says which of the two it did.
        const opened = str(input.opened)
        if (opened || input.reading === true) {
          const at = address(opened)
          if (!at) {
            if (!running) out.unnamed.add(by)
            continue
          }
          step('read', { key: at.key })
          if (!running && !failed) visit(at, { by, at: row.ts, how: 'page', confirmed: false })
          continue
        }
        const queries = Array.isArray(input.queries) ? input.queries.filter((q): q is string => typeof q === 'string') : []
        const asked = [...new Set(queries.length ? queries : [str(input.query)])].map((q) => plain(q, 140)).filter(Boolean)
        for (const q of asked) step('search', { query: q })
        if (running || failed) continue
        // The named results first; then any other address the answer gave.
        const listing = { by, at: row.ts, query: asked[0] }
        let most = 60
        for (const r of resultPairs(output)) {
          list(r.url, listing, r.title)
          if (!--most) break
        }
        for (const a of addresses(output)) list(a, listing)
        continue
      }

      if (FETCH.test(name)) {
        const raw = str(input.url) || str(input.Url) || str(input.uri) || addresses(str(input.prompt), 1)[0] || ''
        const at = address(raw)
        if (!at) {
          if (!running && !failed) out.unnamed.add(by)
          continue
        }
        step('read', { key: at.key })
        if (running || failed) continue
        const moved = REDIRECT.exec(output.slice(0, 600))
        if (moved && /^\s*REDIRECT|redirect/i.test(output.slice(0, 80))) {
          const to = address(trimAddress(moved[2]))
          if (to && to.key !== at.key) out.alias.set(at.key, to.key)
          continue
        }
        if (pageCameBack(output)) visit(at, { by, at: row.ts, how: 'page', confirmed: true }, output)
        else step('read', { key: at.key, failed: true })
        continue
      }

      if (team === 'watch_video') {
        const at = address(input.url)
        const title = /^YouTube player captured pictures from "(.+?)"(?: by .*)? \(/.exec(output)?.[1]
        if (at) step('read', { key: at.key })
        if (at && title && !failed && !running) visit(at, { by, at: row.ts, how: 'video', confirmed: true }, output, title)
        continue
      }

      if (team) {
        const asked = address(input.url)
        const shown = /<page title="([^\r\n]*)" address="([^"\r\n]+)">\n?([\s\S]*?)(?:<\/page>|$)/.exec(output)
        if (!shown) {
          if (running && asked) step('read', { key: asked.key })
          continue
        }
        const [, title, addr, body] = shown
        const query = searchPage(addr)
        if (query) {
          if (page !== addr) step('search', { query: plain(query, 140) })
          page = addr
          continue
        }
        const at = address(addr)
        if (!at || failed || pageRefused(title, addr)) continue
        if (asked && asked.key !== at.key && /^(?:open|new_tab)$/.test(str(input.action))) out.alias.set(asked.key, at.key)
        // In the person's own browser only what an agent opened itself counts: the rest is their own business.
        if (team === 'your_browser' && !/^(?:open|new_tab)$/.test(str(input.action))) continue
        const again = page === addr
        page = addr
        const words = team === 'browser' ? body : ''
        if (!again) {
          step('read', { key: at.key })
          // As the live study does it: from the person's own browser neither the page's words nor its title are kept.
          visit(at, { by, at: row.ts, how: team === 'browser' ? 'browser' : 'own', confirmed: true }, words, team === 'browser' ? title : undefined)
        } else {
          const s = out.sources.get(at.key)
          if (s && words.length > (s.read?.text.length || 0)) s.read = { by, text: words.slice(0, READ_MAX) }
        }
        continue
      }

      if (SHELL.test(name)) {
        const command = str(input.command)
        const urls = addresses(command, 4)
        if (urls.length && GETS.test(command) && !SENDS.test(command)) {
          for (const a of urls) {
            const at = address(a)
            if (!at) continue
            step('read', { key: at.key })
            if (!running && !failed && output.trim()) visit(at, { by, at: row.ts, how: 'command', confirmed: urls.length === 1 }, urls.length === 1 ? output : '')
          }
        } else mentioned(command + '\n' + output)
        continue
      }

      const connector = /^mcp__(?!team__)(.+?)__(.+)$/.exec(name)
      if (connector) {
        const via = plain(connector[1].replace(/^claude_ai_/, '').replace(/[_-]+/g, ' '), 40)
        const at = address(input.url)
        if (at && /fetch|read|get|open|scrape|crawl|extract/i.test(connector[2])) {
          step('read', { key: at.key })
          if (!running && !failed && pageCameBack(output)) visit(at, { by, at: row.ts, how: 'connector', confirmed: true }, output)
        } else if (!running && !failed) for (const a of addresses(output, 30)) list(a, { by, at: row.ts, via })
        continue
      }
      mentioned(output)
    }
  }

  merge(out)
  out.steps.sort((a, b) => a.at - b.at)
  return out
}

/** Two addresses of one site that said the very same words are one source. */
function merge(out: ChatSources): void {
  const seen = new Map<string, WebSource>()
  for (const s of [...out.sources.values()]) {
    if (!s.read || s.read.text.length < 80) continue
    // Looked up by a little of the text, then compared whole: hashing every page's words costs more than all the rest.
    const id = `${s.site} ${s.read.text.length} ${s.read.text.slice(0, 64)}`
    const first = seen.get(id)
    if (!first || first.read!.text !== s.read.text) {
      seen.set(id, s)
      continue
    }
    first.visits.push(...s.visits)
    first.listed.push(...s.listed)
    first.title ??= s.title
    ;(first.also ??= []).push(s.url)
    out.sources.delete(s.key)
    out.alias.set(s.key, first.key)
  }
}

export function find(index: ChatSources, key: string): WebSource | undefined {
  let at = key
  for (let n = 0; n < 4 && !index.sources.get(at)?.visits.length && index.alias.has(at); n++) at = index.alias.get(at)!
  return index.sources.get(at)
}

// ───────────── what an answer cites ─────────────

export interface Citation {
  key: string
  url: string
  site: string
  /** The words of the link. */
  label: string
  /** The sentence or table row it backs. */
  claim: string
}

/** Code is not citing anything: blanked, keeping every place where it was. */
const withoutCode = (text: string): string => text.replace(/(^|\n) {0,3}(```|~~~)[\s\S]*?(\n {0,3}\2[^\n]*|$)|`[^`\n]*`/g, (m) => m.replace(/[^\n]/g, ' '))
const LINK = /\[((?:\\.|[^\]\\])*)\]\(\s*<?(https?:\/\/[^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|<?(https?:\/\/[^\s<>)\]|"']+)>?/g
const bare = (s: string): string => s.replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1').replace(/<?https?:\/\/\S+>?/g, '').replace(/[*_`~#>|]+/g, ' ').replace(/\[\d+\]/g, ' ').replace(/\s+/g, ' ').trim()

/** The words a link stands behind. In a table, the other cells: a cell that is only the link says nothing. */
const claimOf = (part: string): string =>
  /^\s*\|/.test(part)
    ? part.split(/(?<!\\)\|/).filter((cell) => cell.replace(LINK, '').replace(/[^\p{L}\p{N}]/gu, '')).map(bare).join(' · ')
    : bare(part.replace(/^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+)/, ''))

export function citations(text: string): Citation[] {
  const clean = withoutCode(text.slice(0, 60_000))
  const out: Citation[] = []
  let line = 0
  for (const raw of clean.split('\n')) {
    const at = line
    line += raw.length + 1
    if (!raw.includes('http')) continue
    // A table row is one claim; prose is cut into sentences.
    const parts = /^\s*\|/.test(raw) ? [raw] : raw.split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“(])/u)
    let from = 0
    for (const part of parts) {
      const start = at + raw.indexOf(part, from)
      from = start - at + part.length
      for (const m of part.matchAll(LINK)) {
        const found = address(trimAddress(m[2] || m[3]))
        if (!found) continue
        const claim = plain(claimOf(text.slice(start, start + part.length)), 260)
        const label = plain(m[1] || found.site, 80)
        // A link alone on its line, as in a list of sources, backs nothing by itself.
        out.push({ ...found, label, claim: claim === plain(bare(m[0]), 260) ? '' : claim })
        if (out.length >= 200) return out
      }
    }
  }
  return out
}

// ───────────── the quote ─────────────

const COMMON = new Set('the and for with that this from have has are was were not but you your our their its they them will can all any one two per into about than then when what which who how read today also more most less some such only very just each both other these those there here been being does done may'.split(' '))
const tokens = (s: string): string[] => (s.toLowerCase().match(/[$€£]?\d+(?:[.,]\d+)*%?|\p{L}{3,}/gu) || []).filter((w) => !COMMON.has(w))
const isNumber = (w: string): boolean => /\d/.test(w)
/** Marks of formatting are not words. Only those: an underscore or a # inside a word stays. */
const flat = (s: string): string => s
  .replace(/\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|`|(?<![\p{L}\p{N}*])\*(?=[^\s*])|(?<=[^\s*])\*(?![\p{L}\p{N}*])/gu, '')
  .replace(/^[ \t]*(?:#{1,6}|>|\|)[ \t]*|[ \t]*\|[ \t]*$/gm, '')
  .replace(/[ \t]*\|[ \t]*/g, ' · ')
  .replace(/[ \t\r]+/g, ' ')
export const QUOTE_MAX = 200

/** The stretch of what was read that says what the claim says, word for word, or nothing. */
export function quoteFor(claim: string, read: string | undefined): string | undefined {
  if (!read || !claim) return undefined
  const wanted = new Set(tokens(claim))
  if (!wanted.size) return undefined
  const figures = [...wanted].filter(isNumber)
  let best: { score: number; text: string } | undefined
  for (const piece of flat(read).split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\d$€£"“])/u)) {
    const said = piece.trim()
    if (said.length < 12 || /^<\/?page\b/.test(said)) continue
    const shared = new Set(tokens(said).filter((w) => wanted.has(w)))
    let score = 0
    for (const w of shared) score += isNumber(w) ? 2 : 1
    // A claim with figures is backed only by words that have one of them.
    if (figures.length && !figures.some((f) => shared.has(f))) continue
    if (score >= 3 && (!best || score > best.score)) best = { score, text: said }
  }
  if (!best) return undefined
  let q = best.text
  if (q.length > QUOTE_MAX) {
    const first = Math.max(0, q.toLowerCase().search(new RegExp([...wanted].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'))) - 40)
    const from = first ? q.indexOf(' ', first) + 1 : 0
    const cut = q.slice(from, from + QUOTE_MAX)
    q = (from ? '…' : '') + cut.slice(0, from + QUOTE_MAX < q.length ? cut.lastIndexOf(' ') : undefined) + (from + QUOTE_MAX < q.length ? '…' : '')
  }
  // Nothing that hides or reorders text comes through; a key or an address of a person does not either.
  const safe = plain(q, QUOTE_MAX + 2)
  return safe || undefined
}

// ───────────── how each stands ─────────────

/** requested: the program says it went there but not whether the page came back. */
export type Standing = 'opened' | 'requested' | 'listed' | 'never'
export const standing = (s: WebSource | undefined): Standing => (!s ? 'never' : s.visits.some((v) => v.confirmed) ? 'opened' : s.visits.length ? 'requested' : 'listed')

export interface Cited extends Citation {
  /** The addresses the answer's links have, as written: one source may be linked in more than one way. */
  links: string[]
  standing: Standing
  source?: WebSource
  quote?: string
}

const SOURCES_HEAD = /^\s*(?:#{1,6}\s*|\*\*)?(?:sources|references|citations|izvori|quellen)\b/im

/**
 * The links of one answer that stand for sources, each page once, in the order first used. A link to a page no
 * research met is left a plain link when it is just a link: the person's own, one from a command or a file, a
 * site's front page, or in an answer nothing was looked up for. `span` is when that would have been: from the
 * person's message to the answer.
 */
export function cited(index: ChatSources, text: string, span?: { from: number; to: number }): Cited[] {
  const links = citations(text)
  const researched = SOURCES_HEAD.test(text) || /\[\d+\]/.test(text) || links.some((c) => find(index, c.key)) || index.steps.some((s) => !span || (s.at >= span.from && s.at <= span.to))
  const out = new Map<string, Cited>()
  for (const c of links) {
    const source = find(index, c.key)
    if (!source) {
      if (index.elsewhere.has(c.key) || c.key === c.site || !researched) continue
    }
    const key = source?.key || c.key
    const have = out.get(key)
    const quote = quoteFor(c.claim, source?.read?.text)
    if (!have) out.set(key, { ...c, key, links: [c.key], standing: standing(source), source, quote })
    else {
      if (!have.links.includes(c.key)) have.links.push(c.key)
      if (!have.quote && quote) Object.assign(have, { claim: c.claim, quote })
    }
  }
  return [...out.values()]
}

// ───────────── the requests of a chat, and their angles ─────────────

/** One message from the person and what was done until the next. */
export interface Asked { id: string; text: string; at: number; end: number; answer?: { id: string; text: string; taskId?: string } }

export function requests(lead: readonly Item[]): Asked[] {
  const out: Asked[] = []
  for (const row of lead) {
    const last = out[out.length - 1]
    if (row.kind === 'user') {
      if (last) last.end = row.ts
      out.push({ id: row.id, text: plain(row.text, 160), at: row.ts, end: Infinity })
    } else if (row.kind === 'assistant' && row.text.trim() && !row.streaming && last) {
      // The answer is the latest words with links in them; words without any only until then.
      if (row.text.includes('http') || !last.answer?.text.includes('http')) last.answer = { id: row.id, text: row.text }
    }
  }
  return out
}

/** One question or angle being looked into: a handed-out task, or a run of the searches of one agent. */
export interface Angle {
  id: string
  by: string
  /** The task's title. Without one, the searches name it. */
  title?: string
  done: boolean
  searches: Step[]
  pages: Step[]
}

export function angles(steps: readonly Step[], tasks: readonly Pick<Task, 'id' | 'title' | 'to' | 'createdAt' | 'startedAt' | 'status'>[], from = 0, to = Infinity): Angle[] {
  const given = tasks.filter((t) => t.createdAt >= from && t.createdAt < to).sort((a, b) => a.createdAt - b.createdAt)
  const out = new Map<string, Angle>()
  const open = new Map<string, Angle>()
  for (const step of steps) {
    if (step.at < from || step.at >= to) continue
    // A task covers its agent's steps from when it was taken up until that agent's next one.
    let task: (typeof given)[number] | undefined
    for (const t of given) if (t.to === step.by && (t.startedAt || t.createdAt) <= step.at) task = t
    let angle: Angle | undefined
    if (task) {
      angle = out.get(task.id)
      if (!angle) out.set(task.id, (angle = { id: task.id, by: step.by, title: plain(task.title, 90), done: task.status !== 'queued' && task.status !== 'running', searches: [], pages: [] }))
    } else {
      angle = open.get(step.by)
      // A new question starts when a search follows pages already read for the one before.
      if (!angle || (step.kind === 'search' && angle.pages.length)) {
        angle = { id: step.id + ':' + out.size, by: step.by, done: false, searches: [], pages: [] }
        out.set(angle.id, angle)
        open.set(step.by, angle)
      }
    }
    if (step.kind === 'search') angle.searches.push(step)
    else {
      const have = angle.pages.findIndex((p) => p.key === step.key)
      if (have < 0) angle.pages.push(step)
      // Asked for again: what is happening now is what shows.
      else if (step.running) angle.pages[have] = { ...angle.pages[have], running: true }
    }
  }
  return [...out.values()]
}

/** Steps of these names can bring a page or a link. Counted to know when the list may have changed. */
export const isWebStep = (name: string): boolean => SEARCH.test(name) || FETCH.test(name) || SHELL.test(name) || name.startsWith('mcp__')

export const sourcesLine = (list: Cited[]): string => {
  const n = (k: Standing): number => list.filter((x) => x.standing === k).length
  const opened = n('opened')
  const requested = n('requested')
  return `${list.length} ${list.length === 1 ? 'source' : 'sources'}, ${opened || !requested ? `${opened} opened` : ''}${requested ? `${opened ? ', ' : ''}${requested} requested` : ''}`
}

export const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The state of a source in plain words. */
export function standingText(s: WebSource | undefined, names: (id: string) => string, unnamed = false): string {
  const state = standing(s)
  if (state === 'never') return unnamed ? 'Not seen being opened. A ChatGPT agent read pages without saying which' : 'Never opened in this chat'
  if (state === 'listed') {
    const via = s!.listed.find((l) => l.via)?.via
    return via && s!.listed.every((l) => l.via) ? `Only listed by ${via}` : 'Only seen in search results'
  }
  const v = s!.visits.find((x) => x.confirmed) || s!.visits[0]
  const where = v.how === 'own' ? ' in your browser' : v.how === 'video' ? ' as a video' : ''
  return `${state === 'requested' ? 'Requested' : 'Opened'} by ${names(v.by)}${where}, ${clock(v.at)}`
}

/** The list as references, ready to paste. */
export function references(list: Cited[], names: (id: string) => string): string {
  return list.map((c, i) => {
    const s = c.source
    const title = s?.title || c.label
    const url = s?.url || c.url
    return `${i + 1}. ${title}${title === c.site ? '' : `, ${s?.site || c.site}`}${s?.date ? `, ${s.date}` : ''}. ${url} (${standingText(s, names).replace(/^./, (x) => x.toLowerCase())})`
  }).join('\n')
}

export const siteLetter = (site: string): string => (site.replace(/^(?:www|blog|docs|help|support|research|type)\./, '')[0] || '?').toUpperCase()
export const siteOf = (url: string): string => hostOf(url)

/** The words that ask for pages to be opened and compared with what was said of them. */
export const checkRequest = (list: { url: string; claim: string }[]): string =>
  `Please open ${list.length === 1 ? 'this page' : 'these pages'} and check what you said about ${list.length === 1 ? 'it' : 'them'}. Say plainly if a page does not say that, or cannot be opened.\n\n${list.map((c) => `- ${c.url}${c.claim ? ` — you said: "${c.claim}"` : ''}`).join('\n')}`
