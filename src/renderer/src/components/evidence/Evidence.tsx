import { memo, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronRight, CircleDot, CircleHelp, ClipboardCopy, FileText, FolderOpen, Minus, ShieldCheck, SquareTerminal, UserCheck, X } from 'lucide-react'
import type { Item } from '@shared/types'
import { standingLine } from '@shared/review-verdict'
import { evidenceShown, factsOf, type Evidence, type EvidenceRef, type Fact, type ReplyEnd, type RunState } from '@shared/trace'
import { useStore } from '@/store'
import { api, cn, duration } from '@/lib/util'

// Evidence: what changed, what ran, what passed and what is still uncertain, drawn from the
// record of what the team actually did. One quiet line under a result; it opens in place.

const cache = new Map<string, Evidence>()
const keyOf = (chatId: string, ref: EvidenceRef): string => `${chatId}|${JSON.stringify(ref)}`

/**
 * The evidence for a reply, a task or the goal. null until it has been read. `stamp` is what it
 * depends on (see evidenceStamp): when it changes, because a goal was checked, a task reported or
 * more was done, it is read again. A reply can keep its own details during a refresh.
 * Work offers actions, so it must wait for evidence matching the current request and revision.
 */
export function useEvidence(chatId: string, ref: EvidenceRef | null, on = true, stamp = '', expanded = false): Evidence | null {
  const id = ref ? keyOf(chatId, ref) : ''
  const k = id ? `${id}|${stamp}` : ''
  const scope = ref?.kind === 'since' ? k : id
  const [entry, setEntry] = useState<{ scope: string; value: Evidence } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const value = cache.get(k) ?? (entry?.scope === scope ? entry.value : null)
  // An external editor may replace a reviewed file without adding a row to
  // the conversation. Refresh the active decision on return and on expansion.
  const versioned = value?.reviewed?.some(r => !!r.task)
  useEffect(() => {
    if (!on || !versioned) return
    const recheck = () => setRefresh(n => n + 1)
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [on, versioned])
  useEffect(() => {
    if (!ref || !on) return
    const hit = cache.get(k)
    if (hit) {
      setEntry({ scope, value: hit })
      return
    }
    let live = true
    // A burst of records (a team at work) is read once, a moment after it settles.
    const t = setTimeout(
      () =>
        api.evidence(chatId, ref).then(
          (e) => {
            if (!live) return
            if (!e.reviewed?.some(r => !!r.task)) {
              cache.set(k, e)
              if (cache.size > 200) cache.delete(cache.keys().next().value as string)
            }
            setEntry({ scope, value: e })
          },
          () => { if (live) setEntry(null) },
        ),
      stamp ? 350 : 0,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
    // The ref is rebuilt on every render; its text is what identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, k, on, scope, refresh, expanded])
  return value
}

/** How many transcript rows a chat has across everyone in it: one more means more was recorded. */
export function rowsIn(items: Record<string, Item[]>, chatId: string): number {
  let n = 0
  const pre = `${chatId}:`
  for (const k in items) if (k.startsWith(pre)) n += items[k].length
  return n
}

/** A path as the person knows it: inside the chat's folder it is shown from there. */
function shortPath(p: string, cwd: string | undefined): { shown: string; rel: string | null } {
  const norm = (s: string): string => s.replace(/\\/g, '/')
  const a = norm(p)
  const c = cwd ? norm(cwd).replace(/\/+$/, '') : ''
  if (c && a.toLowerCase().startsWith(`${c.toLowerCase()}/`)) return { shown: a.slice(c.length + 1), rel: a.slice(c.length + 1) }
  if (!/^([a-zA-Z]:)?\//.test(a)) return { shown: a, rel: a }
  return { shown: a, rel: null }
}

/**
 * How a command in the Ran list is marked. A check run (tests, build, lint, type check) is marked
 * by what it showed: a zero exit behind a pipe or "|| true", or with "0 tests" or "3 failed" in its
 * output, is not a tick. Any other command by how it exited.
 */
function runMark(r: { ok: boolean; verdict?: RunState }): { tone: 'ok' | 'bad' | 'none'; note: string } {
  const v = r.verdict
  if (v === 'failed') return { tone: 'bad', note: r.ok ? 'failed by its output' : 'failed' }
  if (v === 'unknown') return { tone: 'none', note: r.ok ? 'no result shown' : 'failed' }
  if (v === 'not-run') return { tone: 'none', note: 'nothing run' }
  if (v === 'passed') return { tone: 'ok', note: '' }
  return r.ok ? { tone: 'ok', note: '' } : { tone: 'bad', note: 'failed' }
}

/**
 * How a review is marked. A tick only for an approval that stands, or a goal a fresh checker found
 * met; that a review finished earns none. A cross for changes asked for, a question mark for a
 * review that settled nothing (no verdict, not independent, the work changed since), a dash for a
 * report that was never handed out as a review, a dot for a goal's round that was not there yet.
 * The words beside the mark say the same, so it is never told by colour or shape alone.
 */
function reviewMark(r: Evidence['reviewed'][number]): { icon: React.ReactNode; mark: string; words: string } {
  if (r.ok) return { icon: <Check className="size-3" strokeWidth={2.6} />, mark: 'text-ok', words: 'text-ok' }
  if (r.unnamed) return { icon: <Minus className="size-3" strokeWidth={2.6} />, mark: 'text-ink-4', words: 'text-ink-2' }
  if (r.standing === 'needs changes') return { icon: <X className="size-3" strokeWidth={2.6} />, mark: r.earlier ? 'text-ink-4' : 'text-bad', words: r.earlier ? 'text-ink-2' : 'text-bad' }
  if (r.standing) return { icon: <CircleHelp className="size-3" strokeWidth={2.2} />, mark: r.earlier ? 'text-ink-4' : 'text-warn', words: r.earlier ? 'text-ink-2' : 'text-warn' }
  return { icon: <CircleDot className="size-3" strokeWidth={2.2} />, mark: r.earlier ? 'text-ink-4' : 'text-warn', words: 'text-ink-3' }
}

/** The colour of a fact: what went wrong, what is open, what was seen to pass. What was only done has none. */
export const FACT_TONE: Record<Fact['tone'], string | undefined> = { bad: 'font-medium text-bad', warn: 'font-medium text-warn', ok: 'text-ok', plain: undefined }

function Section({ icon, title, count, tone, children }: { icon: React.ReactNode; title: string; count: number; tone?: 'ok' | 'warn'; children: React.ReactNode }) {
  if (!count) return null
  return (
    <div className="py-2">
      <div className="flex items-center gap-1.5 pb-1 text-[11.5px] font-semibold text-ink-2">
        <span className={cn('flex size-4 items-center justify-center', tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : 'text-ink-3')}>{icon}</span>
        {title}
        <span className="tabular font-normal text-ink-4">{count}</span>
      </div>
      <div className="space-y-0.5 pl-[22px]">{children}</div>
    </div>
  )
}

/** The four lists, opened. */
export function EvidenceDetail({ chatId, ev }: { chatId: string; ev: Evidence }) {
  const cwd = useStore((s) => s.chats.find((c) => c.id === chatId)?.cwd)
  const changes = useStore((s) => s.changes[chatId]?.files)
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const many = ev.agents.length > 1
  // Keep every distinct gap, but don't repeat a reviewer's exact decision
  // and explanation immediately under the same decision in Reviewed.
  const remaining = ev.uncertain.filter(u => !u.detail || !(ev.reviewed || []).some(r =>
    !r.ok && !r.earlier && r.standing && !r.unnamed && (r.findings === u.detail || r.why === u.detail) &&
    [standingLine(r.by, r.standing), `${r.by} could not verify the work`, `Could not verify the version reviewed by ${r.by}`].includes(u.what)))
  const stat = (rel: string | null): { added?: number; removed?: number } | undefined => (rel ? changes?.find((f) => f.path.replace(/\\/g, '/').toLowerCase() === rel.toLowerCase()) : undefined)
  const copy = async (): Promise<void> => {
    try {
      const recs = await api.trace(chatId, { since: ev.from, until: ev.to })
      await navigator.clipboard.writeText(recs.map((r) => JSON.stringify(r)).join('\n'))
      toast(`Copied the record: ${recs.length} ${recs.length === 1 ? 'entry' : 'entries'}.`)
    } catch {
      toast('The record could not be copied.', 'warn')
    }
  }
  return (
    <div className="divide-y divide-line px-3 pb-1 text-[12.5px]">
      <Section icon={<FileText className="size-3.5" strokeWidth={1.9} />} title="Changed" count={ev.changed.length}>
        {ev.changed.slice(0, 40).map((f) => {
          const sp = shortPath(f.path, cwd)
          const st = stat(sp.rel) as { added?: number; removed?: number } | undefined
          return (
            <button
              key={f.path}
              disabled={!sp.rel || !st}
              onClick={() => sp.rel && setModal({ kind: 'diff', chatId, path: sp.rel })}
              title={st ? 'Show what changed in this file' : undefined}
              className="flex w-full items-baseline gap-2 rounded-[6px] px-1 py-0.5 text-left enabled:hover:bg-hover"
            >
              <span className="min-w-0 truncate font-mono text-[12px] text-ink">{sp.shown}</span>
              {st && (st.added || st.removed) ? (
                <span className="tabular shrink-0 text-[11px]">
                  {!!st.added && <span className="text-ok">+{st.added}</span>}
                  {!!st.added && !!st.removed && ' '}
                  {!!st.removed && <span className="text-bad">−{st.removed}</span>}
                </span>
              ) : null}
              <span className="ml-auto shrink-0 text-[11px] text-ink-4">
                {[f.edits > 1 ? `${f.edits} edits` : '', many ? f.by.join(', ') : ''].filter(Boolean).join(' · ')}
              </span>
            </button>
          )
        })}
        {ev.changed.length > 40 && <div className="px-1 text-[11.5px] text-ink-4">and {ev.changed.length - 40} more</div>}
      </Section>
      <Section icon={<SquareTerminal className="size-3.5" strokeWidth={1.9} />} title="Ran" count={ev.ran.length}>
        {ev.ran.slice(-30).map((r, i) => {
          const m = runMark(r)
          return (
            <div key={`${r.ts}:${i}`} className="flex items-baseline gap-2 px-1 py-0.5">
              <span className={cn('flex size-3 shrink-0 translate-y-[1px] items-center justify-center', m.tone === 'ok' ? 'text-ok' : m.tone === 'bad' ? 'text-bad' : 'text-ink-4')}>
                {m.tone === 'ok' ? <Check className="size-3" strokeWidth={2.6} /> : m.tone === 'bad' ? <X className="size-3" strokeWidth={2.6} /> : <Minus className="size-3" strokeWidth={2.6} />}
              </span>
              <span className="selectable min-w-0 font-mono text-[12px] text-ink [overflow-wrap:anywhere]" title={r.command}>
                {r.command}
              </span>
              <span className="tabular ml-auto shrink-0 text-[11px] text-ink-4">{[m.note, r.ms && r.ms >= 1000 ? duration(r.ms) : '', many ? r.by : ''].filter(Boolean).join(' · ')}</span>
            </div>
          )
        })}
        {ev.ran.length > 30 && <div className="px-1 text-[11.5px] text-ink-4">the last 30 of {ev.ran.length}</div>}
      </Section>
      <Section icon={<Check className="size-3.5" strokeWidth={2.4} />} title="Passed" count={ev.passed.length} tone="ok">
        {ev.passed.map((p, i) => (
          <div key={`${p.ts}:${i}`} className="px-1 py-0.5">
            <span className="text-ink">{p.what}</span>
            {p.detail && <span className="selectable ml-2 text-[11.5px] text-ink-3">{p.detail}</span>}
          </div>
        ))}
      </Section>
      <Section icon={<UserCheck className="size-3.5" strokeWidth={1.9} />} title="Reviewed" count={(ev.reviewed || []).length}>
        {(ev.reviewed || []).map((r, i) => {
          const m = reviewMark(r)
          return (
            <div key={`${r.ts}:${i}`} className={cn('flex items-baseline gap-2 px-1 py-0.5', (r.earlier || r.unnamed) && 'opacity-70')}>
              <span className={cn('flex size-3 shrink-0 translate-y-[1px] items-center justify-center', m.mark)}>{m.icon}</span>
              <span className="min-w-0">
                <span className="text-ink">
                  {r.by}
                  <span className="text-ink-3"> · {r.what}{r.earlier ? ' · earlier round' : ''}</span>
                </span>
                {r.standing ? (
                  <>
                    {/* Where it stands, in words: the mark beside it never says it alone. */}
                    <span className="block text-[11.5px] leading-snug">
                      <span className={cn('font-medium', m.words)}>{r.label || r.verdict}</span>
                      {r.scope && <span className="text-ink-3"> · of {r.scope}</span>}
                    </span>
                    {r.why && <span className="block text-[11.5px] leading-snug text-ink-3">{r.why}</span>}
                    {r.findings && <span className="selectable block whitespace-pre-line text-[11.5px] leading-snug text-ink-3 [overflow-wrap:anywhere]">{r.findings}</span>}
                  </>
                ) : (
                  <span className="selectable block text-[11.5px] leading-snug text-ink-3">{r.verdict}</span>
                )}
              </span>
            </div>
          )
        })}
      </Section>
      <Section icon={<CircleHelp className="size-3.5" strokeWidth={1.9} />} title="Not verified" count={remaining.length} tone="warn">
        {remaining.map((u, i) => (
          <div key={i} className="px-1 py-0.5">
            <span className="text-ink">{u.what}</span>
            {u.detail && <span className="selectable ml-2 text-[11.5px] text-ink-3">{u.detail}</span>}
          </div>
        ))}
      </Section>
      <div className="flex items-center gap-1 pt-1.5 pb-1 text-[11.5px] text-ink-3">
        <span className="min-w-0 flex-1 truncate" title="A check counts as passed only when it could have failed and did not, on the final code: its exit was its own (or its output counted passes), tests ran, and no code changed after it.">From the record of what was done, not from what was said{ev.models.length ? ` · ${ev.models.length === 1 ? ev.models[0] : `${ev.models.length} models`}` : ''}</span>
        <button onClick={() => void copy()} className="flex h-6 shrink-0 items-center gap-1 rounded-[6px] px-1.5 hover:bg-hover hover:text-ink">
          <ClipboardCopy className="size-3" /> Copy record
        </button>
        <button onClick={() => void api.tracePath(chatId).then((p) => api.showInFolder(p))} className="flex h-6 shrink-0 items-center gap-1 rounded-[6px] px-1.5 hover:bg-hover hover:text-ink">
          <FolderOpen className="size-3" /> Open record file
        </button>
      </div>
    </div>
  )
}

/** One line of evidence that opens in place. Shows nothing while there is nothing to show. */
export const EvidenceBlock = memo(function EvidenceBlock({ chatId, evidenceRef, className, defaultOpen, end, stamp }: { chatId: string; evidenceRef: EvidenceRef; className?: string; defaultOpen?: boolean; end?: ReplyEnd; stamp?: string }) {
  const [open, setOpen] = useState(!!defaultOpen)
  const ev = useEvidence(chatId, evidenceRef, true, stamp, open)
  const facts = ev ? factsOf(ev) : []
  if (!ev || !facts.length || (end && !evidenceShown(end, ev))) return null
  const unsure = ev.uncertain.length
  return (
    <div data-evidence className={cn('animate-fade-in overflow-hidden rounded-[12px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]', className)}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-8 w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors hover:bg-hover">
        <ShieldCheck className={cn('size-3.5 shrink-0', unsure ? 'text-ink-3' : 'text-ok')} strokeWidth={1.9} />
        <span className="shrink-0 font-semibold text-ink-2">Evidence</span>
        <span className="min-w-0 flex-1 truncate text-ink-3">
          {facts.map((f, i) => (
            <span key={f.text}>
              {i > 0 && <span className="text-ink-4"> · </span>}
              <span className={FACT_TONE[f.tone]}>{f.text}</span>
            </span>
          ))}
        </span>
        <ChevronRight className={cn('size-3.5 shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-90')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <EvidenceDetail chatId={chatId} ev={ev} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
})
