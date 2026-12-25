// Work that goes on after an agent's reply has ended because something it started itself still runs. The program wakes the
// agent when that ends; this makes sure the task stays open until then, and that it never stays open for nothing.
import { jobWords, waitsFor, type OwnJob } from '@shared/own-work'
import { incompleteReport, saysDone } from '@shared/outcome'
import type { AgentSession, Pending, TurnEnd } from './session'

/** The program says at once when something ended; this long after, the app wakes the agent itself. */
const GRACE_MS = 15_000

interface Wait {
  session: AgentSession
  taskId?: string
  ids: Set<string>
  what: string
  timer?: NodeJS.Timeout
}

export interface OwnHost {
  wait(ms: number): number
  /** Whether the agent may still be woken for this (its task is open, the chat is there and was not stopped). */
  open(session: AgentSession, taskId?: string): boolean
  wake(session: AgentSession, text: string, taskId?: string): void
}

export class OwnWork {
  private readonly all = new Map<string, Wait>()
  constructor(private host: OwnHost) {}

  private key(session: AgentSession, taskId?: string): string {
    return `${session.key}|${taskId || ''}`
  }

  /** Something this agent started itself keeps its work, or this one task, open. */
  waits(sessionKey: string, taskId?: string): boolean {
    return taskId === undefined ? [...this.all.values()].some((w) => w.session.key === sessionKey) : this.all.has(`${sessionKey}|${taskId}`)
  }

  /**
   * A reply ended. True when it is not the end of the work: something it started for it still runs, and it did not close
   * with the line every finished report begins with ("Outcome: …"), which is how an agent says it waits for nothing more.
   */
  turnEnded(session: AgentSession, pending: Pending, ev: TurnEnd): boolean {
    if (ev.status !== 'done' || pending.kind === 'ask' || (ev.resultText.trim() && (saysDone(ev.resultText) || incompleteReport(ev.resultText)))) return false
    const now = Date.now()
    const jobs = session.jobs.filter((j) => (j.taskId || '') === (pending.taskId || '') && waitsFor(j, now))
    if (!jobs.length) return false
    const w: Wait = { session, taskId: pending.taskId, ids: new Set(jobs.map((j) => j.id)), what: jobWords(jobs) }
    this.drop(session, pending.taskId)
    this.all.set(this.key(session, pending.taskId), w)
    this.arm(w)
    this.show(session)
    return true
  }

  /** The agent is back at it: whatever it still waits for is looked at again when this reply ends. */
  drop(session: AgentSession, taskId?: string): void {
    const k = this.key(session, taskId)
    clearTimeout(this.all.get(k)?.timer)
    if (this.all.delete(k)) this.show(session)
  }

  /** The agent was stopped, or is gone. */
  forget(sessionKey: string): void {
    for (const w of [...this.all.values()]) if (w.session.key === sessionKey) this.drop(w.session, w.taskId)
  }

  /** What runs in its program changed. */
  changed(session: AgentSession): void {
    const mine = [...this.all.values()].filter((w) => w.session === session)
    for (const w of mine) this.arm(w)
    if (mine.length) this.show(session)
  }

  dispose(): void {
    for (const w of this.all.values()) clearTimeout(w.timer)
    this.all.clear()
  }

  private running(w: Wait): OwnJob[] {
    return w.session.jobs.filter((j) => w.ids.has(j.id))
  }

  /** Looks again when the last of it is over its time, or shortly after nothing of it runs any more. */
  private arm(w: Wait): void {
    clearTimeout(w.timer)
    const now = Date.now()
    const jobs = this.running(w).filter((j) => waitsFor(j, now))
    const ms = jobs.length ? Math.max(...jobs.map((j) => j.since + j.wait)) - now : GRACE_MS
    w.timer = setTimeout(() => this.due(w), this.host.wait(ms) + 5)
    w.timer.unref?.()
  }

  private due(w: Wait): void {
    if (this.all.get(this.key(w.session, w.taskId)) !== w) return
    const left = this.running(w)
    // Waited for once, and not again.
    for (const j of left) j.wait = 0
    this.drop(w.session, w.taskId)
    if (!this.host.open(w.session, w.taskId)) return
    const owed = w.taskId ? ' Your next message is what goes back to whoever gave you this task.' : ''
    this.host.wake(w.session, left.length
      ? `<own-command status="still running">\n${jobWords(left)} is still running after ${Math.round((Date.now() - left[0].since) / 60_000)} minutes. Nobody waits for it any longer. Look at what it has done so far, stop it if it is of no more use, and finish without it.${owed}\n</own-command>`
      : `<own-command status="ended">\nWhat you were waiting for is no longer running: ${w.what}. Read its output, or start it again if it was cut short, and finish what is left.${owed}\n</own-command>`, w.taskId)
  }

  private show(session: AgentSession): void {
    const now = [...this.all.values()].filter((w) => w.session === session).flatMap((w) => this.running(w))
    session.inform({ waitsFor: now.length ? now.map((j) => ({ what: j.what, since: j.since })) : undefined })
  }
}
