// A teammate's question to someone who is at work, answered by a copy of that agent's conversation. The copy may only read,
// has a program of its own, and is thrown away with the answer: the work goes on and never hears of it.
// (The person's own questions on the side, with their thread and window, are side.ts.)
import type { Account, Chat } from '@shared/types'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from './providers/types'
import { SIDE_NO } from './side'
import { uid } from './util'

type TurnEnd = Extract<RuntimeEvent, { type: 'turn-end' }>

export interface AsideHost {
  /** A program that carries on a copy of this agent's conversation, reading only. `key` is its own. */
  runtime(chat: Chat, of: Account, host: RuntimeHost, key: string): AgentRuntime
  closed(key: string): void
  used(chat: Chat, of: Account, end: TurnEnd, model: string | undefined): void
  allowance(of: Account, usage: Extract<RuntimeEvent, { type: 'usage' }>['usage']): void
}

export type AsideEnd = { answer: string } | { why: 'limit' | 'stopped' | 'failed' }
interface Run { chat: Chat; of: Account; text: string; end(e: AsideEnd): void; start(): void; started?: boolean }

export class Asides {
  /** Not a sound for this long, or no answer after the second, and it is given up. */
  static quietMs = 100_000
  static longestMs = 5 * 60_000
  /** This many programs at once; more questions wait for one of them to end. */
  static most = 3

  private runs = new Set<Run>()

  constructor(private host: AsideHost) {}

  ask(chat: Chat, of: Account, text: string): { done: Promise<AsideEnd>; stop(): void } {
    let run!: Run
    const done = new Promise<AsideEnd>((resolve) => { run = this.make(chat, of, text, resolve) })
    this.runs.add(run)
    this.next()
    return { done, stop: () => run.end({ why: 'stopped' }) }
  }

  private next(): void {
    const all = [...this.runs]
    let free = Asides.most - all.filter((r) => r.started).length
    for (const r of all) if (!r.started && free-- > 0) r.start()
  }

  private make(chat: Chat, of: Account, text: string, resolve: (e: AsideEnd) => void): Run {
    const key = `aside:${chat.id}:${uid()}`
    let program: AgentRuntime | null = null
    let model: string | undefined
    let said = ''
    let over = false
    let quiet: ReturnType<typeof setTimeout> | undefined
    let longest: ReturnType<typeof setTimeout> | undefined
    const end = (e: AsideEnd): void => {
      if (over) return
      over = true
      clearTimeout(quiet)
      clearTimeout(longest)
      this.runs.delete(run)
      if (program) {
        if (!('answer' in e)) void program.interrupt().catch(() => undefined)
        program.dispose()
        this.host.closed(key)
      }
      resolve(e)
      this.next()
    }
    const listen = (): void => {
      clearTimeout(quiet)
      quiet = setTimeout(() => end({ why: 'failed' }), Asides.quietMs)
      quiet.unref?.()
    }
    const heard = (ev: RuntimeEvent): void => {
      if (over) return
      listen()
      if (ev.type === 'session') model = ev.model || model
      else if (ev.type === 'usage') this.host.allowance(of, ev.usage)
      else if (ev.type === 'text-end') said = ev.text || said
      else if (ev.type === 'exit') end({ why: 'failed' })
      else if (ev.type === 'turn-end') {
        this.host.used(chat, of, ev, model)
        const answer = ev.resultText.trim() || said.trim()
        end(ev.status === 'done' && answer ? { answer } : { why: ev.reason === 'limit' ? 'limit' : 'failed' })
      }
    }
    const run: Run = {
      chat, of, text, end,
      start: () => {
        run.started = true
        try {
          program = this.host.runtime(chat, of, {
            emit: heard,
            // Nobody is asked anything for an answer that may only read.
            askPermission: async () => ({ decision: 'deny', note: SIDE_NO, auto: true }),
            askQuestion: async () => null,
            reviewCheckpoints: () => false,
          }, key)
          longest = setTimeout(() => end({ why: 'failed' }), Asides.longestMs)
          longest.unref?.()
          listen()
          program.send({ text, origin: { kind: 'peer', name: 'a teammate' } })
        } catch (e) {
          console.error('[aside]', (e as Error).message)
          end({ why: 'failed' })
        }
      },
    }
    return run
  }

  dispose(): void {
    for (const r of [...this.runs]) r.end({ why: 'stopped' })
  }
}
