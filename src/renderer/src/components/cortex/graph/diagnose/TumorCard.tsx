// One suspect note: what is wrong with it, the evidence, and the three things to do about it: rewrite, rewire, remove.
// Each action says plainly what happened ("Saved", "Refused: the note changed meanwhile, reopen it").
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import type { CortexTumor, CortexTumorAction } from '@shared/cortex-types'
import { G } from '../graphApi'
import { useCortex } from '../../cortexStore'
import { useStore } from '@/store'
import { DiffView } from './DiffView'
import type { Acted } from './useDiagnose'
import { STATE_TEXT, confidenceOf, confidenceWord, describeAction, evidenceOpens, folderOfPath, hasRewire, kindLabel, KIND, linkKey, lineOfQuote, rewireSelection, titleOfPath, type ActionOutcome } from './model'

interface Props {
  tumor: CortexTumor
  selected: boolean
  onSelect(): void
  act(t: CortexTumor, a: CortexTumorAction): Promise<Acted>
  /** The titles of notes, when the graph knows them. */
  titleOf(path: string): string
}

type Mode = 'view' | 'rewrite' | 'rewire' | 'remove'

export function TumorCard({ tumor: t, selected, onSelect, act, titleOf }: Props) {
  const [mode, setMode] = useState<Mode>('view')
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<ActionOutcome | null>(null)
  const [proposal, setProposal] = useState<{ before: string; after: string; summary: string; hash: string } | null>(null)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(false)
  const [cut, setCut] = useState<Set<string>>(() => new Set((t.rewire?.cut ?? []).map(linkKey)))
  const [add, setAdd] = useState<Set<string>>(() => new Set((t.rewire?.add ?? []).map(linkKey)))
  const cardRef = useRef<HTMLDivElement>(null)
  const open = t.state === 'open'

  // The card comes into view when it is picked, and so does whatever it opens (the diff, the link list, the confirm).
  useEffect(() => {
    if (selected) cardRef.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [selected])
  useEffect(() => {
    if (mode !== 'view') cardRef.current?.querySelector('.cp-pane, .cp-confirm')?.scrollIntoView({ block: 'nearest' })
  }, [mode, proposal])

  const run = async (a: CortexTumorAction): Promise<Acted> => {
    setBusy(true)
    const r = await act(t, a)
    setBusy(false)
    return r
  }

  async function rewrite(): Promise<void> {
    setMode('rewrite')
    setOutcome(null)
    setProposal(null)
    setEditing(false)
    const r = await run({ do: 'propose-rewrite' })
    const o = describeAction('propose-rewrite', r.result, r.error)
    if (!o.ok || !r.result?.proposal) {
      setOutcome(o.ok ? { ok: false, text: 'Refused: no new version came back.' } : o)
      return
    }
    setProposal(r.result.proposal)
    setText(r.result.proposal.after)
  }

  async function save(): Promise<void> {
    if (!proposal) return
    const r = await run({ do: 'apply-rewrite', text, hash: proposal.hash })
    const o = describeAction('apply-rewrite', r.result, r.error)
    setOutcome(o)
    if (o.ok) {
      setMode('view')
      setProposal(null)
    }
  }

  async function rewire(): Promise<void> {
    const sel = rewireSelection(t, cut, add)
    if (!sel.cut.length && !sel.add.length) return
    const r = await run({ do: 'apply-rewire', cut: sel.cut, add: sel.add })
    const o = describeAction('apply-rewire', r.result, r.error)
    setOutcome(o)
    // Done, or partly done (the note's state changed): back to the card, which says what happened.
    if (o.ok || (r.result && r.result.tumor.state !== t.state)) setMode('view')
  }

  async function simple(a: 'remove' | 'restore' | 'dismiss'): Promise<void> {
    const r = await run({ do: a })
    setOutcome(describeAction(a, r.result, r.error))
    setMode('view')
  }

  async function openAtQuote(quote: string): Promise<void> {
    const note = await Promise.resolve(G('cortexRead')(t.path)).catch(() => null)
    const line = note ? lineOfQuote(note.content, quote) : null
    useCortex.getState().open(t.path, line === null ? undefined : { line })
  }

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, key: string): void => {
    const n = new Set(set)
    if (n.has(key)) n.delete(key)
    else n.add(key)
    setter(n)
  }

  const conf = confidenceOf(t)
  const folder = folderOfPath(t.path)

  return (
    <div
      ref={cardRef}
      className="cp-tumor"
      data-on={selected && open}
      data-state={t.state}
      data-id={t.id}
      onKeyDown={(e) => {
        // Escape steps out of a rewrite, a rewire or a confirm first; only then does it close the panel.
        if (e.key === 'Escape' && mode !== 'view') {
          e.preventDefault()
          setMode('view')
          setProposal(null)
        }
      }}
    >
      <header role="button" tabIndex={0} aria-expanded={selected} onClick={onSelect} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect() } }}>
        <span className="mark" aria-hidden="true" />
        <span className="ttl">
          <b title={t.path}>{t.title || titleOfPath(t.path)}</b>
          <small>{folder ? folder.replace(/\//g, ' › ') : 'Top of the library'}</small>
        </span>
      </header>
      <div className="cp-chips">
        <span className="cp-chip kind" title={KIND[t.kind]?.means}>{kindLabel(t.kind)}</span>
        <span className={`cp-chip ${open && conf === 'likely' ? 'likely' : ''}`} title={conf === 'likely' ? 'Quite likely a cause of the problem, though not certain.' : 'Might be a cause of the problem; not proven.'}>{confidenceWord(t)} cause</span>
        {!open && <span className="cp-chip state">{STATE_TEXT[t.state]}</span>}
      </div>

      {(selected || !open) && (
        <div className="cp-tbody">
          {open && <p className="why">{t.why}</p>}

          {open && selected && t.evidence.length > 0 && (
            <div>
              <h3 className="cp-h">Evidence</h3>
              <ul className="cp-ev">
                {t.evidence.map((e, i) => (
                  <li key={i}>
                    <span>{e.text}</span>
                    {e.quote && <blockquote>{e.quote}</blockquote>}
                    {evidenceOpens(e).length > 0 && (
                      <span className="acts">
                        {evidenceOpens(e).map((o) =>
                          o.kind === 'chat' ? (
                            <button key="c" className="cp-link-btn" onClick={() => void useStore.getState().openChat(o.chatId)}>Open the chat{e.chatTitle ? ` “${e.chatTitle}”` : ''}</button>
                          ) : o.kind === 'quote' ? (
                            <button key="q" className="cp-link-btn" onClick={() => void openAtQuote(o.quote)}>Show this line in the note</button>
                          ) : (
                            <button key="n" className="cp-link-btn" onClick={() => useCortex.getState().open(o.path)}>Open {titleOf(o.path) || 'the other note'}</button>
                          ),
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {outcome && mode === 'view' && (
            <div className={`cp-note ${outcome.ok ? 'ok' : 'bad'}`} role="status">
              {outcome.ok ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
              <span>{outcome.text}</span>
            </div>
          )}

          {t.state === 'removed' && (
            <div className="cp-act">
              <button className="cp-btn" disabled={busy} onClick={() => void simple('restore')}>Undo: restore the note</button>
            </div>
          )}

          {open && selected && mode === 'view' && (
            <>
              <div className="cp-act">
                <button className="cp-btn primary" disabled={busy} onClick={() => void rewrite()} title={t.rewriteHint}>Rewrite</button>
                <button className="cp-btn" disabled={busy} onClick={() => { setMode('rewire'); setOutcome(null) }}>Rewire this note's links</button>
                <button className="cp-btn danger" disabled={busy} onClick={() => { setMode('remove'); setOutcome(null) }}>Remove</button>
                <button className="cp-btn ghost" disabled={busy} onClick={() => void simple('dismiss')} title="This note is fine. Stop marking it.">Dismiss</button>
              </div>
              {t.rewriteHint && <div className="cp-hint">Rewriting would: {t.rewriteHint.charAt(0).toLowerCase() + t.rewriteHint.slice(1)}</div>}
            </>
          )}

          {open && selected && mode === 'rewrite' && (
            <div className="cp-pane" role="group" aria-label="Rewrite this note">
              <h4>A new version of the note</h4>
              {busy && !proposal && <p className="cp-hint" role="status">Writing a new version. It is not saved until you say so…</p>}
              {outcome && !proposal && !busy && (
                <div className="cp-note bad" role="status"><AlertTriangle aria-hidden="true" /><span>{outcome.text}</span></div>
              )}
              {proposal && (
                <>
                  {proposal.summary && <p className="cp-small" style={{ margin: 0 }}>{proposal.summary}</p>}
                  {editing ? (
                    <textarea
                      className="cp-edit"
                      aria-label="Your version of the note"
                      value={text}
                      autoFocus
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save() } }}
                    />
                  ) : (
                    <DiffView before={proposal.before} after={text} />
                  )}
                  <div className="cp-btns">
                    <button className="cp-btn primary" disabled={busy || text === proposal.before} autoFocus={!editing} onClick={() => void save()}>Save this version</button>
                    <button className="cp-btn" disabled={busy} onClick={() => setEditing((v) => !v)}>{editing ? 'Show the changes' : 'Edit it'}</button>
                    {text !== proposal.after && <button className="cp-btn ghost" onClick={() => setText(proposal.after)}>Back to the proposal</button>}
                    <button className="cp-btn ghost" onClick={() => { setMode('view'); setProposal(null) }}>Cancel</button>
                  </div>
                  <p className="cp-hint" style={{ margin: 0 }}>Saving replaces the note's text with the version above. If the note changed since this was written, Ensemble refuses and nothing is lost.</p>
                </>
              )}
              {!proposal && !busy && <div className="cp-btns"><button className="cp-btn ghost" onClick={() => setMode('view')}>Close</button></div>}
            </div>
          )}

          {open && selected && mode === 'rewire' && (
            <div className="cp-pane" role="group" aria-label="Rewire this note">
              <h4>Change the links around this note</h4>
              {!hasRewire(t) ? (
                <>
                  <p className="cp-small" style={{ margin: 0 }}>Ensemble found no links to cut or add for this note. Rewrite it or remove it instead.</p>
                  <div className="cp-btns"><button className="cp-btn ghost" onClick={() => setMode('view')}>Close</button></div>
                </>
              ) : (
                <>
                  {(t.rewire?.cut.length ?? 0) > 0 && (
                    <div>
                      <div className="cp-wire-h cut">Cut</div>
                      {t.rewire!.cut.map((p) => (
                        <label key={linkKey(p)} className="cp-wire">
                          <input type="checkbox" checked={cut.has(linkKey(p))} onChange={() => toggle(cut, setCut, linkKey(p))} />
                          <span><span className="pair"><span>{titleOf(p.source) || titleOfPath(p.source)}</span><span className="to"><i>→</i>{titleOf(p.target) || titleOfPath(p.target)}</span></span><small>Removes the [[link]] from the first note's text.</small></span>
                        </label>
                      ))}
                    </div>
                  )}
                  {(t.rewire?.add.length ?? 0) > 0 && (
                    <div>
                      <div className="cp-wire-h add">Add</div>
                      {t.rewire!.add.map((p) => (
                        <label key={linkKey(p)} className="cp-wire">
                          <input type="checkbox" checked={add.has(linkKey(p))} onChange={() => toggle(add, setAdd, linkKey(p))} />
                          <span><span className="pair"><span>{titleOf(p.source) || titleOfPath(p.source)}</span><span className="to"><i>→</i>{titleOf(p.target) || titleOfPath(p.target)}</span></span><small>{p.why}</small></span>
                        </label>
                      ))}
                    </div>
                  )}
                  {outcome && <div className="cp-note bad" role="status"><AlertTriangle aria-hidden="true" /><span>{outcome.text}</span></div>}
                  <div className="cp-btns">
                    <button className="cp-btn primary" autoFocus disabled={busy || (!cut.size && !add.size)} onClick={() => void rewire()}>Apply {cut.size + add.size} {cut.size + add.size === 1 ? 'change' : 'changes'}</button>
                    <button className="cp-btn ghost" onClick={() => setMode('view')}>Cancel</button>
                  </div>
                </>
              )}
            </div>
          )}

          {open && selected && mode === 'remove' && (
            <div className="cp-confirm red" role="alertdialog" aria-label="Confirm removing this note">
              <p>This moves “{t.title || titleOfPath(t.path)}” out of your library into a folder for removed notes. Nothing is deleted: you can restore it, and the links to it will show as missing until you do.</p>
              {outcome && <div className="cp-note bad" role="status" style={{ marginBottom: 10 }}><AlertTriangle aria-hidden="true" /><span>{outcome.text}</span></div>}
              <div className="cp-btns">
                <button className="cp-btn danger solid" autoFocus disabled={busy} onClick={() => void simple('remove')}>Move it to the removed folder</button>
                <button className="cp-btn ghost" onClick={() => setMode('view')}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
