import { memo, useState } from 'react'
import { ArrowLeftRight, ChevronRight } from 'lucide-react'
import { handLine, passedWords, type Passed } from '@shared/handover'
import { clockTime } from '@shared/timebox'
import type { Item } from '@shared/types'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Orb } from '../Orb'
import './handover.css'

const KIND: Record<Passed['what'], string> = { message: 'Message', report: 'Report', note: 'Note', task: 'Open task', goal: 'Goal', loop: 'Loop', past: 'So far' }

/**
 * Work went from one agent or account to another: one calm line with who has it now and until when the other is out.
 * Pressed, it opens to what went along. Once the old lead has allowance again, the same line offers to hand back.
 */
export const HandoverRow = memo(function HandoverRow({ item, chatId }: { item: Extract<Item, { kind: 'notice' }>; chatId: string }) {
  const h = item.handover!
  const from = useStore((s) => s.members[h.from])
  const to = useStore((s) => s.members[h.to])
  const back = useStore((s) => {
    const c = s.chats.find((x) => x.id === chatId)?.cover
    return !!c && c.itemId === item.id && !!c.back
  })
  const run = useStore((s) => s.run)
  const setFocus = useStore((s) => s.setFocus)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const passed = h.passed || []
  const along = passedWords(passed)
  // Somebody who has left the team since is still named, by the words the row was written with.
  const line = from && to ? handLine(h, to.name, from.name, clockTime) : item.text.replace(/\. Passed on: .*$|\.$/, '')
  const words = <span className="hand-words">{line}{along && <span className="hand-along"> · {along} went along</span>}</span>
  return (
    <div className="hand" data-handover={h.of || 'lead'}>
      <div className="hand-line">
        {passed.length ? (
          <button type="button" className="hand-press" aria-expanded={open} title={open ? 'Fold it again' : 'What was passed on'} onClick={() => setOpen(!open)}>
            <ArrowLeftRight aria-hidden className="hand-icon" strokeWidth={2} />
            {words}
            <ChevronRight aria-hidden className={cn('hand-more', open && 'rotate-90')} strokeWidth={2} />
          </button>
        ) : <span className="hand-press"><ArrowLeftRight aria-hidden className="hand-icon" strokeWidth={2} />{words}</span>}
        {back && from && (
          <button type="button" className="hand-back" disabled={busy} onClick={() => {
            setBusy(true)
            void run(api.setChatLead(chatId, from.id)).then((c) => {
              setBusy(false)
              if (c) setFocus(from.id)
            })
          }}>
            <Orb account={from} size={12} /> Hand back to {from.name}
          </button>
        )}
      </div>
      {open && (
        <dl className="hand-list selectable">
          {passed.map((p, i) => <div key={i}><dt>{KIND[p.what]}</dt><dd>{p.text}</dd></div>)}
        </dl>
      )}
    </div>
  )
})
