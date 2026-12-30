// What stands around a reply in its conversation: what the person had asked, and whether they have written since.
// Read from the conversation the reply is in, only by the few answers that need to know.
import { useContext } from 'react'
import type { Item } from '@shared/types'
import { agentKey, useStore } from '@/store'
import { IuiContext, WholeText, wrote } from './kit'

/** Where this reply is in its own conversation, or -1 when it is not a reply there (a report in a card, a note). */
function placeIn(items: readonly Item[] | undefined, msg: string | undefined, text: string): number {
  if (!items || !msg) return -1
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'assistant' && (it.id === msg || it.text === text)) return i
  }
  return -1
}

/** The person's message this reply answers. Empty when there is none, or `on` is false. */
export function useAskedBefore(on: boolean): string {
  const { replyTo, msg } = useContext(IuiContext)
  const { text } = useContext(WholeText)
  return useStore((s) => {
    const items = on && replyTo && s.chatId ? s.items[agentKey(s.chatId, replyTo)] : undefined
    const at = placeIn(items, msg, text)
    for (let i = at - 1; i >= 0; i--) {
      const it = items![i]
      if (wrote(it)) return it.text.slice(0, 600)
    }
    return ''
  })
}

/**
 * Whether the reply waits for the person: it is in a conversation of theirs, answers something they wrote (not a task
 * another agent set), and they have written nothing since.
 */
export function useWaitsForMe(on: boolean): boolean {
  const { replyTo, msg } = useContext(IuiContext)
  const { text } = useContext(WholeText)
  return useStore((s) => {
    const items = on && replyTo && s.chatId ? s.items[agentKey(s.chatId, replyTo)] : undefined
    const at = placeIn(items, msg, text)
    if (at < 0 || items!.slice(at + 1).some(wrote)) return false
    for (let i = at - 1; i >= 0; i--) {
      const it = items![i]
      if (wrote(it)) return true
      // Written for the agent who set the task, not for the person looking on.
      if (it.kind === 'peer' && it.tag === 'task') return false
    }
    return false
  })
}
