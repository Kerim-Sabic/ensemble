// What the tour's buttons lead to. Nothing here sends anything: each one only opens a place that is already there.
import { useEffect, useState } from 'react'
import { agentKey, isGlobalView, leadOf, useStore } from '@/store'
import { api } from '@/lib/util'
import { revealItem } from '../chat/Transcript'
import { openWork } from '../live/open'
import { showThing } from '../result/engine'
import { openSide } from '../side/thread'
import { useStage } from '../stage/state'
import { addChat, complete, type Act, type Facts, type Undoable } from './tries'

/** Chats looked through, the newest first. What is older than that is no place to try something new. */
const LOOK = 6

type WithUndo = { undoList?(chatId: string): Promise<Undoable[]> }

/** Looks up once, while the first scene plays, what there is to try things on. */
export function useFacts(): Facts {
  const [facts, setFacts] = useState<Facts>(() => {
    const s = useStore.getState()
    return { looking: true, chat: s.chatId && !isGlobalView(s.view) ? s.chatId : s.chats[0]?.id }
  })
  useEffect(() => {
    let on = true
    void (async () => {
      let f = facts
      const { chats, chatId } = useStore.getState()
      for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LOOK)) {
        const undoList = (api as unknown as WithUndo).undoList
        const [result, undos] = await Promise.all([
          api.result(c.id).catch(() => undefined),
          undoList ? undoList(c.id).catch(() => []) : [],
          useStore.getState().ensureLoaded(c.id).catch(() => undefined),
        ])
        if (!on) return
        const s = useStore.getState()
        const start = agentKey(c.id, '')
        const rows = Object.fromEntries(Object.entries(s.items).filter(([k]) => k.startsWith(start)).map(([k, v]) => [k.slice(start.length), v]))
        f = addChat(f, { id: c.id, lead: leadOf(s, c.id)?.id, rows, shown: result?.shown, undos })
        setFacts(f)
        if (complete(f)) break
      }
      if (on) setFacts({ ...f, looking: false, chat: f.chat || chatId || undefined })
    })()
    return () => {
      on = false
    }
    // Once, when the tour opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return facts
}

/** The person chose what stands beside the chat: the app does not turn it to something else by itself. */
const hold = (chatId: string): void => {
  const s = useStage.getState()
  s.set({ held: { ...s.held, [chatId]: 'picked' } })
}

export async function go(act: Act): Promise<void> {
  if (act.kind === 'quick') return void api.quickOpen()
  const s = useStore.getState()
  s.setModal(null)
  const chatId = act.kind === 'reveal' ? act.at.chatId : act.chatId
  await s.openChat(chatId, act.kind === 'reveal' ? act.at.accountId : undefined)
  // They went somewhere else while it was read.
  if (useStore.getState().chatId !== chatId) return
  if (act.kind === 'live') {
    hold(chatId)
    openWork()
  } else if (act.kind === 'point') {
    hold(chatId)
    showThing(chatId, act.shownId, { point: true })
    useStore.getState().setView('result')
  } else if (act.kind === 'side') openSide(chatId)
  else {
    useStore.getState().showChat()
    revealItem(chatId, act.at.accountId, act.at.itemId)
  }
}
