// Going back on the timeline takes the chat with it: the message of that moment is brought into view and stays lit,
// and going back to now puts the chat at its end again. Only while the chat stands beside Live, and only once the
// moment has stopped moving, so a drag or a replay does not drag the chat along with every step.

import { useEffect, useRef } from 'react'
import { agentKey, focusOf, useStore } from '@/store'
import { revealItem } from '../chat/Transcript'

const STILL = 350

const rowOf = (id: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('[data-items]')].find((r) => (r.dataset.items || '').split(' ').includes(id))

const toEnd = (from: HTMLElement): void => {
  for (let el = from.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue
    el.scrollTop = el.scrollHeight
    return
  }
}

export function useChatThen(chatId: string, at: number | null, beside: boolean): void {
  const went = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (at === null || !beside) {
      // Back to now: the chat is where new words arrive again.
      if (at === null && went.current?.isConnected) toEnd(went.current)
      went.current = null
      return
    }
    let lit: HTMLElement | undefined
    let again: ReturnType<typeof setTimeout> | undefined
    const wait = setTimeout(() => {
      const s = useStore.getState()
      const who = focusOf(s)
      const rows = (who && s.items[agentKey(chatId, who)]) || []
      const item = rows.findLast((x) => x.ts <= at && (x.kind === 'user' || x.kind === 'assistant')) ?? rows.find((x) => x.kind === 'user')
      if (!who || !item) return
      revealItem(chatId, who, item.id)
      // A row far up may first have to be drawn.
      again = setTimeout(() => {
        lit = rowOf(item.id)
        if (!lit) return
        lit.dataset.then = ''
        went.current = lit
      }, 120)
    }, STILL)
    return () => {
      clearTimeout(wait)
      clearTimeout(again)
      if (lit) delete lit.dataset.then
    }
  }, [chatId, at, beside])
}
