// What one usually does with something just pasted, offered as one quiet chip. Read here from the words alone.

export type PasteKind = 'file' | 'error' | 'link'
export interface PasteOffer { kind: PasteKind; text: string }

export const PASTE_LONG = 2500
const PASTE_LINES = 40
/** An error too long to read in the box goes along as a file. */
export const ERROR_FILE = 4000

const LINK = /^https?:\/\/[^\s<>"']+$/i
const ERROR = /(?:^|\n)\s*(?:Traceback \(most recent call last\)|(?:Uncaught |Unhandled )?(?:[A-Z]\w*)?(?:Error|Exception)\b[^\n]{0,20}:|npm ERR!|panic: |fatal: |error(?:\[E\d+\]| TS\d+)?: |FAIL(?:ED)?\b|\s*at .+\(?.+:\d+:\d+\)?)|\berror TS\d+:|\bexit(?:ed with)? (?:code|status) [1-9]/

/** `box`: what the whole box holds after the paste. An error or a link is offered something only when it stands alone. */
export function pasteOffer(pasted: string, box: string): PasteOffer | null {
  const text = pasted.trim()
  if (!text) return null
  const alone = box.trim() === text
  if (alone && text.length < 2000 && LINK.test(text)) return { kind: 'link', text }
  if (alone && text.length >= 20 && ERROR.test(text.slice(0, 20_000))) return { kind: 'error', text }
  if (text.length >= PASTE_LONG || (text.length > 400 && text.split('\n').length >= PASTE_LINES)) return { kind: 'file', text }
  return null
}

/** Whether the offer still fits what is in the box: any word added to a link or an error is an answer to it. */
export const stillFits = (o: PasteOffer, box: string): boolean => (o.kind === 'file' ? box.includes(o.text) : box.trim() === o.text)

export const PASTE_LABEL: Record<PasteKind, string> = { file: 'Attach as a file', error: 'Fix this error', link: 'Read this page' }

/** The message once an error or a link is taken up. The words can still be changed: nothing is sent. */
export function pasteWords(o: PasteOffer): string {
  if (o.kind === 'link') return `Read this page and tell me what matters in it: ${o.text}`
  const fence = '`'.repeat(Math.max(3, ...(o.text.match(/`+/g) || []).map((t) => t.length + 1)))
  return `Find out what causes this error and fix it:\n\n${fence}\n${o.text}\n${fence}\n`
}
export const ERROR_IN_FILE = 'Find out what causes the error in the attached file and fix it.'
