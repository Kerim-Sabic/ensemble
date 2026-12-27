// Moving between chats from the keyboard. Pure sums over what the window already holds, so they can be checked
// without a window: the order the sidebar draws the chats in, the next or previous one, and "what needs me".
import type { AgentState, Chat, Folder } from '@shared/types'
import { reviewsDue, reviewWords } from '@shared/work-copies'
import type { InboxItem } from '@shared/watches'
import { waitingIn, type OutboxView } from '@shared/outbox'
import type { View } from '@/store'

/**
 * The chats in the order the sidebar shows them: pinned first, then each folder's chats in the folders' order,
 * then the rest. (A folder that is folded shut still counts: the keys should not skip a chat because its folder is closed.)
 */
export function chatOrder(chats: Chat[], folders: Folder[]): string[] {
  const known = new Set(folders.map((f) => f.id))
  const pinned: string[] = []
  const loose: string[] = []
  const filed = new Map<string, string[]>()
  for (const c of chats) {
    if (c.pinned) pinned.push(c.id)
    else if (c.folderId && known.has(c.folderId)) filed.set(c.folderId, [...(filed.get(c.folderId) || []), c.id])
    else loose.push(c.id)
  }
  return [...pinned, ...folders.flatMap((f) => filed.get(f.id) || []), ...loose]
}

/** The chat one step on (1) or back (-1) from the open one, wrapping round. With none open, the first or the last. */
export function stepChat(order: string[], chatId: string | null, dir: 1 | -1): string | null {
  if (!order.length) return null
  const at = chatId ? order.indexOf(chatId) : -1
  if (at < 0) return dir === 1 ? order[0] : order[order.length - 1]
  return order[(at + dir + order.length) % order.length]
}

/**
 * Why the user is wanted somewhere, most pressing first:
 * 'ok' a teammate waits for an OK or an answer · 'asked' the Inbox holds a question tied to this chat ·
 * 'goal' the chat's goal stopped and asks for a decision · 'resume' work was cut short and waits for Continue ·
 * 'failed' the lead's last reply ended with a problem not yet seen · 'review' finished changes wait to be merged or
 * thrown away, in a chat where the work has ended · 'reply' the lead replied while the user was elsewhere.
 */
export type WantWhy = 'ok' | 'asked' | 'goal' | 'resume' | 'failed' | 'review' | 'reply'

/** Somewhere the user is wanted. Every field comes from what the window already holds; nothing is guessed. */
export type Want =
  | {
      kind: 'chat'
      chatId: string
      accountId?: string
      why: WantWhy
      /** The exact row to show, when it is known (the question a teammate is waiting on). */
      itemId?: string
      /** What is asked, in the app's own words (the waiting teammate's activity line). */
      text?: string
      /** When it happened, only where that is recorded (an interruption, the chat's last change). */
      at?: number
      /** Other teammates in the same chat who also wait for an OK, or how many changes wait for a review. */
      more?: number
    }
  | {
      kind: 'inbox'
      count?: number
      /** Not a question of the Inbox: what waits in the tray to go out (src/shared/outbox.ts), and the first of it in words. */
      of?: 'out'
      text?: string
    }

export interface WantInput {
  order: string[]
  agents: Record<string, Pick<AgentState, 'chatId' | 'accountId' | 'phase'> & Partial<Pick<AgentState, 'activity' | 'pendingItemId'>>>
  inbox: InboxItem[] | null
  /** Chats whose lead has replied while the user was elsewhere. */
  unread: Set<string>
  /** The chats themselves, for a goal that needs a decision and work that was cut short. Optional: without them only agents, the Inbox and replies count. */
  chats?: Pick<Chat, 'id' | 'goal' | 'recovery' | 'updatedAt' | 'toReview' | 'standing'>[]
  /** Who leads each chat, so a failed reply and a stopped goal open on the lead. */
  leads?: Record<string, string | undefined>
  /** What waits in the tray to go out, and the first of it in words. */
  out?: { n: number; text: string }
  now?: number
}

const ORDER: WantWhy[] = ['ok', 'asked', 'goal', 'resume', 'failed', 'review', 'reply']

/** The chats somebody is at work in, whoever it is. An agent that waits for an answer is not at work: it is asked about by itself. */
export function atWorkIn(agents: WantInput['agents']): Set<string> {
  const on = new Set<string>()
  for (const a of Object.values(agents)) if (a.phase !== 'idle' && a.phase !== 'error' && a.phase !== 'waiting') on.add(a.chatId)
  return on
}

