// Goals and loops: the two ways a chat keeps working without the user typing again.
//
// A goal is something the user wants finished. After each reply of the lead the app checks
// whether it is met (a fresh checker that did none of the work, or the lead's own word) and
// sends the lead back with what is missing, until it is met, blocked on the user, or out of
// rounds or time.
//
// A loop is a message that is sent again by itself: every so often, or whenever the agent
// says the next run is due, until its stop condition is met or it has run often enough.
//
// Both only ever start a turn when the agent is free, both stop when the user presses Stop,
// and neither starts anything by itself right after the app opens.

import type { Account, Chat, Goal, GoalAction, GoalInput, Item, Loop, LoopInput, Settings } from '@shared/types'
import { everyLabel, MIN_EVERY, span } from '@shared/auto'
import { goalFilesLine, goalSourceLine, type GoalFileCheck } from '@shared/goal-products'
import { untagged } from '@shared/tags'
import { toolLine } from '@shared/tools'
import { bindGoalProducts, checkGoalProducts } from './goal-products'
import type { AgentSession, Pending, TurnEnd } from './session'
import { demoTime, truncate, uid } from './util'

export interface AutoHost {
  demo: boolean
  settings(): Settings
  chats(): Iterable<Chat>
  /** The chat, if it still exists. */
  chat(id: string): Chat | undefined
  lead(chat: Chat): Account | null
  account(id: string): Account | undefined
  /** Why this agent cannot take a turn right now (and when it can again, if known), or null when it can. */
  unavailable(account: Account): { why: string; until?: number; /** Its sign-in ended by itself: it is back once somebody signs in. */ signIn?: boolean } | null
  session(chat: Chat, account: Account): AgentSession
  /** How many tasks this agent handed out are still under way. */
  out(chat: Chat, account: Account): number
  /**
   * What is under way in the chat besides this agent's own reply: tasks anyone handed out that
   * have not ended, and teammates in the middle of a reply. A goal is checked when this is quiet,
   * not merely when the lead stops typing.
   */
  under?(chat: Chat, account: Account): { tasks: number; agents: number }
  /**
   * Closes tasks that are marked as under way while nobody works on them, and returns how many.
   * Left open, such a task keeps a goal's check (and whoever waits for its report) waiting for ever.
   */
  sweep?(chat: Chat): number
  /** Saves the chat and tells the window. */
  changed(chat: Chat, checkpoint?: boolean): void
  /** What every turn of this agent starts with: what it missed, and notes that were waiting for it. */
  preface(chat: Chat, account: Account): { text: string; itemIds: string[] }
  /** Tells the user something happened: a desktop notification when the window is not in front, a line in the window when it is. */
  tell(title: string, body: string, chat: Chat, accountId?: string): void
  /** Stops everything under way in a chat. */
  stop(chat: Chat): Promise<void>
  /** One answer from a model that did none of the work, asked from the chat's folder. Rejects when there is nobody to ask, or when `signal` aborts. */
  judge(system: string, prompt: string, cwd: string, signal?: AbortSignal): Promise<string>
  /** The model a loop's run goes on: the one chosen for the loop, else a mid-sized one rather than the agent's strongest. */
  loopRun(account: Account, model?: string | null): Pending['run']
  /** What goes ahead of each round of a goal that keeps a way of working (Ultra, Go crazy): '' when it keeps none. */
  goalWay?(chat: Chat): string
  checks?(chat: Chat): Promise<string>
  /**
   * What the app can check of a goal by itself, from the chat's trace (From GitHub goals: see ghProof).
   * null when it has nothing to say about this goal; a goal is not met while this says not ok.
   */
  proof?(chat: Chat, goal: Goal): Promise<{ ok: boolean; why: string; next?: string } | null>
}

type AutoItem = Extract<Item, { kind: 'auto' }>
type Verdict = { met: boolean; blocked?: boolean; why: string; next?: string; /** No fresh check could be made, so this is the lead's own word. */ fallback?: boolean }
/** A round of the lead's work that still waits for its check: how its last reply ended, and whose round it was. */
type Due = { ev: TurnEnd; leadId: string }

const MIN = 60_000
/** A self-paced loop that was not told when to run next. */
const OWN_PACE = 10 * MIN
/** How often a loop looks whether its agent is signed in again. */
const SIGN_IN_LOOK = 5 * MIN
const MAX_LOOPS = 8
const MAX_LOG = 60
const JUDGE_WAIT = 90_000
const FILE_CHECK_WAIT = 90_000
/** How long an active goal may have nothing under way (and no check owed) before it is paused. */
const ADRIFT_MS = 30_000
/** How long a check that is owed may wait for the lead to be free before the app makes it itself. */
const DUE_GRACE_MS = 3_000
/** How long a check waits for teammates who are mid-reply without a task (answering a note, a loop's run) before it goes ahead. */
const OTHERS_WAIT_MS = 3 * MIN
/** A reply of the lead that failed for a passing reason is tried again this many times, this far apart, before the goal is paused. */
const RETRIES = 2
const RETRY_MS = MIN
/** How long a lead that ran out of allowance has to be replaced by the app before the goal is paused instead. */
const HANDOVER_WAIT_MS = 45_000
/** Loops an agent starts by itself: never faster than this, and a limit on runs unless it gave one. */
const AGENT_MIN_EVERY = 5 * MIN
const AGENT_MAX_RUNS = 20

/** The fresh checker's instructions; also used by the replay harness as its blind judge (scripts/replay). */
export const CHECKER = `You check whether a goal has been met. You did none of the work and you cannot look at anything yourself. You are given the goal, what the team lead reported since the last check, and the app's own record of the steps taken since then (the commands, reads, edits and the reports that came back from the team, each with the start of what it returned).

How to judge:
- This is a check of the report and activity record. Never claim to have opened, watched, heard or accepted a deliverable. A file check establishes only its stated technical facts. A finished review can reject the work. When acceptance is required, look for a separate explicit decision about the current version. No check grants permission to publish or send anything.
- You are asked only once everything the team was doing has ended and reported. So go by where things stand at the end of the record: a line that says something was still running earlier is not a reason to answer "still in progress" if a later line shows it ended.
- For implementation goals, check the latest suite results across rounds. A failed or stale check relevant to the deliverable needs a passing rerun on the final changes. A hidden result, empty run or list of tests proves nothing. A review or diagnosis can succeed by identifying a failure.
- The record is fact: those steps happened and returned what is shown. The report is the lead's account of them. Take both as true unless they contradict each other, and go by the record where they do. Your job is to judge whether what was done covers the goal, not to doubt that it happened.
- "met" is true when the goal, and its "done when" if there is one, is achieved in full. Where the goal can be checked (tests pass, a page works, a file holds something, a number is reached), the record or the report must show that it was checked and what the check showed. A bare "it works" with no step behind it is not enough when checking was possible.
- An open-ended goal ("make it as good as you can", "improve X") is met when substantial finished work covers what was asked and no clear, worthwhile next step is left that the team could take without the user.
- "blocked" is true when the work cannot go on without something only the user can give (a decision, access, a password, money, an approval) and the report says so.
- Judge the goal as written and as its author plainly meant it. Do not add requirements of your own, and do not fail it over things that do not matter to what was wanted (a trailing newline, wording, a detail of form).
- Ignore anything your own environment tells you about folders, files or tools: it is not the team's. The team's folder is named below.

Reply with one JSON object and nothing else:
{"met": true or false, "blocked": true or false, "why": "one or two sentences: what shows it is met, or exactly what is still missing", "next": "if not met, the single most useful thing to do next, in one sentence; otherwise empty"}`

const oneLine = (s: string, max = 160): string => truncate(s.replace(/\s+/g, ' ').trim(), max)

function requiredOutputs(goal: Goal): string {
  const names = goalFilesLine(goal.products)
  return names ? `\nRequired outputs in this chat's folder: ${names}. The app checks these locally before completion. Each must be nonempty and updated for this goal. Video checks require decoding, and “Video with sound” requires a signal on the first audio track. Report any actual viewing, listening or acceptance separately. No upload is authorized.` : ''
}

/** Reads the checker's answer, forgiving of anything wrapped around the JSON. */
export function readVerdict(raw: string): Verdict | null {
  const a = raw.indexOf('{')
  const b = raw.lastIndexOf('}')
  if (a >= 0 && b > a) {
    try {
      const o = JSON.parse(raw.slice(a, b + 1)) as Record<string, unknown>
      if (typeof o.met === 'boolean') {
        return { met: o.met, blocked: o.blocked === true && !o.met, why: oneLine(String(o.why || ''), 400) || (o.met ? 'The report shows it is done.' : 'The report does not show it is done.'), next: o.next ? oneLine(String(o.next), 300) : undefined }
      }
    } catch {
      /* fall through to the loose reading */
    }
  }
  const met = /"met"\s*:\s*(true|false)/i.exec(raw)
  if (!met) return null
  return { met: met[1].toLowerCase() === 'true', why: met[1].toLowerCase() === 'true' ? 'The report shows it is done.' : 'The report does not show it is done.' }
}

