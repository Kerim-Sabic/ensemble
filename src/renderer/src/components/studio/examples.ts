// Creative examples: a choice the editor made in a blind comparison, kept as an example for one project.
// Each is a pair of moments (the cut the editor preferred and the cut it was preferred over), the reason in
// the editor's own words, and the criteria the preferred cut won when the names were still hidden.
//
// Nothing here is guessed: an example exists only because the person kept it, for a project they turned
// examples on for. Examples are kept per project folder (the key comes from scopeKey(chat.cwd)) in this
// window's storage on this computer. Agents never read them: one reaches the team only as words the person
// ticks, and can edit, in a revision draft, and the draft names files and times, never their paths or
// pictures. The blind comparisons themselves stay as they are, per chat (compare.ts).
//
// Pure: no React, no storage. scripts/checks/studio-examples.ts holds it.

import type { Criterion, Side } from './compare'
import { timecode } from './review'

export type ExampleStatus = 'active' | 'rejected' | 'retired' | 'superseded'

export interface ExampleCut {
  /** The file's own name: what a draft may say. */
  name: string
  /** Where the file is on this computer, to watch the pair again here. Never put into a draft. */
  path: string
  /** Which letter it had in the blind comparison it came from. */
  side: Side
  /** The moment, in that cut's own time, in seconds. */
  start: number
  end: number
}

export interface CreativeExample {
  id: string
  /** The project it belongs to: scopeKey of the chat's folder. */
  project: string
  /** Why the preferred moment is better, in the editor's words. */
  lesson: string
  /** The moment the editor preferred ("after") and the one it was preferred over ("before"). */
  won: ExampleCut
  lost: ExampleCut
  /** The criteria the preferred cut won while the names were hidden. */
  criteria: Criterion[]
  /** The blind comparison it was kept from. */
  from: { chatId: string; comparisonId: string }
  /** In use, rejected (the lesson was wrong), retired (it no longer applies) or replaced by a newer one. */
  status: ExampleStatus
  createdAt: number
  updatedAt: number
  /** What the editor said when rejecting or retiring it. */
  note?: string
  /** The example this one replaced, and the one that replaced this. */
  supersedes?: string
  supersededBy?: string
  /** How many drafts it was added to, and when last. A draft is not a sent message. */
  drafted?: { count: number; at: number }
}

export interface ExampleStore {
  project: string
  /** The editor turned examples on for this project. Off: nothing new is kept and nothing is recalled. */
  on: boolean
  examples: CreativeExample[]
}

/** One key per project: chats in the same folder share it, other folders never see it. */
export const EXAMPLES_PREFIX = 'ensemble.studio.examples.v1.'
export const examplesKey = (project: string): string => EXAMPLES_PREFIX + JSON.stringify(project)

export const LESSON_MAX = 600
const NOTE_MAX = 300
const NAME_MAX = 240
const PATH_MAX = 4096
/** Examples in use per project, and records kept in all (the oldest rejected, retired or replaced go first). */
export const ACTIVE_MAX = 40
export const KEEP_MAX = 60
/** The longest moment an example may hold, in seconds. */
export const MOMENT_MAX = 600

const STATUSES: ReadonlySet<string> = new Set(['active', 'rejected', 'retired', 'superseded'])
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const ms = (x: number): number => Math.round(x * 1000) / 1000
const same = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.trim().slice(0, max) : '')

/** The last part of a path, on Windows or anywhere else. */
export function fileName(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts[parts.length - 1] || p
}

/** The criteria the preferred cut won in a comparison's ratings. */
export function wonOn(criteria: Partial<Record<string, string>>, preferred: Side | null): string[] {
  if (!preferred) return []
  return Object.entries(criteria).filter(([, v]) => v === preferred).map(([k]) => k)
}

// ───────────── reading what was kept ─────────────

function cutOf(x: unknown): ExampleCut | null {
  if (typeof x !== 'object' || x === null) return null
  const c = x as Partial<ExampleCut>
  if (typeof c.path !== 'string' || !c.path.trim() || c.path.length > PATH_MAX) return null
  if (c.side !== 'A' && c.side !== 'B') return null
  if (!finite(c.start) || !finite(c.end) || c.start < 0 || c.end <= c.start || c.end - c.start > MOMENT_MAX) return null
  // A draft says the name, so a stored name is never more than a file's own name, whatever was stored.
  const named = text(c.name, PATH_MAX)
  return { name: (named ? fileName(named) : fileName(c.path)).slice(0, NAME_MAX), path: c.path, side: c.side, start: ms(c.start), end: ms(c.end) }
}

