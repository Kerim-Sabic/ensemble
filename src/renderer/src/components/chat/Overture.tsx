import { memo } from 'react'
import mark from '../../ensemble.svg'

// The new-chat screen's one piece of artwork: Ensemble's three lights, the app's own mark. Static, so
// typing and streaming never redraw it.
export const Overture = memo(function Overture() {
  return <img className="overture-mark" src={mark + '#lights'} alt="" aria-hidden="true" draggable={false} />
})
