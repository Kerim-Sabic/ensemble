// Time travel in Cortex: when each note was written, what was linked and changed on a day, and where it came from.
// Pure, so the app, the window and the checks share one set of rules. The first rule is that a date is never made
// up: every day carries where it came from (`from`), and a date that cannot be true is passed over and said so.
//
// Days are the person's own calendar days ("2026-11-02"), never instants in another time zone: a note that says
// `created: 2026-11-02` was written on 2 November wherever it is read.

/** Where a day comes from, best first. */
export type TimeFrom =
  /** Ensemble was there: it saw the note appear or change, or an agent saved it from a chat. */
  | 'seen'
  /** The note's own properties say so. */
  | 'note'
  /** The date in the note's file name. */
  | 'name'
  /** Only that it was there by then: the file's own time, or the day the note says it was last updated. */
  | 'by'
  /** Nothing usable. */
  | 'none'

export interface TimeOrigin {
  /** The chat is from before it was kept whether others were ever in it: neither its name nor which one it was is told. */
  unsure?: true
  kind: 'study' | 'chat' | 'you' | 'outside'
  /** The study's topic or the chat's title. Empty when it may not be told. */
  label: string
  /** Who did it: a teammate's name, or the author a note names. */
  who?: string
  chatId?: string
  studyId?: string
  /** It came from a chat other people are in: which one, and who, stays out of this view. */
  shared?: boolean
}

export interface TimeNote {
  path: string
  title: string
  /** The day it was written, as well as that is known. Null: there is no usable date. */
  day: string | null
  /** The moment, when one is known, for the order within a day. */
  at?: number
  from: TimeFrom
  /** What was wrong with a date that was passed over, in plain words. */
  doubt?: string
  /** One of many that carry the same date because of a copy, an import or a script (an index into `bulk`). */
  bulk?: number
  origin?: TimeOrigin
}

export type TimeEventKind = 'changed' | 'linked' | 'unlinked' | 'moved' | 'gone'
export interface TimeEvent {
  day: string
  at?: number
  kind: TimeEventKind
  path: string
  title: string
  /** linked, unlinked: the note on the other end. */
  to?: string
  /** The note is gone now (`toDead`: the one on the other end). What happened to it stays told; there is nothing to open. */
  dead?: true
  toDead?: true
  /** moved: where it was before. */
  was?: string
  from: TimeFrom
  origin?: TimeOrigin
}

export interface TimeBulk {
  day: string
  notes: number
  /** copied: many files got their time within moments. stated: many notes state the same date. */
  why: 'copied' | 'stated'
}

