import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleAlert, GitBranch, GitCommitHorizontal, HardDrive, X } from 'lucide-react'
import type { WorktreeReview } from '@shared/types'
import { awaitsReview, lossWords, MERGE_WORDS, type Loss } from '@shared/work-copies'
import { useStore } from '@/store'
import { accentVars, api, cn, errorText, relative } from '@/lib/util'
import { Button, IconButton, Modal, Segmented, Spinner, Tip, inputClass } from './ui'
import { Orb } from './Orb'
import { plain } from './auto/plain'
import { DiffTable, FileRow, parseDiff } from './Inspector'
import { EvidenceBlock } from './evidence/Evidence'

// The review of one task's worktree: what changed, what was checked, the commits, and the three
// ways out (merge, send back with changes, discard). Opened from the task, in the same look as
// the file diff it extends (src/main/worktrees.ts does the git). It speaks of the project and of
// who made what; the names of the branches are one press away.

type Tab = 'changes' | 'checks' | 'commits'

/** What a piece of work is for: the first sentence of its brief, unless that is its title again. */
export function purposeOf(task: { title: string; brief: string }): string {
  const text = plain(task.brief.slice(0, 400)).replace(/\s+/g, ' ').replace(/^(?:goal|aim|task)\s*:\s*/i, '').trim()
  const first = /^(.+?[.!?])(?:\s|$)/.exec(text)?.[1] || text
  const words = first.replace(/[.\s]+$/, '')
  return words.toLowerCase() === task.title.trim().toLowerCase() ? '' : words.charAt(0).toUpperCase() + words.slice(1)
}

