import type { ReactNode } from 'react'
import { ArrowRight, ArrowUp, Check, ChevronDown, ChevronRight, CircleCheck, CircleHelp, Copy, CornerUpLeft, FileCode2, GitMerge, Minus, MousePointer2, PanelTop, Play, Plus, Redo2, Undo2, X } from 'lucide-react'
import type { ChapterId } from './tries'
import { Keys, Line, Moved, On, OrderPage, PAGE, Pointer, Typed, Who } from './parts'

// The seven scenes, one story: a bakery gets a page to order from. Each is 712 x 372, plays once in under eight
// seconds, one thing at a time, and ends on a picture that says the point without the words under it.

type Scene = (p: { mac: boolean }) => ReactNode

const alt = (mac: boolean): string => (mac ? 'Option' : 'Alt')
const Ask = ({ children }: { children: ReactNode }) => <p className="wn-ask">{children}</p>
/** Two things in the same place, the second after the first. */
const Swap = ({ at, from, to, className }: { at: number; from: ReactNode; to: ReactNode; className?: string }) => (
  <span className={`wn-swap ${className || ''}`}><On to={at} at={0} still>{from}</On><On at={at} still>{to}</On></span>
)

// ───────────── 1 ─────────────

const BACK = 4.3
const Watch: Scene = () => (
  <>
    <div className="wn-app" style={{ inset: '36px 36px 34px' }}>
      <div className="wn-chat" style={{ width: 204 }}>
        <Ask>Make a page where people can order bread for Saturday.</Ask>
        <Who name="Main" accent="clay" note="Lead" />
        <p>I start with the list of breads, then the button.</p>
        <div className="wn-msg"><p>Ask Main anything</p><div><Plus /><span>Auto</span><ChevronDown /><span className="wn-send" data-empty><ArrowUp /></span></div></div>
      </div>
      <div className="wn-live">
        <div className="wn-bar"><FileCode2 /><b>order.html</b><Swap className="ml-auto" at={BACK + 0.2} from={<span className="wn-state"><i />Writing</span>} to={<span className="wn-state">Earlier</span>} /></div>
        <div className="wn-code">
          {PAGE.map((l, i) => {
            const line = <Line no={i + 1}><Typed at={0.4 + i * 0.34} per={0.013} text={l} /></Line>
            // The last four were not there yet at the moment the line is dragged to.
            return i < 5 ? <On key={i} at={0.4 + i * 0.34} still>{line}</On> : <On key={i} at={0.4 + i * 0.34} to={BACK + 0.18 * (9 - i)} still>{line}</On>
          })}
        </div>
        <div className="wn-replay">
          <span className="wn-replay-head"><Play />Replay</span>
          {([['Main', 'clay', [['think', 0, 9], ['look', 10, 14], ['write', 25, 74]]], ['Scout', 'blue', [['look', 14, 34], ['write', 49, 12]]]] as const).map(([name, accent, parts]) => (
            <div key={name} className="wn-lane"><Who name={name} accent={accent} size={14} /><span>{parts.map(([k, x, w]) => <i key={x} data-kind={k} style={{ left: `${x}%`, width: `${w}%` }} />)}</span></div>
          ))}
          <div className="wn-head"><Moved legs={[{ at: BACK, for: 1, x: 136, y: 0 }]}><i /><On at={0} to={BACK} still><i data-live /></On><b><Swap at={BACK + 0.4} from="0:38" to="0:21" /></b></Moved></div>
        </div>
      </div>
    </div>
    <Pointer x={514} y={276} legs={[{ at: BACK, for: 1, x: 136, y: 0 }, { at: 3.5, for: 0.7, x: -120, y: -70 }]} press={[BACK - 0.1]} />
  </>
)

// ───────────── 2 ─────────────

const Point: Scene = () => (
  <>
    <div className="wn-app wn-col" style={{ inset: '36px 36px 34px' }}>
      <div className="wn-bar"><PanelTop /><b>Order page</b><span>Version 1 · Main</span><span className="wn-point"><MousePointer2 />Point</span></div>
      <div className="wn-view">
        <OrderPage button={(
          <span className="wn-order wn-target">
            Place order
            <On at={5.6} still className="wn-order wn-over">Place order</On>
            <On at={1.6} still className="wn-mark"><b>1</b></On>
          </span>
        )} />
      </div>
    </div>
    <On at={1.9} className="wn-bubble" style={{ left: 388, top: 128 }}>
      <div className="wn-bubble-head"><b>1</b><strong>Button</strong><span>“Place order”</span><X /></div>
      <div className="wn-field"><Typed at={2.4} text="Green, like our shop door" /></div>
      <div className="wn-row"><span className="wn-step">Size<Minus /><b>16</b><Plus /></span><span className="wn-step">Corners<Minus /><b>8</b><Plus /></span></div>
      <div className="wn-row wn-fill"><span>Fill</span>{['#7a3f1d', '#2f6b4a', '#e9b44c', '#ffffff', '#1f1a16'].map((c) => <i key={c} style={{ background: c }} />)}<On at={5.5} still className="wn-ring" /></div>
      <div className="wn-row"><kbd>Enter</kbd> keeps<span className="wn-small">Keep</span></div>
    </On>
    <Pointer x={473} y={254} legs={[{ at: 4.4, for: 0.9, x: -350, y: 34 }, { at: 0.4, for: 0.9, x: 190, y: -130 }]} press={[1.45, 5.35]} />
  </>
)

