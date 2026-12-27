import { useEffect, useState } from 'react'
import { ChevronDown, RotateCw } from 'lucide-react'
import type { Placement } from '@shared/types'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Spinner, Toggle } from '../ui'

/** Explicit local read. Opening Settings never starts work or refreshes an account. */
export function PlacementPreview({ enabled, change }: { enabled: boolean; change: (value: boolean) => void }) {
  const chat = useStore(s => s.chatId)
  const accounts = useStore(s => s.accounts)
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [preview, setPreview] = useState<Placement | null>()
  useEffect(() => {
    setPreview(undefined)
    if (!open || !chat) return
    let ignore = false
    api.previewPlacement(chat).then(data => { if (!ignore) setPreview(data) }, () => { if (!ignore) setPreview(null) })
    return () => { ignore = true }
  }, [chat, open, attempt])
  const next = accounts.find(a => a.id === preview?.next)
  const toggle = <Toggle checked={enabled} onChange={change} label="Use idle accounts" />
  // Without a chat there is nothing to preview: a switch at the end of its row, like every other.
  if (!chat) return <div data-placement>{toggle}</div>
  return (
    <div className="min-w-0 w-full" data-placement>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="-ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[12px] font-medium text-ink-2 hover:text-ink"
          aria-expanded={open} onClick={() => setOpen(v => !v)}>
          {open ? 'Hide preview' : 'Preview this chat'}
          <ChevronDown aria-hidden className={cn('size-3.5', open && 'rotate-180')} />
        </button>
        {toggle}
      </div>
      {open && <div className="mt-2 rounded-lg border border-line px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div role="status" className="min-w-0 break-words text-[12px] font-medium text-ink">
            {preview === undefined ? <Spinner /> : !preview ? 'Preview unavailable'
              : next ? (enabled ? 'Next in line · ' : 'If enabled · ') + next.name : 'No free account right now'}
          </div>
          <Button size="sm" variant="ghost" disabled={preview === undefined} onClick={() => setAttempt(v => v+1)}>
            <RotateCw className="size-3" aria-hidden /> Check again
          </Button>
        </div>
        {preview && <ul className="mt-1 divide-y divide-line text-[12px] leading-[1.45]">
          {preview.rows.map(row => {
            const account = accounts.find(a => a.id === row.id)
            if (!account) return null
            const provider = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok', operator: 'Operator' }[account.provider]
            return <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 py-1.5">
              <span className="min-w-0 break-all text-ink-2">{account.name}{account.name !== provider && <span className="text-ink-3"> · {provider}</span>}</span>
              <span className={row.open ? 'text-ok' : 'text-ink-3'}>{row.reason}</span>
            </li>
          })}
        </ul>}
        <p className="mt-1 text-[12px] leading-relaxed text-ink-3">This preview uses saved status. Choosing a model or account takes priority.</p>
      </div>}
    </div>
  )
}
