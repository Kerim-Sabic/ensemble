// What a task says its owner must be able to do, and whether a teammate can, from facts the app already holds.
//
// A need is stated by whoever hands the task out (`needs` on assign_task and spawn_agent). It is never read out of
// the brief's words, and a task that states none is scheduled exactly as before: nothing in this file runs for it.
//
// - original-audio: the model itself receives the sound. A transcript, a waveform or a loudness figure made with
//   local tools is not hearing it (src/shared/media.ts says how a sound reaches each model).
// - exact-revision: the folder the work happens in is checked out at exactly one commit.
// - interactive-window: a window that is running can be looked at and operated on this computer.
//
// The rules, in one place:
// - A fact that is not known does not pass. Nothing is probed, asked for or switched on here to make it pass.
// - An approval counts only for the account, the sign-in and the model it was given for. It is matched against the
//   teammate being weighed, so handing every approval the app knows of to every candidate still lets none of them
//   use another's. A task that changes hands, an agent that moves to another sign-in and a model that is stepped
//   up or down are each weighed again, and start with nothing.
// - Nobody is preferred here. Who is free, and in which order, stays with whoever asks.
import type { SoundRoute } from './media'

export const NEED_KINDS = ['original-audio', 'exact-revision', 'interactive-window'] as const
export type NeedKind = (typeof NEED_KINDS)[number]

/** One thing a task's owner must be able to do. Kept on the task, so it is weighed again whenever its owner or model changes. */
export interface TaskNeed {
  kind: NeedKind
  /** exact-revision: the full id of the commit. Settled when the task is handed out (pinRevision) if it named none. */
  commit?: string
  /** interactive-window: 'page' when a page in the team's browser is enough. Absent: any window on this computer. */
  surface?: 'page'
}

/** An approval of the person's to hear a sound: for one account, on one sign-in, with one model. */
export interface SoundGrantFact {
  accountId: string
  baseId: string
  model: string
}

/**
 * What is known right now about one teammate who might do a task. Every field is a fact the app already holds;
 * one that is left out counts as not known, and what is not known never passes.
 */
export interface SeatFacts {
  /** Who would do the task: an account, or an agent started in the chat. */
  id: string
  name: string
  /** The sign-in it works on: its own id for an account, the account it was started on for an agent. */
  base: string
  /** It works in the chat's folder on this computer. Not the Operator, whose errands run on a computer of its own. */
  local?: boolean
  /** A person is at this chat: it is not a run nobody is watching. */
  attended?: boolean
  /** The chat is set to keep sound and video on this computer. */
  offline?: boolean
  /** The model the task would run on there, once that is settled. */
  model?: string
  /** How a sound reaches that model (soundReach in src/shared/media.ts). */
  sound?: { route?: SoundRoute }
  /** Approvals in force for this task's sound. All of them may be listed: only one for this very seat counts. */
  grants?: SoundGrantFact[]
  /** The folder it would work in: the commit checked out there, and whether anything is uncommitted when that is known. */
  checkout?: { head?: string; dirty?: boolean }
  /**
   * What this computer offers for looking at a window. computer: 'ready' (allowed already), 'ask' (the person is
   * asked at first use), 'off' (switched off, or nothing here can do it). pictures: the model takes them.
   */
  window?: { computer?: 'ready' | 'ask' | 'off'; browser?: boolean; pictures?: boolean }
}

/** Why a need is not met: the teammate cannot, the person has not allowed it, things are not as the task says, or it is not known. */
export type Gap = 'ability' | 'approval' | 'state' | 'unknown'

export interface NeedCheck {
  need: TaskNeed
  ok: boolean
  /** A clause that follows the teammate's name: what it can do, or why it cannot. */
  why: string
  gap?: Gap
  /** Not met, and only the person's approval is missing: the teammate could do it once that is given to it. */
  able?: boolean
  /** Met, with something its owner has to know: what was not checked, or what the person may still refuse. */
  note?: string
}

export interface Fit {
  id: string
  name: string
  ok: boolean
  checks: NeedCheck[]
}

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const short = (commit: string): string => commit.slice(0, 10)

const USAGE =
  'The needs the app can check are: original-audio (the model hears the sound itself), exact-revision (the folder is at exactly one commit; write exact-revision:<full commit id> to name it) and interactive-window (a running window on this computer can be looked at and operated; write interactive-window:page when a page in the team\'s browser is enough). Leave needs out for work anyone can do.'

