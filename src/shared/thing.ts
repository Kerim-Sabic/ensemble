// What did this job make? One answer for every chat (10.0), so the window, the start page, the page after being away and
// the phone all put the same thing in front of the person, and no agent has to hand it over.
//
// A job leaves files, programs, pictures and words. One of them is what was asked for: that is the thing. A job that
// only changed code has the change, in the words of who made it and with what was checked. A job that only answered has
// the answer. There is always one of these, never an empty frame. Everything here is pure: the facts are read in
// src/main/preview/things.ts.

import type { Finding } from './look'
import { lookLine } from './look'
import { opening } from './away'
import { incompleteReport } from './outcome'
import type { Shown, ShownKind, ShownVersion } from './preview'
import { repairMove } from './repair'
import type { Repair } from './types'

export type ThingKind = ShownKind | 'change' | 'answer'

/** A line of a document or an answer, as it stands on a small sheet. */
export interface SheetLine { t: 'h' | 'p' | 'li' | 'code'; s: string }

/** What to do next with it. One thing, never a row of choices. */
export type ThingStep =
  /** Point at it, or say what should be different. */
  | { do: 'change'; label: string }
  /** Finished work waits in copies until the person has looked at it. */
  | { do: 'review'; label: string }
  /** `text` is put in the chat's message box. The person sends it. */
  | { do: 'write'; label: string; text: string }
  /** The team asked something. */
  | { do: 'answer'; label: string }

export interface Thing {
  chatId: string
  /** The chat's name. */
  chat: string
  kind: ThingKind
  /** The thing on show it is (Shown.id); absent for a change and an answer. */
  shownId?: string
  /** "Pricing page". */
  name: string
  /** "Your pricing page is ready". */
  headline: string
  /** One honest sentence: what is wrong with it, what to look at, or what came of it. */
  line: string
  at: number
  state: 'growing' | 'ready' | 'partial' | 'stopped'
  /** The version that is shown. Not always the last one: a page that broke is shown as it last stood well. */
  version?: number
  /** The last version shows nothing or is broken, and this one is older. */
  older?: boolean
  /** Small still pictures of it, the best first. Files on this computer. */
  looks: string[]
  /** The file, for a video or a sound, which have no still picture. */
  full?: string
  /** The start of a document or an answer. */
  sheet?: SheetLine[]
  /** The start of a table, its head first, and how many rows there are. */
  table?: { rows: string[][]; count?: number }
  /** For a change: which files, and each check as it last ran. */
  files?: string[]
  fileCount?: number
  checks?: { what: string; passed: boolean }[]
  /** Something is certainly wrong with it. */
  wrong?: boolean
  /** Other things this job made. */
  more: number
  step: ThingStep
}

export interface ThingFacts {
  chatId: string
  chat: string
  /** Somebody is at work in it. */
  busy: boolean
  /** When the last request was sent. */
  since: number
  /** When the work ended, 0 when nothing says. */
  ended: number
  status?: 'done' | 'interrupted' | 'error'
  /** The app was closed over it. */
  cut?: boolean
  /** The person's last request. Empty when it was not read. */
  request: string
  /** What the lead said last. */
  said: string
  /** The last answer ended with a question to the person. */
  asked?: string
  /** Everything there is to look at in this chat, newest first. Only what is still there. */
  shown: Shown[]
  /** Files written since the request, by anyone. */
  files: string[]
  checks: { what: string; passed: boolean }[]
  /** Changes that wait for a look. */
  review: number
  /** The app had it repaired by itself, and this is how that ended (src/main/repair.ts): what it offers then is not the same again. */
  repair?: Repair['how']
}

// ───────────── which one ─────────────

const BASE: Record<ShownKind, number> = { app: 80, page: 75, video: 70, picture: 60, table: 50, document: 50, audio: 45 }
const CHANGE = 55
const ANSWER = 20
const LONG_ANSWER = 35
const SHORT = 240

