import { Fragment, useCallback, useEffect, useState } from 'react'
import { ChevronRight, Redo2, Undo2 } from 'lucide-react'
import { GONE, unended, type UndoDiff, type UndoDoubt, type UndoFile, type UndoPreview, type UndoRequest } from '@shared/undo'
import { awaitsReview, reviewWords } from '@shared/work-copies'
import { useStore, workingIn } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { splitPath } from '@/lib/derive'
import { Button, Modal } from '../ui'
import { DiffTable } from '../Inspector'
import { diffLines, foldDiff } from '../cortex/graph/diagnose/model'
import './undo.css'

// Taking back what one request changed: every file, who the record says changed it, what exactly changed, and a tick
// for each. What is not surely the team's stands apart, unticked. A file changed since is left alone and says so.

const files = (n: number): string => (n === 1 ? '1 file' : `${n} files`)

/** Says what a put-back did, and offers the other way. */
function said(chatId: string, reqId: string, kind: 'undo' | 'redo', done: number, left: { path: string; why: string }[]): void {
  const s = useStore.getState()
  s.refreshChanges(chatId)
  const rest = left.length ? ` ${left.length === 1 ? `${splitPath(left[0].path).name} was left as it is: ${left[0].why}.` : `${left.length} were left as they are.`}` : ''
  if (!done) s.toast(`Nothing was changed.${rest}`, 'warn')
  else if (kind === 'redo') s.toast(`${files(done)} ${done === 1 ? 'is' : 'are'} back as the request left ${done === 1 ? 'it' : 'them'}.${rest}`, left.length ? 'warn' : 'info')
  else s.toast(`${files(done)} ${done === 1 ? 'is as it was' : 'are as they were'} before.${rest}`, left.length ? 'warn' : 'info', { label: done === 1 ? 'Bring it back' : 'Bring them back', run: () => void bringBack(chatId, reqId) })
}

export async function bringBack(chatId: string, reqId: string): Promise<void> {
  try {
    const r = await api.undoRedo(chatId, reqId)
    if (!r.ok) useStore.getState().toast(r.error || 'The files could not be brought back.', 'warn')
    else said(chatId, reqId, 'redo', r.done.length, r.left)
  } catch (e) {
    useStore.getState().toast(errorText(e), 'error')
  }
}

/** The one quiet control under the lead's answer, for everything the request changed. */
export function UndoUnder({ request, className }: { request: UndoRequest; className: string }) {
  const setModal = useStore((s) => s.setModal)
  const working = useStore((s) => workingIn(s, request.chatId) > 0)
  // Said plainly where this folder cannot be kept, rather than leaving a button missing without a word.
  if (!request.files) return request.why ? <span className="fin-note" title={request.why}>{/still being read/.test(request.why) ? 'No undo for this request: the project is still being read' : 'No undo for this request'}</span> : null
  const open = (): void => setModal({ kind: 'undo', chatId: request.chatId, reqId: request.id })
  const undo = (
    <button type="button" className={className} onClick={open} data-undo title={request.state === 'undone' ? `Take back more of what this request changed: ${files(request.rest)} left` : `Take back what this request changed: ${files(request.files)}`}>
      <Undo2 aria-hidden /> {request.state === 'undone' ? 'Undo the rest' : 'Undo changes'}
    </button>
  )
  if (request.state === 'undone') {
    const back = (
      <button type="button" className={className} data-redo disabled={working} onClick={() => void bringBack(request.chatId, request.id)} title="The changes were taken back. Put the files back as this request left them.">
        <Redo2 aria-hidden /> Bring changes back
      </button>
    )
    return request.rest ? <>{undo}{back}</> : back
  }
  return undo
}

export function UndoDialog() {
  const modal = useStore((s) => s.modal)
  return modal?.kind === 'undo' ? <Body key={modal.reqId} chatId={modal.chatId} reqId={modal.reqId} /> : null
}

const WHY: Partial<Record<UndoFile['state'], string>> = {
  'changed-since': 'Changed since: left as it is',
  unsure: 'Changed before a copy was made: left as it is',
  back: 'Already as it was before',
}
const whyNot = (f: UndoFile): string | undefined => (f.state === 'not-kept' ? (f.locked ? 'Another program had it open, so no copy was made: left as it is' : 'Too large to keep: left as it is') : WHY[f.state])

/** Why a file stands under "May be yours". */
const DOUBT: Record<UndoDoubt, string> = {
  command: 'Changed while a command ran',
  mixed: 'Not only the team wrote to it',
  between: 'Changed while nobody was at work',
  other: 'Not sure who changed it',
}

