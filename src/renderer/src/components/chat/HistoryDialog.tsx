import { useMemo, useState } from 'react'
import { ArrowUpRight, FileText, History, Search, Undo2 } from 'lucide-react'
import type { RewindPreview } from '@shared/types'
import { useStore, workingIn } from '@/store'
import { api, cn, duration } from '@/lib/util'
import { samePath } from '@/lib/derive'
import { Button, Modal, Segmented, inputClass } from '../ui'
import { Orb } from '../Orb'
import { revealItem } from './Transcript'
import { filterHistory, historyOf, type Change } from './history'

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const statusOf = ({ turn, canRestore }: Change) => turn.undone ? 'Restored' : turn.status === 'error' ? 'Failed'
  : turn.status === 'interrupted' ? 'Interrupted' : canRestore ? 'Checkpoint' : 'Recorded changes'

export function HistoryDialog() {
  const modal = useStore(s => s.modal)
  return modal?.kind === 'history' ? <HistoryBody key={modal.chatId} chatId={modal.chatId} /> : null
}

function HistoryBody({ chatId }: { chatId: string }) {
  const close = useStore(s => s.setModal)
  const items = useStore(s => s.items)
  const members = useStore(s => s.members)
  const chat = useStore(s => s.chats.find(c => c.id === chatId))
  const working = useStore(s => workingIn(s, chatId)) > 0
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'restore' | 'unfinished'>('all')
  const [selected, select] = useState('')
  const [applying, setApplying] = useState(false)
  const all = useMemo(() => Object.entries(items).flatMap(([key, list]) => {
    if (!key.startsWith(chatId + ':')) return []
    const id = key.slice(chatId.length + 1)
    return historyOf(id, members[id]?.name || 'Former teammate', list)
  }).sort((a, b) => b.turn.ts - a.turn.ts), [chatId, items, members])
  const rows = useMemo(() => filterHistory(all, query, filter), [all, query, filter])
  const chosen = rows.find(r => r.turn.id === selected) || rows[0]
  return (
    <Modal open onClose={() => !applying && close(null)} title="Time machine" width={796}
      description="Review file changes and unfinished replies from this chat. Preview a checkpoint before restoring files.">
      <div data-history className="flex min-h-0 flex-col">
        <div className="flex items-center gap-4 px-6 py-3">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <input type="search" disabled={applying} aria-label="Find a change" placeholder="Find a file, task or teammate" className={cn(inputClass, 'w-full pl-9')} value={query} onChange={e => setQuery(e.target.value)} />
          </label>
          <Segmented value={filter} onChange={v => !applying && setFilter(v)} options={[
            { value: 'all', label: 'All' }, { value: 'restore', label: 'Checkpoints' }, { value: 'unfinished', label: 'Unfinished' },
          ]} />
        </div>
        {chosen && chat ? (
          <div className="grid h-[min(430px,56vh)] min-h-0 grid-cols-[41%_59%] border-t border-line">
            <div className="min-h-0 overflow-y-auto border-r border-line bg-surface-2 p-2" aria-label="Changes">
              {rows.map(row => (
                <button key={row.turn.id} disabled={applying} aria-pressed={row === chosen} onClick={() => select(row.turn.id)}
                  className={cn('block w-full rounded-[10px] px-3 py-3 text-left', row === chosen ? 'bg-active shadow-[inset_3px_0_var(--link)]' : 'hover:bg-hover')}>
                  <span className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
                    <Orb account={members[row.accountId]} size={13}/><span className="min-w-0 flex-1 truncate">{row.agent}</span>{date.format(row.turn.ts)}
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-[13px] leading-5 font-medium text-ink [overflow-wrap:anywhere]">{row.title}</span>
                  <span className={cn('mt-1 block text-xs', row.turn.status !== 'done' ? 'text-warn' : row.canRestore ? 'text-link' : 'text-ink-3')}>{statusOf(row)}</span>
                </button>
              ))}
            </div>
            <Detail key={chosen.turn.id} row={chosen} cwd={chat.cwd} chatId={chatId} working={working} applying={applying} setApplying={setApplying} />
          </div>
        ) : (
          <div className="flex min-h-48 flex-col items-center justify-center gap-2 border-t border-line px-10 text-center text-[13px] text-ink-3">
            <History className="mb-1 size-6" />
            <strong className="font-medium text-ink">{!all.length ? 'No changes recorded yet' : 'No matching changes'}</strong>
            {!all.length ? 'File edits and interrupted replies will appear here.' :
              <Button variant="ghost" onClick={() => { setQuery(''); setFilter('all') }}>Show all changes</Button>}
          </div>
        )}
      </div>
    </Modal>
  )
}

