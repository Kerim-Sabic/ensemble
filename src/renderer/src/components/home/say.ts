// The one sentence that matters most right now (9.0): the start page says it above the message box, and Mission
// control as its headline. Sums only, so every mix can be checked without a window (scripts/checks/home90.ts).
import { needCount, needWords, wantDetail, wantSentence, type Want } from '../../lib/travel'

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

/** The chats that are said as needing the person and not as at work too. Finished changes to review hold nobody up: the work beside them goes on, and is still shown. */
export const heldUp = (needs: Want[]): Set<string> => new Set(needs.flatMap((w) => (w.kind === 'chat' && w.why !== 'review' ? [w.chatId] : [])))

const greeting = (hour: number): string => (hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening')

export function sayNow(m: Moment): Said {
  const name = (id: string): string => shortName(m.title(id))
  const about = (w: Want): string => wantSentence(w, w.kind === 'chat' ? name(w.chatId) : '')
  const held = heldUp(m.needs)
  const on = m.working.filter((id) => !held.has(id))
  const work = on.length === 1 ? `“${name(on[0])}” is at work` : `${on.length} chats are at work`
  const read = m.ready.length === 1 ? about(m.ready[0]) : `${m.ready.length} replies are ready to read`
  const also = [...(m.ready.length ? [read] : []), ...(on.length ? [work] : [])]
  const line = (parts: string[]): string => parts.map((p) => `${p}.`).join(' ')

  const n = needCount(m.needs)
  if (n) {
    const first = m.needs[0]
    const one = m.needs.length === 1 && n === 1
    // The one chat the title names, with changes to review and still at it.
    if (one && first.kind === 'chat' && on.length === 1 && on[0] === first.chatId) also.splice(0, also.length, 'It is still at work', ...also.slice(0, -1))
    return { kind: 'needs', title: one ? about(first) : needWords(n), sub: line(one ? also : [`First: ${about(first)}`, ...(on.length ? [work] : [])]), act: { label: wantDetail(first).action, want: first } }
  }
  if (m.ready.length) return { kind: 'ready', title: read, sub: line([...(m.ready.length > 1 ? [`First: ${about(m.ready[0])}`] : []), ...(on.length ? [work] : [])]) || 'Nothing needs you.', act: { label: 'Read it', want: m.ready[0] } }
  if (on.length) return { kind: 'work', title: work, sub: 'Nothing needs you.', act: { label: 'Watch', watch: on[0] } }
  return { kind: 'quiet', title: greeting(m.hour), sub: line(['Nothing needs you', ...(m.last ? [`You were last in “${name(m.last)}”`] : [])]), ...(m.last ? { act: { label: 'Go back to it', open: m.last } } : {}) }
}
