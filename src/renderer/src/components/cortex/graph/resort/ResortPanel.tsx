// The Rewire result, in plain words, in the graph's right column. What changed on the brain (applied at once, notes untouched),
// then the one bold step on the notes: "Apply 23 strong links", with what will be added to which notes written out above the
// button, and an Undo right after. Then lobes, topics, every suggested link, orphans, possible duplicates and missing notes.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, X } from 'lucide-react'
import type { CortexGraphNode, CortexResortReport } from '@shared/cortex-types'
import { G } from '../graphApi'
import { acceptPlan, batchSentence, describeAccept, describeUndo, groupBySource, lobeName, openSuggestions, pairKey, percent, plural, resultSentences, strongSummary, titleOfPath, unassigned, undonePairs, type AcceptSummary, type LastBatch } from './model'

/** A suggested link at or above this is "strong": it can be added with one click. */
export const STRONG = 0.85
const LINKS_SHOWN = 6
const ROWS_SHOWN = 5
const NOTES_SHOWN = 10

const when = (ms: number): string => {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

type Pair = { source: string; target: string }

interface Props {
  report: CortexResortReport
  /** A look only: the result was not kept. */
  preview?: boolean
  /** The graph's notes as the engine sent them (for before and after). */
  nodes: CortexGraphNode[]
  /** Suggested links already added or dismissed. */
  resolved: ReadonlySet<string>
  /** The last links written, which Undo takes back. */
  batch: LastBatch | null
  onBatch(b: LastBatch | null): void
  onResolve(pairs: Pair[]): void
  /** Links that were written: the graph draws them as real links now. */
  onAccepted(pairs: Pair[]): void
  /** Links that were taken back out: they are suggestions again. */
  onUndone(pairs: Pair[]): void
  onClose(): void
  onShow(path: string): void
  onOpen(path: string): void
  onTopic(id: string): void
  onCreate(target: string, from: string[]): Promise<string | null>
  onAgain(): void
}

export function ResortPanel({ report, preview, nodes, resolved, batch, onBatch, onResolve, onAccepted, onUndone, onClose, onShow, onOpen, onTopic, onCreate, onAgain }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<AcceptSummary | null>(null)
  const [moreLinks, setMoreLinks] = useState(false)
  const [moreOrphans, setMoreOrphans] = useState(false)
  const [created, setCreated] = useState<Record<string, string | null>>({})

  useEffect(() => root.current?.focus(), [])

  const ua = useMemo(() => unassigned(nodes, report), [nodes, report])
  const sentences = useMemo(() => resultSentences(report, nodes.length ? ua : null), [report, nodes.length, ua])
  const open = useMemo(() => openSuggestions(report, resolved), [report, resolved])
  const plan = useMemo(() => acceptPlan(open, STRONG), [open])
  const titleOf = useMemo(() => new Map(nodes.map((n) => [n.id, n.title])), [nodes])
  const nameOf = (p: string): string => titleOf.get(p) ?? titleOfPath(p)
  const groups = useMemo(() => groupBySource(plan.pairs, (p) => titleOf.get(p) ?? titleOfPath(p)), [plan.pairs, titleOf])
  const empty = report.notes === 0 && !report.placements.length
  // Lobes with no notes are one line, not ten rows of zero.
  const used = useMemo(() => [...report.regions].filter((r) => r.notes > 0).sort((a, b) => b.notes - a.notes), [report.regions])
  const empty0 = useMemo(() => report.regions.filter((r) => r.notes === 0), [report.regions])

  async function apply(pairs: Pair[]): Promise<void> {
    if (!pairs.length || busy) return
    setBusy(true)
    try {
      const res = await G('cortexAcceptLinks')(pairs)
      const refusedKeys = new Set(res.refused.map((r) => pairKey(r.source, r.target)))
      const written = pairs.filter((p) => !refusedKeys.has(pairKey(p.source, p.target)))
      if (written.length) {
        onAccepted(written)
        onResolve(written)
        if (res.batch) onBatch({ batch: res.batch, pairs: written, at: Date.now() })
      }
      setOutcome(describeAccept(res))
    } catch (e) {
      setOutcome({ ok: false, batch: '', headline: 'Nothing was written.', refused: [{ pair: pairs[0], text: (e as Error).message || 'The notes could not be changed.' }] })
    } finally {
      setBusy(false)
    }
  }

  async function undo(): Promise<void> {
    if (!batch || busy) return
    setBusy(true)
    try {
      const res = await G('cortexUndoLinks')(batch.batch)
      const back = undonePairs(batch.pairs, res)
      if (back.length) onUndone(back)
      onBatch(null)
      setOutcome(describeUndo(res))
    } catch (e) {
      setOutcome({ ok: false, batch: '', headline: 'Nothing was taken back.', refused: [{ pair: batch.pairs[0], text: (e as Error).message || 'The notes could not be changed.' }] })
    } finally {
      setBusy(false)
    }
  }

  function keys(e: React.KeyboardEvent): void {
    // The brain's own keys (slash, P, F, arrows...) are not for the panel.
    e.stopPropagation()
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <aside ref={root} className="cp-panel" tabIndex={-1} role="complementary" aria-label="Rewire result" onKeyDown={keys}>
      <div className="cp-head">
        <h2>
          Rewire
          <span className="cp-sub">{when(report.at)} · {plural(report.notes, 'note')}{report.elapsedMs ? ` · ${Math.max(1, Math.round(report.elapsedMs / 1000))} s` : ''}</span>
        </h2>
        <button className="cp-icon" onClick={onClose} aria-label="Close the result"><X /></button>
      </div>

      <div className="cp-body">
        {empty ? (
          <div className="cp-note">
            <AlertTriangle aria-hidden="true" />
            <span>There was nothing to rewire yet. Add a few notes, then try again.</span>
          </div>
        ) : (
          <>
            <section className="cp-sec">
              <div className="cp-lead">
                {sentences.map((t, i) => <p key={i}>{t}</p>)}
                {nodes.length > 0 && ua.before > 0 && (
                  <div className="cp-ba" aria-label={`Without a lobe: ${ua.before} before, ${ua.after} after`}>
                    <span>Without a lobe</span>
                    <b>{ua.before}</b>
                    <span className="arrow" aria-hidden="true">→</span>
                    <b>{ua.after}</b>
                    {ua.before > ua.after && <span className="good">−{ua.before - ua.after}</span>}
                  </div>
                )}
              </div>
              <p className="cp-hint" style={{ margin: '8px 2px 0' }}>{preview ? 'A look only: nothing was kept, so the graph goes back as it was when you leave.' : 'The brain already shows this.'} Nothing in your notes changed, and a note's own brain region always wins.</p>
            </section>

            {/* The last links written, with Undo: kept here until the next Apply. */}
            {batch && (
              <section className="cp-sec">
                <div className="cp-note ok" role="status">
                  <Check aria-hidden="true" />
                  <div style={{ flex: 1 }}>
                    {batchSentence(batch)} <button className="cp-link-btn" onClick={() => void undo()} disabled={busy}>Undo</button>
                    {outcome && outcome.refused.length > 0 && (
                      <ul>
                        {outcome.refused.slice(0, 6).map((r, i) => <li key={i}>{r.text}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              </section>
            )}
            {!batch && outcome && (
              <section className="cp-sec">
                <div className={`cp-note ${outcome.ok ? 'ok' : outcome.refused.length ? 'bad' : ''}`} role="status">
                  {outcome.ok ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
                  <div>
                    {outcome.headline}
                    {outcome.refused.length > 0 && (
                      <ul>
                        {outcome.refused.slice(0, 6).map((r, i) => <li key={i}>{r.text}</li>)}
                        {outcome.refused.length > 6 && <li>And {outcome.refused.length - 6} more.</li>}
                      </ul>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* The one step on the notes: the summary is the confirm, the button is one click, Undo comes right after. */}
            {plan.pairs.length > 0 && (
              <section className="cp-sec">
                <div className="cp-strong">
                  <h3>{plural(plan.pairs.length, 'strong link')} {plan.pairs.length === 1 ? 'is' : 'are'} ready</h3>
                  <p>{strongSummary(plan)}</p>
                  <details>
                    <summary>See which notes get what</summary>
                    <ul>
                      {groups.slice(0, NOTES_SHOWN).map((g) => (
                        <li key={g.source}>
                          <b title={g.source}>{g.name}</b>
                          <span>{g.targets.slice(0, 4).map((t) => `[[${t}]]`).join(', ')}{g.targets.length > 4 ? ` and ${g.targets.length - 4} more` : ''}</span>
                        </li>
                      ))}
                      {groups.length > NOTES_SHOWN && <li className="cp-hint">And {plural(groups.length - NOTES_SHOWN, 'more note')}.</li>}
                    </ul>
                  </details>
                  <div className="cp-btns">
                    <button className="cp-btn primary" disabled={busy} onClick={() => void apply(plan.pairs)}>Apply {plural(plan.pairs.length, 'strong link')}</button>
                  </div>
                  <p className="cp-hint" style={{ margin: '8px 0 0' }}>You can undo it right after.</p>
                </div>
              </section>
            )}

            {report.regions.length > 0 && (
              <section className="cp-sec">
                <h3 className="cp-h">Lobes <em>{used.length} with notes</em></h3>
                <div className="cp-list">
                  {used.map((r) => (
                    <div key={r.region} className="cp-row">
                      <i className="cp-dot" style={{ background: r.color }} />
                      <span className="cp-main">
                        <b>{lobeName(r.region)}</b>
                        <small>{r.meaning}</small>
                      </span>
                      <span className="cp-n">{r.notes.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                {empty0.length > 0 && <p className="cp-hint" style={{ margin: '6px 0 0' }}>No notes yet in {empty0.map((r) => lobeName(r.region)).join(', ')}.</p>}
              </section>
            )}

            {report.topics.length > 0 && (
              <section className="cp-sec">
                <h3 className="cp-h">Topics <em>{report.topics.length}</em></h3>
                <div className="cp-list">
                  {[...report.topics].sort((a, b) => b.notes - a.notes).slice(0, 12).map((t) => (
                    <button key={t.id} className="cp-row" onClick={() => onTopic(t.id)} title="Colour the graph by topic">
                      <i className="cp-dot" style={{ background: t.color }} />
                      <span className="cp-main">
                        <b>{t.name}</b>
                        <small>{lobeName(t.region)}{t.terms.length ? ` · ${t.terms.slice(0, 3).join(', ')}` : ''}</small>
                      </span>
                      <span className="cp-n">{t.notes.toLocaleString()}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="cp-sec">
              <h3 className="cp-h">Suggested links <em>{open.length ? `${open.length} open` : 'none open'}</em></h3>
              {open.length === 0 ? (
                <p className="cp-small">{report.suggestions.length ? 'Every suggestion has been handled.' : 'No better links were found.'}</p>
              ) : (
                <div>
                  {open.slice(0, moreLinks ? 60 : LINKS_SHOWN).map((s) => (
                    <div key={pairKey(s.source, s.target)} className="cp-link">
                      <div className="pair">
                        <span className="a" title={s.source}>{nameOf(s.source)}</span>
                        <span className="b" title={s.target}><i aria-hidden="true">→</i>{nameOf(s.target)}</span>
                        <span className="cp-score" title="How strongly the two notes belong together">{percent(s.score)}</span>
                      </div>
                      <div className="why">{s.why}</div>
                      <div className="does">Adds [[{nameOf(s.target)}]] to the end of “{nameOf(s.source)}”.</div>
                      <div className="acts">
                        <button className="cp-btn sm" disabled={busy} onClick={() => void apply([{ source: s.source, target: s.target }])}>Add link</button>
                        <button className="cp-btn sm ghost" onClick={() => onResolve([{ source: s.source, target: s.target }])}>Dismiss</button>
                        <button className="cp-btn sm ghost" onClick={() => onShow(s.source)}>Show</button>
                      </div>
                    </div>
                  ))}
                  {open.length > LINKS_SHOWN && (
                    <button className="cp-more" onClick={() => setMoreLinks((v) => !v)}>{moreLinks ? 'Show fewer' : `Show ${Math.min(60, open.length) - LINKS_SHOWN} more`}</button>
                  )}
                </div>
              )}
            </section>

            <section className="cp-sec">
              <h3 className="cp-h">Orphans <em>{report.orphans.length ? `${plural(report.orphans.length, 'note')} nothing links to` : 'none'}</em></h3>
              {report.orphans.length === 0 ? (
                <p className="cp-small">Every note is linked to something.</p>
              ) : (
                <div className="cp-list">
                  {report.orphans.slice(0, moreOrphans ? 40 : ROWS_SHOWN).map((o) => {
                    const best = o.best[0]
                    return (
                      <button key={o.path} className="cp-row" onClick={() => onShow(o.path)} title="Show this note in the graph">
                        <span className="cp-main">
                          <b>{nameOf(o.path)}</b>
                          <small>{best ? `Best link: ${nameOf(best.source === o.path ? best.target : best.source)} (${percent(best.score)})` : 'No close note found'}</small>
                        </span>
                      </button>
                    )
                  })}
                  {report.orphans.length > ROWS_SHOWN && (
                    <button className="cp-more" onClick={() => setMoreOrphans((v) => !v)}>{moreOrphans ? 'Show fewer' : `Show ${Math.min(40, report.orphans.length) - ROWS_SHOWN} more`}</button>
                  )}
                </div>
              )}
            </section>

            <section className="cp-sec">
              <h3 className="cp-h">Possible duplicates <em>{report.duplicates.length || 'none'}</em></h3>
              {report.duplicates.length === 0 ? (
                <p className="cp-small">No two notes look like the same note.</p>
              ) : (
                <div>
                  {report.duplicates.slice(0, 6).map((d) => (
                    <div key={pairKey(d.a, d.b)} className="cp-link">
                      <div className="pair">
                        <span className="a" title={d.a}>{nameOf(d.a)}</span>
                        <span className="b" title={d.b}><i aria-hidden="true">↔</i>{nameOf(d.b)}</span>
                        <span className="cp-score" title="How alike the two notes are">{percent(d.score)}</span>
                      </div>
                      <div className="acts">
                        <button className="cp-btn sm" onClick={() => onOpen(d.a)}>Open first</button>
                        <button className="cp-btn sm" onClick={() => onOpen(d.b)}>Open second</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="cp-sec">
              <h3 className="cp-h">Missing notes <em>{report.missing.length ? 'linked to, not written' : 'none'}</em></h3>
              {report.missing.length === 0 ? (
                <p className="cp-small">Every link leads to a note that exists.</p>
              ) : (
                <div className="cp-list">
                  {report.missing.slice(0, 8).map((m) => (
                    <div key={m.target} className="cp-row">
                      <span className="cp-main">
                        <b>{m.target}</b>
                        <small>Linked from {plural(m.from.length, 'note')}{m.from[0] ? `, such as ${nameOf(m.from[0])}` : ''}</small>
                      </span>
                      {created[m.target] ? (
                        <button className="cp-btn sm" onClick={() => onOpen(created[m.target]!)}>Open</button>
                      ) : (
                        <button className="cp-btn sm" onClick={() => void onCreate(m.target, m.from).then((p) => setCreated((c) => ({ ...c, [m.target]: p })))}>Create</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <div className="cp-foot">
        <button className="cp-btn" onClick={onAgain}>Rewire again</button>
        <span className="cp-hint" style={{ flex: 1 }} />
        <button className="cp-btn ghost" onClick={onClose}>Close</button>
      </div>
    </aside>
  )
}
