// The lead's model where the person left it to the app: a plain first request starts on the mid-sized one, and the
// chat steps up for good at the first sign that it is more than that (what counts as such: src/shared/lead-model.ts).
import type { Account, Chat, Settings } from '@shared/types'
import { easyStart, outgrown, startsPay } from '@shared/lead-model'
import type { TaskProfile } from '@shared/taskfit'

export interface LeadStartHost {
  settings(): Settings
  chats(): Iterable<Chat>
  /** Chats from before this were forgotten by the person's wish. */
  since(): number
  /** In a chat nobody watches, in Ultra or with a goal nothing is held back. */
  held(chat: Chat): boolean
  /** The strong model's name for this account, when the mid-sized one is a step below it; null when there is nothing to choose. */
  strong(account: Account): string | null
  lead(chat: Chat): Account | null
  /** The next message is answered by a program on the new model. */
  renew(chat: Chat, account: Account, line: string): void
  save(): void
}

export class LeadStarts {
  constructor(private readonly host: LeadStartHost) {}

  private open(chat: Chat, a: Account): boolean {
    const s = this.host.settings()
    // Only Claude's models were compared for this; a model picked by hand is never touched.
    return a.provider === 'claude' && !a.model && !a.spawned && a.effort !== 'persistent' && s.smartModels && s.economy !== 'quality' && !this.host.held(chat)
  }

  /** The first message of a chat, or its draft while it is typed. `plain`: nothing but words, in Auto. */
  first(chat: Chat, a: Account, text: string, plain: boolean, fit?: TaskProfile): void {
    const why = plain && this.open(chat, a) && this.host.strong(a) ? easyStart(text, fit) : null
    if (why && startsPay(this.host.chats(), this.host.since())) chat.leadOn = { on: 'mid', why }
    else delete chat.leadOn
  }

  /** A later message. `more`: the person asked for a way of working that wants the strong model. */
  next(chat: Chat, text: string, more: boolean): void {
    if (chat.leadOn?.on !== 'mid') return
    const why = more || this.host.held(chat) ? 'this asks for more than the chat began with' : outgrown(text)
    if (why) this.up(chat, why, why === 'the last answer was not right')
  }

  /** `fell`: the work showed it, not the person's next wish. */
  up(chat: Chat, why: string, fell: boolean): void {
    if (chat.leadOn?.on !== 'mid') return
    chat.leadOn = { on: 'up', why, ...(fell ? { fell: true as const } : {}) }
    this.host.save()
    const a = this.host.lead(chat)
    const label = a && this.open(chat, a) ? this.host.strong(a) : null
    if (a && label) this.host.renew(chat, a, `${label} goes on from here: ${why}.`)
  }
}
