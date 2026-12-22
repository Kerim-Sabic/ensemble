import { useEffect, useRef, useState } from 'react'
import type { CortexNote, CortexRelated, ReviewItem } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Button } from '../ui'
import { folderOf, titleOf, useCortex } from './cortexStore'
import { slug } from './readerText'
import { NoteStory } from './graph/time/NoteStory'
import { findMentions, linkMention, linkTarget, type Mention } from './notesKit'

const titleClass = 'flex-1 text-left text-[12.5px] leading-snug text-ink-2 hover:text-link break-words'
const actionClass = 'shrink-0 self-start text-[11.5px] font-medium text-link hover:underline disabled:text-ink-4 disabled:no-underline'
const sectionClass = 'border-b border-line px-4 py-3'
const headingClass = 'mb-2 text-[12px] font-semibold text-ink'
const countClass = 'ml-1.5 tabular text-[11px] font-normal text-ink-3'

interface Unlinked {
  path: string
  title: string
  folder: string
  m: Mention
  count: number
}

/** The note's names: its title and any aliases in its properties. */
const namesOf = (note: CortexNote): string[] => {
  const aliases = note.props.find(([k]) => k === 'aliases' || k === 'alias')?.[1] || ''
  return [titleOf(note.path), ...aliases.split(',').map((a) => a.trim()).filter(Boolean)]
}

let allPaths: { rev: number; paths: string[] } | null = null
async function libraryPaths(rev: number): Promise<string[]> {
  if (allPaths?.rev === rev) return allPaths.paths
  // Every note in the library (cortexList lists one folder only; the graph lists them all).
  const g = await api.cortexGraph({ orphans: true, max: 200000 }).catch(() => null)
  allPaths = { rev, paths: (g?.nodes || []).filter((n) => !n.ghost).map((n) => n.id) }
  return allPaths.paths
}

/**
 * Notes that write this note's name without linking to it (Obsidian's "unlinked mentions"). The search finds the
 * candidates; each is read and checked word by word, so code, links, URLs and tags never count.
 */
async function findUnlinked(note: CortexNote): Promise<Unlinked[]> {
  const names = namesOf(note)
  const linking = new Set(note.backlinks.map((b) => b.path))
  const hits = await api.cortexSearch(titleOf(note.path), { limit: 30 }).catch(() => [])
  const out: Unlinked[] = []
  for (const h of hits) {
    if (h.path === note.path || linking.has(h.path)) continue
    const n = await api.cortexRead(h.path).catch(() => null)
    if (!n || n.path !== h.path) continue
    const ms = findMentions(n.content, names, 10)
    if (ms.length) out.push({ path: n.path, title: n.title, folder: n.folder, m: ms[0], count: ms.length })
    if (out.length >= 12) break
  }
  return out
}

