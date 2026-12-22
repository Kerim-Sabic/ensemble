// What the timeline and the brain need from the library's days (src/shared/cortex-time.ts): each note's place in time
// as a number the graphics card can compare, the busy days, one day's list, and how fast the film runs. Pure.
import { dayAt, dayNumber, dayOf, type CortexTime, type TimeEvent, type TimeNote, type TimeOrigin } from '../../../../../../shared/cortex-time'

/** One day, counted from the first (1). */
export interface DayCount {
  /** Notes written that day, without the ones an import dated. */
  fresh: number
  bulk: number
  changed: number
  linked: number
  moved: number
  gone: number
}

export interface TimeModel {
  time: CortexTime
  /** Days from the first to today, at least 1. Today is day `days`. */
  days: number
  per: DayCount[]
  /** Notes and links there were at the end of each day (index = day; 0 is before the first). */
  notesBy: Uint32Array
  linksBy: Uint32Array
  /** Of the notes there were at the end of each day, those deleted since. They are counted and cannot be drawn. */
  goneBy: Uint32Array
  /** The last day of which it is not known whether more notes were there that are gone now. */
  unsureTo: number
  /** Days on which something happened, in order. */
  active: number[]
  /** The days with the most new notes, busiest first: marked on the timeline. */
  busiest: number[]
  /** Notes without any usable date. They are shown as of today only. */
  undated: number
  /** The day each note was written as the brain counts it (see BrainRenderer.setTime). */
  births: Map<string, number>
  /** The day a link was made, where it is known: `a\nb` in the direction it was written. */
  links: Map<string, number>
  notesOn: Map<number, TimeNote[]>
  eventsOn: Map<number, TimeEvent[]>
}

/** Notes later than this fraction of a day would not be whole when the day is looked at. */
const SPREAD = 0.6
const none = (): DayCount => ({ fresh: 0, bulk: 0, changed: 0, linked: 0, moved: 0, gone: 0 })
export const something = (d: DayCount | undefined): boolean => !!d && d.fresh + d.bulk + d.changed + d.linked + d.moved + d.gone > 0

export function timeModel(time: CortexTime, edges: { source: string; target: string }[]): TimeModel {
  const from = dayNumber(time.first)
  const days = Math.max(1, dayNumber(time.today) - from + 1)
  const at = (day: string): number => Math.min(days, Math.max(1, dayNumber(day) - from + 1))
  const per = Array.from({ length: days + 1 }, none)
  const notesOn = new Map<number, TimeNote[]>()
  const eventsOn = new Map<number, TimeEvent[]>()
  const births = new Map<string, number>()
  let undated = 0
  for (const n of time.notes) {
    if (!n.day) {
      undated++
      // It is here, and nobody knows since when: it joins at the very end, without a glow.
      births.set(n.path, -(days + SPREAD))
      continue
    }
    const d = at(n.day)
    ;(notesOn.get(d) ?? notesOn.set(d, []).get(d)!).push(n)
    if (n.bulk === undefined) per[d].fresh++
    else per[d].bulk++
  }
  for (const [d, list] of notesOn) {
    list.sort((a, b) => Number(a.bulk !== undefined) - Number(b.bulk !== undefined) || (a.at ?? 0) - (b.at ?? 0) || (a.title < b.title ? -1 : 1))
    list.forEach((n, k) => births.set(n.path, (d + (SPREAD * k) / list.length) * (n.bulk === undefined ? 1 : -1)))
  }
  const links = new Map<string, number>()
  for (const e of time.events) {
    if (e.day > time.today) continue // its day has not come by this computer's clock
    const d = at(e.day)
    ;(eventsOn.get(d) ?? eventsOn.set(d, []).get(d)!).push(e)
    if (e.kind === 'changed') per[d].changed++
    else if (e.kind === 'linked') {
      per[d].linked++
      if (!e.dead && !e.toDead) links.set(`${e.path}\n${e.to}`, d + SPREAD / 2)
    } else if (e.kind === 'moved') per[d].moved++
    else if (e.kind === 'gone') per[d].gone++
    else per[d].linked++
  }
  const notesBy = new Uint32Array(days + 1)
  const linksBy = new Uint32Array(days + 1)
  const goneBy = new Uint32Array(days + 1)
  for (const p of time.past ?? []) {
    const to = dayNumber(p.to) - from + 1
    for (let d = at(p.from); d < to && d <= days; d++) goneBy[d]++
  }
  for (let d = 1; d <= days; d++) notesBy[d] = per[d].fresh + per[d].bulk
  notesBy[days] += undated
  for (const e of edges) {
    const a = births.get(e.source)
    const b = births.get(e.target)
    if (a === undefined || b === undefined) continue
    linksBy[Math.min(days, Math.floor(Math.max(Math.abs(a), Math.abs(b), links.get(`${e.source}\n${e.target}`) ?? 0)))]++
  }
  const active: number[] = []
  for (let d = 1; d <= days; d++) {
    notesBy[d] += notesBy[d - 1]
    linksBy[d] += linksBy[d - 1]
    if (something(per[d])) active.push(d)
  }
  const top = active.filter((d) => per[d].fresh >= 3).sort((a, b) => per[b].fresh - per[a].fresh || a - b)
  // A day that stands out has clearly more than a usual day with new notes.
  const usual = active.filter((d) => per[d].fresh > 0).map((d) => per[d].fresh).sort((a, b) => a - b)
  const median = usual[Math.floor(usual.length / 2)] ?? 0
  // Before the record began, and before it was damaged, a note could go without a trace; and one that went may be one that came.
  const known = [time.since, time.hurt, time.mixed].filter((d): d is string => !!d).map((d) => dayNumber(d) - from + 1)
  return { time, days, per, notesBy, linksBy, goneBy, unsureTo: known.length && !undated && !time.away ? Math.max(...known) : days, active, busiest: top.filter((d) => per[d].fresh >= 2 * median).slice(0, 3), undated, births, links, notesOn, eventsOn }
}