export function ReviewDialog() {
  const target = useStore((s) => (s.modal?.kind === 'review' ? s.modal : null))
  const task = useStore((s) => (target ? s.tasks[target.chatId]?.find((t) => t.id === target.taskId) : undefined))
  const to = useStore((s) => (task ? s.members[task.to] : undefined))
  // The other finished changes of this chat, so that one look leads to the next.
  const line = useStore((s) => (target ? (s.tasks[target.chatId] || []).filter((t) => awaitsReview(t) || t.id === target.taskId).map((t) => t.id).join('|') : ''))
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const [review, setReview] = useState<WorktreeReview | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('changes')
  const [file, setFile] = useState<string | null>(null)
  const [shown, show] = useState<{ view: WorktreeReview; file:string; text:string } | null>(null)
  const raw = shown && shown.view === review && shown.file === file ? shown.text : null
  const generation = useRef(0)
  const [names, setNames] = useState(false)
  const [asking, setAsking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [discarding, setDiscarding] = useState(false)
  const [loss, setLoss] = useState<Loss | null>(null)
  const [busy, setBusy] = useState<'merge' | 'changes' | 'discard' | 'all' | null>(null)
  const [problem, setProblem] = useState<{ text: string; files?: string[] } | null>(null)
  const close = (): void => setModal(null)

  const load = useCallback(() => {
    if (!target) return
    const id = ++generation.current
    setReview(undefined)
    void api.worktreeReview(target.chatId, target.taskId).then(
      (r) => {
        if (generation.current !== id) return
        setReview(r)
        const first = r?.parallel?.stamp ? r.files.find(x => x.added || x.removed) : null
        setFile((f) => (f && r?.files.some((x) => x.path === f) ? f : first?.path || r?.files[0]?.path || null))
      },
      () => { if (generation.current === id) setReview(null) },
    )
  }, [target])

  useEffect(() => {
    setReview(undefined)
    setTab('changes')
    setAsking(false)
    setDiscarding(false)
    setProblem(null)
    setFeedback('')
    show(null)
    return () => { generation.current++ }
  }, [load])

  // The teammate may still be committing when the pane opens: read it again when the task changes.
  const stamp = `${task?.status}:${task?.finishedAt}:${task?.worktree?.state}:${task?.worktree?.accepting?.stamp}`
  useEffect(() => {
    if (task) load()
  }, [stamp, load]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!target || !file || !review) return
    let live = true
    const update = (text:string) => { if (live) show({view:review,file,text}) }
    void api.worktreeDiff(target.chatId, target.taskId, file, review.parallel?.stamp).then(update, () => update(''))
    return () => {
      live = false
    }
  }, [target, file, review])

  const lines = useMemo(() => (raw ? parseDiff(raw) : []), [raw])

  if (!target || !task?.worktree) return <Modal open={false} onClose={close} title="Review" children={null} />
  const wt = task.worktree
  const found = review?.parallel?.found
  const open = wt.state === 'active'
  const working = task.status === 'running' || task.status === 'queued'
  const conflicts = review?.conflicts || []
  const purpose = purposeOf(task)
  const ids = line.split('|')
  const place = ids.indexOf(target.taskId)
  const turn = (by: 1 | -1): void => setModal({ kind: 'review', chatId: target.chatId, taskId: ids[(place + by + ids.length) % ids.length] })
  const added = review?.files.reduce((n, f) => n + (f.added || 0), 0) || 0
  const removed = review?.files.reduce((n, f) => n + (f.removed || 0), 0) || 0

  /** Discard starts with what is only there, read now. */
  const askDiscard = (): void => {
    setDiscarding(true)
    setLoss(null)
    if (!task.parallel) void api.worktreeLoss(target.chatId, target.taskId).then(setLoss, (e) => setProblem({ text: errorText(e) }))
  }

  const act = async (kind: 'merge' | 'changes' | 'discard'): Promise<void> => {
    setBusy(kind)
    setProblem(null)
    try {
      const r: { ok: boolean; error?: string; conflicts?: string[]; kept?: string; aside?: string; loss?: Loss } =
        kind === 'merge'
          ? await api.worktreeMerge(target.chatId, target.taskId, review?.parallel?.stamp)
          : kind === 'changes'
            ? await api.worktreeChanges(target.chatId, target.taskId, feedback)
            : await api.worktreeDiscard(target.chatId, target.taskId, loss?.stamp)
      if (!r.ok) {
        if (r.loss) setLoss(r.loss)
        setProblem({ text: r.error || 'That did not work.', files: r.conflicts })
        load()
        return
      }
      const next = ids.find((id, i) => i > place) || ids.find((id) => id !== target.taskId)
      toast(kind === 'merge' ? (found ? 'Existing merge recorded. Branch and files kept.' : `Added to your project.${r.kept ? ` Its copy stays: ${r.kept}` : r.aside ? ` ${r.aside}` : ''}`) : kind === 'changes' ? `Sent back to ${to?.name || 'the teammate'}.` : task.parallel ? 'Set aside. Branch and files kept.' : `Discarded. ${r.aside || 'It can be brought back for 30 days, in Settings, Work copies.'}`)
      if (next) setModal({ kind: 'review', chatId: target.chatId, taskId: next })
      else close()
    } catch (e) {
      setProblem({ text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }

  /** One after the other, as if each had been merged by hand. It stops at the first that cannot go in, and shows that one. */
  const all = useStore.getState().tasks[target.chatId]?.filter(awaitsReview) || []
  const mergeAll = async (): Promise<void> => {
    setBusy('all')
    setProblem(null)
    let n = 0
    try {
      for (const t of all) {
        const r = await api.worktreeMerge(target.chatId, t.id)
        if (!r.ok) {
          toast(`${n ? `Added ${n} of ${all.length}. ` : ''}“${t.title}” could not go in: ${r.error || 'it needs a look.'}`, 'warn')
          if (t.id === target.taskId) load()
          else setModal({ kind: 'review', chatId: target.chatId, taskId: t.id })
          return
        }
        n++
      }
      toast(`All ${n} are in your project now.`)
      close()
    } catch (e) {
      setProblem({ text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal open onClose={close} title={`Review: ${task.title}`} bare width={1040}>
      <div className="flex h-[56px] shrink-0 items-center gap-3 border-b border-line pr-3 pl-5" style={accentVars(to?.accent)}>
        <GitBranch className="size-[15px] shrink-0 text-ink-3" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">{task.title}</div>
          <div className="flex items-center gap-1.5 truncate text-[11.5px] text-ink-3">
            {names ? (
              <>
                <span className="truncate font-mono">{wt.branch}</span>
                <ArrowRight aria-label="goes into" className="size-3 shrink-0" />
                <span className="shrink-0 font-mono">{wt.base}</span>
              </>
            ) : (
              <>
                <Orb account={to} size={12} live={task.status === 'running'} />
                <span className="shrink-0">{working ? `${to?.name || 'A teammate'} is making this` : `Made by ${to?.name || 'a teammate'}`}</span>
                {purpose && <span className="truncate" title={purpose}>· {purpose}</span>}
              </>
            )}
            <button type="button" aria-pressed={names} onClick={() => setNames(!names)} className="ml-1 shrink-0 rounded-[5px] px-1 text-ink-4 transition-colors hover:bg-hover hover:text-ink">{names ? 'Hide branch names' : 'Branch names'}</button>
          </div>
        </div>
        {review && (added > 0 || removed > 0) && (
          <span className="tabular shrink-0 font-mono text-[11.5px]">
            {added > 0 && <span className="text-ok">+{added}</span>}
            {removed > 0 && <span className="ml-1.5 text-bad">−{removed}</span>}
          </span>
        )}
        {ids.length > 1 && (
          <span className="flex shrink-0 items-center text-[12px] text-ink-3">
            <IconButton label="The one before" disabled={!!busy} onClick={() => turn(-1)}>
              <ChevronLeft className="size-[15px]" />
            </IconButton>
            <span className="tabular px-0.5">{place + 1} of {ids.length} to review</span>
            <IconButton label="The next one" disabled={!!busy} onClick={() => turn(1)}>
              <ChevronRight className="size-[15px]" />
            </IconButton>
          </span>
        )}
        <IconButton label="Close" onClick={close}>
          <X className="size-[15px]" />
        </IconButton>
      </div>

      <div className="flex h-[46px] shrink-0 items-center gap-3 border-b border-line px-5">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'changes', label: 'Changes', badge: review?.files.length || undefined },
            { value: 'checks', label: 'Checks' },
            { value: 'commits', label: 'History', badge: review?.commits.length || undefined },
          ]}
        />
        <div className="min-w-0 flex-1" />
        {review?.lowDisk && (
          <Tip label={task.parallel ? 'Setting this work aside keeps the branch and its folder on disk.' : 'Each piece of work is made in a full copy of the project. Add or discard the ones you are done with, or clean up old ones in Settings.'}>
            <span className="flex items-center gap-1.5 text-[12px] text-warn">
              <HardDrive className="size-3.5" /> {review.freeGb} GB free on this drive
            </span>
          </Tip>
        )}
        {open && review && (
          <span className={cn('flex items-center gap-1.5 text-[12px]', conflicts.length ? 'text-bad' : 'text-ink-3')}>
            {working ? (
              <>
                <Spinner className="size-3" /> {to?.name || 'The teammate'} is working on it
              </>
            ) : review.parallel?.reason ? (
              <><CircleAlert className="size-3.5 text-bad" /> Cannot be added yet</>
            ) : found ? (
              <><Check className="size-3.5 text-ok" /> Already in your project</>
            ) : conflicts.length ? (
              <>
                <CircleAlert className="size-3.5" /> Clashes with your project in {conflicts.length === 1 ? conflicts[0] : `${conflicts.length} files`}
              </>
            ) : review.conflicts === null ? (
              'Could not check whether it fits your project'
            ) : (
              <>
                <Check className="size-3.5 text-ok" strokeWidth={2.75} /> Fits your project as it is now
                {review.behind > 0 && <span className="text-ink-4">· {review.behind === 1 ? '1 newer change' : `${review.behind} newer changes`} there since</span>}
              </>
            )}
          </span>
        )}
      </div>

      {wt.state === 'kept' && (
        <div className="max-h-24 select-text overflow-y-auto border-b border-line px-5 py-2 text-[12px] break-all">
          <span className="font-medium">{wt.state === 'kept' && wt.cleanedAt ? 'Folder cleaned up · its commits are on its branch. Bring the folder back in Settings, Work copies.' : 'Set aside · branch and files kept for manual review'}</span>
          <div className="font-mono text-ink-2">{wt.path}</div>
        </div>
      )}
      {review?.parallel && (
        <div className="max-h-24 overflow-y-auto border-b border-line px-5 py-2 text-[12px] break-words">
          {found ? (
            <>
              <span className="font-medium">Git already has merge <code title={found}>{found.slice(0,12)}</code></span>
              <div className="text-ink-2">Both parents and all files match. Recording this updates Ensemble only. The branch and folder stay on disk.</div>
            </>
          ) : (
            <>
              <span className="font-medium">{wt.accepting ? 'Check the merge in Git' : 'Check the evidence before merging'}</span>
              {review.parallel.tree && <span className="ml-2 text-ink-3" title={review.parallel.tree}>Exact file changes verified against <code>{review.parallel.base?.slice(0,10)}</code></span>}
              {!wt.accepting && <div className="text-ink-2">{review.parallel.check}</div>}
            </>
          )}
          {review.parallel.reason && <div className="mt-1 text-bad">{review.parallel.reason}</div>}
        </div>
      )}
      <div className={cn('flex flex-1 overflow-hidden', task.parallel ? 'min-h-[300px]' : 'min-h-[360px]')}>
        {review === undefined ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-ink-3">
            <Spinner /> Reading the changes…
          </div>
        ) : review === null ? (
          <div className="flex flex-1 items-center justify-center px-8 text-center text-[13px] text-ink-3">These changes could not be read.</div>
        ) : tab === 'changes' ? (
          wt.accepting && !found && open ? (
            <div className="flex-1 select-text overflow-auto px-6 py-5 text-[13px] leading-relaxed">
              <p className="mb-3 text-ink-2">Check the history of <code>{wt.base}</code> for a merge with these two parents and this file tree.</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl border border-line bg-surface p-4 text-[12px]">
                {[
                  ['Original commit', wt.accepting.base],
                  ['Proposed commit', wt.accepting.tip],
                  ['Expected tree', wt.accepting.tree],
                  ['Project', wt.repo],
                  ['Worker folder', wt.path],
                ].map(([label,value]) => (
                  <div key={label} className="contents">
                    <dt className="text-ink-3">{label}</dt>
                    <dd className="break-all font-mono">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-ink-3">Check again after Git has finished. Setting this aside leaves both folders and the branch intact.</p>
            </div>
          ) : !review.files.length ? (
            <div className="flex flex-1 items-center justify-center px-8 text-center text-[13px] text-ink-3">
              {wt.state === 'kept' && wt.cleanedAt ? 'Bring the folder back in Settings, Work copies, to see its changes.' : open || wt.state === 'kept' ? 'Nothing has changed yet.' : wt.state === 'merged' ? `Added to your project ${relative(wt.closedAt || Date.now())}.` : 'This work was discarded. For 30 days it can be brought back in Settings, Work copies.'}
            </div>
          ) : (
            <>
              <div className="w-[300px] shrink-0 overflow-y-auto border-r border-line px-2 py-2">
                {review.files.map((f) => (
                  <FileRow key={f.path} file={f} who={[]} active={f.path === file} onOpen={() => setFile(f.path)} />
                ))}
                {review.uncommitted > 0 && open && !task.parallel && (
                  <p className="px-2 pt-3 text-[11.5px] leading-relaxed text-ink-3">
                    {review.uncommitted === 1 ? '1 file is' : `${review.uncommitted} files are`} not in its history yet. Adding this saves {review.uncommitted === 1 ? 'it' : 'them'} there first.
                  </p>
                )}
              </div>
              <div className="min-w-0 flex-1 overflow-auto bg-[var(--code-bg)]">
                {raw === null ? (
                  <div className="flex h-[200px] items-center justify-center gap-2 text-[13px] text-ink-3">
                    <Spinner /> Reading the changes…
                  </div>
                ) : review.parallel?.stamp && raw && !lines.length ? (
                  <pre className="select-text whitespace-pre-wrap break-all p-4 font-mono text-[12px] text-ink-2">{raw}</pre>
                ) : !lines.length ? (
                  <div className="flex h-[200px] items-center justify-center px-8 text-center text-[13px] text-ink-3">There is nothing to show for this file. It may be binary or too large.</div>
                ) : (
                  <DiffTable lines={lines} />
                )}
              </div>
            </>
          )
        ) : tab === 'checks' ? (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            {working ? (
              <p className="text-[13px] text-ink-3">The checks show here once {to?.name || 'the teammate'} has finished.</p>
            ) : (
              <EvidenceBlock chatId={task.chatId} evidenceRef={{ kind: 'task', taskId: task.id }} defaultOpen />
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-3 py-2">
            {!review.commits.length ? (
              <p className="px-3 py-3 text-[13px] text-ink-3">Nothing in the history yet{review.uncommitted ? '. The changes are there, but not saved as a step' : ''}.</p>
            ) : (
              review.commits.map((c) => (
                <div key={c.sha} className="flex items-center gap-3 rounded-[9px] px-3 py-2 hover:bg-hover">
                  <GitCommitHorizontal className="size-3.5 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{c.subject}</span>
                  <span className="shrink-0 text-[11.5px] text-ink-3">{c.author}</span>
                  <span className="tabular w-[84px] shrink-0 text-right text-[11.5px] text-ink-4">{relative(c.at)}</span>
                  <span className="w-[58px] shrink-0 text-right font-mono text-[11px] text-ink-4">{c.sha.slice(0, 7)}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {open && (
        <div className="shrink-0 border-t border-line px-5 py-3">
          {problem && (
            <div className="mb-3 rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">
              {problem.text}
              {!!problem.files?.length && <span className="ml-1 text-ink-2">({problem.files.slice(0, 4).join(', ')}{problem.files.length > 4 ? ` and ${problem.files.length - 4} more` : ''})</span>}
              {!!problem.files?.length && <span className="ml-1 text-ink-2">Ask {to?.name || 'the teammate'} to bring it up to date with your project first.</span>}
            </div>
          )}
          {asking ? (
            <div className="space-y-2">
              <textarea
                autoFocus
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                rows={3}
                placeholder={`What should ${to?.name || 'the teammate'} change? They carry on from where this is now.`}
                className={cn(inputClass, 'h-auto py-2 leading-relaxed')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && feedback.trim()) void act('changes')
                }}
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setAsking(false)}>
                  Back
                </Button>
                <Button variant="primary" disabled={!feedback.trim() || !!busy} onClick={() => void act('changes')}>
                  {busy === 'changes' ? <Spinner className="size-3.5" /> : null} Send back
                </Button>
              </div>
            </div>
          ) : (
            <>
            {!task.parallel && !discarding && !working && !!review?.files.length && <p className="mb-2.5 text-[12px] leading-snug text-ink-3">{MERGE_WORDS}</p>}
            <div className="flex items-center gap-2">
              {discarding ? (
                <>
                  <span role="status" className="min-w-0 flex-1 text-[12.5px] leading-snug text-ink-2 [overflow-wrap:anywhere]">{task.parallel ? 'Close this review and keep the branch and files on disk?' : loss ? lossWords(loss) : 'Looking at what is only here…'}</span>
                  <Button variant={task.parallel ? 'secondary' : 'danger'} disabled={!!busy || (!task.parallel && (!loss || !!loss.blocked))} onClick={() => void act('discard')}>
                    {busy === 'discard' ? <Spinner className="size-3.5" /> : null} {task.parallel ? 'Close review' : 'Discard'}
                  </Button>
                  <Button variant="ghost" onClick={() => setDiscarding(false)}>
                    {task.parallel ? 'Back' : 'Keep it'}
                  </Button>
                </>
              ) : (
                <Button variant={task.parallel ? 'ghost' : 'danger'} disabled={working || !!busy} onClick={askDiscard}>
                  {task.parallel ? 'Set aside' : 'Discard'}
                </Button>
              )}
              <div className="flex-1" />
              {(!task.parallel || !discarding) && (
                <>
                  {!wt.accepting && <Button variant="secondary" disabled={working || !!busy} onClick={() => setAsking(true)}>
                    Ask for changes
                  </Button>}
                  {all.length > 1 && !all.some((t) => t.parallel) && !working && (
                    <Button variant="secondary" disabled={!!busy} onClick={() => void mergeAll()} title={`${all.map((t) => t.title).join('\n')}\n\nOne after the other. It stops at the first that does not go in cleanly.`}>
                      {busy === 'all' ? <Spinner className="size-3.5" /> : null} Add all {all.length}
                    </Button>
                  )}
                  {wt.accepting && !found ? (
                    <Button variant="secondary" disabled={!!busy || review === undefined} onClick={() => { setProblem(null); load() }}>Check Git again</Button>
                  ) : (
                    <Button variant="primary" disabled={working || !!busy || !review || conflicts.length > 0 || review.conflicts === null || !review.files.length || (!!task.parallel && (!review.parallel?.stamp || !raw))} onClick={() => void act('merge')} title={found ? undefined : `Merges ${wt.branch} into ${wt.base}`}>
                      {busy === 'merge' ? <Spinner className="size-3.5" /> : null} {found ? 'Record existing merge' : 'Add to your project'}
                    </Button>
                  )}
                </>
              )}
            </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
