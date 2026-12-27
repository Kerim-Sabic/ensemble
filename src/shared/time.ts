// One line of time under what a chat made: its moments, how it was at each, and going back to one of them. A moment is
// something a person remembers ("Prices added", "You asked for a darker header"), never a commit or a count of files.
// Built from the copies the app keeps of the chat's folder (src/main/undo/line.ts). Going back is a moment of its own,
// so it can be gone back on like any other.

/**
 * `start`: before the first request there is a copy of. `asked`: a request of the person's, when it was done.
 * `part`: a piece of work within one that somebody finished. `joined`: work from a copy of its own that came in.
 */
export type MomentKind = 'start' | 'asked' | 'part' | 'joined'

export interface Moment {
  id: string
  kind: MomentKind
  at: number
  title: string
  /** Not on the way to how things are now: it was gone back on. It is kept all the same. */
  aside?: true
  /** What this request changed was not kept, and why. It stays as it is, whatever is gone back to. */
  gap?: string
  /** The closing rows of its request, for finding it from an answer. */
  turnIds?: string[]
  /** Two changes in one place were joined on the way: the sentence, and what it is known by (src/shared/joins.ts). */
  both?: { id: string; words: string }
}

export interface Timeline {
  chatId: string
  /** Oldest first. */
  moments: Moment[]
  /** The moment things are at now. Null: there is none yet. */
  here: string | null
  /** The person went back to `here`; before that things were at `from`. */
  back?: { from: string; at: number }
  /** Moments older than this were cleared. `room`: to make room on the disk. */
  thinned?: { at: number; why: 'room' | 'age' }
}

/** Why a file stays as it is now when going back. */
export type StayReason =
  /** It holds something nobody of the team is known to have written: the person's own, or another chat's. */
  | 'yours'
  /** It changed while the team worked and the app cannot tell whose change it is. Taken along only when asked. */
  | 'maybe'
  /** Too large to keep, or it could not be read when its turn came. */
  | 'not-kept'
  /** Its copy was cleared since. */
  | 'cleared'

export interface TimeFile {
  /** Relative to the chat's folder, with forward slashes. */
  path: string
  /** What going back does to it. `remove`: it was not there yet. `add`: it was, and is not now. */
  does: 'change' | 'add' | 'remove'
  stays?: StayReason
}

export interface TimePlan {
  ok: boolean
  error?: string
  id: string
  title: string
  at: number
  files: TimeFile[]
  /** Requests in between whose changes were not kept: what they changed stays. */
  gaps: string[]
  /** What happened since then that no copy of files can take back, in a person's words. */
  outside: string[]
}

export interface TimeResult {
  ok: boolean
  error?: string
  done: string[]
  left: { path: string; why: string }[]
  /** The moment things were at before, to go back on this. */
  from?: string
}

/** The thing as it was: a page opens, anything else is a file to show. */
export interface TimeThing {
  /** It is there and the same now. */
  same?: boolean
  /** It was not there yet. */
  none?: boolean
  /** A page, opened as it was. */
  open?: import('./preview').OpenPreview
  /** A picture, a document or another file: a copy of it as it was. */
  file?: string
}

const names = (list: string[], most = 3): string => {
  const own = [...new Set(list.map((p) => p.split('/').pop() || p))]
  if (own.length > most) return `${own.slice(0, most).join(', ')} and ${own.length - most} more`
  return own.length > 1 ? `${own.slice(0, -1).join(', ')} and ${own.at(-1)}` : own[0] || ''
}
const say = (list: string[], one: string, many: string): string => `${names(list)} ${list.length === 1 ? one : many}`

