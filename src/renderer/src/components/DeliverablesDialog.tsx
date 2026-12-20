import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, FileText, MessageSquarePlus, RefreshCw, Ruler, X } from 'lucide-react'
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
import { addCopy, checkSizes, fingerprint, historyKey, loadCopies, pageFindings, type Copy, type Viewport } from './versions'
import { SizeCheck } from './SizeCheck'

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
  const [mode, setMode] = useState<'preview' | 'edit' | 'compare'>('preview')
  const edit = mode === 'edit'
  const compare = mode === 'compare'
  const [history, setHistory] = useState(() => loadCopies(chatId, folder))
  const copies = history.filter(c => c.source === path)
  const [base, setBase] = useState<string>('')
  const [findings, setFindings] = useState<string[]>()
  const [unmeasured, setUnmeasured] = useState(false)
  const [details, setDetails] = useState(false)
  const [text, setText] = useState('')
  const [rendered, render] = useState('')
  const [saved, setSaved] = useState<{ text: string; file: string; relative?: string }>()
  const [saving, setSaving] = useState(false)
  const [leave, setLeave] = useState<Leave>()
  const [comment, setComment] = useState(false)
  const [note, setNote] = useState('')
  const [pin, setPin] = useState<Pin>()
  const [check, setCheck] = useState<{ id: number; html: string; sizes: Viewport[] }>()
  const checks = useRef(0)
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
  // A size check belongs to the exact text it loaded. Whatever changes or hides that text ends it.
  useEffect(() => {
    if (check && (check.html !== text || switched || tooLarge || comment || !page)) setCheck(undefined)
  }, [check, text, switched, tooLarge, comment, page])
  useEffect(() => {
    setUnmeasured(false)
    if (!page || findings) return
    const timeout = setTimeout(() => setUnmeasured(true), 6000)
    return () => clearTimeout(timeout)
  }, [page, findings, rendered])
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
    const timer = setTimeout(() => { setNotice(''); setFindings(undefined); render(text) }, 300)
    return () => clearTimeout(timer)
  }, [text, rendered, tooLarge])

  function exit(action: Leave, confirmed = false) {
    if (saving) return
    if (!confirmed && (dirty || note.trim())) { setLeave(action); return }
    if (action === 'reload') {
      setLeave(undefined)
      setData(undefined)
      setSaved(undefined)
      setMode('preview')
      setFindings(undefined)
      setDetails(false)
      setNotice('')
      setError('')
      setPin(undefined)
      setNote('')
      setComment(false)
      setCheck(undefined)
      reload(n => n + 1)
    } else setModal(action === 'back' ? { kind: 'deliverables', chatId } : null)
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      const result = await api.saveDeliverableCopy(chatId, sourceFolder, path, text)
      if (result) {
        setSaved({ ...result, text })
        useStore.getState().refreshChanges(chatId)
        if (result.relative) {
          try {
            const next = addCopy(history, { source: path, path: result.relative, at: Date.now(), hash: await fingerprint(text) })
            setHistory(next)
            localStorage.setItem(historyKey(chatId), JSON.stringify({ folder: sourceFolder, copies: next }))
          } catch { setError('Copy saved. Its location could not be remembered.') }
        }
      }
    } catch (e) {
      setError(String(e).includes('EEXIST') ? 'That file already exists. Choose a new name.' : 'Could not save. Choose a new local filename with the same extension.')
    }
    finally { setSaving(false) }
  }

  // Added to the end of the chat's open draft, for the person to read and send. Never sent from here.
  function hand(text: string) {
    const event = new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } })
    if (!composerBus.dispatchEvent(event)) setModal(null)
    else setError('Return to the original chat to draft feedback.')
  }

  function draft() {
    if (!note.trim() || switched || dirty) return
    hand(feedbackDraft(copy || path, note, pin))
  }

  // A fix request names a saved file and leaves this dialog, so nothing unsaved may be left behind.
  const blocked = dirty ? 'Save a copy first, so there is a saved file to fix.'
    : note.trim() ? 'Finish or clear your feedback note first.' : saving || leave || switched ? '' : undefined

  function measure() {
    const frame = viewport.current?.querySelector('iframe')
    setDetails(false)
    setError('')
    setCheck({ id: ++checks.current, html: text, sizes: checkSizes(frame ? { width: frame.clientWidth, height: frame.clientHeight } : undefined) })
  }

  return (
    <Modal open bare title="Project workspace" width={1180} onClose={() => leave ? setLeave(undefined) : check ? setCheck(undefined) : exit('close')}>
      <div className="flex h-[82vh] min-h-0 flex-col" data-file-preview>
        <header className="flex shrink-0 items-center gap-3 px-4 py-3">
          <Button variant="ghost" onClick={() => exit('back')}><ArrowLeft className="size-4" /> Deliverables</Button>
          <span title={path} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{path}</span>
          {doc && !comment && <Segmented<typeof mode> value={mode} onChange={v => {
            if (v === 'compare') setBase(changed ? '' : copies[0]?.path || '')
            setCheck(undefined)
            setMode(v)
          }} options={[{ value: 'preview', label: 'Preview' }, { value: 'edit', label: 'Edit' },
            { value: 'compare', label: 'Compare', badge: copies.length }]} />}
          {page && !comment && <Segmented<'full' | 'phone'> value={size} onChange={v => { setCheck(undefined); setSize(v) }}
            options={[{ value: 'full', label: 'Full width' }, { value: 'phone', label: 'Phone' }]} />}
          {page && !comment && <Button size="sm" variant="soft" aria-pressed={!!check}
            className={check ? '!bg-[color-mix(in_oklab,var(--action)_15%,transparent)] !text-[var(--action)]' : ''}
            title="Measure this page at phone, tablet and desktop widths"
            disabled={!check && (!text.trim() || tooLarge || switched || saving || !!leave)}
            onClick={() => check ? setCheck(undefined) : measure()}><Ruler className="size-3.5" /> Check sizes</Button>}
          <IconButton label="Reload preview" disabled={switched} onClick={() => exit('reload')}><RefreshCw className="size-4" /></IconButton>
          <Button variant="ghost" onClick={() => exit('close')}>Close</Button>
        </header>
        {leave && <div role="alert" className="flex items-center gap-2 border-t border-line bg-surface-2 px-5 py-2 text-sm">
          <span className="flex-1">Discard {dirty && note.trim() ? 'your changes and feedback' : dirty ? 'your unsaved changes' : 'your feedback'}?</span>
          <Button autoFocus onClick={() => setLeave(undefined)}>Keep working</Button>
          <Button variant="danger" onClick={() => exit(leave, true)}>Discard</Button>
        </div>}
        <div className="relative flex min-h-0 flex-1 border-y border-line bg-surface">
          <div className="contents" inert={!!check}>
          {doc && compare && <Comparison key={JSON.stringify([base, switched])} selected={base} copies={copies}
            original={doc} chatId={chatId} phone={!!page && size === 'phone'} onSelect={setBase} switched={switched}
            working={text} disabled={!!(dirty || saving || leave || note.trim())} onUse={value => {
              setSaved(undefined)
              setText(value)
              setMode('edit')
            }} />}
          {doc && edit && <textarea aria-label="Edit a copy" wrap={page ? 'off' : 'soft'} spellCheck={false} value={text} readOnly={saving || !!leave}
            className="w-[42%] resize-none border-r border-line bg-surface-2 p-5 font-mono text-[13px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--action)]"
            onChange={e => { setError(''); setText(e.target.value) }} />}
          <div className="flex min-w-0 flex-1 flex-col">
          {compare && <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4 text-xs">
            <span className="size-2 rounded-full bg-[var(--action)]" />
            <strong className="font-medium">{dirty ? 'Your edit' : copy ? 'Saved copy' : 'Original'}</strong>
            <span className="truncate text-ink-3">{copy ? copy.split(/[\\/]/).pop() : path}</span>
          </div>}
          <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-surface-2">
            <div ref={viewport} className="relative max-w-full bg-surface shadow-card" style={{ width: page && size === 'phone' ? 390 : '100%' }}>
              <div className="h-full overflow-y-auto">
                {!data ? <div className="grid h-48 place-items-center"><Spinner /></div>
                  : 'error' in data ? <p role="alert" className="p-10 text-center text-sm text-ink-2">{data.error}</p>
                  : <Output key={version} format={data.format} text={rendered} onNote={setNotice}
                      onChecks={raw => setFindings(pageFindings(raw))} />}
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
          </div>
          {check && <SizeCheck key={check.id} html={check.html} sizes={check.sizes} file={copy || path}
            source={dirty ? 'Your edit' : copy ? 'Saved copy' : 'Original'} blocked={blocked} onNote={setNotice}
            onDraft={request => blocked === undefined && hand(request)} onClose={() => setCheck(undefined)} />}
        </div>
        {doc && <footer className="flex shrink-0 flex-col gap-2 px-5 py-3">
          {page && !comment && details && findings && !tooLarge && text === rendered &&
            <div data-findings className="max-h-28 overflow-auto border-b border-line pb-2 text-xs leading-5 text-ink-2">
              <p>{compare ? 'Right preview' : 'Current preview'} · {findings.length ? 'Checks for' : 'No issues detected with'} horizontal overflow, unloaded images, missing alt attributes and repeated IDs.</p>
              {findings.map(f => <p key={f} className="text-warn">{f}</p>)}
            </div>}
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
            {page && !tooLarge && text === rendered && !!text.trim() && <Button size="sm" variant="soft" aria-expanded={details}
              disabled={!findings} onClick={() => setDetails(!details)} className={findings?.length ? 'text-warn' : ''}>
              {!findings ? unmeasured ? 'Checks unavailable' : 'Checking…' : findings.length ? findings.length + (findings.length === 1 ? ' issue' : ' issues') : 'Page checks'}
            </Button>}
            {copy && <Button variant="ghost" onClick={() => void api.showInFolder(copy)}>Show in folder</Button>}
            {!dirty && <Button variant="ghost" disabled={switched || saving || text !== rendered}
              onClick={() => { setMode('preview'); setComment(true) }}><MessageSquarePlus className="size-4" />{note ? 'Resume feedback' : 'Feedback'}</Button>}
            {(edit || dirty) && <Button variant="primary" disabled={!text.trim() || tooLarge || saving || !!leave}
              onClick={() => void save()}>{saving ? 'Saving…' : 'Save a copy…'}</Button>}
          </div>}
        </footer>}
      </div>
    </Modal>
  )
}

