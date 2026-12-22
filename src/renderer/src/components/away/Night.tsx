import { memo, useMemo, type CSSProperties, type ReactNode } from 'react'
import { awayFor, darkness, hourMarks, skyStops, trailsOf, type AwayDigest, type AwayStory } from '@shared/away'
import { accentVars, cn } from '@/lib/util'
import './away.css'

export const clock = (ts: number): string => new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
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

/** The same stars every time, so nothing twinkles by accident. */
const STARS = Array.from({ length: 90 }, (_, k) => {
  const r = (n: number): number => ((Math.sin((k + 1) * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1
  return { x: r(1), y: r(2) ** 1.4 * 0.72, size: 0.45 + r(3) ** 3 * 0.95, light: 0.25 + r(4) * 0.6 }
})

/** The sky over a stretch of time: its real local hours from left to right, stars where it was night. */
export const Sky = memo(function Sky({ from, to }: { from: number; to: number }) {
  const { high, low, stars } = useMemo(() => {
    const stops = skyStops(from, to)
    const css = (k: 'high' | 'low'): string => `linear-gradient(90deg, ${stops.map((s) => `${s[k]} ${(s.at * 100).toFixed(1)}%`).join(', ')})`
    const long = to - from > 48 * 3_600_000
    const dark = (x: number): number => {
      const d = new Date(from + (to - from) * x)
      return long ? 1 : darkness(d.getHours() + d.getMinutes() / 60)
    }
    return { high: css('high'), low: css('low'), stars: STARS.map((s) => ({ ...s, o: s.light * dark(s.x) })).filter((s) => s.o > 0.04) }
  }, [from, to])
  return (
    <>
      <span aria-hidden className="away-high" style={{ background: high }} />
      <span aria-hidden className="away-low" style={{ background: low }} />
      <svg aria-hidden className="away-stars">
        {stars.map((s, k) => (
          <circle key={k} cx={`${s.x * 100}%`} cy={`${s.y * 100}%`} r={s.size} fill="#fff" opacity={s.o} />
        ))}
      </svg>
    </>
  )
})

export type RowEnd = 'done' | 'part' | 'waiting' | 'broke' | 'running'
const END_WORD: Record<RowEnd, string> = { done: 'finished', part: 'finished in part', waiting: 'waits for you', broke: 'did not finish', running: 'still running' }

/**
 * The night as a line. Each chat is one row across the hours, each account that worked on it a trail in its colour,
 * and the end of the row says how it stands. A row leads to its story below.
 */
export function Night({ digest, title, note, corner, ends, sweep, onRow }: { digest: AwayDigest; title: string; note: string; corner?: ReactNode; ends: Map<string, RowEnd>; sweep: boolean; onRow(s: AwayStory): void }) {
  const { from, to } = digest
  const MAX = 7
  const rows = useMemo(() => {
    const worked = digest.stories.filter((s) => s.runs.some((r) => r.from < to))
    // The longest work when there is more than fits, then in the order it began, so the night reads from top left to bottom right.
    const kept = worked.length > MAX ? [...worked].sort((a, b) => b.worked - a.worked).slice(0, MAX) : worked
    return kept.map((s) => ({ s, trails: trailsOf(s, from, to) })).sort((a, b) => a.s.runs[0].from - b.s.runs[0].from)
  }, [digest, from, to])
  const more = digest.stories.filter((s) => s.runs.some((r) => r.from < to)).length - rows.length
  const marks = useMemo(() => hourMarks(from, to), [from, to])
  const pct = (x: number): string => `${(x * 100).toFixed(2)}%`
  const days = to - from > 36 * 3_600_000
  return (
    <section className="away-sky rounded-[20px]" aria-label="The time you were away">
      <Sky from={from} to={to} />
      <div className="flex items-start gap-4 px-[clamp(18px,3.4cqw,36px)] pt-[clamp(20px,3.2cqw,34px)]">
        <div className="min-w-0 flex-1">
          <h1 className="max-w-[24ch] text-[clamp(25px,3.7cqw,40px)] leading-[1.08] font-semibold tracking-[-0.032em] text-balance">{title}</h1>
          <p className="tabular mt-3 text-[13.5px] text-white/80">{note}</p>
        </div>
        {corner}
      </div>
      <div className="relative px-[clamp(18px,3.4cqw,36px)] pt-8 pb-4">
        <div className="relative">
          <div aria-hidden className="absolute inset-x-0 -top-3 bottom-0">
            {marks.map((m) => (
              <span key={m} className="absolute inset-y-0 w-px bg-white/[0.09]" style={{ left: pct((m - from) / (to - from)) }} />
            ))}
          </div>
          <ul className="away-lines relative space-y-[11px]" data-sweep={sweep}>
            {rows.map(({ s, trails }) => {
              const end = ends.get(s.chatId) || 'done'
              const a = Math.min(...trails.flatMap((t) => t.parts.map((p) => p.a)))
              const b = Math.max(...trails.flatMap((t) => t.parts.map((p) => p.b)))
              // How it stands is marked on the trail of whoever was at it last.
              const last = trails.findIndex((t) => t.parts.some((p) => p.b === b))
              // The name stands where the work began; near the end of the night it ends where the work ended.
              const place: CSSProperties = a > 0.66 ? { marginRight: pct(1 - b), justifyContent: 'flex-end' } : { marginLeft: pct(a) }
              return (
                <li key={s.chatId}>
                  <button
                    type="button"
                    className="away-row"
                    data-away-row={end}
                    onClick={() => onRow(s)}
                    aria-label={`${s.title}, ${END_WORD[end]}. Worked on from ${clock(s.runs[0].from)}, ${awayFor(s.worked)} in all.`}
                  >
                    <span className="away-label" style={place}>
                      <span className="truncate text-[12px] leading-4 font-medium text-white/90">{s.title}</span>
                    </span>
                    {trails.map((t, n) => (
                      <span key={t.base} className="away-track" style={accentVars(digest.names[t.base]?.accent)}>
                        {t.parts.map((p) => (
                          <span key={p.a} className="away-trail" style={{ left: pct(p.a), width: pct(p.b - p.a) }} />
                        ))}
                        {n === last && <span className="away-end" data-end={end} style={{ left: pct(Math.max(b, 0.005)) }} />}
                      </span>
                    ))}
                  </button>
                </li>
              )
            })}
          </ul>
          {!rows.length && <div aria-hidden className="h-px bg-white/25" />}
          <div className={cn('tabular relative h-4 text-[11.5px] text-white/75', rows.length ? 'mt-5' : 'mt-3')} aria-hidden>
            <span className="absolute left-0">{days ? new Date(from).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(from)}</span>
            {marks.filter((m) => (m - from) / (to - from) > 0.09 && (m - from) / (to - from) < 0.91).map((m) => (
              <span key={m} className="absolute -translate-x-1/2 max-[1000px]:nth-[2n]:hidden" style={{ left: pct((m - from) / (to - from)) }}>
                {days ? new Date(m).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(m)}
              </span>
            ))}
            <span className="absolute right-0">{digest.absence ? (days ? new Date(to).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(to)) : 'now'}</span>
          </div>
          {more > 0 && <p className="mt-2 text-[12px] text-white/75">and {more} more {more === 1 ? 'chat' : 'chats'} below</p>}
        </div>
      </div>
    </section>
  )
}
