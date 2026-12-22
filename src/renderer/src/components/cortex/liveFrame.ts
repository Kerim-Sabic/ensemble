// Where a study's neurons stand while it grows. A place is given out once, by what had happened up to then, so
// nothing already on screen moves when more arrives, and a replay puts every neuron where it was seen live.
import { latestDrafts, sourceLabel, type LiveCheck, type LiveDraft, type LiveLine, type LiveLink, type LivePerson, type LiveSource, type LiveStudy } from '../../../../shared/live-study'

export type LiveKind = 'study' | 'agent' | 'source' | 'line' | 'note' | 'skill'
export interface LiveNode {
  id: string
  kind: LiveKind
  x: number
  y: number
  side: 'center' | 'below' | 'right'
  label: string
  /** The moment it appeared: what is new is told from what was there. */
  born: number
  small?: boolean
  /** A source on the skill's list: its number there. */
  n?: number
  /** Listed by the skill, and nobody was seen opening it. */
  unopened?: boolean
  bad?: boolean
  /** Part of a skill that passed its check. */
  firm?: boolean
  /** Read, but not on the skill's list. */
  quiet?: boolean
  saved?: boolean
  person?: LivePerson
  source?: LiveSource
  line?: LiveLine
  link?: LiveLink
}
export type LiveEdgeKind = 'agent' | 'opened' | 'listed' | 'part' | 'cites' | 'read' | 'shared' | 'saved'
export interface LiveEdge { id: string; a: LiveNode; b: LiveNode; kind: LiveEdgeKind; bad?: boolean; firm?: boolean }
export interface LiveFrame {
  nodes: LiveNode[]
  edges: LiveEdge[]
  draft?: LiveDraft
  check?: LiveCheck
  /** How many are in the lists but not drawn. */
  hidden: { sources: number; lines: number; badLines: number; links: number; agents: number }
}

type Spot = readonly [number, number]
interface Plan { topic: Spot; near: Spot[]; dense: Spot[]; agents: Spot[]; rows: Spot[]; note: Spot; links: Spot[]; extra: Spot[] }

/** Points of a honeycomb inside a box, the next always as far as possible from those before it. */
function scatter(box: [number, number, number, number], dx: number, dy: number, taken: Spot[], clear: Spot[], limit: number, squash: number): Spot[] {
  const [x0, y0, x1, y1] = box
  const free: [number, number][] = []
  for (let r = 0; y0 + r * dy <= y1; r++) for (let x = x0 + (r % 2 ? dx / 2 : 0); x <= x1; x += dx) {
    const y = y0 + r * dy
    // A little off the grid, always the same way: neurons, not a table.
    const j = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
    const k = j - Math.floor(j)
    const at: [number, number] = [x + (k - 0.5) * dx * 0.36, y + (((k * 7) % 1) - 0.5) * dy * 0.36]
    if (clear.every((p) => Math.hypot(p[0] - at[0], (p[1] - at[1]) * squash) > dx * 0.92)) free.push(at)
  }
  const dist = free.map((p) => Math.min(...taken.map((q) => Math.hypot(p[0] - q[0], (p[1] - q[1]) * squash))))
  const out: Spot[] = []
  while (free.length && out.length < limit) {
    let best = 0
    for (let i = 1; i < free.length; i++) if (dist[i] > dist[best]) best = i
    const [p] = free.splice(best, 1)
    dist.splice(best, 1)
    out.push([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])
    for (let i = 0; i < free.length; i++) dist[i] = Math.min(dist[i], Math.hypot(p[0] - free[i][0], (p[1] - free[i][1]) * squash))
  }
  return out
}

const WIDE_NEAR: Spot[] = [[36, 33], [36, 57], [22, 45], [36, 10], [36, 80], [8.5, 33], [8.5, 57], [22, 21], [22, 69], [8.5, 10], [8.5, 80]]
const TALL_NEAR: Spot[] = [[37, 18], [63, 18], [12, 5], [88, 5], [12, 27], [88, 27], [37, 3.5], [63, 3.5]]
const wideAgents: Spot[] = [[50, 27], [50, 65], [50, 9], [50, 83], [47, 46]]
const tallAgents: Spot[] = [[22, 41], [78, 41], [8, 47], [92, 47]]
const rows = (n: number, x: number, from: number, to: number): Spot[] => Array.from({ length: n }, (_, i) => [x, from + ((to - from) * i) / (n - 1)] as const)

const PLANS: Record<'wide' | 'tall', Plan> = {
  wide: {
    topic: [61, 45], near: WIDE_NEAR, dense: scatter([3, 4, 45, 96], 3.3, 6.1, WIDE_NEAR, [...WIDE_NEAR, ...wideAgents], 170, 0.6), agents: wideAgents,
    rows: rows(9, 74, 7, 91), note: [61, 72], links: [[61, 12], [61, 89]], extra: [[55, 4], [67, 4], [55, 97], [67, 97], [55.5, 80], [67, 80]],
  },
  tall: {
    topic: [50, 48], near: TALL_NEAR, dense: scatter([3, 2, 97, 36], 6.4, 3.5, TALL_NEAR, TALL_NEAR, 150, 1.7), agents: tallAgents,
    rows: rows(9, 6, 68, 98), note: [80, 56], links: [[20, 56]], extra: [[6, 60], [94, 60], [35, 62], [65, 62]],
  },
}
export const LINES_SHOWN = 9

