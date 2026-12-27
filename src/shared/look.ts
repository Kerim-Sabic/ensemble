// What the app itself found wrong with a page or program it opened out of sight, and the words for it.
//
// Only what is certain is a finding: nothing about taste, and nothing that fails because the page is kept offline here.
// Names, numbers and messages come from the page, which is not trusted: they are cut, cleaned and stand in quotes, so
// a page has no way to put a sentence of its own into what an agent is told.

export type FindingKind = 'error' | 'missing' | 'blank' | 'viewport' | 'wide' | 'overlap'
  // Found by pressing (main/preview/press.ts): it does nothing, a form without an answer, the page is spoilt by a press,
  // a link to nowhere, keys that are named and not listened to.
  | 'dead' | 'silent' | 'breaks' | 'nowhere' | 'keys'
  // A document, read from its file (main/docs/over): what is wrong with it is in `of`.
  | 'paper'

/** What can be wrong with a document, the worst first. */
export const PAPER = ['formula', 'placeholder', 'outside', 'overlap', 'cut', 'picture', 'chart', 'emptypage', 'narrow', 'textnumber', 'pale', 'tiny', 'heading'] as const
export type PaperFault = (typeof PAPER)[number]

/** One thing that is certainly wrong. */
export interface Finding {
  kind: FindingKind
  /** The script the error is in, or the file that is not there: as the page names it, from its own folder. */
  file?: string
  line?: number
  /** What the script said, or the first words of the element that is too wide. */
  text?: string
  /** How many pixels wider than a phone's screen. */
  over?: number
  /** The outermost element that makes it so. */
  selector?: string
  /** The first words of the text that lies under `text`. */
  on?: string
  /** Too wide at the size of a desk; or text on text that is only there on a phone. */
  at?: 'desk' | 'phone'
  /** What was pressed, or with `typed` filled in, when it happened. */
  after?: string
  typed?: boolean
  /** What a press did to the page: too wide, nothing left to see, most of it out of sight, or what it opens is not to be seen. */
  how?: 'wide' | 'empty' | 'gone' | 'unseen'
  /** The buttons, boxes or links it is about, the first ones a person sees. `to`: the file a link asks for. */
  spots?: Spot[]
  /** What is wrong with a document; `spots` say where. */
  of?: PaperFault
  /** Another page of the same site, that the one shown leads to. */
  page?: string
  /** How many there are beyond those. */
  rest?: number
}
/** `at`: where in a document: "slide 3", "Sales!D14". */
export interface Spot { text: string; selector?: string; to?: string; at?: string }

/** The two sizes a page is opened at. */
export const LOOK_SIZES = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const
export const FINDINGS = 5
const ORDER: FindingKind[] = ['error', 'missing', 'blank', 'keys', 'dead', 'silent', 'breaks', 'nowhere', 'overlap', 'viewport', 'wide', 'paper']
/** As many buttons or links are named in one finding. */
const SPOTS = 6

