// A request to the person (a permission, a question, a sign-in) that Ensemble closed on. The agent that
// asked is gone with the app, so the request can only be shown, never answered: an answer given to it
// would reach nobody, and an old approval must never act. What the person sees and what the agent is
// told when the work goes on both come from here.
import type { AskLeft, Item } from './types'
import { commandOf } from './trace'

export type AskItem = Extract<Item, { kind: 'permission' | 'question' | 'signin' }>

export const isAsk = (i: Item): i is AskItem => i.kind === 'permission' || i.kind === 'question' || i.kind === 'signin'

const SAID_YES = new Set(['allowed', 'always', 'answered', 'done'])
/** Answered with something the agent would now act on. A "no", a skip and a lapse leave nothing to follow up. */
export const saidYes = (i: AskItem): boolean => SAID_YES.has(i.status)

/** A request cut by closing that nobody has picked up or left yet. */
export const isCut = (i: Item): i is AskItem => isAsk(i) && !!i.cut && !i.cut.done

const clip = (s: string, n: number): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one
}

/** What exactly was asked for: the command, the file, the choices. */
export function askDetail(i: AskItem): string {
  if (i.kind === 'signin') return i.why || ''
  if (i.kind === 'question') return i.questions.flatMap((q) => q.options.map((o) => o.label)).join(', ')
  const input = (i.input && typeof i.input === 'object' ? i.input : {}) as Record<string, unknown>
  const cmd = commandOf(i.toolName, i.input) || (typeof input.command === 'string' ? input.command : '')
  return cmd || (typeof input.file_path === 'string' ? input.file_path : '') || i.detail || ''
}

export function askTitle(i: AskItem): string {
  if (i.kind === 'signin') return `Sign in to ${i.site}`
  if (i.kind === 'question') return i.questions.map((q) => q.question).join(' ')
  return i.title
}

const answerOf = (i: AskItem): string | undefined => (i.kind === 'question' && i.answers ? Object.values(i.answers).filter(Boolean).join(', ') || undefined : undefined)

/** One cut request, short enough to stand in the offer to continue. */
export function askLeft(i: AskItem, who: string): AskLeft {
  return { who, itemId: i.id, ask: i.kind, when: i.cut?.when || 'waiting', title: clip(askTitle(i), 160), detail: clip(askDetail(i), 200) || undefined, answer: answerOf(i) && clip(answerOf(i)!, 160) }
}

/**
 * What the agent is told about its own cut requests when the work goes on: what it had asked, that no
 * standing approval came of it, and to ask again. An answer to a question is passed on (it is the
 * person's own words); a yes to an action is not, because nobody knows whether the action ran.
 */
export function askNote(asks: AskItem[]): string {
  if (!asks.length) return ''
  const lines = asks.map((i) => {
    const what = `"${clip(askTitle(i), 300)}"${i.kind === 'permission' && askDetail(i) ? ` (${clip(askDetail(i), 400)})` : ''}`
    if (i.cut?.when !== 'answered') return `- ${what}: not answered. Nothing was approved.`
    if (i.kind === 'question') return `- ${what}: they answered "${clip(answerOf(i) || '', 600)}" just before it closed.`
    if (i.kind === 'signin') return `- ${what}: they said they had signed in just before it closed. Check that the page is signed in.`
    return `- ${what}: they said yes just before it closed. Whether it ran is not known. Check first. That approval is over and does not cover doing it now.`
  })
  return `You had asked the person for something when Ensemble closed, and those requests are closed now:\n${lines.join('\n')}\nAsk again for anything you still need. Never take silence or an old answer as permission.`
}

/** The offer's sentence about who was waiting on the person. */
export function askSummary(asks: AskLeft[], nameOf: (id: string) => string): string {
  const waiting = [...new Set(asks.filter((a) => a.when === 'waiting').map((a) => nameOf(a.who)))]
  if (!waiting.length) return ''
  const list = waiting.length > 2 ? `${waiting.slice(0, 2).join(', ')} and ${waiting.length - 2} more` : waiting.join(' and ')
  const one = asks.filter((a) => a.when === 'waiting').length === 1
  return `${list} ${waiting.length === 1 ? 'was' : 'were'} waiting for you when Ensemble closed. ${one ? 'That request is' : 'Those requests are'} closed and nothing was approved`
}

/** What an app-closed notice says about its button, which a closed one no longer has. */
export const closedNoticeText = (text: string): string =>
  text.replace(/\s*(?:Continue, and the work goes on from the saved conversation\.(?: You are asked again if it is still needed\.)?|Continue to pick up from the saved conversation\.|Check files and any external jobs before you choose Continue\.)/g, '')
