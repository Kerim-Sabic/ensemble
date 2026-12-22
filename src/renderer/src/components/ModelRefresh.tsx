import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { api, cn } from '@/lib/util'

/** Radix mounts the menu contents on open, including keyboard opens. Keep the existing
 * choices usable during discovery and keep the menu open for an explicit retry. */
export function ModelRefresh({ id }: { id: string }) {
  const [attempt, retry] = useState(0)
  const [state, setState] = useState<'checking' | 'ready' | 'failed'>('checking')
  useEffect(() => {
    let active = true
    setState('checking')
    void api.refreshModels(id).then(ok => {
      if (active) setState(ok ? 'ready' : 'failed')
    }, () => { if (active) setState('failed') })
    return () => { active = false }
  }, [id, attempt])
  return (
    <DropdownMenu.Item
      disabled={state === 'checking'}
      className="flex min-h-8 items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-ink-3 outline-none data-[highlighted]:bg-hover data-[highlighted]:text-ink"
      onSelect={event => { event.preventDefault(); retry(n => n + 1) }}
    >
      <RefreshCw className={cn('size-3.5', state === 'checking' && 'animate-spin')} />
      <span aria-live="polite">{state === 'checking' ? 'Checking for new models…' : state === 'failed' ? 'Couldn’t refresh models · Retry' : 'Refresh models'}</span>
    </DropdownMenu.Item>
  )
}