export const dateOf = (m: Pick<TimeModel, 'time'>, d: number): string => dayAt(dayNumber(m.time.first) + d - 1)
export const dayIndex = (m: Pick<TimeModel, 'time' | 'days'>, date: string): number => Math.min(m.days, Math.max(1, dayNumber(date) - dayNumber(m.time.first) + 1))

/** Births for the brain's own arrays. A linked but unwritten note appears with the first note that links to it. */
export function birthsFor(m: TimeModel, nodes: { id: string; ghost?: boolean }[], pairs: ArrayLike<number>): { node: Float32Array; edge: Float32Array } {
  const late = m.days + SPREAD
  const node = new Float32Array(nodes.length)
  nodes.forEach((n, i) => (node[i] = m.births.get(n.id) ?? -late))
  const edge = new Float32Array(pairs.length / 2)
  for (let e = 0; e < edge.length; e++) {
    const a = pairs[2 * e]
    const b = pairs[2 * e + 1]
    for (const [x, y] of [[a, b], [b, a]] as const) if (nodes[x].ghost && !nodes[y].ghost && Math.abs(node[y]) < Math.abs(node[x])) node[x] = -Math.abs(node[y])
    edge[e] = m.links.get(`${nodes[a].id}\n${nodes[b].id}`) ?? 0
  }
  return { node, edge }
}

/**
 * How far each part of the brain's surface has its colour at a moment: by the share of its notes, and of its lobe's,
 * that were there. A lobe that holds nothing follows the library as a whole. At the end all of it is 1.
 */
export function wakeFor(births: Float32Array, partOf: ArrayLike<number>, lobeOf: string[]): (at: number, out: Float32Array) => void {
  const all: number[] = []
  const parts = lobeOf.map((): number[] => [])
  const lobes = new Map<string, number[]>()
  births.forEach((b, i) => {
    const day = Math.abs(b)
    const p = partOf[i]
    all.push(day)
    if (p === undefined || p < 0 || p >= parts.length) return
    parts[p].push(day)
    ;(lobes.get(lobeOf[p]) ?? lobes.set(lobeOf[p], []).get(lobeOf[p])!).push(day)
  })
  for (const list of [all, ...parts, ...lobes.values()]) list.sort((a, b) => a - b)
  const share = (list: number[], at: number): number => {
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[mid] <= at) lo = mid + 1
      else hi = mid
    }
    return list.length ? Math.sqrt(lo / list.length) : 1
  }
  return (at, out) => {
    const whole = share(all, at)
    const by = new Map([...lobes].map(([lobe, list]) => [lobe, share(list, at)]))
    for (let p = 0; p < parts.length; p++) {
      const lobe = by.get(lobeOf[p]) ?? whole
      out[p] = parts[p].length ? 0.4 * lobe + 0.6 * share(parts[p], at) : lobe
    }
  }
}

