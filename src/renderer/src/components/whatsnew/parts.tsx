import type { CSSProperties, ReactNode } from 'react'
import type { AccentKey } from '@shared/types'
import { cn } from '@/lib/util'
import { Orb } from '../Orb'

// What the scenes are built from. Everything stands in its last place by itself; a part only says from when it is
// there, until when, or where it came from. So the last frame needs no animation, and none is left when it is over.

const s = (t: number): string => `${t}s`

/** There from `at` (and until `to`). */
export function On({ at, to, className, style, children, still }: { at?: number; to?: number; className?: string; style?: CSSProperties; children?: ReactNode; /** Without rising. */ still?: boolean }) {
  const inner = at === undefined ? <div className={className} style={style}>{children}</div> : <div className={cn('wn-in', still && 'wn-still', className)} style={{ ...style, animationDelay: s(at) }}>{children}</div>
  return to === undefined ? inner : <div className="wn-out" style={{ animationDelay: s(to) }}>{inner}</div>
}

export interface Leg { at: number; /** Seconds. */ for?: number; /** Where this move began, seen from where it ends. */ x: number; y: number }

/** Something that ends at x, y after a few moves. */
function Moved({ legs, children }: { legs: Leg[]; children: ReactNode }) {
  return legs.reduce<ReactNode>((inner, l) => (
    <span className="wn-leg" style={{ '--x': `${l.x}px`, '--y': `${l.y}px`, animationDelay: s(l.at), animationDuration: s(l.for ?? 0.8) } as CSSProperties}>{inner}</span>
  ), children)
}

/** The pointer, its tip at x, y in the end. `press`: when it clicks. */
export function Pointer({ x, y, legs, press = [] }: { x: number; y: number; legs: Leg[]; press?: number[] }) {
  return (
    <span className="wn-pointer" style={{ left: x, top: y }}>
      <Moved legs={legs}>
        {press.reduce<ReactNode>((inner, at) => <span className="wn-press" style={{ animationDelay: s(at) }}>{inner}</span>, (
          <svg width="20" height="22" viewBox="0 0 20 22">
            <path d="M1.5 1.2v15.6l4-3.7 2.6 6.1 3-1.3-2.6-5.9h5.6z" fill="#17181c" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        ))}
      </Moved>
    </span>
  )
}

export const Who = ({ name, accent, note, size = 18 }: { name: string; accent: AccentKey; note?: string; size?: number }) => (
  <span className="wn-who"><Orb account={{ accent }} size={size} live={false} /><b>{name}</b>{note && <span>{note}</span>}</span>
)

const BREADS: [string, string, string, string][] = [['Rye loaf', 'one, 900 g', '€5.20', '1'], ['Seeded rolls', 'six', '€4.80', '2'], ['Cinnamon buns', 'four', '€9.00', '1']]

/**
 * The bakery's order page. It is a page and not part of the app, so it keeps its own colours in light and dark.
 * `grow`: when its parts come, for the scene where it is being made.
 */
export function OrderPage({ dark, grow }: { dark?: boolean; grow?: { title: number; rows: number; foot: number } }) {
  const from = (at?: number): { className?: string; style?: CSSProperties } => (at === undefined ? {} : { className: 'wn-in', style: { animationDelay: s(at) } })
  return (
    <div className="wn-page" data-dark={dark || undefined}>
      <header><b>Hazel Bakery</b><span>Breads</span><span>Find us</span></header>
      <h4 {...from(grow?.title)}>Order for Saturday</h4>
      <ul>
        {BREADS.map(([name, note, price, n], i) => <li key={name} {...from(grow && grow.rows + i * 0.45)}><b>{name}</b><span>{note}</span><em>{price}</em><i>{n}</i></li>)}
      </ul>
      <footer {...from(grow?.foot)}><span className="wn-order">Place order</span><span>Total <b>€23.80</b></span></footer>
    </div>
  )
}