const KEY = /^[a-z][a-z0-9_]*$/

function criteriaOf(x: unknown, known?: readonly string[]): Criterion[] {
  if (!Array.isArray(x)) return []
  const ok = (k: unknown): k is Criterion => typeof k === 'string' && (known ? known.includes(k) : KEY.test(k))
  return [...new Set(x.filter(ok))]
}

function exampleOf(x: unknown, project: string, known?: readonly string[]): CreativeExample | null {
  if (typeof x !== 'object' || x === null) return null
  const e = x as Partial<CreativeExample>
  if (typeof e.id !== 'string' || !e.id || e.id.length > 120 || e.project !== project) return null
  const lesson = text(e.lesson, LESSON_MAX)
  const won = cutOf(e.won)
  const lost = cutOf(e.lost)
  if (!lesson || !won || !lost || same(won.path, lost.path) || won.side === lost.side) return null
  const from = e.from as CreativeExample['from'] | undefined
  if (!from || typeof from.chatId !== 'string' || typeof from.comparisonId !== 'string' || !from.comparisonId) return null
  if (typeof e.status !== 'string' || !STATUSES.has(e.status) || !finite(e.createdAt) || !finite(e.updatedAt)) return null
  const note = text(e.note, NOTE_MAX)
  const d = e.drafted
  return {
    id: e.id,
    project,
    lesson,
    won,
    lost,
    criteria: criteriaOf(e.criteria, known),
    from: { chatId: from.chatId, comparisonId: from.comparisonId },
    status: e.status as ExampleStatus,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    ...(note ? { note } : {}),
    ...(typeof e.supersedes === 'string' && e.supersedes ? { supersedes: e.supersedes } : {}),
    ...(typeof e.supersededBy === 'string' && e.supersededBy ? { supersededBy: e.supersededBy } : {}),
    ...(d && Number.isInteger(d.count) && d.count > 0 && finite(d.at) ? { drafted: { count: d.count, at: d.at } } : {}),
  }
}

/** Newest change first. */
const order = (list: CreativeExample[]): CreativeExample[] => [...list].sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))

/**
 * A project's examples as kept, or an empty store that is off. A damaged record, one with an unknown
 * criterion dropped from it, or one that belongs to another project is left out; the rest still read.
 */
export function readExamples(raw: string | null, project: string, known?: readonly string[]): ExampleStore {
  const empty: ExampleStore = { project, on: false, examples: [] }
  if (!project) return empty
  try {
    const data = JSON.parse(raw || 'null') as { project?: unknown; on?: unknown; examples?: unknown } | null
    if (typeof data !== 'object' || data === null || data.project !== project) return empty
    const seen = new Set<string>()
    const examples: CreativeExample[] = []
    for (const x of Array.isArray(data.examples) ? data.examples : []) {
      const e = exampleOf(x, project, known)
      if (!e || seen.has(e.id)) continue
      seen.add(e.id)
      examples.push(e)
    }
    // A link to a record that is gone says nothing any more.
    for (const e of examples) {
      if (e.supersedes && !seen.has(e.supersedes)) delete e.supersedes
      if (e.supersededBy && !seen.has(e.supersededBy)) delete e.supersededBy
    }
    return { project, on: data.on === true, examples: order(examples) }
  } catch {
    return empty
  }
}

export const writeExamples = (s: ExampleStore): string => JSON.stringify({ v: 1, project: s.project, on: s.on, examples: s.examples })

// ───────────── changes, each with its undo ─────────────

/**
 * What a change replaced: each example it touched as it was before (null: it did not exist), how it
 * left each of them (null: gone), and the on-off setting when it switched it. Putting these back undoes
 * the change without touching anything else; canRevert says whether one of them changed since.
 */
export interface Undo {
  label: string
  before: Record<string, CreativeExample | null>
  after: Record<string, string | null>
  on?: boolean
}
export type Changed = { store: ExampleStore; undo: Undo }
export type Refused = { error: string }
export const refused = (r: Changed | Refused): r is Refused => 'error' in r

