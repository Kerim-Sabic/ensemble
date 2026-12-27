import { countLine } from '@shared/differ/things'
import { Tip } from '../ui'
import { useDifferUi, type Difference } from './state'
import './differ.css'

/** The quiet line on the line of time. Pressed, it marks what changed on the thing itself. */
export function DifferLine({ d }: { d: Difference | null }) {
  const on = useDifferUi((s) => s.on)
  const n = d?.found?.things.length || 0
  if (!d || (!n && !d.chosen)) return null
  if (!n) return <span className="df-none" role="status">{d.found ? 'Nothing you can see is different' : 'These two cannot be compared'}</span>
  const words = countLine(n)
  return (
    <Tip label={on ? 'Take the marks away' : d.chosen ? 'Show where' : `Show where, against “${d.title}”. Shift and press another moment to choose it.`} kbd={on ? 'Esc' : undefined} side="top">
      <button type="button" className="tm-more df-line" aria-pressed={on} data-differ={n} onClick={() => useDifferUi.setState({ on: !on })}>
        <span>{words}</span>{d.chosen && <span className="df-since">since {d.title}</span>}
      </button>
    </Tip>
  )
}