function Detail({ row, cwd, chatId, working, applying, setApplying }: {
  row: Change; cwd: string; chatId: string; working: boolean; applying: boolean; setApplying(value: boolean): void
}) {
  const [preview, setPreview] = useState<RewindPreview | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const changes = useStore(s => s.changes[chatId])
  const jump = async (): Promise<void> => {
    const s = useStore.getState()
    s.setModal(null)
    s.setView('chat')
    await s.openChat(chatId, row.accountId)
    revealItem(chatId, row.accountId, row.at)
  }
  const restore = async (write: boolean): Promise<void> => {
    if (write && !preview?.previewId) return
    write ? setApplying(true) : setChecking(true)
    setError('')
    try {
      const result = await api.rewind(chatId, row.accountId, row.turn.id, write, preview?.previewId)
      if (!result.ok) {
        setPreview(null)
        setError(result.error || 'This checkpoint is no longer available.')
      } else if (write) {
        const s = useStore.getState()
        s.setModal(null)
        s.refreshChanges(chatId)
        s.toast('Files restored. The conversation is unchanged.')
      } else setPreview(result)
    } catch {
      setPreview(null)
      setError('Could not confirm the file state. Check the project before trying again.')
    } finally {
      setChecking(false)
      setApplying(false)
    }
  }
  const files = preview?.files || row.files
  const base = cwd.replaceAll('\\', '/').replace(/\/+$/, '') + '/'
  return (
    <section className="flex min-h-0 min-w-0 flex-col" data-history-detail>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="text-xs text-ink-3">{row.agent} · {date.format(row.turn.ts)} · {duration(row.turn.durationMs)}</div>
        <h3 className="mt-2 text-[15px] leading-snug font-semibold text-ink [overflow-wrap:anywhere]">{row.title}</h3>
        <div className="mt-5 flex items-center justify-between gap-3 text-[12px] font-medium text-ink-2">
          {preview ? 'Files to restore' : 'Recorded edits'} · {files.length}
          {preview && <span className="flex gap-2 tabular-nums"><span className="text-ok">+{preview.added}</span><span className="text-bad">−{preview.removed}</span></span>}
        </div>
        <ul className="mt-1 divide-y divide-line">
          {files.map((file, i) => {
            const path = file.replaceAll('\\', '/')
            const changed = !preview && changes?.repo && changes.files.find(f => samePath(path, f.path))
            return <li key={i} className="flex gap-2 py-2 text-[12px] leading-5 text-ink">
              <FileText className="mt-0.5 size-4 shrink-0 text-ink-3" /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{path.startsWith(base) ? path.slice(base.length) : path}</span>
              {changed && <button className="self-start text-link hover:underline" title="Compare the current file with the last Git commit"
                onClick={() => useStore.getState().setModal({kind: 'diff', chatId, path: changed.path})}>Current diff</button>}
            </li>
          })}
        </ul>
        {!files.length && <p className="mt-2 text-[13px] text-ink-3">{preview ? 'The files already match this checkpoint.' : 'No file paths were recorded in this reply.'}</p>}
        {!row.canRestore && <p className="mt-4 text-[13px] leading-relaxed text-ink-3">{row.turn.undone ? 'This checkpoint was already restored.' : 'This reply has no file checkpoint. You can still review the conversation.'}</p>}
      </div>
      <div className="border-t border-line px-5 py-3">
        {error && <p role="alert" className="mb-3 text-[13px] text-bad">{error}</p>}
        {preview && !!files.length && <p role="status" className="mb-3 text-[13px] leading-relaxed text-ink-2">Restoring these files will also undo later edits to them. The conversation stays unchanged.</p>}
        {working && row.canRestore && <p className="mb-2 text-xs text-ink-3">Wait for the team to finish before restoring.</p>}
        <div className="flex items-center justify-between gap-2">
          {preview ? <>
            <Button variant="ghost" disabled={applying} onClick={() => setPreview(null)}>Cancel</Button>
            {!!files.length && <Button variant="danger" disabled={working || applying || !preview.previewId} onClick={() => void restore(true)}><Undo2 className="size-4" />{applying ? 'Restoring…' : 'Restore files'}</Button>}
          </> : <>
            <Button variant="ghost" onClick={() => void jump()}>View reply <ArrowUpRight className="size-4" /></Button>
            {row.canRestore && <Button variant="primary" disabled={checking || working} onClick={() => void restore(false)}>{checking ? 'Checking…' : 'Preview restore'}</Button>}
          </>}
        </div>
      </div>
    </section>
  )
}