/** How a record stands, to tell a later change from none. Being added to a draft is not a change. */
const stamp = (e: CreativeExample | undefined): string | null => (e ? `${e.updatedAt}:${e.status}` : null)

function change(store: ExampleStore, label: string, next: CreativeExample[], touched: string[], on = store.on): Changed {
  const before: Record<string, CreativeExample | null> = {}
  const after: Record<string, string | null> = {}
  for (const id of touched) {
    before[id] = store.examples.find((e) => e.id === id) || null
    after[id] = stamp(next.find((e) => e.id === id))
  }
  return { store: { ...store, on, examples: order(next) }, undo: { label, before, after, ...(on !== store.on ? { on: store.on } : {}) } }
}

/** False once an example the change touched was changed again (in another part of the window, say). */
export function canRevert(store: ExampleStore, undo: Undo): boolean {
  return Object.entries(undo.after).every(([id, was]) => stamp(store.examples.find((e) => e.id === id)) === was)
}

export function revert(store: ExampleStore, undo: Undo): ExampleStore {
  let examples = store.examples
  for (const [id, was] of Object.entries(undo.before)) {
    // Drafts it was added to since stay counted: they happened.
    const now = examples.find((e) => e.id === id)?.drafted
    examples = examples.filter((e) => e.id !== id)
    if (was) examples = [...examples, now ? { ...was, drafted: now } : was]
  }
  return { ...store, on: undo.on ?? store.on, examples: order(examples) }
}

export const turnOn = (s: ExampleStore): Changed => change(s, 'Examples turned on', s.examples, [], true)
/** Off keeps what was kept, unused: nothing is recalled and nothing new is kept until it is on again. */
export const turnOff = (s: ExampleStore): Changed => change(s, 'Examples turned off', s.examples, [], false)
/** Every example of this project deleted, and examples turned off. */
export const forgetAll = (s: ExampleStore): Changed => change(s, 'All examples deleted', [], s.examples.map((e) => e.id), false)

/** One moment as the editor marked it, with the cut's length when it is known. */
export interface MomentDraft {
  path: string
  side: Side
  start: number
  end: number
  duration?: number
}

export interface ExampleDraft {
  lesson: string
  won: MomentDraft
  lost: MomentDraft
  criteria: readonly string[]
  from: { chatId: string; comparisonId: string }
  /** The example in use that this one replaces. */
  replaces?: string
}

export function momentError(m: { start: number; end: number; duration?: number }): string | null {
  if (!finite(m.start) || !finite(m.end)) return 'set a start and an end.'
  if (m.start < 0) return 'the start is before the beginning.'
  if (m.end <= m.start) return 'the end must come after the start.'
  if (m.end - m.start > MOMENT_MAX) return `keep the moment under ${MOMENT_MAX / 60} minutes.`
  if (finite(m.duration) && m.duration > 0 && m.end > m.duration + 0.05) return 'the end is past the end of the cut.'
  return null
}

const sameMoment = (a: ExampleCut, b: MomentDraft): boolean => same(a.path, b.path) && a.start === ms(b.start) && a.end === ms(b.end)

/** Why this cannot be kept as it stands, in words for the person, or null when it can. */
export function checkDraft(store: ExampleStore, d: ExampleDraft): string | null {
  if (!store.project) return 'This chat has no project folder, so examples cannot be kept.'
  if (!store.on) return 'Turn on examples for this project first.'
  const lesson = d.lesson.trim()
  if (!lesson) return 'Say what the team should learn from this choice.'
  if (lesson.length > LESSON_MAX) return `Keep the reason under ${LESSON_MAX} characters.`
  if (!d.won.path || !d.lost.path || same(d.won.path, d.lost.path) || d.won.side === d.lost.side) return 'An example needs the preferred cut and the other cut.'
  if (!d.from.comparisonId) return 'An example comes from a blind comparison.'
  const won = momentError(d.won)
  if (won) return 'The preferred cut: ' + won
  const lost = momentError(d.lost)
  if (lost) return 'The other cut: ' + lost
  if (d.replaces && !store.examples.some((e) => e.id === d.replaces && e.status === 'active')) return 'The example it was to replace is no longer in use.'
  if (store.examples.some((e) => e.status === 'active' && e.id !== d.replaces && e.from.comparisonId === d.from.comparisonId && sameMoment(e.won, d.won) && sameMoment(e.lost, d.lost))) {
    return 'These moments are already kept from this comparison.'
  }
  const inUse = store.examples.filter((e) => e.status === 'active').length - (d.replaces ? 1 : 0)
  if (inUse >= ACTIVE_MAX) return `This project already has ${ACTIVE_MAX} examples in use. Retire some first.`
  return null
}

