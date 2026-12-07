import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force'
import { Maximize, Minus, Network, Plus } from 'lucide-react'
import { ACCENT } from '@shared/accents'
import type { AccentKey } from '@shared/types'
import type { CortexGraphData, CortexGraphNode, CortexGraphProps } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { Segmented, Spinner } from '../ui'
import { useCortex } from './cortexStore'
import { graphComponent } from './graphHost'

const REGIONS: AccentKey[] = ['clay', 'violet', 'teal', 'amber', 'rose', 'blue', 'slate']

interface N extends SimulationNodeDatum, CortexGraphNode {
  r: number
  c: AccentKey
}
type L = SimulationLinkDatum<N> & { suggested?: boolean }

/** The Graph tab. It mounts the brain component when it is registered (see graphHost.ts) and otherwise draws the same data itself. */
export function GraphTab() {
  const note = useCortex((s) => s.note)
  const open = useCortex((s) => s.open)
  const [mode, setMode] = useState<'local' | 'global'>(note ? 'local' : 'global')
  const [depth, setDepth] = useState<1 | 2 | 3>(2)
  const [data, setData] = useState<CortexGraphData | null>(null)
  const Brain = graphComponent()

  // The brain view lays out the whole library once and does "Around note" and depth itself; the placeholder asks for a part.
  const ask = Brain ? 'whole' : mode === 'local' && note ? `local:${note}:${depth}` : 'global'
  useEffect(() => {
    let live = true
    setData(null)
    void api.cortexGraph(Brain ? { max: 1_000_000, orphans: true } : mode === 'local' && note ? { focus: note, depth } : { max: 450 }).then((d) => live && setData(d), () => live && setData({ nodes: [], edges: [], totals: { notes: 0, links: 0, missing: 0, orphans: 0 } }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask])

  const props: CortexGraphProps | null = data ? { nodes: data.nodes, edges: data.edges, activity: [], focus: mode === 'local' ? note ?? undefined : undefined, depth, mode, colorBy: 'region', onOpen: (p) => open(p) } : null

  return (
    <div className="dark relative h-full overflow-hidden bg-[#0b0b10] text-ink">
      {props &&
        (Brain ? (
          <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Opening the brain…</div>}>
            <Brain {...props} />
          </Suspense>
        ) : (
          <Placeholder {...props} />
        ))}
      {!data && <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Laying out the graph…</div>}
      {Brain && data && (data.totals.missing > 0 || data.totals.orphans > 0) && (
        <div className="pointer-events-none absolute bottom-3 left-3 text-[11.5px] text-ink-3">
          <span className="tabular">{data.totals.missing.toLocaleString()}</span> missing notes · <span className="tabular">{data.totals.orphans.toLocaleString()}</span> orphans in the library
        </div>
      )}
      {!Brain && <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-[12px] bg-surface p-1 shadow-card">
        <Segmented<'local' | 'global'> value={mode} onChange={setMode} options={[{ value: 'local', label: 'Local' }, { value: 'global', label: 'Global' }]} />
        {mode === 'local' && <Segmented<'1' | '2' | '3'> value={String(depth) as '1' | '2' | '3'} onChange={(v) => setDepth(Number(v) as 1 | 2 | 3)} options={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]} />}
      </div>}
      {!Brain && data && (
        <div className="absolute top-[58px] left-3 rounded-[10px] bg-surface/85 px-2.5 py-1.5 text-[11.5px] text-ink-2 shadow-card">
          <span className="tabular">{data.totals.notes.toLocaleString()}</span> {data.totals.notes === 1 ? 'note' : 'notes'} · <span className="tabular">{data.totals.links.toLocaleString()}</span> {data.totals.links === 1 ? 'link' : 'links'} · <span className="tabular">{data.totals.missing}</span> missing {data.totals.missing === 1 ? 'note' : 'notes'} · <span className="tabular">{data.totals.orphans}</span> {data.totals.orphans === 1 ? 'orphan' : 'orphans'}
        </div>
      )}
      {!Brain && data && (
        <div className="absolute right-3 bottom-3 flex max-w-[360px] items-start gap-2 rounded-[10px] bg-surface/90 px-3 py-2 text-[11.5px] leading-snug text-ink-2 shadow-card">
          <Network className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span>A first drawing of your real links. The full graph (WebGL, any size, time slider, what agents read and wrote) arrives with the graph component{mode === 'global' ? `; this view shows the ${data.nodes.length.toLocaleString()} best-connected ${data.nodes.length === 1 ? 'note' : 'notes'}` : ''}.</span>
        </div>
      )}
    </div>
  )
}