/**
 * Everywhere the user is wanted, most pressing first: a teammate waiting for an OK, what the Inbox holds for a chat,
 * a goal that stopped to ask, then (the Inbox's other questions), work cut short, a failed reply, finished changes to
 * look at, and a reply not yet seen. One entry per chat, for its most pressing reason. While a chat's team is still at
 * work its changes are half of something: they are asked about when the work has ended.
 */
export function wants(i: WantInput): Want[] {
  const now = i.now ?? Date.now()
  const positions = new Map(i.order.map((id, index) => [id, index]))
  const rank = (id: string): number => positions.get(id) ?? i.order.length
  const known = i.chats && new Set(i.chats.map((c) => c.id))
  const byChat = new Map<string, Extract<Want, { kind: 'chat' }>>()
  const add = (w: Extract<Want, { kind: 'chat' }>): void => {
    const had = byChat.get(w.chatId)
    if (!had || ORDER.indexOf(w.why) < ORDER.indexOf(had.why)) byChat.set(w.chatId, w)
  }
  const waiting = Object.values(i.agents)
    .filter((a) => a.phase === 'waiting' && (!known || known.has(a.chatId)))
    .sort((a, b) => rank(a.chatId) - rank(b.chatId))
  const waitingIn = new Map<string, number>()
  for (const a of waiting) waitingIn.set(a.chatId, (waitingIn.get(a.chatId) || 0) + 1)
  for (const a of waiting) {
    if (byChat.get(a.chatId)?.why === 'ok') continue
    const more = (waitingIn.get(a.chatId) || 1) - 1
    add({ kind: 'chat', chatId: a.chatId, accountId: a.accountId, why: 'ok', ...(a.pendingItemId ? { itemId: a.pendingItemId } : {}), ...(a.activity ? { text: a.activity } : {}), ...(more ? { more } : {}) })
  }
  const open = (i.inbox || []).filter((x) => !x.done && x.kind === 'needs-you' && !(x.approval?.expiresAt && x.approval.expiresAt <= now))
  // The soonest to lapse first, as the Inbox lists them.
  open.sort((a, b) => (a.approval?.expiresAt ?? Infinity) - (b.approval?.expiresAt ?? Infinity) || b.at - a.at)
  let loose = 0
  for (const x of open) {
    const chatId = x.approval?.chatId || x.chatId
    if (chatId && (!known || known.has(chatId))) add({ kind: 'chat', chatId, why: 'asked', text: x.title })
    else loose++
  }
  const atWork = atWorkIn(i.agents)
  for (const c of i.chats ?? []) {
    if (c.goal?.status === 'blocked') add({ kind: 'chat', chatId: c.id, accountId: i.leads?.[c.id], why: 'goal', text: c.goal.note || c.goal.text })
    if (c.recovery) add({ kind: 'chat', chatId: c.id, accountId: i.leads?.[c.id], why: 'resume', at: c.recovery.at })
    const due = atWork.has(c.id) ? 0 : reviewsDue(c, now)
    if (due) add({ kind: 'chat', chatId: c.id, accountId: i.leads?.[c.id], why: 'review', at: c.toReview!.at, more: due })
  }
  const updated = new Map(i.chats?.map((c) => [c.id, c.updatedAt]) ?? [])
  // A reply that ended for want of allowance and goes on by itself has not failed, and asks nothing of anybody.
  const goesOn = new Set(i.chats?.filter((c) => c.standing?.wait && c.standing.wait.on !== 'person').map((c) => c.id))
  for (const id of i.unread) {
    if ((known && !known.has(id)) || goesOn.has(id)) continue
    const lead = i.leads?.[id]
    const failed = !!lead && i.agents[`${id}:${lead}`]?.phase === 'error'
    add({ kind: 'chat', chatId: id, ...(lead ? { accountId: lead } : {}), why: failed ? 'failed' : 'reply', ...(updated.has(id) ? { at: updated.get(id) } : {}) })
  }
  const chats = [...byChat.values()].sort((a, b) => ORDER.indexOf(a.why) - ORDER.indexOf(b.why) || rank(a.chatId) - rank(b.chatId))
  // The Inbox's own questions come after the decisions a chat waits on, and before what can wait a moment.
  const split = chats.findIndex((w) => ORDER.indexOf(w.why) > ORDER.indexOf('goal'))
  const head = split < 0 ? chats : chats.slice(0, split)
  const tail = split < 0 ? [] : chats.slice(split)
  return [...head, ...(loose ? [{ kind: 'inbox' as const, count: loose }] : []), ...(i.out?.n ? [{ kind: 'inbox' as const, of: 'out' as const, count: i.out.n, text: i.out.text }] : []), ...tail]
}

