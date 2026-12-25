// A sent message that points at spots in a page: each spot as a small picture with its number and the words said
// about it. A click opens the result and shows the spot again.
import { MousePointer2 } from 'lucide-react'
import type { PageMarks } from '@shared/preview'
import { api, cn } from '@/lib/util'
import { showSpot } from './engine'
import { changes, kindOf, lineOf, triedLine, wordsOf } from './logic'

export function MarksRow({ marks, chatId }: { marks: PageMarks; chatId?: string }) {
  if (!marks.marks.length) return null
  return (
    <div className="mb-1.5 w-[min(82%,460px)] overflow-hidden rounded-[16px] rounded-br-[6px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]" data-marks>
      <div className="flex h-8 items-center gap-1.5 pr-3 pl-3 text-[12px] text-ink-3">
        <MousePointer2 className="size-3.5 shrink-0" strokeWidth={2} />
        <span className="shrink-0 font-medium text-ink-2">{changes(marks.marks.length)}</span>
        <span className="min-w-0 truncate">to {marks.title}</span>
      </div>
      <ul className="px-1 pb-1">
        {marks.marks.map((m) => {
          const detail = m.text.trim() ? triedLine(m.tried || [], m.words) : ''
          return (
            <li key={m.n}>
              <button
                disabled={!chatId}
                onClick={() => chatId && showSpot(chatId, marks, m.n)}
                aria-label={`Change ${m.n}: ${lineOf(m)}. Show it in the result`}
                className={cn('flex w-full items-center gap-2.5 rounded-[11px] p-1.5 text-left outline-none focus-visible:shadow-[inset_0_0_0_1.5px_var(--action)]', chatId && 'hover:bg-hover')}
              >
                <span className="relative h-[46px] w-[70px] shrink-0 overflow-hidden rounded-[7px] bg-surface shadow-[inset_0_0_0_1px_var(--line)]">
                  {m.shot && <img src={api.fileUrl(m.shot)} alt="" loading="lazy" className="size-full object-cover object-left-top" />}
                  <span className={cn('absolute grid size-[17px] place-items-center rounded-full bg-[#2b63f0] text-[10px] font-bold text-white tabular shadow-[0_0_0_1.5px_#fff]', m.shot ? 'top-1 left-1' : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2')}>{m.n}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[13.5px] leading-[1.4] text-ink [overflow-wrap:anywhere]">{lineOf(m)}</span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-ink-3">
                    {kindOf(m)}
                    {wordsOf(m.at) && ` “${wordsOf(m.at, 26)}”`}
                    {detail && ` · ${detail}`}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
