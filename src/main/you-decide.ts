import { ASK_AGAIN_NOTE, DECIDE_NOTE, GO_ON_NOTE, JUDGE, chosenLines, decideIntent, endsAsking, forJudge, readChosen, toJudge, toldOf } from '@shared/decide'
import { conversational } from '@shared/conversation'
import type { Aside } from '@shared/job'
import type { Account, Chat } from '@shared/types'
import type { AgentSession, Pending, TurnEnd } from './session'
import { uid } from './util'

// "You decide" (10.0), what is not about an open question: hearing it in the person's own words, telling the agents, and
// reading what they chose. Questions, plans and permissions are answered in one place for every provider, engine/resume.ts.

/** More choices of one job than this and the oldest are let go: a list nobody reads decides nothing. */
const MOST = 40

export interface DecideHost {
  set(chat: Chat, on: boolean): void
  lead(chat: Chat): Account | null
  asides(chatId: string): Aside[]
  aside(chatId: string, aside: Aside): boolean
  wake(chatId: string, agentId: string, text: string): boolean
  judge(system: string, prompt: string): Promise<string>
}

export class YouDecide {
  /** The person's message a lead was already sent back for, by chat: once each, or two could go round for ever. */
  private sentBack = new Map<string, string>()
  private asked = new Map<string, number>()

  constructor(private readonly host: DecideHost) {}

  /** `typed`: what the person wrote with their own hands. Nothing else may ever be given here. */
  heard(chat: Chat, typed: string): void {
    if (chat.watchId || chat.shared || !typed.trim()) return
    // What was said last counts, also while an earlier message is still being read.
    const turn = (this.asked.get(chat.id) || 0) + 1
    this.asked.set(chat.id, turn)
    const said = decideIntent(typed)
    if (said) return this.apply(chat, said)
    if (!toJudge(typed)) return
    // The work has begun already and waits for nothing here. No answer, or an unclear one: everything stays as it is.
    const was = !!chat.youDecide
    void this.host.judge(JUDGE, forJudge(typed)).then((answer) => {
      const told = toldOf(answer)
      // A later message, or the switch pressed in the meantime, counts more.
      if (told && this.asked.get(chat.id) === turn && !!chat.youDecide === was) this.apply(chat, told)
    }, () => undefined)
  }

  private apply(chat: Chat, said: 'on' | 'off'): void {
    if ((said === 'on') !== !!chat.youDecide) this.host.set(chat, said === 'on')
  }

  /** What stands with an agent's turn: that it is on, or that it was and is not any more. */
  note(chat: Chat): string {
    return chat.youDecide ? DECIDE_NOTE : chat.asksAgain ? ASK_AGAIN_NOTE : ''
  }

  /**
   * The lists an agent ended its reply with go to the job, and out of the reply. Whoever gets a teammate's report still
   * reads what they chose.
   */
  read(session: AgentSession, pending: Pending, ev: TurnEnd): void {
    const { chat } = session
    const rows = session.items
    const found = []
    for (let i = rows.length - 1; i >= 0 && rows.length - i < 400; i--) {
      const it = rows[i]
      if (it.kind === 'user' && !it.steered) break
      if (it.kind !== 'assistant') continue
      const r = readChosen(it.text)
      if (r.text === it.text) continue
      session.patch(it.id, { text: r.text })
      found.unshift(...r.chosen)
    }
    const said = readChosen(ev.resultText)
    const chosen = found.length ? found : said.chosen
    if (said.text !== ev.resultText || chosen.length) ev.resultText = [said.text, pending.taskId ? chosenLines(chosen) : ''].filter(Boolean).join('\n\n')
    if (!chosen.length || !chat.youDecide) return
    const same = (a: string, b: string): boolean => a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '')
    for (const c of chosen) {
      const had = this.host.asides(chat.id)
      // Said twice, by a teammate and then by the lead, or left for the person by the app already.
      const before = had.find((a) => same(a.question, c.question))
      if (before && (before.said || before.kind !== 'fork')) continue
      if (!before && had.length >= MOST) break
      this.host.aside(chat.id, {
        at: Date.now(), question: c.question, how: c.how, itemId: before?.itemId || uid('c'), kind: 'fork',
        ...(c.answer ? { answer: c.answer } : {}), ...(c.why ? { why: c.why } : {}), ...(pending.taskId ? { taskId: pending.taskId } : {}),
      })
    }
  }

  /** A lead that ended by asking is sent on, once for each message of the person. True: the work goes on. */
  goesOn(session: AgentSession, pending: Pending, ev: TurnEnd): boolean {
    const { chat } = session
    if (!chat.youDecide || ev.status !== 'done' || pending.taskId || pending.kind === 'ask' || pending.auto || chat.goal?.status === 'active') return false
    if (this.host.lead(chat)?.id !== session.account.id || !endsAsking(ev.resultText)) return false
    const last = session.items.findLast((i) => i.kind === 'user')
    // "Hello" gets "What are we building?". That is talk, not work that stopped.
    if (last?.kind !== 'user' || this.sentBack.get(chat.id) === last.id || (conversational(last.text) && !ev.tools)) return false
    this.sentBack.set(chat.id, last.id)
    if (!this.host.wake(chat.id, session.account.id, GO_ON_NOTE)) return false
    session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: '“You decide” is on, so the question went back to the team to choose.' })
    return true
  }

  forget(chatId: string): void {
    this.sentBack.delete(chatId)
    this.asked.delete(chatId)
  }
}
