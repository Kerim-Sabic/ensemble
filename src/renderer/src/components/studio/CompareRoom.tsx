import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Eye, Film, Headphones, Pause, Play, Shuffle } from 'lucide-react'
import { RevisionCheck } from './RevisionCheck'
import { ExampleKeeper } from './ExampleKeeper'
import { ExampleLibrary } from './ExampleLibrary'
import { wonOn, type CreativeExample } from './examples'
import { VIDEO_EXT } from '@shared/tools'
import { filmCriteria } from '@shared/film-scan'
import { api, baseName, cn } from '@/lib/util'
import { Button, IconButton } from '../ui'
import { claim, releaseMedia } from '../Media'
import { timecode } from './review'
import { CRITERIA, canReveal, choose, clampTo, compareKey, judge, pathOf, readComparisons, reveal, saveComparison, startComparison, tally, verdictLine, type Comparison, type Side, type Verdict } from './compare'

const load = (chatId: string): Comparison[] => {
  try {
    return readComparisons(localStorage.getItem(compareKey(chatId)))
  } catch {
    return []
  }
}

/**
 * Two local cuts, judged blind: a hidden coin makes them A and B, both play from the same moment, only
 * the one you listen to makes sound, and the names come out once you have said which is better. Kept for
 * this chat in this window; the files are only read.
 */
