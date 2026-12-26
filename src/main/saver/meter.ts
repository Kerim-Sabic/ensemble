// What a reply did to an agent's conversation, step by step, from the provider's own figures.
//
// Saved tokens are an estimate and are kept low on purpose: characters are counted as tokens at 3 to 1 (measured on real
// steps: 2.1 to 1, so more was saved), what the agent then looked up in the whole text is taken off again, and what
// was saved is forgotten when its program is let go or the conversation is summarised.
import type { TurnContext } from '@shared/saver'

const CHARS = 3

export class StepMeter {
  private ids = new Set<string>()
  private c: Required<Pick<TurnContext, 'steps' | 'last' | 'peak' | 'summaries' | 'results' | 'chars' | 'short' | 'keptOut' | 'notReread'>> = StepMeter.none()
  /** Tokens left out of the conversation as it stands, and those not yet past their first step. */
  private held = 0
  private fresh = 0

  private static none() {
    return { steps: 0, last: 0, peak: 0, summaries: 0, results: 0, chars: 0, short: 0, keptOut: 0, notReread: 0 }
  }

  /** One request to the model. Its message comes in several parts with one id, and counts once. */
  step(message: { id?: string; usage?: Record<string, unknown> } | undefined): void {
    const id = message?.id
    if (!id || this.ids.has(id)) return
    this.ids.add(id)
    const n = (k: string): number => (typeof message.usage?.[k] === 'number' ? Math.max(0, message.usage[k] as number) : 0)
    const size = n('input_tokens') + n('cache_creation_input_tokens') + n('cache_read_input_tokens')
    this.c.steps++
    if (size) {
      this.c.last = size
      this.c.peak = Math.max(this.c.peak, size)
    }
    this.c.notReread += this.held
    this.c.keptOut += this.fresh
    this.held += this.fresh
    this.fresh = 0
  }

  result(chars: number): void {
    this.c.results++
    this.c.chars += chars
  }

  shortened(n: number, before: number, after: number): void {
    this.c.short += n
    this.fresh += Math.max(0, Math.round((before - after) / CHARS))
  }

  /** The agent looked into a text that was kept outside: that much was not saved after all. */
  lookedUp(chars: number): void {
    this.fresh -= Math.round(chars / CHARS)
  }

  summarised(): void {
    this.c.summaries++
    this.held = 0
    this.fresh = 0
  }

  /** The reply is over: what it did, and a clean page for the next one. */
  take(): TurnContext | undefined {
    const c = this.c
    this.c = StepMeter.none()
    this.ids.clear()
    const out: TurnContext = {}
    for (const [k, v] of Object.entries(c)) if (v) out[k as keyof TurnContext] = v
    return Object.keys(out).length ? out : undefined
  }
}
