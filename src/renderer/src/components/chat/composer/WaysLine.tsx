// Three ways to choose from: offered in one line, for something new to look at that nothing fixes the look of yet.
// Not answered means one version. "Show me three" in the words themselves says yes at once.
import { useEffect, useState } from 'react'
import { asksWays, offersWays, WAYS_OFFER, WAYS_ON } from '@shared/ways'
import { api } from '@/lib/util'

export function WaysLine({ text, value, onChange, chatId, cwd, off }: { text: string; value: boolean | null; onChange(v: boolean | null): void; chatId: string | null; cwd: string | null; off: boolean }) {
  const [open, setOpen] = useState(false)
  const quiet = off || !text.trim()
  useEffect(() => {
    if (quiet) return setOpen(false)
    let on = true
    const t = setTimeout(() => {
      if (!offersWays(text)) return setOpen(false)
      void api.waysFor(chatId, cwd).then((ok) => on && setOpen(ok), () => on && setOpen(false))
    }, 450)
    return () => {
      on = false
      clearTimeout(t)
    }
  }, [text, chatId, cwd, quiet])
  if (quiet) return null
  const asked = asksWays(text)
  const yes = value ?? asked
  if (!yes && !(value === false && asked) && !open) return null
  return (
    <p role="status" data-ways={yes ? 'on' : 'offer'} className="flex animate-fade-in flex-wrap items-baseline gap-x-2 px-[18px] pt-0.5 pb-1 text-[12px] leading-snug text-ink-3">
      <span>{yes ? WAYS_ON : WAYS_OFFER}</span>
      <button type="button" onClick={() => onChange(yes ? (asked ? false : null) : true)} className="rounded-[5px] font-medium text-ink underline decoration-[var(--line-2)] underline-offset-[3px] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2">
        {yes ? 'One is enough' : 'Show me three'}
      </button>
    </p>
  )
}
