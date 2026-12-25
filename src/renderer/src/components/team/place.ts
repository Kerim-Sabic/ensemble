// Where everyone stands on the Team stage. The lead is at the top, whoever the lead works with is in
// rows under it, and each agent's own helpers hang under that agent. Lines run only in the free
// lanes between cards, so none ever crosses one. Pure, so scripts/checks/team81.ts holds it.

import type { Account } from '@shared/types'
import { groupAgents } from '../ultra/groups'

export interface Pt {
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** How large the cards are: `large` for a few, `card` for a team, `group` once kinds share a panel. */
export type Size = 'large' | 'card' | 'group'

export interface CardBox extends Box {
  kind: 'card' | 'kid'
  id: string
  /** Who it hangs under. */
  parent: string
}

/** One line of a panel: an agent, set in by how deep it was started below the panel's own. */
export interface RowBox extends Box {
  id: string
  indent: number
}

/** A panel of agents of a kind, or an agent's many helpers. */
export interface PanelBox extends Box {
  kind: 'panel'
  key: string
  /** "Scouts", or empty for one agent's helpers. */
  label: string
  /** For helpers: whose they are. */
  parent?: string
  members: string[]
  rows: RowBox[]
  /** Members that are not drawn until the panel is opened. */
  hidden: number
  /** Helpers of its members that finished and are folded away. */
  done: number
}

/** An agent's finished helpers, folded to one line under it. */
export interface FoldBox extends Box {
  kind: 'fold'
  key: string
  parent: string
  ids: string[]
}

export interface Plan {
  size: Size
  width: number
  height: number
  lead: Box
  cards: CardBox[]
  panels: PanelBox[]
  folds: FoldBox[]
  /** From the lead to each card or panel key; from an agent to each of its helpers. */
  routes: Map<string, Pt[]>
  /** Which card or panel stands for an agent that has no card of its own. */
  standsIn: Map<string, string>
  /** The left edge and width of the widest row, for what stands below the stage. */
  span: { x: number; w: number }
  /** Down through every row to the finished ones below the stage. */
  exit: Pt[]
}

export interface Cast {
  lead?: Account
  /** Everyone drawn on the stage, in the team's order, the lead left out. */
  onStage: Account[]
  /** Finished helpers of someone who is still on the stage, by that agent. */
  folded: Map<string, Account[]>
  /** Finished, and nobody of theirs still at work: below the stage. */
  finished: Account[]
  /** Accounts this chat has given nothing to do. */
  bench: Account[]
}

/** Who an agent hangs under: whoever started it, or the lead. */
export function parentOf(a: Account, ids: Set<string>, leadId: string | undefined): string | undefined {
  if (a.id === leadId) return undefined
  const by = a.spawned?.by
  return by && by !== a.id && ids.has(by) ? by : leadId
}

/**
 * Sorts the team into its places. `settled` are the agents that finished; `engaged` the accounts that
 * have something to do with this chat's work (all of them while there is no work yet).
 */
export function castOf(team: Account[], leadId: string | undefined, settled: Set<string>, engaged: Set<string>): Cast {
  const lead = team.find((a) => a.id === leadId) || team[0]
  const ids = new Set(team.map((a) => a.id))
  const kids = new Map<string, Account[]>()
  for (const a of team) {
    const p = parentOf(a, ids, lead?.id)
    if (p) kids.set(p, [...(kids.get(p) || []), a])
  }
  const live = new Map<string, boolean>()
  const isLive = (a: Account, depth = 0): boolean => {
    const known = live.get(a.id)
    if (known !== undefined) return known
    const own = a.spawned ? !settled.has(a.id) : engaged.has(a.id)
    const out = own || (depth < 12 && (kids.get(a.id) || []).some((k) => isLive(k, depth + 1)))
    live.set(a.id, out)
    return out
  }
  const cast: Cast = { lead, onStage: [], folded: new Map(), finished: [], bench: [] }
  for (const a of team) {
    if (a.id === lead?.id) continue
    if (isLive(a)) cast.onStage.push(a)
    else if (!a.spawned) cast.bench.push(a)
    else {
      const p = parentOf(a, ids, lead?.id)
      const up = p && p !== lead?.id ? team.find((x) => x.id === p) : undefined
      if (up && isLive(up)) cast.folded.set(up.id, [...(cast.folded.get(up.id) || []), a])
      else cast.finished.push(a)
    }
  }
  return cast
}

const GAP = 28
const KID_GAP = 10
const KID_H = 62
const INDENT = 22
const ROW_H = 44
const FOLD_H = 28
const HEAD_H = 40
const MIN_W = 212

const CARD: Record<Size, { h: number; max: number; lead: number }> = {
  large: { h: 172, max: 344, lead: 124 },
  card: { h: 106, max: 304, lead: 108 },
  group: { h: 104, max: 304, lead: 92 },
}

interface Block {
  key: string
  span: number
  /** How tall it is at a width. */
  tall(w: number): number
  draw(x: number, y: number, w: number): void
}

/** Lanes a line may take past a row: between two of its blocks, or outside its first and last. */
interface Row {
  y: number
  h: number
  gaps: number[]
}

export interface Room {
  width: number
  height: number
  /** Nothing has been asked yet: small cards, as there is nothing to read on large ones. */
  quiet?: boolean
}

export function planStage(cast: Cast, room: Room, opened: Set<string> = new Set()): Plan {
  // Panels show as many lines as the room lets them, so the whole team is in sight when it opens.
  let plan = planWith(cast, room, opened, 8)
  for (let cap = 7; cap >= 4 && plan.panels.length && plan.height > room.height; cap--) plan = planWith(cast, room, opened, cap)
  if (!plan.panels.length || plan.height <= room.height) return plan
  // One line fewer only where that is what makes it fit: a page that scrolls anyway keeps its lines.
  const least = planWith(cast, room, opened, 3)
  return least.height <= room.height ? least : plan
}

function planWith(cast: Cast, room: Room, opened: Set<string>, cap: number): Plan {
  const pad = room.width < 560 ? 26 : 32
  const inner = 2 * Math.floor(Math.max(200, Math.min(room.width - 2 * pad, 1560)) / 2)
  const mid = Math.round(room.width / 2)
  const fit = Math.max(1, Math.floor((inner + GAP) / (MIN_W + GAP)))
  const leadId = cast.lead?.id || ''

  const here = new Set(cast.onStage.map((a) => a.id))
  const kids = new Map<string, Account[]>()
  const roots: Account[] = []
  for (const a of cast.onStage) {
    const by = a.spawned?.by
    if (by && by !== a.id && here.has(by)) kids.set(by, [...(kids.get(by) || []), a])
    else roots.push(a)
  }
  /** Everyone below an agent, each right after whoever started it. */
  const below = (id: string, depth = 1): { a: Account; depth: number }[] => (depth > 12 ? [] : (kids.get(id) || []).flatMap((k) => [{ a: k, depth }, ...below(k.id, depth + 1)]))

  const grouped = cast.onStage.length > Math.max(10, fit * 4)
  const size: Size = grouped ? 'group' : roots.length <= Math.min(4, Math.floor((inner + GAP) / (276 + GAP))) && room.height >= 520 && !room.quiet && cast.onStage.length <= 8 ? 'large' : 'card'
  const dim = CARD[size]

  const plan: Plan = { size, width: room.width, height: 0, lead: { x: 0, y: 0, w: 0, h: 0 }, cards: [], panels: [], folds: [], routes: new Map(), standsIn: new Map(), span: { x: mid - inner / 2, w: inner }, exit: [] }

  // ── what stands in the rows ──
  const blocks: { at: number; b: Block }[] = []
  const order = new Map(cast.onStage.map((a, i) => [a.id, i]))

  /** Lines of a panel, in as many columns as fit; an agent's helpers stay right under it. */
  const rowsIn = (key: string, trees: { a: Account; depth: number }[][], w: number, top: number, cap: number): { rows: RowBox[]; h: number; hidden: number } => {
    const cols = Math.max(1, Math.min(trees.length, Math.floor((w - 12) / 216)))
    const cw = (w - 12 - (cols - 1) * 10) / cols
    const all = trees.reduce((n, t) => n + t.length, 0)
    const max = opened.has(key) || all <= cap * cols + 2 ? Infinity : cap
    const depth = new Array<number>(cols).fill(0)
    const rows: RowBox[] = []
    let hidden = 0
    for (const tree of trees) {
      const c = depth.indexOf(Math.min(...depth))
      if (depth[c] + tree.length > max && depth[c] > 0) {
        hidden += tree.length
        continue
      }
      for (const { a, depth: d } of tree) {
        rows.push({ id: a.id, indent: Math.min(d, 3), x: 6 + c * (cw + 10), y: top + depth[c] * ROW_H, w: cw, h: ROW_H })
        depth[c]++
      }
    }
    const foot = hidden > 0 || (opened.has(key) && all > cap * cols + 2) ? 30 : 0
    return { rows, h: top + Math.max(...depth) * ROW_H + foot + 6, hidden }
  }

  const branch = (a: Account): Block => {
    const under = below(a.id)
    const fold = [a, ...under.map((u) => u.a)].flatMap((p) => cast.folded.get(p.id) || [])
    const asPanel = under.length > (grouped ? 0 : 4)
    const panel = (w: number): ReturnType<typeof rowsIn> => rowsIn(`by:${a.id}`, (kids.get(a.id) || []).map((k) => [{ a: k, depth: 0 }, ...below(k.id, 1)]), w, 6, Math.min(cap, 6))
    const kidsH = !under.length ? 0 : asPanel ? KID_GAP + panel(MIN_W).h : under.length * (KID_H + KID_GAP)
    return {
      key: a.id,
      span: 1,
      tall: () => dim.h + kidsH + (fold.length ? FOLD_H + 6 : 0),
      draw(x, y, w) {
        plan.cards.push({ kind: 'card', id: a.id, parent: leadId, x, y, w, h: dim.h })
        let at = y + dim.h
        if (asPanel) {
          const p = panel(w - INDENT)
          const key = `by:${a.id}`
          const box = { x: x + INDENT, y: at + KID_GAP, w: w - INDENT, h: p.h }
          plan.panels.push({ kind: 'panel', key, label: '', parent: a.id, members: under.map((u) => u.a.id), rows: p.rows, hidden: p.hidden, done: 0, ...box })
          for (const u of under) plan.standsIn.set(u.a.id, key)
          plan.routes.set(key, [{ x: x + 11, y: at }, { x: x + 11, y: box.y + 22 }, { x: box.x, y: box.y + 22 }])
          at = box.y + box.h
        } else {
          const bottoms = new Map([[a.id, { x, y: at }]])
          for (const { a: k, depth } of under) {
            const by = k.spawned?.by || a.id
            const from = bottoms.get(by) || { x, y: y + dim.h }
            const kx = x + INDENT * Math.min(depth, 3)
            const ky = at + KID_GAP
            plan.cards.push({ kind: 'kid', id: k.id, parent: by, x: kx, y: ky, w: x + w - kx, h: KID_H })
            const rail = Math.min(from.x + 11, kx - 6)
            plan.routes.set(k.id, [{ x: rail, y: from.y }, { x: rail, y: ky + KID_H / 2 }, { x: kx, y: ky + KID_H / 2 }])
            at = ky + KID_H
            bottoms.set(k.id, { x: kx, y: at })
          }
        }
        if (fold.length) {
          plan.folds.push({ kind: 'fold', key: `fold:${a.id}`, parent: a.id, ids: fold.map((f) => f.id), x: x + INDENT, y: at + 6, w: w - INDENT, h: FOLD_H })
          for (const f of fold) plan.standsIn.set(f.id, a.id)
        }
      },
    }
  }

  const panelOf = (key: string, label: string, members: Account[]): Block => {
    const trees = members.map((m) => [{ a: m, depth: 0 }, ...below(m.id, 1)])
    const all = trees.reduce((n, t) => n + t.length, 0)
    const span = Math.min(fit, all > 4 && fit >= 2 ? 2 : 1)
    const fold = [...trees.flat().map((t) => t.a)].flatMap((p) => cast.folded.get(p.id) || [])
    return {
      key,
      span,
      tall: (w) => rowsIn(key, trees, w, HEAD_H, cap).h,
      draw(x, y, w) {
        const drawn = rowsIn(key, trees, w, HEAD_H, cap)
        plan.panels.push({ kind: 'panel', key, label, members: trees.flat().map((t) => t.a.id), rows: drawn.rows, hidden: drawn.hidden, done: fold.length, x, y, w, h: drawn.h })
        for (const t of trees.flat()) plan.standsIn.set(t.a.id, key)
        for (const f of fold) plan.standsIn.set(f.id, key)
      },
    }
  }

  if (grouped) {
    const accounts = roots.filter((a) => !a.spawned)
    const { singles, groups } = groupAgents(roots.filter((a) => a.spawned))
    const alone = [...singles]
    for (const g of groups) {
      if (g.members.length < 3) alone.push(...g.members)
      else blocks.push({ at: 1000 + (order.get(g.members[0].id) ?? 0), b: panelOf(g.key, g.label, g.members) })
    }
    alone.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    if (alone.length > 4) blocks.push({ at: 1000 + (order.get(alone[0].id) ?? 0), b: panelOf('others', 'Other agents', alone) })
    // Single cards stand with the accounts, in the first rows, so the panels below stay side by side.
    for (const a of [...accounts, ...(alone.length > 4 ? [] : alone)]) blocks.push({ at: (a.spawned ? 500 : 0) + (order.get(a.id) ?? 0) / 1000, b: branch(a) })
  } else for (const a of roots) blocks.push({ at: (a.spawned ? 1000 : 0) + (order.get(a.id) ?? 0), b: branch(a) })
  blocks.sort((x, y) => x.at - y.at)

  // ── rows: filled in the order people joined, so a newcomer only ever moves the last one ──
  const units = blocks.reduce((n, x) => n + x.b.span, 0)
  const cols = Math.min(fit, Math.max(1, units))
  const colW = 2 * Math.floor(Math.min(dim.max, (inner - (cols - 1) * GAP) / cols) / 2)
  const lines: Block[][] = []
  let used = Infinity
  for (const { b } of blocks) {
    if (used + b.span > cols) {
      lines.push([])
      used = 0
    }
    lines[lines.length - 1].push(b)
    used += b.span
  }

  const widthOf = (b: Block): number => b.span * colW + (b.span - 1) * GAP
  const tall = lines.map((l) => Math.max(...l.map((b) => b.tall(widthOf(b)))))
  const content = dim.lead + tall.reduce((a, b) => a + b, 0)
  const free = room.height - content
  const lane = 2 * Math.round(Math.max(grouped ? 40 : 46, Math.min(size === 'large' ? 96 : 68, free / (lines.length + 1.6))) / 2)
  const spare = Math.max(0, room.height - content - lane * lines.length)
  const top = Math.round(Math.max(22, Math.min(spare * 0.4, 150)))

  const lw = Math.min(inner, size === 'group' ? 480 : 540)
  plan.lead = { x: mid - lw / 2, y: top, w: lw, h: dim.lead }
  const start: Pt = { x: mid, y: top + dim.lead }

  if (lines.length) {
    const w = Math.max(...lines.map((l) => l.reduce((n, b) => n + widthOf(b), 0) + (l.length - 1) * GAP))
    plan.span = { x: mid - w / 2, w }
  }
  let y = top + dim.lead
  const trunk: Pt[] = [start]
  lines.forEach((line, li) => {
    const w = line.reduce((n, b) => n + widthOf(b), 0) + (line.length - 1) * GAP
    // A full row starts at the edge of the grid; one that is not full stands in the middle.
    let x = mid - w / 2
    const bus = y + lane / 2
    y += lane
    const row: Row = { y, h: tall[li], gaps: [x - GAP / 2] }
    for (const b of line) {
      const bw = widthOf(b)
      b.draw(x, y, bw)
      const cx = x + bw / 2
      plan.routes.set(b.key, tidy([...trunk, { x: trunk[trunk.length - 1].x, y: bus }, { x: cx, y: bus }, { x: cx, y }]))
      x += bw + GAP
      row.gaps.push(x - GAP / 2)
    }
    // The way on to the next row: through the lane nearest to where the line already is.
    const from = trunk[trunk.length - 1].x
    const by = row.gaps.reduce((best, g) => (Math.abs(g - from) + Math.abs(g - mid) * 0.5 < Math.abs(best - from) + Math.abs(best - mid) * 0.5 - 0.5 ? g : best))
    trunk.push({ x: from, y: bus }, { x: by, y: bus }, { x: by, y: y + row.h })
    y += tall[li]
  })
  plan.exit = tidy([...trunk, { x: trunk[trunk.length - 1].x, y: y + 24 }])
  plan.height = Math.round(y + 24)
  return plan
}

/** Drops points that do not turn, and any there-and-back along the same line. */
export function tidy(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.5
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && same(last.x, p.x) && same(last.y, p.y)) continue
    while (out.length > 1) {
      const a = out[out.length - 2]
      const b = out[out.length - 1]
      if ((same(a.x, b.x) && same(b.x, p.x)) || (same(a.y, b.y) && same(b.y, p.y))) out.pop()
      else break
    }
    const end = out[out.length - 1]
    if (end && same(end.x, p.x) && same(end.y, p.y)) continue
    out.push(p)
  }
  return out
}