/** What the `needs` of assign_task and spawn_agent is for, in the words a model reads before it uses it. */
export const NEEDS_HINT =
  'Only when the task depends on it: what whoever does it must be able to do. "original-audio": the model hears the sound itself, not a transcript or a measurement. "exact-revision": the folder is checked out at exactly one commit, the one it is at now, or the one named as "exact-revision:<full commit id>". "interactive-window": a running window on this computer can be looked at and operated ("interactive-window:page" when a page in the browser is enough). The task then goes only to someone the app has checked can do that; it is checked again whenever the task starts, changes hands or changes model; and you are told, with the reason, when nobody can. Naming a need allows nothing: approvals stay with the person and with the account they were given to. Leave it out for ordinary work'

/**
 * Reads `needs` as a tool was given it: a list of words, or one string of them. An unknown need is refused, never
 * dropped, because a need that is quietly ignored is a promise nobody keeps.
 */
export function parseNeeds(input: unknown): { needs: TaskNeed[] } | { error: string } {
  const raw: unknown[] | null = input === undefined || input === null ? [] : Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\s,;]+/) : null
  if (!raw || raw.length > 12) return { error: USAGE }
  const out = new Map<NeedKind, TaskNeed>()
  for (const entry of raw) {
    if (typeof entry !== 'string') return { error: USAGE }
    const text = entry.trim().toLowerCase()
    if (!text) continue
    const cut = text.search(/[:=@]/)
    const kind = cut < 0 ? text : text.slice(0, cut)
    const detail = cut < 0 ? '' : text.slice(cut + 1)
    if (kind === 'original-audio') {
      if (detail) return { error: 'Nothing follows original-audio. Name the sound files in the brief.' }
      out.set(kind, { kind })
    } else if (kind === 'exact-revision') {
      if (detail && !OBJECT_ID.test(detail)) return { error: 'After exact-revision goes the full commit id (40 or 64 hexadecimal characters, as "git rev-parse HEAD" prints it). Leave it out to keep the task to the commit the folder is at now.' }
      const had = out.get(kind)
      if (had?.commit && detail && had.commit !== detail) return { error: 'A task can be kept to one commit only.' }
      out.set(kind, detail || had?.commit ? { kind, commit: detail || had?.commit } : { kind })
    } else if (kind === 'interactive-window') {
      if (detail && detail !== 'page' && detail !== 'app') return { error: 'After interactive-window only ":page" can follow, for a page in the team\'s browser. Without it, any window on this computer is meant.' }
      // Named twice, the wider one stands: any window on this computer.
      const wide = detail !== 'page' || (out.has(kind) && !out.get(kind)!.surface)
      out.set(kind, wide ? { kind } : { kind, surface: 'page' })
    } else {
      return { error: `"${entry.trim().slice(0, 60).replace(/[<>]/g, '')}" is not a need the app can check. ${USAGE}` }
    }
  }
  return { needs: NEED_KINDS.filter((k) => out.has(k)).map((k) => out.get(k)!) }
}

/**
 * Settles which commit an exact-revision need means when the task is handed out: the one it names, or the one the
 * folder is at right then (`head`). A folder whose commit cannot be read settles nothing, and the task is not handed out.
 */
export function pinRevision(needs: TaskNeed[], head: string | undefined): { needs: TaskNeed[] } | { error: string } {
  if (!needs.some((n) => n.kind === 'exact-revision' && !n.commit)) return { needs }
  if (!head || !OBJECT_ID.test(head)) {
    return { error: 'The commit this folder is checked out at could not be read, so the task cannot be kept to it. Name the commit (exact-revision:<full commit id>), or hand the task out without that need and say in the brief what to check.' }
  }
  return { needs: needs.map((n) => (n.kind === 'exact-revision' && !n.commit ? { ...n, commit: head } : n)) }
}

/** Needs as a task keeps them: settled, or still the words a tool was given. */
export type StatedNeeds = readonly (TaskNeed | string)[] | undefined | null

/**
 * A task's needs as they were kept, whichever way that was: the settled form, or the plain words a tool gave.
 * What cannot be read stays in the list as it is and is never met, so a need is not lost by being unreadable.
 */
