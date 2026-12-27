import { isBusy, useStore } from '@/store'
import { api } from './util'

/** The chats somebody is at work in. */
export const busyChats = (agents: ReturnType<typeof useStore.getState>['agents']): string[] => [...new Set(Object.values(agents).filter((a) => isBusy(a)).map((a) => a.chatId))]

/** Stops the work in every chat. Asked first when that is more than one: from one place it reaches chats that are not in sight. */
export function stopEverything(): void {
  const s = useStore.getState()
  const ids = busyChats(s.agents)
  const stop = (): void => void s.run(Promise.all(ids.map((id) => api.stop(id))))
  if (ids.length < 2) return stop()
  s.setModal({
    kind: 'confirm',
    title: `Stop the work in ${ids.length} chats?`,
    body: 'Everyone stops where they are. What is done stays, and you can go on in each chat later.',
    action: 'Stop everything',
    run: stop,
  })
}
