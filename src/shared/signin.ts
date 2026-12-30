// When a stored sign-in ends, and what the person is told about it. Claude ends every sign-in on a fixed date, and
// using it does not move that date (https://code.claude.com/docs/en/authentication, "Check when a stored login ends").
// Claude Code gives the latest possible end; the sign-in can end up to three days before it.

import type { Account, AccountStatus } from './types'

const DAY = 86_400_000
/** How long before the date Claude Code gives a sign-in can already end. */
export const ENDS_EARLY_MS = 3 * DAY
/** How long before the earlier of the two dates the person hears of it. */
export const NOTICE_MS = 10 * DAY

/** The end date from `claude auth status --json`, or null when it holds none that can be read. */
export function endOf(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) return null
  const at = Date.parse(raw)
  return Number.isFinite(at) && at > 0 ? at : null
}

/** 'soon': not over yet. 'any-day': it can end at any moment. 'past': its last day is over, though it was not refused yet. */
export type SignInPhase = 'soon' | 'any-day' | 'past'
export const phaseOf = (endsAt: number, now: number): SignInPhase => (now >= endsAt ? 'past' : now >= endsAt - ENDS_EARLY_MS ? 'any-day' : 'soon')

export interface SignInNews {
  id: string
  /** It is out, or it ends soon. */
  kind: 'ended' | 'ends'
  /** What a "Later" is remembered by: the date it is about. A new date is news again. */
  key: number
  endsAt?: number
  /** What ends is its sign-in for a year: the ordinary one is over by then, or ends before it. */
  year?: boolean
  /** A ChatGPT sign-in that OpenAI did not renew: only signing in again helps, and `endsAt` is when it has run out. */
  again?: boolean
}

/**
 * The sign-ins the person should hear about now: those that ended first, then by date. `seen` holds what they
 * already put off, by account. A sign-in they ended themselves is no news, and neither is an account that is off.
 */
export function signInNews(accounts: Pick<Account, 'id' | 'enabled'>[], statuses: Record<string, AccountStatus | undefined>, seen: Record<string, number> | undefined, now: number): SignInNews[] {
  const out: SignInNews[] = []
  for (const a of accounts) {
    const s = statuses[a.id]
    if (!a.enabled || !s) continue
    if (s.state === 'signed-out' && s.endedAt) out.push({ id: a.id, kind: 'ended', key: s.endedAt })
    else if (s.state === 'ready') {
      // With one for a year at hand, the end of the ordinary one stops nothing: the later of the two counts.
      const year = !!s.year && !s.year.wrong && s.year.endsAt >= (s.endsAt || 0)
      const ends = year ? s.year!.endsAt : s.endsAt
      if (ends && now >= ends - ENDS_EARLY_MS - NOTICE_MS) out.push({ id: a.id, kind: 'ends', key: ends, endsAt: ends, ...(year ? { year } : {}), ...(s.renewedAt !== undefined ? { again: true } : {}) })
    }
  }
  return out
    .filter((n) => seen?.[n.id] !== n.key)
    .sort((x, y) => Number(y.kind === 'ended') - Number(x.kind === 'ended') || x.key - y.key)
}

/** The day of an end that is known roughly: Claude names none for a sign-in for a year, and OpenAI none at all. */
export const aboutDay = (at: number, now: number, long = true): string => day(at, now, long)

/** With its year only where the day alone could be mistaken, and never broken over two lines. */
const day = (at: number, now: number, long = true): string =>
  new Date(at).toLocaleDateString([], { day: 'numeric', month: long ? 'long' : 'short', ...(Math.abs(at - now) < 180 * DAY ? {} : { year: 'numeric' }) }).replace(/ /g, '\u00a0')

/** The first day it can end, for a list or a title: "12 January", or "any day now". */
export const byDay = (endsAt: number, now: number, long = true): string => (phaseOf(endsAt, now) === 'soon' ? day(endsAt - ENDS_EARLY_MS, now, long) : 'any day now')

/** The whole of what is known about the end of a sign-in, in one sentence. */
export function endWords(endsAt: number, now: number): string {
  const phase = phaseOf(endsAt, now)
  if (phase === 'past') return `Claude planned to end this sign-in by ${day(endsAt, now)}. It may stop working at any moment.`
  if (phase === 'any-day') return `Claude ends this sign-in any day now, by ${day(endsAt, now)} at the latest.`
  return `Claude ends this sign-in between ${day(endsAt - ENDS_EARLY_MS, now)} and ${day(endsAt, now)}.`
}

/** A tool or a connector has a sign-in of its own, and says so in much the same words. */
const ofTool = (text: string | undefined): boolean => /\bmcp\b|\bconnector\b/i.test(text || '')

/**
 * Whether a refused reply's words say that the sign-in itself is over. Only a hint: the account is looked at before
 * anything is done about it (accounts.ts, lookAgain).
 */
export const saysEnded = (text: string | undefined): boolean =>
  !ofTool(text) && /\blog-?in (?:has )?(?:reached its time limit|expired)|(?:^|api error.*|authenticat.*)\boauth (?:session|token) (?:has )?(?:expired|revoked)/is.test(text || '')

/** The same for ChatGPT, in the wordings of Codex and of OpenAI's own answers. */
export const isChatgptSignInText = (text: string | undefined): boolean =>
  !ofTool(text) && /\bnot logged in\b|\bcodex login\b|\bstatus:? 401\b|\bsign(?:ing)? in again\b|\blog in again\b|token could not be refreshed|token_(?:revoked|invalidated|expired)|invalidated oauth token|session has ended/i.test(text || '')

/** Whether a failed reply's text is about the sign-in, in every wording Claude Code is known to use. */
export const isSignInText = (text: string | undefined): boolean =>
  saysEnded(text) || /not logged in|please run \/login|authentication|failed to authenticate|sign in again to continue|invalid api key/i.test(text || '')
