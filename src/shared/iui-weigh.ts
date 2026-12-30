// Why a comparison comes out as it does: what puts the first one first, how close the next one is, the smallest
// change to what matters that would turn it, and what is left once the reader has ruled something out. Pure
// functions only, checked by scripts/checks/live97.ts. The agent's own scores are never changed or filled in.
import type { CompareBlock } from './iui'
import { standing, weighed, type Standing } from './iui-live'

/** The order with some options ruled out: they come last, in the order they were written, and nothing is measured against them. */
export function standingOf(b: CompareBlock, weights: readonly number[], out: readonly number[] = []): Standing {
  if (!out.length) return standing(b, weights)
  const all = standing(b, weights)
  const left = b.options.map((_, i) => i).filter((i) => !out.includes(i))
  const some = standing({ ...b, options: left.map((i) => b.options[i]) }, weights)
  return { totals: all.totals, missing: all.missing, best: some.best.map((i) => left[i]), order: [...some.order.map((i) => left[i]), ...b.options.map((_, i) => i).filter((i) => out.includes(i))] }
}

export interface Lead {
  first: number
  /** Who comes next. */
  next: number
  /** How far ahead, as the two totals are shown. 0: closer than they can show. */
  by: number
  /** The criteria that carry it, the strongest first: at most two. */
  on: number[]
  /** The criteria on which the next one is the better of the two. */
  against: number[]
}

/** How a total is shown, so what is said about two of them fits what stands under their names. */
export const totalShown = (v: number, scale = 10): string => v.toFixed(scale > 10 ? 0 : 1)

/** Who leads, over whom, and on what. Null while nobody leads alone or the next one cannot be told. */
export function leadOf(b: CompareBlock, weights: readonly number[], out: readonly number[] = []): Lead | null {
  const crit = b.criteria || []
  const r = standingOf(b, weights, out)
  if (!crit.length || r.best.length !== 1) return null
  const first = r.best[0]
  const next = r.order.find((i) => i !== first && !out.includes(i) && r.totals[i] != null && !r.missing[i])
  if (next == null) return null
  const parts = crit.map((_, j) => ({ j, d: (weights[j] ?? 0) * ((b.options[first].scores?.[j] ?? 0) - (b.options[next].scores?.[j] ?? 0)) }))
  const pros = parts.filter((p) => p.d > 1e-9).sort((x, y) => y.d - x.d || x.j - y.j)
  const sum = pros.reduce((t, p) => t + p.d, 0)
  // The second is named only when the first does not carry it nearly alone.
  const on = pros.slice(0, pros[0].d >= sum * 0.75 ? 1 : 2).map((p) => p.j)
  const by = Math.abs(Number(totalShown(r.totals[first]!, b.scale)) - Number(totalShown(r.totals[next]!, b.scale)))
  return { first, next, by: Number(by.toFixed(1)), on, against: parts.filter((p) => p.d < -1e-9).sort((x, y) => x.d - y.d).map((p) => p.j) }
}

export interface Turn {
  /** Which criterion, and how much it would have to matter. */
  k: number
  to: number
  /** Who would lead then. */
  first: number
}

/** The smallest change to how much one thing matters that puts someone else first. Null: no single one does. */
export function whatTurns(b: CompareBlock, weights: readonly number[], out: readonly number[] = []): Turn | null {
  const now = standingOf(b, weights, out).best
  if (now.length !== 1) return null
  let found: (Turn & { cost: number }) | null = null
  ;(b.criteria || []).forEach((_, k) => {
    for (let to = 0; to <= 3; to++) {
      if (to === weights[k]) continue
      const then = standingOf(b, weights.map((w, j) => (j === k ? to : w)), out).best
      if (then.length !== 1 || then[0] === now[0]) continue
      // Of two as small, the one that makes something matter more: that is easier to picture than caring less.
      const cost = Math.abs(to - weights[k]) + (to < weights[k] ? 0.5 : 0)
      if (!found || cost < found.cost) found = { k, to, first: then[0], cost }
    }
  })
  const f = found as (Turn & { cost: number }) | null
  return f && { k: f.k, to: f.to, first: f.first }
}

/** "if Weather in May mattered more", "if Cost did not matter". */
export function turnWords(b: CompareBlock, weights: readonly number[], t: Turn): string {
  const name = b.criteria![t.k].name
  return t.to > weights[t.k] ? `if ${name} mattered ${t.to === 3 && weights[t.k] < 2 ? 'most' : 'more'}` : t.to === 0 ? `if ${name} did not matter` : `if ${name} mattered less`
}

/** The decision in the reader's words. What they said matters goes with it, so the agent knows why. */
export function goText(b: CompareBlock, i: number, weights?: readonly number[] | null, out: readonly number[] = []): string {
  const names = out.filter((x) => x !== i).map((x) => b.options[x].name)
  const said = weights?.some((w) => w > 0) ? weighed(b, weights).replace(/^also: /, '') : ''
  return [
    `${b.title ? `${b.title}: let’s` : 'Let’s'} go with ${b.options[i].name}.`,
    said ? `What matters to me${/^(most|a little): /.test(said) ? '' : ':'} ${said}.` : '',
    names.length ? `Ruled out: ${names.join(', ')}.` : '',
  ].filter(Boolean).join(' ')
}
