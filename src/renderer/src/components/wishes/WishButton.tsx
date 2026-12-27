import { Check, Moon } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/util'
import { Tip } from '../ui'
import { putOff, useCanWait } from './state'

/** Beside something the app offers to do: not now, but when there is room. Nothing where no account has a plan. */
export function WishButton({ text, cwd, chatId, className, onDone }: { text: string; cwd?: string | null; chatId?: string | null; className?: string; onDone?(): void }) {
  const can = useCanWait()
  const [state, setState] = useState<'' | 'busy' | 'done'>('')
  if (!can) return null
  const go = async (): Promise<void> => {
    if (state) return
    setState('busy')
    const ok = await putOff(text, { cwd, chatId })
    setState(ok ? 'done' : '')
    if (ok) onDone?.()
  }
  return (
    <Tip label={state === 'done' ? 'On your list' : 'When there is room'} side="top">
      <button type="button" data-wish={state || 'offer'} aria-label={state === 'done' ? `On your list: ${text}` : `When there is room: ${text}`} aria-disabled={!!state} onClick={() => void go()} className={cn('flex shrink-0 items-center justify-center rounded-[7px] text-ink-4 transition-colors hover:bg-hover hover:text-ink', className)}>
        {state === 'done' ? <Check aria-hidden className="size-3.5 text-ok" strokeWidth={2.4} /> : <Moon aria-hidden className="size-3.5" strokeWidth={1.9} />}
      </button>
    </Tip>
  )
}
