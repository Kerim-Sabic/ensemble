import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, FileText, MessageSquarePlus, RefreshCw, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { FilePreview } from '@shared/types'
import { APP_LIMITS } from '@shared/iui'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Modal, Segmented, Spinner } from './ui'
import { ChangesSection } from './Inspector'
import { PagePreview } from './iui/AppFrame'
import { composerBus } from './chat/Composer'
import { feedbackDraft, pinAt, recentFile, type Pin } from './workspace'

const storage = (id: string) => 'ensemble.workspace.recent.' + id

export function DeliverablesDialog() {
  const modal = useStore(s => s.modal)
  const setModal = useStore(s => s.setModal)
  const id = modal?.kind === 'preview' || modal?.kind === 'deliverables' ? modal.chatId : ''
  const folder = useStore(s => id && s.chats.find(c => c.id === id)?.cwd || '')
  if (!id) return null
  let recent
  try { recent = recentFile(localStorage.getItem(storage(id)), folder) } catch { /* storage unavailable */ }
  const last = recent
  if (modal?.kind === 'deliverables') return (
    <Modal open title="Project workspace" width={640} onClose={() => setModal(null)}>
      {last && <button className="mx-5 mt-3 flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3 text-left hover:bg-hover"
        onClick={() => setModal({ kind: 'preview', chatId: id, path: last.path })}>
        <FileText className="size-4 shrink-0 text-ink-2" />
        <span className="min-w-0 flex-1"><span className="block text-xs text-ink-2">Last opened in this project</span>
          <span className="block truncate text-sm font-medium">{last.path}</span></span>
        <ArrowUpRight className="size-4" />
      </button>}
      <div className="min-h-0 overflow-y-auto px-2 pb-2" data-deliverables>
        <ChangesSection chatId={id} />
      </div>
    </Modal>
  )
  if (modal?.kind !== 'preview') return null
  return <Preview key={JSON.stringify([id, modal.path])} chatId={id} path={modal.path} folder={folder}
    phone={last?.path === modal.path && last.phone} />
}

