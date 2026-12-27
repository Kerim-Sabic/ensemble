import type { ReactNode } from 'react'
import { Check, CircleCheck, CircleX, HardDrive, Mail, Plus, RotateCw, ArrowUp, ChevronDown } from 'lucide-react'
import type { ChapterId } from './tries'
import { On, OrderPage, Pointer, Who } from './parts'

// The five scenes, one story: a bakery gets a page to order from. Each is 712 x 372, plays once in under eight
// seconds, one thing at a time, and ends on a picture that says the point without the words under it.

type Scene = () => ReactNode

const Ask = ({ children }: { children: ReactNode }) => <p className="wn-ask">{children}</p>
/** Two things in the same place, the second after the first. */
const Swap = ({ at, from, to, className }: { at: number; from: ReactNode; to: ReactNode; className?: string }) => (
  <span className={`wn-swap ${className || ''}`}><On to={at} at={0} still>{from}</On><On at={at} still>{to}</On></span>
)

// ───────────── 1 ─────────────

const Grow: Scene = () => (
  <div className="wn-app" style={{ inset: '36px 36px 34px' }}>
    <div className="wn-chat" style={{ width: 236 }}>
      <Ask>Make a page where people can order bread for Saturday.</Ask>
      <Who name="Main" accent="clay" note="Lead" />
      <p>The breads come first, then the total.</p>
      <div className="wn-msg"><p>Ask Main anything</p><div><Plus /><span>Auto</span><ChevronDown /><span className="wn-send" data-empty><ArrowUp /></span></div></div>
    </div>
    <div className="wn-live">
      <div className="wn-bar"><Swap at={4.6} from={<b>Your order page is taking shape</b>} to={<b>Your order page is ready</b>} /></div>
      <div className="wn-view"><OrderPage grow={{ title: 1, rows: 1.9, foot: 3.6 }} /></div>
    </div>
  </div>
)

// ───────────── 2 ─────────────

const Proven: Scene = () => (
  <div className="wn-app wn-col wn-pad" style={{ inset: '84px 112px 88px' }}>
    <Who name="Main" accent="clay" note="Lead" />
    <p>The total on the order page adds up the loaves now.</p>
    <div className="wn-card">
      <On at={0.8} className="wn-fact"><CircleX className="wn-bad" /><b>One test fails:</b><span>an empty order shows no total</span></On>
      <On at={2.2} className="wn-fact"><RotateCw /><p>The team goes back to it, without being asked</p></On>
      <On at={4} className="wn-fact"><CircleCheck className="wn-ok" /><b>Done</b><span className="wn-ok">7 of 7 tests pass</span></On>
      <div className="wn-acts" />
    </div>
  </div>
)

// ───────────── 3 ─────────────

const MOMENTS = ['Before you began', 'Order page built', 'Menu added', 'Make the whole page dark']
const Undo: Scene = () => (
  <>
    <div className="wn-app" style={{ inset: '24px 36px 22px' }}>
      <div className="wn-chat" style={{ width: 236 }}>
        <Ask>Make the whole page dark</Ask>
        <Who name="Main" accent="clay" note="Lead" />
        <p>The page is dark now.</p>
      </div>
      <div className="wn-view wn-view-side" style={{ marginBottom: 46 }}><OrderPage /><On to={1.7} at={0} still className="wn-over"><OrderPage dark /></On></div>
      <div className="wn-time">
        {MOMENTS.map((m, i) => <span key={m} data-on={i === 2 || undefined}><i />{m}</span>)}
      </div>
    </div>
    <On at={1.8} to={4.3} className="wn-time-acts"><b>Menu added</b>14:32<span className="wn-btn wn-btn-first">Go back to here</span></On>
    <On at={4.6} className="wn-toast"><Check />Everything is as it was: Menu added.<b>Take that back</b></On>
    <Pointer x={586} y={262} legs={[{ at: 0.6, for: 0.9, x: -20, y: 40 }, { at: 2.6, for: 0.8, x: -60, y: 55 }]} press={[1.6, 3.95]} />
  </>
)

// ───────────── 4 ─────────────

const Out: Scene = () => (
  <>
    <div className="wn-app wn-col wn-pad wn-tray" style={{ inset: '54px 146px 66px' }}>
      <h5>Going out</h5>
      <On at={0.6} className="wn-card">
        <div className="wn-mail">
          <p><Mail /><b>Mail</b></p>
          <p><span>To</span>market@hazel.example</p>
          <p><b>Order ahead for Saturday</b></p>
          <p>You can now order your bread on our own page, until Friday evening.</p>
        </div>
        <div className="wn-acts"><Swap at={4} from={<span className="wn-row-btns"><span className="wn-btn wn-btn-first">Let it send this</span><span className="wn-btn wn-btn-quiet">Don’t send</span></span>} to={<span className="wn-sent"><Check />Sent</span>} /></div>
      </On>
    </div>
    <Pointer x={240} y={244} legs={[{ at: 2.6, for: 1, x: 220, y: 70 }]} press={[3.85]} />
  </>
)

// ───────────── 5 ─────────────

const Room: Scene = () => (
  <div className="wn-app wn-col wn-pad wn-room" style={{ inset: '82px 112px 84px' }}>
    <p className="wn-drive"><HardDrive /><b>This computer</b><Swap className="ml-auto" at={3.4} from={<span className="wn-low">6 GB free</span>} to={<span className="wn-ok">21 GB free</span>} /></p>
    <div className="wn-meter"><b /><On to={3.2} at={0} still><i /></On></div>
    <On at={1.4} className="wn-fact"><RotateCw /><p>Ensemble removes its own finished copies</p></On>
    <On at={4.2} className="wn-fact"><CircleCheck className="wn-ok" /><p>The work goes on. Your files are untouched.</p></On>
  </div>
)

export const SCENES: Record<ChapterId, Scene> = { grow: Grow, proven: Proven, undo: Undo, out: Out, room: Room }
