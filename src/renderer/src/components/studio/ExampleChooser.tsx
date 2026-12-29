import { useEffect, useId, useRef, useState } from 'react'
import { filmCriteria } from '@shared/film-scan'
import { Button } from '../ui'
import { ExamplePair } from './ExamplePair'
import { ACTIVE_MAX, draftWords, editHolds, editOf, inUse, pairLine, recall, reject, retire, selection, whyShown, type Changed, type CreativeExample, type DraftEdit, type ExampleStore, type Refused, type Ticks } from './examples'
import { useExamples } from './useExamples'

const criterion = (k: string): string => (filmCriteria as Record<string, string>)[k] ?? k

export interface ExampleChooserProps {
  chatId: string
  /** The names of the files being edited now. */
  names: readonly string[]
  /** What the editor wrote about this edit. */
  text: string
  /** The criteria the preferred cut won, when the edit comes from a blind comparison. */
  criteria?: readonly string[]
  /** The comparison under way: what was kept from it is not offered back to it. */
  comparisonId?: string
  /** The words to add to the draft, as the person left them, and the examples they came from. */
  onBlock(text: string, ids: string[]): void
  /** The person wants the choice made now to take this example's place. */
  onReplace?(example: CreativeExample): void
}

/**
 * The project's examples that bear on the edit under way, for the person to add to their draft or not.
 * None is added unless ticked, the words that would be added are shown and can be edited first, and the
 * files are never attached. Shows nothing while examples are off for the project or none is in use.
 */