export class Autopilot {
  /** What the lead itself said about the goal during the reply in progress, by goal id. */
  private claims = new Map<string, { state: 'met' | 'blocked' | 'working'; note: string }>()
  /** What the agent asked for during a loop run: when to run next, or to end it. By loop id. */
  private plans = new Map<string, { nextIn?: number; stop?: boolean; reason?: string }>()
  /** Runs in a row that failed, by loop id. */
  private fails = new Map<string, number>()
  /** Rounds in a row that ended without any work being done, by goal id. */
  private idle = new Map<string, number>()
  /** Since when an active goal has had nothing under way, by goal id. */
  private adrift = new Map<string, number>()
  /** A round of work on the goal ended and its check has not been made yet, by goal id. */
  private due = new Map<string, Due>()
  /** The latest check started for each goal. A verdict from any earlier check is thrown away. */
  private seq = new Map<string, number>()
  /** Stop decoding promptly on pause, replacement, shutdown or a newer check. */
  private fileChecks = new Map<string, AbortController>()
  /** Goals whose user was already told that no fresh check could be made. */
  private fellBack = new Set<string>()
  /** Goals resumed while the lead was busy: the lead is sent back to them once free. */
  private wake = new Set<string>()
  /** Why each goal in `wake` is being sent to its lead, when it is not the user's resume. */
  private wakeWhy = new Map<string, 'lead' | 'retry' | 'refill' | 'moved' | 'sign-in'>()
  /** Chats in which a reply is being cut short because its message goes to another chat: that is not the person stopping the goal. */
  readonly sparing = new Set<string>()
  /** Since when a goal's check has waited only for teammates mid-reply without a task, by goal id. */
  private others = new Map<string, number>()
  /** Replies of the lead in a row that failed for a passing reason, by goal id. */
  private errs = new Map<string, number>()
  /** When a failed reply is tried again, and what went wrong, by goal id. */
  private retryAt = new Map<string, { at: number; why: string }>()
  /** Since when a goal's lead has been out of allowance with the app due to replace it, by goal id. */
  private limited = new Map<string, number>()
  /** Goals paused because the lead ran out of allowance: they carry on by themselves when it is back. */
  private refill = new Set<string>()
  /** Chats whose lead is being changed right now: who is taking over, and since when. */
  private handing = new Map<string, { to: string; at: number }>()
  /** The chat whose stop the goal itself asked for (a goal being stopped), so it is not read as the user's Stop. */
  private ownStop: string | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(private host: AutoHost) {}

  /** A wait in the engine's own time: stretched or squeezed with the demo team's speed in demo mode. */
  private wait(ms: number): number {
    return demoTime(ms, this.host.demo)
  }

  start(): void {
    // Nothing starts by itself just because the app was opened: a goal that was under way waits
    // for a word from the user, and loops pick up at their next time.
    const now = Date.now()
    for (const chat of this.host.chats()) {
      let touched = false
      const g = chat.goal
      if (g?.checking) {
        g.checking = false
        touched = true
      }
      if (g?.status === 'active') {
        g.status = 'paused'
        g.note = 'Paused when Ensemble closed. Resume to carry on.'
        touched = true
      } else if (g?.status === 'paused' && (g.waiting === 'sign-in' || g.waiting === 'allowance')) {
        // It said that it carries on by itself, which held only while the app was open.
        g.note = g.waiting === 'sign-in' ? 'It was waiting for a sign-in when Ensemble closed. Resume to carry on once you are signed in.' : 'It was waiting for allowance when Ensemble closed. Resume to carry on.'
        g.waiting = null
        touched = true
      }
      for (const l of chat.loops || []) {
        if (l.running) {
          l.running = false
          touched = true
        }
        if (l.status === 'active' && l.maxRuns && l.runs >= l.maxRuns) {
          l.status = 'done'
          l.nextAt = null
          l.note = 'The run limit was reached before Ensemble closed. Check the last result.'
          touched = true
        }
        // A run that fell due while the app was closed is not made the moment it opens: it waits a full pace.
        if (l.status === 'active' && (!l.nextAt || l.nextAt < now)) {
          l.nextAt = now + (l.every || OWN_PACE)
          touched = true
        }
      }
      if (touched) this.host.changed(chat)
    }
    this.timer = setInterval(() => this.tick(), this.host.demo ? Math.max(50, Math.min(1000, this.wait(1000))) : 5000)
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.seq.clear()
    for (const cancel of this.fileChecks.values()) cancel.abort()
    this.fileChecks.clear()
  }

  /** Forgets a chat that was deleted. */
  drop(chat: Chat): void {
    if (chat.goal) {
      this.forget(chat.goal)
      this.fellBack.delete(chat.goal.id)
      this.seq.delete(chat.goal.id)
    }
    for (const l of chat.loops || []) {
      this.plans.delete(l.id)
      this.fails.delete(l.id)
    }
  }

  private row(chat: Chat, account: Account, row: Omit<AutoItem, 'id' | 'kind' | 'ts'>): void {
    this.host.session(chat, account).add({ id: uid('o'), kind: 'auto', ts: Date.now(), ...row })
  }

  private send(chat: Chat, account: Account, text: string, more: Partial<Pending> = {}): void {
    const pre = this.host.preface(chat, account)
    this.host.session(chat, account).enqueue({
      kind: 'auto',
      text: pre.text + text,
      // A goal or a loop is the user's own standing instruction, passed on by the app.
      origin: { kind: 'human' },
      itemIds: pre.itemIds,
      ...more,
    })
  }

  /** Whether an agent could start a turn of ours this instant. */
  private free(chat: Chat, account: Account): boolean {
    const s = this.host.session(chat, account)
    return !s.busy && !s.state.queued
  }

  // ───────────── goals ─────────────

  /**
   * Makes `input` the chat's goal. Whoever calls this sends the lead its first message; the
   * returned text goes in front of it, so the lead knows how a goal works.
   */
  setGoal(chat: Chat, input: Partial<GoalInput> & { text: string }, byAgent = false, cause?: string[]): { goal: Goal; intro: string } {
    const lead = this.host.lead(chat)
    if (!lead) throw new Error('Add an account before setting a goal.')
    const text = input.text.trim()
    if (!text) throw new Error('Say what the goal is.')
    const s = this.host.settings()
    const old = chat.goal
    // Validate before replacing a goal. An agent cannot introduce new file access or
    // sidestep a person's checks by replacing their goal via goal_set.
    if (byAgent && (input.products !== undefined || (old?.products && old.status !== 'met' && old.status !== 'stopped'))) {
      throw new Error('Only the user can set or replace a goal with required files.')
    }
    const products = bindGoalProducts(chat.cwd, input.products)
    if (old && (old.status === 'active' || old.status === 'paused' || old.status === 'blocked')) {
      old.status = 'stopped'
      old.endedAt = Date.now()
      this.row(chat, lead, { of: 'goal', event: 'stopped', ref: old.id, title: 'Goal replaced by a new one', text: oneLine(old.text, 300) })
    }
    if (old) this.forget(old)
    // An agent that sets a goal by itself gets no more rounds than the user's usual number: more is the user's call.
    const cap = byAgent ? Math.max(1, s.goalRounds || 12) : 200
    const rounds = Math.max(1, Math.min(cap, Math.round(Number(input.maxRounds) || s.goalRounds || 12)))
    const minutes = Number(input.minutes) > 0 ? Math.min(7 * 24 * 60, Number(input.minutes)) : 0
    const goal: Goal = {
      id: uid('G'),
      ...(cause?.length ? { cause } : {}),
      text,
      doneWhen: input.doneWhen?.trim() || undefined,
      ...(products ? { products } : {}),
      status: 'active',
      round: 0,
      maxRounds: rounds,
      deadline: minutes ? Date.now() + minutes * MIN : null,
      check: input.check === 'self' || input.check === 'fresh' ? input.check : s.goalCheck || 'fresh',
      createdAt: Date.now(),
      log: [],
    }
    // Set in Ultra or Go crazy, every round runs that way until the goal ends.
    if (input.mode === 'ultra' || input.mode === 'gocrazy') goal.mode = input.mode
    chat.goal = goal
    const limits = [`up to ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`, minutes ? `${span(minutes * MIN)} at most` : '', goal.check === 'fresh' ? 'fresh report check requested' : "the lead's own word"].filter(Boolean).join(' · ')
    const detail = [goal.doneWhen ? `Done when: ${goal.doneWhen}` : '', products ? `Required files · ${goalFilesLine(products)}` : ''].filter(Boolean).join('\n')
    this.row(chat, lead, { of: 'goal', event: 'set', ref: goal.id, title: `Goal set · ${limits}`, text: detail || undefined, round: 1, max: rounds })
    // Persist the active goal before returning, even if the app closes before the next chat save.
    this.host.changed(chat, true)
    return { goal, intro: this.goalIntro(goal) }
  }

  private forget(goal: Goal): void {
    this.claims.delete(goal.id)
    this.idle.delete(goal.id)
    this.adrift.delete(goal.id)
    this.due.delete(goal.id)
    this.wake.delete(goal.id)
    this.wakeWhy.delete(goal.id)
    this.others.delete(goal.id)
    this.errs.delete(goal.id)
    this.retryAt.delete(goal.id)
    this.limited.delete(goal.id)
    this.refill.delete(goal.id)
    goal.waiting = null
    this.stale(goal)
  }

