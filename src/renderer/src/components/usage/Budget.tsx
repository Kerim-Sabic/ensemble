// The monthly budget, at list prices: set it once, and the Spend section says before it is passed.
import { useEffect, useState } from 'react'
import { cn } from '@/lib/util'
import { Button, inputClass } from '../ui'

export function Budget({ budget, set }: { budget: number | null; set(v: number | null): void }) {
  const [text, setText] = useState(budget ? String(budget) : '')
  useEffect(() => setText(budget ? String(budget) : ''), [budget])
  const n = Number(text.replace(',', '.'))
  const valid = text.trim() !== '' && Number.isFinite(n) && n > 0
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) set(Math.round(n * 100) / 100)
      }}
    >
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
        Monthly budget, at API prices
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ink-3">$</span>
          <input value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" placeholder="none" aria-label="Monthly budget in US dollars" className={cn(inputClass, 'h-8 w-24 pl-6 text-[12.5px]')} />
        </span>
      </label>
      <Button size="sm" type="submit" disabled={!valid || n === budget}>
        Set
      </Button>
      {budget !== null && (
        <Button size="sm" variant="ghost" type="button" onClick={() => set(null)}>
          Clear
        </Button>
      )}
    </form>
  )
}
