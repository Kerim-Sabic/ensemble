import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, NotebookPen, ScanLine, X } from 'lucide-react'
import type { FilmScan } from '@shared/film-scan'
import { ideaKey, parseIdea } from '@shared/director'
import { exportFit } from '@shared/export-fit'
import { api, cn } from '@/lib/util'
import { Button, Spinner } from '../ui'
import { countsLine, issueNote, issuesOf, scanId, summary, timeline, type Mark } from './analysis'
import { ShotTiming, savedPlan } from './ShotTiming'

const TONE: Record<Mark['kind'], string> = { cut: 'bg-ink-3', black: 'bg-ink', freeze: 'bg-[var(--link)]', silence: 'bg-warn' }

/**
 * Analyze, on the person's say: measured cuts, black and frozen stretches and silences on a timeline
 * that jumps the player, the facts in a few rows, and each issue one click from a note.
 */
export function AnalysisPanel({ chatId, path, ready, onJump, onNote, canNote }: { chatId: string; path: string; ready: boolean; onJump(at: number): void; onNote(at: number, text: string): void; canNote: boolean }) {
  // Re-exporting to the same path can replace every frame. Never reuse by path alone.
  const [scan, setScan] = useState<FilmScan | null>(null)
  const [running, setRunning] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [showCuts, setShowCuts] = useState(false)
  const live = useRef<string | null>(null)
  const marks = useMemo(() => (scan ? timeline(scan) : []), [scan])
  const fit = useMemo(() => {
    if (!scan) return null
    try {
      const plan = parseIdea(JSON.parse(localStorage.getItem(ideaKey(chatId)) || 'null'))
      return plan?.title.trim() && plan.brief.trim() ? { title: plan.title, ...exportFit(plan, scan) } : null
    } catch { return null }
  }, [scan, chatId])
  const issues = issuesOf(marks)
  // Said before the scan, so the comparison with the plan is found, not stumbled on.
  const planned = useMemo(() => savedPlan(chatId), [chatId])
  const cuts = marks.filter((m) => m.kind === 'cut')

  // Leaving the clip stops a scan still under way.
  useEffect(
    () => () => {
      const id = live.current
      live.current = null
      if (id) void api.cancelFilmScan(id).catch(() => undefined)
    },
    [],
  )

  async function analyze(): Promise<void> {
    const id = scanId()
    live.current = id
    setRunning(id)
    setScan(null)
    setError('')
    try {
      const r = await api.scanFilm(path, id)
      if (live.current !== id) return
      if (r.ok) {
        setScan(r.scan)
      } else setError(r.error || 'The scan did not finish.')
    } catch (e) {
      if (live.current === id) setError(e instanceof Error && e.message ? `The scan could not run: ${e.message}` : 'The scan could not run.')
    } finally {
      if (live.current === id) {
        live.current = null
        setRunning(null)
      }
    }
  }
  function cancel(): void {
    const id = live.current
    live.current = null
    setRunning(null)
    if (id) void api.cancelFilmScan(id).catch(() => undefined)
  }

  return (
    <section aria-label="Analysis" className="mx-5 mb-4 max-h-[36vh] shrink-0 overflow-y-auto rounded-xl border border-line bg-raised">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <ScanLine className="size-4 text-ink-2" />
        <h3 className="text-[13px] font-semibold">Analysis</h3>
        <span className="min-w-0 flex-1 truncate text-xs text-ink-3">{scan ? scan.partial ? 'Partial results' : countsLine(marks, scan.cuts) : running ? 'Measuring cuts, black frames, freezes and sound…' : planned ? 'Measures the cut on this computer and checks it against your shot plan. Nothing is uploaded.' : 'Measures the cut on this computer. Nothing is uploaded.'}</span>
        {running ? (
          <Button size="sm" variant="ghost" onClick={cancel}>
            <Spinner className="size-3" /> Cancel
          </Button>
        ) : (
          <Button size="sm" variant={scan ? 'ghost' : 'soft'} disabled={!ready} onClick={() => void analyze()}>
            {scan ? 'Analyze again' : 'Analyze'}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-2 border-t border-line px-3 py-2 text-xs text-warn">
          <span className="min-w-0 flex-1">{error}</span>
          <button aria-label="Dismiss" onClick={() => setError('')} className="text-ink-3 hover:text-ink">
            <X className="size-3.5" />
          </button>
        </p>
      )}
      {scan && (
        <div className="border-t border-line px-3 pt-2 pb-3">
          <dl className="mb-2.5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs min-[1100px]:grid-cols-4">
            {summary(scan).map((r) => (
              <div key={r.label} className="min-w-0">
                <dt className="text-ink-3">{r.label}</dt>
                <dd className="truncate font-medium text-ink tabular-nums" title={r.value}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
          {fit && <details className="mb-3 rounded-lg border border-line px-3 text-[12px]" data-export-fit>
            <summary className="cursor-pointer py-2 text-ink-2">
              <span className="inline-block max-w-[55%] truncate align-bottom" title={fit.title}>Plan · {fit.title}</span>
              <span className={cn('ml-2 font-medium', fit.incomplete || fit.note ? 'text-[#905406] dark:text-warn' : 'text-ink')}>{fit.status}</span>
            </summary>
            <table className="mb-2 w-full text-left tabular-nums">
              <thead className="text-ink-3"><tr><th>Specification</th><th>Plan</th><th>File</th></tr></thead>
              <tbody>{fit.rows.map(r => <tr key={r.label}>
                <th className="py-0.5 font-normal">{r.label}</th><td>{r.target}</td>
                <td className={r.state === 'match' ? 'text-ink-2' : 'text-[#905406] dark:text-warn'}>{r.state === 'different' && <span aria-label="Different">≠ </span>}{r.actual}</td>
              </tr>)}</tbody>
            </table>
            <p className="mb-2 text-ink-2">Length matches within one frame. Audio checks only whether a track exists.</p>
            {fit.note && <Button size="sm" className="mb-2" disabled={!canNote} onClick={() => onNote(0, fit.note)}>Draft a note about these differences</Button>}
          </details>}
          <ShotTiming chatId={chatId} scan={scan} ready={ready} onJump={onJump} onNote={onNote} canNote={canNote} />
          {/* The measured timeline: each mark jumps the player to where it starts. */}
          <div role="group" aria-label="Measured timeline" className="relative h-10 rounded-md bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
            {marks.map((m, i) => (
              <button
                key={i}
                title={`${m.label} · ${m.when}`}
                aria-label={`${m.label}, ${m.when}. Jump there`}
                disabled={!ready}
                onClick={() => onJump(m.at)}
                className={cn('absolute h-[20%] rounded-[2px] opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--link)]', TONE[m.kind], m.kind === 'cut' && 'w-[3px] -translate-x-1/2')}
                style={{ top: { cut: '2%', black: '27%', freeze: '52%', silence: '77%' }[m.kind], left: `${m.left}%`, width: m.kind === 'cut' ? undefined : `${m.width}%` }}
              />
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-3">
            {(['cut', 'black', 'freeze', 'silence'] as const).map((k) => (
              <span key={k} className="flex items-center gap-1">
                <span className={cn('inline-block h-2 rounded-[2px]', TONE[k], k === 'cut' ? 'w-[2px]' : 'w-3')} />
                {k === 'cut' ? 'Cut' : k === 'black' ? 'Black' : k === 'freeze' ? 'Frozen' : 'Silent'}
              </span>
            ))}
          </div>
          {scan.warnings.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-warn">
              {scan.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {issues.length > 0 ? (
            <ul aria-label="To look at" className="mt-2.5 divide-y divide-line rounded-lg border border-line">
              {issues.map((m, i) => (
                <li key={i} className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
                  <span className={cn('size-2 shrink-0 rounded-full', TONE[m.kind])} />
                  <button className="min-w-0 flex-1 truncate text-left hover:underline" disabled={!ready} onClick={() => onJump(m.at)}>
                    <span className="font-medium text-ink">{m.label}</span> <span className="font-mono text-ink-2">{m.when}</span>
                  </button>
                  <Button size="sm" variant="ghost" disabled={!ready || !canNote} onClick={() => onNote(m.at, issueNote(m))}>
                    <NotebookPen className="size-3.5" /> Note
                  </Button>
                </li>
              ))}
            </ul>
          ) : scan.partial ? null : (
            <p className="mt-2.5 text-xs text-ink-3">No black frames, frozen picture or silence were measured.</p>
          )}
          {cuts.length > 0 && (
            <div className="mt-2">
              <button aria-expanded={showCuts} onClick={() => setShowCuts(!showCuts)} className="flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink">
                <ChevronDown className={cn('size-3.5 transition-transform', !showCuts && '-rotate-90')} /> {scan.cuts > cuts.length ? `First ${cuts.length} of ${scan.cuts} cuts` : `${cuts.length} ${cuts.length === 1 ? 'cut' : 'cuts'}`}
              </button>
              {showCuts && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {cuts.map((m, i) => (
                    <button key={i} disabled={!ready} onClick={() => onJump(m.at)} className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink">
                      {m.when}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