export function storedNeeds(value: unknown): TaskNeed[] {
  if (!Array.isArray(value)) return []
  return value.map((entry): TaskNeed => {
    if (typeof entry !== 'string') return entry as TaskNeed
    const read = parseNeeds([entry])
    return 'needs' in read && read.needs.length === 1 ? read.needs[0] : ({ kind: entry } as unknown as TaskNeed)
  })
}

/** The same needs as the words a tool takes, one per need: what a request is told apart by, and what a list can show. */
export function needsText(needs: StatedNeeds): string[] {
  return storedNeeds(needs).map((n) => (n?.kind === 'exact-revision' && n.commit ? `${n.kind}:${n.commit}` : n?.kind === 'interactive-window' && n.surface === 'page' ? `${n.kind}:page` : String(n?.kind)))
}

function hears(need: TaskNeed, s: SeatFacts): NeedCheck {
  const no = (gap: Gap, why: string): NeedCheck => ({ need, ok: false, gap, why })
  if (s.offline === true) return no('approval', 'this chat keeps sound on this computer, so none of it goes to a model')
  if (s.offline !== false) return no('unknown', 'it is not known whether this chat keeps sound on this computer')
  if (s.attended === false) return no('approval', 'nobody is at this chat, and sound is not sent in a run nobody is watching')
  if (s.attended !== true) return no('unknown', 'it is not known whether anyone is at this chat')
  const route = s.sound?.route
  if (route === 'local') return no('ability', 'its model does not take sound. Local tools can measure or transcribe a file, which is not hearing it')
  if (route !== 'native' && route !== 'listen') return no('unknown', 'its model has not said whether it takes sound')
  if (!s.model) return no('unknown', 'the model it would run on is not settled, and an approval is for one model')
  const all = s.grants || []
  const mine = all.filter((g) => g.accountId === s.id && g.baseId === s.base)
  if (mine.some((g) => g.model === s.model)) {
    return {
      need,
      ok: true,
      why: `hears the sound itself on ${s.model}, as the person approved for this account`,
      note: route === 'listen' ? 'It hears the sound a window at a time, as the mono copy the app prepares for listening: enough for words, timing and effects, not for stereo placement or the final mix.' : undefined,
    }
  }
  // From here on the model could hear it: what is missing is the person's word, for this seat and this model.
  const could = (why: string): NeedCheck => ({ need, ok: false, gap: 'approval', able: true, why })
  if (mine.length) return could(`the person approved the sound for ${mine[0].model} on this account, not for ${s.model}`)
  if (all.length) return could('the person approved the sound for another account, and an approval does not move with a task')
  return could('its model takes sound, but the person has not approved this sound for it')
}

function atRevision(need: TaskNeed, s: SeatFacts): NeedCheck {
  const no = (gap: Gap, why: string): NeedCheck => ({ need, ok: false, gap, why })
  if (s.local === false) return no('ability', 'it does not work in this folder on this computer')
  if (s.local !== true) return no('unknown', 'it is not known whether it works in this folder')
  if (!need.commit || !OBJECT_ID.test(need.commit)) return no('unknown', 'no commit was settled for this task')
  const head = s.checkout?.head
  if (!head || !OBJECT_ID.test(head)) return no('unknown', 'the commit its folder is checked out at could not be read')
  if (head !== need.commit) return no('state', `its folder is at ${short(head)}, not at ${short(need.commit)}`)
  if (s.checkout?.dirty === true) return no('state', `its folder is at ${short(need.commit)} with changes that are not committed`)
  return {
    need,
    ok: true,
    why: `works in a folder checked out at ${short(need.commit)}`,
    note: s.checkout?.dirty === false ? undefined : 'Whether that folder holds uncommitted changes was not checked. Run "git status --porcelain" there first; if it lists anything, say so in your report before relying on the commit.',
  }
}