/**
 * Whether it needs the person: an OK, a question, a stopped goal, work cut short, a failure, changes to review. A reply
 * nobody has read is news ("ready to read"), it waits for nothing.
 */
export const needsPerson = (w: Want): boolean => w.kind === 'inbox' || w.why !== 'reply'

/**
 * THE number of what needs the person. Home, the sidebar and the page Running all say
 * this one: a chat counts once however much it asks, and each of the Inbox's own questions counts by itself.
 */
export const needCount = (list: Want[]): number => list.reduce((n, w) => n + (!needsPerson(w) ? 0 : w.kind === 'inbox' ? w.count || 1 : 1), 0)

/**
 * The number beside a list of them: the one every place says, or none (0) where one of them stands somewhere else on the
 * page and the list is short of it. "3 need you" in the sidebar over "Needs you 2" would be two answers to one question.
 */
export const listCount = (all: Want[], here: Want[]): number => {
  const n = needCount(all)
  return n > 1 && needCount(here) === n ? n : 0
}

/** What waits in the tray until a person lets it go. */
export const outWords = (n: number): string => (n === 1 ? 'One thing waits to go out' : `${n} things wait to go out`)

/** "1 needs you", "6 need you". */
export const needWords = (n: number): string => `${n} ${n === 1 ? 'needs' : 'need'} you`

/** Move in displayed order, wrapping at the end. From outside the list, start at the first item. */
export function nextWant(list: Want[], here: { chatId: string | null; view: View }): Want | null {
  if (!list.length) return null
  const at = list.findIndex((w) => (w.kind === 'chat' ? w.chatId === here.chatId && !isOtherView(here.view) : !w.of && here.view === 'inbox'))
  if (at === 0 && list.length === 1) return null
  return list[(at + 1) % list.length]
}

/** A view that is not the chat itself: "already here" only holds when the chat is what is on screen. */
const isOtherView = (v: View): boolean => v === 'memory' || v === 'library' || v === 'now' || v === 'inbox' || v === 'away'

/** What a waiting teammate waits for. The engine's own line (session.ts) says which it is. */
const askOf = (text: string | undefined): { kind: 'ok' | 'question' | 'signin'; what: string } => {
  if (/^Waiting for your answer/.test(text || '')) return { kind: 'question', what: '' }
  const site = /^Waiting for you to sign in to (.+)$/.exec(text || '')?.[1]
  if (site) return { kind: 'signin', what: site }
  return { kind: 'ok', what: /^Waiting for you(r|\b)/.test(text || '') ? '' : text || '' }
}

/** What a chat waits for, in the two or three words a row of the sidebar has room for. */
export function wantChip(w: Want): string {
  if (w.kind === 'inbox') return needWords(w.count || 1)
  switch (w.why) {
    case 'ok': {
      const { kind } = askOf(w.text)
      return kind === 'question' ? 'Has a question' : kind === 'signin' ? 'Needs a sign-in' : 'Needs your OK'
    }
    case 'review':
      return `${w.more || 1} to review`
    case 'resume':
      return 'Cut short'
    case 'failed':
      return 'Failed'
    case 'reply':
      return 'New reply'
    default:
      return 'Needs you'
  }
}

/** The same as a sentence about the chat: "“Checkout” has 3 changes to review". */
export function wantSentence(w: Want, title: string): string {
  if (w.kind === 'inbox' && w.of) return outWords(w.count || 1)
  if (w.kind === 'inbox') return (w.count || 1) === 1 ? 'A question waits for you' : `${w.count} questions wait for you`
  const name = `“${title}”`
  switch (w.why) {
    case 'ok': {
      const { kind, what } = askOf(w.text)
      return kind === 'question' ? `${name} has a question` : kind === 'signin' ? `${name} needs you to sign in to ${what}` : `${name} needs your OK`
    }
    case 'review':
      return `${name} has ${reviewWords(w.more || 1)}`
    case 'resume':
      return `${name} was cut short`
    case 'failed':
      return `${name} ran into a problem`
    case 'reply':
      return `${name} is ready to read`
    default:
      return `${name} needs you`
  }
}