const WANTS: [RegExp, ShownKind[]][] = [
  [/\b(report|document|essay|letter|article|memo|proposal|brief|summary|guide|handbook|contract|cv|resume|bericht|dokument|izvje[sš]taj)\b/i, ['document']],
  [/\b(table|spreadsheet|excel|csv|list of|tabelle|tablica|tabela)\b/i, ['table']],
  [/\b(video|film|clip|animation|trailer)\b/i, ['video']],
  [/\b(voice|sound|song|music|podcast|narration|audio)\b/i, ['audio']],
  [/\b(picture|image|logo|illustration|photo|poster|drawing|icon|banner|bild|slika)s?\b/i, ['picture']],
  [/\b(page|site|website|landing|web ?app|app|dashboard|game|tool|calculator|homepage|seite|stranica)\b/i, ['page', 'app']],
]

/** The kinds of thing a request names. */
export function wantedKinds(request: string): Set<ShownKind> {
  const text = request.slice(0, 2000)
  return new Set(WANTS.flatMap(([re, kinds]) => (re.test(text) ? kinds : [])))
}

const MAKES = /\b(?:make|create|build|write|draw|design|add|draft|prepare|generate|compose|plan|set up|put together|turn .{1,60} into)\b/i

/** The one thing a request plainly asks to have made, in its own word, or null. */
function asked(request: string): { word: string; kinds: ShownKind[] } | null {
  const text = request.slice(0, 400)
  const verb = MAKES.exec(text)
  if (!verb) return null
  const rest = text.slice(verb.index + verb[0].length)
  const [first] = WANTS.flatMap(([re, kinds]) => { const m = re.exec(rest); return m ? [{ at: m.index, word: m[0].toLowerCase(), kinds }] : [] }).sort((a, b) => a.at - b.at)
  // Far from the verb it is something the work is about, not what is made.
  if (!first || first.at > 60 || /[.!?\n]/.test(rest.slice(0, first.at))) return null
  return first
}

/** The kinds that thing may be. A picture made on the way to a page is not it. */
export const askedKinds = (request: string): ShownKind[] => asked(request)?.kinds || []

/** While there is nothing to see yet: "Your page is being made". Nothing where the request does not plainly say what. */
export function beingMade(request: string): string {
  const first = asked(request)
  if (!first) return ''
  const word = /^(?:bericht|dokument|izvje|tabelle|tablica|tabela|bild|slika|seite|stranica|list of)/.test(first.word) ? KIND_WORD[first.kinds[0]] : first.word === 'cv' ? 'CV' : first.word
  return `Your ${word} ${/s$/.test(word) && word !== 'canvas' ? 'are' : 'is'} being ${first.kinds[0] === 'document' ? 'written' : 'made'}`
}

const nameOf = (p: string): string => p.replace(/\\/g, '/').split('/').at(-1) || p
/** A name a program gave a picture ("image-3", "screenshot-2"): made on the way, more likely than asked for. */
const BY_THE_WAY = /^(?:screenshot|screen|image|img|output|untitled|download|capture|shot|before|after)[\s_-]?\d*\.[a-z]+$/i

/** How likely this is what the person asked for. */
export function weigh(s: Shown, f: Pick<ThingFacts, 'request' | 'said'>, wants = wantedKinds(f.request)): number {
  const file = nameOf(s.path || s.full || '')
  const said = f.said.toLowerCase()
  const named = (file.length > 4 && said.includes(file.toLowerCase())) || (s.title.length > 4 && said.includes(s.title.toLowerCase()))
  return BASE[s.kind] + (wants.has(s.kind) ? 40 : 0) + (s.from === 'shown' ? 30 : 0) + (named ? 15 : 0) - (s.kind === 'picture' && BY_THE_WAY.test(file) ? 25 : 0)
}

/** Certainly broken, so the one before it is the better thing to look at. */
export const broken = (v: ShownVersion | undefined): boolean => !!v?.found?.some((x) => x.kind === 'blank' || x.kind === 'missing' || (x.kind === 'error' && !x.after))

/** The newest version that opens well; the last one when none is known to. */
export function goodVersion(s: Shown): { v: ShownVersion | undefined; older: boolean } {
  const all = s.versions || []
  const last = all.at(-1)
  if (!broken(last)) return { v: last, older: false }
  const good = all.slice(0, -1).findLast((v) => v.look && v.looked && !broken(v))
  return good ? { v: good, older: true } : { v: last, older: false }
}

// ───────────── the words ─────────────

