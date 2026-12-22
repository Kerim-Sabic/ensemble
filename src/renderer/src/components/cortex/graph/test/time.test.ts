import { describe, expect, it } from 'vitest'
import { bars, birthsFor, dateOf, dayGroups, dayIndex, film, spokenDay, stepActive, sureness, thereBy, ticks, timeModel, wakeFor } from '../time/model'
import type { CortexTime, TimeNote } from '../../../../../../shared/cortex-time'

const note = (path: string, day: string | null, more: Partial<TimeNote> = {}): TimeNote => ({ path, title: path.replace('.md', ''), day, from: day ? 'note' : 'none', ...more })
const time = (more: Partial<CortexTime> = {}): CortexTime => ({
  library: 'Northwind',
  today: '2026-04-30',
  first: '2026-01-01',
  since: '2026-04-01',
  notes: [
    note('a.md', '2026-01-01', { at: 2 }),
    note('b.md', '2026-01-01', { at: 1 }),
    note('c.md', '2026-02-10', { origin: { kind: 'chat', label: 'Pricing', chatId: 'x' } }),
    note('d.md', '2026-02-10', { origin: { kind: 'study', label: 'speakers', studyId: 's' } }),
    note('e.md', null),
    ...Array.from({ length: 40 }, (_, i) => note(`old ${i}.md`, '2026-03-05', { from: 'by', bulk: 0 })),
  ],
  events: [
    { day: '2026-03-20', kind: 'changed', path: 'a.md', title: 'a', from: 'seen' },
    { day: '2026-04-02', kind: 'linked', path: 'a.md', title: 'a', to: 'c.md', from: 'seen' },
    { day: '2026-04-03', kind: 'gone', path: 'z.md', title: 'z', from: 'seen' },
  ],
  bulk: [{ day: '2026-03-05', notes: 40, why: 'copied' }],
  past: [],
  chats: 'read',
  ...more,
})
const edges = [{ source: 'a.md', target: 'b.md' }, { source: 'a.md', target: 'c.md' }, { source: 'c.md', target: 'e.md' }]

describe('time model', () => {
  const m = timeModel(time(), edges)
  it('counts days from the first note to today', () => {
    expect(m.days).toBe(120)
    expect(dateOf(m, 1)).toBe('2026-01-01')
    expect(dateOf(m, m.days)).toBe('2026-04-30')
    expect(dayIndex(m, '2026-02-10')).toBe(41)
    expect(dayIndex(m, '2030-01-01')).toBe(120)
  })
  it('knows how many notes and links there were by a day', () => {
    expect([m.notesBy[1], m.notesBy[41], m.notesBy[64], m.notesBy[119], m.notesBy[120]]).toEqual([2, 4, 44, 44, 45])
    // a-c has a known day, later than both notes; c-e waits for a note without a date, which joins at the end.
    expect([m.linksBy[1], m.linksBy[41], m.linksBy[92], m.linksBy[120]]).toEqual([1, 1, 2, 3])
  })
  it('does not call an import a busy day', () => {
    expect(m.per[64]).toMatchObject({ fresh: 0, bulk: 40 })
    expect(m.busiest).toEqual([])
    expect(m.births.get('old 3.md')).toBeLessThan(0)
  })
  it('gives notes of a day an order and keeps them whole on that day', () => {
    expect(m.births.get('b.md')).toBe(1)
    expect(m.births.get('a.md')).toBeCloseTo(1.3)
    for (const [, b] of m.births) expect(Math.abs(b) % 1).toBeLessThan(0.61)
  })
  it('gives the brain a day for every note and known link, and a missing note the day it was first linked', () => {
    const nodes = [{ id: 'a.md' }, { id: 'b.md' }, { id: 'c.md' }, { id: 'ghost:lamps', ghost: true }, { id: 'new.md' }]
    const { node, edge } = birthsFor(m, nodes, [0, 1, 0, 2, 2, 3])
    expect(edge[0]).toBe(0)
    expect(Math.floor(edge[1])).toBe(92)
    expect(Math.floor(Math.abs(node[3]))).toBe(41)
    expect(Math.floor(Math.abs(node[4]))).toBe(120)
  })
  it('gives each part of the brain its colour as its notes arrive, never less with time, and all of it at the end', () => {
    // Parts 0 and 1 are one lobe, 2 another, and 3 a lobe without notes; the last note has no place on the surface.
    const of = wakeFor(Float32Array.from([1, -4, 4.3, 8, 9.6]), [0, 0, 1, 2, -1], ['a', 'a', 'b', 'c'])
    const at = (t: number): number[] => {
      const out = new Float32Array(4)
      of(t, out)
      return [...out]
    }
    expect(at(0)).toEqual([0, 0, 0, 0])
    const first = at(2)
    expect(first[0]).toBeGreaterThan(first[1])
    expect(first[1]).toBeGreaterThan(0)
    expect(first[2]).toBe(0)
    let last = at(0)
    for (let t = 0; t <= 11; t += 0.5) {
      const next = at(t)
      next.forEach((v, p) => expect(v).toBeGreaterThanOrEqual(last[p]))
      last = next
    }
    last.forEach((v) => expect(v).toBeCloseTo(1, 6))
  })
  it('keeps deleted notes in the count of the days they were there, and says where the count may be short', () => {
    const notes = time().notes.filter((n) => n.day)
    const was = timeModel(time({ notes }), edges)
    const now = timeModel(time({ notes, past: [{ from: '2026-03-10', to: '2026-04-20' }] }), edges)
    const on = (x: typeof now, day: string): string => thereBy(x, dayIndex(x, day))
    expect(on(now, '2026-04-10')).toBe('45 notes')
    expect(on(was, '2026-04-10')).toBe('44 notes')
    expect(on(now, '2026-04-20')).toBe('44 notes')
    expect(on(now, '2026-03-20')).toBe('at least 45 notes') // before the record began
    expect(on(now, '2026-04-30')).toBe('44 notes')
    expect(on(timeModel(time({ notes, hurt: '2026-04-15' }), edges), '2026-04-10')).toBe('at least 44 notes')
    expect(on(timeModel(time(), edges), '2026-04-10')).toBe('at least 44 notes') // one note nobody can date
    expect(spokenDay(now, dayIndex(now, '2026-03-20'))).toContain('At least 45 notes by then')
  })
  it('does not put a day that has not come on today', () => {
    const ahead = timeModel(time({ events: [{ day: '2026-05-20', kind: 'changed', path: 'a.md', title: 'a', from: 'seen' }] }), edges)
    expect(ahead.per[ahead.days].changed).toBe(0)
    expect(ahead.eventsOn.size).toBe(0)
  })
  it('steps between days on which something happened', () => {
    expect(stepActive(m, 1, 1)).toBe(41)
    expect(stepActive(m, 64, -1)).toBe(41)
    expect(stepActive(m, 1, -1)).toBe(1)
    expect(stepActive(m, 119, 1)).toBe(120)
  })
  it('puts studies and chats first in a day’s list', () => {
    expect(dayGroups(m.notesOn.get(41)!).map((g) => g.origin?.kind)).toEqual(['study', 'chat'])
    expect(dayGroups(m.notesOn.get(64)!)).toEqual([])
  })
  it('says a day in words', () => {
    expect(spokenDay(m, 64)).toContain('40 notes brought in')
    expect(spokenDay(m, 63)).toContain('Nothing recorded')
    expect(sureness(m.time).reduce((s, x) => s + x.notes, 0)).toBe(45)
  })
})