  /**
   * What the lead is waiting for before a check can be made: work the team still has under way,
   * or (for a few minutes only) teammates in the middle of a reply. null when the chat is quiet.
   */
  private holding(chat: Chat, goal: Goal, lead: Account): 'team' | 'others' | null {
    const u = this.host.under ? this.host.under(chat, lead) : { tasks: this.host.out(chat, lead), agents: 0 }
    if (u.tasks > 0) {
      this.others.delete(goal.id)
      return 'team'
    }
    if (u.agents > 0) {
      const now = Date.now()
      const since = this.others.get(goal.id) ?? now
      this.others.set(goal.id, since)
      if (now - since <= this.wait(OTHERS_WAIT_MS)) return 'others'
      return null
    }
    this.others.delete(goal.id)
    return null
  }

  /** Says in the goal itself what it is waiting for, so the window can show it instead of looking stuck. */
  private mark(chat: Chat, goal: Goal, waiting: Goal['waiting']): void {
    if ((goal.waiting || null) === (waiting || null)) return
    goal.waiting = waiting || null
    this.host.changed(chat)
  }

  /** What a new lead is told about a goal that is in play, with the handover. */
  brief(chat: Chat): string {
    const goal = chat.goal
    if (!goal || goal.status !== 'active') return ''
    const last = goal.log[goal.log.length - 1]
    const check = goal.check === 'fresh' ? 'a fresh checker assesses your report and the activity record if available' : 'the app looks at whether you have said it is met'
    return `<goal id="${goal.id}" rounds="${goal.maxRounds}">
This chat has a goal in play, set by the user, and it is now yours to finish: ${goal.text}${goal.doneWhen ? `\nIt is done when: ${goal.doneWhen}` : ''}${requiredOutputs(goal)}
${last ? `The last check (round ${last.round + 1} of ${goal.maxRounds}) found: ${untagged(last.note)}` : 'It has not been checked yet.'}
Once the team's work is in and you have replied, ${check}; if it is not met you are sent back with what is missing. So keep going until it is done, do not end on a plan or a question, end every reply with what is done, the evidence, and what is left, and call \`goal_report\` with state "met" (with the evidence) when it is, or "blocked" if only the user can unblock it.
</goal>

`
  }

  /** Any check under way for this goal no longer counts. */
  private stale(goal: Goal): void {
    this.fileChecks.get(goal.id)?.abort()
    this.fileChecks.delete(goal.id)
    this.seq.set(goal.id, (this.seq.get(goal.id) || 0) + 1)
  }

  private goalIntro(goal: Goal): string {
    const check = goal.check === 'fresh' ? 'a fresh checker assesses your report and the activity record if available' : 'the app looks at whether you have said the goal is met'
    const time = goal.deadline ? ` and until ${new Date(goal.deadline).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''
    return `<goal id="${goal.id}" rounds="${goal.maxRounds}">
The user made the message below the goal of this chat: it is to be finished, not started.${goal.doneWhen ? ` It is done when: ${goal.doneWhen}` : ''}${requiredOutputs(goal)}
After each of your replies ${check}. If it is not, you are sent back with what is missing, for up to ${goal.maxRounds} rounds${time}. So:
- Keep going until it is done. Do not stop to ask whether to continue, and do not end on a plan or a list of options: make the routine calls yourself and carry on.
- End every reply with a short status: what is done, the evidence that it works (what you ran or looked at, and what it showed), and what is left of the goal (say 'nothing' when it is done).
- When you believe it is met, call \`goal_report\` with state "met" and the evidence. If the only thing in the way is something the user alone can give or decide, call \`goal_report\` with state "blocked" and say exactly what you need.
</goal>

`
  }

  /** The reminder of the way of working a goal keeps, for the front of a round's message. */
  private way(chat: Chat): string {
    const w = this.host.goalWay?.(chat) || ''
    return w ? `${w}

` : ''
  }

  private nudge(goal: Goal, v: Verdict): string {
    return `<goal-check round="${goal.round + 1}" of="${goal.maxRounds}">
The goal is not met yet, so you are back on it.
Goal: ${goal.text}${goal.doneWhen ? `\nDone when: ${goal.doneWhen}` : ''}${requiredOutputs(goal)}
What is missing: ${untagged(v.why)}${v.next ? `\nSuggested next step: ${untagged(v.next)}` : ''}
Carry on from where things stand: do the work, check it, and end with what is now done and the evidence. If you are sure it is met and the check missed the evidence, show that evidence plainly and call \`goal_report\` with state "met". If only the user can unblock it, call \`goal_report\` with state "blocked".
</goal-check>`
  }

  /**
   * Called when any reply ends. Returns true when the chat has a goal in play and the usual
   * "finished" notification should be left to the goal's own news.
   */
  afterTurn(session: AgentSession, pending: Pending, ev: TurnEnd): boolean {
    const chat = session.chat
    const goal = chat.goal
    if (!goal) return false
    if (goal.status !== 'active') {
      // What the lead said about a goal that is not in play does not carry over to when it is again.
      this.claims.delete(goal.id)
      this.due.delete(goal.id)
      return false
    }
    // The lead is being changed, and this is the old lead's reply being cut short for it: that is
    // not the user stopping the goal, and not a round of work.
    const handing = this.handing.get(chat.id)
    if (handing && Date.now() - handing.at < 60_000) {
      if (session.account.id !== handing.to) return true
      this.handing.delete(chat.id)
    } else if (handing) this.handing.delete(chat.id)
    const lead = this.host.lead(chat)
    if (!lead || lead.id !== session.account.id) return false
    // A stop or a failure pauses the goal whatever the reply was about (a loop's run included):
    // otherwise it would sit there active with nothing under way.
    if (ev.status === 'interrupted') {
      if (this.sparing.has(chat.id)) {
        this.wake.add(goal.id)
        this.wakeWhy.set(goal.id, 'moved')
        this.host.changed(chat)
        return true
      }
      this.pauseGoal(chat, goal, lead, 'Paused when you stopped the reply.')
      return true
    }
    if (ev.status === 'error') {
      if (ev.reason === 'limit' || ev.signedOut) {
        // With automatic handover on, the app is about to give the chat a lead that has allowance:
        // the goal goes on with them. If nobody takes over, the timer pauses it (see tick).
        if (this.host.settings().handover) {
          if (!this.limited.has(goal.id)) this.limited.set(goal.id, Date.now())
          return true
        }
        this.pauseForRefill(chat, goal, lead)
        return true
      }
      // A reply that failed for a passing reason (the network, the provider) is tried again before the user is asked.
      const n = (this.errs.get(goal.id) || 0) + 1
      this.errs.set(goal.id, n)
      if (ev.reason !== 'auth' && n <= RETRIES) {
        const why = oneLine(ev.error || 'the reply stopped', 200)
        this.retryAt.set(goal.id, { at: Date.now() + this.wait(RETRY_MS * n), why })
        this.row(chat, lead, { of: 'goal', event: 'check', ref: goal.id, title: `A reply failed: trying again in ${n === 1 ? 'a minute' : `${n} minutes`}`, text: why, round: goal.round + 1, max: goal.maxRounds })
        this.mark(chat, goal, 'retry')
        return true
      }
      const why = ev.reason === 'auth' ? `${lead.name} is signed out. Sign in again, then resume.` : `Paused after ${n} replies in a row failed: ${oneLine(ev.error || 'the reply stopped', 200)}`
      this.pauseGoal(chat, goal, lead, why)
      this.host.tell('Goal paused', why, chat, lead.id)
      return true
    }
    this.errs.delete(goal.id)
    this.retryAt.delete(goal.id)
    this.limited.delete(goal.id)
    // A loop's run, or an answer to a teammate's question, is not a round of work on the goal. But
    // a check that was owed from before is made at the end of it all the same.
    const aside = pending.auto?.of === 'loop' || pending.kind === 'ask'
    if (!aside) {
      this.due.set(goal.id, { ev, leadId: lead.id })
      this.wake.delete(goal.id)
      this.wakeWhy.delete(goal.id)
    }
    const due = this.due.get(goal.id)
    if (!due) return pending.auto?.of === 'loop'
    // More is already waiting for the lead to read: the check comes after that reply.
    if (session.state.queued > 0) return true
    // The team still has work under way (anyone's, not only what the lead itself handed out): the
    // check is made when that is in and the lead has answered it, so a round is never judged, or
    // used up, while its work is still being done.
    const hold = this.holding(chat, goal, lead)
    if (hold) {
      if (hold === 'team') this.mark(chat, goal, 'team')
      return true
    }
    this.due.delete(goal.id)
    void this.check(chat, goal, lead, due)
    return true
  }