/** First words that are no names, so they may stand in the middle of a sentence. */
const COMMON = /^(?:pricing|landing|home|start|checkout|contact|about|product|sales|annual|monthly|weekly|quarterly|daily|new|first|final|project|market|business|travel|budget|cover|sign-?up|login|settings|report|plan|proposal|summary|letter|table|list|guide|menu|invoice|calculator|dashboard|website|page|app|game|quiz|timer|portfolio|company|customer|team|training|meal|shopping|wedding|birthday|study|course|lesson|running|user|help|order|booking|press|event|the|a|an|short|small|simple)$/i
const KIND_WORD: Record<ShownKind, string> = { app: 'app', page: 'page', picture: 'picture', video: 'video', audio: 'recording', document: 'document', table: 'table' }

/** "Your pricing page", or the name as it is when it may be somebody's. */
export function yours(name: string): string {
  const first = name.split(/\s/)[0]
  if (!COMMON.test(first)) return name
  const rest = /^(?:the|a|an)$/i.test(first) ? name.slice(first.length + 1) : name
  return rest ? `Your ${/^[A-Z][a-z]/.test(rest) && rest !== name ? rest : rest[0].toLowerCase() + rest.slice(1)}` : name
}

/** A page is called after its title, which often ends in the name of the site: "Pricing · Storefront" is the pricing page. */
export function calledFor(title: string, kind: ShownKind): string {
  if (kind !== 'page' && kind !== 'app') return title
  const [first, ...rest] = title.split(/\s+[·|–—-]\s+/)
  const name = rest.length && first.trim().length > 2 ? first.trim() : title
  return kind === 'page' && COMMON.test(name) && !/^(?:page|website|app|game|quiz|timer|calculator|dashboard|invoice|menu|list|table|report|letter|cv)$/i.test(name) ? `${name} page` : name
}

