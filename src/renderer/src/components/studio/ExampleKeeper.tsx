import { useEffect, useId, useRef, useState } from 'react'
import { BookmarkPlus, Crosshair, X } from 'lucide-react'
import { filmCriteria } from '@shared/film-scan'
import { baseName } from '@/lib/util'
import { Button, Toggle } from '../ui'
import { pathOf, type Comparison, type Side } from './compare'
import { LESSON_MAX, keep, momentAround, turnOn, wonOn, type CreativeExample, type ExampleDraft } from './examples'
import { timecode } from './review'
import { useExamples } from './useExamples'

type Span = { start: string; end: string }
const shown = (x: number): string => String(Math.round(x * 100) / 100)
const spanOf = (m: { start: number; end: number }): Span => ({ start: shown(m.start), end: shown(m.end) })
const num = (s: string): number => (s.trim() ? Number(s) : Number.NaN)
const newId = (): string => 'ex-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
const criterion = (k: string): string => (filmCriteria as Record<string, string>)[k] ?? k

/**
 * After the names are revealed: keep this choice as an example of the project, as a pair of moments (the
 * one preferred and the one it beat) with the reason in the editor's words. Examples are off until the
 * person turns them on for the project, and every change can be undone.
 */
export function ExampleKeeper({ chatId, c, at, dur, replacing, onReplacing }: {
  chatId: string
  c: Comparison
  /** Where the playhead is, on the timeline both cuts share. */
  at: number
  dur: Record<Side, number>
  /** An example in use that the choice made now is to replace. */
  replacing: CreativeExample | null
  onReplacing(e: CreativeExample | null): void
}) {
  const ex = useExamples(chatId)
  const uid = useId()
  const lessonBox = useRef<HTMLTextAreaElement>(null)
  const statusLine = useRef<HTMLParagraphElement>(null)
  const win: Side = c.preferred === 'B' ? 'B' : 'A'
  const lose: Side = win === 'A' ? 'B' : 'A'
  const [open, setOpen] = useState(false)
  const [lesson, setLesson] = useState(() => c.reasons.trim().slice(0, LESSON_MAX))
  const [won, setWon] = useState<Span>({ start: '', end: '' })
  const [lost, setLost] = useState<Span>({ start: '', end: '' })
  const [same, setSame] = useState(true)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')

  function aroundPlayhead(): void {
    setWon(spanOf(momentAround(at, dur[win])))
    setLost(spanOf(momentAround(at, dur[lose])))
  }
  function begin(): void {
    if (!open) aroundPlayhead()
    setOpen(true)
    setError('')
  }

  // Asked from the examples above to replace one: open the form and go to the reason.
  useEffect(() => {
    if (!replacing) return
    begin()
    requestAnimationFrame(() => lessonBox.current?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replacing])

  if (ex.blocked) return <p className="mx-5 mb-4 text-xs text-ink-3">{ex.blocked}</p>

  function say(err: string, done: string): void {
    setError(err)
    setSaid(err ? '' : done)
    // The button pressed may be gone (the form closes once kept): the outcome takes the focus.
    if (!err) requestAnimationFrame(() => statusLine.current?.focus())
  }
  function on(): void {
    say(ex.run(turnOn), `Examples are on for ${ex.name}.`)
  }
  function save(): void {
    const w = { start: num(won.start), end: num(won.end) }
    const l = same ? w : { start: num(lost.start), end: num(lost.end) }
    const d: ExampleDraft = {
      lesson,
      won: { path: pathOf(c, win), side: win, ...w, ...(dur[win] > 0 ? { duration: dur[win] } : {}) },
      lost: { path: pathOf(c, lose), side: lose, ...l, ...(dur[lose] > 0 ? { duration: dur[lose] } : {}) },
      criteria: wonOn(c.criteria, win),
      from: { chatId, comparisonId: c.id },
      ...(replacing ? { replaces: replacing.id } : {}),
    }
    const err = ex.run((s) => keep(s, d, Date.now(), newId()))
    say(err, replacing ? `Kept for ${ex.name}, in place of the earlier example.` : `Kept as an example for ${ex.name}.`)
    if (err) return
    setOpen(false)
    onReplacing(null)
  }
  function undo(): void {
    say(ex.takeBack(), 'Undone.')
  }

  const status = (
    <>
      {error && (
        <p role="alert" className="mt-2 text-warn">
          {error}
        </p>
      )}
      <p ref={statusLine} role="status" tabIndex={-1} className="mt-1 outline-none">
        {said}
        {said && ex.last && (
          <>
            {' '}
            <button type="button" className="text-[var(--link)] hover:underline" onClick={undo}>
              Undo
            </button>
          </>
        )}
      </p>
    </>
  )
  const wins = wonOn(c.criteria, win)

  return (
    <section aria-labelledby={`${uid}-h`} className="mx-5 mb-4 rounded-xl border border-line bg-surface px-3 py-3 text-xs text-ink-2">
      {!ex.store.on ? (
        <>
          <h4 id={`${uid}-h`} className="text-[13px] font-semibold text-ink">
            Keep choices like this as examples for {ex.name}?
          </h4>
          <p className="mt-1 leading-relaxed">
            Studio can keep a choice: the moment you preferred, the moment it beat, and why. On a later edit in this project it offers the examples that fit, and you decide each time whether one goes into your draft. They stay on this computer and are never sent by themselves.
          </p>
          <Button size="sm" className="mt-2" onClick={on}>
            Turn on examples for {ex.name}
          </Button>
        </>
      ) : !open ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 id={`${uid}-h`} className="min-w-0 flex-1 text-[13px] font-medium text-ink">
            Keep this choice as an example for {ex.name}
          </h4>
          <Button size="sm" onClick={begin}>
            <BookmarkPlus className="size-3.5" /> Keep as an example…
          </Button>
        </div>
      ) : (
        <>
          <h4 id={`${uid}-h`} className="text-[13px] font-semibold text-ink">
            Keep this choice as an example for {ex.name}
          </h4>
          <p className="mt-0.5 text-ink-3">Mark the moment that made the difference in each cut.</p>
          <MomentFields id={`${uid}-won`} title={`Preferred · ${baseName(pathOf(c, win))}`} what="preferred moment" span={won} set={setWon} length={dur[win]} />
          <div className="mt-2 flex items-center gap-2">
            <Toggle checked={same} onChange={setSame} label="Same moment in both cuts" />
            <span aria-hidden>Same moment in both cuts</span>
          </div>
          <MomentFields id={`${uid}-lost`} title={`Over · ${baseName(pathOf(c, lose))}`} what="moment it beat" span={same ? won : lost} set={setLost} length={dur[lose]} disabled={same} />
          <Button size="sm" variant="ghost" className="mt-1.5" onClick={aroundPlayhead}>
            <Crosshair className="size-3.5" /> Set to the playhead ({timecode(at)})
          </Button>
          <label htmlFor={`${uid}-lesson`} className="mt-3 block font-medium text-ink">
            What should the team learn from this choice?
          </label>
          <textarea
            id={`${uid}-lesson`}
            ref={lessonBox}
            rows={2}
            maxLength={LESSON_MAX}
            value={lesson}
            placeholder="For example: keep the awkward pause, because the reaction is the joke."
            aria-describedby={`${uid}-count`}
            onChange={(e) => setLesson(e.target.value)}
            className="mt-1 block w-full resize-y rounded-lg border border-line bg-raised px-2 py-1.5 text-[12.5px] leading-relaxed text-ink outline-none focus:border-ink-3"
          />
          <p id={`${uid}-count`} className="mt-0.5 flex flex-wrap justify-between gap-2 text-ink-3">
            <span>{wins.length ? `Won on ${wins.map(criterion).join(', ')} while the names were hidden.` : 'No criterion was rated in its favor.'}</span>
            <span className="tabular-nums">
              {lesson.length} / {LESSON_MAX}
            </span>
          </p>
          {replacing && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-surface-2 px-2 py-1.5">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                Replaces: “{replacing.lesson}”
              </span>
              <button type="button" aria-label="Don’t replace that example" className="shrink-0 text-ink-3 hover:text-ink" onClick={() => onReplacing(null)}>
                <X className="size-3.5" />
              </button>
            </p>
          )}
          <div className="mt-2 flex gap-1.5">
            <Button size="sm" variant="primary" onClick={save}>
              {replacing ? 'Keep, replacing it' : 'Keep example'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(false)
                setError('')
                onReplacing(null)
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      )}
      {status}
    </section>
  )
}