export function ExampleChooser({ chatId, names, text, criteria, comparisonId, onBlock, onReplace }: ExampleChooserProps) {
  const ex = useExamples(chatId)
  const uid = useId()
  const cid = comparisonId ?? ''
  // Ticks and edits carry the project and comparison they were made in, so none outlives either.
  const [ticks, setTicks] = useState<Ticks>({ project: '', comparisonId: '', ids: [] })
  const [edit, setEdit] = useState<DraftEdit | null>(null)
  const [all, setAll] = useState(false)
  const [watching, setWatching] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')

  const statusLine = useRef<HTMLParagraphElement>(null)

  const offered = inUse(ex.store, comparisonId)
  // The ticked examples still in use, now: one replaced, retired or rejected anywhere drops out here.
  const now = selection(ex.store, ticks, cid)
  const chosen = now.ids
  const block = now.block
  // Kept on screen while it still offers to undo what was just done, even when nothing is left in use.
  const hidden = !!ex.blocked || !ex.store.on || (!offered.length && !said)
  // Only ticked examples go in, and an edit only while it still holds for exactly them and their words.
  const words = hidden ? '' : draftWords(now, edit)
  const key = words.trim() ? JSON.stringify(chosen) : ''

  // The parent always holds what would go into the draft now, and nothing while this is hidden.
  const tell = useRef(onBlock)
  useEffect(() => {
    tell.current = onBlock
  })
  useEffect(() => {
    tell.current(words, key ? (JSON.parse(key) as string[]) : [])
  }, [words, key])
  // An edit that no longer holds is never shown again, even if what it was written over came back.
  const holds = editHolds(now, edit)
  useEffect(() => {
    if (edit && !holds) setEdit(null)
  }, [edit, holds])

  function tick(id: string, on: boolean): void {
    // Changing what is ticked writes the words again, so none of an unticked example is left in them.
    setEdit(null)
    setTicks((t) => {
      const mine = t.project === ex.project && t.comparisonId === cid ? t.ids.filter((x) => x !== id) : []
      return { project: ex.project, comparisonId: cid, ids: on ? [...mine, id] : mine }
    })
  }

  if (hidden) return null

  const ctx = { names, text, criteria, comparisonId }
  const everyone = recall(ex.store, ctx, ACTIVE_MAX, 0)
  const matches = recall(ex.store, ctx)
  // A ticked example stays in view, so what goes into the draft is always listed.
  const list = all ? everyone : [...matches, ...everyone.filter((r) => chosen.includes(r.example.id) && !matches.some((m) => m.example.id === r.example.id))]
  const changedText = holds && words !== block

  function settle(err: string, done: string): void {
    setError(err)
    setSaid(err ? '' : done)
    // The button pressed may be gone: the outcome takes the focus.
    requestAnimationFrame(() => statusLine.current?.focus())
  }
  function act(f: (s: ExampleStore) => Changed | Refused, id: string, done: string): void {
    const err = ex.run(f)
    if (!err) {
      if (chosen.includes(id)) tick(id, false)
      if (watching === id) setWatching(null)
    }
    settle(err, done)
  }
  function undo(): void {
    settle(ex.takeBack(), 'Undone.')
  }

  return (
    <section aria-labelledby={`${uid}-h`} className="mt-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id={`${uid}-h`} className="text-[13px] font-semibold text-ink">
          Examples from {ex.name}
        </h4>
        {(all || offered.length > list.length) && (
          <button type="button" aria-pressed={all} className="text-xs text-[var(--link)] hover:underline" onClick={() => setAll(!all)}>
            {all ? 'Show matches only' : `Show all ${offered.length}`}
          </button>
        )}
      </div>
      {!offered.length ? (
        <p className="mt-0.5 text-ink-3">No example of {ex.name} is in use now.</p>
      ) : list.length ? (
        <>
          <p className="mt-0.5 text-ink-3">Tick one to add it to your draft. Nothing is added unless you tick it.</p>
          <ul className="mt-1">
            {list.map((r) => {
              const e = r.example
              const id = `${uid}-${e.id}`
              return (
                <li key={e.id} className="border-t border-line py-2 first:border-t-0">
                  <div className="flex items-start gap-2">
                    <input
                      id={id}
                      type="checkbox"
                      className="mt-0.5 size-3.5 shrink-0 accent-[var(--link)]"
                      checked={chosen.includes(e.id)}
                      aria-describedby={`${id}-pair ${id}-why`}
                      onChange={(ev) => tick(e.id, ev.currentTarget.checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <label htmlFor={id} className="block text-[13px] leading-snug text-ink [overflow-wrap:anywhere]">
                        {e.lesson}
                      </label>
                      <span id={`${id}-pair`} className="block [overflow-wrap:anywhere]">
                        {pairLine(e)}
                      </span>
                      <span id={`${id}-why`} className="block text-ink-3">
                        {whyShown(r, criterion)}
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1 pl-5">
                    <Button size="sm" variant="ghost" aria-expanded={watching === e.id} onClick={() => setWatching(watching === e.id ? null : e.id)}>
                      {watching === e.id ? 'Hide the pair' : 'Watch the pair'}
                    </Button>
                    {onReplace && (
                      <Button size="sm" variant="ghost" title="Keep the choice you made now in its place" onClick={() => onReplace(e)}>
                        Replace with this choice
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" title="It was right, but it no longer applies" onClick={() => act((s) => retire(s, e.id, Date.now()), e.id, 'Example retired. It won’t be offered again.')}>
                      Retire
                    </Button>
                    <Button size="sm" variant="ghost" title="The lesson was wrong" onClick={() => act((s) => reject(s, e.id, Date.now()), e.id, 'Example rejected. It won’t be offered again.')}>
                      Reject
                    </Button>
                  </div>
                  {watching === e.id && <ExamplePair example={e} />}
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <p className="mt-0.5 text-ink-3">No example kept for {ex.name} matches this edit.</p>
      )}
      {chosen.length > 0 && (
        <div className="mt-2">
          <label htmlFor={`${uid}-words`} className="mb-1 block font-medium text-ink">
            Added to your draft
          </label>
          <textarea
            id={`${uid}-words`}
            rows={Math.min(8, Math.max(3, words.split('\n').length + 1))}
            maxLength={4000}
            value={words}
            onChange={(e) => setEdit(editOf(e.target.value, now))}
            aria-describedby={`${uid}-privacy`}
            className="block w-full resize-y rounded-lg border border-line bg-surface px-2 py-1.5 text-[12.5px] leading-relaxed text-ink outline-none focus:border-ink-3"
          />
          {changedText && (
            <p className="mt-1">
              Edited. Ticking or unticking an example writes this text again.{' '}
              <button type="button" className="text-[var(--link)] hover:underline" onClick={() => setEdit(null)}>
                Undo my edits
              </button>
            </p>
          )}
          <p id={`${uid}-privacy`} className="mt-1 text-ink-3">
            Only these words are added to your draft. The files stay on this computer and are not attached. Nothing is sent until you send the message.
          </p>
        </div>
      )}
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
    </section>
  )
}
