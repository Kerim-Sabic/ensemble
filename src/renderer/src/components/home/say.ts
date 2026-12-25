// The one sentence that matters most right now (9.0): the start page says it above the message box, and Mission
// control as its headline. Sums only, so every mix can be checked without a window (scripts/checks/home90.ts).
import { needCount, needWords, wantDetail, wantSentence, type Want } from '../../lib/travel'
import { plain } from '../auto/plain'

export interface Moment {
  /** What needs the person (needs.ts), most pressing first. */
  needs: Want[]
  /** Replies nobody has read, from chats at rest. */
  ready: Want[]
  /** The chats somebody works in. */
  working: string[]
  /** The chat worked in last, for a quiet moment. */
  last?: string
  title(chatId: string): string
  hour: number
}

export interface Said {
  kind: 'needs' | 'ready' | 'work' | 'quiet'
  title: string
  /** One quiet line under it: what else is going on. Empty when there is nothing else. */
  sub: string
  /** The one step it leads to. */
  act?: { label: string; want?: Want; watch?: string; open?: string }
}

/** A chat's name for the middle of a sentence: cut between words, never to a stump. */
export function shortName(title: string, max = 34): string {
  const t = title.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const at = cut.lastIndexOf(' ')
  // Not after "a", "of" or a comma either: those promise a word that is not there.
  return `${(at > max * 0.5 ? cut.slice(0, at) : cut).replace(/(?:[\s,.;:!?…-]+(?:\w{1,2}|and|the|for|with|from|that))*[\s,.;:!?…-]*$/i, '')}…`
}

/** The chats that are said as needing the person, and not as at work too: a chat is said once. */
export const heldUp = (needs: Want[]): Set<string> => new Set(needs.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : [])))

const greeting = (hour: number): string => (hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening')

export function sayNow(m: Moment): Said {
  const name = (id: string): string => shortName(m.title(id))
  const about = (w: Want): string => wantSentence(w, w.kind === 'chat' ? name(w.chatId) : '')
  const held = heldUp(m.needs)
  const on = m.working.filter((id) => !held.has(id))
  const atWork = (n: number): string => (n === 1 ? '1 chat is at work' : `${n} chats are at work`)
  const work = on.length === 1 ? `“${name(on[0])}” is at work` : atWork(on.length)
  const read = m.ready.length === 1 ? about(m.ready[0]) : `${m.ready.length} replies are ready to read`
  // Two things on one line are counted, not named: two names never fit, and both stand below.
  const also = m.ready.length && on.length ? [m.ready.length === 1 ? '1 reply is ready to read' : read, atWork(on.length)] : [...(m.ready.length ? [read] : []), ...(on.length ? [work] : [])]
  const line = (parts: string[]): string => parts.map((p) => `${p}.`).join(' ')

  const n = needCount(m.needs)
  if (n) {
    const first = m.needs[0]
    // Said by its name only when nothing under the box says it: several have their rows there, and an OK or a question its card.
    const one = m.needs.length === 1 && n === 1 && !(first.kind === 'chat' && first.why === 'ok')
    return { kind: 'needs', title: one ? about(first) : needWords(n), sub: line(m.needs.length === 1 ? also : on.length ? [work] : []), act: { label: wantDetail(first).action, want: first } }
  }
  if (m.ready.length) return { kind: 'ready', title: read, sub: line([...(m.ready.length > 1 ? [`First: ${about(m.ready[0])}`] : []), ...(on.length ? [m.ready.length > 1 ? atWork(on.length) : work] : [])]) || 'Nothing needs you.', act: { label: 'Read it', want: m.ready[0] } }
  if (on.length) return { kind: 'work', title: work, sub: 'Nothing needs you.', act: { label: 'Watch', watch: on[0] } }
  return { kind: 'quiet', title: greeting(m.hour), sub: line(['Nothing needs you', ...(m.last ? [`You were last in “${name(m.last)}”`] : [])]), ...(m.last ? { act: { label: 'Go back to it', open: m.last } } : {}) }
}

/** Too short to say anything: "Done.", "All set." */
const says = (t: string): boolean => t.split(/\s+/).length > 2

/**
 * The first real sentence of what somebody wrote, for a small window. Headings, code and tables are passed over, and so
 * is a bare "Done." when something follows. Of a text that is only a list its first point, never the points in a row.
 * `more`: the text is still being written, so its last sentence may not be whole yet and is left out.
 */
export function firstSentence(text: string, more = false, max = 200): string {
  const body = text
    .slice(0, 4000)
    .replace(/^\s*outcome:\s*\w+\s*\.?[ \t]*(\n|$)/i, '')
    .replace(/```[\s\S]*?(```|$)/g, '\n\n')
  const lead: string[] = []
  const prose: string[] = []
  const points: string[] = []
  // Lines of prose that follow one another are one paragraph.
  let run: string[] = []
  const close = (whole: boolean): void => {
    const t = plain(run.join(' '))
    run = []
    if (!t) return
    const parts = t.split(/(?<=[.!?…])\s+(?=[^\p{Ll}])/u)
    if (!whole && !/[.!?…]$/.test(parts[parts.length - 1])) parts.pop()
    // "Here is what I found:" promises what is not shown.
    for (const p of parts) (/:$/.test(p) ? lead : prose).push(p)
  }
  const lines = body.split('\n')
  lines.forEach((l, i) => {
    const last = more && i === lines.length - 1
    const point = /^\s*(?:[-*+]|\d+[.)])\s+(.*)/.exec(l)
    const skip = !l.trim() || /^\s*(\||#{1,6}\s|([-*_]\s*){3,}$)/.test(l) || /^\s*(\*\*|__)[^*_]+\1:?\s*$/.test(l)
    if (!skip && !point) return void run.push(l)
    close(true)
    if (point && !last) points.push(plain(point[1]))
  })
  close(!more)
  const found = prose.find(says) || points.find(says) || lead.find(says)?.replace(/:$/, '.') || prose[0] || points[0] || ''
  return found.length > max ? shortName(found, max) : found
}
