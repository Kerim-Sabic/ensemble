// The Rewire button in the graph's toolbar, with its small options box. While it runs the button itself shows the step and a
// calm bar, with a Cancel. Rewire places every note in a lobe, groups them by topic and finds links they should have.
import { ArrowUpDown, ChevronDown } from 'lucide-react'
import type { CortexResortProgress } from '@shared/cortex-types'
import { Pop } from '../toolbar/Pop'
import { DEFAULT_REWIRE, STRENGTH_WORDS, type RewireOptions } from './options'
import { RESORT_PHASE, RESORT_SHORT, fractionOf } from './useResort'

interface Props {
  running: boolean
  progress: CortexResortProgress | null
  options: RewireOptions
  onOptions(o: RewireOptions): void
  /** When the last kept result was made (ms), or null when there is none. */
  lastAt: number | null
  panelOpen: boolean
  onStart(): void
  onCancel(): void
  onShow(): void
}

const ago = (ms: number): string => {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function RewireControl({ running, progress, options, onOptions, lastAt, panelOpen, onStart, onCancel, onShow }: Props) {
  const f = fractionOf(progress)
  const short = progress ? RESORT_SHORT[progress.phase] : RESORT_SHORT.reading
  const long = progress ? RESORT_PHASE[progress.phase] : RESORT_PHASE.reading
  return (
    <Pop
      label="Rewire options"
      width={300}
      trigger={({ open, toggle, ref }) => (
        <div className="cp-split" data-busy={running ? 'true' : undefined} data-open={open ? 'true' : undefined}>
          {running ? (
            <button className="cp-go" disabled aria-busy="true" aria-label={`Rewire: ${long}`} title="Rewire is running">
              <ArrowUpDown aria-hidden="true" />
              <span className="cp-phase" aria-hidden="true">{short}…</span>
              <span className="cp-sr" role="status" aria-live="polite">{long}</span>
              <span className="cp-bar" aria-hidden="true">
                <b className={f === null ? 'cp-indet' : ''} style={f === null ? undefined : { width: `${Math.max(6, Math.round(f * 100))}%` }} />
              </span>
            </button>
          ) : (
            <button className="cp-go" onClick={onStart} aria-label="Rewire" title="Rewire: place every note in a lobe, group them by topic and find the links they should have. Your notes are not changed.">
              <ArrowUpDown aria-hidden="true" />
              <span>Rewire</span>
            </button>
          )}
          {running ? (
            <button className="cp-chev cp-cancel" onClick={onCancel} aria-label="Cancel the Rewire">Cancel</button>
          ) : (
            <button ref={ref} className="cp-chev" onClick={toggle} aria-haspopup="dialog" aria-expanded={open} aria-label="Rewire options" title="Rewire options">
              <ChevronDown aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    >
      {({ close }) => (
        <div className="cp-form">
          <h3>Rewire</h3>
          <p className="cp-hint" style={{ margin: '0 0 12px' }}>Places every note in a lobe, groups them by topic and finds links they should have. It never changes a note on its own.</p>

          <div className="cp-field">
            <span className="cp-lab" id="rw-strength">How strong a link must be to suggest</span>
            <div className="cg-seg" role="group" aria-labelledby="rw-strength">
              {(['loose', 'balanced', 'strict'] as const).map((s) => (
                <button key={s} aria-pressed={options.strength === s} onClick={() => onOptions({ ...options, strength: s })}>{STRENGTH_WORDS[s].label}</button>
              ))}
            </div>
            <span className="cp-hint">{STRENGTH_WORDS[options.strength].detail}</span>
          </div>

          <div className="cp-field">
            <span className="cp-lab" id="rw-most">Suggest at most</span>
            <div className="cg-seg" role="group" aria-labelledby="rw-most">
              {([50, 100, 200] as const).map((n) => (
                <button key={n} aria-pressed={options.most === n} onClick={() => onOptions({ ...options, most: n })}>{n} links</button>
              ))}
            </div>
          </div>

          <label className="cp-check">
            <input type="checkbox" checked={options.keep} onChange={(e) => onOptions({ ...options, keep: e.target.checked })} />
            <span>
              Keep the result
              <small>{options.keep ? 'The graph and the reader use it from now on.' : 'A look only: nothing is kept, and the graph goes back as it was.'}</small>
            </span>
          </label>

          <div className="cp-sep" />
          <p className="cp-hint" style={{ margin: 0 }}>Adding links to your notes is a separate step. You see exactly what changes first, and you can undo it.</p>

          <div className="cp-btns" style={{ marginTop: 12 }}>
            {lastAt !== null && !panelOpen && (
              <button className="cp-btn" onClick={() => { onShow(); close() }}>Last result · {ago(lastAt)}</button>
            )}
            <button className="cp-btn ghost" onClick={() => onOptions(DEFAULT_REWIRE)}>Back to the usual</button>
          </div>
        </div>
      )}
    </Pop>
  )
}