function Placeholder({ nodes, edges, focus, onOpen }: CortexGraphProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [hover, setHover] = useState<N | null>(null)
  const view = useRef({ k: 1, x: 0, y: 0 })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const laid = useMemo(() => {
    const regionOf = new Map<string, AccentKey>()
    const freq: Record<string, number> = {}
    for (const n of nodes) if (!n.ghost) freq[n.folder.split('/')[0] || '·'] = (freq[n.folder.split('/')[0] || '·'] || 0) + 1
    const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 6).map((e) => e[0])
    const ns: N[] = nodes.map((n) => ({ ...n, r: n.id === focus ? 9 : n.ghost ? 4 : Math.max(2.2, Math.min(11, 2 + 1.3 * Math.sqrt(n.links + n.inlinks))), c: n.ghost ? 'slate' : REGIONS[Math.min(top.indexOf(n.folder.split('/')[0] || '·') < 0 ? 6 : top.indexOf(n.folder.split('/')[0] || '·'), 6)] }))
    void regionOf
    const ids = new Map(ns.map((n) => [n.id, n]))
    const ls: L[] = edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ source: e.source, target: e.target, suggested: e.suggested }))
    const sim = forceSimulation(ns)
      .force('link', forceLink<N, L>(ls).id((n) => n.id).distance(34).strength(0.35))
      .force('charge', forceManyBody().strength(ns.length > 200 ? -22 : -70))
      .force('collide', forceCollide<N>((n) => n.r + 3))
      .force('x', forceX(0).strength(0.05))
      .force('y', forceY(0).strength(0.06))
      .force('c', forceCenter(0, 0))
      .stop()
    for (let i = 0; i < 260; i++) sim.tick()
    return { ns, ls }
  }, [nodes, edges, focus])

  const toWorld = (px: number, py: number): [number, number] => [(px - size.w / 2 - view.current.x) / view.current.k, (py - size.h / 2 - view.current.y) / view.current.k]

  useEffect(() => {
    const c = cv.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = size.w * dpr
    c.height = size.h * dpr
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    const bg = g.createRadialGradient(size.w / 2, size.h * 0.46, 10, size.w / 2, size.h * 0.46, Math.max(size.w, size.h) * 0.75)
    bg.addColorStop(0, '#15141c')
    bg.addColorStop(1, '#08080b')
    g.fillStyle = bg
    g.fillRect(0, 0, size.w, size.h)
    // fit once
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
    for (const n of laid.ns) { x0 = Math.min(x0, n.x!); x1 = Math.max(x1, n.x!); y0 = Math.min(y0, n.y!); y1 = Math.max(y1, n.y!) }
    const fit = Math.min((size.w - 140) / Math.max(1, x1 - x0), (size.h - 200) / Math.max(1, y1 - y0), 3.4)
    const k = view.current.k * fit
    const ox = size.w / 2 + view.current.x - ((x0 + x1) / 2) * k
    const oy = size.h / 2 + view.current.y - ((y0 + y1) / 2) * k
    const P = (n: N): [number, number] => [ox + n.x! * k, oy + n.y! * k]
    const near = new Set<string>()
    if (hover) for (const l of laid.ls) { const s = (l.source as N).id, t = (l.target as N).id; if (s === hover.id) near.add(t); if (t === hover.id) near.add(s) }
    g.lineCap = 'round'
    for (const l of laid.ls) {
      const a = l.source as N, b = l.target as N
      const [ax, ay] = P(a), [bx, by] = P(b)
      const mx = (ax + bx) / 2 - (by - ay) * 0.12, my = (ay + by) / 2 + (bx - ax) * 0.12
      const hot = hover && (a.id === hover.id || b.id === hover.id)
      g.beginPath()
      g.moveTo(ax, ay)
      g.quadraticCurveTo(mx, my, bx, by)
      if (l.suggested) { g.setLineDash([4, 5]); g.strokeStyle = 'rgba(156,203,255,.7)'; g.lineWidth = 1.2 } else { g.setLineDash(b.ghost || a.ghost ? [2, 4] : []); g.strokeStyle = hot ? `${ACCENT[a.c].from}cc` : `${ACCENT[a.c].from}${laid.ns.length > 200 ? '30' : '48'}`; g.lineWidth = hot ? 1.6 : 0.9 }
      g.stroke()
      g.setLineDash([])
    }
    for (const n of laid.ns) {
      const [x, y] = P(n)
      const dim = hover && n !== hover && !near.has(n.id)
      const col = ACCENT[n.c]
      g.globalAlpha = dim ? 0.3 : 1
      if (n.ghost) {
        g.setLineDash([2, 2]); g.strokeStyle = '#9a9aa6'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.stroke(); g.setLineDash([])
      } else {
        const r = n.r * Math.min(1.6, Math.max(0.8, k))
        const glow = g.createRadialGradient(x, y, 0, x, y, r * 3)
        glow.addColorStop(0, `${col.from}66`); glow.addColorStop(1, `${col.from}00`)
        g.fillStyle = glow; g.beginPath(); g.arc(x, y, r * 3, 0, 7); g.fill()
        const body = g.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r)
        body.addColorStop(0, '#fff'); body.addColorStop(0.3, col.from); body.addColorStop(1, col.to)
        g.fillStyle = body; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill()
        if (n.id === focus) { g.strokeStyle = '#7aa2ff'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, r + 6, 0, 7); g.stroke() }
      }
      g.globalAlpha = 1
    }
    g.font = '500 11.5px "Inter Variable", system-ui, sans-serif'
    g.textAlign = 'center'
    const label = (n: N): void => {
      const [x, y] = P(n)
      const t = n.title.replace(/^\d{4}-\d{2}-\d{2} /, '').slice(0, 30)
      g.lineWidth = 3.5; g.strokeStyle = '#0b0b10'; g.strokeText(t, x, y + n.r * 1.4 + 12)
      g.fillStyle = n.id === focus || n === hover ? '#fff' : '#cfcdc6'; g.fillText(t, x, y + n.r * 1.4 + 12)
    }
    const placed: [number, number][] = []
    const order = [...laid.ns].sort((a, b) => (a.id === focus ? -1 : b.id === focus ? 1 : (hover ? Number(near.has(b.id)) - Number(near.has(a.id)) : 0) || b.links + b.inlinks - (a.links + a.inlinks)))
    let shown = 0
    for (const n of order) {
      if (shown > (laid.ns.length > 150 ? 12 : 22)) break
      const [x, y] = P(n)
      if (n.id !== focus && n !== hover && placed.some(([px, py]) => Math.abs(px - x) < 90 && Math.abs(py - y) < 15)) continue
      placed.push([x, y]); label(n); shown++
    }
    if (hover) label(hover)
  }, [laid, size, hover, tick, focus])

  const pick = (e: React.MouseEvent): N | null => {
    const r = cv.current!.getBoundingClientRect()
    const px = e.clientX - r.left, py = e.clientY - r.top
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
    for (const n of laid.ns) { x0 = Math.min(x0, n.x!); x1 = Math.max(x1, n.x!); y0 = Math.min(y0, n.y!); y1 = Math.max(y1, n.y!) }
    const fit = Math.min((size.w - 140) / Math.max(1, x1 - x0), (size.h - 200) / Math.max(1, y1 - y0), 3.4)
    const k = view.current.k * fit
    const ox = size.w / 2 + view.current.x - ((x0 + x1) / 2) * k
    const oy = size.h / 2 + view.current.y - ((y0 + y1) / 2) * k
    let best: N | null = null, bd = 1e9
    for (const n of laid.ns) { const d = Math.hypot(ox + n.x! * k - px, oy + n.y! * k - py); if (d < Math.max(8, n.r * k) && d < bd) { best = n; bd = d } }
    return best
  }
  void toWorld

  return (
    <div ref={wrap} className="absolute inset-0">
      <canvas
        ref={cv}
        style={{ width: size.w, height: size.h, cursor: hover && !hover.ghost ? 'pointer' : 'default' }}
        onMouseMove={(e) => { const n = pick(e); if (n !== hover) setHover(n) }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => { const n = pick(e); if (n && !n.ghost) onOpen(n.id) }}
        onWheel={(e) => { view.current.k = Math.max(0.4, Math.min(5, view.current.k * (e.deltaY < 0 ? 1.12 : 0.9))); setTick((t) => t + 1) }}
      />
      {hover && !hover.ghost && (
        <div className="pointer-events-none absolute top-[100px] right-3 w-[260px] animate-pop rounded-[12px] bg-raised p-3 shadow-pop">
          <div className="text-[13px] font-semibold">{hover.title.replace(/^\d{4}-\d{2}-\d{2} /, '')}</div>
          <div className="truncate text-[11px] text-ink-3">{hover.folder.replace(/\//g, ' › ') || 'Library'}</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-ink-3"><span className="tabular">{hover.links} links out</span><span className="text-ink-4">·</span><span className="tabular">{hover.inlinks} in</span>{hover.updated && <><span className="text-ink-4">·</span><span>updated {hover.updated}</span></>}</div>
        </div>
      )}
      <div className="absolute top-3 right-3 flex items-center gap-1 rounded-[12px] bg-surface p-1 shadow-card">
        {[[Plus, 1.25], [Minus, 0.8], [Maximize, 0]].map(([I, f], i) => {
          const Icon = I as typeof Plus
          return <button key={i} aria-label={['Zoom in', 'Zoom out', 'Fit'][i]} onClick={() => { view.current = f ? { ...view.current, k: Math.max(0.4, Math.min(5, view.current.k * (f as number))) } : { k: 1, x: 0, y: 0 }; setTick((t) => t + 1) }} className={cn('inline-flex size-7 items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-hover hover:text-ink')}><Icon className="size-[15px]" /></button>
        })}
      </div>
    </div>
  )
}