const cutFrom = (m: MomentDraft): ExampleCut => ({ name: fileName(m.path).slice(0, NAME_MAX), path: m.path, side: m.side, start: ms(m.start), end: ms(m.end) })

/** Room for a new one: the oldest records that are not in use go first; examples in use are never dropped. */
function prune(list: CreativeExample[]): CreativeExample[] {
  if (list.length <= KEEP_MAX) return list
  const drop = new Set(
    list
      .filter((e) => e.status !== 'active')
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(0, list.length - KEEP_MAX)
      .map((e) => e.id),
  )
  return list.filter((e) => !drop.has(e.id))
}

/** Keeps the person's choice as an example of this project, replacing an older one when they said so. */
export function keep(store: ExampleStore, d: ExampleDraft, now: number, id: string): Changed | Refused {
  const why = checkDraft(store, d)
  if (why) return { error: why }
  if (!id || store.examples.some((e) => e.id === id)) return { error: 'Could not keep it. Try again.' }
  const example: CreativeExample = {
    id,
    project: store.project,
    lesson: d.lesson.trim(),
    won: cutFrom(d.won),
    lost: cutFrom(d.lost),
    criteria: criteriaOf(d.criteria),
    from: { chatId: d.from.chatId, comparisonId: d.from.comparisonId },
    status: 'active',
    createdAt: now,
    updatedAt: now,
    ...(d.replaces ? { supersedes: d.replaces } : {}),
  }
  const next = [...store.examples.map((e) => (e.id === d.replaces ? { ...e, status: 'superseded' as const, supersededBy: id, updatedAt: now } : e)), example]
  const kept = prune(next)
  const gone = next.filter((e) => !kept.includes(e)).map((e) => e.id)
  return change(store, d.replaces ? 'Example replaced' : 'Example kept', kept, [id, ...(d.replaces ? [d.replaces] : []), ...gone])
}

function setStatus(store: ExampleStore, id: string, status: 'rejected' | 'retired', now: number, note: string, label: string): Changed | Refused {
  const e = store.examples.find((x) => x.id === id)
  if (!e) return { error: 'That example is no longer kept.' }
  if (e.status !== 'active') return { error: 'That example is not in use.' }
  const said = text(note, NOTE_MAX)
  const next = store.examples.map((x) => (x.id === id ? { ...x, status, updatedAt: now, ...(said ? { note: said } : {}) } : x))
  return change(store, label, next, [id])
}

/** The lesson was wrong: it is not recalled again. */
export const reject = (s: ExampleStore, id: string, now: number, note = ''): Changed | Refused => setStatus(s, id, 'rejected', now, note, 'Example rejected')
/** It was right but no longer applies (the series changed its rules): it is not recalled again. */
export const retire = (s: ExampleStore, id: string, now: number, note = ''): Changed | Refused => setStatus(s, id, 'retired', now, note, 'Example retired')

/** Back in use. One that was replaced stops pointing at its replacement, which stays as it is. */
export function restore(store: ExampleStore, id: string, now: number): Changed | Refused {
  const e = store.examples.find((x) => x.id === id)
  if (!e) return { error: 'That example is no longer kept.' }
  if (e.status === 'active') return { error: 'That example is already in use.' }
  if (store.examples.filter((x) => x.status === 'active').length >= ACTIVE_MAX) return { error: `This project already has ${ACTIVE_MAX} examples in use. Retire some first.` }
  const next = store.examples.map((x) => {
    if (x.id !== id) return x
    const back: CreativeExample = { ...x, status: 'active', updatedAt: now }
    delete back.note
    delete back.supersededBy
    return back
  })
  return change(store, 'Example back in use', next, [id])
}

