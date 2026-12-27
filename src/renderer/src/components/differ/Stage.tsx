// The marks on what changed: on the page as it stands there, or on the document or table drawn with them. Nothing is
// put into the page itself. Held down, a mark shows how it was.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Columns3, Image as Picture, Minus, MoveVertical, Palette, PencilLine, Plus, Scaling, Square, Type, type LucideIcon } from 'lucide-react'
import type { Box, OpenPreview, Shown } from '@shared/preview'
import { howWords, type How, type Place, type Thing } from '@shared/differ/things'
import type { Mark, ShownBlock, ShownRow, View } from '@shared/differ/shown'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Markdown } from '../Markdown'
import { engine, onPage } from '../result/engine'
import type { Fit } from '../result/logic'
import { NOTE } from './note'
import { useDifferUi, type Difference } from './state'

const ICON: Record<How, LucideIcon> = { new: Plus, gone: Minus, moved: MoveVertical, reads: PencilLine, colour: Palette, size: Scaling, type: Type, picture: Picture, frame: Square, layout: Columns3 }

type Side = 'then' | 'now'
/** Where things are drawn, in the pixels of the stage. */
interface Surface {
  area: Box
  where(side: Side, paths: string[]): Promise<(Box | null)[]>
  scroll(side: Side, y: number): Promise<void>
  /** Something moved. */
  watch(cb: () => void): () => void
  /** The old one can be shown. */
  then: boolean
}

const rest = (n: number): Promise<void> => new Promise((r) => { const f = (): void => { if (n-- <= 0) r(); else requestAnimationFrame(f) }; f() })

export function DifferStage({ chatId, shown, d, frame, page, f, stage }: {
  chatId: string; shown: Shown; d: Difference
  /** The page on show now, and the frame that is seen. */
  page: OpenPreview | null; frame: string
  f: Fit; stage: { w: number; h: number }
}) {
  const found = d.found!
  useEffect(() => {
    const down = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || useStore.getState().modal || document.querySelector('[data-radix-popper-content-wrapper] [role="menu"]')) return
      e.preventDefault()
      useDifferUi.setState({ on: false })
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [])
  if (shown.kind === 'page') return frame && page ? <OnPage key={`${d.key}|${frame}`} chatId={chatId} shown={shown} things={found.things} then={found.then} page={page} frame={frame} f={f} /> : null
  if (found.texts) return <OnNote key={d.key} texts={found.texts} things={found.things} stage={stage} />
  return found.view ? <div className="df-doc" data-differ-view>{found.view.kind === 'words' ? <Words key={d.key} view={found.view} things={found.things} /> : <Sheets key={d.key} view={found.view} things={found.things} />}</div> : null
}

// ───────────── a page ─────────────

const selector = (p: string): string => ['body', ...p.split('.').filter(Boolean).map((n) => `:nth-child(${n})`)].join('>')

function OnPage({ chatId, shown, things, then, page, frame, f }: { chatId: string; shown: Shown; things: Thing[]; then: string; page: OpenPreview; frame: string; f: Fit }) {
  const [old, setOld] = useState<{ id: string; src: string } | null>(null)
  const [there, setThere] = useState(false)
  const el = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    let live = true, id = ''
    void api.timeThing(chatId, then, shown.id).then((t) => {
      if (t.open) id = t.open.id
      if (!live) { if (id) void api.previewClose(id).catch(() => undefined); return }
      // That moment is how things are now: the page of now is opened once more.
      if (t.open || t.same) setOld(t.open || page)
    }, () => undefined)
    return () => { live = false; if (id) void api.previewClose(id).catch(() => undefined) }
  }, [chatId, then, shown.id])
  const surface = useMemo<Surface>(() => {
    const at = (b: Box): Box => ({ x: f.x + b.x * f.scale, y: f.y + b.y * f.scale, w: b.w * f.scale, h: b.h * f.scale })
    return {
      area: { x: f.x, y: f.y, w: f.w * f.scale, h: f.h * f.scale }, then: there,
      where: async (side, paths) => {
        const id = side === 'now' ? frame : old?.id
        if (!id) return paths.map(() => null)
        const parts: string[][] = []
        for (let i = 0; i < paths.length; i += 40) parts.push(paths.slice(i, i + 40))
        return (await Promise.all(parts.map(async (l) => (await engine().where(id, l.map(selector))) || l.map(() => null)))).flat().map((b) => b && at(b))
      },
      scroll: async (side, y) => { const id = side === 'now' ? frame : old?.id; if (id) await engine().scroll(id, { x: 0, y: y / f.scale }) },
      watch: (cb) => onPage(() => document.querySelector<HTMLIFrameElement>(`iframe[data-preview="${CSS.escape(frame)}"]`), cb),
    }
  }, [frame, old, there, f])
  return (
    <Marks things={things} surface={surface} old={old && (
      <iframe ref={el} data-preview={old.id} src={old.src} title={`${shown.title}, before`} tabIndex={-1} sandbox={engine().sandbox} referrerPolicy="no-referrer" onLoad={() => setThere(true)}
        className="block border-0 bg-white" style={{ width: f.w, height: f.h, transform: f.scale === 1 ? undefined : `scale(${f.scale})`, transformOrigin: '0 0' }} />
    )} />
  )
}

