// The Diagnose button in the graph's toolbar, with its small options box (how far back to look).
import { ChevronDown, Stethoscope } from 'lucide-react'
import { Pop } from '../toolbar/Pop'
import { DAYS_WORDS, DEFAULT_DIAGNOSE, type DiagnoseOptions } from '../resort/options'

interface Props {
  open: boolean
  /** Open tumors on the brain. */
  count: number
  options: DiagnoseOptions
  onOptions(o: DiagnoseOptions): void
  onToggle(): void
}

export function DiagnoseControl({ open, count, options, onOptions, onToggle }: Props) {
  return (
    <Pop
      label="Diagnose options"
      width={288}
      trigger={({ open: menu, toggle, ref }) => (
        <div className="cp-split" data-open={menu ? 'true' : undefined} data-on={open ? 'true' : undefined}>
          <button className="cp-go" aria-pressed={open} onClick={onToggle} aria-label="Diagnose: what is going wrong?" title="What's going wrong? Say what is bad and Ensemble looks for the notes behind it.">
            <Stethoscope aria-hidden="true" />
            <span>Diagnose</span>
            {count > 0 && <span className="cp-count" aria-label={`${count} harmful ${count === 1 ? 'note' : 'notes'}`}>{count}</span>}
          </button>
          <button ref={ref} className="cp-chev" onClick={toggle} aria-haspopup="dialog" aria-expanded={menu} aria-label="Diagnose options" title="Diagnose options">
            <ChevronDown aria-hidden="true" />
          </button>
        </div>
      )}
    >
      {() => (
        <div className="cp-form">
          <h3>Diagnose</h3>
          <p className="cp-hint" style={{ margin: '0 0 12px' }}>Asks what is going wrong, then looks through your recent chats and your notes for the cause.</p>
          <div className="cp-field">
            <span className="cp-lab" id="dg-days">How far back to look</span>
            <div className="cg-seg" role="group" aria-labelledby="dg-days">
              {([7, 30, 90, 365] as const).map((d) => (
                <button key={d} aria-pressed={options.days === d} onClick={() => onOptions({ days: d })}>{DAYS_WORDS[d]}</button>
              ))}
            </div>
            <span className="cp-hint">Looking further back reads more chats, so it takes longer.</span>
          </div>
          <div className="cp-sep" />
          <p className="cp-hint" style={{ margin: 0 }}>Everything is read on this computer. A model may weigh the evidence through an account you already use, within a daily limit.</p>
          <div className="cp-btns" style={{ marginTop: 12 }}>
            <button className="cp-btn ghost" onClick={() => onOptions(DEFAULT_DIAGNOSE)}>Back to the usual</button>
          </div>
        </div>
      )}
    </Pop>
  )
}