export function NoteRail({ note, review, onJump, editing, reload }: { note: CortexNote; review: ReviewItem[]; onJump(id: string): void; editing: boolean; reload(): void }) {
  const { open, setTab, bump } = useCortex.getState()
  const rev = useCortex(s => s.rev)
  const toast = useStore(s => s.toast)
  const [related, setRelated] = useState<CortexRelated[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState<CortexRelated | null>(null)
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState<string | null>(null)
  const [unlinked, setUnlinked] = useState<Unlinked[] | null>(null)
  /** The last mention turned into a link, kept for Undo: the source note as it was, and its hash right after. */
  const [undoMention, setUndoMention] = useState<{ path: string; title: string; before: string; hash: string } | null>(null)
  const relatedRef = useRef<HTMLElement>(null)
  useEffect(() => {
    let live = true
    setFailed(false)
    void api.cortexRelated(note.path, 8).then(items => live && setRelated(items.filter(item => item.path !== note.path)), () => live && setFailed(true))
    return () => { live = false }
  }, [note.path, rev, note.hash])
  useEffect(() => {
    let live = true
    setUnlinked(null)
    const t = setTimeout(() => void findUnlinked(note).then((u) => live && setUnlinked(u), () => live && setUnlinked([])), 250)
    return () => { live = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.path, note.hash, rev])
  const outline = note.outline.filter(h => h.level <= 3)
  const mine = review.filter(r => r.path === note.path && r.state === 'open')
  const orphan = !note.links.length && !note.backlinks.length
  // Related shows only what is not linked yet: linked notes are already in "Links to" and "Linked from".
  const linkedPaths = new Set([...note.links.map(l => l.path), ...note.backlinks.map(b => b.path)])
  // A note that already writes this one's name is offered under "Mentioned, not linked" (linked in place there), not twice.
  const mentioned = new Set((unlinked || []).map(u => u.path))
  const suggestions = (related || []).filter(n => !n.linked && !linkedPaths.has(n.path) && !mentioned.has(n.path)).slice(0, 5)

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
  /** Turns the mention in that note into a [[link]] to this one, in place, with Undo. */
  async function linkIt(u: Unlinked) {
    if (busy) return
    setBusy(true)
    try {
      const fresh = await api.cortexRead(u.path)
      if (!fresh || fresh.path !== u.path) throw new Error('gone')
      const ms = findMentions(fresh.content, namesOf(note), 20)
      const m = ms.find(x => x.index === u.m.index && x.text === u.m.text) || ms[0]
      const next = m ? linkMention(fresh.content, m, linkTarget(note.path, await libraryPaths(rev))) : null
      if (!next) { toast(`“${u.title}” changed, and no longer mentions this note.`, 'info'); setUnlinked(list => list?.filter(x => x.path !== u.path) ?? null); return }
      const r = await api.cortexSave(u.path, next, fresh.hash)
      if (!r.ok) { toast(r.conflict ? `“${u.title}” changed just now. Try again.` : r.error, 'error'); return }
      setUndoMention({ path: u.path, title: u.title, before: fresh.content, hash: r.hash })
      setUnlinked(list => list?.filter(x => x.path !== u.path) ?? null)
      bump(); reload()
    } catch { toast('The link could not be added.', 'error') }
    finally { setBusy(false) }
  }
  async function undoLinkIt() {
    if (!undoMention || busy) return
    setBusy(true)
    try {
      const cur = await api.cortexRead(undoMention.path)
      if (!cur || cur.hash !== undoMention.hash) { toast(`“${undoMention.title}” changed since, so the link was left as it is.`, 'info'); setUndoMention(null); return }
      const r = await api.cortexSave(undoMention.path, undoMention.before, undoMention.hash)
      if (!r.ok) { toast(r.conflict ? 'The note changed meanwhile; nothing was undone.' : r.error, 'error'); return }
      setUndoMention(null)
      bump(); reload()
    } catch { toast('Could not undo the link.', 'error') }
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
  return <aside aria-label="Note details" className="h-full w-[clamp(220px,17vw,300px)] shrink-0 overflow-y-auto border-l border-line bg-surface">
    <section className={sectionClass}><h2 className={headingClass}>Links to <span className={countClass}>{note.links.length}</span></h2>
      {note.links.map(n => <button key={n.path} className={titleClass + ' block w-full py-1'} title={n.path} onClick={() => open(n.path)}>{n.title}<span className="block text-[11px] text-ink-3">{folderOf(n.path) || 'Library'}</span></button>)}
      {!note.links.length && <p className="text-[12px] text-ink-3">This note links to nothing yet.</p>}
    </section>
    <section className={sectionClass}><h2 className={headingClass}>Linked from <span className={countClass}>{note.backlinks.length}</span></h2>
      {note.backlinks.map(n => <button key={n.path} className={titleClass + ' block w-full py-1'} title={n.snippet} onClick={() => open(n.path)}>{n.title}<span className="block text-[11px] text-ink-3">{folderOf(n.path) || 'Library'}</span></button>)}
      {!note.backlinks.length && <p className="text-[12px] text-ink-3">No incoming links.</p>}
    </section>
    <section className={sectionClass}><h2 className={headingClass}>Where did this come from?</h2>
      <NoteStory path={note.path} links={note.links} />
    </section>
    <section className={sectionClass} aria-label="Mentioned without a link">
      <h2 className={headingClass}>Mentioned, not linked {unlinked && unlinked.length > 0 && <span className={countClass}>{unlinked.length}</span>}</h2>
      {undoMention && <div role="status" className="mb-2 flex items-center gap-2 text-[12px] text-ink-2"><span className="min-w-0 flex-1 break-words">Linked in “{undoMention.title}”.</span><button disabled={busy} className={actionClass} onClick={() => void undoLinkIt()}>Undo</button></div>}
      {unlinked === null && <p className="text-[12px] text-ink-3">Looking for mentions…</p>}
      {unlinked && unlinked.length === 0 && !undoMention && <p className="text-[12px] leading-relaxed text-ink-3">No other note writes this note’s name without a link.</p>}
      {unlinked?.map(u => <div key={u.path} className="py-1.5">
        <div className="flex gap-2"><button className={titleClass} title={u.path} onClick={() => open(u.path, { line: u.m.line - 1 })}>{u.title}</button><button disabled={busy} title={`Turn “${u.m.text}” in that note into a link to this one`} className={actionClass} onClick={() => void linkIt(u)}>Link</button></div>
        <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-ink-3">{u.m.before}<mark className="rounded-[3px] bg-[color-mix(in_oklab,var(--link)_16%,transparent)] px-px text-ink-2">{u.m.text}</mark>{u.m.after}{u.count > 1 ? ` (+${u.count - 1} more)` : ''}</p>
      </div>)}
    </section>
    <section ref={relatedRef} tabIndex={-1} className={sectionClass}>
      <h2 className={headingClass}>Could link to {suggestions.length > 0 && <span className={countClass}>{suggestions.length}</span>}</h2>
      {suggestions.map(n => <div key={n.path} className="flex gap-2 py-1.5"><button className={titleClass} onClick={() => open(n.path)} title={n.path}>{n.title}<span className="block text-[11px] text-ink-3">{n.folder || 'Library'}</span></button><button disabled={editing || busy} title={editing ? 'Finish editing to add a link' : 'Add a link to it at the end of this note'} className={actionClass} onClick={() => setConfirm(n)}>Link</button></div>)}
      {related !== null && !failed && suggestions.length === 0 && <p className="text-[12px] leading-relaxed text-ink-3">{related.length ? 'Every close note is already linked.' : 'No close notes found.'}</p>}
      {(failed || related === null) && <p className="text-[12px] leading-relaxed text-ink-3">{failed ? 'Close notes could not be loaded.' : 'Finding close notes…'}</p>}
      {batch && <div role="status" className="mt-2 flex items-center gap-2 text-[12px] text-ink-2">Link added <button disabled={busy || editing} className={actionClass} onClick={() => void undo()}>Undo</button></div>}
      {confirm && !editing && <div role="group" aria-label="Confirm link" className="mt-2 border-l-2 border-link pl-2.5 text-[12px] leading-relaxed"><p>Add <strong className="break-words">[[{confirm.title}]]</strong> at the end of this note?</p><div className="mt-2 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void accept(confirm)}>Add link</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button></div></div>}
    </section>
    {outline.length > 0 && <details className={sectionClass}><summary className="cursor-pointer text-[12px] font-semibold">On this page <span className={countClass}>{outline.length}</span></summary><div className="mt-2">{outline.map(h => <button key={h.line} className={titleClass + ' block w-full py-1'} style={{ paddingLeft: (h.level - 1) * 8 }} onClick={() => onJump(slug(h.text))}>{h.text}</button>)}</div></details>}
    {(orphan || mine.length > 0 || note.missing.length > 0 || note.flags.length > 0) && <section className={sectionClass}><h2 className={headingClass}>Needs a look</h2>
      {note.missing.map(target => <div key={target} className="flex items-baseline gap-2 py-1"><span className="min-w-0 flex-1 break-words text-[12px]">Missing: {target}</span><button disabled={editing} className={actionClass} onClick={() => void create(target)}>Create it</button></div>)}
      {orphan && <div className="flex gap-2 py-1 text-[12px]"><span className="flex-1">No links yet</span><button className={actionClass} onClick={() => { relatedRef.current?.focus(); relatedRef.current?.scrollIntoView({ block: 'nearest' }) }}>Find a place</button></div>}
      {mine.map(item => <button key={item.id} className={titleClass + ' block w-full py-1.5'} onClick={() => { useCortex.setState({ reviewFocus: item.id }); setTab('review') }}>{item.title} <span className="text-link">Review →</span></button>)}
      {!mine.length && note.flags.map((f, i) => <button key={i} className={titleClass + ' block w-full py-1'} onClick={() => open(note.path, { edit: true, line: f.line })}>{f.label} <span className="text-link">Edit →</span></button>)}
    </section>}
  </aside>
}
