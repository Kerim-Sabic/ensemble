import { Fragment, useMemo, type ReactNode } from 'react'
import { Check, CircleAlert, CircleDashed, CircleDot, Clock } from 'lucide-react'
import { awayFor, hourMarks, trailsOf, type AwayDigest, type AwayEnd, type AwayStory } from '@shared/away'
import { accentVars } from '@/lib/util'
import './away.css'

export const clock = (ts: number): string => new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
/** Words with times in them. Only the times are set in figures of one width: those would also widen the hyphen in a project's name. */
export function Timed({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\b\d{1,2}[:.]\d{2}(?:\s?[AaPp]\.?[Mm]\b\.?)?)/).map((x, n) => (n % 2 ? <span key={n} className="tabular">{x}</span> : <Fragment key={n}>{x}</Fragment>))}
    </>
  )
}
const dayName = (ts: number): string => new Date(ts).toLocaleDateString(undefined, { weekday: 'long' })
const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString()

/** "Tuesday 23:12 to Wednesday 06:54", with dates once a weekday could mean two days. */
export function stretch(from: number, to: number): string {
  if (sameDay(from, to)) return `${dayName(from)} ${clock(from)} to ${clock(to)}`
  if (to - from > 6 * 86_400_000) {
    const d = (ts: number): string => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
    return `${d(from)} to ${d(to)}`
  }
  return `${dayName(from)} ${clock(from)} to ${dayName(to)} ${clock(to)}`
}

/** One line of the note: which chat, how it stands, and what there is to say about it. */
export interface NoteLine {
  id: string
  title: string
  end: AwayEnd
  /** "has a question", "stopped before it finished", or the first words of what it said when it was done. */
  says: string
  at?: number
  story?: AwayStory
}

const PART: Record<AwayEnd, string> = { waiting: 'Needs you', broke: 'Went wrong', done: 'Got done', part: 'Got done', running: 'Still at work' }
const ICON: Record<AwayEnd, typeof Check> = { waiting: CircleDot, broke: CircleAlert, done: Check, part: CircleDashed, running: Clock }
/** More lines than this is a report and no note: the rest is below. */
const MOST = 9

/**
 * The note a good colleague would leave: what needs the person (`children`, whole and with its buttons), what went wrong, what got done, what is still going.
 * One line per chat, each leading to its place below, with the hours it was worked on beside it in the colours of
 * those who did it.
 */
export function Note({ digest, title, when, corner, lines, onLine, children }: { digest: AwayDigest; title: string; when: string; corner?: ReactNode; children?: ReactNode; lines: NoteLine[]; onLine(id: string): void }) {
  const { from, to } = digest
  // What asks for something always has its line. What got done takes the room that is left.
  const first = lines.filter((l) => l.end === 'waiting' || l.end === 'broke')
  const rest = lines.filter((l) => l.end !== 'waiting' && l.end !== 'broke')
  const shown = [...first.slice(0, MOST), ...rest.slice(0, Math.max(first.length < MOST ? 2 : 0, MOST - first.length))]
  const more = lines.length - shown.length
  const marks = useMemo(() => hourMarks(from, to, 4), [from, to])
  const trails = useMemo(() => new Map(digest.stories.filter((s) => s.runs.some((r) => r.from < to)).map((s) => [s.chatId, trailsOf(s, from, to)])), [digest, from, to])
  const days = to - from > 36 * 3_600_000
  const hour = (ts: number): string => (days ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(ts))
  const pct = (x: number): string => `${(x * 100).toFixed(2)}%`
  return (
    <section className="away-top" aria-label="The time you were away">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[420px]">
          <h1 className="max-w-[30ch] text-[clamp(23px,2.9cqw,30px)] leading-[1.14] font-semibold tracking-[-0.028em] text-balance text-ink">{title}</h1>
          <p className="mt-2 text-[13px] text-ink-3"><Timed>{when}</Timed></p>
        </div>
        {corner}
      </div>
      {children && <div className="mt-8 mb-10">{children}</div>}
      {shown.length > 0 && (
        <div className="away-note" data-away-lines={shown.length}>
          <div aria-hidden className="away-hours tabular">
            <span className="away-axis">
              {marks.map((m) => <span key={m} style={{ left: pct((m - from) / (to - from)) }}>{hour(m)}</span>)}
            </span>
          </div>
          <ul>
            {shown.map((l, i) => {
              const Icon = ICON[l.end]
              const opens = i === 0 || PART[shown[i - 1].end] !== PART[l.end]
              return (
                <li key={l.id} data-opens={(opens && i > 0) || undefined}>
                  {opens && <h2 className="away-part" data-end={l.end}>{PART[l.end]}</h2>}
                  <button type="button" className="away-row" data-away-row={l.end} data-away-chip={l.end === 'waiting' || l.end === 'broke' ? l.end : undefined} data-title={l.title} onClick={() => onLine(l.id)}
                    title={l.story ? `${l.title}\n${clock(l.story.runs[0]?.from ?? l.story.at)} to ${l.end === 'running' && l.story.state === 'running' ? (digest.absence ? 'when you came back' : 'now') : clock(l.story.at)}, ${awayFor(l.story.worked)} of work` : l.title}
                    aria-label={`${PART[l.end]}: ${l.title}. ${l.says}`}>
                    <Icon aria-hidden className="away-mark" data-end={l.end} strokeWidth={2.1} />
                    <span className="min-w-0">
                      <span className="away-name">{l.title}</span>
                      <span className="away-says">{l.says}</span>
                    </span>
                    <span className="away-tracks" aria-hidden>
                      {(trails.get(l.id) || []).slice(0, 3).map((t) => (
                        <span key={t.base} className="away-track" style={accentVars(digest.names[t.base]?.accent)}>
                          {t.parts.map((p) => <span key={p.a} style={{ left: pct(p.a), width: pct(p.b - p.a) }} />)}
                        </span>
                      ))}
                    </span>
                    <span className="away-at tabular">{l.at ? clock(l.at) : ''}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {more > 0 && <p className="away-more">and {more} more below</p>}
        </div>
      )}
    </section>
  )
}
