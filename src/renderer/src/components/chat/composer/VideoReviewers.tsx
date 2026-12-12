import { useEffect, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { checkReviewers, reviewers, type VideoAccess, type VideoChoice } from '@shared/video-accounts'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Modal, Spinner } from '../../ui'
import { Orb } from '../../Orb'

export function VideoReviewers({ current, choose, close }: {
  current?: string
  choose(choice: VideoChoice): void
  close(): void
}) {
  const accounts = useStore(s => s.accounts)
  const statuses = useStore(s => s.statuses)
  const usage = useStore(s => s.usage)
  const rows = reviewers(accounts, statuses, usage)
  const [query, search] = useState('')
  const [states, update] = useState<Record<string, VideoAccess>>({})
  const scope = JSON.stringify(rows.filter(r => !r.reason).map(r => [r.account.id, statuses[r.account.id]?.checkedAt]))
  useEffect(() => {
    const controller = new AbortController()
    update({})
    const profileIds = (JSON.parse(scope) as [string, number][]).map(([id]) => id)
    void checkReviewers(profileIds, id => api.videoCapability(id),
      (id, value) => update(old => ({ ...old, [id]: value })), controller.signal)
    return () => controller.abort()
  }, [scope])
  const matches = rows.filter(({ account, model }) =>
    [account.name, model?.label].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Modal open title="Choose a video reviewer" width={500} onClose={close}
      description="Checks access without sharing files. Picking a reviewer changes who receives the draft. Select each clip separately before sending.">
      <div className="flex min-h-0 flex-col px-6 pb-5">
        {(rows.length > 4 || query) && (
          <label className="mb-2 flex shrink-0 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 focus-within:border-ink-3">
            <Search className="size-4 text-ink-3" />
            <input type="search" aria-label="Find reviewer" placeholder="Find an account or model" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
              value={query} onChange={e => search(e.target.value)} />
          </label>
        )}
        <div className="min-h-0 overflow-y-auto" data-video-reviewers>
          {!matches.length && <p className="py-4 text-sm text-ink-2">{rows.length ? 'No matching accounts.' : 'Add or enable a ChatGPT account to use native video review.'}</p>}
          {matches.map(({ account, model, reason, temporary }) => {
            const access = states[account.id]
            const disabled = !!reason || !access || access === 'unavailable'
            const detail = reason || (access === 'ready' ? 'Video available' : access === 'unknown'
              ? 'Access unconfirmed' : access === 'unavailable' ? 'Video unavailable' : 'Checking access')
            return <button key={account.id} disabled={disabled} onClick={() => choose({ id: account.id, model: model.value })}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left enabled:hover:bg-hover">
              <span className={disabled ? 'opacity-40 grayscale' : undefined}><Orb account={account} size={22} /></span>
              <span className="min-w-0 flex-1 break-words text-[13px]">
                <span className="font-medium">{account.name}</span>
                {current === account.id && <span className="ml-2 text-xs text-ink-3">Current</span>}
                {model && <span className="block text-[12px] text-ink-2">{model.label}{temporary && !disabled ? ' · This review only' : ''}</span>}
              </span>
              <span className={cn('flex shrink-0 items-center gap-1 text-xs', access === 'ready' && !reason ? 'text-ok' : 'text-ink-3')}>
                {!reason && !access && <Spinner className="size-3" />}{detail}
              </span>
              {!disabled && <ChevronRight className="size-4 text-ink-3" />}
            </button>
          })}
        </div>
        <p className="mt-3 shrink-0 border-t border-line pt-3 text-xs leading-relaxed text-ink-2">Your saved models stay the same. You can always leave native review off and work locally.</p>
      </div>
    </Modal>
  )
}