// ───────────── a note ─────────────

function OnNote({ texts, things, stage }: { texts: { then: string; now: string }; things: Thing[]; stage: { w: number; h: number } }) {
  const now = useRef<HTMLDivElement>(null), then = useRef<HTMLDivElement>(null)
  const surface = useMemo<Surface>(() => ({
    area: { x: 0, y: 0, w: stage.w, h: stage.h }, then: true,
    where: async (side, paths) => {
      const box = (side === 'now' ? now : then).current, top = box?.firstElementChild, o = box?.getBoundingClientRect()
      return paths.map((p) => {
        let e: Element | null | undefined = top
        for (const n of p.split('.').filter(Boolean)) e = e?.children[Number(n) - 1]
        const r = e?.getBoundingClientRect()
        return r && o ? { x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height } : null
      })
    },
    scroll: async (side, y) => { (side === 'now' ? now : then).current?.scrollBy({ top: y }) },
    watch: (cb) => { const b = now.current; b?.addEventListener('scroll', cb, { passive: true }); return () => b?.removeEventListener('scroll', cb) },
  }), [stage.w, stage.h])
  const text = (t: string, ref: typeof now): ReactNode => <div ref={ref} className="h-full overflow-y-auto bg-surface"><article className={NOTE}><Markdown text={t} /></article></div>
  return (
    <div className="df-doc" data-differ-view>
      {text(texts.now, now)}
      <Marks things={things} surface={surface} old={text(texts.then, then)} />
    </div>
  )
}

// ───────────── the marks ─────────────

const MOST = 120, EACH = 40, TALL = 22
const keyOf = (t: number, i: number): string => `${t}.${i}`
interface Seen { t: number; i: number; box: Box; /** What is gone: a line where it stood. */ line?: 'across' | 'down' }

