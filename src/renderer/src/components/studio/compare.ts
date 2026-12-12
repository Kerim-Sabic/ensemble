// A blind A/B comparison of two local cuts, without React. The cuts get A and B by a coin the person
// does not see; their names stay hidden until an overall preference is chosen; each shared criterion
// (filmCriteria) is judged A, B or the same; everything is kept per chat in this window's storage and
// nothing is written to the files. Pure: scripts/checks/cutui58.ts holds it.

import { filmCriteria } from '@shared/film-scan'

export type Side = 'A' | 'B'
export type Verdict = Side | 'same'
export type Criterion = keyof typeof filmCriteria
export const CRITERIA = Object.keys(filmCriteria) as Criterion[]

export interface Comparison {
  id: string
  /** The cut shown as A, and as B, after the hidden coin. */
  a: string
  b: string
  criteria: Partial<Record<Criterion, Verdict>>
  preferred: Side | null
  reasons: string
  revealed: boolean
  at: number
}

/** A and B by a coin (true puts the first cut on B), so the order they were picked in tells nothing. */
export function startComparison(first: string, second: string, coin: boolean, now: number, id: string): Comparison {
  return { id, a: coin ? second : first, b: coin ? first : second, criteria: {}, preferred: null, reasons: '', revealed: false, at: now }
}

/** Names come out only once a preference is chosen: judging first, then knowing. */
export const canReveal = (c: Comparison): boolean => c.preferred !== null

export function reveal(c: Comparison): Comparison {
  return canReveal(c) ? { ...c, revealed: true } : c
}

/** After the reveal the preference stays as it was: changing it would no longer be blind. */
export function choose(c: Comparison, side: Side): Comparison {
  return c.revealed ? c : { ...c, preferred: side }
}

export function judge(c: Comparison, criterion: Criterion, verdict: Verdict | null): Comparison {
  if (c.revealed) return c
  const criteria = { ...c.criteria }
  if (verdict === null) delete criteria[criterion]
  else criteria[criterion] = verdict
  return { ...c, criteria }
}

export function tally(c: Comparison): Record<Verdict, number> {
  const t: Record<Verdict, number> = { A: 0, B: 0, same: 0 }
  for (const k of CRITERIA) {
    const v = c.criteria[k]
    if (v) t[v]++
  }
  return t
}

export const pathOf = (c: Comparison, side: Side): string => (side === 'A' ? c.a : c.b)
export const preferredPath = (c: Comparison): string | null => (c.preferred ? pathOf(c, c.preferred) : null)

/** The verdict in one line, said only after the reveal. */
export function verdictLine(c: Comparison, nameOf: (path: string) => string): string {
  if (!c.revealed || !c.preferred) return ''
  const t = tally(c)
  const judged = t.A + t.B + t.same
  const won = t[c.preferred]
  const other = c.preferred === 'A' ? 'B' : 'A'
  const detail = judged ? ` It won ${won} of ${judged} criteria${t.same ? `, ${t.same} the same` : ''}${t[other] ? `, ${t[other]} went to the other cut` : ''}.` : ''
  return `You preferred ${nameOf(pathOf(c, c.preferred))} (${c.preferred}).${detail}`
}

/** The playhead both cuts follow, kept inside the cut that is shorter or longer. */
export const clampTo = (t: number, duration: number): number => (duration > 0 ? Math.min(duration, Math.max(0, t)) : 0)

// ───────────── kept per chat ─────────────

export const compareKey = (chat: string): string => 'ensemble.studio.compare.v1.' + JSON.stringify(chat)
const MAX = 20

function valid(x: unknown): x is Comparison {
  if (typeof x !== 'object' || x === null) return false
  const c = x as Comparison
  return typeof c.id === 'string' && typeof c.a === 'string' && !!c.a && typeof c.b === 'string' && !!c.b && (c.preferred === null || c.preferred === 'A' || c.preferred === 'B') && typeof c.revealed === 'boolean' && Number.isFinite(c.at)
}

export function readComparisons(raw: string | null): Comparison[] {
  try {
    const list = JSON.parse(raw || '[]')
    if (!Array.isArray(list)) return []
    return list
      .filter(valid)
      .map((c) => ({
        ...c,
        reasons: typeof c.reasons === 'string' ? c.reasons : '',
        criteria: Object.fromEntries(Object.entries(c.criteria || {}).filter(([k, v]) => CRITERIA.includes(k as Criterion) && (v === 'A' || v === 'B' || v === 'same'))),
        // A preference cannot be revealed without one: a damaged record goes back to blind.
        revealed: c.revealed && c.preferred !== null,
      }))
      .sort((x, y) => y.at - x.at)
  } catch {
    return []
  }
}

/** One comparison saved into the chat's list: newest first, the same id replaced, at most twenty kept. */
export function saveComparison(list: Comparison[], c: Comparison): Comparison[] {
  return [c, ...list.filter((x) => x.id !== c.id)].slice(0, MAX)
}