type Document = Extract<FilePreview, { text: string }>
type Leave = 'reload' | 'close' | 'back'
function Preview({ chatId, path, folder, phone }: { chatId: string; path: string; folder: string; phone: boolean }) {
  const setModal = useStore(s => s.setModal)
  const sourceFolder = useRef(folder).current
  const [data, setData] = useState<FilePreview>()
  const [size, setSize] = useState<'full' | 'phone'>(phone ? 'phone' : 'full')
  const [version, reload] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [edit, setEdit] = useState(false)
  const [text, setText] = useState('')
  const [rendered, render] = useState('')
  const [saved, setSaved] = useState<{ text: string; file: string }>()
  const [saving, setSaving] = useState(false)
  const [leave, setLeave] = useState<Leave>()
  const [comment, setComment] = useState(false)
  const [note, setNote] = useState('')
  const [pin, setPin] = useState<Pin>()
  const input = useRef<HTMLInputElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const scroll = useRef({ left: 0, top: 0 })
  const doc = data && 'text' in data ? data : undefined
  const page = doc?.format === 'html'
  const changed = doc && text !== doc.text
  const copy = saved?.text === text ? saved.file : ''
  const dirty = changed && !copy
  const tooLarge = text.length > APP_LIMITS.html || new TextEncoder().encode(text).length > APP_LIMITS.html
  const switched = folder !== sourceFolder
  useEffect(() => {
    if (!comment || !page) return
    const frame = viewport.current?.querySelector('iframe')
    if (!frame) return
    const track = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data?.__iui !== 1 || event.data.kind !== 'offset') return
      const { left, top } = event.data
      if (![left, top].every(n => Number.isSafeInteger(n) && Math.abs(n) <= 50_000_000)) return
      if (left !== scroll.current.left || top !== scroll.current.top) setPin(undefined)
      scroll.current = { left, top }
    }
    const start = () => frame.contentWindow?.postMessage({ __iui: 1, kind: 'previewScroll' }, '*')
    window.addEventListener('message', track)
    frame.addEventListener('load', start)
    start()
    const observer = new ResizeObserver(() => {
      setPin(p => p && (p.width !== frame.clientWidth || p.height !== frame.clientHeight) ? undefined : p)
    })
    observer.observe(frame)
    return () => {
      observer.disconnect()
      frame.removeEventListener('load', start)
      window.removeEventListener('message', track)
    }
  }, [comment, page])
  useEffect(() => {
    let live = true
    if (switched) return
    api.previewDeliverable(chatId, path).then(result => {
      if (!live) return
      setData(result)
      if ('text' in result) {
        setText(result.text)
        render(result.text)
      }
    }, () => live && setData({ error: 'Preview unavailable. Check the project and try again.' }))
    return () => { live = false }
    // A project switch must never overwrite a draft or load the same path from the new folder.
  }, [chatId, path, version, sourceFolder])

  useEffect(() => {
    if (!doc || switched) return
    try { localStorage.setItem(storage(chatId), JSON.stringify({ folder, path, phone: page && size === 'phone' })) } catch { /* optional */ }
  }, [chatId, doc, path, folder, switched, size, page])
  useEffect(() => {
    if (text === rendered || tooLarge) return
    const timer = setTimeout(() => { setNotice(''); render(text) }, 300)
    return () => clearTimeout(timer)
  }, [text, rendered, tooLarge])

  function exit(action: Leave, confirmed = false) {
    if (saving) return
    if (!confirmed && (dirty || note.trim())) { setLeave(action); return }
    if (action === 'reload') {
      setLeave(undefined)
      setData(undefined)
      setSaved(undefined)
      setNotice('')
      setError('')
      setPin(undefined)
      setNote('')
      setComment(false)
      reload(n => n + 1)
    } else setModal(action === 'back' ? { kind: 'deliverables', chatId } : null)
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      const file = await api.saveDeliverableCopy(chatId, sourceFolder, path, text)
      if (file) {
        setSaved({ file, text })
        useStore.getState().refreshChanges(chatId)
      }
    } catch (e) {
      setError(String(e).includes('EEXIST') ? 'That file already exists. Choose a new name.' : 'Could not save. Choose a new local filename with the same extension.')
    }
    finally { setSaving(false) }
  }

  function draft() {
    if (!note.trim() || switched || dirty) return
    const event = new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text: feedbackDraft(copy || path, note, pin) } })
    if (!composerBus.dispatchEvent(event)) setModal(null)
    else setError('Return to the original chat to draft feedback.')
  }

  return (
    <Modal open bare title="Project workspace" width={1180} onClose={() => leave ? setLeave(undefined) : exit('close')}>
      <div className="flex h-[82vh] min-h-0 flex-col" data-file-preview>
        <header className="flex shrink-0 items-center gap-3 px-4 py-3">
          <Button variant="ghost" onClick={() => exit('back')}><ArrowLeft className="size-4" /> Deliverables</Button>
          <span title={path} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{path}</span>
          {doc && !comment && <Segmented<'preview' | 'edit'> value={edit ? 'edit' : 'preview'} onChange={v => setEdit(v === 'edit')}
            options={[{ value: 'preview', label: 'Preview' }, { value: 'edit', label: 'Edit' }]} />}
          {page && !comment && <Segmented<'full' | 'phone'> value={size} onChange={setSize}
            options={[{ value: 'full', label: 'Full width' }, { value: 'phone', label: 'Phone' }]} />}
          <IconButton label="Reload preview" disabled={switched} onClick={() => exit('reload')}><RefreshCw className="size-4" /></IconButton>
          <Button variant="ghost" onClick={() => exit('close')}>Close</Button>
        </header>
        {leave && <div role="alert" className="flex items-center gap-2 border-t border-line bg-surface-2 px-5 py-2 text-sm">
          <span className="flex-1">Discard {dirty && note.trim() ? 'your changes and feedback' : dirty ? 'your unsaved changes' : 'your feedback'}?</span>
          <Button autoFocus onClick={() => setLeave(undefined)}>Keep working</Button>
          <Button variant="danger" onClick={() => exit(leave, true)}>Discard</Button>
        </div>}
        <div className="flex min-h-0 flex-1 border-y border-line bg-surface">
          {doc && edit && <textarea aria-label="Edit a copy" wrap={page ? 'off' : 'soft'} spellCheck={false} value={text} readOnly={saving || !!leave}
            className="w-[42%] resize-none border-r border-line bg-surface-2 p-5 font-mono text-[13px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--action)]"
            onChange={e => { setError(''); setText(e.target.value) }} />}
          <div className="flex min-w-0 flex-1 justify-center overflow-hidden bg-surface-2">
            <div ref={viewport} className="relative max-w-full bg-surface shadow-card" style={{ width: page && size === 'phone' ? 390 : '100%' }}>
              <div className="h-full overflow-y-auto">
                {!data ? <div className="grid h-48 place-items-center"><Spinner /></div>
                  : 'error' in data ? <p role="alert" className="p-10 text-center text-sm text-ink-2">{data.error}</p>
                  : <Output key={version} format={data.format} text={rendered} onNote={setNotice} />}
              </div>
              {comment && page && <button aria-label="Pin feedback on the preview" className="absolute inset-0 cursor-crosshair ring-2 ring-inset ring-[var(--action)]"
                onWheel={e => {
                  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? e.currentTarget.clientHeight : 1)
                  viewport.current?.querySelector('iframe')?.contentWindow?.postMessage({ __iui: 1, kind: 'previewScroll', dy }, '*')
                }}
                onClick={e => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setPin({ ...pinAt(e.detail ? e.clientX - r.left : r.width / 2, e.detail ? e.clientY - r.top : r.height / 2, r.width, r.height), scroll: scroll.current })
                  input.current?.focus()
                }}>
                {pin && <span data-pin className="absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-blue-600 text-xs font-bold text-white shadow-md"
                  style={{ left: 'clamp(14px,' + pin.x + '%,100% - 14px)', top: 'clamp(14px,' + pin.y + '%,100% - 14px)' }}>1</span>}
              </button>}
            </div>
          </div>
        </div>
        {doc && <footer className="flex shrink-0 flex-col gap-2 px-5 py-3">
          {(error || switched || tooLarge) && <p role="alert" className="text-xs text-warn">{switched ? 'The project changed. Save your copy before leaving this preview.' : tooLarge ? 'Over 300 KB. Preview paused until the file is smaller.' : error}</p>}
          {comment ? <div className="flex items-center gap-2">
            {pin && <Button size="sm" onClick={() => setPin(undefined)}>Pin 1 <X className="size-3" /></Button>}
            <input ref={input} autoFocus aria-label="Feedback" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-[13px]"
              placeholder={page && !pin ? 'Click a spot above or leave a note for the whole page' : 'What should change?'}
              value={note} maxLength={2000} onChange={e => setNote(e.target.value)} />
            <Button variant="ghost" onClick={() => { setComment(false); setPin(undefined) }}>Back</Button>
            <Button variant="primary" disabled={!note.trim() || switched} onClick={draft}>Add to draft <ArrowUpRight className="size-4" /></Button>
          </div> : <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-xs text-ink-2" role="status" title={copy || undefined}>
              {dirty ? 'Unsaved changes · Save a copy to give feedback' : copy ? 'Copy saved · ' + copy : page ? 'Offline preview · Only embedded content loads' : 'Local document'}
              {notice && <span className="ml-3 text-warn">{notice}</span>}
            </p>
            {copy && <Button variant="ghost" onClick={() => void api.showInFolder(copy)}>Show in folder</Button>}
            {!dirty && <Button variant="ghost" disabled={switched || saving || text !== rendered}
              onClick={() => { setEdit(false); setComment(true) }}><MessageSquarePlus className="size-4" />{note ? 'Resume feedback' : 'Feedback'}</Button>}
            {(edit || dirty) && <Button variant="primary" disabled={!text.trim() || tooLarge || saving || !!leave}
              onClick={() => void save()}>{saving ? 'Saving…' : 'Save a copy…'}</Button>}
          </div>}
        </footer>}
      </div>
    </Modal>
  )
}

function Output({ format, text, onNote }: { format: Document['format']; text: string; onNote(s: string): void }) {
  if (!text.trim()) return <p className="p-10 text-center text-sm text-ink-2">Start typing to preview your work.</p>
  if (format === 'html') return <PagePreview html={text} onNote={onNote} />
  if (format === 'markdown' && text.length <= 80_000) return (
    <article className="md mx-auto max-w-[760px] px-9 py-8 [overflow-wrap:anywhere]">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
        a: ({ children }) => <span className="text-ink-2">{children}</span>,
        img: ({ alt }) => <em>{alt || 'Image'}</em>,
      }}>{text}</ReactMarkdown>
    </article>
  )
  return <pre className="mx-auto max-w-[840px] px-8 py-6 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</pre>
}