export function CompareRoom({ chatId, onContinue }: { chatId: string; onContinue(path: string): void }) {
  const [saved, setSaved] = useState<Comparison[]>(() => load(chatId))
  const [current, setCurrent] = useState<Comparison | null>(null)
  const [picks, setPicks] = useState<[string | null, string | null]>([null, null])
  const [warning, warn] = useState('')

  function persist(c: Comparison): void {
    const next = saveComparison(load(chatId), c)
    setSaved(next)
    try {
      localStorage.setItem(compareKey(chatId), JSON.stringify(next))
    } catch {
      warn('This window’s storage is full: the comparison is not kept.')
    }
  }
  function keep(c: Comparison): void {
    setCurrent(c)
    persist(c)
  }
  // Every judgement is applied to the latest record, so a quick click and a reason typed right after both count.
  function apply(f: (c: Comparison) => Comparison): void {
    setCurrent((prev) => {
      if (!prev) return prev
      const next = f(prev)
      if (next !== prev) queueMicrotask(() => persist(next))
      return next
    })
  }
  async function pick(slot: 0 | 1): Promise<void> {
    try {
      const files = await api.pickFiles()
      if (!files.length) return
      if (files.length !== 1 || !VIDEO_EXT.test(files[0].path)) return warn('Choose one video for each cut. Try an MP4 or WebM file.')
      const other = picks[slot === 0 ? 1 : 0]
      if (other && other.toLowerCase() === files[0].path.toLowerCase()) return warn('Pick two different files to compare.')
      warn('')
      setPicks((p) => (slot === 0 ? [files[0].path, p[1]] : [p[0], files[0].path]))
    } catch {
      warn('Could not open the file picker. Try again.')
    }
  }
  function start(): void {
    const [x, y] = picks
    if (!x || !y) return
    keep(startComparison(x, y, Math.random() < 0.5, Date.now(), `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`))
  }

  if (current) return <Judging chatId={chatId} key={current.id} c={current} apply={apply} onContinue={onContinue} onNew={() => { setCurrent(null); setPicks([null, null]) }} />

  return (
    <div className="overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-[560px]">
        <h3 className="text-lg font-semibold">Compare two cuts, blind</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
          Pick two local videos. Studio assigns A and B at random and plays them in sync. Switch sound with 1 and 2. Choose a favorite before revealing the names.
        </p>
        <div className="mt-5 grid gap-2 min-[700px]:grid-cols-2">
          {([0, 1] as const).map((slot) => (
            <div key={slot} className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3">
              <Film className="size-5 shrink-0 text-ink-3" strokeWidth={1.6} />
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-ink-3">{slot === 0 ? 'First cut' : 'Second cut'}</span>
                <span className="block truncate text-[13px] font-medium" title={picks[slot] || undefined}>
                  {picks[slot] ? baseName(picks[slot] as string) : 'None chosen'}
                </span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => void pick(slot)}>
                {picks[slot] ? 'Change' : 'Choose…'}
              </Button>
            </div>
          ))}
        </div>
        {warning && (
          <p role="alert" className="mt-2 text-sm text-warn">
            {warning}
          </p>
        )}
        <Button variant="primary" className="mt-4" disabled={!picks[0] || !picks[1]} onClick={start}>
          <Shuffle className="size-4" /> Start blind comparison
        </Button>
        {saved.length > 0 && (
          <div className="mt-7 border-t border-line pt-4">
            <h4 className="mb-2 text-xs font-semibold text-ink-2">Comparisons in this chat</h4>
            {saved.map((c) => {
              const t = tally(c)
              return (
                <button key={c.id} onClick={() => setCurrent(c)} className="flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left text-[13px] hover:bg-active">
                  <Eye className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">{c.revealed ? `${baseName(c.a)} vs ${baseName(c.b)}` : 'Blind comparison, names hidden'}</span>
                  <span className="shrink-0 text-xs text-ink-2">
                    {c.revealed && c.preferred ? `Preferred ${baseName(pathOf(c, c.preferred))}` : c.preferred ? `Chose ${c.preferred} · not revealed` : `${t.A + t.B + t.same} of ${CRITERIA.length} judged`}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <ExampleLibrary chatId={chatId} />
      </div>
    </div>
  )
}

function Judging({ chatId, c, apply, onContinue, onNew }: { chatId: string; c: Comparison; apply(f: (c: Comparison) => Comparison): void; onContinue(path: string): void; onNew(): void }) {
  const vids = { A: useRef<HTMLVideoElement>(null), B: useRef<HTMLVideoElement>(null) }
  const [dur, setDur] = useState<Record<Side, number>>({ A: 0, B: 0 })
  const [failed, setFailed] = useState<Record<Side, boolean>>({ A: false, B: false })
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [listen, setListen] = useState<Side>('A')
  // An example in use that the choice made here is to replace, picked from the examples offered below.
  const [replacing, setReplacing] = useState<CreativeExample | null>(null)
  const quiet = useRef(false)
  const length = Math.max(dur.A, dur.B)
  // The longer cut owns the timeline even if the listener chose the shorter one.
  const clock: Side = dur.A >= dur.B ? 'A' : 'B'
  const ready = dur.A > 0 && dur.B > 0 && !failed.A && !failed.B
  const el = (s: Side): HTMLVideoElement | null => vids[s].current
  const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')

  // Only the cut you listen to has sound: the other is always muted, so the two never overlap.
  useEffect(() => {
    const a = el('A')
    const b = el('B')
    if (a) a.muted = listen !== 'A'
    if (b) b.muted = listen !== 'B'
  }, [listen])
  useEffect(() => {
    const a = el('A')
    const b = el('B')
    return () => {
      if (a) releaseMedia(a)
      if (b) releaseMedia(b)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function seek(to: number): void {
    for (const s of ['A', 'B'] as const) {
      const v = el(s)
      if (v) v.currentTime = clampTo(to, dur[s])
    }
    setT(clampTo(to, length))
  }
  function pauseBoth(): void {
    quiet.current = true
    el('A')?.pause()
    el('B')?.pause()
    quiet.current = false
    setPlaying(false)
  }
  function playBoth(): void {
    if (!ready) return
    const lead = el(clock)
    if (!lead) return
    // Start both from the same moment; the cut that is shorter waits at its end.
    seek(lead.ended || lead.currentTime >= length - 0.05 ? 0 : lead.currentTime)
    claim(lead)
    for (const s of ['A', 'B'] as const) {
      const v = el(s)
      if (v && v.currentTime < dur[s] - 0.02) void v.play().catch(() => pauseBoth())
    }
    setPlaying(true)
  }
  function toggle(): void {
    if (playing) pauseBoth()
    else playBoth()
  }

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      const k = e.key.toLowerCase()
      if (k === '1' || k === 'a') {
        e.preventDefault()
        setListen('A')
      } else if (k === '2' || k === 'b') {
        e.preventDefault()
        setListen('B')
      } else if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const names = (s: Side): string => (c.revealed ? baseName(pathOf(c, s)) : `Cut ${s}`)
  const done = tally(c)
  const judged = done.A + done.B + done.same

  return (
    <div className="grid min-h-0 overflow-y-auto min-[840px]:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col bg-surface-2">
        <div className="grid grid-cols-2 gap-1 bg-black p-1" style={{ height: 'clamp(170px, min(44vh, 30vw), 400px)' }}>
          {(['A', 'B'] as const).map((s) => (
            <button
              key={s}
              aria-pressed={listen === s}
              aria-label={`Listen to ${names(s)}`}
              onClick={() => setListen(s)}
              className={cn('relative min-w-0 overflow-hidden rounded-md outline-none', listen === s ? 'ring-2 ring-[var(--link)]' : 'opacity-80 hover:opacity-100')}
            >
              <video
                ref={vids[s]}
                className="absolute inset-0 size-full object-contain"
                aria-label={names(s)}
                playsInline
                preload="auto"
                muted={listen !== s}
                src={api.fileUrl(pathOf(c, s))}
                onError={() => setFailed((f) => ({ ...f, [s]: true }))}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget
                  if (!Number.isFinite(v.duration) || !v.duration) setFailed((f) => ({ ...f, [s]: true }))
                  else setDur((d) => ({ ...d, [s]: v.duration }))
                }}
                onTimeUpdate={(e) => {
                  if (s !== clock) return
                  const now = e.currentTarget.currentTime
                  setT(now)
                  // Keep the other cut on the same moment while both play.
                  const o = el(other(s))
                  if (o && !o.paused && Math.abs(o.currentTime - now) > 0.15 && now < dur[other(s)]) o.currentTime = now
                }}
                onPause={(e) => {
                  // Paused from outside (another sound started): both stop, so they stay together.
                  if (!quiet.current && !e.currentTarget.ended) pauseBoth()
                }}
                onEnded={() => {
                  const o = el(other(s))
                  if (!o || o.paused || o.ended) setPlaying(false)
                }}
              />
              <span className={cn('absolute top-2 left-2 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold', listen === s ? 'bg-[var(--link)] text-white' : 'bg-black/60 text-white/85')}>
                {listen === s && <Headphones className="size-3" />} {s}
              </span>
              {failed[s] && <span className="absolute inset-0 grid place-items-center bg-black px-6 text-center text-xs text-white">This cut can’t play here. Try an MP4 or WebM file.</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-3 text-xs text-ink-2">
          <IconButton label={playing ? 'Pause both' : 'Play both'} disabled={!ready} onClick={toggle}>
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          </IconButton>
          <span className="font-mono tabular-nums text-ink">
            {timecode(t)} <span className="text-ink-3">/ {timecode(length)}</span>
          </span>
          <span className="ml-auto flex items-center gap-1" role="group" aria-label="Listen to">
            <Headphones className="size-3.5 text-ink-3" />
            {(['A', 'B'] as const).map((s) => (
              <button key={s} aria-pressed={listen === s} onClick={() => setListen(s)} className={cn('h-7 rounded-md px-2.5 font-semibold', listen === s ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover')}>
                {s}
              </button>
            ))}
            <span className="ml-1 text-ink-3">1 / 2 to switch</span>
          </span>
        </div>
        <div className="mx-5 mb-2">
          <input aria-label="Seek both cuts" aria-valuetext={timecode(t)} className="w-full cursor-pointer accent-[var(--link)]" type="range" min={0} max={length || 1} step="0.01" disabled={!ready} value={t} onChange={(e) => {
            const at = e.currentTarget.valueAsNumber
            seek(at)
            // A cut that already finished needs an explicit restart after seeking back.
            if (playing) for (const s of ['A', 'B'] as const) {
              const v = el(s)
              if (v?.paused && at < dur[s] - 0.02) void v.play().catch(() => pauseBoth())
            }
          }} />
        </div>
        {ready && Math.abs(dur.A - dur.B) > 0.25 && <p className="mx-5 mb-4 text-xs text-ink-3">The cuts differ in length ({timecode(dur.A)} and {timecode(dur.B)}). The shorter one waits at its end.</p>}
        {c.revealed && c.preferred && (
          <>
            <RevisionCheck
              chatId={chatId}
              chosen={pathOf(c, c.preferred)}
              other={pathOf(c, c.preferred === 'A' ? 'B' : 'A')}
              reason={c.reasons}
              criteria={wonOn(c.criteria, c.preferred)}
              comparisonId={c.id}
              onReplace={setReplacing}
            />
            <ExampleKeeper chatId={chatId} c={c} at={t} dur={dur} replacing={replacing} onReplacing={setReplacing} />
          </>
        )}
      </div>
      <section aria-label="Judge the cuts" className="flex min-w-0 flex-col border-line bg-raised min-[840px]:max-h-[calc(86vh-68px)] min-[840px]:border-l">
        <div className="flex items-center justify-between px-4 pt-4">
            <h3 className="text-[13px] font-semibold">Compare the cuts</h3>
          <span className="text-xs text-ink-3">{judged} of {CRITERIA.length}</span>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pt-2 pb-3">
          {CRITERIA.map((k) => (
            <div key={k} className="flex items-center gap-2 border-t border-line py-2 first:border-t-0">
              <span className="min-w-0 flex-1 text-[13px]">{filmCriteria[k]}</span>
              <span role="group" aria-label={filmCriteria[k]} className="flex shrink-0 overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--line-2)]">
                {(['A', 'same', 'B'] as Verdict[]).map((v) => (
                  <button
                    key={v}
                    disabled={c.revealed}
                    aria-pressed={c.criteria[k] === v}
                    onClick={() => apply((x) => judge(x, k, x.criteria[k] === v ? null : v))}
                    className={cn('h-7 px-2.5 text-xs', v === 'same' ? 'min-w-[44px]' : 'min-w-[30px] font-semibold', c.criteria[k] === v ? 'bg-ink text-inverse' : 'text-ink-2 hover:bg-hover disabled:hover:bg-transparent')}
                  >
                    {v === 'same' ? 'Same' : v}
                  </button>
                ))}
              </span>
            </div>
          ))}
          <div className="mt-2 border-t border-line pt-3">
            <div className="mb-1.5 text-[13px] font-medium">Which cut is better overall?</div>
            <div role="group" aria-label="Better overall" className="grid grid-cols-2 gap-1.5">
              {(['A', 'B'] as const).map((s) => (
                <button key={s} disabled={c.revealed} aria-pressed={c.preferred === s} onClick={() => apply((x) => choose(x, s))} className={cn('h-9 rounded-lg text-[13px] font-semibold', c.preferred === s ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover')}>
                  {s}
                </button>
              ))}
            </div>
            <textarea
              aria-label="Why"
              placeholder="Why? What made it better?"
              rows={3}
              maxLength={2000}
              value={c.reasons}
              readOnly={c.revealed}
              onChange={(e) => {
                const reasons = e.target.value
                apply((x) => (x.revealed ? x : { ...x, reasons }))
              }}
              className="mt-2 block w-full resize-none rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px] outline-none focus:border-ink-3"
            />
          </div>
        </div>
        <div className="border-t border-line p-4">
          {c.revealed ? (
            <>
              <p className="mb-2 max-h-16 overflow-y-auto text-xs leading-relaxed text-ink-2 [overflow-wrap:anywhere]" role="status">
                {verdictLine(c, baseName)}
              </p>
              <div className="mb-3 text-xs text-ink-2">
                <p className="truncate" title={c.a}>A · {baseName(c.a)}</p>
                <p className="truncate" title={c.b}>B · {baseName(c.b)}</p>
              </div>
              <Button variant="primary" className="w-full" onClick={() => c.preferred && onContinue(pathOf(c, c.preferred))}>
                Continue reviewing {c.preferred} <ArrowUpRight className="size-4" />
              </Button>
              <Button variant="ghost" className="mt-1.5 w-full" onClick={onNew}>
                New comparison
              </Button>
            </>
          ) : (
            <>
              <p className="mb-2 text-xs leading-relaxed text-ink-2">{canReveal(c) ? 'Revealing the names locks your ratings and notes.' : 'Choose the better cut to see which file is which.'}</p>
              <Button variant="primary" className="w-full" disabled={!canReveal(c)} onClick={() => { pauseBoth(); apply(reveal) }}>
                <Eye className="size-4" /> Reveal names
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
