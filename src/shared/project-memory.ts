// Project memory over time: how fresh a note is, when an unconfirmed one has gone out of date, and
// the view the window and the checks share (one project's notes, searched and filtered by state).
// Pure: no Node, no storage. Notes keep their existing shape (src/shared/memory.ts); nothing new is
// stored. A note's age is the age of its evidence: when what it rests on was said or proven.
import { isGlobalScope, resolveProjectScope, sameProjectScope, scopeKey, type ProjectScopeInput } from './project-scope'
import type { NoteKind, NoteStatus, NoteTrust } from './memory'

export interface AgingNote {
  title: string
  body: string
  kind?: NoteKind
  trust?: NoteTrust
  status?: NoteStatus
  scope?: string | null
  createdAt?: number
  updatedAt: number
  source?: { at?: number; quote?: string; chatTitle?: string }
}

const DAY = 86_400_000

/**
 * After how many days a note of each kind is worth checking ("aging") and is likely out of date
 * ("stale"). How the person likes things does not age. A fact about a project changes fastest; a
 * decision lasts longer; a lesson longest. What the person said or a check proved lasts twice as long.
 */
const LIMITS: Record<NoteKind, { aging: number; stale: number } | null> = {
  preference: null,
  fact: { aging: 45, stale: 120 },
  decision: { aging: 90, stale: 240 },
  lesson: { aging: 180, stale: 540 },
}

export type Freshness = { state: 'fresh' | 'aging' | 'stale'; days: number }

/** When the evidence of a note is from: its source, or the last time it was edited or confirmed. */
export const evidenceAt = (n: AgingNote): number => (typeof n.source?.at === 'number' && Number.isFinite(n.source.at) ? n.source.at : n.updatedAt ?? n.createdAt ?? 0)

export function freshness(n: AgingNote, now = Date.now()): Freshness {
  const days = Math.max(0, Math.floor((now - evidenceAt(n)) / DAY))
  const lim = LIMITS[n.kind || 'fact']
  if (!lim) return { state: 'fresh', days }
  const k = (n.status || 'active') !== 'waiting' && (n.trust === 'user' || n.trust === 'proven') ? 2 : 1
  return { state: days >= lim.stale * k ? 'stale' : days >= lim.aging * k ? 'aging' : 'fresh', days }
}

/**
 * An unconfirmed note (picked up by a look back, or read from outside content) whose evidence is out
 * of date has expired. Unconfirmed notes never sit in a chat's instructions anyway (instructs() in
 * memory.ts); an expired one also comes last in recall (MemoryStore.search), behind every current
 * note, and the window says so. It is not retired or deleted: the person can confirm it by editing
 * it, or retire it. Anything the person said or a check proved never expires by itself.
 */
export function expired(n: AgingNote, now = Date.now()): boolean {
  if ((n.status || 'active') !== 'active') return false
  if (n.trust !== 'inferred' && n.trust !== 'outside') return false
  return freshness(n, now).state === 'stale'
}

/** Plain words for the card, or '' when there is nothing to say. */
export function freshnessLine(n: AgingNote, now = Date.now()): string {
  if (expired(n, now)) return 'Out of date: recalled last until confirmed'
  const f = freshness(n, now)
  if (f.state === 'fresh') return ''
  const age = f.days >= 60 ? `${Math.round(f.days / 30)} months` : `${f.days} days`
  return f.state === 'stale' ? `${age} old: check it still holds` : `${age} old`
}

export type ShowState = 'current' | 'waiting' | 'retired' | 'all'

/**
 * The notes the window shows: one project's (its own and the general ones) or every project's, in
 * one state, matching every word searched for in the title, the body or the words it rests on.
 * 'current' is what is in use or waiting for a yes; 'retired' what a newer note or a retirement replaced.
 */
export function projectNotes<N extends AgingNote>(notes: N[], o: { project: 'all' | 'everywhere' | string; show: ShowState; query?: string; projectScopes?: readonly ProjectScopeInput[] }): N[] {
  const words = (o.query || '').toLowerCase().split(/\s+/).filter(Boolean)
  const scope = o.project === 'all' || o.project === 'everywhere' ? null : scopeKey(o.project)
  return notes.filter((n) => {
    const st = n.status || 'active'
    if (o.project === 'everywhere' && !isGlobalScope(n.scope)) return false
    if (scope && !isGlobalScope(n.scope) && !sameProjectScope(n.scope, o.project, o.projectScopes)) return false
    if (st === 'forgotten') return o.show === 'all' && !words.length
    if (o.show === 'current' && st !== 'active' && st !== 'waiting') return false
    if (o.show === 'waiting' && st !== 'waiting') return false
    if (o.show === 'retired' && st !== 'replaced') return false
    if (!words.length) return true
    const text = `${n.title}\n${n.body}\n${n.source?.quote || ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

/** Counts for one project's notes, for the summary line. */
export function projectCounts(notes: AgingNote[], project: 'all' | 'everywhere' | string, now = Date.now(), projectScopes?: readonly ProjectScopeInput[]): { inUse: number; waiting: number; retired: number; outOfDate: number } {
  const mine = projectNotes(notes, { project, show: 'all', projectScopes })
  return {
    inUse: mine.filter((n) => (n.status || 'active') === 'active' && !expired(n, now)).length,
    waiting: mine.filter((n) => n.status === 'waiting').length,
    retired: mine.filter((n) => n.status === 'replaced').length,
    outOfDate: mine.filter((n) => expired(n, now)).length,
  }
}

/** Sorted distinct project filter entries, grouping nested folders under opted-in roots on read. */
export function projectFilterScopes(notes: readonly Pick<AgingNote, 'scope'>[], projectScopes?: readonly ProjectScopeInput[] | null): string[] {
  const out = new Set<string>()
  for (const n of notes) {
    if (isGlobalScope(n.scope)) continue
    const resolved = resolveProjectScope(n.scope, projectScopes)
    if (resolved) out.add(resolved)
  }
  return [...out].sort()
}

/** Keeps the selected project filter aligned with current opt-in rules when settings change. */
export function resolveSelectedProject(selected: string, availableScopes: readonly string[], projectScopes?: readonly ProjectScopeInput[] | null): string {
  if (selected === 'all' || selected === 'everywhere') return selected
  if (availableScopes.includes(selected)) return selected
  const resolved = resolveProjectScope(selected, projectScopes)
  if (resolved && availableScopes.includes(resolved)) return resolved
  return 'all'
}