function Marks({ things, surface, old }: { things: Thing[]; surface: Surface; old: ReactNode }) {
  const [boxes, setBoxes] = useState<Seen[] | null>(null)
  const [held, setHeld] = useState<{ t: number; i: number; box: Box | null } | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const places = useMemo(() => {
    const out: { t: number; i: number; p: Place }[] = []
    things.forEach((x, t) => x.places.slice(0, EACH).forEach((p, i) => { if (out.length < MOST && (p.now !== undefined || p.by !== undefined)) out.push({ t, i, p }) }))
    return out
  }, [things])
  const { area } = surface

  const asking = useRef(false), again = useRef(false), first = useRef(true)
  const look = useCallback(async (): Promise<void> => {
    if (asking.current) { again.current = true; return }
    asking.current = true
    do {
      again.current = false
      // Beside what is gone: does the next one stand under it or to its right?
      const next = (p: string): string => { const l = p.split('.'); return [...l.slice(0, -1), Number(l[l.length - 1]) + 1].join('.') }
      const ask = places.flatMap(({ p }) => (p.now !== undefined ? [p.now] : [p.by!, next(p.by!)]))
      const got = await surface.where('now', ask)
      const out: Seen[] = []
      let k = 0
      for (const { t, i, p } of places) {
        if (p.now !== undefined) { const b = got[k++]; if (b && b.w > 0 && b.h > 0) out.push({ t, i, box: b }); continue }
        const [b, n] = [got[k++], got[k++]]
        if (!b) continue
        const beside = !!n && n.x > b.x + b.w * 0.5 && n.y < b.y + b.h * 0.6
        const gap = (a: number, z: number | undefined): number => (z !== undefined && z > a && z - a < 80 ? (a + z) / 2 : a + 2)
        out.push(beside ? { t, i, line: 'down', box: { x: p.side === 'before' ? b.x - 3 : gap(b.x + b.w, n!.x), y: b.y, w: 0, h: b.h } } : { t, i, line: 'across', box: { x: b.x, y: p.side === 'before' ? b.y - 3 : gap(b.y + b.h, n?.y), w: Math.max(40, b.w), h: 0 } })
      }
      setBoxes(out)
      // The first of them comes into sight.
      if (first.current && out.length) {
        first.current = false
        const sees = (b: Box): boolean => b.y + b.h > area.y + 4 && b.y < area.y + area.h - 30
        if (!out.some((s) => sees(s.box))) { await surface.scroll('now', out[0].box.y - area.y - area.h / 3); again.current = true }
      }
      await rest(0)
    } while (again.current)
    asking.current = false
  }, [places, surface])
  useEffect(() => { void look(); const off = surface.watch(() => void look()), t = setInterval(() => void look(), 900); return () => { off(); clearInterval(t) } }, [look, surface])

  const inView = (b: Box): boolean => b.x + b.w >= area.x && b.x <= area.x + area.w && b.y + b.h > area.y + 2 && b.y < area.y + area.h - 2
  // Two marks at one place are one ring, with what both say.
  const { rings, chips, above, below } = useMemo(() => {
    const rings: Seen[] = [], chips: { t: number; i: number; x: number; y: number; w: number; label: string; how: How; small: boolean; right?: number }[] = []
    let above = 0, below = 0
    const list = boxes || []
    // Many at once on small things: only the sign, so that the words of the page stay readable. Pointed at, it says the rest.
    const many = new Set(list.filter((s) => inView(s.box)).map((s) => s.t)).size > 3
    things.forEach((x, t) => {
      const mine = list.filter((s) => s.t === t), here = mine.filter((s) => inView(s.box))
      if (!here.length) { if (mine.length) { if (mine[0].box.y < area.y + area.h / 2) above++; else below++ } return }
      for (const s of here) if (!rings.some((r) => r.line === s.line && Math.abs(r.box.x - s.box.x) + Math.abs(r.box.y - s.box.y) + Math.abs(r.box.w - s.box.w) + Math.abs(r.box.h - s.box.h) < 3)) rings.push(s)
      const s = here[0], label = howWords(x.how), full = label.length * 6.4 + 30, small = many && !s.line && s.box.w < full * 1.4, w = small ? TALL : full
      // Off its right corner: words begin on the left, and what stands above it stays readable.
      const side = Math.max(area.x + 4, Math.min(s.box.x + s.box.w - 14, area.x + area.w - w - 18))
      let cx = side, cy = s.box.y - TALL - (s.line ? -TALL / 2 : 5)
      if (s.line === 'down') cy = s.box.y - TALL - 2
      if (cy < area.y + 4) cy = s.line ? area.y + 4 : Math.max(area.y + 4, Math.min(s.box.y + 4, area.y + area.h - TALL - 4))
      for (let n = 0; n < 12; n++) {
        const hit = chips.find((c) => c.x < cx + w + 3 && cx < c.x + c.w + 3 && c.y < cy + TALL + 3 && cy < c.y + TALL + 3)
        if (!hit) break
        if (hit.x + hit.w + 4 + w < area.x + area.w) cx = hit.x + hit.w + 4; else { cx = side; cy = hit.y + TALL + 4 }
      }
      chips.push({ t, i: s.i, x: cx, y: cy, w, label, how: x.how[0], small, right: small && cx + full > area.x + area.w - 8 ? area.x + area.w - cx - w : undefined })
    })
    return { rings, chips, above, below }
  }, [boxes, things, area.x, area.y, area.w, area.h])

  // The old one is scrolled so that it stands where the mark is, and then shown.
  const turn = useRef(0)
  const hold = async (t: number, i: number): Promise<void> => {
    if (!surface.then) return
    const n = ++turn.current, p = things[t].places[i], here = boxes?.find((s) => s.t === t && s.i === i)?.box
    let box: Box | null = null
    if (p.then !== undefined && here) {
      box = (await surface.where('then', [p.then]))[0]
      if (box) { await surface.scroll('then', box.y - here.y); await rest(1); box = (await surface.where('then', [p.then]))[0] }
    } else if (here && p.now !== undefined) {
      // It was not there: the same stretch of the page without it.
      const [a, b] = [(await surface.where('now', ['']))[0], (await surface.where('then', ['']))[0]]
      if (a && b) { await surface.scroll('then', b.y - a.y); await rest(1) }
    }
    if (turn.current === n) setHeld({ t, i, box })
  }
  const drop = useCallback((): void => { turn.current++; setHeld(null) }, [])
  useEffect(() => { window.addEventListener('blur', drop); window.addEventListener('pointerup', drop); return () => { window.removeEventListener('blur', drop); window.removeEventListener('pointerup', drop) } }, [drop])
  const go = (up: boolean): void => {
    const far = (boxes || []).filter((s) => !inView(s.box) && (up ? s.box.y < area.y : s.box.y > area.y)).sort((a, b) => (up ? b.box.y - a.box.y : a.box.y - b.box.y))[0]
    if (far) void surface.scroll('now', far.box.y - area.y - area.h / 3).then(look)
  }
  const ring = (b: Box): React.CSSProperties => { const o = 3, x = Math.max(area.x + 3, b.x - o), y = b.y - o; return { left: x - area.x, top: y - area.y, width: Math.min(area.x + area.w - 3, b.x + b.w + o) - x, height: b.h + o * 2 } }
  return (
    <div ref={layer} className="df-marks" data-differ-marks={boxes ? rings.length : ''} style={{ left: area.x, top: area.y, width: area.w, height: area.h }}>
      <div className={cn('df-old', held && 'df-old-on')} aria-hidden={!held}>{old}</div>
      {!held && rings.map((s) => s.line
        ? <i key={keyOf(s.t, s.i)} className="df-line-gone" data-way={s.line} style={{ left: s.box.x - area.x, top: s.box.y - area.y, width: s.box.w || undefined, height: s.box.h || undefined }} />
        : <i key={keyOf(s.t, s.i)} className="df-ring" data-how={things[s.t].how[0]} style={ring(s.box)} />)}
      {held?.box && <i className="df-ring" data-then style={ring(held.box)} />}
      {chips.map((c) => <Chip key={c.t} how={c.how} label={held?.t === c.t ? (things[c.t].how[0] === 'new' ? 'Not there then' : 'Then') : c.label} away={!!held && held.t !== c.t} small={c.small && held?.t !== c.t} style={{ ...(c.right === undefined ? { left: c.x - area.x } : { right: c.right }), top: c.y - area.y }} onHold={surface.then ? () => void hold(c.t, c.i) : undefined} onDrop={drop} />)}
      {!held && above > 0 && <button type="button" className="df-more" data-way="up" onClick={() => go(true)}><ArrowUp /> {above} more</button>}
      {!held && below > 0 && <button type="button" className="df-more" data-way="down" onClick={() => go(false)}><ArrowDown /> {below} more</button>}
    </div>
  )
}