/** The day `step` active days away, or the end of the range. */
export function stepActive(m: TimeModel, d: number, step: 1 | -1): number {
  if (step > 0) return m.active.find((x) => x > d) ?? m.days
  for (let i = m.active.length - 1; i >= 0; i--) if (m.active[i] < d) return m.active[i]
  return 1
}

// ───────────── the timeline's bars ─────────────

export interface Bar {
  /** First and last day it stands for. */
  from: number
  to: number
  fresh: number
  touched: number
  bulk: number
}
/** Days gathered into at most `room` bars, over the days `first` to `last`. */
export function bars(m: TimeModel, first: number, last: number, room: number): Bar[] {
  const span = last - first + 1
  const each = Math.max(1, Math.ceil(span / Math.max(1, room)))
  const out: Bar[] = []
  for (let d = first; d <= last; d += each) {
    const b: Bar = { from: d, to: Math.min(last, d + each - 1), fresh: 0, touched: 0, bulk: 0 }
    for (let x = b.from; x <= b.to; x++) {
      const p = m.per[x]
      b.fresh += p.fresh
      b.touched += p.changed + p.linked + p.moved
      b.bulk += p.bulk
    }
    out.push(b)
  }
  return out
}

/** Months, quarters or years to write under the bars, never closer than `apart` pixels. */
export function ticks(m: TimeModel, first: number, last: number, width: number, apart = 62): { day: number; text: string; strong: boolean }[] {
  const px = width / (last - first + 1)
  const out: { day: number; text: string; strong: boolean }[] = []
  const start = dateOf(m, first)
  let y = Number(start.slice(0, 4))
  let mo = Number(start.slice(5, 7))
  const every = [1, 2, 3, 6, 12].find((k) => 30 * k * px >= apart) ?? 12 * Math.ceil(apart / (365 * px))
  const base = dayNumber(m.time.first)
  for (;;) {
    mo++
    if (mo > 12) (mo = 1), y++
    const d = dayNumber(`${y}-${String(mo).padStart(2, '0')}-01`) - base + 1
    if (d > last) break
    const months = (y * 12 + mo - 1) % every
    if (months !== 0) continue
    out.push({ day: d, text: mo === 1 || every >= 12 ? String(y) : new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' }), strong: mo === 1 })
  }
  // A short stretch without a first of a month in it: the days themselves.
  if (out.length < 2 && last > first) {
    const step = Math.max(1, Math.ceil(apart / px))
    const list: typeof out = []
    for (let d = first; d <= last; d += step) list.push({ day: d, text: shortDate(dateOf(m, d)), strong: false })
    return list
  }
  return out
}

// ───────────── the film ─────────────

/** How long the film of these days runs, and where it is after `s` seconds. Days without anything pass about eight times faster. */
export function film(m: TimeModel, first: number, last: number): { seconds: number; at(s: number): number; when(pos: number): number; speed(s: number): number } {
  const n = last - first + 1
  const cum = new Float64Array(n + 1)
  let busy = 0
  for (let i = 0; i < n; i++) {
    const on = something(m.per[first + i])
    if (on) busy++
    cum[i + 1] = cum[i] + (on ? 1 : 0.12)
  }
  const seconds = Math.min(24, Math.max(4, 5 + 0.11 * busy))
  const k = cum[n] / seconds
  const locate = (c: number): number => {
    let lo = 0
    let hi = n
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (cum[mid] <= c) lo = mid
      else hi = mid
    }
    return lo
  }
  return {
    seconds,
    at: (s) => {
      const c = Math.min(cum[n], Math.max(0, s * k))
      const i = locate(c)
      return first + i + Math.min(1, (c - cum[i]) / (cum[i + 1] - cum[i]))
    },
    when: (pos) => {
      const x = Math.min(n, Math.max(0, pos - first))
      const i = Math.min(n - 1, Math.floor(x))
      return (cum[i] + (cum[i + 1] - cum[i]) * (x - i)) / k
    },
    speed: (s) => {
      const i = locate(Math.min(cum[n] - 1e-9, Math.max(0, s * k)))
      return k / (cum[i + 1] - cum[i])
    },
  }
}

/** How strongly a day's new notes are lit: a few shine, hundreds together only glow. */
export const litFor = (count: number): number => Math.min(1, 4.5 / Math.sqrt(Math.max(1, count)))

// ───────────── words ─────────────

const asDate = (day: string): Date => new Date(`${day}T12:00:00`)
export const longDate = (day: string): string => asDate(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
export const shortDate = (day: string): string => asDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
export const midDate = (day: string): string => asDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const many = (n: number, one: string, more = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`

/** What happened on a day, in one line. Imported notes are named as that. */
export function dayWords(d: DayCount): string {
  return [
    d.fresh ? `${many(d.fresh, 'new note')}` : '',
    d.bulk ? `${many(d.bulk, 'note')} brought in` : '',
    d.changed ? `${d.changed.toLocaleString('en-US')} changed` : '',
    d.linked ? many(d.linked, 'link') : '',
    d.moved ? `${d.moved.toLocaleString('en-US')} moved` : '',
    d.gone ? `${d.gone.toLocaleString('en-US')} deleted` : '',
  ].filter(Boolean).join(', ')
}
/** What a screen reader hears for a place on the timeline. */
/**
 * How many notes there were at the end of a day, with "at least" where deleted ones may be missing from the count.
 * Those known to be deleted since count too.
 */
export const thereBy = (m: TimeModel, d: number): string => `${(d < m.days ? d <= m.unsureTo : m.time.away) ? 'at least ' : ''}${many(m.notesBy[d] + (d < m.days ? m.goneBy[d] : 0), 'note')}`
export const spokenDay = (m: TimeModel, d: number): string => `${longDate(dateOf(m, d))}. ${dayWords(m.per[d]) || 'Nothing recorded'}. ${capital(thereBy(m, d))} by then.`
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

export interface DayGroup {
  key: string
  origin?: TimeOrigin
  notes: TimeNote[]
}
/** A day's new notes by where they came from: studies first, then chats, then the rest. The import's notes are apart. */
export function dayGroups(notes: TimeNote[]): DayGroup[] {
  const out = new Map<string, DayGroup>()
  for (const n of notes) {
    if (n.bulk !== undefined) continue
    const o = n.origin
    const key = o ? `${o.kind}:${o.studyId || o.chatId || o.label}:${o.shared ? 'shared' : ''}:${o.who || ''}` : ''
    ;(out.get(key) ?? out.set(key, { key, origin: o, notes: [] }).get(key)!).notes.push(n)
  }
  const rank = (g: DayGroup): number => (g.origin?.kind === 'study' ? 0 : g.origin?.kind === 'chat' ? 1 : g.origin?.kind === 'you' ? 2 : g.origin ? 3 : 4)
  return [...out.values()].sort((a, b) => rank(a) - rank(b))
}

/** How the days of this library are known, for the quiet line under a day's list. */
export function sureness(t: CortexTime): { text: string; notes: number }[] {
  const c = { seen: 0, note: 0, name: 0, by: 0, bulk: 0, none: 0 }
  for (const n of t.notes) c[n.bulk !== undefined ? 'bulk' : n.from]++
  const say = (notes: number, one: string, many: string): { text: string; notes: number } => ({ text: notes === 1 ? one : many, notes })
  return [
    say(c.note, 'says its own day', 'say their own day'),
    say(c.seen, 'was seen as it was made', 'were seen as they were made'),
    say(c.name, 'has the day in its name', 'have the day in their name'),
    say(c.by, 'was here by the day shown, maybe earlier: only its file’s time or last update is known', 'were here by the day shown, maybe earlier: only their file’s time or last update is known'),
    say(c.bulk, 'shares its date with an import or a copy', 'share one date from an import or a copy'),
    say(c.none, 'has no usable date and joins at the end', 'have no usable date and join at the end'),
  ].filter((x) => x.notes)
}

export const todayOf = (): string => dayOf(Date.now())