/** Which lines stand in which row. A line that stayed as it was keeps its row; a corrected one takes the row of what it replaces. */
function placeLines(drafts: LiveDraft[]): Map<LiveDraft, Map<LiveLine, number>> {
  const out = new Map<LiveDraft, Map<LiveLine, number>>()
  let before: { draft: LiveDraft; at: Map<LiveLine, number> } | null = null
  for (const d of drafts) {
    const at = new Map<LiveLine, number>()
    const free = new Set(Array.from({ length: LINES_SHOWN }, (_, i) => i))
    const take = (l: LiveLine, row: number): void => {
      at.set(l, row)
      free.delete(row)
    }
    const same = before && before.draft.name === d.name ? before : null
    if (same) for (const [old, row] of same.at) {
      const l = d.lines.find((x) => !at.has(x) && x.text === old.text)
      if (l) take(l, row)
    }
    // What cites a source says more than what does not; reading order otherwise.
    const rest = d.lines.filter((l) => !at.has(l))
    const pick = [...rest.filter((l) => l.refs.length), ...rest.filter((l) => !l.refs.length)].slice(0, free.size).sort((a, b) => d.lines.indexOf(a) - d.lines.indexOf(b))
    if (same) {
      const left = [...same.at].filter(([, row]) => free.has(row)).map(([, row]) => row).sort((a, b) => a - b)
      for (const l of pick) {
        // Between the rows of its neighbours when there is room, so the method still reads downwards.
        const prev = d.lines.slice(0, d.lines.indexOf(l)).reverse().find((x) => at.has(x))
        const after = prev ? at.get(prev)! : -1
        const row = left.find((r) => r > after) ?? [...free].sort((a, b) => a - b).find((r) => r > after) ?? [...free].sort((a, b) => a - b)[0]
        if (row === undefined) break
        take(l, row)
        const i = left.indexOf(row)
        if (i >= 0) left.splice(i, 1)
      }
    } else {
      const n = pick.length
      pick.forEach((l, i) => take(l, n < 2 ? 4 : n > 5 ? Math.round((i * (LINES_SHOWN - 1)) / (n - 1)) : 4 - (n - 1) + i * 2))
    }
    out.set(d, at)
    before = { draft: d, at }
  }
  return out
}

function placeSources(s: LiveStudy, plan: Plan, agents: Map<string, Spot>): Map<LiveSource, { at: Spot; small: boolean }> {
  const out = new Map<LiveSource, { at: Spot; small: boolean }>()
  const near = [...plan.near]
  const dense = [...plan.dense]
  for (const x of s.sources) {
    const small = !near.length
    const list = small ? dense : near
    if (!list.length) break
    // An agent's pages gather on its side of the picture. The lead's fill the space evenly.
    const home = x.opened === x.seq ? agents.get(x.by[0]) : undefined
    let i = 0
    if (home) {
      const far = (p: Spot): number => Math.hypot((p[0] - home[0]) * 0.6, (p[1] - home[1]) * 1.1)
      const reach = small ? Math.min(list.length, 26) : list.length
      for (let j = 1; j < reach; j++) if (far(list[j]) < far(list[i])) i = j
    }
    const [at] = list.splice(i, 1)
    out.set(x, { at, small })
  }
  return out
}

type Placed = { plan: Plan; agents: Map<string, Spot>; sources: ReturnType<typeof placeSources>; lines: ReturnType<typeof placeLines>; links: Map<LiveLink, { at: Spot; small: boolean }> }
const cache = new WeakMap<LiveStudy, Partial<Record<'wide' | 'tall', Placed>>>()
function place(s: LiveStudy, shape: 'wide' | 'tall'): Placed {
  let have = cache.get(s)
  if (!have) cache.set(s, (have = {}))
  const done = have[shape]
  if (done) return done
  const plan = PLANS[shape]
  const agents = new Map<string, Spot>()
  for (const p of s.people) if (p.id !== s.lead && agents.size < plan.agents.length) agents.set(p.id, plan.agents[agents.size])
  const links = new Map<LiveLink, { at: Spot; small: boolean }>()
  const big = [...plan.links]
  const extra = [...plan.extra]
  let own = false
  for (const l of s.links) {
    if (l.why === 'saved' && !own) {
      own = true
      links.set(l, { at: plan.note, small: false })
    } else if (big.length) links.set(l, { at: big.shift()!, small: false })
    else if (extra.length) links.set(l, { at: extra.shift()!, small: true })
  }
  return (have[shape] = { plan, agents, sources: placeSources(s, plan, agents), lines: placeLines(s.drafts), links })
}

