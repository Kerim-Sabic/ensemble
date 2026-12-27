// In the bar over what is on show: what is wrong with the page or document, as the app found it when it opened it itself. Nothing
// is wrong: nothing is said here, and the menu at the end of the bar says that it was looked at.
import { useState } from 'react'
import { Popover } from 'radix-ui'
import { TriangleAlert } from 'lucide-react'
import { quoted, type Shown } from '@shared/preview'
import { findingRow, fixRequest, lookLine } from '@shared/look'
import { useStore } from '@/store'
import { Button } from '../ui'
import { intoMessage } from '../chat/into'
import { fixNow } from './fix'
import { ago } from './logic'

/** Puts what is wrong with this version in the message box, as a request. */
export const askToFix = (chatId: string, shown: Shown): Promise<void> => intoMessage(chatId, fixRequest(quoted(shown.title), shown.path || shown.url, shown.versions?.at(-1)?.found || []))

export function LookChip({ chatId, shown, short, onPhone }: { chatId: string; shown: Shown; short: boolean; onPhone(): void }) {
  const [open, setOpen] = useState(false)
  // The app is having it repaired by itself.
  const mending = useStore((s) => s.chats.find((c) => c.id === chatId)?.repair?.state === 'active')
  const now = shown.versions?.at(-1)
  const found = now?.found
  if (!found?.length) return null
  const paper = shown.kind === 'document' || shown.kind === 'table'
  const line = lookLine(found, paper)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          aria-label={`Not right yet: ${line}`}
          title={line}
          data-rv-look={found.length}
          className="rv-focus no-drag flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] font-medium text-warn transition-colors duration-150 hover:bg-warn-soft data-[state=open]:bg-warn-soft"
        >
          <TriangleAlert className="size-4" aria-hidden />
          <span className="tabular">{short ? found.length : `${found.length} to fix`}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={10} data-rv-look-list className="no-drag z-[70] w-[340px] max-w-[calc(100vw-20px)] animate-pop rounded-[12px] bg-raised p-3.5 text-[13px] text-ink shadow-pop outline-none">
          <p className="font-semibold">Not right yet</p>
          <p className="mt-0.5 text-[12px] leading-[1.45] text-ink-3">
            {paper ? 'Read through by the app' : `Opened at desktop and phone size${now?.pressed ? ', its buttons tried' : ''}`}{now?.looked ? `, ${ago(now.looked, Date.now())}` : ''}.
          </p>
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
            <span className="min-w-0 flex-1 text-[11.5px] leading-[1.4] text-ink-3">The lead is sent to put it right, and the app {paper ? 'reads' : 'opens'} it again.</span>
            <Button size="sm" variant="primary" data-rv-fix disabled={mending} title={mending ? 'It is being repaired already' : undefined} onClick={() => { setOpen(false); void fixNow(chatId, () => void askToFix(chatId, shown)) }}>Fix it</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
