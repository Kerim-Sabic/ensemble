// "Restart when the team is done" (Ensemble 10.0): the person asks once, the restart into a version that is ready comes at the
// first quiet moment. Never by itself: a window that opens over a film or a talk is worse than an update a day later.
//
// Quiet is: nobody in the team is at work or waits for the person, the Operator has no errand, and nobody has touched the
// computer for a moment. All of it for a while without a break, because between two agents, one handing over to the next,
// there is a moment that looks the same.
import type { UpdateWait } from '../shared/types'

/** What is going on, as the app sees it right now. */
export interface UnderWay {
  /** Agents at work, with something still to read, or waiting for something they started. */
  agents: number
  /** How many of them wait for the person: a question, a permission, a sign-in. */
  asks: number
  /** The Operator has an errand, or one waits for it. */
  errand: boolean
  /** Since the last key or mouse movement on this computer, in milliseconds. */
  idle: number
}

export const QUIET = { every: 5_000, calm: 20_000, idle: 20_000 }

/** What the restart waits for, null when nothing. The one that needs the person comes first: only they can end it. */
export function waitsFor(n: UnderWay): UpdateWait | null {
  if (n.asks > 0) return { for: 'you', agents: n.asks }
  if (n.agents > 0) return { for: 'agents', agents: n.agents }
  if (n.errand) return { for: 'errand' }
  return null
}

interface Options {
  now(): UnderWay
  /** Is a version ready to be installed? Without one it waits for that too: a newer one may just be on its way. */
  ready(): boolean
  restart(): void | Promise<void>
  /** What the window is told: null when no restart is asked for. */
  show(wait: UpdateWait | null): void
  log?(what: unknown): void
  schedule?(fn: () => void, ms: number): () => void
}

const later = (fn: () => void, ms: number): (() => void) => {
  const t = setTimeout(fn, ms)
  t.unref?.()
  return () => clearTimeout(t)
}

export class QuietRestart {
  private cancel?: () => void
  private calmFor = 0
  private said = ''
  on = false

  constructor(private o: Options) {}

  ask(): void {
    if (this.on) return
    this.on = true
    this.calmFor = 0
    this.look()
  }

  /** The person changed their mind, a restart is under way, or there is nothing to install any more. */
  forget(): void {
    this.cancel?.()
    this.cancel = undefined
    if (!this.on) return
    this.on = false
    this.say(null)
  }

  private say(wait: UpdateWait | null): void {
    const s = JSON.stringify(wait)
    if (s === this.said) return
    this.said = s
    this.o.show(wait)
  }

  private look(): void {
    this.cancel = undefined
    if (!this.on) return
    let wait: UpdateWait | null
    let still = false
    try {
      const now = this.o.now()
      wait = waitsFor(now)
      still = now.idle >= QUIET.idle
    } catch (error) {
      // Not known is not quiet.
      this.o.log?.(error)
      wait = { for: 'agents', agents: 0 }
    }
    this.calmFor = wait || !this.o.ready() ? 0 : this.calmFor + QUIET.every
    if (this.calmFor > QUIET.calm && still) {
      this.forget()
      void Promise.resolve(this.o.restart()).catch((error) => this.o.log?.(error))
      return
    }
    this.say(wait ?? { for: 'moment' })
    this.cancel = (this.o.schedule ?? later)(() => this.look(), QUIET.every)
  }
}
