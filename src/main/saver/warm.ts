// A large conversation at rest is kept warm. The provider lets one go an hour after its last request, and the next message
// then writes all of it anew, at forty times the price of reading it. One tiny question on a copy, shortly before that,
// starts the hour again: nothing is added to the conversation, and nothing in it is lost.
//
// From 728 recorded conversations (222,000 steps, 13 to 27 Dec 2026): what rests of over an hour cost was 14 % of everything.
// Asking three times, from 100,000 tokens on, takes back 1,585 of 4,049 dollars at list prices and costs 410: 4.2 % of all use.
// More questions bring little more, and would go on through every night.
import type { Account, Chat, Item } from '@shared/types'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../providers/types'

type TurnEnd = Extract<RuntimeEvent, { type: 'turn-end' }>

/** A conversation that rests, and may be kept warm. */
export interface Resting {
  key: string
  /** Its last request, as far as is known for sure. */
  last: number
  tokens: number
}

export interface WarmHost {
  /** What rests right now and may be asked: looked at again right before each question. */
  resting(): Resting[]
  /** Asks. What it read again and what it had to write; null when it did not come about. */
  ask(key: string): Promise<{ read: number; written: number } | null>
}

export const ASK = 'Nothing to do: the app only keeps this conversation at hand. Answer with the one word ok.'

export class KeepWarm {
  /** After this long without a request. The answer that came last may have taken minutes, and they count. */
  static everyMs = 50 * 60_000
  /** Later than this it may be gone already, and a question would write it all anew: the very thing it is there to spare. */
  static lateMs = 56 * 60_000
  static most = 3
  static lookMs = 60_000

  private seen = new Map<string, { last: number; at: number; n: number }>()
  private timer?: ReturnType<typeof setInterval>
  private asking = false
  /** Questions that read little and wrote much. Two of them, and it is over until the app starts again. */
  private misses = 0
  /** What was asked, for the usage page's words and the checks. */
  asked = 0

  constructor(private host: WarmHost) {}

  start(): void {
    this.timer ??= setInterval(() => void this.look(), KeepWarm.lookMs)
    this.timer.unref?.()
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
    this.misses = 2
  }

  private due(r: Resting, now: number): boolean {
    let s = this.seen.get(r.key)
    if (!s || s.last !== r.last) this.seen.set(r.key, (s = { last: r.last, at: r.last, n: 0 }))
    // The computer slept, or the app was closed meanwhile: it is cold, and stays so until somebody needs it.
    if (now - s.at > KeepWarm.lateMs) s.n = KeepWarm.most
    return s.n < KeepWarm.most && now - s.at >= KeepWarm.everyMs
  }

  /** One after another: a program is started for each. */
  async look(): Promise<void> {
    if (this.asking || this.misses > 1) return
    this.asking = true
    try {
      const first = this.host.resting()
      for (const k of this.seen.keys()) if (!first.some((r) => r.key === k)) this.seen.delete(k)
      // The largest first: with it the most is at stake.
      for (const { key } of first.filter((r) => this.due(r, Date.now())).sort((a, b) => b.tokens - a.tokens)) {
        const r = this.host.resting().find((x) => x.key === key)
        if (!r || !this.due(r, Date.now()) || this.misses > 1) continue
        const s = this.seen.get(key)!
        s.n++
        s.at = Date.now()
        this.asked++
        const got = await this.host.ask(key).catch(() => null)
        // Not answered, or not from what was kept: this one is left alone.
        if (!got || got.read < r.tokens / 2) s.n = KeepWarm.most
        if (got && got.written > r.tokens / 2) this.misses++
      }
    } finally {
      this.asking = false
    }
  }
}

/** From this size on. Under it a cold start costs less than a dollar, and most small conversations are never taken up again. */
export const LARGE = 100_000

/**
 * The last request of a conversation that the provider keeps for an hour, or 0. Its last reply says so itself: it wrote at the
 * price of an hour, and on the plan. On usage credits or an API key the time is five minutes, and a question would be billed.
 */
export function keptSince(items: Item[]): number {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'turn') return it.status === 'done' && it.usage?.cacheWrite1h && it.usage.paid === 'plan' ? it.ts : 0
  }
  return 0
}

/** One question to a copy of a conversation, with a program of its own that is gone after it. */
export function askCopy(chat: Chat, account: Account, make: (chat: Chat, account: Account, host: RuntimeHost) => AgentRuntime, used: (end: TurnEnd, model?: string) => void, ms = 90_000): Promise<{ read: number; written: number } | null> {
  return new Promise((ok) => {
    let runtime: AgentRuntime | undefined
    let model: string | undefined
    let over = false
    const end = (r: { read: number; written: number } | null): void => {
      if (over) return
      over = true
      clearTimeout(timer)
      runtime?.dispose()
      ok(r)
    }
    const timer = setTimeout(() => end(null), ms)
    timer.unref?.()
    try {
      runtime = make(chat, account, {
        emit: (ev) => {
          if (over) return
          if (ev.type === 'session' && 'model' in ev && typeof ev.model === 'string') model = ev.model
          if (ev.type === 'exit') return end(null)
          if (ev.type !== 'turn-end') return
          used(ev, model)
          end(ev.usage ? { read: ev.usage.cacheRead, written: ev.usage.cacheWrite + ev.usage.input } : null)
        },
        askPermission: async () => ({ decision: 'deny', auto: true }),
        askQuestion: async () => null,
        reviewCheckpoints: () => false,
      } as RuntimeHost)
      if (over) runtime.dispose()
      else runtime.send({ text: ASK, origin: { kind: 'human' } } as Parameters<AgentRuntime['send']>[0])
    } catch {
      end(null)
    }
  })
}