/** What going back does, one sentence each: what changes, what stays and why, what it cannot take back. */
export function planWords(plan: TimePlan, maybe = false): { does: string; stays: string[]; not: string | null } {
  const goes = plan.files.filter((f) => !f.stays || (maybe && f.stays === 'maybe'))
  const of = (d: TimeFile['does']): string[] => goes.filter((f) => f.does === d).map((f) => f.path)
  const does = [
    of('change').length ? say(of('change'), 'goes back to how it was', 'go back to how they were') : '',
    of('add').length ? say(of('add'), 'comes back', 'come back') : '',
    of('remove').length ? say(of('remove'), 'goes away, because it was not there yet', 'go away, because they were not there yet') : '',
  ].filter(Boolean)
  const why = (r: StayReason): string[] => plan.files.filter((f) => f.stays === r).map((f) => f.path)
  const stays = [
    why('yours').length ? `${say(why('yours'), 'stays as it is now, because it holds', 'stay as they are now, because they hold')} changes the team did not make.` : '',
    why('not-kept').length ? `${say(why('not-kept'), 'stays as it is now. It was', 'stay as they are now. They were')} too large to keep, or in use.` : '',
    why('cleared').length ? `${say(why('cleared'), 'stays as it is now. Its copy was', 'stay as they are now. Their copies were')} cleared to make room.` : '',
    plan.gaps.length ? `What “${plan.gaps[0]}”${plan.gaps.length > 1 ? ` and ${plan.gaps.length - 1} more` : ''} changed was not kept and stays.` : '',
  ].filter(Boolean)
  return {
    does: does.length ? `${does.join('. ')}.` : 'Nothing changes.',
    stays,
    not: plan.outside.length ? `It cannot take back what left this folder: ${plan.outside.join(', ')}.` : null,
  }
}

/** Words that say a thing is to be done, and the ones that say it was. English only: anything else keeps its own words. */
const DONE: Record<string, string> = {
  add: 'added', build: 'built', create: 'made', make: 'made', write: 'written', draft: 'drafted', design: 'designed', draw: 'drawn', fix: 'fixed', repair: 'repaired',
  remove: 'removed', delete: 'removed', rename: 'renamed', update: 'updated', improve: 'improved', test: 'tested', check: 'checked', review: 'reviewed', polish: 'polished', translate: 'translated', implement: 'built',
}

/** "Build the pricing page" → "Pricing page built". What is not that simple stays as it was written. */
export function doneWords(title: string): string {
  const t = title.trim().replace(/[\s.!]+$/, '')
  const m = /^([a-z]+) (?:the |a |an |our |my |your )?([^,;:.()]{2,48})$/i.exec(t)
  const done = m && DONE[m[1].toLowerCase()]
  // Two things, a place or a purpose would need the word in the middle of the sentence.
  if (!done || / (and|or|so|to|that|which|with|for|from|into|in|on|at|of|as|by|until|if|when|like|using|more|less|sure|it|them|this|that) /i.test(` ${m![2]} `)) return t
  return `${m![2][0].toUpperCase()}${m![2].slice(1)} ${done}`
}

/** The words an agent hears before its next message, so its picture of the files is not stale. */
export function wentBackNote(title: string, files: string[]): string {
  const list = files.slice(0, 40).join(', ') + (files.length > 40 ? ` and ${files.length - 40} more` : '')
  const said = title ? `an earlier moment, "${title.length > 120 ? `${title.slice(0, 119).trimEnd()}…` : title}"` : 'an earlier moment'
  return `(From Ensemble, not from the person.) The person went back to ${said}. These files are as they were then: ${list}. Go on from there, and read a file again before you edit it.`
}

/** The moment before a request, on the way to it. */
export function momentBefore(line: Timeline, requestId: string): string | null {
  const i = line.moments.findIndex((m) => m.id === requestId)
  if (i < 0) return null
  const aside = !!line.moments[i].aside
  for (let k = i - 1; k >= 0; k--) {
    const m = line.moments[k]
    if (m.kind === 'start') return m.id
    if (m.id.startsWith(`${requestId}~`) || (!aside && m.aside)) continue
    return m.id
  }
  return null
}
