import { filesIn, shapeOf, shared, type Shape } from '@shared/shape'
import type { TaskProfile } from '@shared/taskfit'
import type { Account, Chat, Task } from '@shared/types'
import { kindOf } from '../learning'
import type { Engine } from './index'
import type { LeadPart } from './part'

// Who does what: one agent until a second one pays. The shape comes from the request's own words (shared/shape.ts); what
// is held to here are the two things a lead gets wrong most: handing on work that is one piece, and two agents in the
// same files at once.

/** The person says themselves that more than one is to work on it. */
const HANDS = /\b(?:agents|sub-?agents|helpers|team ?mates?|the (?:whole )?team|everyone|everybody|all of you|in parallel|side by side|split (?:it|this|the work)|delegate|hand (?:it|this|parts?) (?:out|over|to)|tim(?:u|om)?|agente|agenata|das team|parallel)\b/i
/** A sentence that only points at a file, or rules it out. */
const ONLY_LOOK = /\b(?:do(?:n['’]?t| not)|never|without|leave|see|read|look(?:ing)? (?:at|in)|like (?:in|the)|as in|from|uses?|calls?|imports?|reference|example|pattern|belongs? to|owned by|is (?:for|with)|others?)\b/i

/** The files a brief says are to be changed. */
export function owns(text: string): string[] {
  const out = new Set<string>()
  for (const line of text.split(/\n|(?<=[a-z)`'"][.;!?])\s+/)) if (!ONLY_LOOK.test(line)) for (const f of filesIn(line)) out.add(f)
  return [...out]
}

interface Asked { shape: Shape; hands: boolean; turned: boolean; at: number }

export class Lead implements LeadPart {
  private now = new Map<string, Asked>()
  constructor(private engine: Engine) {}

  shapeNow(chatId: string): Shape | null { return this.now.get(chatId)?.shape ?? null }

  asked(chat: Chat, text: string, read: TaskProfile, room: number): Shape {
    const shape = shapeOf(text, { room }, read)
    const mates = [...new Set(this.engine.jobOf(chat.id)?.rights.accounts || [])].map((id) => this.engine.host.account(id)?.name).filter((n): n is string => !!n && n.length > 2)
    const hands = HANDS.test(text) || mates.some((n) => new RegExp(`(?:^|\\W)@?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\W|$)`, 'i').test(text))
    this.now.set(chat.id, { shape, hands, turned: false, at: Date.now() })
    const lead = this.engine.host.lead(chat)
    // Said only where it is more than the usual one.
    if (lead && shape.kind !== 'alone') this.engine.host.notice({ chatId: chat.id, agentId: lead.id }, shape.why)
    return shape
  }

  give(chat: Chat, from: Account, work: { title: string; brief: string; to: string }, started = false): { no?: string; after?: string[] } {
    const kind = kindOf(work.title, work.brief)
    const asked = this.now.get(chat.id)
    const lead = this.engine.host.lead(chat)
    if (asked && !started && lead?.id === from.id && !asked.hands && !asked.turned && asked.shape.kind !== 'split' && !(asked.shape.kind === 'checked' && kind === 'review')) {
      // Once: the lead has seen the work and the app has only read the request. Asked for again, it goes through.
      asked.turned = true
      return {
        no: asked.shape.kind === 'checked'
          ? 'Not handed out. This reads as one piece of work with a check at the end: do the work yourself, then hand its review to somebody who did none of it. If you have found a part with files of its own that is worth more than ten minutes, hand it out again and it goes through.'
          : 'Not handed out. This reads as one piece of work: you have it done sooner than a brief, a start from nothing and a report take. If you have found a part with files of its own that is worth more than ten minutes, hand it out again and it goes through.',
      }
    }
    if (kind !== 'code') return {}
    const mine = owns(`${work.title}\n${work.brief}`)
    if (!mine.length) return {}
    const list = this.engine.host.tasks(chat.id)
    // A task that waits for this one's giver would wait for itself.
    const above = new Set<string>()
    for (let t = list.find((x) => x.status === 'running' && x.to === from.id); t && !above.has(t.id); t = list.find((x) => x.id === t!.parentTaskId)) above.add(t.id)
    const after = list.filter((t) => (t.status === 'running' || t.status === 'queued') && !above.has(t.id) && this.same(t, mine)).map((t) => t.id)
    return after.length ? { after } : {}
  }

  /** Two that change mostly the same files are one after the other: at the same time they would only clash. */
  private same(t: Task, mine: string[]): boolean {
    if ((t.kind || kindOf(t.title, t.brief)) !== 'code') return false
    const theirs = owns(`${t.title}\n${t.brief}`)
    return shared(mine, theirs).length * 2 >= Math.min(mine.length, theirs.length) && theirs.length > 0
  }

  forget(chatId: string): void { this.now.delete(chatId) }
}
