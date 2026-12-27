// The shape of a piece of work, settled in the moment it is asked for (10.0): one agent alone, one with somebody who
// checks, or several on parts that really are apart. From the words alone, with no model asked: a simple request waits
// for nothing. The default is one. Every further agent costs a brief, a start from nothing and a report, so a second
// one has to pay: a part with files of its own, worth more than about ten minutes, on a computer that has room.
import { coupling, listedParts, requirements } from './outcome-fit'
import { harmless, taskProfile, type TaskProfile, type TaskRoute } from './taskfit'

export type ShapeKind = 'alone' | 'checked' | 'split'
export interface ShapePart {
  /** The request's own words for it. */
  text: string
  /** A few words to call it by. */
  name: string
  files: string[]
  /** Worth more than about ten minutes. */
  big: boolean
  /** Nobody knows yet what it takes: done first, by the strongest. */
  unknown: boolean
}
export interface Shape {
  kind: ShapeKind
  /** How many are at work at once, the lead counted. */
  atOnce: number
  /** The parts that stand on their own, the hardest unknown first. Empty unless it is split. */
  parts: ShapePart[]
  /** One plain line for the person. */
  why: string
}
/** `room`: how many more agents may work now, by the chat's limit and by what the computer has room for. */
export interface ShapeFacts { room: number }

/** A part shorter than this is done sooner than it is briefed. */
export const WORTH_MS = 10 * 60_000