/** The study as it stood at one moment. */
export function liveFrame(s: LiveStudy, seq = Infinity, shape: 'wide' | 'tall' = 'wide'): LiveFrame {
  const p = place(s, shape)
  const nodes: LiveNode[] = []
  const edges: LiveEdge[] = []
  const by = new Map<string, LiveNode>()
  const add = (n: LiveNode): LiveNode => {
    nodes.push(n)
    by.set(n.id, n)
    return n
  }
  const join = (a: LiveNode | undefined, b: LiveNode | undefined, kind: LiveEdgeKind, o: { bad?: boolean; firm?: boolean } = {}): void => {
    if (a && b && a !== b) edges.push({ id: a.id + '>' + b.id, a, b, kind, ...o })
  }
  const draft = latestDrafts(s, seq).pop()
  const check = draft?.check && draft.check.seq <= seq ? draft.check : undefined
  const firm = !!check?.ok
  const hidden = { sources: s.over.sources, lines: draft?.more || 0, badLines: 0, links: s.over.links, agents: 0 }

  const root = add({ id: 'study', kind: 'study', x: p.plan.topic[0], y: p.plan.topic[1], side: 'center', label: s.topic.replace(/^./, (c) => c.toUpperCase()), born: 1, firm })
  for (const w of s.people) {
    if (w.id === s.lead || w.seq > seq) continue
    const at = p.agents.get(w.id)
    if (!at) hidden.agents++
    else join(root, add({ id: 'a:' + w.id, kind: 'agent', x: at[0], y: at[1], side: 'below', label: w.name, born: w.seq, person: w }), 'agent')
  }
  const listed = new Map<string, number>()
  draft?.listed.forEach((l, i) => { if (l.source && !listed.has(l.source)) listed.set(l.source, i + 1) })
  const cited = new Set(draft?.lines.flatMap((l) => l.refs.map((r) => draft.listed[r]?.source)).filter(Boolean) || [])
  for (const x of s.sources) {
    // Only an earlier version listed it, and nobody opened it: it left with that version.
    const seen = !!x.opened && x.opened <= seq
    if (x.seq > seq || (!seen && !listed.has(x.id))) continue
    const at = p.sources.get(x)
    if (!at) {
      hidden.sources++
      continue
    }
    const node = add({ id: x.id, kind: 'source', x: at.at[0], y: at.at[1], small: at.small, side: 'below', label: sourceLabel(x), born: x.seq, n: listed.get(x.id), unopened: !seen, quiet: !!draft && !listed.has(x.id), source: x, firm: firm && seen && listed.has(x.id) })
    if (seen) join(by.get('a:' + x.by[0]) || root, node, 'opened')
    else if (!cited.has(x.id)) join(root, node, 'listed')
  }
  if (draft) {
    const at = p.lines.get(draft)!
    for (const l of draft.lines) {
      const row = at.get(l)
      const bad = !!l.bad && !!check && !check.ok
      if (row === undefined) {
        hidden.lines++
        if (bad) hidden.badLines++
        continue
      }
      const spot = p.plan.rows[row]
      // The same words in a new version are the same neuron.
      const node = add({ id: 'l:' + row + ':' + l.text.slice(0, 80), kind: 'line', x: spot[0], y: spot[1], side: 'right', label: l.text, born: draft.seq, bad, firm, line: l })
      join(root, node, 'part', { bad, firm })
      for (const r of l.refs) join(by.get(draft.listed[r]?.source || ''), node, 'cites', { bad, firm })
    }
  }
  const saved = s.links.find((l) => l.why === 'saved' && l.seq <= seq && !(l.gone && l.gone <= seq))
  for (const l of s.links) {
    if (l.seq > seq || (l.gone && l.gone <= seq)) continue
    const at = p.links.get(l)
    if (!at) {
      hidden.links++
      continue
    }
    const node = add({ id: l.id, kind: l.kind, x: at.at[0], y: at.at[1], small: at.small, side: 'below', label: l.title, born: l.seq, saved: l.why === 'saved', link: l })
    if (l.why === 'read') join(root, node, 'read')
    for (const id of l.sources || []) if (!draft || draft.check?.ok) join(by.get(id), node, 'shared')
  }
  if (saved) {
    const own = by.get(saved.id)
    join(root, own, 'saved', { firm: true })
    // These links stand in the note itself.
    for (const l of s.links) if (l !== saved && l.kind === 'note' && l.sources?.length) join(own, by.get(l.id), 'saved')
  }
  return { nodes, edges, draft, check, hidden }
}

/** What is one step away from a neuron. */
export function neighbours(f: LiveFrame, id: string): LiveNode[] {
  return [...new Map(f.edges.flatMap((e) => (e.a.id === id ? [e.b] : e.b.id === id ? [e.a] : [])).map((n) => [n.id, n])).values()]
}