function seesWindow(need: TaskNeed, s: SeatFacts): NeedCheck {
  const no = (gap: Gap, why: string): NeedCheck => ({ need, ok: false, gap, why })
  if (s.local === false) return no('ability', 'it does not work on this computer')
  if (s.local !== true) return no('unknown', 'it is not known whether it works on this computer')
  if (s.attended === false) return no('approval', 'nobody is at this chat, and a run nobody is watching does not take the mouse and keyboard or act on a page')
  if (s.attended !== true) return no('unknown', 'it is not known whether anyone is at this chat')
  const w = s.window || {}
  const page = need.surface === 'page'
  if ((w.computer === 'ready' || w.computer === 'ask') && w.pictures === true) {
    return {
      need,
      ok: true,
      why: 'can look at and operate the windows on this computer',
      note: w.computer === 'ask' ? 'Unless the person already allowed it in this chat, they are asked before it first takes the mouse and keyboard, and may say no.' : undefined,
    }
  }
  if (page && w.browser === true) {
    return {
      need,
      ok: true,
      why: "can open and operate the page in the team's browser",
      note: w.pictures === true ? undefined : 'Its model has not said it takes pictures: it reads the page as an outline and may not see how it looks.',
    }
  }
  const also = page ? (w.browser === false ? ", and the team's browser is switched off" : ", and it is not known whether the team's browser is on") : ''
  if (w.computer === 'ready' || w.computer === 'ask') {
    return w.pictures === false ? no('ability', `its model does not take pictures, so it could not see the window${also}`) : no('unknown', `its model has not said whether it takes pictures, so it may not see the window${also}`)
  }
  if (w.computer === 'off') return no('ability', `control of this computer is switched off, or nothing here can do it${also}`)
  return no('unknown', `it is not known whether this computer can be controlled${also}`)
}

function check(need: TaskNeed, s: SeatFacts): NeedCheck {
  if (need?.kind === 'original-audio') return hears(need, s)
  if (need?.kind === 'exact-revision') return atRevision(need, s)
  if (need?.kind === 'interactive-window') return seesWindow(need, s)
  // Written by a later version, or damaged on disk: what cannot be read cannot be met.
  return { need, ok: false, gap: 'unknown', why: 'this version of the app cannot check one of the needs the task states' }
}

/** Whether one teammate meets every need, with the reason for each. No needs: it fits, and nothing was checked. */
export function fitOf(needs: StatedNeeds, seat: SeatFacts): Fit {
  const checks = storedNeeds(needs).map((n) => check(n, seat))
  return { id: seat.id, name: seat.name, ok: checks.every((c) => c.ok), checks }
}

/** Weighs each candidate. `open` holds the ids that fit, in the order they were given: the caller's order decides among them. */
export function fitting(needs: StatedNeeds, seats: SeatFacts[]): { open: string[]; fits: Fit[] } {
  const fits = seats.map((s) => fitOf(needs, s))
  return { open: fits.filter((f) => f.ok).map((f) => f.id), fits }
}

/** A need in a few words, to follow "someone who can". */
export function needWords(n: TaskNeed): string {
  if (n?.kind === 'original-audio') return 'hear the original sound itself'
  if (n?.kind === 'exact-revision') return n.commit ? `work on exactly commit ${short(n.commit)}` : 'work on exactly the commit the folder is at'
  if (n?.kind === 'interactive-window') return n.surface === 'page' ? 'look at and operate a running page in the browser' : 'look at and operate a running window on this computer'
  return 'meet a need this version cannot check'
}

