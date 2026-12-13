import { useMemo } from 'react'
import { Clapperboard, NotebookPen } from 'lucide-react'
import type { FilmScan } from '@shared/film-scan'
import { animatic } from '@shared/animatic'
import { ideaKey, parseIdea, type FilmIdea } from '@shared/director'
import { clock, findings, shotTiming, timingDraft, timingLine, type CutStatus } from '@shared/shot-timing'
import { cn } from '@/lib/util'
import { Button } from '../ui'

/** The film plan saved for this chat, if any. */
export function savedPlan(chatId: string): FilmIdea | null {
  try {
    const plan = parseIdea(JSON.parse(localStorage.getItem(ideaKey(chatId)) || 'null'))
    return plan && plan.title.trim() && plan.brief.trim() ? plan : null
  } catch {
    return null
  }
}

const TONE: Record<CutStatus | 'extra', string> = {
  on: 'bg-ok',
  early: 'bg-warn',
  late: 'bg-warn',
  missed: 'bg-bad',
  extra: 'bg-[var(--link)]',
  soft: 'bg-ink-4',
  unmeasured: 'bg-ink-4',
}
const CHIP: Record<'early' | 'late' | 'missed' | 'extra', string> = { early: 'Early', late: 'Late', missed: 'Undetected', extra: 'Extra' }

/**
 * The cut against the shot plan, from the scan alone: where each planned cut landed, how far off it is,
 * which planned cuts are missing and which measured cuts the plan never had, each one click from the
 * player and from a note. Nothing is sent: a draft goes into the notes for the person to read first.
 */
