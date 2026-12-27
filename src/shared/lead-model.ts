// Which model the lead starts a chat on when the person left that to the app (10.0). A plain request, one the
// mid-sized model did as well as the strong one for a blind judge, starts there: a letter, figures from a table, a
// failing test, a change its tests show, a question. Looks, whole things to be made, a cause to be found and repaired
// without a test, and anything costly start on the strong one.
// The other way there is only up: at the first sign that it is more than that, the chat goes on with the strong
// model and stays there, because every change of model writes the whole conversation anew.
import type { Chat } from './types'
import { CORRECTION } from './skills'
import { taskProfile, type TaskProfile } from './taskfit'

/** Where a chat's lead started and whether it stepped up since. Absent: the account's usual model. */
export interface LeadStart {
  on: 'mid' | 'up'
  /** What it reads as, or why it stepped up, in plain words. */
  why: string
  /** The step up came from the work itself: a check that failed, a circle, the person's "that's wrong". */
  fell?: true
}

/** A letter about a broken heating is a letter, whatever its words sound like. */
const PROSE = /^(?:(?:please|hi|hey|hello|can you|could you|would you|help me|i need you to|i(?:'d| would) like you to|molim te|bitte)[,!]?\s+)*(?:write|draft|reword|rephrase|shorten|proofread|translate|summari[sz]e|napi[sš]i|prevedi|sa[zž]mi|schreib\w*|übersetz\w*)\b[^.\n]{0,60}\b(?:letter|e-?mail|message|reply|answer|note|text|paragraph|invitation|speech|toast|summary|post|caption|pismo|mail|poruk\w+|odgovor|brief|nachricht)\b/i
const CODE = /```|\b(?:function|class|component|endpoint|api|script|module|repo(?:sitory)?|commit|pull request|readme|changelog|documentation)\b/i
/** The cause is not known yet: finding it is the hard part, unless a test says when it is found. */
const CAUSE = /\b(?:why|how come|cause|reason|za[sš]to|warum|weshalb)\b/i
/** A mistake here costs a right or somebody's health. */
const GRAVE = /\b(?:contracts?|legal(?:ly)?|lawsuit|court|medical|medicines?|dosage|diagnosis|ugovor\w*|tu[zž]b\w*|lijek\w*|vertr[aä]g\w*|klage)\b/i
/** "That's wrong" in German, beside what CORRECTION knows. */
const WRONG = /^\s*(?:nein\b|falsch\b|(?:das|es) (?:stimmt|passt) (?:so )?nicht|(?:das|es) ist (?:falsch|nicht richtig)|noch immer falsch|immer noch (?:falsch|kaputt))/i
const words = (t: string): number => t.trim().split(/\s+/).filter(Boolean).length

const more = (text: string, p: TaskProfile): boolean =>
  p.hard || (p.risky && !p.noEdit) || GRAVE.test(text) || !!p.visual || !!p.film || p.size === 'large' || (p.parts > 1 && !p.coupled) || words(text) > 160

/** What a first message is, in a few words, when the mid-sized model is enough for it; null when it is not, or not known. */
export function easyStart(text: string, p: TaskProfile = taskProfile(text)): string | null {
  if (more(text, p)) return null
  if (PROSE.test(text) && !CODE.test(text)) return 'a text to write'
  if (p.kind === 'writing') return CODE.test(text) ? null : 'a text to write'
  if (p.kind === 'analysis') return 'figures to work out'
  if (p.kind === 'bug' || p.kind === 'question') {
    if (p.objective) return p.size === 'small' ? 'a fault a test shows' : null
    // Nothing is to be changed yet: what it finds is read by the person first.
    if (p.kind === 'question' && p.noEdit) return 'a question, with nothing to be changed'
    return p.kind === 'question' && p.about !== 'bug' && !CAUSE.test(text) ? 'a plain question' : null
  }
  if (p.kind === 'build' && p.coding && p.objective) return 'a change its tests show'
  return null
}

/** Why a later message is more than the chat started with, or null: it stays where it is. */
export function outgrown(text: string, p: TaskProfile = taskProfile(text)): string | null {
  if (CORRECTION.test(text) || WRONG.test(text)) return 'the last answer was not right'
  if (p.kind === 'talk' || p.kind === 'resume') return null
  if (PROSE.test(text) && !CODE.test(text) && !p.risky && !GRAVE.test(text)) return null
  if (more(text, p) || ['design', 'research', 'technical', 'review'].includes(p.kind)) return 'this asks for more than the chat began with'
  if (p.kind === 'build' && p.size !== 'small' && !(p.coding && p.objective)) return 'this asks for more than the chat began with'
  if ((p.kind === 'bug' || p.about === 'bug') && !p.objective && !p.noEdit) return 'a cause has to be found'
  return null
}

/**
 * What goes with the first message of such a chat, once. Its results were right, but a blind judge liked the strong model's
 * better for what they said beside: which of the person's own entries it touches, what looks alike, each way in tried.
 * With the message and not in the briefing: another briefing after a step up would be sent whole.
 */
const CARE = `<way-of-working mode="auto">
Before you answer, look at the result once as the person who asked for it will:
- The answer comes first, in plain words, with the figures that show it. Each thing is said once.
- Say briefly what in their own files or data they would want to know and did not ask: an entry this affects and by how much, two entries that may be the same thing, what speaks against another explanation, what is not certain or not committed. Only what you have seen there.
- What you changed is tried in every way it can be used, with a test for each where the project has tests.
If something is theirs to decide, end with it.
</way-of-working>

`
export const careNote = (on: LeadStart | undefined): string => (on?.on === 'mid' && on.why !== 'a plain question' ? CARE : '')

/** How many of the latest chats that started lower are looked at, and how many may have fallen short. */
const LAST = 20, ENOUGH = 5, SHARE = 0.3
/** Chats started lower keep falling short on this computer: they start on the usual model again until older ones have gone out of view. */
export function startsPay(chats: Iterable<Pick<Chat, 'leadOn' | 'createdAt'>>): boolean {
  const last = [...chats].filter((c) => c.leadOn).sort((a, b) => b.createdAt - a.createdAt).slice(0, LAST)
  const fell = last.filter((c) => c.leadOn!.fell).length
  return fell < ENOUGH || fell / last.length <= SHARE
}