/** A line through the points with its corners rounded. */
export function pathOf(pts: Pt[], radius = 14): string {
  // On whole pixels, so a straight line is one crisp stroke.
  const n = Math.round
  if (pts.length < 2) return ''
  let d = `M ${n(pts[0].x)} ${n(pts[0].y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const c = pts[i + 1]
    const la = Math.hypot(b.x - a.x, b.y - a.y)
    const lc = Math.hypot(c.x - b.x, c.y - b.y)
    const r = Math.min(radius, la / 2, lc / 2)
    if (r < 1) {
      d += ` L ${n(b.x)} ${n(b.y)}`
      continue
    }
    d += ` L ${n(b.x + ((a.x - b.x) / la) * r)} ${n(b.y + ((a.y - b.y) / la) * r)} Q ${n(b.x)} ${n(b.y)} ${n(b.x + ((c.x - b.x) / lc) * r)} ${n(b.y + ((c.y - b.y) / lc) * r)}`
  }
  const z = pts[pts.length - 1]
  return `${d} L ${n(z.x)} ${n(z.y)}`
}

export const lengthOf = (pts: Pt[]): number => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0)

/** The card or panel an agent is drawn as, or undefined when it is below the stage. */
export function placeOf(plan: Plan, id: string): string | undefined {
  const own = plan.routes.has(id) ? id : plan.standsIn.get(id)
  return own && (plan.routes.has(own) || own === id) ? own : undefined
}

/** The way from the lead down to an agent, along the lines that are drawn. */
function down(plan: Plan, id: string, leadId: string): Pt[] {
  if (id === leadId) return []
  const key = placeOf(plan, id)
  if (!key) return plan.exit
  const own = plan.routes.get(key) || []
  const card = plan.cards.find((c) => c.id === key)
  const parent = card?.kind === 'kid' ? card.parent : plan.panels.find((p) => p.key === key)?.parent
  if (!parent || parent === leadId) return own
  const above = down(plan, parent, leadId)
  const last = above[above.length - 1]
  // Behind the parent's card, from where the line comes in to where the next one leaves.
  return last && own[0] ? [...above, { x: last.x, y: own[0].y }, ...own] : own
}

/**
 * The way something travels from one agent to another along the lines on the stage. `you` stands above
 * the lead. Empty when both are drawn in the same place.
 */
export function wayBetween(plan: Plan, from: string, to: string, leadId: string, you = 'you'): Pt[] {
  const you2lead: Pt[] = [{ x: plan.lead.x + plan.lead.w / 2, y: 0 }, { x: plan.lead.x + plan.lead.w / 2, y: plan.lead.y }]
  if (from === you) return to === leadId ? you2lead : down(plan, to, leadId)
  if (to === you) return (from === leadId ? you2lead : down(plan, from, leadId)).slice().reverse()
  const a = down(plan, from, leadId)
  const b = down(plan, to, leadId)
  let shared = 0
  while (shared < a.length && shared < b.length && a[shared].x === b[shared].x && a[shared].y === b[shared].y) shared++
  if (shared === a.length && shared === b.length) return []
  const keep = Math.max(0, shared - 1)
  return tidy([...a.slice(keep).reverse(), ...b.slice(keep)])
}

/** Whether a line runs through a box (touching its edge is fine: that is where lines end). */
export function crosses(pts: Pt[], b: Box): boolean {
  const m = 1.5
  for (let i = 1; i < pts.length; i++) {
    const x1 = Math.min(pts[i - 1].x, pts[i].x)
    const x2 = Math.max(pts[i - 1].x, pts[i].x)
    const y1 = Math.min(pts[i - 1].y, pts[i].y)
    const y2 = Math.max(pts[i - 1].y, pts[i].y)
    if (x2 > b.x + m && x1 < b.x + b.w - m && y2 > b.y + m && y1 < b.y + b.h - m) return true
  }
  return false
}

/** How long the finished stay where they stood once another one finishes, `waited` ms after the first of them. */
export function settleIn(waited: number): number {
  return Math.max(0, Math.min(3600, 8000 - waited))
}