export function ShotTiming({ chatId, scan, ready, onJump, onNote, canNote }: { chatId: string; scan: FilmScan; ready: boolean; onJump(at: number): void; onNote(at: number, text: string): void; canNote: boolean }) {
  const idea = useMemo(() => savedPlan(chatId), [chatId])
  const data = useMemo(() => {
    if (!idea) return null
    try {
      const a = animatic(idea)
      if (a.shots.length < 2 || !(a.fps > 0)) return null
      return { a, t: shotTiming(a.shots, a.fps, scan) }
    } catch {
      return null
    }
  }, [idea, scan])
  if (!idea || !data) return null
  const { a, t } = data
  const found = findings(t)
  const draft = timingDraft(t)
  const span = Math.max(a.frames / a.fps, scan.duration || 0, 0.001)
  const at = (s: number): string => `${Math.min(100, (100 * s) / span)}%`
  const soft = t.matches.filter((m) => m.status === 'soft').length

  return (
    <section aria-label="Shots against the plan" className="mb-3 rounded-lg border border-line px-3 py-2.5 text-[12px]" data-shot-timing>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Clapperboard className="size-3.5 text-ink-2" />
        <span className="font-medium text-ink">Shots against the plan</span>
        <span className="min-w-0 max-w-[40%] truncate text-ink-3" title={idea.title}>
          {idea.title}
        </span>
        <span className={cn('ml-auto tabular-nums', found.length ? 'text-[#905406] dark:text-warn' : 'text-ink-2')}>{timingLine(t)}</span>
      </div>

      {/* Two lanes on one clock: the plan's cuts above, the measured ones below. Every tick jumps the player. */}
      <div className="mt-2.5 grid grid-cols-[38px_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
        <span className="text-[11px] text-ink-3">Plan</span>
        <div role="group" aria-label="Planned cuts" className="relative h-4 rounded bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
          {t.matches.map((m, i) => (
            <button
              key={i}
              disabled={!ready}
              onClick={() => onJump(m.planned.at)}
              title={`Shot ${m.planned.shot} (${m.planned.name}) · planned ${clock(m.planned.at)}${m.status === 'soft' ? ' · soft transition' : ''}`}
              aria-label={`Planned cut into shot ${m.planned.shot}, ${m.planned.name}, at ${clock(m.planned.at)}. Jump there`}
              className={cn('absolute top-0.5 bottom-0.5 w-[3px] -translate-x-1/2 rounded-[1px] focus-visible:outline-2 focus-visible:outline-[var(--link)]', TONE[m.status], m.status === 'soft' && 'opacity-60')}
              style={{ left: at(m.planned.at) }}
            />
          ))}
          {t.partial && <span aria-hidden className="absolute inset-y-0 right-0 rounded-r bg-[repeating-linear-gradient(135deg,transparent_0_4px,var(--line)_4px_6px)]" style={{ left: at(t.measuredUntil) }} />}
        </div>
        <span className="text-[11px] text-ink-3">Cut</span>
        <div role="group" aria-label="Measured cuts" className="relative h-4 rounded bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
          {t.matches.filter((m) => m.actual !== undefined).map((m, i) => (
            <button
              key={'m' + i}
              disabled={!ready}
              onClick={() => onJump(m.actual!)}
              title={`Measured cut ${clock(m.actual!)}${m.drift ? ` · ${m.drift > 0 ? '+' : ''}${m.drift.toFixed(2)} s` : ''}`}
              aria-label={`Measured cut at ${clock(m.actual!)}. Jump there`}
              className={cn('absolute top-0.5 bottom-0.5 w-[3px] -translate-x-1/2 rounded-[1px] focus-visible:outline-2 focus-visible:outline-[var(--link)]', TONE[m.status])}
              style={{ left: at(m.actual!) }}
            />
          ))}
          {t.extra.map((x, i) => (
            <button
              key={'x' + i}
              disabled={!ready}
              onClick={() => onJump(x)}
              title={`Extra cut ${clock(x)}`}
              aria-label={`Extra cut at ${clock(x)}. Jump there`}
              className={cn('absolute top-0.5 bottom-0.5 w-[3px] -translate-x-1/2 rounded-[1px] focus-visible:outline-2 focus-visible:outline-[var(--link)]', TONE.extra)}
              style={{ left: at(x) }}
            />
          ))}
          {t.partial && <span aria-hidden className="absolute inset-y-0 right-0 rounded-r bg-[repeating-linear-gradient(135deg,transparent_0_4px,var(--line)_4px_6px)]" style={{ left: at(t.measuredUntil) }} />}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-3">
        {([['on', 'On time'], ['late', 'Early or late'], ['missed', 'Undetected'], ['extra', 'Extra']] as const).map(([k, label]) => (
          <span key={k} className="flex items-center gap-1">
            <span className={cn('inline-block h-2 w-[3px] rounded-[1px]', TONE[k])} />
            {label}
          </span>
        ))}
        <span>On time is within {Math.round(t.tolerance * 1000)} ms (two frames).</span>
      </div>

      {found.length > 0 ? (
        <ul aria-label="Timing findings" className="mt-2.5 divide-y divide-line rounded-lg border border-line">
          {found.map((f, i) => (
            <li key={i} className="flex items-center gap-2 px-2.5 py-1.5">
              <span className={cn('shrink-0 rounded px-1.5 py-px text-[10.5px] font-semibold text-white', f.kind === 'missed' ? 'bg-bad' : f.kind === 'extra' ? 'bg-[var(--link)]' : 'bg-[#905406] dark:bg-warn dark:text-black')}>{CHIP[f.kind]}</span>
              <button className="min-w-0 flex-1 text-left leading-snug hover:underline" disabled={!ready} onClick={() => onJump(f.at)}>
                {f.line}
              </button>
              <Button size="sm" variant="ghost" disabled={!ready || !canNote} onClick={() => onNote(f.at, f.line)}>
                <NotebookPen className="size-3.5" /> Note
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-ink-2">{t.matches.some((m) => m.status === 'on') ? 'Every measured cut lands where the plan puts it.' : 'Nothing to compare yet.'}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-3">
        <span className="min-w-0 flex-1">
          {[
            t.partial ? `Measured up to ${clock(t.measuredUntil)}; later cuts are not judged.` : '',
            soft ? `${soft} soft ${soft === 1 ? 'transition is' : 'transitions are'} not counted: a scan may not see a dissolve or a carried move.` : '',
            Math.abs(t.lengthDrift) >= t.tolerance ? `The cut runs ${t.lengthDrift > 0 ? 'longer' : 'shorter'} than the plan by ${Math.abs(t.lengthDrift).toFixed(2)} s.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </span>
        {draft && (
          <Button size="sm" disabled={!ready || !canNote} onClick={() => onNote(found[0].at, draft)}>
            <NotebookPen className="size-3.5" /> Draft a note for {found.length === 1 ? 'this finding' : `these ${found.length} findings`}
          </Button>
        )}
      </div>
    </section>
  )
}