function Comparison({ selected, copies, original, chatId, phone, onSelect, switched, working, disabled, onUse }: {
  selected: string; copies: Copy[]; original: Document; chatId: string; phone: boolean; switched: boolean
  working: string; disabled: boolean; onSelect(path: string): void; onUse(text: string): void
}) {
  const [source, setSource] = useState<FilePreview | undefined>(selected ? undefined : original)
  const [outdated, setOutdated] = useState(false)
  const [notice, setNotice] = useState('')
  const hash = copies.find(c => c.path === selected)?.hash
  useEffect(() => {
    if (!selected || switched || !hash) return
    let live = true
    void api.previewDeliverable(chatId, selected).then(async result => {
      if ('error' in result) return result
      if (await fingerprint(result.text) !== hash) {
        if (live) setOutdated(true)
        return { error: 'This file changed on disk. The saved version is no longer available to compare.' }
      }
      return result
    }).then(result => { if (live) setSource(result) }, () => {
      if (live) setSource({ error: 'Could not open this saved copy.' })
    })
    return () => { live = false }
  }, [selected, chatId, hash, switched])
  const file = source && 'text' in source ? source : undefined
  return <section data-comparison className="flex w-1/2 min-w-0 flex-col border-r border-line bg-surface-2" aria-label="Earlier version">
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 text-xs">
      <span className="font-medium text-ink-2">Version</span>
      <select aria-label="Compare against" className="h-7 min-w-0 flex-1 truncate rounded-lg bg-hover px-2 font-medium text-ink"
        value={selected} disabled={switched} onChange={e => onSelect(e.target.value)}>
        <option value="">Original at opening</option>
        {copies.map(c => <option key={c.path} value={c.path}>{c.path} · {new Date(c.at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}</option>)}
      </select>
      {file && file.text === working ? <span className="text-ink-3">Same content</span> :
        selected && file && <Button variant="soft" size="sm" disabled={disabled || switched}
          title={disabled ? 'Save your changes and finish any feedback first' : 'Start a new draft from this saved copy'}
          onClick={() => onUse(file.text)}>Edit this version</Button>}
    </div>
    {notice && <p className="truncate px-4 py-1 text-xs text-warn">{notice}</p>}
    <div className="mx-auto min-h-0 max-w-full flex-1 overflow-y-auto bg-surface" style={{ width: phone ? 390 : '100%' }}>
      {switched ? null : !source ? <div className="grid h-48 place-items-center"><Spinner /></div>
        : 'error' in source ? <div className="flex flex-col items-center gap-4 p-8 text-center text-sm text-ink-2">
          <p role="alert">{source.error}</p>
          {outdated && <Button disabled={disabled} title={disabled ? 'Finish your changes and feedback first' : undefined}
            onClick={() => useStore.getState().setModal({ kind: 'preview', chatId, path: selected })}>Open current file</Button>}
        </div>
        : <Output format={source.format} text={source.text} onNote={setNotice} />}
    </div>
  </section>
}

function Output({ format, text, onNote, onChecks }: { format: Document['format']; text: string; onNote(s: string): void; onChecks?(counts: unknown): void }) {
  if (!text.trim()) return <p className="p-10 text-center text-sm text-ink-2">Start typing to preview your work.</p>
  if (format === 'html') return <PagePreview html={text} onNote={onNote} onChecks={onChecks} />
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
