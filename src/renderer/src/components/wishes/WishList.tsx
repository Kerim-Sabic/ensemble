// "When there is room": what the person wrote down to be done with allowance that would run out unused, the one switch
// for it, and what came of it. The list is theirs: nothing gets on it by itself.
import { useState } from 'react'
import { X } from 'lucide-react'
import { WHAT_IT_DOES, type WishCard } from '@shared/wishes'
import { useStore } from '@/store'
import { api, cn, folderLabel } from '@/lib/util'
import { Button, inputClass, Modal, Tip, Toggle } from '../ui'
import { WishRow, openWishChat } from './WishRow'
import { hereCwd, loadWishes, putOff, useCanWait, useWishes } from './state'
import './wishes.css'

export function WishList() {
  const open = useStore((s) => s.modal?.kind === 'wishes')
  return open ? <List /> : null
}

function List() {
  const view = useWishes()
  const can = useCanWait()
  const setModal = useStore((s) => s.setModal)
  const home = useStore((s) => s.env.home)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const cwd = hereCwd()
  const list = view?.wishes || []
  const done = list.filter((w) => w.state === 'done')
  const stuck = list.filter((w) => w.state === 'stuck')
  const begun = list.filter((w) => w.state === 'working' || w.state === 'held')
  const waiting = list.filter((w) => w.state === 'waiting').sort((a, b) => a.at - b.at)
  const add = async (): Promise<void> => {
    if (!text.trim() || busy) return
    setBusy(true)
    if (await putOff(text, { cwd, quiet: true })) setText('')
    setBusy(false)
  }
  return (
    <Modal open onClose={() => setModal(null)} title="When there is room" description="What can wait, done with allowance that would run out unused." width={620} tall>
      <div className="min-h-0 overflow-y-auto px-6 pt-3 pb-6" data-wishes>
        {done.length > 0 && <Part title={view!.line || 'Done'}><ul className="wish-list">{done.map((w) => <WishRow key={w.id} wish={w} />)}</ul></Part>}
        {stuck.length > 0 && <Part title="Needs you"><ul className="wish-list">{stuck.map((w) => <WishRow key={w.id} wish={w} />)}</ul></Part>}
        <div className={cn('flex items-start gap-5 rounded-[14px] bg-surface px-4 py-3.5 shadow-card', done.length + stuck.length > 0 && 'mt-5')}>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium" id="wishes-on">Work on my list while I am away</p>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-3">{WHAT_IT_DOES}</p>
          </div>
          <Toggle checked={!!view?.on} onChange={(on) => void api.wishesOn(on).then(() => loadWishes())} label="Work on my list while I am away" />
        </div>
        {!can && <p className="mt-2 px-1 text-[12.5px] text-warn">None of your Claude or ChatGPT accounts has a plan, so nothing here would run out.</p>}

        <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void add() }}>
          <input className={inputClass} value={text} onChange={(e) => setText(e.target.value)} aria-label="Something that can wait" placeholder={cwd ? `Something that can wait, in ${folderLabel(cwd, home)}` : 'Something that can wait'} />
          <Button type="submit" disabled={busy || !text.trim()}>Add</Button>
        </form>

        {begun.length > 0 && <Part title="Begun"><ul className="wish-open">{begun.map((w) => <Open key={w.id} wish={w} />)}</ul></Part>}
        {waiting.length > 0 && <Part title={waiting.length === 1 ? 'Waiting' : 'Waiting, the oldest first'}><ul className="wish-open">{waiting.map((w) => <Open key={w.id} wish={w} />)}</ul></Part>}
      </div>
    </Modal>
  )
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-5 first:mt-0" aria-label={title}><h3 className="mb-1.5 px-1 text-[12px] font-medium text-ink-3">{title}</h3>{children}</section>
)

/** One that is not finished: whether it is worked on or waits, and why. */
function Open({ wish: w }: { wish: WishCard }) {
  const home = useStore((s) => s.env.home)
  const toast = useStore((s) => s.toast)
  const waits = w.state === 'waiting'
  const off = async (): Promise<void> => {
    await api.removeWish(w.id)
    await loadWishes()
    toast('Taken off your list.', 'info', { label: 'Put it back', run: () => void putOff(w.text, { cwd: w.cwd, quiet: true }) })
  }
  const says = [w.state === 'working' ? 'Being worked on' : w.state === 'held' ? 'Put aside' : '', w.cwd ? folderLabel(w.cwd, home) : 'A folder of its own', w.state !== 'working' && w.why].filter(Boolean).join(' · ')
  return (
    <li data-wish-row={w.id} data-state={w.state}>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-ink [overflow-wrap:anywhere]" title={w.text}>{w.title}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{says}</p>
      </div>
      {w.chatId && <Button size="sm" variant="ghost" onClick={() => openWishChat(w)} aria-label={`Open the chat: ${w.title}`}>Its chat</Button>}
      {waits && <Tip label="Take it off the list" side="left"><button type="button" className="wish-x" aria-label={`Take off the list: ${w.title}`} onClick={() => void off()}><X aria-hidden className="size-3.5" /></button></Tip>}
    </li>
  )
}
