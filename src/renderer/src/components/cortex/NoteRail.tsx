import { useEffect, useRef, useState } from 'react'
import type { CortexNote, CortexRelated, ReviewItem } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Button } from '../ui'
import { folderOf, titleOf, useCortex } from './cortexStore'
import { slug } from './readerText'

const titleClass = 'flex-1 text-left text-[12.5px] leading-snug text-ink-2 hover:text-link break-words'
const actionClass = 'shrink-0 self-start text-[11.5px] font-medium text-link hover:underline'
const sectionClass = 'border-b border-line px-4 py-3'
const headingClass = 'mb-2 text-[12px] font-semibold text-ink'
const countClass = 'ml-1.5 tabular text-[11px] font-normal text-ink-3'

export function NoteRail({ note, review, onJump, editing, reload }: { note: CortexNote; review: ReviewItem[]; onJump(id: string): void; editing: boolean; reload(): void }) {
  const { open, setTab, bump } = useCortex.getState()
  const rev = useCortex(s => s.rev)
  const toast = useStore(s => s.toast)
  const [related, setRelated] = useState<CortexRelated[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState<CortexRelated | null>(null)
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState<string | null>(null)
  const relatedRef = useRef<HTMLElement>(null)
  useEffect(() => {
    let live = true
    setFailed(false)
    void api.cortexRelated(note.path, 5).then(items => live && setRelated(items.filter(item => item.path !== note.path)), () => live && setFailed(true))
    return () => { live = false }
  }, [note.path, rev, note.hash])
  const outline = note.outline.filter(h => h.level <= 3)
  const mine = review.filter(r => r.path === note.path && r.state === 'open')
  const orphan = !note.links.length && !note.backlinks.length
  async function accept(target: CortexRelated) {
    setBusy(true)
    try {
      const result = await api.cortexAcceptLinks([{ source: note.path, target: target.path }])
      if (result.written) {
        setBatch(result.batch || null)
        setRelated(items => items?.map(item => item.path === target.path ? { ...item, linked: true } : item) ?? null)
        bump(); reload()
      } else toast(result.refused[0]?.reason || 'The link could not be added.', 'error')
    } catch { toast('The link could not be added.', 'error') }
    finally { setBusy(false); setConfirm(null) }
  }
  async function undo() {
    if (!batch || busy || editing) return
    setBusy(true)
    try {
      const result = await api.cortexUndoLinks(batch)
      if (result.refused.length) toast(result.refused.map(r => r.reason).join(' '), 'error')
      if (result.undone) { bump(); reload() }
      setBatch(null)
    } catch { toast('Could not undo this link.', 'error') }
    finally { setBusy(false) }
  }
  async function create(target: string) {
    const name = target.replace(/\.md$/i, '').trim()
    const parts = name.split('/')
    if (parts.some(p => !p || p === '.' || p === '..' || /[\\:*?"<>|]/.test(p))) {
      toast('This link needs a valid note name before it can be created.', 'error')
      return
    }
    const path = (parts.length === 1 && note.folder ? note.folder + '/' : '') + name + '.md'
    try {
      // A non-matching hash asks the library to refuse a write if another file already occupies this name.
      const result = await api.cortexSave(path, '# ' + titleOf(path) + '\n\n', 'create-only')
      if (!result.ok && !result.conflict) { toast(result.error, 'error'); return }
      bump(); open(path, { edit: true })
    } catch { toast('The note could not be created.', 'error') }
  }
  return <aside aria-label="Note details" className="h-full w-[clamp(206px,16vw,290px)] shrink-0 overflow-y-auto border-l border-line bg-surface">
    <section ref={relatedRef} tabIndex={-1} className={sectionClass}><h2 className={headingClass}>Related {related && <span className={countClass}>{related.length}</span>}</h2>
      {related?.map(n => <div key={n.path} className="flex gap-2 py-1.5"><button className={titleClass} onClick={() => open(n.path)} title={n.path}>{n.title}</button>{n.linked ? <span className="text-[11px] text-ink-3">Linked</span> : <button disabled={editing || busy} title={editing ? 'Finish editing to add a link' : 'Append a link to this note'} className={actionClass + ' disabled:text-ink-4'} onClick={() => setConfirm(n)}>Link</button>}</div>)}
      {(!related?.length || failed) && <p className="text-[12px] leading-relaxed text-ink-3">{failed ? 'Related notes could not be loaded.' : related ? 'No related notes found.' : 'Finding related notes…'}</p>}
      {batch && <div role="status" className="mt-2 flex items-center gap-2 text-[12px] text-ink-2">Link added <button disabled={busy || editing} className={actionClass} onClick={() => void undo()}>Undo</button></div>}
      {confirm && !editing && <div role="group" aria-label="Confirm link" className="mt-2 border-l-2 border-link pl-2.5 text-[12px] leading-relaxed"><p>Append a link to <strong className="break-words">{confirm.path}</strong> at the end of <strong className="break-words">{note.path}</strong>?</p><div className="mt-2 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void accept(confirm)}>Append link</Button><button disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div></div>}
    </section>
    {outline.length > 0 && <details className={sectionClass}><summary className="cursor-pointer text-[12px] font-semibold">On this page <span className={countClass}>{outline.length}</span></summary><div className="mt-2">{outline.map(h => <button key={h.line} className={titleClass + ' block w-full py-1'} style={{ paddingLeft: (h.level - 1) * 8 }} onClick={() => onJump(slug(h.text))}>{h.text}</button>)}</div></details>}
    <section className={sectionClass}><h2 className={headingClass}>Linked from <span className={countClass}>{note.backlinks.length}</span></h2>
      {note.backlinks.map(n => <button key={n.path} className={titleClass + ' block w-full py-1'} title={n.snippet} onClick={() => open(n.path)}>{n.title}<span className="block text-[11px] text-ink-3">{folderOf(n.path) || 'Library'}</span></button>)}
      {!note.backlinks.length && <p className="text-[12px] text-ink-3">No incoming links.</p>}
    </section>
    {(orphan || mine.length > 0 || note.missing.length > 0 || note.flags.length > 0) && <section className={sectionClass}><h2 className={headingClass}>Needs a look</h2>
      {note.missing.map(target => <div key={target} className="flex items-baseline gap-2 py-1"><span className="min-w-0 flex-1 break-words text-[12px]">Missing: {target}</span><button disabled={editing} className={actionClass} onClick={() => void create(target)}>Create it</button></div>)}
      {orphan && <div className="flex gap-2 py-1 text-[12px]"><span className="flex-1">No links yet</span><button className={actionClass} onClick={() => { relatedRef.current?.focus(); relatedRef.current?.scrollIntoView({ block: 'nearest' }) }}>Find a place</button></div>}
      {mine.map(item => <button key={item.id} className={titleClass + ' block w-full py-1.5'} onClick={() => { useCortex.setState({ reviewFocus: item.id }); setTab('review') }}>{item.title} <span className="text-link">Review →</span></button>)}
      {!mine.length && note.flags.map((f, i) => <button key={i} className={titleClass + ' block w-full py-1'} onClick={() => open(note.path, { edit: true, line: f.line })}>{f.label} <span className="text-link">Edit →</span></button>)}
    </section>}
  </aside>
}