const who = (f: UndoFile): string => (f.doubt ? [f.by.join(', '), DOUBT[f.doubt]].filter(Boolean).join(' · ') : f.via === 'command' ? `${f.by.join(', ')}, by a command` : f.via === 'edit' ? f.by.join(', ') : f.by.join(', ') || 'Not sure who changed it')

function Body({ chatId, reqId }: { chatId: string; reqId: string }) {
  const close = useStore((s) => s.setModal)
  const working = useStore((s) => workingIn(s, chatId) > 0)
  const [preview, setPreview] = useState<UndoPreview | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    void api.undoPreview(chatId, reqId).then(
      (p) => {
        setPreview(p)
        setChosen(new Set(p.files.filter((f) => f.ticked).map((f) => f.path)))
      },
      (e) => setPreview({ ok: false, error: errorText(e), files: [] }),
    )
  }, [chatId, reqId])
  // Looked at again when the team stops: a file can have changed while it worked.
  useEffect(() => {
    if (!working) load()
  }, [load, working])

  const toggle = (set: Set<string>, path: string): Set<string> => {
    const next = new Set(set)
    if (!next.delete(path)) next.add(path)
    return next
  }
  const undo = async (): Promise<void> => {
    setBusy(true)
    try {
      const r = await api.undoApply(chatId, reqId, [...chosen])
      if (!r.ok) {
        useStore.getState().toast(r.error || 'The changes could not be undone.', 'warn')
        load()
      } else {
        close(null)
        said(chatId, reqId, 'undo', r.done.length, r.left)
      }
    } catch (e) {
      useStore.getState().toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const list = preview?.files || []
  const allOpen = list.length > 0 && list.every((f) => open.has(f.path))
  const title = preview?.request?.title === GONE ? undefined : preview?.request?.title
  // Finished work of this request that is still in a copy of its own: not in the project, so nothing here touches it.
  const waiting = useStore((s) => (preview?.request ? (s.tasks[chatId] || []).filter((t) => awaitsReview(t) && t.createdAt >= preview.request!.startedAt && t.createdAt <= preview.request!.endedAt).length : 0))
  const can = list.filter((f) => f.state === 'ready')
  const allTicked = can.length > 0 && can.every((f) => chosen.has(f.path))
  const sure = list.filter((f) => !f.doubt)
  const mine = list.filter((f) => f.doubt)
  const groups = [
    { head: '', files: sure },
    { head: mine.every((f) => f.doubt === 'command') ? 'Changed while a command ran. May be yours.' : 'May be yours. Look before you tick.', files: mine },
  ].filter((g) => g.files.length)
  return (
    <Modal open onClose={() => !busy && close(null)} title="Undo changes" width={720}
      description={title ? `The files you tick go back to how they were before “${unended(title)}”. The conversation stays.` : 'The files you tick go back to how they were before the request. The conversation stays.'}>
      <div className="flex min-h-0 flex-col" data-undo-dialog>
        {!preview ? (
          <p className="px-6 py-10 text-center text-[13px] text-ink-3">Looking at the files…</p>
        ) : !preview.ok ? (
          <p role="alert" className="border-t border-line px-6 py-8 text-[13px] leading-relaxed text-ink-2">{preview.request ? '' : 'There is no way back for this request. '}{preview.error}</p>
        ) : (
          <>
            <div className="flex items-center justify-between border-t border-line px-6 py-2 text-[12px] text-ink-3">
              <span>{files(list.length)} changed in your project{waiting > 0 && ` · ${reviewWords(waiting)}, not touched by this`}</span>
              <span className="flex items-center gap-4">
              {can.length > 0 && <button type="button" className="undo-link" disabled={busy} onClick={() => setChosen(allTicked ? new Set() : new Set(can.map((f) => f.path)))}>{allTicked ? 'Untick all' : 'Tick all'}</button>}
              <button type="button" className="undo-link" onClick={() => setOpen(allOpen ? new Set() : new Set(list.map((f) => f.path)))}>{allOpen ? 'Hide what changed' : 'What changed'}</button>
              </span>
            </div>
            <ul className="undo-list">
              {groups.map((g) => (
                <Fragment key={g.head}>
                {g.head && <li className="undo-head" data-undo-mine>{g.head}</li>}
                {g.files.map((f) => {
                const { dir, name } = splitPath(f.path)
                const can = f.state === 'ready'
                const shown = open.has(f.path)
                return (
                  <li key={f.path} data-undo-file={f.path} data-state={f.state}>
                    <div className="undo-row">
                      <input type="checkbox" className="accent-[var(--link)]" checked={can && chosen.has(f.path)} disabled={!can || busy} aria-label={`Undo ${f.path}`} onChange={() => setChosen((c) => toggle(c, f.path))} />
                      <button type="button" className="undo-name" aria-expanded={shown} onClick={() => setOpen((o) => toggle(o, f.path))} title={`What changed in ${f.path}`}>
                        <ChevronRight aria-hidden className={cn('undo-more', shown && 'rotate-90')} />
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] text-ink">
                            <span className={cn('font-medium', f.kind === 'deleted' && 'line-through decoration-ink-4')}>{name}</span>
                            {dir && <span className="ml-2 text-ink-3">{dir}</span>}
                          </span>
                          <span className="block truncate text-[11.5px] text-ink-3">
                            {who(f)}
                            {whyNot(f) && <span className={f.state === 'back' ? undefined : 'text-warn'}> · {whyNot(f)}</span>}
                          </span>
                        </span>
                      </button>
                      {f.kind !== 'changed' && <span className="shrink-0 text-[11.5px] text-ink-3">{f.kind}</span>}
                      <span className="undo-counts">
                        {f.added !== null && f.added > 0 && <span className="text-ok">+{f.added}</span>}
                        {f.removed !== null && f.removed > 0 && <span className="text-bad">−{f.removed}</span>}
                      </span>
                    </div>
                    {shown && <Changed chatId={chatId} reqId={reqId} path={f.path} />}
                  </li>
                )
                })}
                </Fragment>
              ))}
            </ul>
            <p className="border-t border-line px-6 py-2 text-[12px] leading-relaxed text-ink-3">Not covered: files this project keeps out of its history, projects inside this one, commits.</p>
          </>
        )}
        <div className="flex items-center justify-end gap-2 border-t border-line px-6 py-3">
          {working && <span className="mr-auto text-[12px] text-ink-3">Wait for the team to finish first.</span>}
          <Button variant="ghost" disabled={busy} onClick={() => close(null)}>{preview && !preview.ok ? 'Close' : 'Cancel'}</Button>
          {preview?.ok && (
            <Button variant="primary" disabled={busy || working || !chosen.size} onClick={() => void undo()}>
              <Undo2 className="size-4" />
              {busy ? 'Undoing…' : chosen.size ? `Undo ${files(chosen.size)}` : 'Nothing ticked'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

function lines(d: UndoDiff): Parameters<typeof DiffTable>[0]['lines'] {
  const plain = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\n$/, '')
  // A new or deleted file is all one colour: there are no lines on the other side to match.
  if (!d.before) return plain(d.after).split('\n').map((text, i) => ({ kind: 'add' as const, text, b: i + 1 }))
  if (!d.after) return plain(d.before).split('\n').map((text, i) => ({ kind: 'del' as const, text, a: i + 1 }))
  const all = diffLines(plain(d.before), plain(d.after))
  let a = 0
  let b = 0
  return foldDiff(all, 3).map((row) => {
    if (row.type === 'gap') {
      a += row.count
      b += row.count
      return { kind: 'hunk' as const, text: row.text }
    }
    if (row.type === 'add') return { kind: 'add' as const, text: row.text, b: ++b }
    if (row.type === 'del') return { kind: 'del' as const, text: row.text, a: ++a }
    return { kind: 'ctx' as const, text: row.text, a: ++a, b: ++b }
  })
}

/** The exact difference between before and after the request, for one file. */
function Changed({ chatId, reqId, path }: { chatId: string; reqId: string; path: string }) {
  const [diff, setDiff] = useState<UndoDiff | null>(null)
  useEffect(() => {
    let live = true
    void api.undoDiff(chatId, reqId, path).then(
      (d) => live && setDiff(d),
      (e) => live && setDiff({ ok: false, error: errorText(e), before: '', after: '' }),
    )
    return () => {
      live = false
    }
  }, [chatId, reqId, path])
  if (!diff) return <p className="undo-note">Reading…</p>
  if (!diff.ok) return <p className="undo-note">{diff.error}</p>
  if (diff.binary) return <p className="undo-note">Not a text file, or too long to show.</p>
  if (diff.before === diff.after) return <p className="undo-note">No change in its text.</p>
  return (
    <div className="undo-diff" tabIndex={0} role="region" aria-label={`What changed in ${path}`}>
      <DiffTable lines={lines(diff)} />
    </div>
  )
}
