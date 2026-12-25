// The scripted team's answer to a question on the side (src/main/side.ts). It has no model to ask, so it answers from the
// facts the app puts in the question, which is also how the checks see that they are there and true.
import { uid } from '../util'
import { SPEED } from './demo'
import type { AgentRuntime, RuntimeOptions, TurnInput } from './types'

const between = (text: string, tag: string): string => new RegExp(`<${tag}[^>]*>\\n([\\s\\S]*?)\\n</${tag}>`).exec(text)?.[1] || ''
const list = (s: string | undefined): string[] => (s || '').split('; ').map((x) => x.trim()).filter(Boolean)
const joined = (xs: string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '')
const plain = (s: string): string => (s ? s[0].toLowerCase() + s.slice(1) : s)

function answerTo(message: string): string {
  const question = between(message, 'question')
  const facts = between(message, 'right-now')
  const line = (start: string): string | undefined => facts.split('\n').find((l) => l.startsWith(start))?.slice(start.length).trim()
  const block = (start: string): string[] => {
    const all = facts.split('\n')
    const at = all.findIndex((l) => l.startsWith(start))
    const out: string[] = []
    for (let i = at + 1; at >= 0 && i < all.length && all[i].startsWith('- '); i++) out.push(all[i].slice(2))
    return out
  }
  const doing = list(line('- under way:'))
  const left = list(line('- not started:'))
  const parts = block('Parts handed out')
  const waits = block('Waits for the person')
  const check = line('Last check:')
  const earlier = between(message, 'asked-earlier-on-the-side')
  if (/\bleft\b|remain|\bdone\b.*\?|how far/i.test(question)) {
    const steps = [...doing.map((x) => `**${x}** is under way.`), ...left.map((x) => `**${x}** has not started.`)]
    const n = doing.length + left.length + parts.length
    const head = n ? `${doing.length + left.length ? `${doing.length + left.length} ${doing.length + left.length === 1 ? 'step is' : 'steps are'} left in the plan` : 'The plan is through'}${parts.length ? `, and ${parts.length} ${parts.length === 1 ? 'part is' : 'parts are'} still with the team` : ''}.` : /Nobody is at work/.test(facts) ? 'Nothing is left that I know of: nobody is at work and no step is open.' : 'There is no list of steps, so I can only say what is being done now.'
    return [head, [...steps, ...parts.map((x) => `With the team: ${x.replace(/^"([^"]+)", ([^,]+), /, '$1 ($2, ')}${/^"/.test(x) ? ').' : ''}`)].map((x) => `- ${x}`).join('\n'), check ? `Last check: ${check}.` : '', waits.length ? `**Waiting for you:** ${joined(waits)}.` : ''].filter(Boolean).join('\n\n')
  }
  if (/need from me|waiting for me|wait/i.test(question)) return waits.length ? `Your answer to this: ${joined(waits)}.` : 'Nothing right now. The work goes on without you.'
  if (/wrong|risk/i.test(question)) return 'The part most likely to go wrong is the payment. If the shop does not hear back from the card company, an order could look unpaid although the money was taken.\n\n- The checkout retries the message three times, and a test covers that.\n- Nobody has tried it with a real card yet. That needs you.\n\nThe page itself is low risk: it can be put back to how it was in one step.'
  if (/fail/i.test(question)) return check ? `Last check: ${check}.` : 'No check has run yet, so none has failed.'
  if (/change/i.test(question)) return 'The pricing page now has three plans and a switch between monthly and yearly. The checkout knows about both.\n\nNothing else in the shop was touched.'
  if (/why/i.test(question)) return 'Because the shop already keeps its plans in one place, `usePlan()`. With the switch wired to that, the page, the checkout and the receipt always show the same price.\n\nThe other way was a separate price list for the page. It is quicker to build, and the two lists would drift apart the first time a price changes.'
  if (earlier && /\bthat\b|\bit\b|before/i.test(question)) return `You mean what I said a moment ago: ${plain(earlier.split('Answer: ').pop()!.split('\n')[0]).slice(0, 160)} That still holds.`
  if (/You were not in the conversation/.test(message)) return `From the app's record of this chat: ${facts.split('\n').slice(0, 4).map((l) => l.replace(/^- /, '')).join(' ')}`
  return `Short answer: yes, that is possible. ${facts.split('\n').length > 3 ? 'The work under way does not need to change for it.' : 'Nothing has started yet, so it is a good moment to decide.'}`
}

export class DemoSide implements AgentRuntime {
  private stopped = false
  private gone = false
  private wake: (() => void) | null = null
  constructor(private o: RuntimeOptions) {}

  private pause(ms: number): Promise<void> {
    return new Promise((r) => {
      const t = setTimeout(r, ms / SPEED)
      this.wake = () => {
        clearTimeout(t)
        r()
      }
    })
  }

  send(input: TurnInput): void {
    void this.play(input)
  }

  private async play(input: TurnInput): Promise<void> {
    const started = Date.now()
    const { host, account } = this.o
    const say: typeof host.emit = (ev) => { if (!this.gone) host.emit(ev) }
    const end = (status: 'done' | 'interrupted' | 'error', text = '', error?: string): void => say({
      type: 'turn-end', status, resultText: text, durationMs: Date.now() - started, error, ...(error ? { reason: 'other' as const } : {}),
      ...(status === 'done' && account.provider !== 'gemini' ? { usage: { input: 40 + Math.round(input.text.length / 4), cacheWrite: 0, cacheRead: this.o.resumeId ? 48_000 : 0, output: Math.round(text.length / 4) } } : {}),
    })
    say({ type: 'session', sessionId: `side-${account.id}`, model: this.o.model || this.o.defaultModel || undefined })
    await this.pause(520)
    if (this.stopped) return end('interrupted')
    // Lets the way back to the app's own record be seen without a real program failing.
    if (this.o.resumeId && /simulate a lost copy/i.test(input.text)) return end('error', '', 'No conversation found.')
    const text = answerTo(input.text)
    const id = uid('a')
    say({ type: 'text-start', id })
    const words = text.split(/(\s+)/)
    for (let i = 0; i < words.length; i += 4) {
      if (this.stopped) return end('interrupted')
      say({ type: 'text-delta', id, text: words.slice(i, i + 4).join('') })
      await this.pause(26)
    }
    say({ type: 'text-end', id, text })
    end('done', text)
  }

  async interrupt(): Promise<void> {
    this.stopped = true
    this.wake?.()
  }
  async setPermission(): Promise<void> {
    /* it only reads */
  }
  dispose(): void {
    this.gone = this.stopped = true
    this.wake?.()
  }
}
