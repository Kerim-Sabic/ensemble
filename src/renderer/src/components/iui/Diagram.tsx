// Flow and tree diagrams with an automatic layered layout: each node goes one layer after
// whatever leads to it, layers are ordered to keep links from crossing, and links are drawn as
// soft curves with a small arrow.
import { useMemo, useState } from 'react'
import type { DiagramBlock } from '@shared/iui'
import { Notes, Sheet } from './kit'
import { fit, seriesColor, textWidth, useWidth } from './Chart'
import { LABEL_H, links, NODE_H } from './links'

const PAD_X = 14
const MIN_W = 72
const MAX_W = 240
const GAP_LAYER = 64
const GAP_NODE = 16
/** Longer words on a link are cut short; the whole is in its title. */
const MAX_LABEL = 190

type Placed = { id: string; label: string; text: string; group?: string; x: number; y: number; w: number; layer: number }

export function layout(b: DiagramBlock, direction: 'right' | 'down' = b.direction): { nodes: Placed[]; width: number; height: number } {
  const ids = b.nodes.map((n) => n.id)
  const out = new Map<string, string[]>(ids.map((id) => [id, []]))
  const into = new Map<string, string[]>(ids.map((id) => [id, []]))
  // Links that would close a loop are left out of the layering (they are still drawn).
  const state = new Map<string, number>()
  const forward: { from: string; to: string }[] = []
  const visit = (id: string): void => {
    state.set(id, 1)
    for (const e of b.edges) {
      if (e.from !== id) continue
      const s = state.get(e.to) || 0
      if (s === 1) continue
      forward.push(e)
      if (s === 0) visit(e.to)
    }
    state.set(id, 2)
  }
  const roots = ids.filter((id) => !b.edges.some((e) => e.to === id))
  for (const r of roots.length ? roots : ids.slice(0, 1)) if (!state.get(r)) visit(r)
  for (const id of ids) if (!state.get(id)) visit(id)
  for (const e of forward) {
    if (!out.get(e.from)!.includes(e.to)) out.get(e.from)!.push(e.to)
    if (!into.get(e.to)!.includes(e.from)) into.get(e.to)!.push(e.from)
  }
  // Longest path from a start.
  const layer = new Map<string, number>()
  const order: string[] = []
  const indeg = new Map(ids.map((id) => [id, into.get(id)!.length]))
  const queue = ids.filter((id) => indeg.get(id) === 0)
  while (queue.length) {
    const id = queue.shift()!
    order.push(id)
    for (const t of out.get(id)!) {
      layer.set(t, Math.max(layer.get(t) || 0, (layer.get(id) || 0) + 1))
      indeg.set(t, indeg.get(t)! - 1)
      if (indeg.get(t) === 0) queue.push(t)
    }
  }
  for (const id of ids) if (!layer.has(id)) layer.set(id, 0)
  const layers: string[][] = []
  for (const id of ids) {
    const l = layer.get(id)!
    ;(layers[l] ||= []).push(id)
  }
  for (let i = 0; i < layers.length; i++) layers[i] ||= []
  // A few sweeps of the barycentre rule keep links from crossing.
  const pos = new Map<string, number>()
  const index = (): void => layers.forEach((L) => L.forEach((id, i) => pos.set(id, i)))
  index()
  const bary = (id: string, nbrs: string[]): number => (nbrs.length ? nbrs.reduce((t, n) => t + (pos.get(n) || 0), 0) / nbrs.length : pos.get(id) || 0)
  for (let sweep = 0; sweep < 6; sweep++) {
    const down = sweep % 2 === 0
    const range = down ? layers.map((_, i) => i).slice(1) : layers.map((_, i) => i).slice(0, -1).reverse()
    for (const i of range) {
      layers[i].sort((a, c) => bary(a, down ? into.get(a)! : out.get(a)!) - bary(c, down ? into.get(c)! : out.get(c)!))
      layers[i].forEach((id, k) => pos.set(id, k))
    }
  }
  const byId = new Map(b.nodes.map((n) => [n.id, n]))
  const across = direction === 'right'
  // A node with a group wears a dot before its name, which needs room of its own.
  const sizes = new Map(ids.map((id) => [id, Math.max(MIN_W, Math.min(MAX_W, textWidth(byId.get(id)!.label, 12.5, 500) + PAD_X * 2 + (byId.get(id)!.group ? 12 : 0)))]))
  // Along the flow: each layer is as deep as its widest node (across) or one node tall (down).
  const depth = layers.map((L) => (across ? Math.max(...L.map((id) => sizes.get(id)!), MIN_W) : NODE_H))
  // Down the page, links that part or meet need their words beside each other: the boxes stand as far apart as the words are wide.
  const worded = new Map<string, number>()
  if (!across)
    for (const e of forward) {
      const said = b.edges.find((x) => x.from === e.from && x.to === e.to && x.label)?.label
      const own = out.get(e.from)!.length > 1 ? e.to : into.get(e.to)!.length > 1 ? e.from : undefined
      if (said && own) worded.set(own, Math.max(worded.get(own) || 0, Math.min(MAX_LABEL, textWidth(said, 10.5)) + 12))
    }
  const slot = (id: string): number => (across ? NODE_H : Math.max(sizes.get(id)!, worded.get(id) || 0))
  const lane = layers.map((L) => L.reduce((t, id) => t + slot(id) + GAP_NODE, -GAP_NODE))
  const span = Math.max(...lane)
  // Between two layers there is room for the words on the links that cross it: across, their width; down, a line for them.
  const at0 = new Map(layers.flatMap((L, i) => L.map((id) => [id, i] as const)))
  const gaps = layers.map((_, i) => {
    const words = b.edges.filter((e) => e.label && at0.get(e.from) === i && at0.get(e.to) === i + 1).map((e) => e.label!)
    if (!words.length) return across ? GAP_LAYER : GAP_LAYER - 18
    // Two links the same way between the same two boxes share a line, their words one under the other.
    const same = new Map<string, number>()
    for (const e of b.edges) if (e.label && at0.get(e.from) === i && at0.get(e.to) === i + 1) same.set(`${e.from}>${e.to}`, (same.get(`${e.from}>${e.to}`) || 0) + 1)
    const most = Math.min(4, Math.max(...same.values()))
    return across ? Math.max(GAP_LAYER, Math.min(MAX_LABEL, Math.max(...words.map((w) => textWidth(w, 10.5)))) + 34) : GAP_LAYER + 4 + (most - 1) * (LABEL_H + 3)
  })
  const nodes: Placed[] = []
  let at = 0
  layers.forEach((L, li) => {
    let off = (span - lane[li]) / 2
    for (const id of L) {
      const n = byId.get(id)!
      const w = sizes.get(id)!
      const x = across ? at + (depth[li] - w) / 2 : off + (slot(id) - w) / 2
      const y = across ? off : at
      nodes.push({ id, label: n.label, text: fit(n.label, w - PAD_X * 2 - (n.group ? 12 : 0) + 2, 12.5), group: n.group, x, y, w, layer: li })
      off += slot(id) + GAP_NODE
    }
    at += depth[li] + gaps[li]
  })
  const end = at - gaps[gaps.length - 1]
  const width = across ? end : span
  const height = across ? span : end
  return { nodes, width: Math.max(width, 1), height: Math.max(height, NODE_H) }
}