/** What only a press brings to light. */
export const PRESSED: ReadonlySet<FindingKind> = new Set<FindingKind>(['keys', 'dead', 'silent', 'breaks', 'nowhere'])

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})
const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/** Words of the page: one line, no quotes, brackets or marks that could end the quote or look like ours. */
export function pageWords(x: unknown, n: number): string {
  if (typeof x !== 'string') return ''
  const t = x.slice(0, 2_000).normalize('NFC')
    // Letters, digits, marks on letters, and the signs script messages are made of. Everything else is a space.
    .replace(/["“”„«»`´]/g, "'").replace(/[^\p{L}\p{M}\p{N} .,:;'()[\]{}_$=+*/%&|!?#@-]+/gu, ' ')
    .replace(/\p{M}{3,}/gu, '').replace(/\s+/g, ' ').trim()
  return /[\p{L}\p{N}]/u.test(t) ? cut(t, n) : ''
}

/** The name of a file as the page asks for it. */
export function pageFile(x: unknown): string {
  if (typeof x !== 'string') return ''
  const t = x.slice(0, 1_000).normalize('NFC').replace(/[^\p{L}\p{N}._@+()/ -]+/gu, '_').replace(/\s+/g, ' ').replace(/^\/+|^(\.\/)+/, '').trim()
  // The end says which file it is.
  return t.length > 80 ? '…' + t.slice(-79).trimStart() : t
}

const pageSelector = (x: unknown): string => (typeof x === 'string' && /^[a-z0-9_.#-]{1,48}( > [a-z0-9_.#-]{1,48})?$/i.test(x) ? x : '')
const whole = (x: unknown, min: number, max: number): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x >= min ? Math.min(max, Math.round(x)) : undefined)

/** What a look found, as it may be kept and told: known kinds, cleaned, each once, the worst first, a few at most. */
export function cleanFindings(raw: unknown): Finding[] {
  const out = new Map<string, Finding>()
  const spots = new Map<string, Spot[]>()
  for (const r of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    const o = obj(r)
    const kind = ORDER.find((k) => k === o.kind)
    if (!kind) continue
    const f: Finding = { kind }
    if (kind === 'error' || kind === 'missing') {
      const file = pageFile(o.file)
      if (file) f.file = file
      else if (kind === 'missing') continue
    }
    if (kind === 'error') {
      const line = f.file ? whole(o.line, 1, 9_999_999) : undefined
      if (line) f.line = line
    }
    if (kind === 'wide') {
      const over = whole(o.over, 1, 99_999)
      if (!over) continue
      f.over = over
      const selector = pageSelector(o.selector)
      if (selector) f.selector = selector
    }
    if (kind === 'overlap') {
      f.text = pageWords(o.text, 40)
      f.on = pageWords(o.on, 40)
      if (!f.text || !f.on) continue
    }
    if ((kind === 'overlap' && o.at === 'phone') || (kind === 'wide' && o.at === 'desk')) f.at = o.at as 'desk' | 'phone'
    if (kind === 'error' || (kind === 'wide' && f.selector)) {
      const text = pageWords(o.text, kind === 'error' ? 90 : 40)
      if (text) f.text = text
    }
    if (kind === 'error') {
      const after = pageWords(o.after, 40)
      if (after) f.after = after
      if (after && o.typed === true) f.typed = true
    }
    const page = pageFile(o.page)
    if (page) f.page = page
    if (kind === 'dead' || kind === 'nowhere') {
      const all = spots.get(kind + page) || []
      if (!all.length) spots.set(kind + page, all)
      for (const x of Array.isArray(o.spots) ? o.spots.slice(0, 200) : []) {
        const p = obj(x)
        const selector = pageSelector(p.selector)
        const text = pageWords(p.text, 40) || selector
        const to = kind === 'nowhere' ? pageFile(p.to) : ''
        if (text && !all.some((a) => a.text === text && a.to === (to || undefined) && (to || a.selector === (selector || undefined)))) all.push({ text, ...(selector && selector !== text ? { selector } : {}), ...(to ? { to } : {}) })
      }
      if (typeof o.rest === 'number' && o.rest > 0) f.rest = whole(o.rest, 1, 999)
      if (!all.length) continue
      f.spots = all
    }
    const of = kind === 'paper' ? PAPER.find((x) => x === o.of) : undefined
    if (kind === 'paper') {
      if (!of) continue
      const all = spots.get(of) || []
      if (!all.length) spots.set(of, all)
      for (const x of Array.isArray(o.spots) ? o.spots.slice(0, 200) : []) {
        const p = obj(x), at = pageWords(p.at, 60)
        if (at) all.push({ text: pageWords(p.text, 60), at })
      }
      if (typeof o.rest === 'number' && o.rest > 0) f.rest = whole(o.rest, 1, 999)
      if (!all.length) continue
      f.of = of
      f.spots = all
    }
    if (kind === 'silent' || kind === 'keys' || kind === 'breaks') {
      f.text = pageWords(o.text, 60)
      if (!f.text) continue
      const selector = pageSelector(o.selector)
      if (selector) f.selector = selector
    }
    if (kind === 'breaks') {
      const how = (['wide', 'empty', 'gone', 'unseen'] as const).find((h) => h === o.how)
      if (!how) continue
      f.how = how
      const over = how === 'wide' ? whole(o.over, 1, 99_999) : undefined
      if (over) f.over = over
      if (o.at === 'desk' || o.at === 'phone') f.at = o.at
    }
    // The same message from the same place, or one page that is blank twice, is one finding.
    const key = page + '|' + (kind === 'error' ? `${kind}|${f.file || ''}|${f.line || ''}|${f.text || ''}` : kind === 'missing' ? `${kind}|${f.file}` : kind === 'overlap' ? `${kind}|${f.text}|${f.on}` : /^(silent|keys|breaks)$/.test(kind) ? `${kind}|${f.text}` : /^(dead|nowhere)$/.test(kind) ? kind : of ? `paper|${of}` : `${kind}|${f.at || ''}`)
    if (!out.has(key)) out.set(key, f)
  }
  for (const f of out.values()) if (f.spots) {
    const most = f.kind === 'paper' ? 4 : SPOTS
    const more = Math.max(0, f.spots.length - most) + (f.rest || 0)
    f.spots = f.spots.slice(0, most)
    if (more > 0) f.rest = more
    else delete f.rest
  }
  return [...out.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || PAPER.indexOf(a.of!) - PAPER.indexOf(b.of!)).slice(0, FINDINGS)
}

const and = (a: string[]): string => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || '')
const spotWords = (s: Spot): string => (s.selector ? `"${s.text}" (${s.selector})` : `"${s.text}"`)
/** For an agent, for the person's list, and in the line on a card: one, more. */
const PAPER_SAID: Record<PaperFault, [string, string, string, string]> = {
  formula: ['a formula ends in an error', 'A formula ends in an error', 'error in a formula', 'errors in formulas'],
  placeholder: ['left over and never filled in', 'Left over, never filled in', 'placeholder left over', 'placeholders left over'],
  outside: ['it reaches past the edge of the page', 'Reaches past the edge of the page', 'thing off the page', 'things off the page'],
  overlap: ['one thing lies on another', 'One thing lies on another', 'thing lying on another', 'things lying on others'],
  cut: ['the words do not fit their box', 'Words do not fit their box', 'text too long for its box', 'texts too long for their box'],
  picture: ['a picture is not in the file', 'A picture is missing', 'missing picture', 'missing pictures'],
  chart: ['a chart has no figures to draw', 'A chart without figures', 'empty chart', 'empty charts'],
  emptypage: ['there is nothing on it', 'Nothing on it', 'empty page', 'empty pages'],
  narrow: ['the column is too narrow for its numbers, so #### stands there', 'A column is too narrow for its numbers', 'column too narrow', 'columns too narrow'],
  textnumber: ['numbers are kept as text, so nothing adds them up', 'Numbers are kept as text', 'column of numbers kept as text', 'columns of numbers kept as text'],
  pale: ['the words can hardly be told from what is behind them', 'Words can hardly be read', 'text too pale', 'texts too pale'],
  tiny: ['the print is too small to read', 'Print is too small to read', 'text too small', 'texts too small'],
  heading: ['headings are only bold text and no heading style', 'Headings are only bold text', 'plain bold for headings', 'plain bold for headings'],
}

/** Buttons and links by name, and how many more. */
const named = (f: Finding, all: Spot[], words: (s: Spot) => string, rest = f.rest || 0): string => and([...all.map(words), ...(rest ? [`${rest} more`] : [])])

/** One finding in a few words, for an agent. */
export function findingWords(f: Finding): string {
  if (f.page) return `on ${f.page}: ${findingWords({ ...f, page: undefined })}`
  if (f.kind === 'error') return `script error${f.file ? ` in ${f.file}${f.line ? `:${f.line}` : ''}` : ''}${f.text ? ` ("${f.text}")` : ''}${f.after ? ` when "${f.after}" is ${f.typed ? 'used' : 'pressed'}` : ''}`
  if (f.kind === 'paper') return `${PAPER_SAID[f.of!][0]}: ${named(f, f.spots || [], (s) => `${s.at}${s.text ? ` ("${s.text}")` : ''}`)}`
  if (f.kind === 'dead') return `nothing at all happens with ${named(f, f.spots || [], spotWords)}`
  if (f.kind === 'nowhere') {
    const lost = (f.spots || []).filter((s) => s.to), idle = (f.spots || []).filter((s) => !s.to)
    return [
      idle.length || !lost.length ? `${named(f, idle, spotWords)} ${idle.length + (f.rest || 0) > 1 ? 'lead' : 'leads'} nowhere` : '',
      lost.length ? `${named(f, lost, (s) => `"${s.text}" leads to ${s.to}`, idle.length ? 0 : f.rest)}, which ${lost.length > 1 ? 'are' : 'is'} not there` : '',
    ].filter(Boolean).join('; ')
  }
  if (f.kind === 'silent') return `the form with "${f.text}" gives no answer when it is filled in and sent`
  if (f.kind === 'keys') return `it says it is used with ${f.text}, and nothing listens to ${/ and |keys/.test(f.text || '') ? 'them' : 'it'}`
  if (f.kind === 'breaks') {
    const by = `after a press on "${f.text}"${f.at === 'phone' ? ' on a phone' : ''}`
    return f.how === 'empty' ? `${by} there is nothing left to see` : f.how === 'gone' ? `${by} most of the page is pushed out of sight`
      : f.how === 'unseen' ? `${by} what it opens${f.selector ? ` (${f.selector})` : ''} is not to be seen` : `${by} it is ${f.over} px too wide${f.selector ? ` because of ${f.selector}` : ''}`
  }
  if (f.kind === 'missing') return `it asks for ${f.file}, which is not there`
  if (f.kind === 'blank') return 'there is nothing to see on it'
  if (f.kind === 'viewport') return 'it has no viewport line (meta name="viewport" content="width=device-width, initial-scale=1"), so a phone shows it tiny'
  if (f.kind === 'overlap') return `text lies on other text${f.at === 'phone' ? ' on a phone' : ''}: "${f.text}" on "${f.on}"`
  return `${f.at === 'desk' ? 'at 1280 px' : 'on a phone'} it is ${f.over} px too wide${f.selector ? ` because of ${f.selector}${f.text ? ` ("${f.text}")` : ''}` : ''}`
}

const same = (a: Finding[], b: Finding[] | undefined): boolean => !!b && a.length === b.length && a.every((f, i) => f.kind === b[i].kind && f.file === b[i].file && f.text === b[i].text && f.selector === b[i].selector && f.over === b[i].over && f.of === b[i].of && f.spots?.length === b[i].spots?.length && !!f.spots?.every((s, k) => s.text === b[i].spots![k].text && s.at === b[i].spots![k].at) === !!f.spots)

/**
 * What show_result adds for the agent. Empty when the look was not ready in time, or could not be sure.
 * `tried`: how many of its buttons, links and boxes were tried, where all of them answer.
 * `before`: what was found in the version before, so an agent that cannot fix something is not sent round for ever.
 */
export function lookAnswer(found: Finding[] | undefined, before?: Finding[], tried = 0, paper = false): string {
  if (!found) return ''
  if (!found.length && paper) return 'Read through: nothing is left over, off the page, unreadable or in error.'
  if (!found.length) return `It opens without errors and fits a phone.${tried > 1 ? ` Its ${tried} buttons, links and boxes were tried, and each does something.` : ''}`
  const { desktop, phone } = LOOK_SIZES
  const list = found.map(findingWords).join('; ')
  const quoted = found.some((f) => f.text || f.spots?.some((s) => s.text)) ? " What stands in quotes is the page's own text." : ''
  const end = same(found, before)
    ? `That is the same as last time: if you cannot fix ${found.length > 1 ? 'them' : 'it'}, say so in your reply instead of showing it again.`
    : `Fix ${found.length > 1 ? 'these' : 'this'}, then show it again.`
  if (paper) return `Read through: ${list}. ${end}${quoted ? ' What stands in quotes is from the document.' : ''}`
  return `Opened it at ${desktop.width} and ${phone.width} px${found.some((f) => PRESSED.has(f.kind) || f.after) ? ' and tried its buttons' : ''}: ${list}. ${end}${quoted}`
}

/** The line on the card. */
export function lookLine(found: Finding[], paper = false): string {
  if (!found.length) return paper ? 'Read through, nothing amiss' : 'Opens cleanly, fits a phone'
  const n = (k: FindingKind): number => found.filter((f) => f.kind === k).length
  const errors = n('error')
  const missing = n('missing')
  const many = (k: FindingKind, one: string, more = `${one}s`): string => {
    const c = found.reduce((s, x) => s + (x.kind === k ? (x.spots?.length || 1) + (x.rest || 0) : 0), 0)
    return c ? `${c} ${c > 1 ? more : one}` : ''
  }
  const said = [
    errors ? `${errors} script ${errors > 1 ? 'errors' : 'error'}` : '',
    missing ? `${missing} missing ${missing > 1 ? 'files' : 'file'}` : '',
    n('blank') ? 'nothing to see' : '',
    n('keys') ? 'keys that do nothing' : '',
    many('dead', 'dead button'),
    n('silent') ? 'a form without an answer' : '',
    n('breaks') ? 'a press spoils it' : '',
    many('nowhere', 'link to nowhere', 'links to nowhere'),
    n('overlap') ? 'text on text' : '',
    n('viewport') ? 'tiny on a phone' : '',
    n('wide') ? 'too wide on a phone' : '',
    ...found.filter((f) => f.kind === 'paper').map((f) => { const c = (f.spots?.length || 1) + (f.rest || 0); return `${c} ${PAPER_SAID[f.of!][c > 1 ? 3 : 2]}` }),
  ].filter(Boolean)
  // More than two kinds do not fit a card: the worst, and how much else there is.
  const line = said.length > 2 ? `${said[0]} and ${found.length - (errors || missing || 1)} more` : said.join(', ')
  return line[0].toUpperCase() + line.slice(1)
}

/** One finding for the list a person opens: what it is, and where. */
export function findingRow(f: Finding): { what: string; where: string; said?: string } {
  if (f.page) {
    const row = findingRow({ ...f, page: undefined })
    return { ...row, where: `${row.where}, on ${f.page}` }
  }
  const names = (all: Spot[] = [], rest = f.rest || 0): string => and([...all.map((s) => `“${s.text}”${s.to ? `, to ${s.to}` : ''}`), ...(rest ? [`${rest} more`] : [])])
  if (f.kind === 'error' && f.after) return { what: `An error when “${f.after}” is ${f.typed ? 'used' : 'pressed'}`, where: f.file ? `${f.file}${f.line ? `, line ${f.line}` : ''}` : 'In the page', ...(f.text ? { said: f.text } : {}) }
  if (f.kind === 'paper') {
    const first = f.spots?.find((s) => s.text)?.text
    return { what: PAPER_SAID[f.of!][1], where: and([...new Set((f.spots || []).map((s) => s.at!)), ...(f.rest ? [`${f.rest} more`] : [])]).replace(/^./, (c) => c.toUpperCase()), ...(first ? { said: first } : {}) }
  }
  if (f.kind === 'dead') return { what: 'Nothing happens when pressed', where: names(f.spots) }
  if (f.kind === 'nowhere') {
    return { what: (f.spots?.length || 0) + (f.rest || 0) > 1 ? 'Links that lead nowhere' : 'A link that leads nowhere', where: names(f.spots) }
  }
  if (f.kind === 'silent') return { what: 'A form gives no answer', where: `Filled in and sent with “${f.text}”` }
  if (f.kind === 'keys') return { what: 'Its keys do nothing', where: `It says it is used with ${f.text}` }
  if (f.kind === 'breaks') return { what: f.how === 'empty' ? 'A press leaves nothing to see' : f.how === 'gone' ? 'A press pushes the page out of sight' : f.how === 'unseen' ? 'A press opens something nobody can see' : `A press makes it ${f.over} px too wide`, where: `“${f.text}”${f.at === 'phone' ? ', on a phone' : ''}` }
  if (f.kind === 'error') return { what: 'Script error', where: f.file ? `${f.file}${f.line ? `, line ${f.line}` : ''}` : 'In the page', ...(f.text ? { said: f.text } : {}) }
  if (f.kind === 'missing') return { what: 'A file is missing', where: f.file || '' }
  if (f.kind === 'blank') return { what: 'Nothing to see', where: 'The page stays empty' }
  if (f.kind === 'viewport') return { what: 'Shows tiny on a phone', where: 'The page does not say that it fits small screens' }
  if (f.kind === 'overlap') return { what: 'Text lies on other text', where: f.at === 'phone' ? 'On a phone' : 'On the page', said: `${f.text} / ${f.on}` }
  return { what: `${f.over} px too wide${f.at === 'desk' ? '' : ' on a phone'}`, where: f.selector || 'Somewhere on the page', ...(f.text ? { said: f.text } : {}) }
}

/** The request the person can send. It is only put in the message box. */
export function fixRequest(title: string, where: string | undefined, found: Finding[]): string {
  const name = `“${title}”${where ? ` (${where})` : ''}`
  const tail = found.every((f) => f.kind === 'paper') ? 'Then show it again.' : 'Then open it again at desktop and phone width.'
  if (found.length === 1) return `Please fix this in ${name}: ${findingWords(found[0])}. ${tail}`
  return `Please fix these in ${name}:\n${found.map((f) => `- ${findingWords(f)}`).join('\n')}\n${tail}`
}