const PATH = /(?:^|[\s('"`:,])((?:[\w.@-]+[\\/])+[\w.@-]*[\w@]|[\w.@-]+\/(?=[\s.,;:)]|$)|[\w-]+\.(?:tsx?|jsx?|mjs|cjs|py|rs|go|java|kt|swift|cs|cpp|c|h|rb|php|sql|css|scss|html|json|ya?ml|toml|md|csv|xlsx|docx|pdf|txt)\b)\/?/g
/** Files and folders a text names, as it writes them, with / between. */
export function filesIn(text: string): string[] {
  const out = new Set<string>()
  // A web address is not a file.
  for (const m of String(text || '').slice(0, 20_000).replace(/\bhttps?:\/\/\S+/g, ' ').matchAll(PATH)) {
    const f = m[1].replace(/\\/g, '/').replace(/^\.\//, '').replace(/\.$/, '')
    // "and/or", "24/7", "iOS/Android": words, not places.
    if (!/\.\w+$/.test(f) && (/^(?:and\/or|n\/a|\d+\/\d+|[a-z]\/[a-z]|he\/she|input\/output|client\/server)$/i.test(f) || (f.split('/').length === 2 && /^[A-Z]\w*\/[A-Z]\w*$/.test(f)))) continue
    out.add(f)
  }
  return [...out]
}

/** The files two pieces of work both name: the same one, or one inside a folder of the other. */
export function shared(a: readonly string[], b: readonly string[]): string[] {
  const norm = (f: string): string => f.toLowerCase().replace(/\/+$/, '')
  return a.filter((x) => b.some((y) => {
    const [p, q] = [norm(x), norm(y)]
    return p === q || p.startsWith(`${q}/`) || q.startsWith(`${p}/`) || p.endsWith(`/${q}`) || q.endsWith(`/${p}`)
  }))
}

/** The person says themselves that they are apart. */
const APART = /\b(?:nothing to do with each other|(?:not|un)related to each other|unrelated|independent(?:ly)?(?: of each other)?|(?:two|three|four|five|six|several|completely|totally) separate|separately|each on its own|each one (?:alone|separately)|only share|nemaju veze|odvojen[oaei]|unabh[äa]ngig(?: voneinander)?|getrennt)\b/i
/** One step after the other. */
const STEPS = /(?:,|;|\band\b|\.)\s*(?:and\s+)?(?:then|after that|afterwards|once (?:that|it|this) is|when (?:that|it) is|finally|zatim|onda|danach|anschlie[ßs]end)\b/i
/** A few minutes: a word, a number, a colour, a size. */
const TINY = /\b(?:typo|spelling|rename|a bit|slightly|bigger|smaller|colou?r|phone number|wording|caption|label|link|icon|title|padding|margin|font|version number|copyright|zarez|naziv)\b/i
/** Clearly more than a few minutes. */
const BIG = /\b(?:whole|entire|full|complete|in depth|thorough(?:ly)?|detailed|from scratch|every|all|years?|suites?|\d{2,} (?:pages|files|screens|tests|articles)|(?:ten|twenty|thirty|fifty|hundred) (?:pages|files|screens))\b/i
const MAKES = /\b(?:build|create|make|develop|implement|write|design|set up|add|draw|record|compose|port|rewrite|migrate|convert|import|napravi|izgradi|erstelle|baue|a|an|the)\b[^.;\n]{0,60}\b(?:pages?|app|site|website|shop|script|tool|importer?|exporter?|widgets?|extension|plugin|calculator|dashboards?|guide|manual|handbook|gallery|bot|game|course|report|service|server|endpoint|api|parser|player|editor|viewer|integration|pipeline|test suites?|library|module|logo|film|video|stranic[ua]|aplikacij[ua])\b/i
/** A fault whose cause is still to be found. */
const FAULT = /\b(?:slow|crash(?:es|ed)?|hangs?|freez(?:es|ing)|twice|loses?|lost|missing|cuts? off|wrong|leaks?|never|sometimes|does(?:n['’]t| not) work|not working|fails?|broken|disappears?|stuck|flicker\w*|out of memory)\b/i
const UNKNOWN = /\b(?:root cause|find out|why|unknown|not sure|first time|never (?:done|tried)|possible at all|whether|investigat\w+|figure out|prototype|sometimes|race|slow)\b/i

/** Work where a mistake costs money, access, data or a right, or cannot be taken back. */
const COSTLY: { re: RegExp; plain: string }[] = [
  { re: /\b(?:payments?|refunds?|invoic\w*|billing|payouts?|tax(?:es)? (?:rates?|calculation|return|report)|(?:calculate|charge|pay|file) (?:the )?(?:sales )?tax(?:es)?|vat|salar(?:y|ies)|payroll|ledger|gift cards?|bank|prices? (?:are|is) calculated|pla[ćc]anj\w*|ra[čc]un\w*|zahlung\w*|rechnung\w*)\b/i, plain: 'a mistake here could cost money' },
  { re: /\b(?:sign-?in|log-?in|passwords?|auth(?:entication|orization)?|permissions?|access rights|credentials?|secrets?|encrypt\w*|tokens?|prijav\w*|lozink\w*|anmeldung|passw[oö]rt\w*)\b/i, plain: 'a mistake here could let the wrong people in' },
  { re: /\b(?:production|live (?:site|system|database)|customers? (?:table|data|records)|data loss|losing (?:any )?data|migrat\w+[^.\n]{0,50}\b(?:data|table|database|customers?|users?|records)|(?:delete|drop|purge|overwrite)\w*[^.\n]{0,30}\b(?:data|table|database|records?|accounts?|users?|files)|backups?)\b/i, plain: 'a mistake here is hard to take back' },
  { re: /\b(?:legal(?:ly)?|contracts?|gdpr|privacy|compliance|lawsuit|court|medical|medicines?|dos(?:e|es|age)|patients?|diagnos[ie]s\b(?! of (?:the )?(?:bug|error))|ugovor\w*|vertrag\w*)\b/i, plain: 'a mistake here could do real harm' },
]
/** A mistake in it costs money, access, data or a right, whatever else it is. */
export const costlyWork = (text: string): boolean => COSTLY.some((c) => c.re.test(own(String(text || '').slice(0, 20_000))))
/** Faults that hide: a second pair of eyes tries to bring them back. */
const HIDDEN = /\b(?:race(?: conditions?)?|deadlock|concurren\w+|at the same (?:moment|time|second)|simultaneous\w*|intermittent\w*|flaky|every (?:tenth|few|other|so many) \w*|once in a while|(?:sometimes|now and then)[^.\n]{0,80}\b(?:wrong|fail\w*|twice|same|lost|crash\w*|missing)|tried everything|nobody knows|still (?:fails|happens|broken)|keeps (?:failing|happening|crashing|coming back)|memory leak|root cause)\b/i

/** Text to be read, not a change to something that works. */
const PROSE = /\b(?:letter|e-?mail|article|blog|post|stor(?:y|ies)|essay|poem|speech|summar\w*|translat\w*|proofread|reword|announcement|pismo|brief)\b/i

/** How several are to work is no fault that hides: "let the two work on it at the same time as you". */
const HOW = /\b(?:work\w*|go|build|write|do (?:it|them|this)|run)\b[^.\n]{0,40}\bat the same (?:moment|time) as (?:you|each other)\b/gi
export const ANSWER = 'One at work: this only needs an answer.'

const COUNT = ['No one', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const own = (t: string): string => t.replace(/```[\s\S]*?```/g, ' ').replace(/^(?:\s{4,}|\t).*$/gm, ' ')

/** "German, French and Italian" → three. */
const listOf = (t: string): string[] => t.split(/\s*,\s*(?:and\s+)?|\s+(?:and|und|i|as well as)\s+/i).map((x) => x.trim()).filter(Boolean)
const LANGS = 'german|french|italian|spanish|english|dutch|polish|czech|slovak|slovenian|croatian|serbian|bosnian|portuguese|swedish|danish|norwegian|finnish|turkish|greek|russian|ukrainian|arabic|hebrew|hindi|chinese|japanese|korean|romanian|hungarian|bulgarian'

/** The parts a request names, in its own words. */
export function partsIn(text: string): string[] {
  const said = own(text)
  const intro = said.split('\n')[0]
  const lines = said.split('\n').filter((l) => /^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/.test(l))
  if (lines.length >= 2) return listedParts(said)
  // The same work for several languages: "translate X into German, French and Italian".
  const lang = new RegExp(`\\b(?:in|into|to|auf|na)\\s+((?:(?:${LANGS})(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)?){2,})`, 'i').exec(said)
  if (lang && /\b(?:translat\w*|version|locali[sz]\w*)\b/i.test(said)) return listOf(lang[1]).map((l) => `${said.slice(0, lang.index).trim()} into ${l}`)
  // Several named files or folders, each a piece: "tests for a.ts, b.ts and c.ts", "the widget in ios/, the extension in ext/".
  const first = said.split(/(?<=[.!?])\s+(?=[A-ZČĆŠŽĐ])/)[0]
  const after = /:\s*\S/.test(first) ? first.slice(first.indexOf(':') + 1) : first
  const items = listOf(after.replace(/[.!?]\s*$/, ''))
  if (items.length >= 2 && items.every((i) => filesIn(i).length === 1)) {
    const head = after === first ? '' : `${first.slice(0, first.indexOf(':'))}: `
    return items.map((i) => head + i)
  }
  // Subjects in brackets, to be looked into one by one: "the three biggest competitors (Notion, Coda and Airtable)".
  const names = /\(([^()]{5,160})\)/.exec(intro)
  if (names && /\b(?:research|investigate|analy[sz]e|review|compare|look into|profile|istra[žz]i|recherchier\w*)\b/i.test(said)) {
    const list = listOf(names[1])
    if (list.length >= 2 && list.every((x) => x.split(/\s+/).length <= 4)) return list.map((x) => `${said.slice(0, names.index).trim()}: ${x}`)
  }
  const body = /^[^:\n]{0,90}\b(?:things|tasks|jobs|parts|these|following)\b[^:\n]{0,60}:\s*\S/i.test(said) ? said.slice(said.indexOf(':') + 1) : said
  return listedParts(body).map((p) => p.replace(/^(?:,|and)\s+|[,\s]+(?:and)?$/gi, '').trim()).filter((p) => p.split(/\s+/).length >= 2)
}

/** "build the product gallery page with filters" → "the product gallery page". */
export function nameOf(part: string): string {
  const files = filesIn(part)
  let t = part.includes(': ') ? part.slice(part.lastIndexOf(': ') + 2) : part
  const into = /\binto ([A-Z]\w+)$/.exec(t)
  if (into) return `the ${into[1]} version`
  t = t.replace(/^(?:please|then|and|also|i need|we need)\s+/i, '').replace(/^(?:build|create|make|write|add|fix|implement|develop|design|set up|draw|research|translate|test|document)\s+(?:me |us )?/i, '').replace(/^that\s+/i, '')
  const cut = t.split(/\s+(?:that|which|with|from|for|by|so|when|because|is|are|in|on|to|creates?|cuts?|of (?:ten|\d+))\s+|[,;:(.]\s/i)[0].trim().split(/\s+/).slice(0, 6).join(' ')
  const name = cut || files[0] || part.slice(0, 40)
  if (filesIn(name).length === 1 && !/\s/.test(name)) return name
  return name.replace(/^(?:an?|the)\s+/i, 'the ').replace(/^(?!the\s|[A-Z])/, 'the ')
}

/** Enough work to be worth a brief, by its words. */
const isBig = (part: string, whole: string, p: TaskProfile): boolean => {
  if (TINY.test(part) && !BIG.test(part) && !FAULT.test(part)) return false
  if (BIG.test(part) || MAKES.test(part) || FAULT.test(part)) return true
  // A subject to be looked into from several sides, or a folder to be moved over: never minutes.
  if (p.kind === 'research' && /: \S/.test(part)) return true
  if (/\b(?:port|migrate|convert|rewrite)\b/i.test(whole) && filesIn(part).some((f) => !/\.\w+$/.test(f))) return true
  // "Write full test suites for these modules: a, b, c": what is said of all holds for each.
  return BIG.test(whole) && (p.size === 'large' || p.kind === 'research')
}

const words = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** Settles the shape of a request. Never throws, and takes far less than a millisecond for an ordinary one. */
export function shapeOf(text: string, facts: ShapeFacts = { room: 6 }, read?: TaskProfile): Shape {
  const said = own(String(text || '').slice(0, 20_000)).trim()
  const p = read ?? taskProfile(text)
  const alone = (why: string): Shape => ({ kind: 'alone', atOnce: 1, parts: [], why })
  const all = partsIn(said)
  // "Do these two: 1. a page 2. a script" names things to make without a verb the reading knows.
  const makes = all.length > 1 && !/\?\s*$/.test(said) && all.filter((t) => MAKES.test(t)).length > 1
  if (p.kind === 'talk' || p.kind === 'resume' || p.noEdit || ((p.kind === 'question' || p.advice) && !makes)) return alone(ANSWER)

  const listed = all.slice(0, all.length - requirements(all))
  const parts: ShapePart[] = listed.length > 1
    ? listed.map((t) => ({ text: t, name: nameOf(t), files: / into [A-Z]\w+$/.test(t) ? [] : filesIn(t.slice(t.lastIndexOf(': ') + 1)), big: isBig(t, said, p), unknown: UNKNOWN.test(t) || (FAULT.test(t) && p.kind === 'bug') }))
    : []
  // "Port the drivers in lcd/, audio/ and touch/": they are told apart by where they are.
  if (parts.length && parts.every((x) => x.files.length === 1) && parts.some((x) => x.name === x.files[0])) for (const x of parts) x.name = x.files[0]
  let kept = ''
  if (parts.length > 1) {
    const same = parts.some((a, i) => parts.slice(i + 1).some((b) => shared(a.files, b.files).length))
    const named = parts.every((x) => x.files.length)
    const subjects = parts.every((x) => / into [A-Z]\w+$|: \S/.test(x.text))
    const tied = same || p.film || STEPS.test(said) || (!APART.test(said) && !named && !subjects && !!coupling(listed))
    const big = parts.filter((x) => x.big)
    if (same) kept = 'the parts change the same files'
    else if (tied) kept = 'one step builds on the other'
    else if (big.length < 2) kept = 'the parts are too small to hand over'
    else if (facts.room < 1) kept = 'there is no room for a second one right now'
    else {
      const order = [...big].sort((a, b) => Number(b.unknown) - Number(a.unknown))
      const n = Math.min(order.length, facts.room + 1)
      const how = order.length <= 3 ? `${words(order.map((x) => x.name))} do not touch each other` : `the ${order.length} parts do not touch each other`
      return { kind: 'split', atOnce: n, parts: order, why: `${COUNT[n] ?? n} can work side by side: ${how}.` }
    }
  }
  const costly = harmless(said) ? undefined : COSTLY.find((c) => c.re.test(said))
  const small = p.size === 'small' && TINY.test(said)
  const prose = p.kind === 'writing' && PROSE.test(said)
  if (costly && !small && !prose) return { kind: 'checked', atOnce: 1, parts: [], why: `One at work, and one who checks it afterwards: ${costly.plain}.` }
  if (HIDDEN.test(said.replace(HOW, ' ')) && !small && !prose) return { kind: 'checked', atOnce: 1, parts: [], why: 'One at work, and one who checks it afterwards: a fault like this hides well.' }
  return alone(`One at work: ${kept || 'this is one piece of work'}.`)
}

/** The same in the words the lead's note is chosen by (prompts.ts). A short answer stays one. */
export const routeOf = (s: Shape, before: TaskRoute): TaskRoute =>
  before === 'attempts' ? before : s.kind === 'split' ? 'split' : s.kind === 'checked' ? 'solo-review' : before === 'answer' ? 'answer' : 'solo'
