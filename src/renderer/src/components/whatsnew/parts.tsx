import type { CSSProperties, ReactNode } from 'react'
import type { AccentKey } from '@shared/types'
import { cn } from '@/lib/util'
import { Orb } from '../Orb'

// What the scenes are built from. Everything stands in its last place by itself; a part only says from when it is
// there, until when, or where it came from. So the last frame needs no animation, and none is left when it is over.

const s = (t: number): string => `${t}s`

/** There from `at` (and until `to`). */
export function On({ at, to, className, style, children, still }: { at?: number; to?: number; className?: string; style?: CSSProperties; children?: ReactNode; /** Without rising. */ still?: boolean }) {
  const inner = at === undefined ? children : <div className={cn('wn-in', still && 'wn-still', to === undefined && className)} style={{ animationDelay: s(at), ...(to === undefined ? style : null) }}>{children}</div>
  if (to === undefined) return at === undefined ? <div className={className} style={style}>{children}</div> : inner
  return <div className={cn('wn-out', className)} style={{ animationDelay: s(to), ...style }}>{inner}</div>
}

/** Words that are typed, on one line. */
export const Typed = ({ at, text, per = 0.04, className }: { at: number; text: ReactNode; per?: number; className?: string }) => {
  const n = typeof text === 'string' ? text.length : 24
  return <span className={cn('wn-typed', className)} style={{ animationDelay: s(at), animationDuration: s(n * per), animationTimingFunction: `steps(${n})` }}>{text}</span>
}

export interface Leg { at: number; /** Seconds. */ for?: number; /** Where this move began, seen from where it ends. */ x: number; y: number }

/** Something that ends at x, y after a few moves. */
export function Moved({ legs, children }: { legs: Leg[]; children: ReactNode }) {
  return legs.reduce<ReactNode>((inner, l) => (
    <span className="wn-leg" style={{ '--x': `${l.x}px`, '--y': `${l.y}px`, animationDelay: s(l.at), animationDuration: s(l.for ?? 0.8) } as CSSProperties}>{inner}</span>
  ), children)
}

/** The pointer, its tip at x, y in the end. `press`: when it clicks. */
export function Pointer({ x, y, legs, press = [], grab }: { x: number; y: number; legs: Leg[]; press?: number[]; grab?: boolean }) {
  return (
    <span className="wn-pointer" style={{ left: x, top: y }}>
      <Moved legs={legs}>
        {press.reduce<ReactNode>((inner, at) => <span className="wn-press" style={{ animationDelay: s(at) }}>{inner}</span>, (
          <svg width="20" height="22" viewBox="0 0 20 22" data-grab={grab || undefined}>
            <path d="M1.5 1.2v15.6l4-3.7 2.6 6.1 3-1.3-2.6-5.9h5.6z" fill="#17181c" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        ))}
      </Moved>
    </span>
  )
}

/** Keys as they are on the keyboard, pressed together. */
export const Keys = ({ keys, at, style }: { keys: string[]; at: number; style?: CSSProperties }) => (
  <div className="wn-keys" style={style}>
    {keys.map((k) => <kbd key={k} data-wide={k === 'Space' || undefined} style={{ animationDelay: s(at) }}>{k}</kbd>)}
  </div>
)

export const Who = ({ name, accent, note, size = 18 }: { name: string; accent: AccentKey; note?: string; size?: number }) => (
  <span className="wn-who"><Orb account={{ accent }} size={size} live={false} /><b>{name}</b>{note && <span>{note}</span>}</span>
)

/** One word in the colours the app gives code. */
const T = ({ c, children }: { c: 'k' | 's' | 'f' | 'n'; children: ReactNode }) => <span className={`wn-c-${c}`}>{children}</span>
const Tag = ({ t, cls, children, end = true }: { t: string; cls?: string; children?: ReactNode; end?: boolean }) => (
  <>&lt;<T c="k">{t}</T>{cls && <> <T c="f">class</T>=<T c="s">"{cls}"</T></>}&gt;{children}{end && <>&lt;/<T c="k">{t}</T>&gt;</>}</>
)
const bread = (name: string, price: string): ReactNode => <>{'    '}<Tag t="li">{name} <Tag t="b">{price}</Tag></Tag></>

/** The bakery's order page, as it is written. */
export const PAGE: ReactNode[] = [
  <Tag t="main" cls="order" end={false} />,
  <>{'  '}<Tag t="h1">Order for Saturday</Tag></>,
  <>{'  '}<Tag t="ul" cls="breads" end={false} /></>,
  bread('Rye loaf', '€5.20'),
  bread('Seeded rolls', '€4.80'),
  bread('Cinnamon buns', '€9.00'),
  <>{'  '}&lt;/<T c="k">ul</T>&gt;</>,
  <>{'  '}<Tag t="button">Place order</Tag></>,
  <>&lt;/<T c="k">main</T>&gt;</>,
]

export const Line = ({ no, children }: { no: number; children: ReactNode }) => <div className="wn-line"><i>{no}</i><span>{children}</span></div>

const BREADS: [string, string, string, string][] = [['Rye loaf', 'one, 900 g', '€5.20', '1'], ['Seeded rolls', 'six', '€4.80', '2'], ['Cinnamon buns', 'four', '€9.00', '1']]

/** The page itself. It is a page and not part of the app, so it keeps its own colours in light and dark. */
export function OrderPage({ button, dark }: { button?: ReactNode; dark?: boolean }) {
  return (
    <div className="wn-page" data-dark={dark || undefined}>
      <header><b>Hazel Bakery</b><span>Breads</span><span>Find us</span></header>
      <h4>Order for Saturday</h4>
      <ul>
        {BREADS.map(([name, note, price, n]) => <li key={name}><b>{name}</b><span>{note}</span><em>{price}</em><i>{n}</i></li>)}
      </ul>
      <footer>{button ?? <span className="wn-order">Place order</span>}<span>Total <b>€23.80</b></span></footer>
    </div>
  )
}
