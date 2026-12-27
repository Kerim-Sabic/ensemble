import { memo } from 'react'
import { CircleCheck, Pause, TriangleAlert, Wrench } from 'lucide-react'
import type { Item } from '@shared/types'
import { cn } from '@/lib/util'
import './repair.css'

/** The app sent the lead back by itself, because its work left something failed behind: one calm line that changes as it goes. */
export const RepairRow = memo(function RepairRow({ item }: { item: Extract<Item, { kind: 'auto' }> }) {
  const at = item.event === 'met' ? 'met' : item.event === 'stopped' ? 'open' : item.event === 'paused' ? 'paused' : 'on'
  const Icon = at === 'met' ? CircleCheck : at === 'open' ? TriangleAlert : at === 'paused' ? Pause : Wrench
  return (
    <div className="repair" data-repair={at} role="status">
      <Icon aria-hidden className={cn('repair-icon', at === 'met' && 'text-ok')} strokeWidth={2} />
      <span className="repair-words selectable">
        <span className="repair-title">{item.title}</span>
        {/* How it ended in full is on the card that closes the work. */}
        {at === 'met' && item.text && <span> · {item.text}</span>}
      </span>
    </div>
  )
})