export function wantWords(w: Want): string {
  if (w.kind === 'inbox') return w.of ? `${outWords(w.count || 1)}.` : 'Something waits for you on Home.'
  switch (w.why) {
    case 'ok': {
      const { kind } = askOf(w.text)
      return kind === 'question' ? 'A teammate here has a question.' : kind === 'signin' ? 'A teammate here needs you to sign in.' : 'A teammate here needs your OK.'
    }
    case 'asked':
      return 'This chat has a question for you.'
    case 'goal':
      return 'The goal here stopped and needs a decision from you.'
    case 'resume':
      return 'Work here was cut short. Continue picks it up when you are ready.'
    case 'failed':
      return 'The last reply here ended with a problem.'
    case 'review':
      return `This chat has ${reviewWords(w.more || 1)}.`
    default:
      return 'A reply here is ready to read.'
  }
}

/** How a want reads in a list: what it is about, the step it leads to, and how loud it is. `who` names the teammate concerned. */
export function wantDetail(w: Want, who?: string): { reason: string; action: string; tone: 'warn' | 'bad' | 'quiet' } {
  if (w.kind === 'inbox' && w.of) return { reason: w.text || outWords(w.count || 1), action: 'Look', tone: 'warn' }
  if (w.kind === 'inbox') {
    const n = w.count || 1
    return { reason: `${n} ${n === 1 ? 'question' : 'questions'} for you`, action: 'Open', tone: 'warn' }
  }
  const name = who || 'A teammate'
  switch (w.why) {
    case 'ok': {
      const { kind, what } = askOf(w.text)
      const says = kind === 'question' ? `${name} has a question` : kind === 'signin' ? `${name} needs you to sign in to ${what}` : `${name} needs your OK${what ? `: ${what.replace(/^Wants\b/, 'wants')}` : ''}`
      return { reason: `${says}${w.more ? ` · ${w.more} more here` : ''}`, action: kind === 'question' ? 'Answer' : kind === 'signin' ? 'Sign in' : 'Decide', tone: 'warn' }
    }
    case 'asked':
      return { reason: w.text || 'A question for you', action: 'Open', tone: 'warn' }
    case 'goal':
      return { reason: `Goal stopped${w.text ? `: ${w.text}` : ', it needs a decision'}`, action: 'Decide', tone: 'warn' }
    case 'resume':
      return { reason: 'Cut short. Continue picks it up when you choose', action: 'See what stopped', tone: 'warn' }
    case 'failed':
      return { reason: `${name}'s last reply ended with a problem`, action: 'See why', tone: 'bad' }
    case 'review':
      return { reason: reviewWords(w.more || 1), action: 'Review', tone: 'warn' }
    default:
      return { reason: `${name} replied`, action: 'Read', tone: 'quiet' }
  }
}

const SEP = '\u0001'
const ROW = '\u0002'

/**
 * What the attention list depends on, as text that changes only when one of its parts does: who waits and on what,
 * which lead replied or failed unseen, which chats were cut short or have a stopped goal, and whose changes to review
 * have nobody at work beside them. The agents' map changes with
 * every word an agent writes; this does not, so nothing that lists wants redraws while text streams in.
 */
export function wantSignature(
  s: { agents: WantInput['agents']; unread: Record<string, number>; chats: Pick<Chat, 'id' | 'goal' | 'recovery' | 'updatedAt' | 'toReview' | 'standing'>[]; outbox?: OutboxView | null },
  leadOf: (chatId: string) => string | undefined,
): string {
  const out: string[] = []
  for (const st of Object.values(s.agents)) {
    if (st.phase === 'waiting') out.push(['w', st.chatId, st.accountId, st.pendingItemId || '', st.activity || ''].join(SEP))
    else if (st.phase === 'error') out.push(['e', st.chatId, st.accountId].join(SEP))
  }
  const out0 = waitingIn(s.outbox)
  if (out0.length) out.push(['o', out0.length, out0[0].id].join(SEP))
  const atWork = atWorkIn(s.agents)
  for (const c of s.chats) {
    const lead = leadOf(c.id) || ''
    const review = c.toReview && !atWork.has(c.id) ? `${c.toReview.n}:${c.toReview.at}` : ''
    const unseen = lead && (s.unread[`${c.id}:${lead}`] || 0) > 0 ? 1 : 0
    const goal = c.goal?.status === 'blocked' ? c.goal.note || c.goal.text : ''
    if (unseen || goal || c.recovery || review) out.push(['c', c.id, lead, unseen, goal, c.recovery?.at || '', review, c.updatedAt, c.standing?.wait && c.standing.wait.on !== 'person' ? 1 : 0].join(SEP))
  }
  return out.join(ROW)
}