const joined = (words: string[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)

/** What is missing for one teammate, as one sentence without its name. */
export function unmetWords(fit: Fit): string {
  return fit.checks.filter((c) => !c.ok).map((c) => c.why).join('; ')
}

/** What the app can add once nobody fits: who is closest, and what only the person can do about it. */
function advice(needs: TaskNeed[], fits: Fit[]): string {
  const unmet = (kind: NeedKind, test: (c: NeedCheck) => boolean): Fit[] => fits.filter((f) => f.checks.some((c) => c.need?.kind === kind && !c.ok && test(c)))
  const out: string[] = []
  if (needs.some((n) => n.kind === 'original-audio')) {
    const could = unmet('original-audio', (c) => c.able === true).map((f) => f.name)
    if (could.length) out.push(`Only the person can approve a sound, for one account and one model at a time. ${joined(could)} could hear it once the person sends the file there in a message of their own and allows listening.`)
  }
  if (needs.some((n) => n.kind === 'exact-revision') && unmet('exact-revision', (c) => c.gap === 'state').length) {
    out.push('The folder is not as the task says. Nothing was checked out or changed to make it fit.')
  }
  if (needs.some((n) => n.kind === 'interactive-window') && unmet('interactive-window', () => true).length) {
    out.push('Nothing was switched on or allowed to make a window reachable: that is for the person to do, in Settings or in the chat.')
  }
  return out.join(' ')
}

/**
 * Nobody who can take work right now meets the task's needs: what whoever handed it out is told. Pass everyone who
 * was weighed. One who meets the needs and still was not chosen is named as unable to take work, since that is
 * the only way it can be in the list. Nothing was handed out, approved, moved or sent to make someone fit.
 */
export function unresolvedWords(stated: StatedNeeds, fits: Fit[], max = 6): string {
  const needs = storedNeeds(stated)
  const what = joined(needs.map(needWords))
  const lacking = fits.filter((f) => !f.ok)
  const busy = fits.filter((f) => f.ok).map((f) => f.name)
  const lines = lacking.slice(0, max).map((f) => `- ${f.name}: ${unmetWords(f)}.`)
  if (lacking.length > max) lines.push(`- and ${lacking.length - max} more, for the same kinds of reasons.`)
  const who = lacking.length ? `Nobody who can take work right now can ${what}:\n${lines.join('\n')}` : `Nobody who can take work right now can ${what}.`
  const waits = busy.length ? `\n${joined(busy)} could, but cannot take work right now (signed out, out of allowance, or held back for other work).` : ''
  const more = advice(needs, fits)
  return `${who}${waits}\n${more ? `${more} ` : ''}Nothing was handed out. Hand out the parts that do not need this on their own, and say in your answer what stays unchecked and why.`
}

/** A teammate named for the task does not meet its needs: it is not handed to someone else in their place. */
export function namedWords(stated: StatedNeeds, fit: Fit, others: Fit[] = []): string {
  const needs = storedNeeds(stated)
  const can = others.filter((f) => f.ok && f.id !== fit.id).map((f) => f.name)
  const more = can.length ? '' : advice(needs, [fit, ...others.filter((f) => f.id !== fit.id)])
  return `${fit.name} cannot take this as it stands: ${unmetWords(fit)}. ${can.length ? `${joined(can)} can. ` : more ? `${more} ` : ''}Nothing was handed out, and it was not given to someone else in ${fit.name}'s place.`
}

/**
 * A task that was already handed out no longer has an owner who meets its needs: its report, in place of the work.
 * `when`: 'start' (as it was about to start), 'move' (its owner changed), 'model' (its model changed).
 */
export function heldWords(stated: StatedNeeds, fit: Fit, when: 'start' | 'move' | 'model' = 'start'): string {
  const needs = storedNeeds(stated)
  const lead = when === 'move' ? 'Not carried on after it changed hands' : when === 'model' ? 'Not carried on on another model' : 'Not started'
  return `${lead}: this task needs someone who can ${joined(needs.map(needWords))}, and that does not hold for ${fit.name}: ${unmetWords(fit)}. Nothing was approved, moved or sent to make it fit, and no approval was carried over. Whatever this was meant to check is still unchecked.`
}

/** A task whose owner ran out stayed where it was, because nobody else who is free meets its needs: added to the reason it ended with. */
export function stayedWords(needs: StatedNeeds): string {
  return `It was not passed on: nobody else who can take work right now can ${joined(storedNeeds(needs).map(needWords))}, and a task is never moved to someone who cannot.`
}

/** A task's needs on one line, for a list of tasks. Empty for a task without any. */
export function needsLine(needs: StatedNeeds): string {
  const list = storedNeeds(needs)
  return list.length ? `needs someone who can ${joined(list.map(needWords))}` : ''
}

/** What the task's owner is told with the brief: what it was chosen for, what was checked, and what was not. */
export function needsNote(stated: StatedNeeds, fit: Fit): string {
  const needs = storedNeeds(stated)
  if (!needs.length || !fit.ok) return ''
  const checked = fit.checks.map((c) => c.why).join('; ')
  const notes = fit.checks.map((c) => c.note).filter((n): n is string => !!n)
  return `this task was given to you because it needs someone who can ${joined(needs.map(needWords))}. Checked when it was handed to you: ${fit.name} ${checked}.${notes.length ? ` ${notes.join(' ')}` : ''} If any of this turns out not to hold while you work, stop and say so in your report instead of working around it: a result reached another way does not answer this task.`
}

/** The same for whoever handed the task out, to follow the line that says who has it. */
export function needsAck(stated: StatedNeeds, fit: Fit): string {
  if (!storedNeeds(stated).length || !fit.ok) return ''
  const notes = fit.checks.map((c) => c.note).filter((n): n is string => !!n)
  return ` Needs checked: ${fit.name} ${fit.checks.map((c) => c.why).join('; ')}.${notes.length ? ` ${notes.join(' ')}` : ''} They are checked again whenever the task starts, changes hands or changes model.`
}
