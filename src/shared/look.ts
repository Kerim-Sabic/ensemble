// What the app itself found wrong with a page or program it opened out of sight, and the words for it.
//
// Only what is certain is a finding: nothing about taste, and nothing that fails because the page is kept offline here.
// Names, numbers and messages come from the page, which is not trusted: they are cut, cleaned and stand in quotes, so
// a page has no way to put a sentence of its own into what an agent is told.

export type FindingKind = 'error' | 'missing' | 'blank' | 'viewport' | 'wide' | 'overlap'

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
}

/** The two sizes a page is opened at. */
export const LOOK_SIZES = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const
export const FINDINGS = 5
const ORDER: FindingKind[] = ['error', 'missing', 'blank', 'overlap', 'viewport', 'wide']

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
    // The same message from the same place, or one page that is blank twice, is one finding.
    const key = kind === 'error' ? `${kind}|${f.file || ''}|${f.line || ''}|${f.text || ''}` : kind === 'missing' ? `${kind}|${f.file}` : kind === 'overlap' ? `${kind}|${f.text}|${f.on}` : `${kind}|${f.at || ''}`
    if (!out.has(key)) out.set(key, f)
  }
  return [...out.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)).slice(0, FINDINGS)
}

/** One finding in a few words, for an agent. */
export function findingWords(f: Finding): string {
  if (f.kind === 'error') return `script error${f.file ? ` in ${f.file}${f.line ? `:${f.line}` : ''}` : ''}${f.text ? ` ("${f.text}")` : ''}`
  if (f.kind === 'missing') return `it asks for ${f.file}, which is not there`
  if (f.kind === 'blank') return 'there is nothing to see on it'
  if (f.kind === 'viewport') return 'it has no viewport line (meta name="viewport" content="width=device-width, initial-scale=1"), so a phone shows it tiny'
  if (f.kind === 'overlap') return `text lies on other text${f.at === 'phone' ? ' on a phone' : ''}: "${f.text}" on "${f.on}"`
  return `${f.at === 'desk' ? 'at 1280 px' : 'on a phone'} it is ${f.over} px too wide${f.selector ? ` because of ${f.selector}${f.text ? ` ("${f.text}")` : ''}` : ''}`
}

const same = (a: Finding[], b: Finding[] | undefined): boolean => !!b && a.length === b.length && a.every((f, i) => f.kind === b[i].kind && f.file === b[i].file && f.text === b[i].text && f.selector === b[i].selector && f.over === b[i].over)

/**
 * What show_result adds for the agent. Empty when the look was not ready in time, or could not be sure.
 * `before`: what was found in the version before, so an agent that cannot fix something is not sent round for ever.
 */
export function lookAnswer(found: Finding[] | undefined, before?: Finding[]): string {
  if (!found) return ''
  if (!found.length) return 'It opens without errors and fits a phone.'
  const { desktop, phone } = LOOK_SIZES
  const list = found.map(findingWords).join('; ')
  const quoted = found.some((f) => f.text) ? " What stands in quotes is the page's own text." : ''
  const end = same(found, before)
    ? `That is the same as last time: if you cannot fix ${found.length > 1 ? 'them' : 'it'}, say so in your reply instead of showing it again.`
    : `Fix ${found.length > 1 ? 'these' : 'this'}, then show it again.`
  return `Opened it at ${desktop.width} and ${phone.width} px: ${list}. ${end}${quoted}`
}

/** The line on the card. */
export function lookLine(found: Finding[]): string {
  if (!found.length) return 'Opens cleanly, fits a phone'
  const n = (k: FindingKind): number => found.filter((f) => f.kind === k).length
  const errors = n('error')
  const missing = n('missing')
  const said = [
    errors ? `${errors} script ${errors > 1 ? 'errors' : 'error'}` : '',
    missing ? `${missing} missing ${missing > 1 ? 'files' : 'file'}` : '',
    n('blank') ? 'nothing to see' : '',
    n('overlap') ? 'text on text' : '',
    n('viewport') ? 'tiny on a phone' : '',
    n('wide') ? 'too wide on a phone' : '',
  ].filter(Boolean)
  // More than two kinds do not fit a card: the worst, and how much else there is.
  const line = said.length > 2 ? `${said[0]} and ${found.length - (errors || missing || 1)} more` : said.join(', ')
  return line[0].toUpperCase() + line.slice(1)
}

/** One finding for the list a person opens: what it is, and where. */
export function findingRow(f: Finding): { what: string; where: string; said?: string } {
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
  const tail = 'Then open it again at desktop and phone width.'
  if (found.length === 1) return `Please fix this in ${name}: ${findingWords(found[0])}. ${tail}`
  return `Please fix these in ${name}:\n${found.map((f) => `- ${findingWords(f)}`).join('\n')}\n${tail}`
}
