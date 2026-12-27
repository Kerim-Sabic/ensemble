// Where a hit of the search for everything leads: to the thing itself, at the place that was found.
import { opensAt, type FindHit } from '@shared/find'
import { useStore } from '@/store'
import { api, baseName } from '@/lib/util'
import { friendlyError } from '@/lib/friendlyError'
import { revealItem } from '../chat/Transcript'
import { useCortex } from '../cortex/cortexStore'
import { showDoc } from '../docs/state'
import { showThing } from '../result/engine'
import { openSetting } from '../settings/at'
import { settingOf } from '../settings/list'

const outside = (path: string): void => void api.openLocal(path, 'open').then((r) => { if (r === 'shown') useStore.getState().toast(`Shown in its folder: ${baseName(path)}`) }).catch((e: Error) => useStore.getState().toast(friendlyError(e.message).text, 'warn'))

export async function openHit(h: FindHit, typed: string): Promise<void> {
  const s = useStore.getState()
  const there = async (): Promise<boolean> => {
    if (!h.chatId) return false
    await s.openChat(h.chatId, h.accountId)
    return useStore.getState().chatId === h.chatId
  }
  // The chat on screen works in that folder already: nobody is taken to another one for it.
  const flat = (p?: string): string => (p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const beside = h.root && flat(s.chats.find((c) => c.id === s.chatId)?.cwd) === flat(h.root) ? s.chatId : null
  if (h.kind === 'set') { const row = settingOf(h.title); if (row) openSetting(row); return }
  if (h.kind === 'note') { useCortex.getState().open(h.path!, { line: h.line }); s.setView('memory'); return }
  if (h.kind === 'file') {
    const at = beside || h.chatId ? opensAt(h, typed) : null
    if (!at) return outside(`${h.root}/${h.path}`)
    if (beside || (await there())) showDoc(beside || h.chatId!, at.href, at.words)
  }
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
    const at = opensAt(h, typed)!
    if (beside || (await there())) showDoc(beside || h.chatId!, at.href, at.words)
  }
}