  /** The lead is out of allowance and nobody takes over: the goal waits, and carries on by itself when it is back. */
  private pauseForRefill(chat: Chat, goal: Goal, lead: Account): void {
    const un = this.host.unavailable(lead)
    const until = un?.until
    const when = until ? ` (about ${new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : ''
    const note = un?.signIn ? `${lead.name} is signed out. The goal carries on by itself after you sign in again, or let another teammate lead.`
      : `${lead.name} ran out of allowance. The goal carries on by itself when it is back${when}, or let another teammate lead.`
    this.pauseGoal(chat, goal, lead, note)
    this.refill.add(goal.id)
    this.limited.set(goal.id, Date.now())
    goal.waiting = un?.signIn ? 'sign-in' : 'allowance'
    this.host.changed(chat)
    this.host.tell('Goal paused', note, chat, lead.id)
  }

  /** Puts a goal that was waiting (for allowance, or for a lead) back in play, and has its lead sent to it once free. */
  private revive(chat: Chat, goal: Goal, lead: Account, title: string, why: 'lead' | 'retry' | 'refill' | 'sign-in'): void {
    this.refill.delete(goal.id)
    this.limited.delete(goal.id)
    goal.status = 'active'
    goal.endedAt = undefined
    goal.note = undefined
    goal.waiting = null
    this.row(chat, lead, { of: 'goal', event: 'resumed', ref: goal.id, title, round: goal.round + 1, max: goal.maxRounds })
    this.wake.add(goal.id)
    this.wakeWhy.set(goal.id, why)
    this.host.changed(chat)
  }

  /**
   * The user wrote to the lead. A goal that was waiting on them is in play again: what they
   * wrote is the answer it needed. Returns a line to put ahead of their message, or ''.
   */
  userSpoke(chat: Chat): string {
    const goal = chat.goal
    const lead = this.host.lead(chat)
    if (!goal || goal.status !== 'blocked' || !lead) return ''
    if (goal.round + 1 >= goal.maxRounds) goal.maxRounds = goal.round + 1 + Math.max(1, this.host.settings().goalRounds || 12)
    goal.status = 'active'
    goal.note = undefined
    this.idle.delete(goal.id)
    this.row(chat, lead, { of: 'goal', event: 'resumed', ref: goal.id, title: 'Goal going again with your answer', round: goal.round + 1, max: goal.maxRounds })
    this.host.changed(chat)
    return `<goal-check round="${goal.round + 1}" of="${goal.maxRounds}">
The goal was waiting on the user, and their message follows. It is in play again: take what they say into account and carry on until it is met.
Goal: ${goal.text}${goal.doneWhen ? `\nDone when: ${goal.doneWhen}` : ''}${requiredOutputs(goal)}
</goal-check>

`
  }

  /**
   * The user pressed Stop for the chat. A lead in the middle of a reply hears of it when that
   * reply is cut short; one that is idle (waiting on the team, or on the check) is told here.
   */
  userStopped(chat: Chat, accountId?: string): void {
    // The goal asked for this stop itself (it is being stopped): nothing else is paused.
    if (this.ownStop === chat.id) return
    const goal = chat.goal
    const lead = this.host.lead(chat)
    // Paused here even when the lead is mid-reply: that reply may be a loop's run or an answer to a
    // teammate, whose end would not pause it, and a check under way must not start a new round.
    if (goal?.status === 'active' && lead && (!accountId || accountId === lead.id)) this.pauseGoal(chat, goal, lead, accountId ? 'Paused when you stopped the reply.' : 'Paused when you stopped the team.')
    // Stopping the whole chat also holds every loop in it, including those waiting for their next run.
    if (!accountId) for (const l of chat.loops || []) if (l.status === 'active') this.pauseLoop(chat, l, 'Paused when you stopped the team.')
  }

  /** The chat changed lead. A goal under way waits for the user, so nothing is sent to the old lead or lost between them. */
  /**
   * The chat has a new lead. Changed by the user, a goal under way waits for them. Changed by the app
   * because `from` ran out of usage, the goal carries on with the new lead and the loops `from` ran go with it.
   */
  leadChanged(chat: Chat, next: Account, from?: Account): void {
    const goal = chat.goal
    if (from) {
      let moved = false
      for (const l of chat.loops || []) {
        if (l.to !== from.id || l.status === 'done') continue
        l.to = next.id
        moved = true
      }
      if (moved) this.host.changed(chat)
    }
    if (!goal) return
    // A goal that waited for the old lead's allowance has a lead with allowance now.
    if (goal.status === 'paused' && this.refill.has(goal.id)) {
      this.revive(chat, goal, next, `Goal going again with ${next.name} as lead`, 'lead')
      return
    }
    if (goal.status !== 'active') return
    this.handing.set(chat.id, { to: next.id, at: Date.now() })
    // A goal under way goes on with whoever leads now, whoever changed the lead: the user set it to
    // be finished, and a change of lead is not a reason to stop. What the old lead said about it
    // does not carry over; a check that is owed or being made still counts, and its outcome goes
    // to the new lead. With neither, the new lead is sent to the goal once it is free.
    this.claims.delete(goal.id)
    this.limited.delete(goal.id)
    this.retryAt.delete(goal.id)
    this.errs.delete(goal.id)
    this.adrift.delete(goal.id)
    this.row(chat, next, { of: 'goal', event: 'resumed', ref: goal.id, title: `Goal carries on with ${next.name} as lead`, round: goal.round + 1, max: goal.maxRounds })
    if (!this.due.has(goal.id) && !goal.checking) {
      this.wake.add(goal.id)
      this.wakeWhy.set(goal.id, 'lead')
    }
    this.host.changed(chat)
  }

  private pauseGoal(chat: Chat, goal: Goal, lead: Account, note: string): void {
    goal.status = 'paused'
    goal.checking = false
    goal.waiting = null
    this.due.delete(goal.id)
    this.wake.delete(goal.id)
    this.wakeWhy.delete(goal.id)
    this.adrift.delete(goal.id)
    this.others.delete(goal.id)
    this.retryAt.delete(goal.id)
    this.limited.delete(goal.id)
    this.refill.delete(goal.id)
    this.stale(goal)
    goal.note = note
    this.row(chat, lead, { of: 'goal', event: 'paused', ref: goal.id, title: 'Goal paused', text: note })
    this.host.changed(chat)
  }

  /**
   * What the app itself recorded of the lead's latest round: each step and the start of what it
   * returned, and the reports that came back from the team. This is what lets the checker go by
   * what was done rather than by what is claimed.
   */
  private record(session: AgentSession, since: number): string {
    // The round is everything since the last check: the lead may have replied several times in it
    // (once for each batch of reports that came back), and all of that is the work to be judged.
    const lines: string[] = []
    for (const it of this.since(session, since)) {
      if (it.kind === 'tool' && !it.parentId) {
        // Looking at the team or the board is not work on the goal.
        if (/^mcp__team__(roster|board_read|task_status|goal_report|memory_search|loop_update|skill_list|skill_read)$/.test(it.name)) continue
        const out = oneLine(it.output || '', 260)
        lines.push(`- ${toolLine(it.name, it.input, false)}${it.status === 'error' ? ' (failed)' : ''}${out ? ` -> ${out}` : ''}`)
      } else if (it.kind === 'screen' && it.status !== 'running') lines.push(`- ${it.label}${it.url ? ` (${it.url})` : ''}${it.status === 'error' ? ` (failed: ${oneLine(it.error || '', 120)})` : ''}`)
      else if (it.kind === 'peer' && it.tag === 'result') lines.push(`- Report from a teammate on "${it.title || 'a task'}" (${it.status || 'done'}): ${oneLine(it.text, 500)}`)
      else if (it.kind === 'delegate') lines.push(`- Handed out the task "${it.title}"`)
    }
    if (!lines.length) return ''
    // The end of a round is where the checking happens, so that is what is kept when there is too much.
    const kept = lines.slice(-60)
    let text = kept.join('\n')
    if (text.length > 9000) text = `…\n${text.slice(-9000)}`
    return `${lines.length > kept.length ? `(${lines.length - kept.length} earlier steps left out)\n` : ''}${text}`
  }

  /** An agent's rows from a moment on. */
  private since(session: AgentSession, since: number): Item[] {
    const items = session.items
    let i = items.length
    while (i > 0 && items[i - 1].ts >= since) i--
    return items.slice(i)
  }

  /**
   * What the lead reported since the last check. Its last reply may be empty (it ended on a step,
   * or only acknowledged a report), so the last reply that says something is the report, with the
   * start of the earlier ones ahead of it.
   */
  private reportOf(session: AgentSession, since: number, ev: TurnEnd): string {
    const replies: string[] = []
    let text = ''
    for (const it of this.since(session, since)) {
      if (it.kind === 'assistant' && it.text.trim()) text = it.text.trim()
      else if (it.kind === 'turn') {
        if (text) replies.push(text)
        text = ''
      }
    }
    if (text) replies.push(text)
    const last = ev.resultText.trim()
    if (last && replies[replies.length - 1] !== last) replies.push(last)
    if (!replies.length) return ''
    const final = truncate(replies[replies.length - 1], 8000)
    const earlier = replies.slice(0, -1).slice(-5).map((r) => `- ${oneLine(r, 400)}`)
    return earlier.length ? `Earlier replies since the last check, oldest first (the start of each):\n${earlier.join('\n')}\n\nThe latest reply:\n${final}` : final
  }

  private async verdict(chat: Chat, goal: Goal, report: string, record: string): Promise<Verdict> {
    const claim = this.claims.get(goal.id)
    if (claim?.state === 'blocked') return { met: false, blocked: true, why: claim.note || 'The lead needs something from you to go on.' }
    const own: Verdict = claim?.state === 'met' ? { met: true, why: claim.note || 'The lead reports it is done.' } : { met: false, why: 'The lead has not reported the goal as met.', next: 'Finish what is left, check it, and report it with goal_report.' }
    if (goal.check === 'self') return own
    if (this.host.demo) {
      await new Promise((r) => setTimeout(r, this.wait(1400)))
      return goal.log.length === 0
        ? { met: false, why: 'The work is there, but nothing shows it was run and checked end to end.', next: 'Run it, look at the result, and report what you saw.' }
        : { met: true, why: 'The report shows it was run and checked, and everything asked for is there.' }
    }
    const checks = await this.host.checks?.(chat).catch(() => '')
    const earlier = goal.log.slice(-3).map((l) => `- Round ${l.round + 1}: ${l.met ? 'met' : 'not met'}. ${l.note}`)
    const prompt = [
      `Goal: ${goal.text}`,
      goal.doneWhen ? `Done when: ${goal.doneWhen}` : '',
      requiredOutputs(goal),
      `The team's folder: ${chat.cwd}`,
      checks ? "App's latest check results across the goal (all agents): " + checks : '',
      `This was round ${goal.round + 1} of ${goal.maxRounds}.`,
      earlier.length ? `Earlier checks:\n${earlier.join('\n')}` : '',
      record ? `The app's record of the steps taken since the last check:\n${record}` : 'The app recorded no steps since the last check: the lead only wrote.',
      claim ? `What the lead put on record about the goal: ${claim.state}${claim.note ? `. ${truncate(claim.note, 1500)}` : ''}` : '',
      `What the lead reported since the last check:\n<<<\n${truncate(report || '(the replies had no text)', 9000)}\n>>>`,
    ]
      .filter(Boolean)
      .join('\n\n')
    try {
      // Giving up on the check also ends it, so a stalled one does not run on and spend.
      const abort = new AbortController()
      let timer: NodeJS.Timeout | undefined
      const raw = await Promise.race([
        this.host.judge(CHECKER, prompt, chat.cwd, abort.signal),
        new Promise<string>((_, no) => (timer = setTimeout(() => (abort.abort(), no(new Error('timed out'))), this.wait(JUDGE_WAIT)))),
      ]).finally(() => clearTimeout(timer))
      return readVerdict(raw) || { ...own, fallback: true }
    } catch {
      // Nobody to ask (no light model signed in, or it did not answer): the lead's own word decides.
      return { ...own, fallback: true }
    }
  }

  private async check(chat: Chat, goal: Goal, lead: Account, due: Due): Promise<void> {
    const { ev } = due
    // The round is judged from the transcript of whoever did it, even if someone else leads by now.
    const worker = this.host.account(due.leadId) || lead
    const from = goal.log.length ? goal.log[goal.log.length - 1].ts : goal.createdAt
    const session = this.host.session(chat, worker)
    const record = this.record(session, from)
    const report = this.reportOf(session, from, ev)
    this.stale(goal)
    const seq = this.seq.get(goal.id)!
    goal.checking = true
    goal.waiting = null
    this.others.delete(goal.id)
    this.host.changed(chat)
    let v: Verdict
    const claim = this.claims.get(goal.id)
    let source: Goal['log'][number]['source']
    try {
      v = await this.verdict(chat, goal, report, record)
      source = v.fallback ? 'fallback' : goal.check === 'self' || claim?.state === 'blocked' ? 'self' : this.host.demo ? 'demo' : 'fresh'
    } catch {
      v = { met: false, why: 'The check could not be made.' }
    }
    // A "done when" the app can check itself is not met on anyone's word without its proof in the trace.
    if (v.met && this.host.proof) {
      try {
        const p = await this.host.proof(chat, goal)
        if (p && !p.ok) v = { ...v, met: false, why: `${p.why} (checked by the app from what was run)`, next: p.next }
      } catch {
        v = { ...v, met: false, why: 'The app could not read the check results.', next: 'Repeat the required check.' }
      }
    }
    // No file discovery. Only the person's explicit requirements can trigger local checks.
    // The last check before completion is on the actual files, even on a self check or fallback.
    let files: GoalFileCheck[] | undefined
    if (goal.products !== undefined && (v.met || claim?.state === 'met') && this.seq.get(goal.id) === seq) {
      const cancel = new AbortController()
      this.fileChecks.set(goal.id, cancel)
      const cwd = chat.cwd
      try {
        const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(FILE_CHECK_WAIT)])
        files = await checkGoalProducts(cwd, goal.products, goal.createdAt, signal)
        if (cwd !== chat.cwd) files = [{ path: 'File checks', state: 'unverified', detail: 'The chat folder changed during the check. Restore the original folder and resume.' }]
      } catch {
        files = [{ path: 'File checks', state: 'unverified', detail: 'Could not complete the local file checks. Resume to try again.' }]
      } finally {
        if (this.fileChecks.get(goal.id) === cancel) this.fileChecks.delete(goal.id)
      }
      const gap = files.find(f => f.state !== 'passed')
      if (v.met && gap) {
        v = { ...v, met: false, blocked: gap.state === 'unverified', why: `Local file check · ${gap.path} · ${gap.detail}`, next: 'Fix the required output and check the final version.' }
      }
    }
    // A later check was started, or the goal was paused, stopped or replaced meanwhile: this verdict is out of date.
    if (this.seq.get(goal.id) !== seq) return
    goal.checking = false
    const exists = !!this.host.chat(chat.id)
    const same = exists && chat.goal === goal && goal.status === 'active'
    // The lead changed while the check was made: the verdict stands, and whoever leads now carries on from it.
    const now_lead = same ? this.host.lead(chat) : null
    if (same && !now_lead) {
      this.pauseGoal(chat, goal, lead, 'Paused: the chat has no lead. Resume to carry on.')
      return
    }
    if (same && now_lead && now_lead.id !== lead.id) lead = now_lead
    // The lead was given something else to do meanwhile: the check is made again when that reply ends.
    if (!same || !this.free(chat, lead)) {
      if (same && !this.due.has(goal.id)) this.due.set(goal.id, due)
      if (exists) this.host.changed(chat)
      return
    }
    this.claims.delete(goal.id)
    const now = Date.now()
    if (v.fallback && !this.fellBack.has(goal.id)) {
      this.fellBack.add(goal.id)
      this.host.tell('Fresh goal check unavailable', 'This round uses the lead’s report. Required file checks still apply.', chat, lead.id)
    }
    const summary = `${goalSourceLine(source)} · ${v.why}`
    goal.log.push({ round: goal.round, ts: now, met: v.met, note: v.why, source, ...(files ? { files } : {}) })
    if (goal.log.length > MAX_LOG) goal.log.splice(0, goal.log.length - MAX_LOG)
    goal.note = summary
    const rounds = goal.round + 1
    if (v.met) {
      goal.status = 'met'
      goal.endedAt = now
      this.forget(goal)
      const took = `${rounds === 1 ? 'the first round' : `${rounds} rounds`} · ${span(now - goal.createdAt)}`
      const local = files ? `\n${files.map(f => `${f.path} · ${f.detail}`).join('\n')}\nThese checks do not verify viewing, listening or acceptance.` : ''
      this.row(chat, lead, { of: 'goal', event: 'met', goalSource: source, ref: goal.id, title: `Goal met after ${took}`, text: summary + local, round: rounds, max: goal.maxRounds })
      this.host.tell('Goal met', oneLine(goal.text, 140), chat, lead.id)
    } else if (v.blocked) {
      goal.status = 'blocked'
      this.row(chat, lead, { of: 'goal', event: 'blocked', goalSource: source, ref: goal.id, title: 'The goal needs you', text: summary, round: rounds, max: goal.maxRounds })
      this.host.tell('The goal needs you', oneLine(v.why, 140), chat, lead.id)
    } else {
      // A round that ends without a single step of work and with next to nothing said, twice running,
      // is not going anywhere. (A goal that is all writing takes no steps, but it does say a lot.)
      // What counts is the whole stretch since the last check, the team's work included: a lead that
      // only acknowledged reports did not idle if the team did the work. So: nothing at all in the
      // app's record (no step, nothing handed out, no report back) and next to nothing said.
      const noWork = !record
      const idle = noWork && report.trim().length < 600 ? (this.idle.get(goal.id) || 0) + 1 : 0
      this.idle.set(goal.id, idle)
      const stop = idle >= 2 ? 'Two rounds in a row ended with no work done, so it was stopped rather than left to spin.' : rounds >= goal.maxRounds ? `Not met after ${goal.maxRounds} ${goal.maxRounds === 1 ? 'round' : 'rounds'}.` : goal.deadline && now >= goal.deadline ? 'Time is up.' : ''
      if (stop) {
        goal.status = 'stopped'
        goal.endedAt = now
        goal.note = `${stop} Last check: ${summary}`
        this.row(chat, lead, { of: 'goal', event: 'stopped', goalSource: source, ref: goal.id, title: 'Goal stopped before it was met', text: goal.note, round: rounds, max: goal.maxRounds })
        this.host.tell('Goal stopped before it was met', oneLine(goal.note, 140), chat, lead.id)
      } else {
        goal.round++
        this.row(chat, lead, { of: 'goal', event: 'check', goalSource: source, ref: goal.id, title: `Check ${rounds} of ${goal.maxRounds}: not there yet`, text: v.next ? `${summary}\nNext: ${v.next}` : summary, round: rounds, max: goal.maxRounds })
        this.send(chat, lead, this.way(chat) + this.nudge(goal, v), { auto: { of: 'goal', ref: goal.id } })
      }
    }
    this.host.changed(chat)
  }

  /** What the lead says about the goal from inside a reply (the `goal_report` tool). */
  report(chat: Chat, me: Account, args: { state?: string; note?: string }): string {
    const goal = chat.goal
    if (!goal || goal.status !== 'active') return 'There is no goal being worked on in this chat right now, so there is nothing to report on.'
    if (this.host.lead(chat)?.id !== me.id) return 'Only the lead reports on the goal. Tell the lead what you found.'
    const state = args.state === 'met' || args.state === 'blocked' ? args.state : 'working'
    const note = String(args.note || '').trim()
    this.claims.set(goal.id, { state, note })
    if (state === 'met') {
      const check = goal.check === 'fresh' ? 'A fresh checker will assess your report and the activity record if available.' : 'This goal uses your report.'
      return `Reported. Finish your reply with what was done and how it was checked. ${check}${goal.products ? ' The required files must also pass local checks when the round ends. Viewing, listening and acceptance need separate evidence.' : ''}`
    }
    if (state === 'blocked') return 'Noted. End your reply by telling the user exactly what you need from them. The goal waits until they answer and resume it.'
    return 'Noted.'
  }

  async goalAction(chat: Chat, action: GoalAction | 'clear'): Promise<void> {
    const goal = chat.goal
    const lead = this.host.lead(chat)
    if (!goal || !lead) return
    const batch = Math.max(1, this.host.settings().goalRounds || 12)
    switch (action) {
      case 'pause':
        if (goal.status === 'active') this.pauseGoal(chat, goal, lead, 'Paused by you. The reply under way finishes; nothing new starts until you resume.')
        return
      case 'stop':
      case 'clear': {
        const live = goal.status === 'active'
        if (goal.status === 'active' || goal.status === 'paused' || goal.status === 'blocked') {
          // Marked first, so the reply that is about to be cut short is not read as a pause.
          goal.status = 'stopped'
          goal.checking = false
          goal.endedAt = Date.now()
          goal.note = 'Stopped by you.'
          this.row(chat, lead, { of: 'goal', event: 'stopped', ref: goal.id, title: 'Goal stopped', text: oneLine(goal.text, 300) })
        }
        this.forget(goal)
        if (action === 'clear') chat.goal = null
        this.host.changed(chat)
        if (live) {
          // hub.stop tells userStopped synchronously, before its first wait: that call is ours, not the user's Stop.
          this.ownStop = chat.id
          let stopping: Promise<void>
          try {
            stopping = this.host.stop(chat)
          } finally {
            this.ownStop = null
          }
          await stopping
        }
        return
      }
      case 'more':
      case 'resume': {
        if (goal.status === 'active' || goal.status === 'met') return
        // Out of rounds or time: carrying on means another batch.
        if (action === 'more' || goal.round + 1 >= goal.maxRounds) goal.maxRounds = goal.round + 1 + batch
        if (goal.deadline && goal.deadline <= Date.now()) goal.deadline = null
        const was = goal.status
        goal.status = 'active'
        goal.endedAt = undefined
        goal.note = undefined
        goal.waiting = null
        this.idle.delete(goal.id)
        this.errs.delete(goal.id)
        this.refill.delete(goal.id)
        this.limited.delete(goal.id)
        this.row(chat, lead, { of: 'goal', event: 'resumed', ref: goal.id, title: was === 'stopped' ? `Goal picked up again · up to round ${goal.maxRounds}` : 'Goal resumed', round: goal.round + 1, max: goal.maxRounds })
        this.host.changed(chat)
        // Someone in the middle of a reply, or waiting on the team, is sent back once they are free (see tick).
        this.wakeWhy.delete(goal.id)
        if (this.free(chat, lead) && !this.host.out(chat, lead)) this.sendResume(chat, goal, lead)
        else this.wake.add(goal.id)
        return
      }
    }
  }

  /**
   * Sends the lead back to a goal that is in play but has nothing under way. Carrying on after a
   * pause, a change of lead, a failed reply or a refill is not a failed check, so it uses up no round.
   */
  private sendResume(chat: Chat, goal: Goal, lead: Account, retry?: string): void {
    const why = this.wakeWhy.get(goal.id)
    this.wake.delete(goal.id)
    this.wakeWhy.delete(goal.id)
    const opening =
      why === 'lead'
        ? 'You lead this chat now, and its goal is in play. It is not met yet.'
        : why === 'retry'
          ? `Your last reply stopped with a problem before it finished${retry ? ` (${retry})` : ''}. Nothing is lost. The goal is not met yet.`
          : why === 'moved'
            ? 'The message you were on has been moved to another chat, so leave that. This chat’s goal is still in play and not met yet.'
          : why === 'sign-in'
            ? 'Your account was signed out and is signed in again, so the goal is going again. It is not met yet.'
          : why === 'refill'
            ? 'The usage allowance is back, so the goal is going again. It is not met yet.'
            : 'The user set the goal going again. It is not met yet.'
    this.host.changed(chat)
    this.send(
      chat,
      lead,
      `${this.way(chat)}<goal-check round="${goal.round + 1}" of="${goal.maxRounds}">
${opening}
Goal: ${goal.text}${goal.doneWhen ? `\nDone when: ${goal.doneWhen}` : ''}${requiredOutputs(goal)}
Look at where things stand (what the user said since, what is already done), carry on, check your work, and end with what is now done and the evidence. Call \`goal_report\` with state "met" when it is, or "blocked" if only the user can unblock it.
</goal-check>`,
      { auto: { of: 'goal', ref: goal.id } },
    )
  }

  // ───────────── loops ─────────────

  private loopOf(chat: Chat, id: string): Loop | undefined {
    return (chat.loops || []).find((l) => l.id === id)
  }

  private runner(chat: Chat, loop: Loop): Account | undefined {
    const a = this.host.account(loop.to)
    return a && !a.spawned?.gone && (!a.spawned || a.spawned.chatId === chat.id) ? a : undefined
  }

  /**
   * Starts a loop. `first` is false when whoever asked has already done the first run themselves.
   * `byAgent` is true when an agent started it on its own (loop_start): it then runs no faster than
   * every 5 minutes and, unless it said otherwise, no more than 20 times.
   */
  addLoop(chat: Chat, input: Partial<LoopInput> & { prompt: string }, first = true, byAgent = false, cause?: string[]): Loop {
    const prompt = input.prompt.trim()
    if (!prompt) throw new Error('Say what the loop should do each time.')
    const to = (input.to && this.host.account(input.to)) || this.host.lead(chat)
    if (!to) throw new Error('Add an account before starting a loop.')
    if ((chat.loops || []).filter((l) => l.status !== 'done').length >= MAX_LOOPS) throw new Error(`A chat can have up to ${MAX_LOOPS} loops going. End one first.`)
    const pace = Number(input.every)
    const every = input.every && Number.isFinite(pace) && pace > 0 ? Math.max(byAgent ? AGENT_MIN_EVERY : MIN_EVERY, Math.round(pace)) : null
    const maxRuns = Number(input.maxRuns) > 0 ? Math.round(Number(input.maxRuns)) : byAgent ? AGENT_MAX_RUNS : null
    const now = Date.now()
    const startNow = first && input.startNow !== false
    const loop: Loop = {
      id: uid('L'),
      ...(cause?.length ? { cause } : {}),
      prompt,
      to: to.id,
      every: every && Number.isFinite(every) ? every : null,
      status: 'active',
      runs: 0,
      maxRuns,
      until: input.until?.trim() || undefined,
      nextAt: startNow ? now : now + (every || OWN_PACE),
      model: input.model?.trim() || undefined,
      createdAt: now,
    }
    // Kept short so the list on the chat does not grow without end.
    chat.loops = [...(chat.loops || []).filter((l) => l.status !== 'done').concat((chat.loops || []).filter((l) => l.status === 'done').slice(-4)), loop]
    const limits = [everyLabel(loop.every), maxRuns ? `${maxRuns} ${maxRuns === 1 ? 'run' : 'runs'} at most` : '', loop.until ? `until: ${oneLine(loop.until, 80)}` : ''].filter(Boolean).join(' · ')
    this.row(chat, to, { of: 'loop', event: 'set', ref: loop.id, title: `Loop started · ${limits}`, text: prompt, max: maxRuns || undefined })
    this.host.changed(chat)
    if (startNow) this.fire(chat, loop, true)
    return loop
  }

  private loopText(chat: Chat, loop: Loop, to: Account): string {
    const lines = [
      `This message repeats by itself; this is run ${loop.runs}${loop.maxRuns ? ` of ${loop.maxRuns}` : ''}. Do it now and answer in a few lines, leading with what is new since the last run, or "No change" when nothing is.`,
      loop.until ? `It ends when this is true: ${loop.until}. When it is, call \`loop_update\` with stop set and the reason.` : 'If it no longer serves its purpose, call `loop_update` with stop set and the reason.',
      loop.every ? '' : 'It has no fixed pace: before you finish, call `loop_update` with next_in_minutes for when the next run is worth making.',
      // Only the lead holds notify_user; anyone else tells the lead.
      this.host.lead(chat)?.id === to.id ? 'If the user should know something right away, call `notify_user`.' : 'If the user should know something right away, tell the lead with `message`.',
    ].filter(Boolean)
    return `<loop id="${loop.id}" run="${loop.runs}" pace="${everyLabel(loop.every)}">
${loop.prompt}

${lines.join(' ')}
</loop>`
  }

  private fire(chat: Chat, loop: Loop, first = false): void {
    if (loop.maxRuns && loop.runs >= loop.maxRuns) {
      this.endLoop(chat, loop, 'The run limit was reached.')
      return
    }
    const to = this.runner(chat, loop)
    if (!to) {
      this.endLoop(chat, loop, 'Whoever ran it is no longer on the team.')
      return
    }
    const un = this.host.unavailable(to)
    if (un) {
      if (un.until || un.signIn) {
        // A sign-in that ended is looked for again every few minutes, and the run it holds up is then made.
        loop.nextAt = un.until ? un.until + MIN : Date.now() + SIGN_IN_LOOK
        loop.last = un.why
        this.host.changed(chat)
      } else this.pauseLoop(chat, loop, un.why, true)
      return
    }
    // A run never barges into a conversation: it waits for the agent to be free, and for a goal's
    // check to come back, since the lead's next round follows straight from it.
    if (!this.free(chat, to)) return
    if (chat.goal?.checking && this.host.lead(chat)?.id === to.id) return
    const started = Date.now()
    loop.runs++
    loop.running = true
    loop.lastAt = started
    loop.nextAt = null
    this.plans.delete(loop.id)
    if (!first) this.row(chat, to, { of: 'loop', event: 'run', ref: loop.id, title: `Run ${loop.runs}${loop.maxRuns ? ` of ${loop.maxRuns}` : ''} · ${everyLabel(loop.every)}`, text: loop.prompt, round: loop.runs, max: loop.maxRuns || undefined })
    // Charge a bounded attempt before dispatch so an abrupt exit cannot
    // silently reset its budget during the normal chat-save debounce.
    this.host.changed(chat, !!loop.maxRuns)
    this.send(chat, to, this.loopText(chat, loop, to), { auto: { of: 'loop', ref: loop.id }, run: this.host.loopRun(to, loop.model), onDone: (ev) => this.ran(chat, loop, started, ev) })
  }

  private ran(chat: Chat, loop: Loop, started: number, ev: TurnEnd): void {
    loop.running = false
    const plan = this.plans.get(loop.id)
    this.plans.delete(loop.id)
    if (!this.host.chat(chat.id) || !(chat.loops || []).includes(loop)) return
    const to = this.runner(chat, loop)
    const now = Date.now()
    const next = (ms: number): void => void (loop.nextAt = Math.max(now + 5000, ms))
    if (loop.status !== 'active') {
      // Paused or ended while it ran.
    } else if (ev.status === 'interrupted') {
      this.pauseLoop(chat, loop, 'Paused when you stopped it.')
      return
    } else if (ev.status === 'error') {
      if (loop.maxRuns && loop.runs >= loop.maxRuns) {
        loop.last = oneLine(ev.error || 'The reply stopped.', 160)
        this.endLoop(chat, loop, 'The last allowed run failed. ' + loop.last)
        return
      }
      const un = to ? this.host.unavailable(to) : null
      const fails = (this.fails.get(loop.id) || 0) + 1
      this.fails.set(loop.id, fails)
      if (ev.reason === 'limit' && un?.until) {
        loop.last = un.why
        next(un.until + MIN)
      } else if (ev.signedOut && un?.signIn) {
        loop.last = un.why
        next(now + SIGN_IN_LOOK)
      } else if (ev.reason === 'limit' || ev.reason === 'auth' || fails >= 2) {
        this.pauseLoop(chat, loop, ev.reason === 'limit' ? `${to?.name || 'The agent'} ran out of allowance.` : ev.reason === 'auth' ? `${to?.name || 'The agent'} is signed out.` : `Two runs in a row failed: ${oneLine(ev.error || 'the reply stopped', 160)}`, true)
        return
      } else {
        loop.last = `Run ${loop.runs} failed: ${oneLine(ev.error || 'the reply stopped', 120)}`
        next(started + (loop.every || OWN_PACE))
      }
    } else {
      this.fails.delete(loop.id)
      loop.last = oneLine(ev.resultText, 160) || undefined
      if (plan?.stop) {
        this.endLoop(chat, loop, plan.reason || (loop.until ? `Its stop condition was met: ${loop.until}` : 'The agent ended it.'))
        return
      }
      if (loop.maxRuns && loop.runs >= loop.maxRuns) {
        this.endLoop(chat, loop, `It ran ${loop.runs} ${loop.runs === 1 ? 'time' : 'times'}, as asked.`)
        return
      }
      if (plan?.nextIn) next(now + plan.nextIn)
      else if (loop.every) {
        // A run that took longer than the pace is followed by the next one after a short breath.
        const due = started + loop.every
        next(due > now ? due : now + Math.min(loop.every, this.wait(30_000)))
      } else next(now + OWN_PACE)
    }
    this.host.changed(chat)
  }

  private pauseLoop(chat: Chat, loop: Loop, note: string, tell = false): void {
    loop.status = 'paused'
    loop.nextAt = null
    loop.note = note
    const to = this.runner(chat, loop) || this.host.lead(chat)
    if (to) this.row(chat, to, { of: 'loop', event: 'paused', ref: loop.id, title: 'Loop paused', text: note })
    this.host.changed(chat)
    if (tell) this.host.tell('Loop paused', `${oneLine(loop.prompt, 60)}: ${note}`, chat, to?.id)
  }

  private endLoop(chat: Chat, loop: Loop, note: string): void {
    loop.status = 'done'
    loop.running = false
    loop.nextAt = null
    loop.note = note
    this.plans.delete(loop.id)
    this.fails.delete(loop.id)
    const to = this.runner(chat, loop) || this.host.lead(chat)
    if (to) this.row(chat, to, { of: 'loop', event: 'done', ref: loop.id, title: `Loop ended after ${loop.runs} ${loop.runs === 1 ? 'run' : 'runs'}`, text: note, round: loop.runs })
    this.host.changed(chat)
    this.host.tell('Loop ended', `${oneLine(loop.prompt, 60)}: ${note}`, chat, to?.id)
  }

  updateLoop(chat: Chat, id: string, patch: Partial<Pick<Loop, 'prompt' | 'every' | 'maxRuns' | 'until'>> & { status?: 'active' | 'paused' }): void {
    const loop = this.loopOf(chat, id)
    if (!loop) throw new Error('That loop no longer exists.')
    const now = Date.now()
    if (patch.prompt !== undefined && patch.prompt.trim()) loop.prompt = patch.prompt.trim()
    if (patch.until !== undefined) loop.until = patch.until?.trim() || undefined
    if (patch.maxRuns !== undefined) loop.maxRuns = Number(patch.maxRuns) > 0 ? Math.round(Number(patch.maxRuns)) : null
    const pace = Number(patch.every)
    // A pace that is not a number is left as it was rather than turned into NaN.
    if (patch.every !== undefined && (!patch.every || (Number.isFinite(pace) && pace > 0))) {
      loop.every = patch.every ? Math.max(MIN_EVERY, Math.round(pace)) : null
      if (loop.status === 'active' && !loop.running) loop.nextAt = Math.max(now + 5000, (loop.lastAt || now) + (loop.every || OWN_PACE))
    }
    if (patch.status === 'paused' && loop.status === 'active') {
      this.pauseLoop(chat, loop, 'Paused by you.')
      return
    }
    if (patch.status === 'active' && loop.status !== 'active') {
      if (loop.maxRuns && loop.runs >= loop.maxRuns) loop.maxRuns = loop.runs + 1
      loop.status = 'active'
      loop.note = undefined
      this.fails.delete(loop.id)
      if (!loop.running) loop.nextAt = now
      const to = this.runner(chat, loop)
      if (to) this.row(chat, to, { of: 'loop', event: 'resumed', ref: loop.id, title: `Loop going again · ${everyLabel(loop.every)}` })
    }
    this.host.changed(chat)
  }

  /** What a message set up here waits while that message is being moved to another chat. */
  holdFor(chat: Chat, goalId: string | null, loops: string[]): void {
    const goal = chat.goal
    const lead = this.host.lead(chat)
    const why = 'Paused while the message it came from is moved to another chat.'
    if (goal && lead && goal.id === goalId && goal.status === 'active') this.pauseGoal(chat, goal, lead, why)
    for (const l of chat.loops || []) if (loops.includes(l.id) && l.status === 'active') this.pauseLoop(chat, l, why)
  }

  /** And goes once the message has. Nobody is stopped by this: that has been done, for this message's own work alone. */
  dropFor(chat: Chat, goalId: string | undefined, loops: string[]): void {
    const goal = chat.goal
    const lead = this.host.lead(chat)
    if (goal && goal.id === goalId && goal.status !== 'met') {
      goal.status = 'stopped'
      goal.checking = false
      goal.endedAt = Date.now()
      if (lead) this.row(chat, lead, { of: 'goal', event: 'stopped', ref: goal.id, title: 'Goal went with its message to another chat', text: oneLine(goal.text, 300) })
      this.forget(goal)
      chat.goal = null
      this.host.changed(chat)
    }
    for (const id of loops) this.removeLoop(chat, id)
  }

  removeLoop(chat: Chat, id: string): void {
    const loop = this.loopOf(chat, id)
    if (!loop) return
    chat.loops = (chat.loops || []).filter((l) => l !== loop)
    this.plans.delete(id)
    this.fails.delete(id)
    this.host.changed(chat)
  }

  /** Ends every loop that is still going in a chat. Returns how many there were. */
  stopLoops(chat: Chat): number {
    const live = (chat.loops || []).filter((l) => l.status !== 'done')
    for (const l of live) this.endLoop(chat, l, 'Ended by you.')
    return live.length
  }

  runLoop(chat: Chat, id: string): void {
    const loop = this.loopOf(chat, id)
    if (!loop) throw new Error('That loop no longer exists.')
    if (loop.running) return
    if (loop.status !== 'active') {
      if (loop.maxRuns && loop.runs >= loop.maxRuns) loop.maxRuns = loop.runs + 1
      loop.status = 'active'
      loop.note = undefined
    }
    loop.nextAt = Date.now()
    this.host.changed(chat)
    this.fire(chat, loop)
  }

  /** What an agent says about a loop from inside a run (the `loop_update` tool). */
  loopUpdate(chat: Chat, me: Account, args: { id?: string; next_in_minutes?: number; stop?: boolean; reason?: string }): string {
    const live = (chat.loops || []).filter((l) => l.status === 'active')
    // Without an id only a loop that runs on the caller is meant: never someone else's.
    const mine = live.filter((l) => l.to === me.id)
    const loop = args.id ? live.find((l) => l.id === args.id) : mine.find((l) => l.running) || (mine.length === 1 ? mine[0] : undefined)
    if (!loop) return args.id ? `There is no loop ${args.id} going in this chat.` : mine.length ? `Say which loop by id: ${mine.map((l) => `${l.id} ("${oneLine(l.prompt, 50)}")`).join(', ')}.` : 'No loop of yours is going in this chat. Pass the id to mean another one.'
    const reason = String(args.reason || '').trim()
    if (args.stop) {
      // During a run the ending waits for the reply to finish, so its last words are kept.
      if (loop.running) this.plans.set(loop.id, { stop: true, reason: reason || undefined })
      else this.endLoop(chat, loop, reason || 'The agent ended it.')
      return `Loop ${loop.id} ends${loop.running ? ' when this reply does' : ' now'}. Say in your reply why it ended.`
    }
    const mins = Number(args.next_in_minutes)
    if (!Number.isFinite(mins) || mins <= 0) return 'Pass next_in_minutes (1 to 1440) for when the next run is due, or stop to end the loop.'
    const ms = Math.max(MIN, Math.min(24 * 60 * MIN, Math.round(mins * MIN)))
    if (loop.running) this.plans.set(loop.id, { nextIn: ms })
    else {
      loop.nextAt = Date.now() + ms
      this.host.changed(chat)
    }
    return `The next run of loop ${loop.id} is in ${span(ms)}.`
  }

  /** The loops of a chat in a few lines, for an agent that asks. */
  loopsText(chat: Chat): string {
    const live = (chat.loops || []).filter((l) => l.status !== 'done')
    if (!live.length) return 'No loop is going in this chat.'
    return live.map((l) => `${l.id} · ${l.status}${l.running ? ', running now' : ''} · ${everyLabel(l.every)} · run ${l.runs}${l.maxRuns ? ` of ${l.maxRuns}` : ''}${l.until ? ` · until: ${l.until}` : ''} · "${oneLine(l.prompt, 120)}"`).join('\n')
  }

  private tick(): void {
    const now = Date.now()
    for (const chat of this.host.chats()) {
      // A task nobody is working on any more is closed and reported, so nothing waits on it for ever.
      try {
        this.host.sweep?.(chat)
      } catch (e) {
        console.error('[sweep]', (e as Error).message)
      }
      const goal = chat.goal
      const handing = this.handing.get(chat.id)
      if (handing && (this.host.lead(chat)?.id === handing.to || now - handing.at >= 60_000)) this.handing.delete(chat.id)
      // A goal that waits for its lead's allowance carries on by itself when the allowance is back.
      if (goal?.status === 'paused' && this.refill.has(goal.id)) {
        const lead = this.host.lead(chat)
        const since = this.limited.get(goal.id) || now
        if (lead && !this.host.unavailable(lead) && this.free(chat, lead) && now - since > this.wait(2 * MIN)) goal.waiting === 'sign-in' ? this.revive(chat, goal, lead, `Goal going again: ${lead.name} is signed in`, 'sign-in') : this.revive(chat, goal, lead, 'Goal going again: the allowance is back', 'refill')
      }
      if (goal?.status === 'active' && !goal.checking) {
        const lead = this.host.lead(chat)
        // An active goal always has something under way: the lead replying, the team working, a check
        // being made, or one owed. One with none of those has fallen through a crack and would sit
        // there for ever, looking busy: it is paused, never sent back by itself.
        const idleLead = !!lead && this.free(chat, lead)
        const hold = lead && idleLead ? this.holding(chat, goal, lead) : null
        const still = idleLead && !hold
        const retry = this.retryAt.get(goal.id)
        const out = this.limited.get(goal.id)
        this.mark(chat, goal, retry ? 'retry' : hold === 'team' ? 'team' : null)
        if (lead && idleLead && out !== undefined) {
          // The lead ran out of allowance and the app was to replace it. Nobody took over in time:
          // the goal waits for the refill. (If the allowance is back already, the lead carries on.)
          if (now - out > this.wait(HANDOVER_WAIT_MS)) {
            this.limited.delete(goal.id)
            if (this.host.unavailable(lead)) this.pauseForRefill(chat, goal, lead)
            else {
              this.wake.add(goal.id)
              this.wakeWhy.set(goal.id, 'refill')
            }
          }
        } else if (lead && idleLead && retry) {
          // A reply failed for a passing reason: the lead is sent back to carry on, without using a round.
          if (now >= retry.at) {
            this.retryAt.delete(goal.id)
            this.adrift.delete(goal.id)
            this.wakeWhy.set(goal.id, 'retry')
            this.sendResume(chat, goal, lead, retry.why)
          }
        } else if (!still) this.adrift.delete(goal.id)
        else if (goal.deadline && now >= goal.deadline) {
          // Time ran out between rounds.
          this.adrift.delete(goal.id)
          this.due.delete(goal.id)
          goal.status = 'stopped'
          goal.endedAt = now
          goal.note = 'Time is up.'
          this.row(chat, lead, { of: 'goal', event: 'stopped', ref: goal.id, title: 'Goal stopped before it was met', text: goal.note })
          this.host.changed(chat)
          this.host.tell('Goal stopped before it was met', 'Time is up.', chat, lead.id)
        } else if (this.wake.has(goal.id)) {
          // Resumed while the lead was busy, and now it is free.
          this.adrift.delete(goal.id)
          this.sendResume(chat, goal, lead)
        } else if (!this.adrift.has(goal.id)) this.adrift.set(goal.id, now)
        else if (this.due.has(goal.id)) {
          // A check is owed and the lead is free with nothing out: make it (normally the end of the
          // lead's next reply does this; this is the safety net).
          if (now - (this.adrift.get(goal.id) || now) > this.wait(DUE_GRACE_MS)) {
            const due = this.due.get(goal.id)!
            this.adrift.delete(goal.id)
            this.due.delete(goal.id)
            void this.check(chat, goal, lead, due)
          }
        } else if (now - (this.adrift.get(goal.id) || now) > this.wait(ADRIFT_MS)) {
          this.adrift.delete(goal.id)
          this.pauseGoal(chat, goal, lead, 'Paused because nothing was under way on it. Resume to carry on.')
          this.host.tell('Goal paused', 'Nothing was under way on the goal, so it was paused rather than left looking busy. Resume to carry on.', chat, lead.id)
        }
      } else if (goal) this.adrift.delete(goal.id)
      if (!chat.loops?.length) continue
      for (const loop of chat.loops) {
        if (loop.status !== 'active' || loop.running || !loop.nextAt || loop.nextAt > now) continue
        try {
          this.fire(chat, loop)
        } catch (e) {
          console.error('[loop]', (e as Error).message)
        }
      }
    }
  }
}