export interface CortexTime {
  library: string
  today: string
  /** The first day anything is dated to. Equal to today when there is nothing earlier. */
  first: string
  /** Since when Ensemble has kept its own record of what appears, changes, moves and goes in this library. */
  since: string | null
  notes: TimeNote[]
  events: TimeEvent[]
  bulk: TimeBulk[]
  /** Notes that are gone: from which day to which they were there. They are not drawn, and still count on those days. */
  past: { from: string; to: string }[]
  /** On this day at the latest a note went that may be one that came: they are counted as one, so there may have been more. */
  mixed?: string
  /** So many notes are not to be found right now without being known as deleted: a drive or a folder may be away. They count on the days before. */
  away?: number
  /** The record was damaged, noticed on this day: what it knew from before may be missing. */
  hurt?: string
  /** The record is full: of the days up to this one it no longer has every change. */
  cut?: string
  /** Things recorded later than this computer's clock now says. They are left out until their day has come. */
  later?: number
  /** Whether the chats have been looked through for where notes came from. */
  chats: 'read' | 'not yet'
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0')
const DAY = 86_400_000

/** The person's calendar day of a moment. */
export function dayOf(at: number): string {
  const d = new Date(at)
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** Days since 1970 of a calendar day: whole numbers that never drift with clock changes. */
export const dayNumber = (day: string): number => Math.round(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY)
export const dayAt = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10)

/** Before this a date in a note is about its subject ("1815-06-18"), or a computer's empty clock, not when it was written. */
export const EARLIEST = '1995-01-01'

const real = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return y >= 1000 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${pad(y, 4)}-${pad(m)}-${pad(d)}` : null
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * A date as people and programs write it in a note. A bare day stays that day. A moment with an offset (or Z) is
 * turned into the person's own day; one without is taken as their local time. Two readings ("03/04/2026") are none.
 */
export function readDate(raw: string | undefined): { day: string; at?: number } | null {
  if (!raw) return null
  // The same few hundred days come up again and again in a library. A moment is another day in another time zone.
  const zone = new Date(2026, 0, 1).getTimezoneOffset() * 10_000 + new Date(2026, 6, 1).getTimezoneOffset()
  if (zone !== readIn) {
    read.clear()
    readIn = zone
  }
  let d = read.get(raw)
  if (d === undefined) {
    if (read.size > 4000) read.clear()
    read.set(raw, (d = parseDate(raw)))
  }
  return d
}
const read = new Map<string, { day: string; at?: number } | null>()
let readIn = NaN
function parseDate(raw: string): { day: string; at?: number } | null {
  const s = raw.trim().replace(/^\[\[|\]\]$/g, '').replace(/^["']|["']$/g, '').trim()
  if (!s) return null
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(s)
  if (m) {
    const day = real(+m[1], +m[2], +m[3])
    if (!day) return null
    if (m[4] === undefined) return { day }
    if (+m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59) return { day }
    if (!m[7]) return { day, at: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() }
    const zone = /z/i.test(m[7]) ? 0 : (m[7][0] === '-' ? -1 : 1) * (Number(m[7].slice(1, 3)) * 60 + Number(m[7].slice(-2)))
    const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - zone * 60_000
    return { day: dayOf(at), at }
  }
  m = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\.?$/.exec(s)
  if (m) return wrap(real(+m[3], +m[2], +m[1]))
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s)
  if (m) return +m[1] > 12 ? wrap(real(+m[3], +m[2], +m[1])) : +m[2] > 12 || m[1] === m[2] ? wrap(real(+m[3], +m[1], +m[2])) : null
  m = /^(?:[a-z]+,\s*)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s)
  if (m) return named(m[1], +m[2], +m[3])
  m = /^(?:[a-z]+,\s*)?(\d{1,2})(?:st|nd|rd|th)?\.?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(s)
  if (m) return named(m[2], +m[1], +m[3])
  return null
}
const wrap = (day: string | null): { day: string } | null => (day ? { day } : null)
const named = (month: string, d: number, y: number): { day: string } | null => {
  const k = MONTHS.indexOf(month.slice(0, 3).toLowerCase())
  return k < 0 ? null : wrap(real(y, k + 1, d))
}

/** The date a file name starts or ends with ("2026-11-02 Three pricing tiers", "Standup 2026-11-02", "20261102 Notes"). */
export function dateInName(title: string): string | null {
  const m = /(?:^|[^\d])(\d{4})-(\d{2})-(\d{2})(?=$|[^\d])/.exec(title) || /^(\d{4})(\d{2})(\d{2})(?=$|[^\d])/.exec(title)
  if (!m) return null
  // "from 2026-01-01 to 2026-03-31": a stretch the note is about, not the day it was written.
  if ((title.match(/\d{4}-\d{2}-\d{2}/g) || []).length > 1) return null
  return real(+m[1], +m[2], +m[3])
}

const CREATED = ['created', 'date created', 'date-created', 'created_at', 'created-at', 'createdat', 'creation date', 'creation-date', 'created date', 'date_created', 'date']
const UPDATED = ['updated', 'modified', 'date modified', 'date-modified', 'last modified', 'last-modified', 'updated_at', 'updated-at', 'last_updated', 'date updated', 'date_modified']

export interface DateFacts {
  title: string
  props: Record<string, string>
  /** The file's own times. */
  mtime: number
  birth: number
  /** The moment Ensemble saw it appear. */
  seen?: number
  /** A moment something of Ensemble's own proves it was already there (an agent added to it, say). */
  there?: number
}

const sound = (at: number | undefined, now: number): at is number => typeof at === 'number' && at <= now + 60_000 && at >= new Date(1995, 0, 1).getTime()
const say = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** When a note was written, from what is stored about it, and which of those facts it rests on. */
export function writtenOn(f: DateFacts, now: number): Pick<TimeNote, 'day' | 'at' | 'from' | 'doubt'> {
  const today = dayOf(now)
  const seen = sound(f.seen, now) ? f.seen : undefined
  const there = sound(f.there, now) ? f.there : undefined
  const proof = seen !== undefined && there !== undefined ? Math.min(seen, there) : seen ?? there
  let doubt: string | undefined
  /** A stated date, kept only when it can be true. One day ahead is somebody whose day had already begun. */
  const usable = (d: { day: string; at?: number } | null, what: string): { day: string; at?: number } | null => {
    if (!d) return null
    if (d.day > today) {
      if (dayNumber(d.day) - dayNumber(today) <= 1) {
        doubt ??= `${what} says ${say(d.day)}, a day ahead of this computer, so it is shown today.`
        return { day: today }
      }
      doubt ??= `${what} says ${say(d.day)}, which has not come yet, so it was not used.`
      return null
    }
    if (d.day < EARLIEST) {
      doubt ??= `${what} says ${say(d.day)}, too early to be when it was written, so it was not used.`
      return null
    }
    // It cannot have been written after it was already there.
    if (proof !== undefined && d.day > dayOf(proof)) {
      doubt ??= `${what} says ${say(d.day)}, but it was already here on ${say(dayOf(proof))}.`
      return null
    }
    return d
  }
  for (const k of CREATED) {
    const raw = f.props[k]
    if (!raw) continue
    const d = readDate(raw)
    if (!d && k !== 'date' && /\d/.test(raw)) doubt ??= `The note has a date that can be read in more than one way (${raw.slice(0, 30)}), so it was not used.`
    const ok = usable(d, 'The note')
    if (ok) return { ...ok, from: 'note', doubt }
  }
  const name = dateInName(f.title)
  const byName = usable(name ? { day: name } : null, 'Its file name')
  if (byName) return { ...byName, from: 'name', doubt }
  if (seen !== undefined && seen === proof) return { day: dayOf(seen), at: seen, from: 'seen', doubt }
  // From here on it is only known that the note was there by then: the earliest such fact.
  const by: { day: string; at?: number }[] = []
  for (const k of UPDATED) {
    const d = usable(readDate(f.props[k]), 'The note')
    if (d) by.push(d)
  }
  for (const at of [f.birth, f.mtime, there]) if (sound(at, now)) by.push({ day: dayOf(at), at })
  if (!by.length) return { day: null, from: 'none', doubt: doubt || (f.mtime > now + 60_000 ? 'Its file is dated in the future, so there is no day for it.' : undefined) }
  by.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  return { ...by[0], from: 'by', doubt }
}

/** The day a note says it was last updated, when that can be true. */
export function updatedOn(props: Record<string, string>, now: number): { day: string; at?: number } | null {
  let best: { day: string; at?: number } | null = null
  for (const k of UPDATED) {
    const d = readDate(props[k])
    if (d && d.day <= dayOf(now) && d.day >= EARLIEST && (!best || d.day > best.day)) best = d
  }
  return best
}

/** Files that got their time within moments of each other: at least this many, no further apart than this. */
export const TOGETHER = { notes: 12, apart: 20_000 } as const
/** Notes that state the same date: this many, and this share of the library, before it is taken for an import. */
export const STATED = { notes: 30, share: 0.2 } as const

/** The groups of moments that lie so close together that a program made them, not a person: [first, last] of each. */
export function together(times: number[]): [number, number][] {
  const t = times.filter(Number.isFinite).sort((a, b) => a - b)
  const out: [number, number][] = []
  for (let i = 0; i < t.length; ) {
    let j = i
    while (j + 1 < t.length && t[j + 1] - t[j] <= TOGETHER.apart) j++
    if (j - i + 1 >= TOGETHER.notes) out.push([t[i], t[j]])
    i = j + 1
  }
  return out
}
export const within = (spans: [number, number][], at: number | undefined): boolean => at !== undefined && spans.some(([a, b]) => at >= a && at <= b)

/**
 * Finds the days that only look busy: a copy or an import gave every file one time, or a script stamped one date on
 * many notes. The notes are marked, so the view shows them for what they are instead of as a great day of learning.
 */
export function markBulk(notes: TimeNote[]): TimeBulk[] {
  const bulk: TimeBulk[] = []
  const filed = notes.filter((n) => n.from === 'by' && n.at !== undefined)
  for (const span of together(filed.map((n) => n.at!))) {
    const days = new Map<string, TimeNote[]>()
    for (const n of filed) if (within([span], n.at)) days.set(n.day!, [...(days.get(n.day!) || []), n])
    for (const [day, list] of days) {
      for (const n of list) n.bulk = bulk.length
      bulk.push({ day, notes: list.length, why: 'copied' })
    }
  }
  const stated = new Map<string, TimeNote[]>()
  for (const n of notes) if (n.day && n.bulk === undefined && (n.from === 'note' || n.from === 'by')) stated.set(n.day, [...(stated.get(n.day) || []), n])
  for (const [day, list] of stated) {
    if (list.length < Math.max(STATED.notes, notes.length * STATED.share)) continue
    for (const n of list) n.bulk = bulk.length
    bulk.push({ day, notes: list.length, why: 'stated' })
  }
  return bulk
}

export const bulkWords = (b: TimeBulk): string =>
  b.why === 'copied'
    ? `${b.notes.toLocaleString('en-US')} notes got here within moments of each other. That looks like a copy or an import, not a day of writing, and when each was written is not stored.`
    : `${b.notes.toLocaleString('en-US')} notes carry this same date. That is usually an import or a script, so it is not counted as a busy day.`

/** How a day is known, in a few quiet words; nothing when it needs no remark. */
export function fromWords(n: Pick<TimeNote, 'from' | 'bulk'>): string {
  if (n.bulk !== undefined) return 'date shared by many'
  return n.from === 'by' ? 'on or before this day' : n.from === 'name' ? 'date from its name' : n.from === 'none' ? 'no date' : ''
}

const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '')

/** The same days without a name in them: for the moment in which it has changed who a chat is shared with. */
export function nameless(t: CortexTime): CortexTime {
  const bare = <T extends { origin?: TimeOrigin }>(x: T): T => (x.origin && (x.origin.kind === 'chat' || x.origin.kind === 'study') && !x.origin.shared ? { ...x, origin: { kind: x.origin.kind, label: '', unsure: true } } : x)
  return { ...t, notes: t.notes.map(bare), events: t.events.map(bare) }
}

export function originWords(o: TimeOrigin | undefined): string {
  if (!o) return ''
  const by = o.who ? ` · ${o.who}` : ''
  if (o.shared) return o.kind === 'study' ? 'Learned in a shared chat' : 'From a shared chat'
  if (o.unsure) return o.kind === 'study' ? 'Learned in a chat' : 'From a chat'
  if (o.kind === 'study') return `Learned: ${o.label}`
  if (o.kind === 'chat') return `Chat: ${o.label || 'Untitled'}${by}`
  if (o.kind === 'you') return 'You, in Cortex'
  return o.who ? `By ${o.who}` : 'Outside Ensemble'
}

// ───────────── one note's story ─────────────

export interface StoryStep {
  day: string | null
  at?: number
  kind: 'written' | TimeEventKind | 'links'
  text: string
  /** How this is known, when it is less than certain. */
  how?: string
  origin?: TimeOrigin
  /** Another note this step is about. */
  path?: string
}

const WHERE_UNKNOWN = 'Where it came from is not recorded.'

/** Where a note came from and what became of it, oldest first, in plain words. `links`: the notes it links to now. */
export function storyOf(time: CortexTime, path: string, links: { path: string; title: string }[] = []): StoryStep[] {
  const n = time.notes.find((x) => x.path === path)
  if (!n) return []
  const steps: StoryStep[] = []
  const made = n.origin?.kind === 'study' ? 'Learned from a study' : n.origin?.kind === 'chat' ? 'Written from a chat' : n.origin?.kind === 'you' ? 'You wrote it in Cortex' : 'Written'
  const how =
    n.bulk !== undefined && time.bulk[n.bulk]
      ? bulkWords(time.bulk[n.bulk])
      : n.from === 'by'
        ? 'It was here by this day. It may be older: only the file’s own time or its last update is known.'
        : n.from === 'name'
          ? 'From the date in its file name.'
          : n.from === 'note'
            ? 'From the date the note gives.'
            : n.from === 'none'
              ? 'No usable date is stored for it.'
              : ''
  steps.push({ day: n.day, at: n.at, kind: 'written', text: n.from !== 'by' && n.from !== 'none' ? made : n.origin?.kind === 'chat' ? 'Saved from a chat' : n.origin?.kind === 'study' ? made : 'First known', how: [how, n.doubt, n.origin ? '' : WHERE_UNKNOWN].filter(Boolean).join(' '), origin: n.origin })
  const dated = new Set<string>()
  for (const e of time.events) {
    // One that is gone and had the same name is another note.
    if (e.kind === 'linked' && e.to === path && !e.toDead) steps.push({ day: e.day, at: e.at, kind: 'linked', ...(e.dead ? { text: `Linked from ${e.title}, deleted since` } : { text: 'Linked from', path: e.path }), origin: e.origin })
    if (e.path !== path || e.dead) continue
    if (e.kind === 'changed') steps.push({ day: e.day, at: e.at, kind: 'changed', text: 'Changed', how: e.from === 'by' ? 'From the file’s own time.' : '', origin: e.origin })
    else if (e.kind === 'moved') steps.push({ day: e.day, at: e.at, kind: 'moved', text: `Moved here from ${e.was}`, origin: e.origin })
    else if (e.kind === 'linked' || e.kind === 'unlinked') {
      if (e.kind === 'linked') dated.add(e.to!)
      const text = e.kind === 'linked' ? 'Linked to' : 'Link removed to'
      steps.push({ day: e.day, at: e.at, kind: e.kind, ...(e.toDead ? { text: `${text} ${nameOf(e.to!)}, deleted since` } : { text, path: e.to }), origin: e.origin })
    }
  }
  const rest = links.filter((l) => !dated.has(l.path))
  if (rest.length) {
    const last = [...time.events].reverse().find((e) => e.path === path && e.kind === 'changed' && !e.dead)?.day || n.day
    const between = n.day && last && last !== n.day ? `sometime between ${say(n.day)} and ${say(last)}` : last ? `by ${say(last)}` : 'on a day that is not stored'
    steps.push({ day: last, kind: 'links', text: rest.length === 1 ? 'Links to one more note' : `Links to ${rest.length} notes`, how: `${last ? 'Probably made' : 'Made'} ${between}. When a link was added is only known since Ensemble keeps a record${time.since ? ` (${say(time.since)})` : ''}.` })
  }
  const order = (s: StoryStep): string => s.day || ''
  return steps.map((s, i) => ({ s, i })).sort((a, b) => (a.s.kind === 'written' ? -1 : b.s.kind === 'written' ? 1 : order(a.s) < order(b.s) ? -1 : order(a.s) > order(b.s) ? 1 : Number(a.s.kind === 'links') - Number(b.s.kind === 'links') || (a.s.at || 0) - (b.s.at || 0) || a.i - b.i)).map((x) => x.s)
}