const many = (name: string): boolean => /[^siu]s$/i.test(name.trim()) && !/[·|:]/.test(name)
const count = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`

export function headlineOf(name: string, state: Thing['state'], pictures = 1): string {
  if (pictures > 1) return state === 'ready' ? `Your ${pictures} pictures are ready` : state === 'growing' ? `${pictures} pictures so far` : `${pictures} pictures, as far as it got`
  const n = name.length > 70 ? `${name.slice(0, 69).trimEnd()}…` : name
  if (state === 'ready') return `${yours(n)} ${many(n) ? 'are' : 'is'} ready`
  if (state === 'growing') return `${yours(n)} ${many(n) ? 'are' : 'is'} taking shape`
  if (state === 'partial') return `${yours(n)} ${many(n) ? 'are' : 'is'} partly done`
  return `${yours(n)}, as far as it got`
}

/** Text without the marks that would format it. */
export function unmarked(s: string): string {
  // To size first: what is longer than a sheet is never shown, and a rule must not be slow on it.
  return s
    .slice(0, 1500)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<\/?[a-z][^>]{0,200}>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The first sentence somebody wrote, and what comes after it, both plain and to size. */
export function sentences(text: string, max = 130): { first: string; then: string } {
  const all = unmarked(opening(text.slice(0, 6000), 420).text)
  if (!all) return { first: '', then: '' }
  // Not after "e.g.", "3." or a file's ending.
  const end = /[.!?…](?=\s+[\p{Lu}\p{N}"“'(])|\s·\s|:\s(?=\p{Lu})/u.exec(all)
  let first = end && end.index > 0 && end.index < max ? all.slice(0, end.index + (/[.!?…]/.test(all[end.index]) ? 1 : 0)) : all
  let then = all.slice(first.length).replace(/^[\s·:]+/, '')
  if (first.length > max) {
    const cut = first.slice(0, max)
    first = `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).replace(/[\s,;:]+$/, '')}…`
    then = ''
  }
  return { first, then: then.length > 200 ? `${then.slice(0, then.slice(0, 200).lastIndexOf(' ')).replace(/[\s,;:]+$/, '')}…` : then }
}

/** "The app is built." says nothing a person cannot see. The next sentence often does. */
const EMPTY_WORDS = /^(?:done|finished|all done|ready|ok|okay|sure|got it|great|perfect|completed?|it is done|it's done|here (?:it is|you go))[.!:]?$/i

function saidLine(said: string): string {
  const { first, then } = sentences(said, 160)
  return EMPTY_WORDS.test(first) ? sentences(then, 160).first : first
}

/** A sentence that stands as a title ends without its full stop. */
const titled = (s: string): string => s.replace(/(?<!\.)\.$/, '')

/** What was checked, in a few words: "Tests pass", "The build fails". Empty when nothing was. */
export function checkedLine(checks: { what: string; passed: boolean }[]): string {
  const bad = checks.filter((c) => !c.passed)
  const say = (c: { what: string }): string => (/test/i.test(c.what) ? 'tests' : /build/i.test(c.what) ? 'build' : /lint/i.test(c.what) ? 'style check' : /type/i.test(c.what) ? 'type check' : 'check')
  const words = (l: { what: string }[]): string => [...new Set(l.map(say))].slice(0, 2).join(' and ')
  const plural = (w: string): boolean => /tests$| and /.test(w)
  if (bad.length) return `The ${words(bad)} ${plural(words(bad)) ? 'fail' : 'fails'}`
  return checks.length ? `The ${words(checks)} ${plural(words(checks)) ? 'pass' : 'passes'}` : ''
}

// ───────────── the sheet ─────────────

/** The start of a document or an answer as lines on a sheet: headings, points and paragraphs, nothing else. */
export function sheetOf(text: string, most = 14, room = 1100): SheetLine[] {
  const out: SheetLine[] = []
  let left = room
  let fence = false
  let drawn = false
  let para = ''
  const put = (t: SheetLine['t'], raw: string): void => {
    const s = t === 'code' ? raw.slice(0, 120) : unmarked(raw)
    if (!s || out.length >= most || left <= 0) return
    const cut = s.length > left ? `${s.slice(0, Math.max(20, left)).trimEnd()}…` : s
    left -= cut.length
    out.push({ t, s: cut })
  }
  const end = (): void => {
    if (para) put('p', para)
    para = ''
  }
  const body = text.slice(0, 40_000).replace(/^\uFEFF?---\r?\n[\s\S]{0,4000}?\r?\n---\r?\n/, '').replace(/^\s*outcome:\s*\w+\s*\.?\s*(\n|$)/i, '')
  for (const whole of body.slice(0, 24_000).split(/\r?\n/).slice(0, 400)) {
    const line = whole.slice(0, 1500)
    if (/^\s*(```|~~~)/.test(line)) {
      end()
      fence = !fence
      // A chart or a form is drawn in the answer: its data is nothing to read.
      drawn = fence && /^\s*(```|~~~)\s*(ui|app)\b/.test(line)
      continue
    }
    if (fence) {
      if (line.trim() && !drawn) put('code', line)
      continue
    }
    const h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(line)
    const li = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (h) {
      end()
      put('h', h[1])
    } else if (li) {
      end()
      put('li', li[1])
    } else if (!line.trim() || /^\s*([-*_=]\s*){3,}$/.test(line)) end()
    else if (/^\s*\|/.test(line)) {
      end()
      if (!/^[\s|:-]+$/.test(line)) put('p', line.split('|').map((x) => x.trim()).filter(Boolean).join('   '))
    } else para = para ? `${para} ${line.trim()}` : line.trim()
  }
  end()
  return out
}

/** The first rows of a table written as text (csv, tsv). Quotes and line ends inside them are understood. */
export function tableOf(text: string, sep: ',' | ';' | '\t', rows = 7, cols = 6): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i <= src.length && out.length < rows; i++) {
    const c = src[i]
    if (quoted && c !== undefined) {
      if (c !== '"') cell += c
      else if (src[i + 1] === '"') cell += src[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === sep || c === '\n' || c === undefined) {
      row.push(cell.replace(/\s+/g, ' ').trim().slice(0, 60))
      cell = ''
      if (c === sep) continue
      if (row.some(Boolean)) out.push(row.slice(0, cols))
      row = []
    } else cell += c
  }
  return out
}

/** What stands between the cells: the mark the first line has most of. */
export function sepOf(text: string): ',' | ';' | '\t' {
  const line = text.slice(0, 4000).split('\n')[0]
  const n = (c: string): number => line.split(c).length
  return n('\t') > 1 && n('\t') >= n(',') ? '\t' : n(';') > n(',') ? ';' : ','
}

// ───────────── the thing ─────────────

const SLACK = 2_000

/** What is wrong with a page or a document, as a sentence. */
const wrongLine = (found: Finding[]): string => {
  const kinds = new Set(found.map((f) => f.kind))
  if (kinds.has('blank')) return 'It opens, but there is nothing to see on it yet.'
  if (kinds.size === 1 && kinds.has('wide')) return 'On a phone it runs past the edge of the screen.'
  if (kinds.size === 1 && kinds.has('viewport')) return 'On a phone its words are too small to read.'
  return `Something is not right yet: ${lookLine(found).replace(/^./, (c) => c.toLowerCase())}.`
}

/** The app tried to repair what failed, and it still fails: whatever was made, the work is not done. */
/** Of something that is there, though the work on it was stopped: the last words were about what no longer goes on. */
const STOPPED = 'The work was stopped before it was finished.'
const UNMET = new Set<Repair['how']>(['stuck', 'blocked', 'stopped', 'closed', 'time'])

/** The next step after the app tried a repair of its own: what is left for the person, or no more than any other work. */
const repaired = (how: Repair['how']): ThingStep => {
  const move = repairMove(how)
  return move ? { do: 'write', label: move.label, text: move.prompt } : { do: 'change', label: 'Change something' }
}

/** The one thing a chat has to show for its last request. Null only while work goes on and there is nothing yet, or where nothing was ever done. */
export function thingOf(f: ThingFacts): Thing | null {
  const wants = wantedKinds(f.request)
  const fresh = f.shown.filter((s) => s.at >= f.since - SLACK)
  const paths = new Set(f.shown.map((s) => (s.full || '').replace(/\\/g, '/').toLowerCase()).filter(Boolean))
  const parts = f.files.filter((p) => !paths.has(p.replace(/\\/g, '/').toLowerCase()))
  const state: Thing['state'] = f.busy ? 'growing' : f.cut || f.status === 'interrupted' || f.status === 'error' ? 'stopped' : (f.repair && UNMET.has(f.repair)) || (f.said && incompleteReport(f.said)) ? 'partial' : 'ready'

  const best = (list: Shown[]): Shown | undefined => list.map((s, n) => ({ s, w: weigh(s, f, wants) - Math.min(n, 9) })).sort((a, b) => b.w - a.w)[0]?.s
  let pick = best(fresh)
  // Files were changed under a program that is on show: it is what changed for the person.
  if (parts.length && (!pick || weigh(pick, f, wants) < BASE.app)) pick = f.shown.find((s) => s.kind === 'app') || pick
  // A document nobody asked for, written along the way, is not what a change of the code is about.
  if (pick && parts.length && weigh(pick, f, wants) < CHANGE) pick = undefined
  const long = f.said.trim().length > SHORT
  // Papers beside a long answer to a question: the answer is the thing.
  if (pick && !parts.length && weigh(pick, f, wants) < (long ? LONG_ANSWER : ANSWER)) pick = undefined
  // "Thanks" and a short word back do not take the place of what stands there.
  let earlier = false
  if (!pick && !parts.length && !long && !f.busy && !f.asked && f.shown.length) {
    pick = best(f.shown)
    earlier = true
  }
  // Asked to change something: what stands there stays in sight until the change is in it, and is not called new.
  // So does the page that is to go online, though a picture was made since: it is what the request is about.
  if (f.busy && f.shown.length && (!pick || (wants.size > 0 && !wants.has(pick.kind)))) {
    const about = best(f.shown.filter((s) => wants.has(s.kind))) || pick || best(f.shown)
    earlier ||= !fresh.includes(about!)
    pick = about
  }

  const step = (own: ThingStep): ThingStep => (f.review > 0 ? { do: 'review', label: f.review === 1 ? 'Review the change' : `Review ${f.review} changes` } : f.asked && !f.busy ? { do: 'answer', label: 'Answer' } : state === 'stopped' && !earlier ? { do: 'write', label: 'Carry on', text: 'Please carry on where you stopped.' } : own)
  const base = { chatId: f.chatId, chat: f.chat, looks: [] as string[], state: earlier && !f.busy ? ('ready' as const) : state }

  if (pick) {
    const { v, older } = goodVersion(pick)
    const now = pick.versions?.at(-1)
    const wrong = !!now?.found?.length
    const failing = !!f.repair && UNMET.has(f.repair) && !f.busy && !earlier
    // Several pictures of one request are one thing: they are looked at together.
    const group = pick.kind === 'picture' ? (earlier ? [pick] : fresh.filter((s) => s.kind === 'picture' && (s === pick || !BY_THE_WAY.test(nameOf(s.path || s.full || ''))))) : [pick]
    const looks = pick.kind === 'picture' ? group.slice(0, 4).flatMap((s) => (s.versions?.at(-1)?.look || s.full ? [s.versions?.at(-1)?.look || s.full!] : [])) : v?.look ? [v.look] : []
    const line = older
      ? `The newest version does not open well. This is version ${v!.v}, the last good one.`
      : f.asked && !f.busy && !earlier
        ? f.asked
        : wrong
          ? wrongLine(now!.found!)
          : failing && f.checks.some((c) => !c.passed)
          ? `${checkedLine(f.checks)}.`
          : pick.note && !earlier
            ? pick.note
            : earlier || f.busy
              ? (f.busy && earlier ? '' : pick.note || '')
              : state === 'stopped'
                ? STOPPED
                : saidLine(f.said)
    const name = calledFor(pick.title, pick.kind)
    return {
      ...base,
      kind: pick.kind,
      shownId: pick.id,
      name,
      headline: earlier && f.busy ? yours(name.length > 70 ? `${name.slice(0, 69).trimEnd()}…` : name) : headlineOf(name, base.state, group.length),
      line,
      at: earlier ? pick.at : f.ended || pick.at,
      ...(v ? { version: v.v } : {}),
      ...(older ? { older } : {}),
      looks,
      ...(pick.full && (pick.kind === 'video' || pick.kind === 'audio' || pick.kind === 'document' || pick.kind === 'table') ? { full: pick.full } : {}),
      ...(wrong ? { wrong } : {}),
      more: Math.max(0, (earlier ? f.shown : fresh).length - group.length),
      step: step(((wrong && !f.busy) || failing) && f.repair ? repaired(f.repair) : wrong && !f.busy ? { do: 'write', label: 'Have it fixed', text: `${now!.found!.every((x) => x.kind === 'paper') ? `“${name}” is not right yet` : older || now!.found!.some((x) => x.kind !== 'wide' && x.kind !== 'viewport') ? `“${name}” does not open well` : `“${name}” does not fit a phone`}: ${lookLine(now!.found!).replace(/^./, (c) => c.toLowerCase())}. Please fix it.` } : { do: 'change', label: 'Change something' }),
    }
  }
  if (f.busy) return null

  const { first, then } = sentences(f.said)
  if (parts.length) {
    const done = EMPTY_WORDS.test(first) ? sentences(then).first : first
    const names = [...new Set(parts.map(nameOf))]
    const checked = checkedLine(f.checks)
    const bad = f.checks.some((c) => !c.passed)
    return {
      ...base,
      kind: 'change',
      name: f.chat,
      headline: (state !== 'stopped' && titled(done)) || (state === 'stopped' ? 'Stopped before it was finished' : `${count(names.length, 'file')} changed`),
      line: f.asked || [checked, `${count(names.length, 'file')} changed`].filter(Boolean).join('. ') + '.',
      at: f.ended || f.since,
      files: names.slice(0, 6),
      fileCount: names.length,
      checks: f.checks,
      ...(f.said ? { sheet: sheetOf(f.said) } : {}),
      ...(bad ? { wrong: true } : {}),
      more: 0,
      step: step(bad && f.repair ? repaired(f.repair) : bad ? { do: 'write', label: 'Have it fixed', text: `${checked}. Please fix that.` } : { do: 'change', label: 'Change something' }),
    }
  }
  if (!f.said.trim()) return null
  return {
    ...base,
    kind: 'answer',
    name: f.chat,
    headline: state === 'stopped' ? 'Stopped before anything was made' : titled(first) || f.chat,
    line: f.asked && f.asked !== first ? f.asked : state === 'stopped' ? '' : then,
    at: f.ended || f.since,
    sheet: sheetOf(f.said),
    more: 0,
    step: step({ do: 'change', label: 'Ask more' }),
  }
}

export { KIND_WORD }

/** For a screen reader, and where a picture cannot be shown. */
export function thingWords(t: Pick<Thing, 'kind' | 'name'>): string {
  return t.kind === 'change' ? 'What changed' : t.kind === 'answer' ? 'The answer' : `${KIND_WORD[t.kind][0].toUpperCase()}${KIND_WORD[t.kind].slice(1)}: ${t.name}`
}