/** Deleted from this project: gone from this computer once the undo is gone. */
export function remove(store: ExampleStore, id: string): Changed | Refused {
  if (!store.examples.some((e) => e.id === id)) return { error: 'That example is no longer kept.' }
  return change(store, 'Example deleted', store.examples.filter((e) => e.id !== id), [id])
}

/** The examples the person added to a draft, counted. Not a message sent: only that it was put in a draft. */
export function noteDrafted(store: ExampleStore, ids: readonly string[], now: number): Changed {
  const hit = new Set(ids)
  const next = store.examples.map((e) => (hit.has(e.id) ? { ...e, drafted: { count: (e.drafted?.count || 0) + 1, at: now } } : e))
  return change(store, 'Added to a draft', next, store.examples.filter((e) => hit.has(e.id)).map((e) => e.id))
}

// ───────────── recalled on the next edit ─────────────

/** What is being edited now: the cuts' names, what the editor wrote, and what the choice was won on. */
export interface RecallContext {
  names: readonly string[]
  text: string
  criteria?: readonly string[]
  /** The comparison under way: what was kept from it is not recalled to it. */
  comparisonId?: string
}

export interface Recalled {
  example: CreativeExample
  /** Why it is shown: the criteria both choices were won on, the words both use, the same series of files. */
  criteria: Criterion[]
  words: string[]
  series: boolean
  score: number
}

const STOP: ReadonlySet<string> = new Set(
  ('the and for but not with this that from into over than then they them their there here what when where which while ' +
    'have has had was were are its it’s our out you your yours his her she him who why how all any can could should would ' +
    'will just more most less very much also only even still like make made makes keep kept cut cuts one two too off too ' +
    'about after before because been being each other some such these those does did doing done get got goes going version ' +
    'better best good great nice feel feels felt think looks look looked really want need needs way bit lot thing things').split(/\s+/),
)

/** The words of a text worth matching on: lower case, plural s dropped, no short or common words. */
export function wordsOf(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w))
}

const VERSION = /^(?:v\d+|\d+|final|cut|edit|take|draft|new|old|copy|export|render|version|alt|rev\d*|mp4|webm|mov|mkv)$/

/** What names a series of files ("orchid-ep12-final-v3.mp4" gives orchid and ep12): not versions or kinds. */
export function seriesWords(name: string): string[] {
  return fileName(name)
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !VERSION.test(w))
}

/**
 * The examples in use that bear on this edit, best first, each with why: a criterion both choices
 * were won on counts one (up to three), a word both use counts two (up to three words), and files of
 * the same series count one. Below two, or on criteria alone, an example is not shown unasked: it must
 * share a word or a series with this edit. `min` 0 lists every one.
 */
export function recall(store: ExampleStore, ctx: RecallContext, limit = 3, min = 2): Recalled[] {
  if (!store.on) return []
  const mine = new Set(ctx.criteria || [])
  const said = new Set(wordsOf(ctx.text))
  const stems = new Set(ctx.names.flatMap(seriesWords))
  const out: Recalled[] = []
  for (const e of store.examples) {
    if (e.status !== 'active' || (ctx.comparisonId && e.from.comparisonId === ctx.comparisonId)) continue
    const criteria = e.criteria.filter((k) => mine.has(k))
    const words = [...new Set(wordsOf(e.lesson))].filter((w) => said.has(w))
    const series = [e.won.name, e.lost.name].flatMap(seriesWords).some((w) => stems.has(w))
    const score = Math.min(criteria.length, 3) + Math.min(words.length, 3) * 2 + (series ? 1 : 0)
    if (score >= min && (min <= 0 || words.length > 0 || series)) out.push({ example: e, criteria, words: words.slice(0, 3), series, score })
  }
  return out.sort((a, b) => b.score - a.score || b.example.updatedAt - a.example.updatedAt).slice(0, Math.max(0, limit))
}

/** The examples in use, newest first, for choosing one by hand. */
export const inUse = (store: ExampleStore, comparisonId?: string): CreativeExample[] =>
  store.on ? store.examples.filter((e) => e.status === 'active' && (!comparisonId || e.from.comparisonId !== comparisonId)) : []

// ───────────── what a draft says ─────────────