function Chip({ how, label, away, small, style, onHold, onDrop }: { how: How; label: string; away?: boolean; small?: boolean; style?: React.CSSProperties; onHold?(): void; onDrop?(): void }) {
  const Icon = ICON[how]
  const key = (e: KeyboardEvent): void => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) onHold?.() } }
  return (
    <button
      type="button" className="df-chip" data-how={how} data-away={away || undefined} data-small={small || undefined} style={style} aria-label={onHold ? `${label}. Hold to see how it was.` : label} title={onHold ? 'Hold to see how it was' : undefined}
      onPointerDown={(e: PointerEvent) => { if (!e.button) onHold?.() }} onKeyDown={key} onKeyUp={onDrop} onBlur={onDrop} onContextMenu={(e) => e.preventDefault()}
    ><Icon aria-hidden /><span>{label}</span></button>
  )
}

// ───────────── documents and tables ─────────────

/** Shows what it was while its mark is held; the first place of each thing carries the word. */
function useHeld(): { held: number | null; hold(t: number): () => void; drop(): void } {
  const [held, setHeld] = useState<number | null>(null)
  const drop = useCallback(() => setHeld(null), [])
  useEffect(() => { window.addEventListener('pointerup', drop); window.addEventListener('blur', drop); return () => { window.removeEventListener('pointerup', drop); window.removeEventListener('blur', drop) } }, [drop])
  return { held, hold: (t) => () => setHeld(t), drop }
}
/** Marks out of sight in a document: how many above and below, and the way to the next. */
function More({ of }: { of: React.RefObject<HTMLDivElement | null> }) {
  const [n, setN] = useState({ above: 0, below: 0 })
  const chips = (): { up: number[]; down: number[] } => {
    const box = of.current, a = box?.getBoundingClientRect(), up: number[] = [], down: number[] = []
    if (box && a) for (const c of box.querySelectorAll('.df-chip:not(thead *)')) { const r = c.getBoundingClientRect(); if (r.bottom < a.top + (box.querySelector('thead')?.clientHeight || 4)) up.push(r.top - a.top); else if (r.top > a.bottom - 14) down.push(r.top - a.top) }
    return { up, down }
  }
  useEffect(() => {
    const box = of.current
    if (!box) return
    const look = (): void => { const c = chips(); setN((v) => (v.above === c.up.length && v.below === c.down.length ? v : { above: c.up.length, below: c.down.length })) }
    look()
    box.addEventListener('scroll', look, { passive: true })
    const ro = new ResizeObserver(look)
    ro.observe(box)
    return () => { box.removeEventListener('scroll', look); ro.disconnect() }
  })
  const go = (up: boolean): void => { const c = chips(), y = up ? Math.max(...c.up) : Math.min(...c.down); if (Number.isFinite(y)) of.current!.scrollBy({ top: y - of.current!.clientHeight / 3 }) }
  return (
    <>
      {n.above > 0 && <button type="button" className="df-more" data-way="up" onClick={() => go(true)}><ArrowUp /> {n.above} more</button>}
      {n.below > 0 && <button type="button" className="df-more" data-way="down" onClick={() => go(false)}><ArrowDown /> {n.below} more</button>}
    </>
  )
}

