// One finished wish: the thing as it looks, what was said of it, and the two things a person can do with it.
import { useState } from 'react'
import type { WishCard } from '@shared/wishes'
import { useStore } from '@/store'
import { api, folderLabel } from '@/lib/util'
import { useThing } from '../home/things'
import { openThing } from '../thing/act'
import { ThingPicture } from '../thing/ThingPicture'
import { Button, Spinner } from '../ui'
import { loadWishes } from './state'
import './wishes.css'

const several = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

export function openWishChat(w: WishCard): void {
  if (!w.chatId) return
  const s = useStore.getState()
  s.setModal(null)
  void s.openChat(w.chatId)
}

export function WishRow({ wish: w }: { wish: WishCard }) {
  const thing = useThing(w.chatId || '')
  const home = useStore((s) => s.env.home)
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState<'' | 'take' | 'throw'>('')
  const [no, setNo] = useState('')
  const open = (): void => {
    if (!thing || thing.kind === 'answer') return openWishChat(w)
    useStore.getState().setModal(null)
    void openThing(thing)
  }
  const decide = async (how: 'take' | 'throw'): Promise<void> => {
    if (busy) return
    setBusy(how)
    setNo('')
    try {
      const r = await (how === 'take' ? api.takeWish(w.id) : api.throwWish(w.id))
      if (!r.ok) return setNo(r.why)
      const chat = w.chatId ? { label: 'Open its chat', run: () => openWishChat(w) } : undefined
      if (how === 'take') toast(w.cwd ? `“${w.title}” is in ${folderLabel(w.cwd, home)} now.` : `“${w.title}” is yours now, in a folder of its own.`, 'info', chat)
      else toast(!w.bin ? 'Thrown away. For 30 days it can be brought back, under Work copies in Settings.' : `Thrown away. Its ${w.cwd ? 'copy' : 'folder'} is in the recycle bin.`)
      await loadWishes()
    } catch {
      setNo('That did not work. Try again.')
    } finally {
      setBusy('')
    }
  }
  const meta = [w.state === 'stuck' && w.why, w.cwd ? folderLabel(w.cwd, home) : 'A folder of its own', w.files !== undefined && w.files > 0 && `${several(w.files, 'file')} changed`].filter(Boolean).join(' · ')
  return (
    <li className="wish-row" data-wish-row={w.id} data-state={w.state}>
      {thing && thing.kind !== 'answer' ? <button type="button" className="wish-pic" onClick={open} aria-label={`Open ${thing.name}`}><ThingPicture thing={thing} /></button> : <span aria-hidden className="wish-pic" data-none />}
      <div className="min-w-0">
        <h3><button type="button" onClick={open}>{w.title}</button></h3>
        {w.says && <p className="wish-says">{w.says}</p>}
        <p className="wish-meta">{meta}</p>
        {no && <p role="alert" className="wish-no">{no}</p>}
        <div className="wish-do">
          <Button size="sm" variant="primary" disabled={!!busy} onClick={() => void decide('take')} aria-label={`Take it: ${w.title}`}>{busy === 'take' && <Spinner />}Take it</Button>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void decide('throw')} aria-label={`Throw away: ${w.title}`}>{busy === 'throw' && <Spinner />}Throw away</Button>
          {w.chatId && thing && thing.kind !== 'answer' && <Button size="sm" variant="ghost" onClick={() => openWishChat(w)} aria-label={`Open the chat: ${w.title}`}>Its chat</Button>}
        </div>
      </div>
    </li>
  )
}