const span = (c: ExampleCut): string => `${timecode(c.start)}–${timecode(c.end)}`
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The pair in words: names and times, never a path. */
export const pairLine = (e: CreativeExample): string => `Prefer ${JSON.stringify(e.won.name)} ${span(e.won)} over ${JSON.stringify(e.lost.name)} ${span(e.lost)}`

/** One example as the draft says it. */
export const exampleLine = (e: CreativeExample): string => `- ${pairLine(e)}: ${oneLine(e.lesson)}`

/** Why an example is offered for this edit, in words. `label` names a criterion. */
export function whyShown(r: Recalled, label: (criterion: string) => string = (k) => k): string {
  const parts: string[] = []
  if (r.criteria.length) parts.push(`both choices won on ${r.criteria.map(label).join(', ')}`)
  if (r.words.length) parts.push(`both mention ${r.words.map((w) => `“${w}”`).join(', ')}`)
  if (r.series) parts.push('files of the same series')
  return parts.length ? 'Shown because ' + parts.join(' · ') : 'Not matched to this edit'
}

/** The words examples add to a revision draft, for the person to read and edit first. Empty for none. */
export function exampleBlock(list: readonly CreativeExample[]): string {
  if (!list.length) return ''
  const one = list.length === 1
  return [
    one
      ? 'An example from this project, chosen by me in an earlier blind comparison (the files are not attached):'
      : 'Examples from this project, chosen by me in earlier blind comparisons (the files are not attached):',
    ...list.map(exampleLine),
    one ? 'Apply it where it fits this cut, and tell me if it does not apply.' : 'Apply them where they fit this cut, and tell me which do not apply.',
  ].join('\n')
}

// ───────────── what the person ticked, and edited, for a draft ─────────────

/** The examples the person ticked, for one project and one comparison ('' for an edit outside one). */
export interface Ticks {
  project: string
  comparisonId: string
  ids: readonly string[]
}

/** What the words for a draft are made from now: the ticked examples still in use, in the order ticked. */
export interface DraftSelection {
  project: string
  comparisonId: string
  ids: string[]
  block: string
}

/** What the person wrote over those words, and exactly what it was written over. */
export interface DraftEdit {
  text: string
  project: string
  comparisonId: string
  ids: string
  from: string
}

/**
 * The ticked examples as they stand: only those of this project and comparison that are still in use.
 * One replaced, retired or rejected since (here or in another part of the window) drops out at once.
 */
export function selection(store: ExampleStore, ticks: Ticks, comparisonId = ''): DraftSelection {
  const fits = !!store.project && ticks.project === store.project && ticks.comparisonId === comparisonId
  const offered = new Map(inUse(store, comparisonId || undefined).map((e) => [e.id, e]))
  const chosen = fits ? [...new Set(ticks.ids)].flatMap((id) => offered.get(id) ?? []) : []
  return { project: store.project, comparisonId, ids: chosen.map((e) => e.id), block: exampleBlock(chosen) }
}

export const editOf = (text: string, now: DraftSelection): DraftEdit => ({ text, project: now.project, comparisonId: now.comparisonId, ids: JSON.stringify(now.ids), from: now.block })

/** True while an edit was made for exactly this project, comparison, ticked examples and their words. */
export const editHolds = (now: DraftSelection, edit: DraftEdit | null): edit is DraftEdit =>
  !!edit && !!now.ids.length && edit.project === now.project && edit.comparisonId === now.comparisonId && edit.ids === JSON.stringify(now.ids) && edit.from === now.block

/**
 * The words examples add to a draft now: nothing with none ticked; the person's edit while it still holds;
 * otherwise the ticked examples' own words. An edit never outlives what it was written over.
 */
export const draftWords = (now: DraftSelection, edit: DraftEdit | null): string => (!now.ids.length ? '' : editHolds(now, edit) ? edit.text : now.block)

/** A moment around the playhead to start from: three seconds, inside the cut. */
export function momentAround(at: number, duration: number): { start: number; end: number } {
  const d = finite(duration) && duration > 0 ? duration : 0
  if (!d) return { start: 0, end: 0 }
  const t = Math.min(d, Math.max(0, finite(at) ? at : 0))
  let start = Math.max(0, t - 1.5)
  const end = Math.min(d, start + 3)
  if (end - start < 3) start = Math.max(0, end - 3)
  return { start: ms(start), end: ms(end) }
}