describe('time bars and film', () => {
  const m = timeModel(time(), edges)
  it('gathers days without losing any', () => {
    for (const room of [7, 40, 500]) {
      const b = bars(m, 1, m.days, room)
      expect(b.length).toBeLessThanOrEqual(room)
      expect(b.reduce((s, x) => s + x.fresh + x.bulk, 0)).toBe(44)
      expect(b[b.length - 1].to).toBe(120)
    }
  })
  it('writes months that keep their distance', () => {
    const t = ticks(m, 1, m.days, 400)
    expect(t.length).toBeGreaterThan(1)
    for (let i = 1; i < t.length; i++) expect(((t[i].day - t[i - 1].day) * 400) / m.days).toBeGreaterThan(55)
    const long = timeModel(time({ first: '2014-01-01' }), edges)
    expect(ticks(long, 1, long.days, 500).every((x) => /^\d{4}$/.test(x.text))).toBe(true)
  })
  it('plays from the first day to the last, faster where nothing happened, and can be entered anywhere', () => {
    const f = film(m, 1, m.days)
    expect(f.seconds).toBeGreaterThanOrEqual(4)
    expect(f.at(0)).toBe(1)
    expect(f.at(f.seconds)).toBeCloseTo(m.days + 1)
    let had = 0
    for (let s = 0; s <= f.seconds; s += 0.05) {
      expect(f.at(s)).toBeGreaterThanOrEqual(had)
      had = f.at(s)
    }
    for (const p of [1, 20.5, 41.2, 100]) expect(f.at(f.when(p))).toBeCloseTo(p, 4)
    expect(f.speed(f.when(20))).toBeGreaterThan(f.speed(f.when(41.5)) * 5)
  })
  it('holds for a library of one day and an empty one', () => {
    const one = timeModel(time({ first: '2026-04-30', notes: [note('a.md', '2026-04-30')], events: [], bulk: [] }), [])
    expect([one.days, one.notesBy[1], one.active]).toEqual([1, 1, [1]])
    expect(film(one, 1, 1).at(99)).toBe(2)
    expect(ticks(one, 1, 1, 800)).toEqual([])
    const none = timeModel(time({ first: '2026-04-30', notes: [], events: [], bulk: [] }), [])
    expect([none.days, none.active]).toEqual([1, []])
  })
})
