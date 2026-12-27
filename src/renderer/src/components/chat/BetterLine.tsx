import { betterOf, WAYS, withWay } from './better'
import './better.css'

/** Under a message that only says "make it better": in what. One press says it, a second press takes it back. */
export function BetterLine({ text, onText }: { text: string; onText(text: string): void }) {
  const now = betterOf(text)
  if (!now) return null
  return (
    <div className="better" role="group" aria-label="Better in what" data-better={now.ways.join(' ')}>
      <div>
        <span>Better in what?</span>
        {WAYS.map((w) => (
          <button key={w.id} type="button" title={w.hint} aria-pressed={now.ways.includes(w.id)} onMouseDown={(e) => e.preventDefault()} onClick={() => onText(withWay(text, w.id))}>{w.label}</button>
        ))}
      </div>
    </div>
  )
}