function useFirst(): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current, one = box?.querySelector('[data-how]')
    if (!box || !one) return
    const a = box.getBoundingClientRect(), b = one.getBoundingClientRect()
    if (b.top > a.bottom - 60) box.scrollTop += b.top - a.top - a.height / 3
    if (b.right > a.right - 40) box.scrollLeft += b.right - a.right + 80
  }, [])
  return ref
}

function Bits({ s, bits }: { s: string; bits?: [number, number][] }) {
  if (!bits?.length) return <>{s}</>
  const out: ReactNode[] = []
  let at = 0
  for (const [a, b] of bits) { out.push(s.slice(at, a), <mark key={a} className="df-word">{s.slice(a, b)}</mark>); at = b }
  return <>{out}{s.slice(at)}</>
}

function Words({ view, things }: { view: Extract<View, { kind: 'words' }>; things: Thing[] }) {
  const { held, hold, drop } = useHeld()
  const ref = useFirst()
  const said = new Set<number>()
  const chip = (m: Mark | undefined): ReactNode => {
    if (!m || said.has(m.t)) return null
    said.add(m.t)
    const old = m.was !== undefined
    return <Chip how={m.how} label={held === m.t ? 'Then' : howWords(things[m.t].how)} onHold={old ? hold(m.t) : undefined} onDrop={drop} />
  }
  const groups: (ShownBlock | ShownBlock[])[] = []
  for (const b of view.blocks) { const g = groups[groups.length - 1]; if (b.cells && Array.isArray(g) && g[0].of === b.of) g.push(b); else groups.push(b.cells ? [b] : b) }
  const text = (s: string, m?: Mark, bits?: [number, number][]): ReactNode => (held !== null && m?.t === held && m.was !== undefined ? m.was : <Bits s={s} bits={bits} />)
  return (
    <><div ref={ref} className="h-full overflow-y-auto">
      <article className="df-words selectable">
        {groups.map((g, i) => {
          if (!Array.isArray(g)) return <div key={i} className="df-block" data-k={g.k} data-level={g.level} data-how={g.m?.how} data-then={(held !== null && g.m?.t === held) || undefined}>{chip(g.m)}<p>{text(g.s, g.m, g.bits)}</p></div>
          return (
            <table key={i} className="df-table"><tbody>{g.map((r, k) => (
              <tr key={k} data-how={r.m?.how}>
                {r.cells!.map((c, x) => <td key={x} data-how={c.m?.how} data-then={(held !== null && c.m?.t === held) || undefined}>{x === 0 && chip(r.m)}{chip(c.m)}{text(c.s, c.m)}</td>)}
              </tr>
            ))}</tbody></table>
          )
        })}
      </article>
    </div><More of={ref} /></>
  )
}