function MomentFields({ id, title, what, span, set, length, disabled }: { id: string; title: string; what: string; span: Span; set(s: Span): void; length: number; disabled?: boolean }) {
  const s = Number(span.start)
  const e = Number(span.end)
  const ok = span.start.trim() && span.end.trim() && Number.isFinite(s) && Number.isFinite(e) && e > s
  return (
    <fieldset className="mt-2 min-w-0" disabled={disabled}>
      <legend className="flex w-full min-w-0 justify-between gap-2">
        <span className="min-w-0 truncate font-medium text-ink" title={title}>
          {title}
        </span>
        {length > 0 && <span className="shrink-0 text-ink-3">length {timecode(length)}</span>}
      </legend>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <label htmlFor={`${id}-start`}>Start</label>
        <input
          id={`${id}-start`}
          type="number"
          inputMode="decimal"
          min={0}
          max={length > 0 ? length : undefined}
          step={0.1}
          value={span.start}
          aria-label={`Start of the ${what}, in seconds`}
          onChange={(ev) => set({ ...span, start: ev.target.value })}
          className="h-7 w-20 rounded-md border border-line bg-raised px-1.5 tabular-nums text-ink outline-none focus:border-ink-3 disabled:opacity-60"
        />
        <label htmlFor={`${id}-end`}>End</label>
        <input
          id={`${id}-end`}
          type="number"
          inputMode="decimal"
          min={0}
          max={length > 0 ? length : undefined}
          step={0.1}
          value={span.end}
          aria-label={`End of the ${what}, in seconds`}
          onChange={(ev) => set({ ...span, end: ev.target.value })}
          className="h-7 w-20 rounded-md border border-line bg-raised px-1.5 tabular-nums text-ink outline-none focus:border-ink-3 disabled:opacity-60"
        />
        <span className="text-ink-3">seconds</span>
        {ok && <span className="font-mono tabular-nums text-ink-2">{timecode(s)}–{timecode(e)}</span>}
      </div>
    </fieldset>
  )
}
