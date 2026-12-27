// "What's going wrong?": the person says what is bad in their own words, Ensemble looks into it, says in plain words
// what it found (it may say the cause is not in Cortex), and shows the notes behind it as tumor cards, most likely first.
import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { CortexGraphNode, CortexTumor } from '@shared/cortex-types'
import { TumorCard } from './TumorCard'
import { DIAGNOSE_STEPS, useDiagnose } from './useDiagnose'
import { fractionOf } from '../resort/useResort'
import { lookedText, openTumors, orderTumors } from './model'

// Two about the notes themselves, two about what agents do: either can be the symptom.
const EXAMPLES = ['Two notes say different things about pricing', 'The same checklist exists in two places', 'My agents keep using an old price', 'My models make bad animations']

const ago = (ms: number): string => {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

interface Props {
  /** The words the person already said (from the store: another part of Cortex can open the panel with them). */
  symptom: string
  nodes: CortexGraphNode[]
  /** How many days of chats to look through. */
  days: number
  /** Open tumors changed: the brain marks them. */
  onTumors(list: CortexTumor[]): void
  /** A card was selected: the brain shows its note. */
  onSelect(path: string): void
  onClose(): void
}

export function DiagnosePanel({ symptom, nodes, days, onTumors, onSelect, onClose }: Props) {
  const d = useDiagnose(onTumors)
  const [words, setWords] = useState(symptom)
  const [selected, setSelected] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const autoLooked = useRef('')
  const titles = useMemo(() => new Map(nodes.map((n) => [n.id, n.title])), [nodes])
  const titleOf = (p: string): string => titles.get(p) ?? ''

  useEffect(() => {
    if (d.phase === 'idle') box.current?.focus()
    else root.current?.focus()
  }, [d.phase])

  // Opened from somewhere else with the person's words: look into it straight away.
  useEffect(() => {
    const s = symptom.trim()
    if (!s || d.phase === 'loading' || d.phase === 'running' || autoLooked.current === s) return
    autoLooked.current = s
    setWords(s)
    void d.look(s, days)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symptom, d.phase === 'loading'])

  const ordered = useMemo(() => orderTumors(d.tumors), [d.tumors])
  const open = openTumors(d.tumors)

  // The most likely suspect is shown first on the brain.
  useEffect(() => {
    if (d.phase !== 'done') return
    const first = orderTumors(d.tumors).find((t) => t.state === 'open')
    setSelected((s) => (s && d.tumors.some((t) => t.id === s) ? s : first?.id ?? null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.phase, d.diagnosis?.id])

  const picked = d.tumors.find((t) => t.id === selected)
  const pickedPath = picked?.path
  const lastSent = useRef('')
  useEffect(() => {
    if (pickedPath && lastSent.current !== `${selected}:${d.diagnosis?.id}`) {
      lastSent.current = `${selected}:${d.diagnosis?.id}`
      onSelect(pickedPath)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, pickedPath])

  function keys(e: React.KeyboardEvent): void {
    e.stopPropagation()
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault()
      onClose()
    }
  }

  const go = (): void => {
    if (words.trim()) void d.look(words, days)
  }
  const f = fractionOf(d.progress)
  const stepIndex = d.progress ? Math.max(0, DIAGNOSE_STEPS.findIndex((s) => s.phase === d.progress!.phase)) : 0
  const dg = d.diagnosis
  const verdictTone = !dg || dg.inCortex === 'no' || !open.length ? 'calm' : dg.inCortex === 'maybe' ? 'amber' : 'red'
  const verdictTag = !dg ? '' : dg.inCortex === 'no' ? 'Nothing found in your notes' : !open.length ? 'All handled' : dg.inCortex === 'maybe' ? 'Possibly in your notes' : 'Found in your notes'

  return (
    <aside ref={root} className="cp-panel" tabIndex={-1} role="complementary" aria-label="What is going wrong" onKeyDown={keys}>
      <div className="cp-head">
        <h2>
          What’s going wrong?
          <span className="cp-sub">Say what is bad. Ensemble looks for the notes behind it.</span>
        </h2>
        <button className="cp-icon" onClick={onClose} aria-label="Close"><X /></button>
      </div>

      <div className="cp-body">
        {(d.phase === 'idle' || d.phase === 'error' || d.phase === 'loading') && (
          <section className="cp-sec">
            <div className="cp-ask">
              <textarea
                ref={box}
                value={words}
                placeholder="For example: two checklists say different things"
                aria-label="What is going wrong, in your own words"
                disabled={d.phase === 'loading'}
                onChange={(e) => setWords(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    go()
                  }
                }}
              />
              <div className="cp-btns">
                <button className="cp-btn primary" disabled={!words.trim() || d.phase === 'loading'} onClick={go}>Look into it</button>
                <span className="cp-hint" style={{ alignSelf: 'center' }}>Enter to start, Shift+Enter for a new line</span>
              </div>
              {!words.trim() && (
                <div className="cp-eg" aria-label="Examples">
                  {EXAMPLES.map((x) => <button key={x} onClick={() => { setWords(x); box.current?.focus() }}>{x}</button>)}
                </div>
              )}
              {d.phase === 'error' && <div className="cp-note bad" role="alert"><span>{d.error}</span></div>}
              <p className="cp-hint" style={{ margin: 0 }}>Ensemble reads your recent chats and your notes, on this computer. An AI model you already use may help weigh what it finds. Nothing in your notes changes unless you say so.</p>
            </div>
          </section>
        )}

        {d.phase === 'running' && (
          <section className="cp-sec">
            <p className="cp-p">“{words.trim()}”</p>
            <div className="cp-progress" role="status" aria-live="polite">
              <div className="track"><b className={f === null ? 'cp-indet' : ''} style={f === null ? undefined : { width: `${Math.max(6, Math.round(f * 100))}%` }} /></div>
              <ul className="cp-steps">
                {DIAGNOSE_STEPS.map((s, i) => (
                  <li key={s.phase} data-s={i < stepIndex ? 'done' : i === stepIndex ? 'doing' : 'todo'}><i />{s.label}{i === stepIndex && d.progress?.message ? `: ${d.progress.message}` : ''}</li>
                ))}
              </ul>
              <div><button className="cp-btn ghost sm" onClick={d.stop}>Stop looking</button></div>
            </div>
          </section>
        )}

        {d.phase === 'done' && dg && (
          <>
            <section className="cp-sec">
              <div className="cp-h">You said <span className="cp-grow" /><em>{ago(dg.at)}</em></div>
              <p className="cp-p" style={{ color: 'var(--cg-ink-2)' }}>“{dg.symptom}”</p>
              <div style={{ marginTop: 8 }}><button className="cp-btn sm" onClick={() => { setWords(''); d.again() }}>Ask about something else</button></div>
            </section>

            <section className="cp-sec">
              <div className={`cp-verdict ${verdictTone}`}>
                <div className="tag">{verdictTag}</div>
                <p>{dg.verdict}</p>
                <div className="looked">{lookedText(dg.looked)}</div>
              </div>
            </section>

            {ordered.length > 0 && (
              <section className="cp-sec">
                <h3 className="cp-h">Suspect notes <em>{open.length ? `${open.length} open` : 'all handled'}</em></h3>
                {ordered.map((t) => (
                  <TumorCard
                    key={t.id}
                    tumor={t}
                    selected={selected === t.id}
                    onSelect={() => (selected === t.id ? onSelect(t.path) : setSelected(t.id))}
                    act={d.act}
                    titleOf={titleOf}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
