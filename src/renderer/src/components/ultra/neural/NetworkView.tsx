// What stands around the network in Mission control and Ultra: its live numbers, the accounts not
// at work in it, and the way to the whole team.

import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { Orb } from '../../Orb'
import { useNeural, useNeuralNumbers } from './Neural'

/** Opens the Team tab for this chat. */
export function openNetwork(chatId: string): void {
  const s = useStore.getState()
  if (s.chatId !== chatId) void s.openChat(chatId).then(() => useStore.getState().setView('flow'))
  else s.setView('flow')
}

export function NeuralNumbers({ chatId, className }: { chatId: string; className?: string }) {
  const n = useNeuralNumbers(chatId)
  const bits: { v: string; strong?: boolean }[] = [{ v: `${n.present} ${n.present === 1 ? 'agent' : 'agents'}` }]
  if (n.working) bits.push({ v: `${n.working} working`, strong: true })
  if (n.tasks) bits.push({ v: `${n.done} of ${n.tasks} tasks done` })
  if (n.depth > 1) bits.push({ v: `${n.depth} levels deep` })
  if (n.gone) bits.push({ v: `${n.gone} sent home` })
  return (
    <div className={cn('tabular flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12px] text-ink-3', className)} aria-live="polite">
      {bits.map((b, i) => (
        <span key={b.v} className={cn(b.strong ? 'font-medium text-ink' : i === 0 ? 'text-ink-2' : '')}>
          {i > 0 && <span className="mr-1.5 text-ink-4">·</span>}
          {b.v}
        </span>
      ))}
    </div>
  )
}

/** Accounts on the team that this run has not given any work to: named, not drawn. */
export function Bench({ chatId, onOpen, className }: { chatId: string; onOpen(id: string): void; className?: string }) {
  const { bench } = useNeural(chatId)
  if (!bench.length) return null
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 text-[11.5px] text-ink-3', className)}>
      <span className="mr-1">Also on the team</span>
      {bench.map((a) => (
        <button
          key={a.id}
          onClick={() => onOpen(a.id)}
          className="flex h-6 items-center gap-1.5 rounded-full px-2 text-ink-2 transition-colors hover:bg-hover hover:text-ink"
        >
          <Orb account={a} size={12} />
          {a.name}
        </button>
      ))}
    </div>
  )
}
