// How long an agent really worked, for the time limit on a task (src/shared/runaway.ts). Wall-clock time says little
// about that: a task waits for the person, for another agent, for allowance, or for a build that takes an hour, and the
// computer may sleep in between. Counted here is the model at work and its steps, each silence for STEP_MS at most.
// Pure: every moment is handed in, so the engine and the checks share it.

/** The most that one step counts, however long it runs, and the most that one silence of the model counts. */
export const STEP_MS = 2 * 60_000

/** One agent's clock. It is read when something happens, so it needs no timer and a computer asleep adds nothing. */
export class WorkClock {
  /** Up to here the time is counted. */
  private at = 0
  /** And from there it runs on until here at most, unless something happens before. */
  private until = 0
  private on = false
  /** The person is asked something: nothing counts until they answered. */
  private asking = false
  /** Steps under way. True once the step itself runs, false while the model still writes it. */
  private steps = new Map<string, boolean>()
  private ms = 0

  private count(now: number): void {
    this.ms += Math.max(0, Math.min(now, this.until) - this.at)
    this.at = now
    // A clock set back must not leave more ahead than one silence is worth.
    this.until = Math.min(this.until, now + STEP_MS)
  }

  private run(now: number): void {
    this.count(now)
    if (this.on && !this.asking) this.until = now + STEP_MS
  }

  /** A turn begins. */
  start(now: number): void {
    this.stop(now)
    this.on = true
    this.run(now)
  }

  /** It ended. What was counted stays until it is taken. */
  stop(now: number): void {
    this.count(now)
    this.on = this.asking = false
    this.steps.clear()
    this.until = now
  }

  /** The model said, thought or wrote something. */
  alive(now: number): void {
    this.run(now)
  }

  /** The program said what it is doing. During a step that is the step's own word, which gives it no more time. */
  status(now: number): void {
    if (this.steps.size) this.count(now)
    else this.run(now)
  }

  /** A step begins. `inside`: the step it is part of, which is then a helper at work and no single step any more. */
  step(id: string, now: number, inside?: string): void {
    if (inside) this.steps.delete(inside)
    this.steps.set(id, false)
    this.run(now)
  }

  /** The step is written and runs from now on. Said again for the same step, it changes nothing. */
  runs(id: string, now: number): void {
    if (this.steps.get(id) !== false) return this.count(now)
    this.steps.set(id, true)
    this.run(now)
  }

  /** A step ended: the model goes on, unless another one still runs beside it. */
  ended(id: string, now: number): void {
    this.steps.delete(id)
    if (this.steps.size) this.count(now)
    else this.run(now)
  }

  /** It waits for something that is not its own work (another agent, a lost connection), until it is heard of again. */
  waits(now: number): void {
    this.count(now)
    this.until = now
  }

  /** The person is asked something (a permission, a question, a sign-in), or has answered. */
  asked(open: boolean, now: number): void {
    if (this.asking === open) return
    this.count(now)
    this.asking = open
    if (open) this.until = now
    else this.run(now)
  }

  /** What was counted since the last time this was asked, in milliseconds. */
  take(now: number): number {
    this.count(now)
    const ms = this.ms
    this.ms = 0
    return ms
  }
}
