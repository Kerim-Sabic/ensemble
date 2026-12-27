import { CirclePlay } from 'lucide-react'
import { ago } from '@shared/next-steps'
import { Spinner } from '../ui'
import { ofFolder, openButton, startButtons, useButtons } from './state'
import { cardLine } from './words'
import './buttons.css'

const MOST = 6

/** The buttons of the chosen folder, on Home. Nothing when there are none. */
export function HomeButtons({ cwd }: { cwd: string | null | undefined }) {
  startButtons()
  const all = useButtons((s) => s.buttons)
  const list = ofFolder(all, cwd)
  if (!list.length) return null
  return (
    <section className="home-part home-in" data-part="buttons" aria-label="Your buttons">
      <h2 className="home-label">Your buttons</h2>
      <div className="kept-row">
        {list.slice(0, MOST).map((b) => (
          <button key={b.id} type="button" className="kept" data-button={b.id} title={b.does} onClick={() => openButton(b.id)}>
            {b.running ? <Spinner className="kept-icon" /> : <CirclePlay aria-hidden className="kept-icon" strokeWidth={1.7} />}
            <span className="min-w-0">
              <span className="kept-name">{b.name}</span>
              <span className="kept-line">{cardLine(b, (at) => ago(at, Date.now()))}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
