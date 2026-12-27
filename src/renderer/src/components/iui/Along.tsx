// Above the message box: what the person set in live answers and will go along with their next message. In the chat,
// under a message: what went along.
import { SlidersHorizontal, X } from 'lucide-react'
import { clearAlong, useAlong } from '@/lib/along'

export function Along({ chatId }: { chatId: string | null }) {
  const lines = useAlong(chatId)
  if (!lines.length || !chatId) return null
  return (
    <div className="flex items-start gap-2 px-4 pt-2.5 text-[12px] leading-snug text-ink-3" data-along>
      <SlidersHorizontal className="mt-[1px] size-3.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1" title={lines.join('\n')}>
        <span className="font-medium text-ink-2">Goes along: </span>
        <span className="[overflow-wrap:anywhere]">{lines[lines.length - 1]}</span>
        {lines.length > 1 && <span>, and {lines.length - 1} more</span>}
      </div>
      <button type="button" aria-label="Leave it out" title="Leave it out" onClick={() => clearAlong(chatId)} className="-my-0.5 flex size-5 shrink-0 items-center justify-center rounded-[6px] hover:bg-hover hover:text-ink">
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  )
}

export const WentAlong = ({ lines }: { lines: string[] }) => (
  <div className="mt-1 max-w-[82%] text-right text-[12px] leading-snug [overflow-wrap:anywhere] text-ink-3" data-went-along>
    {lines.map((l) => (
      <div key={l}>With it: {l}</div>
    ))}
  </div>
)