export function Diagram({ block, notes }: { block: DiagramBlock; notes?: string[] }) {
  const [box, avail] = useWidth<HTMLDivElement>()
  // The way the model asked for, unless the other way fits the space much better.
  const { nodes, drawn, box: room } = useMemo(() => {
    const draw = (way: 'right' | 'down') => {
      const l = layout(block, way)
      const { links: drawn, box } = links(block.edges, l.nodes, way === 'right', (t) => {
        const text = fit(t, MAX_LABEL, 10.5)
        return { text, w: textWidth(text, 10.5) }
      })
      return { nodes: l.nodes, drawn, box }
    }
    const want = draw(block.direction)
    const alt = draw(block.direction === 'right' ? 'down' : 'right')
    const fitOf = (d: typeof want): number => (avail ? Math.min(1, avail / (d.box.x1 - d.box.x0 + 12)) : 1)
    return fitOf(want) < 0.92 && fitOf(alt) > fitOf(want) + 0.08 ? alt : want
  }, [block, avail])
  const [hover, setHover] = useState<string | null>(null)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const groups = [...new Set(nodes.map((n) => n.group).filter(Boolean))] as string[]
  const pad = 6
  const edges = drawn.map((e) => ({ ...e, on: !hover || hover === e.from || hover === e.to }))
  const W = room.x1 - room.x0 + pad * 2
  const H = room.y1 - room.y0 + pad * 2
  // Wider than the space: drawn smaller, down to three quarters, then it scrolls.
  const scale = avail ? Math.max(0.75, Math.min(1, avail / W)) : 1
  const story = block.edges.map((e) => `${byId.get(e.from)?.label} to ${byId.get(e.to)?.label}${e.label ? ` (${e.label})` : ''}`).join('; ')
  return (
    <Sheet title={block.title} label="Diagram">
      <div ref={box} className="-mx-1 overflow-x-auto px-1 pb-1">
        <svg width={W * scale} height={H * scale} viewBox={`${room.x0 - pad} ${room.y0 - pad} ${W} ${H}`} role="img" aria-label={`${block.kind === 'tree' ? 'Tree' : 'Flow'} diagram${block.title ? `: ${block.title}` : ''}. ${nodes.length} nodes. ${story}`} className="mx-auto block">
          <defs>
            <marker id="iui-arrow" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M1,1 L7,4 L1,7" fill="none" stroke="var(--ink-3)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          {edges.map((e) => (
            <path key={e.key} d={e.d} fill="none" stroke={e.on && hover ? 'var(--ink-2)' : 'var(--ink-4)'} strokeWidth={e.on && hover ? 1.6 : 1.25} markerEnd="url(#iui-arrow)" opacity={e.on ? 1 : 0.35} style={{ transition: 'opacity .15s, stroke .15s' }} />
          ))}
          {edges.map((e) =>
            e.label ? (
              <g key={`l${e.key}`} opacity={e.on ? 1 : 0.35}>
                <title>{e.whole}</title>
                <rect x={e.mx - e.lw / 2} y={e.my - LABEL_H / 2} width={e.lw} height={LABEL_H} rx={5} fill="var(--surface)" stroke="var(--line)" />
                <text x={e.mx} y={e.my} dy="0.34em" textAnchor="middle" fontSize={10.5} fill="var(--ink-2)">
                  {e.label}
                </text>
              </g>
            ) : null,
          )}
          {nodes.map((n) => {
            const g = n.group ? groups.indexOf(n.group) : -1
            const on = !hover || hover === n.id || block.edges.some((e) => (e.from === hover && e.to === n.id) || (e.to === hover && e.from === n.id))
            return (
              <g key={n.id} transform={`translate(${n.x},${n.y})`} onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)} opacity={on ? 1 : 0.45} style={{ transition: 'opacity .15s' }}>
                <title>{n.label}</title>
                <rect width={n.w} height={NODE_H} rx={9} fill={g >= 0 ? `color-mix(in oklab, ${seriesColor(g)} 10%, var(--surface))` : 'var(--surface-2)'} stroke={hover === n.id ? 'var(--ink-3)' : g >= 0 ? `color-mix(in oklab, ${seriesColor(g)} 45%, transparent)` : 'var(--line-2)'} strokeWidth={1} />
                {g >= 0 && <circle cx={11} cy={NODE_H / 2} r={3} fill={seriesColor(g)} />}
                <text x={n.w / 2 + (g >= 0 ? 6 : 0)} y={NODE_H / 2} dy="0.35em" textAnchor="middle" fontSize={12.5} fontWeight={500} fill="var(--ink)">
                  {n.text}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      {groups.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1">
          {groups.map((g, i) => (
            <span key={g} className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
              <span className="size-2 rounded-full" style={{ background: seriesColor(i) }} />
              {g}
            </span>
          ))}
        </div>
      )}
      <Notes facts={notes} />
    </Sheet>
  )
}
