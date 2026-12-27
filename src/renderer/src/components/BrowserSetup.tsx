import { useEffect, useState } from 'react'
import { AppWindow, ArrowRight, ChevronRight, X } from 'lucide-react'
import { useStore } from '@/store'
import { useWhile } from '@/lib/while'
import { api, cn } from '@/lib/util'
import { Modal, Button } from './ui'
import { YourBrowserCard, braveChip } from './YourBrowser'

const key = 'ensemble.browserSetup.dismissed'
const hide = () => { try { localStorage.setItem(key, '1') } catch { /* Session-only dismissal. */ } }

function useBrowserStatus() {
  const status = useStore(s => s.brave)
  useEffect(() => {
    if (status) return
    let live = true
    void api.braveStatus().then(next => {
      if (live && !useStore.getState().brave) useStore.setState({ brave: next })
    }, () => undefined)
    return () => { live = false }
  }, [status])
  return status
}

/** The update invite never reopens a dialog or grants access. A permanent entry lives in Settings › Connected apps. */
export function BrowserInvite() {
  const upgraded = useStore(s => s.env.upgraded)
  const setting = useStore(s => s.settings.yourBrowser)
  const update = useStore(s => s.update)
  const setModal = useStore(s => s.setModal)
  const status = useBrowserStatus()
  const [closed, setClosed] = useState(() => {
    try { return !!localStorage.getItem(key) } catch { return false }
  })
  if (setting === 'off' || !status || ['downloading', 'ready', 'installing'].includes(update?.state || '')) return null
  const reload = status.state === 'connected' && !!status.outdated
  if (closed || (!reload && (!upgraded || status.state !== 'waiting'))) return null
  return (
    <div className="no-drag relative mt-1.5 flex items-start rounded-xl bg-glass p-1 shadow-card" data-browser-invite>
      <button type="button" className="flex min-w-0 flex-1 flex-col gap-1 rounded-lg p-2 text-left hover:bg-hover" onClick={() => setModal({ kind: 'browser-setup' })}>
        <span className="flex items-center gap-2 text-[13px] font-medium"><AppWindow className="size-4 text-accent" />{reload ? 'Reload extension' : 'Use your browser'}</span>
        <span className="text-[12px] leading-snug text-ink-3">{reload ? 'Refresh the extension to reconnect.' : 'Connect Brave or Chrome once for the whole team.'}</span>
        <span className="mt-0.5 flex items-center gap-1 text-[12px] font-medium text-accent">{reload ? 'Show steps' : 'Set up extension'} <ArrowRight className="size-3.5" /></span>
      </button>
      <button aria-label="Dismiss browser setup" title="Find it later in Settings › Connected apps" className="rounded-lg p-1.5 text-ink-3 hover:bg-hover hover:text-ink" onClick={() => { setClosed(true); if (!reload) hide() }}><X className="size-3.5" /></button>
    </div>
  )
}

export function BrowserConnector() {
  const status = useBrowserStatus()
  const setting = useStore(s => s.settings.yourBrowser)
  const setModal = useStore(s => s.setModal)
  const chip = braveChip(status, setting)
  return (
    <button data-browser-entry className="mb-3 flex w-full items-center gap-3 rounded-xl bg-surface-2 p-3 text-left hover:bg-hover" onClick={() => setModal({ kind: 'browser-setup' })}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-ink-2 shadow-card"><AppWindow className="size-4" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium">Browser extension</span>
        <span className="block text-xs text-ink-3">Brave or Chrome · one setup for all accounts</span>
      </span>
      <span className={cn('shrink-0 text-xs font-medium', chip.tone === 'ok' ? 'text-ok' : 'text-ink-2')}>{status?.state === 'waiting' ? 'Set up' : chip.label}</span>
      <ChevronRight className="size-4 text-ink-3" />
    </button>
  )
}

export function BrowserSetupDialog() {
  const open = useStore(s => s.modal?.kind === 'browser-setup')
  const setting = useStore(s => s.settings.yourBrowser)
  const status = useStore(s => s.brave)
  const setModal = useStore(s => s.setModal)
  const run = useStore(s => s.run)
  const accounts = useStore(s => s.accounts)
  const statuses = useWhile(open, s => s.statuses)
  const ready = accounts.filter(a => a.provider !== 'operator' && !a.spawned && a.enabled && statuses[a.id]?.state === 'ready')
  const close = () => setModal(null)
  if (!open) return null
  return (
    <Modal open onClose={close} title="Browser extension" description="Use your signed-in tabs with Ensemble. No separate download." width={540}>
      <div className="min-h-0 overflow-y-auto px-6 pb-5" data-browser-setup>
        <YourBrowserCard setting={setting} />
        <div className="mt-3 flex items-center gap-3">
          <div className="min-w-0 flex-1 text-[12px] leading-relaxed text-ink-3" role="status">
            {setting === 'off' ? 'Access is off. Choose Ask first to allow requests.' : setting === 'on'
              ? 'Always is on. Agents can use any site without asking.'
              : 'Ask first checks each chat and site. Full access skips these questions.'}
            {status?.state === 'connected' && !status.outdated && !status.error && setting !== 'off' && ready.length > 0 && (
              <span className="mt-1 block truncate font-medium text-ink-2" title={ready.map(a => a.name).join(', ')}>
                {ready.length} {ready.length === 1 ? 'account' : 'accounts'} ready for the next message
              </span>
            )}
          </div>
          {setting !== 'ask' && <Button size="sm" onClick={() => void run(api.updateSettings({ yourBrowser: 'ask' }))}>Ask first</Button>}
          <Button size="sm" onClick={close}>{status?.state === 'connected' ? 'Done' : 'Close'}</Button>
        </div>
      </div>
    </Modal>
  )
}
