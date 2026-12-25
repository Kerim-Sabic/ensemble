// In the bar over what is on show: what the app found when it opened the page itself. A tick when all is well.
import { useState } from 'react'
import { Popover } from 'radix-ui'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import type { Shown } from '@shared/preview'
import { findingRow, fixRequest, lookLine } from '@shared/look'
import { cn } from '@/lib/util'
import { Button } from '../ui'
import { intoMessage } from '../chat/into'
import { ago } from './logic'

/** Puts what is wrong with this version in the message box, as a request. */
export const askToFix = (chatId: string, shown: Shown): Promise<void> => intoMessage(chatId, fixRequest(shown.title, shown.path || shown.url, shown.versions?.at(-1)?.found || []))

export function LookChip({ chatId, shown, short, onPhone }: { chatId: string; shown: Shown; short: boolean; onPhone(): void }) {
  const [open, setOpen] = useState(false)
  const now = shown.versions?.at(-1)
  const found = now?.found
  if (!found) return null
  const bad = found.length > 0
  const line = lookLine(found)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          aria-label={bad ? `Not right yet: ${line}` : line}
          title={line}
          data-rv-look={found.length}
          className={cn('rv-focus no-drag flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] font-medium transition-colors duration-150',
            bad ? 'text-warn hover:bg-warn-soft data-[state=open]:bg-warn-soft' : 'text-ok hover:bg-hover data-[state=open]:bg-hover')}
        >
          {bad ? <TriangleAlert className="size-4" aria-hidden /> : <CircleCheck className="size-4" aria-hidden />}
          {bad && <span className="tabular">{short ? found.length : `${found.length} to fix`}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={10} data-rv-look-list className="no-drag z-[70] w-[340px] max-w-[calc(100vw-20px)] animate-pop rounded-[12px] bg-raised p-3.5 text-[13px] text-ink shadow-pop outline-none">
          <p className="font-semibold">{bad ? 'Not right yet' : line}</p>
          <p className="mt-0.5 text-[12px] leading-[1.45] text-ink-3">
            Ensemble opened it at desktop and phone size{now.looked ? `, ${ago(now.looked, Date.now())}` : ''}.
          </p>
          {bad && (
            <>
              <ul className="mt-2.5 flex flex-col border-t border-line">
                {found.map((f, i) => {
                  const row = findingRow(f)
                  const phone = f.kind === 'wide' || f.kind === 'viewport'
                  return (
                    <li key={i} className="flex items-start gap-2 border-b border-line py-2" data-finding={f.kind}>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{row.what}</span>
                        <span className="block text-[12px] leading-[1.45] break-words text-ink-2">{row.where}</span>
                        {row.said && <span className="block truncate text-[12px] leading-[1.45] text-ink-3" title={row.said}>“{row.said}”</span>}
                      </span>
                      {phone && <button className="rv-focus shrink-0 rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium text-ink-2 hover:bg-hover hover:text-ink" onClick={() => { onPhone(); setOpen(false) }}>Phone size</button>}
                    </li>
                  )
                })}
              </ul>
              <div className="mt-3 flex items-center gap-3">
                <span className="min-w-0 flex-1 text-[11.5px] leading-[1.4] text-ink-3">Puts a request in your message. You send it.</span>
                <Button size="sm" variant="primary" data-rv-fix onClick={() => { setOpen(false); void askToFix(chatId, shown) }}>Fix</Button>
              </div>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
