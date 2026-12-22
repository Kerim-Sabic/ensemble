import { Fragment, memo, useMemo, type CSSProperties, type ReactNode } from 'react'
import { awayFor, darkness, hourMarks, skyStops, trailsOf, type AwayDigest, type AwayEnd, type AwayStory } from '@shared/away'
import { accentVars, cn } from '@/lib/util'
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

const END_WORD: Record<AwayEnd, string> = { done: 'finished', part: 'finished in part', waiting: 'needs you', broke: 'did not finish', running: 'still running' }
const KEY: [AwayEnd, string][] = [['done', 'Finished'], ['part', 'In part'], ['waiting', 'Needs you'], ['broke', 'Did not finish'], ['running', 'Still running']]

/** One chat to look at first: it needs the person, or it did not finish. */
export interface AwayChip {
  id: string
  title: string
  end: 'waiting' | 'broke'
}
/** More chips than this would be a list of their own. */
const CHIPS = 8

/**
 * The night as a line. Each chat is one row across the hours, each account that worked on it a trail in its colour,
 * and the end of the row says how it stands. A row leads to its story below. On a low window (away.css) a chat's name
 * stands beside its trails, so the whole night takes one line each and what needs the person is not pushed out of sight.
 */
export function Night({ digest, title, note, corner, ends, chips, sweep, onRow, onChip }: { digest: AwayDigest; title: string; note: string; corner?: ReactNode; ends: Map<string, AwayEnd>; chips: AwayChip[]; sweep: boolean; onRow(s: AwayStory): void; onChip(id: string): void }) {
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
  const shown = new Set(rows.map(({ s }) => ends.get(s.chatId) || 'done'))
  const accounts = digest.workers.filter((w) => rows.some(({ trails }) => trails.some((t) => t.base === w.id)))
  const first = chips.slice(0, chips.length > CHIPS ? CHIPS - 1 : CHIPS)
  return (
    <section className="away-sky rounded-[20px]" data-rows={rows.length > 0} aria-label="The time you were away">
      <Sky from={from} to={to} />
      <div className="flex items-start gap-4 px-[clamp(18px,3.4cqw,36px)] pt-[clamp(20px,3.2cqw,34px)]">
        <div className="min-w-0 flex-1">
          <h1 className="away-title max-w-[27ch] text-[clamp(25px,3.7cqw,40px)] leading-[1.08] font-semibold tracking-[-0.032em] text-balance">{title}</h1>
          <p className="away-note mt-3 text-[13.5px] text-white/80"><Timed>{note}</Timed></p>
        </div>
        {corner}
      </div>
      {first.length > 0 && (
        <ul aria-label="Look at these first" className="away-chips flex flex-wrap gap-1.5 px-[clamp(18px,3.4cqw,36px)] pt-4">
          {first.map((c) => (
            <li key={c.id} className="min-w-0">
              <button type="button" className="away-chip" data-away-chip={c.end} onClick={() => onChip(c.id)} title={`${c.title}: ${END_WORD[c.end]}`} aria-label={`${c.title}, ${END_WORD[c.end]}`}>
                <span aria-hidden className="away-mark" data-end={c.end} />
                <span className="truncate">{c.title}</span>
              </button>
            </li>
          ))}
          {chips.length > first.length && (
            <li>
              <button type="button" className="away-chip" onClick={() => onChip(chips[first.length].id)}>{chips.length - first.length} more</button>
            </li>
          )}
        </ul>
      )}
      <div className="away-chart relative px-[clamp(18px,3.4cqw,36px)] pt-8 pb-4">
        <div className="relative">
          <div aria-hidden className="away-axis absolute inset-x-0 -top-3 bottom-0">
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
              const place: Record<string, string> = a > 0.66 ? { '--after': pct(1 - b), '--side': 'flex-end' } : { '--before': pct(a) }
              const by = trails.map((t) => digest.names[t.base]?.name || 'A teammate').join(', ')
              return (
                <li key={s.chatId}>
                  <button
                    type="button"
                    className="away-row"
                    data-away-row={end}
                    onClick={() => onRow(s)}
                    title={`${s.title}: ${END_WORD[end]}\n${clock(s.runs[0].from)} to ${end === 'running' && s.state === 'running' ? (digest.absence ? 'when you came back' : 'now') : clock(s.at)}, ${awayFor(s.worked)} of work\n${by}`}
                    aria-label={`${s.title}, ${END_WORD[end]}. Worked on from ${clock(s.runs[0].from)}, ${awayFor(s.worked)} in all.`}
                  >
                    <span className="away-label" style={place as CSSProperties}>
                      <span className="truncate text-[12px] leading-4 font-medium text-white/90">{s.title}</span>
                    </span>
                    <span className="away-tracks">
                      {trails.map((t, n) => (
                        <span key={t.base} className="away-track" style={accentVars(digest.names[t.base]?.accent)}>
                          {t.parts.map((p) => (
                            <span key={p.a} className="away-trail" style={{ left: pct(p.a), width: pct(p.b - p.a) }} />
                          ))}
                          {n === last && <span className="away-mark away-end" data-end={end} style={{ left: pct(Math.max(b, 0.005)) }} />}
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {!rows.length && <div aria-hidden className="h-px bg-white/25" />}
          <div className={cn('away-hours tabular relative h-4 text-[11.5px] text-white/75', rows.length ? 'mt-5' : 'mt-3')} aria-hidden>
            <span className="absolute left-0">{days ? new Date(from).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(from)}</span>
            {marks.filter((m) => (m - from) / (to - from) > 0.09 && (m - from) / (to - from) < 0.91).map((m) => (
              <span key={m} className="absolute -translate-x-1/2 max-[1000px]:nth-[2n]:hidden" style={{ left: pct((m - from) / (to - from)) }}>
                {days ? new Date(m).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(m)}
              </span>
            ))}
            <span className="absolute right-0">{digest.absence ? (days ? new Date(to).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : clock(to)) : 'now'}</span>
          </div>
        </div>
        {more > 0 && <p className="mt-2 text-[12px] text-white/75">and {more} more {more === 1 ? 'chat' : 'chats'} below</p>}
        {/* Only the marks and colours that are on screen: a key to anything else is one more thing to read. */}
        {rows.length > 0 && (
          <div className="away-key mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/10 pt-3 text-[11.5px] text-white/75" data-away-key>
            {KEY.filter(([end]) => shown.has(end)).map(([end, word]) => (
              <span key={end} className="flex items-center gap-2"><span aria-hidden className="away-mark" data-end={end} />{word}</span>
            ))}
            <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 max-[1000px]:ml-0">
              {accounts.map((w) => (
                <span key={w.id} className="flex items-center gap-1.5" style={accentVars(digest.names[w.id]?.accent)}><span aria-hidden className="away-dot" />{w.name}</span>
              ))}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