// ───────────── 3 ─────────────

const Card: Scene = () => (
  <>
    <div className="wn-app wn-col wn-pad" style={{ inset: '38px 92px 34px' }}>
      <Who name="Main" accent="clay" note="Lead" />
      <p>The order page is ready: three breads, a total and one button.</p>
      <On at={0.5} className="wn-card">
        <div className="wn-made">
          <div className="wn-thumb"><OrderPage /></div>
          <div><b>Order page</b><p>For orders until Friday evening</p><span>Version 2 · Main</span><span className="wn-check"><Check />Opens cleanly, fits a phone</span></div>
        </div>
        <On at={1.7} className="wn-fact"><CircleCheck className="wn-ok" /><b>Done in 4m 12s</b><span className="wn-ok">Tests passed</span><span>Reviewed by Claude 2</span><ChevronDown /></On>
        <On at={2.9} className="wn-fact wn-doubt"><CircleHelp /><p><b>Not verified:</b> no test covers an order with nothing in it</p><span className="wn-btn wn-btn-sm">Fix it</span></On>
        <On at={3.9} className="wn-acts"><span className="wn-btn wn-btn-first"><GitMerge />Review 3 changes</span><span className="wn-btn wn-btn-quiet"><Undo2 />Undo changes</span></On>
      </On>
    </div>
    <Pointer x={512} y={259} legs={[{ at: 4.6, for: 0.9, x: 100, y: 70 }]} />
  </>
)

// ───────────── 4 ─────────────

const Side: Scene = ({ mac }) => (
  <>
    <div className="wn-app wn-col" style={{ inset: '36px 36px 34px' }}>
      <div className="wn-bar"><Who name="Main" accent="clay" size={16} /><span>order.html</span><span className="wn-state ml-auto"><i />Writing</span></div>
      <div className="wn-code">
        {PAGE.slice(0, 8).map((l, i) => {
          const at = i < 4 ? undefined : 4.5 + (i - 4) * 0.42
          return <On key={i} at={at} still><Line no={i + 1}>{at ? <Typed at={at} per={0.015} text={l} /> : l}</Line></On>
        })}
      </div>
    </div>
    <Keys keys={[alt(mac), 'Enter']} at={0.7} style={{ left: 60, bottom: 54 }} />
    <On at={1.1} className="wn-sheet">
      <div className="wn-sheet-head"><b>On the side</b><span>The work goes on and never sees it</span><X /></div>
      <div className="wn-sheet-body">
        <On at={2.9} still><b>Can people pick a time?</b></On>
        <On at={3.5}><p>Not yet. The page takes orders for Saturday as a whole. A choice of hours would fit above the button.</p><div className="wn-take"><CornerUpLeft />Take into the chat<Copy /></div></On>
      </div>
      <div className="wn-box"><Swap at={2.8} from={<Typed at={1.6} text="Can people pick a time?" className="wn-ink" />} to="Ask while Main works" /><span className="wn-send" data-empty><ArrowUp /></span><On at={1.6} to={2.8} still className="wn-send wn-sending"><ArrowUp /></On></div>
    </On>
  </>
)

// ───────────── 5 ─────────────

