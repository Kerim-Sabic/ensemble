// Where a hit of the search for everything leads: to the thing itself, at the place that was found.
import type { FindHit } from '@shared/find'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { friendlyError } from '@/lib/friendlyError'
import { revealItem } from '../chat/Transcript'
import { useCortex } from '../cortex/cortexStore'
import { showDoc } from '../docs/state'
import { showThing } from '../result/engine'
import { openSetting } from '../settings/at'
import { settingOf } from '../settings/list'

const outside = (path: string): void => void api.openLocal(path, 'open').catch((e: Error) => useStore.getState().toast(friendlyError(e.message).text, 'warn'))

export async function openHit(h: FindHit, typed: string): Promise<void> {
  const s = useStore.getState()
  const there = async (): Promise<boolean> => {
    if (!h.chatId) return false
    await s.openChat(h.chatId, h.accountId)
    return useStore.getState().chatId === h.chatId
  }
  if (h.kind === 'set') { const row = settingOf(h.title); if (row) openSetting(row); return }
  if (h.kind === 'note') { useCortex.getState().open(h.path!); s.setView('memory'); return }
  if (h.kind === 'file') return outside(`${h.root}/${h.path}`)
  if (h.kind === 'chat') return void (await there())
  if (h.kind === 'said') {
    if (!(await there())) return
    useStore.getState().showChat()
    revealItem(h.chatId!, h.accountId!, h.itemId!)
  } else if (h.kind === 'made') {
    // Made before the app kept a list of such things: the file itself.
    if (!h.shownId) { if (h.path) outside(h.path); return }
    showThing(h.chatId!, h.shownId)
    if (await there()) useStore.getState().setView('result')
  } else if (h.kind === 'doc') {
    if (await there()) showDoc(h.chatId!, h.path!, typed)
  }
}
