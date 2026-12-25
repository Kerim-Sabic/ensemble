import { workingIn, type useStore } from '@/store'

// "Ask on the side" stands in the message box only while it has a use: somebody works, and there are words that could be
// a question. With nobody at work, Enter asks the same thing and nothing would be interrupted.

export interface SideOffer {
  /** Someone in this chat is at work, or a task is out. */
  working: boolean
  words: string
  /** Plain words, to someone who can answer on the side. */
  can: boolean
}

export const offersSide = (o: SideOffer): boolean => o.working && o.can && !!o.words.trim()

type State = ReturnType<typeof useStore.getState>

/** Whether anything goes on in a chat, whoever does it: the lead may rest while the others are at it. */
export const workGoesOn = (s: Pick<State, 'agents' | 'tasks'>, chatId: string | null | undefined): boolean =>
  !!chatId && (workingIn(s, chatId) > 0 || !!s.tasks[chatId]?.some((t) => t.status === 'running'))