const FILES = [['order.html', 'Main', '+6', '−4'], ['style.css', 'Claude 2', '+31', '−28'], ['menu.js', 'ChatGPT', '+3', '−3']]
const Undo: Scene = () => (
  <>
    <div className="wn-app" style={{ inset: '36px 36px 34px' }}>
      <div className="wn-chat" style={{ width: 256 }}>
        <Ask>Make the whole page dark</Ask>
        <Who name="Main" accent="clay" note="Lead" />
        <p>The page is dark now.</p>
        <div className="wn-card wn-card-flat">
          <div className="wn-fact"><CircleCheck className="wn-ok" /><b>Done in 48s</b><ChevronDown /></div>
          <p>3 files changed</p>
          <div className="wn-acts"><Swap at={4.4} from={<span className="wn-btn wn-btn-quiet"><Undo2 />Undo changes</span>} to={<span className="wn-btn wn-btn-quiet"><Redo2 />Bring changes back</span>} /></div>
        </div>
      </div>
      <div className="wn-view wn-view-side"><OrderPage /><On to={4.7} at={0} still className="wn-over"><OrderPage dark /></On></div>
    </div>
    <On at={1.6} to={4.1} className="wn-dialog">
      <h5>Undo changes<X /></h5>
      <p>The files you tick go back to how they were before “Make the whole page dark”. The conversation stays.</p>
      <div className="wn-dialog-line">3 files changed in your project<b>What changed</b></div>
      <ul>{FILES.map(([f, who, a, r]) => <li key={f}><span className="wn-tick"><Check strokeWidth={3} /></span><ChevronRight /><p><b>{f}</b>{who}</p><em className="wn-ok">{a}</em><em className="wn-bad">{r}</em></li>)}</ul>
      <div className="wn-dialog-line">Not covered: files your project ignores. Commits stay.</div>
      <div><span className="wn-btn wn-btn-quiet">Cancel</span><span className="wn-btn wn-btn-first"><Undo2 />Undo 3 files</span></div>
    </On>
    <On at={5.4} className="wn-toast"><Check />3 files are as they were before.<b>Bring them back</b></On>
    <Pointer x={537} y={306} legs={[{ at: 2.8, for: 0.9, x: -395, y: -87 }, { at: 0.4, for: 0.8, x: 150, y: 60 }]} press={[1.3, 3.85]} />
  </>
)

// ───────────── 6 ─────────────

const Quick: Scene = ({ mac }) => (
  <>
    <div className="wn-other" style={{ inset: '34px 60px -14px' }}>
      <div><i /><i /><i /><span>Letter to the market</span></div>
      <article>
        <p>Dear Ms Novak,</p>
        <p>Thank you for the stall by the fountain. People can order ahead for Saturday now, on our own page. A rye loaf costs<u /></p>
      </article>
    </div>
    <On at={1.2} className="wn-quick">
      <On to={3.3} at={0} still className="wn-quick-ask"><Who name="" accent="clay" size={24} /><Typed at={1.7} text="What does a rye loaf cost on our order page?" per={0.032} /><span className="wn-send"><ArrowUp /></span></On>
      <On at={3.4} still className="wn-quick-said">
        <b>What does a rye loaf cost on our order page?</b>
        <On at={3.9}><p>€5.20 for a loaf of 900 g.</p></On>
        <div><span>Ask a follow-up</span><span className="wn-send" data-off><ArrowUp /></span></div>
      </On>
    </On>
    <Keys keys={[alt(mac), 'Shift', 'Space']} at={0.7} style={{ left: 0, right: 0, bottom: 22, justifyContent: 'center' }} />
  </>
)

// ───────────── 7 ─────────────

const Less: Scene = () => (
  <div className="wn-app wn-col wn-rows" style={{ inset: '40px 64px 38px' }}>
    <div>
      <h5>Starts with the right files</h5>
      <div><Who name="Claude 2" accent="violet" note="Test the order page" /></div>
      <div className="wn-chips">{['order.html', 'menu.js', 'order.test.js'].map((f, i) => <On key={f} at={0.5 + i * 0.4}><FileCode2 />{f}</On>)}</div>
    </div>
    <div>
      <h5>Its report is read at once</h5>
      <div className="wn-hand">
        <On at={2.1} still className="wn-pill"><Who name="Claude 2" accent="violet" size={16} /><Check className="wn-ok" />Finished</On>
        <On at={2.7} still className="wn-arrow"><ArrowRight /></On>
        <On at={3} still className="wn-pill"><Who name="Main" accent="clay" size={16} />Reads it</On>
      </div>
    </div>
    <div>
      <h5>Your words get there sooner</h5>
      <div className="wn-bars">
        <span>Before</span><i><b style={{ width: '100%', animationDelay: '1.2s', animationDuration: '1.14s' }} /></i><em className="wn-in wn-still" style={{ animationDelay: '2.3s' }}>0.57 s</em>
        <span>Now</span><i><b data-now style={{ width: '8.8%', animationDelay: '2.6s', animationDuration: '0.1s' }} /></i><em data-now className="wn-in wn-still" style={{ animationDelay: '2.7s' }}>0.05 s</em>
      </div>
      <p>A second message to a ChatGPT agent, in our local test</p>
    </div>
  </div>
)

export const SCENES: Record<ChapterId, Scene> = { watch: Watch, point: Point, card: Card, side: Side, undo: Undo, quick: Quick, less: Less }