function Sheets({ view, things }: { view: Extract<View, { kind: 'table' }>; things: Thing[] }) {
  const [on, setOn] = useState(() => Math.max(0, view.sheets.findIndex((s) => s.m || s.cols.some(Boolean) || s.rows.some((r) => r.m || r.c.some((c) => c.m)))))
  const { held, hold, drop } = useHeld()
  const ref = useFirst()
  const s = view.sheets[Math.min(on, view.sheets.length - 1)]
  const said = new Set<number>()
  const chip = (m: Mark | null | undefined): ReactNode => {
    if (!m || said.has(m.t)) return null
    said.add(m.t)
    return <Chip how={m.how} label={held === m.t ? 'Then' : howWords(things[m.t].how)} onHold={things[m.t].how[0] === 'reads' ? hold(m.t) : undefined} onDrop={drop} />
  }
  const count = (x: (typeof view.sheets)[number]): number => new Set([x.m?.t, ...x.cols.map((c) => c?.t), ...x.rows.flatMap((r) => [r.m?.t, ...r.c.map((c) => c.m?.t)])].filter((t) => t !== undefined)).size
  // What is meant is said at the head of its column, or of its row.
  const head = s.rows.find((r) => r.head)
  const row = (r: ShownRow, k: number): ReactNode => r.skip
    ? <tr key={k} className="df-skip"><td colSpan={s.cols.length + 1}>{r.skip === 1 ? '1 row is the same' : `${r.skip.toLocaleString()} rows are the same`}</td></tr>
    : (
      <tr key={k} data-how={r.m?.how}>
        <th scope="row">{chip(r.m) || r.n}</th>
        {r.c.map((c, x) => {
          const m = c.m || undefined, then = held !== null && m?.t === held && m.was !== undefined
          return <td key={x} data-how={m?.how} data-col={s.cols[x]?.how} data-then={then || undefined} className={cn(/^[-−]?[\d.,\s%€$£]+$/.test(c.s) && 'tabular text-right')}>{(!s.cols[x] || r.head) && chip(m)}{then ? m!.was || '–' : c.s}</td>
        })}
      </tr>
    )
  return (
    <div className="flex h-full flex-col">
      {view.sheets.length > 1 && <div className="df-tabs" role="tablist">{view.sheets.map((x, i) => { const n = count(x); return <button key={i} type="button" role="tab" aria-selected={i === on} onClick={() => setOn(i)}>{x.name || `Sheet ${i + 1}`}{n > 0 && <span className="df-n">{n}</span>}</button> })}</div>}
      <div ref={ref} key={on} className="min-h-0 flex-1 overflow-auto">
        <table className="df-sheet selectable">
          <thead>
            {(s.m || s.cols.some(Boolean)) && <tr className="df-over"><th>{chip(s.m)}</th>{s.cols.map((c, i) => <th key={i}>{chip(c)}</th>)}</tr>}
            {head && row(head, -1)}
          </thead>
          <tbody>{s.rows.map((r, k) => (r === head ? null : row(r, k)))}</tbody>
        </table>
        {s.more && <p className="px-3 py-2 text-[12px] text-ink-3">There is more. Open the file for the rest.</p>}
      </div>
      <More key={`m${on}`} of={ref} />
    </div>
  )
}
