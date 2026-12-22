import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Ctx } from './ctx'
import { Library } from '../../src/main/cortex/library'
import { aroundNote, ChatSaves, readBook, TimeBook, keepTime, timeApi, timeOf, type TimeHost } from '../../src/main/cortex/time'
import { cortexApi } from '../../src/main/cortex/ipc'
import { BrainRenderer } from '../../src/renderer/src/components/cortex/graph/brain/BrainRenderer'
import { dateOf, dayIndex, spokenDay, thereBy, timeModel } from '../../src/renderer/src/components/cortex/graph/time/model'
import type { LiveStudy } from '../../src/shared/live-study'
import { bulkWords, dateInName, dayAt, dayNumber, dayOf, originWords, readDate, storyOf, nameless, updatedOn, writtenOn, type CortexTime } from '../../src/shared/cortex-time'

// Time travel in Cortex: which day a note belongs to, what is only known roughly, what a day's list says about where a
// note came from, and what it must never say. Invented notes in temp folders; no account, no model, no page.
const DAY = 86_400_000

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-time84-'))
  const now = new Date(2026, 10, 20, 15, 0, 0).getTime() // 20 November 2026, the person's afternoon
  const at = (month: number, day: number, h = 12, m = 0): number => new Date(2026, month - 1, day, h, m).getTime()

  // ───────────── reading a date ─────────────
  same('time: a bare day stays that day, whatever the time zone', readDate('2026-11-02')?.day, '2026-11-02')
  const offset = -new Date(2026, 10, 2, 12).getTimezoneOffset()
  const late = `2026-11-02T23:30:00${offset < 0 ? '+' : '-'}11:00` // a place far from here
  same('time: a moment written in another time zone is put on the person’s own day', readDate(late), { day: dayOf(Date.parse(late)), at: Date.parse(late) })
  same('time: a moment in UTC too', readDate('2026-11-02T00:30:00Z')?.at, Date.UTC(2026, 10, 2, 0, 30))
  same('time: a time without a zone is the person’s own time', readDate('2026-11-02 23:59')?.day, '2026-11-02')
  same('time: dates as people write them', ['2. 11. 2026', '[[2026-11-02]]', '"2026/11/02"', 'November 2, 2026', '2 Nov 2026', '25/12/2025', '05/05/2026'].map((x) => readDate(x)?.day), ['2026-11-02', '2026-11-02', '2026-11-02', '2026-11-02', '2026-11-02', '2025-12-25', '2026-05-05'])
  same('time: what is no date, or could be two, is none', ['03/04/2026', '2026-02-30', '2026-13-01', 'last week', '', '26', '2026'].map(readDate), [null, null, null, null, null, null, null])
  same('time: a day in a file name counts, a stretch of days does not', [dateInName('2026-11-02 Pricing'), dateInName('Standup 2026-11-02'), dateInName('20261102 Notes'), dateInName('Budget 2026-01-01 to 2026-03-31'), dateInName('Order 120261102')], ['2026-11-02', '2026-11-02', '2026-11-02', null, null])
  same('time: days count without drift over a clock change', [dayNumber('2026-10-26') - dayNumber('2026-10-24'), dayAt(dayNumber('2028-02-29'))], [2, '2028-02-29'])

  // ───────────── when a note was written ─────────────
  const on = (props: Record<string, string>, more: { title?: string; mtime?: number; birth?: number; seen?: number; there?: number } = {}) => writtenOn({ title: 'Note', props, mtime: at(11, 10), birth: at(11, 12), ...more }, now)
  same('time: the note’s own date comes first', [on({ created: '2026-03-01' }).day, on({ created: '2026-03-01' }).from], ['2026-03-01', 'note'])
  same('time: with no date, the file’s earliest time is only "by this day"', [on({}).day, on({}).from], ['2026-11-10', 'by'])
  same('time: a last update is not a day of writing', [on({ updated: '2026-06-01' }).day, on({ updated: '2026-06-01' }).from], ['2026-06-01', 'by'])
  const ahead = on({ created: '2027-05-01' })
  check('time: a date that has not come is not used, and that is said', ahead.day === '2026-11-10' && ahead.from === 'by' && /has not come yet/.test(ahead.doubt || ''), JSON.stringify(ahead))
  same('time: one day ahead is somebody whose day had begun', on({ created: '2026-11-21' }).day, '2026-11-20')
  check('time: a date about history is not when it was written', on({ date: '1815-06-18' }).from === 'by' && /too early/.test(on({ date: '1815-06-18' }).doubt || ''))
  check('time: a date with two readings is not guessed', on({ created: '03/04/2026' }).from === 'by' && /more than one way/.test(on({ created: '03/04/2026' }).doubt || ''))
  const nothing = on({}, { mtime: now + 40 * DAY, birth: 0 })
  check('time: a file dated in the future, or at a computer’s zero hour, gives no day', nothing.day === null && nothing.from === 'none' && !!nothing.doubt, JSON.stringify(nothing))
  check('time: a note cannot be written after Ensemble saw it', on({ created: '2026-11-15' }, { seen: at(11, 3) }).day === '2026-11-03' && /already here/.test(on({ created: '2026-11-15' }, { seen: at(11, 3) }).doubt || ''))
  same('time: an update in the future is no change', updatedOn({ updated: '2027-01-01', modified: '2026-05-05' }, now)?.day, '2026-05-05')

  // ───────────── a library: equal dates, imports, chats, studies ─────────────
  const root = path.join(base, 'Harbor Audio')
  const state = path.join(base, 'state')
  const put = (rel: string, text: string, when?: number, dir = root): string => {
    const abs = path.join(dir, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, text)
    if (when) fs.utimesSync(abs, when / 1000, when / 1000)
    return abs
  }
  for (let i = 0; i < 40; i++) put(`Old notes/Paper ${i}.md`, `# Paper ${i}\n\nText ${i}`, at(8, 5, 10, 0) + i * 900)
  for (let i = 0; i < 35; i++) put(`Wiki/Page ${i}.md`, `---\ncreated: 2026-07-01\n---\nPage ${i}`, at(7, 1 + (i % 28), 9 + (i % 9)))
  put('Knowledge/Pricing.md', '---\ncreated: 2026-09-01\n---\n[[Interviews]]', at(9, 14))
  put('Knowledge/Interviews.md', '---\ncreated: 2026-09-01\nauthor: Ada\n---\nWhat shops said.', at(9, 1))
  put('Knowledge/Chat note.md', '---\ncreated: 2026-10-05\n---\nFrom a chat.', at(10, 5, 14, 0))
  put('Knowledge/Team note.md', '---\ncreated: 2026-10-06\n---\nFrom a chat with others.', at(10, 6, 14, 0))
  put('Knowledge/Loose note.md', 'No date at all.', at(10, 7, 14, 0))
  put('Studies/Study - Test speakers.md', '---\ntype: study\nensemble_skill: test-speakers\n---\n# Test speakers\n\nSaved on 2026-10-09 · 4 sources', at(10, 9))
  put('Studies/Study - Mixing.md', '---\ntype: study\nensemble_skill: mixing\n---\n# Mixing\n\nSaved on 2026-10-10 · 2 sources', at(10, 10))

  const chatsDir = path.join(base, 'chats')
  const line = (ts: number, name: string, input: string, more: object = {}): string => JSON.stringify({ t: 'tool', ts, agent: 'a1', id: 'x', name, input, ok: true, ms: 3, ...more })
  const trace = (chat: string, lines: string[]): void => {
    fs.mkdirSync(path.join(chatsDir, chat), { recursive: true })
    fs.writeFileSync(path.join(chatsDir, chat, 'trace.jsonl'), lines.join('\n') + '\n{"t":"tool","ts":1,"name":"mcp__team__vault_sa')
  }
  trace('mine', [
    line(at(10, 5, 14, 0) + 500, 'mcp__team__vault_save', 'Knowledge/Chat note.md', { library: root }),
    line(at(10, 8), 'Write', '', { paths: [path.join(root, 'Knowledge', 'Pricing.md')] }),
    // The same name and the very same moment: in another library, and in one nobody wrote down.
    line(at(9, 1), 'mcp__team__vault_save', 'Knowledge/Interviews.md', { library: path.join(base, 'Other library') }),
    line(at(9, 1), 'mcp__team__vault_save', 'Knowledge/Interviews.md'),
    // Paths that start from the chat's own folder, which is another library with the same names.
    ...['Write', 'Edit', 'FileChange'].map((tool) => line(at(9, 1), tool, 'Knowledge/Interviews.md', { paths: ['Knowledge/Interviews.md', './Knowledge/Interviews.md', 'Knowledge\\Interviews.md'] })),
    line(at(10, 7, 14, 0), 'Write', '', { paths: [path.join(root, 'Knowledge', 'Loose note.md')] }),
    line(at(10, 8), 'mcp__team__vault_save', 'Knowledge/Refused.md', { ok: false }),
    line(at(10, 8), 'Write', '', { paths: [path.join(base, 'elsewhere', 'Secret plan.md')] }),
  ])
  trace('shared', [line(at(10, 6, 14, 0) + 500, 'mcp__team__vault_save', 'Knowledge/Team note.md', { library: root })])
  trace('deleted', [line(at(9, 1), 'mcp__team__vault_save', 'Knowledge/Interviews.md', { library: root })])
  const study = (id: string, chatId: string, topic: string, notePath: string): LiveStudy =>
    ({ id, chatId, topic, notes: [{ skill: 'x', path: notePath, title: 'x', library: root, hash: 'h', made: true }], links: [{ id: 'l1', why: 'saved', ref: notePath }], events: [{ seq: 1, at: at(10, 9), kind: 'saved', ref: 'l1' }] }) as unknown as LiveStudy
  const host: TimeHost = {
    chat: (id) => (id === 'mine' ? { title: 'Pricing for shops', shared: false } : id === 'shared' ? { title: 'Private title Kestrel', shared: true } : null),
    who: (id) => (id === 'a1' ? 'Hello' : undefined),
    studies: () => [study('s1', 'mine', 'how to test speakers', 'Studies/Study - Test speakers.md'), study('s2', 'shared', 'Secret topic Osprey', 'Studies/Study - Mixing.md')],
  }
  const lib = new Library(root, { stateDir: state, now: () => now })
  lib.refresh(true)
  // What an earlier build kept from such a path is not believed either: it is read again.
  {
    const st = fs.statSync(path.join(chatsDir, 'mine', 'trace.jsonl'))
    fs.mkdirSync(state, { recursive: true })
    fs.writeFileSync(path.join(state, 'time-chats.json'), JSON.stringify({ v: 2, chats: { mine: { stamp: `trace.jsonl:${st.size}:${st.mtimeMs};`, saves: [['Knowledge/Interviews.md', at(9, 1), 'a1']] } } }))
    same('time: what an earlier build kept about chats is not believed', new ChatSaves(root, state).kept(), null)
  }
  const saves = await new ChatSaves(root, state).read(chatsDir)
  const t = timeOf(lib, { book: null, saves, host, now, chats: 'read' })
  const note = (rel: string, from: CortexTime = t) => from.notes.find((n) => n.path === rel)!
  const events = (rel: string, from: CortexTime = t) => from.events.filter((e) => e.path === rel).map((e) => `${e.day} ${e.kind}`)

  same('time: files that came within moments are one copy, notes with one date one import', t.bulk.map((b) => [b.day, b.notes, b.why]).sort(), [['2026-07-01', 35, 'stated'], ['2026-08-05', 40, 'copied']])
  check('time: both are explained, and neither is called a day of writing', t.bulk.every((b) => /import/.test(bulkWords(b))) && t.notes.filter((n) => n.bulk !== undefined).length === 75)
  check('time: two notes on the same day are simply two notes', note('Knowledge/Pricing.md').bulk === undefined && note('Knowledge/Pricing.md').day === '2026-09-01' && note('Knowledge/Interviews.md').day === '2026-09-01')
  check('time: a copy’s file times are not told as changes', !t.events.some((e) => e.path.startsWith('Old notes/')))
  check('time: a note edited after its date was changed that day', events('Knowledge/Pricing.md').includes('2026-09-14 changed'), events('Knowledge/Pricing.md').join())
  const chat = note('Knowledge/Chat note.md')
  same('time: a note says which chat it came from and who saved it', [chat.day, chat.origin && originWords(chat.origin), chat.origin?.chatId], ['2026-10-05', 'Chat: Pricing for shops · Hello', 'mine'])
  same('time: an agent’s later save is a change, with its chat', t.events.filter((e) => e.path === 'Knowledge/Pricing.md' && e.day === '2026-10-08').map((e) => [e.kind, e.origin?.label]), [['changed', 'Pricing for shops']])
  const loose = note('Knowledge/Loose note.md')
  check('time: a save that may only have added to a note does not claim to have made it', loose.from === 'by' && loose.origin?.chatId === 'mine' && storyOf(t, loose.path)[0].text === 'Saved from a chat', JSON.stringify(loose))
  same('time: an author the note names', originWords(note('Knowledge/Interviews.md').origin), 'By Ada')
  same('time: a studied note says what was studied', [note('Studies/Study - Test speakers.md').day, originWords(note('Studies/Study - Test speakers.md').origin)], ['2026-10-09', 'Learned: how to test speakers'])

  // ───────────── what must not leak ─────────────
  const all = JSON.stringify(t)
  check('time: a shared chat’s title, people and id stay out', note('Knowledge/Team note.md').origin?.shared === true && originWords(note('Knowledge/Team note.md').origin) === 'From a shared chat' && !/Kestrel|Osprey|"shared"[^:]|"chatId":"shared"/.test(all), all.match(/.{60}(Kestrel|Osprey|"chatId":"shared").{20}/)?.[0])
  same('time: a study from a shared chat too', originWords(note('Studies/Study - Mixing.md').origin), 'Learned in a shared chat')
  check('time: a deleted chat has no say, and files outside the library are not named', !all.includes('"chatId":"deleted"') && !all.includes('Secret plan') && !all.includes('Refused'))
  check('time: a note of the same name saved in another library is not this one', !t.events.concat().some((e) => e.path === 'Knowledge/Interviews.md' && e.origin?.kind === 'chat') && originWords(note('Knowledge/Interviews.md').origin) === 'By Ada')
  const old = timeOf(lib, { book: null, saves, host: { ...host, chat: (id) => (id === 'mine' ? { title: 'Pricing for shops', shared: false, unsure: true } : null), studies: () => [study('s1', 'mine', 'how to test speakers', 'Studies/Study - Test speakers.md')] }, now, chats: 'read' })
  check('time: a chat nobody can say was never shared is only called a chat', originWords(note('Knowledge/Chat note.md', old).origin) === 'From a chat' && originWords(note('Studies/Study - Test speakers.md', old).origin) === 'Learned in a chat' && !/Pricing for shops|"mine"|"s1"|how to test speakers|"who":"Hello"/.test(JSON.stringify(old)), JSON.stringify(old).match(/.{40}(Pricing for shops|"mine"|"s1"|"Hello").{20}/)?.[0])
  const cache = fs.readFileSync(path.join(state, 'time-chats.json'), 'utf8')
  check('time: what is kept about chats is paths and moments only', !cache.includes('Secret plan') && !cache.includes('Pricing for shops') && !cache.includes(base.replace(/\\/g, '\\\\')), cache.slice(0, 300))
  fs.rmSync(path.join(chatsDir, 'mine'), { recursive: true })
  check('time: a chat deleted since is dropped from it', !('mine' in (await new ChatSaves(root, state).read(chatsDir)).chats))

  // A file's times have parts of a millisecond: rounded up, a note would seem to have been there before it came, and lose its exact beginning.
  const many = path.join(base, 'Forty')
  let later = Date.now()
  put('Start.md', 'The first', undefined, many)
  const lots = new Library(many, { stateDir: path.join(base, 'state-many'), now: () => later })
  const lotsBook = new TimeBook(lots, path.join(base, 'state-many'), () => later)
  later = Date.now() + 5
  lots.refresh(true)
  lotsBook.look()
  for (let i = 0; i < 40; i++) {
    put(`N${i}.md`, `Note number ${i}`, undefined, many)
    await c.pause(1)
  }
  later = Date.now() + 5
  lots.refresh(true)
  const kept = lotsBook.look()!
  const met = kept.events.filter((e) => e[1] === 'a')
  same('time: a new note is never seen later than its file was there, so its beginning is exact', [met.length, met.filter((e) => e[0] > kept.notes[e[2]][3]!).map((e) => e[2])], [40, []])

  // ───────────── the record from now on: made, changed, linked, renamed, deleted ─────────────
  const live = path.join(base, 'Northwind')
  let clock = Date.now() - 1000
  const tick = async (): Promise<void> => {
    await c.pause(30)
    clock = Date.now()
  }
  put('A.md', '---\ncreated: 2026-02-03\n---\nFirst [[B]]', undefined, live)
  put('B.md', 'Second', undefined, live)
  put('Empty 1.md', '', undefined, live)
  const own = new Library(live, { stateDir: path.join(base, 'state2'), now: () => clock })
  const book = new TimeBook(own, path.join(base, 'state2'), () => clock)
  own.refresh(true)
  const first = book.look()!
  same('time: the first look is only where the record begins', first.events, [])
  await tick()
  put('C.md', 'Third, about [[A]]', undefined, live)
  put('A.md', '---\ncreated: 2026-02-03\n---\nFirst [[B]] and [[C]]', undefined, live)
  put('Kept dates.md', 'Copied in', at(3, 1), live)
  own.refresh(true)
  const second = book.look()!
  same('time: a new note, one brought in with an older date, a change and a link', second.events.map((e) => [e[1], e[2], e[3] ?? '']).sort(), [['a', 'C.md', ''], ['e', 'A.md', ''], ['l', 'A.md', 'C.md'], ['l', 'C.md', 'A.md'], ['o', 'Kept dates.md', '']])
  const linked = timeOf(own, { book: second, saves: null, now: clock, chats: 'read' })
  const said = (rel: string): string[] => storyOf(aroundNote(linked, rel), rel).filter((s) => s.kind === 'linked').map((s) => `${s.text} ${s.path} ${s.day === dayOf(clock)}`)
  same('time: a link is in the story of both its notes, on the day it was made', [said('A.md').sort(), said('C.md').sort()], [['Linked from C.md true', 'Linked to C.md true'], ['Linked from A.md true', 'Linked to A.md true']])
  await tick()
  fs.mkdirSync(path.join(live, 'Topics'))
  fs.renameSync(path.join(live, 'C.md'), path.join(live, 'Topics', 'Crates.md'))
  fs.rmSync(path.join(live, 'B.md'))
  fs.rmSync(path.join(live, 'Empty 1.md'))
  put('Empty 2.md', '', undefined, live)
  own.refresh(true)
  book.look()
  await tick()
  own.save('A.md', '---\ncreated: 2026-02-03\n---\nFirst, on its own', null)
  const last = book.look()!
  const story = timeOf(own, { book: last, saves: null, now: clock, chats: 'read' })
  const rows = story.events.map((e) => `${e.kind} ${e.path}${e.was ? ` was ${e.was}` : ''}`)
  check('time: a renamed note is one note that moved, with its beginning kept', rows.includes('moved Topics/Crates.md was C.md') && note('Topics/Crates.md', story).from === 'seen' && !rows.some((r) => r === 'gone C.md'), rows.join(' | '))
  check('time: a deleted note is told once and is not in the brain', rows.filter((r) => r === 'gone B.md').length === 1 && !story.notes.some((n) => n.path === 'B.md'), rows.join(' | '))
  check('time: two empty notes are not taken for a rename', rows.includes('gone Empty 1.md') && !rows.some((r) => r.includes('Empty 2.md was')), rows.join(' | '))
  check('time: what the person saved in Cortex is theirs', story.events.some((e) => e.kind === 'changed' && e.path === 'A.md' && e.origin?.kind === 'you'), JSON.stringify(story.events))
  check('time: the record holds no words of a note', !/Third, about|on its own/.test(fs.readFileSync(path.join(base, 'state2', 'time.json'), 'utf8')))
  check('time: nothing was written into the library', !fs.existsSync(path.join(live, '.cortex')) && fs.readdirSync(live).sort().join() === 'A.md,Empty 2.md,Kept dates.md,Topics')
  // Most of a library gone at once is a drive that is not there, until it stays gone.
  const big = path.join(base, 'Big')
  for (let i = 0; i < 40; i++) put(`N${i}.md`, `Note ${i}`, undefined, big)
  const bl = new Library(big, { now: () => clock })
  const bb = new TimeBook(bl, path.join(base, 'state3'), () => clock)
  bl.refresh(true)
  bb.look()
  for (let i = 0; i < 35; i++) fs.rmSync(path.join(big, `N${i}.md`))
  clock += 5000
  bl.refresh(true)
  same('time: a library that is mostly missing is not told as deleted', bb.look()!.events, [])

  // ───────────── one note's story, an empty library, the window's door ─────────────
  const steps = storyOf(t, 'Knowledge/Pricing.md', [{ path: 'Knowledge/Interviews.md', title: 'Interviews' }])
  same('time: a note’s story runs from its beginning to its links', steps.map((s) => [s.day, s.kind]), [['2026-09-01', 'written'], ['2026-09-14', 'changed'], ['2026-10-08', 'changed'], ['2026-10-08', 'links']])
  check('time: where it came from is said to be unknown when it is, and links say what is not known', /not recorded/.test(steps[0].how || '') && /sometime between 1 September 2026 and 8 October 2026/.test(steps[3].how || ''), JSON.stringify(steps))
  const none = path.join(base, 'Empty')
  fs.mkdirSync(none)
  const nl = new Library(none, { now: () => now })
  nl.refresh(true)
  const e = timeOf(nl, { book: null, saves: null, now, chats: 'read' })
  same('time: an empty library is empty', [e.notes, e.events, e.first === e.today], [[], [], true])
  same('time: no library, no answer', await timeApi({}, () => null).cortexTime(), null)
  const api = cortexApi({ vaultPath: () => root, stateDir: path.join(base, 'state4'), send: () => {}, chatsDir, time: host })
  const quick = await api.cortexTime()
  const full = await api.cortexTime({ chats: true })
  check('time: the window gets the days at once and the chats after', quick?.chats === 'not yet' && full?.chats === 'read' && quick.notes.length === t.notes.length && note('Knowledge/Team note.md', full).origin?.shared === true)
  const small = await api.cortexTime({ note: 'Knowledge/Pricing.md' })
  check('time: asked about one note, it answers about that one', !!small && small.notes.length === 1 && small.events.every((x) => x.path === 'Knowledge/Pricing.md'))
  const before = JSON.stringify(fs.readdirSync(root, { recursive: true }).map(String).sort())
  check('time: looking changes nothing in the library', before === JSON.stringify(fs.readdirSync(root, { recursive: true }).map(String).sort()) && !fs.existsSync(path.join(root, '.cortex')))
  {
    // ───────────── what the record must not lose ─────────────
    const kept = path.join(base, 'Kept')
    let day = at(12, 9, 10)
    put('Plain.md', 'No date in it.', day, kept)
    put('To.md', 'Two', day, kept)
    const kl = new Library(kept, { stateDir: path.join(base, 'state4'), now: () => day })
    const kb = new TimeBook(kl, path.join(base, 'state4'), () => day)
    const see = (): CortexTime => {
      kl.refresh(true)
      return timeOf(kl, { book: kb.look(), saves: null, now: day, chats: 'read' })
    }
    const birth = kl.dated
    // The file system keeps a real birth time, which is today's: here it is as old as the file.
    kl.dated = function* () { for (const n of birth.call(kl)) yield { ...n, birth: n.mtime } } as typeof kl.dated
    see()
    const write = (text: string): CortexTime => (put('Plain.md', text, day, kept), see())
    day = at(12, 12, 10)
    write('No date in it. [[To]]')
    day = at(12, 13, 10)
    put('To.md', 'Two, a little longer', day, kept)
    write('No date in it.')
    day = at(12, 14, 10)
    const again = write('No date in it. [[To]]')
    const plain = again.events.filter((e) => e.path === 'Plain.md').map((e) => `${e.day.slice(8)} ${e.kind}`)
    same('time: saving a note without a date does not make it younger', [note('Plain.md', again).day, note('Plain.md', again).from], ['2026-12-09', 'by'])
    check('time: and the changes are told', ['12 changed', '13 changed', '14 changed'].every((x) => plain.includes(x)), plain.join())
    same('time: a link made, taken out and made again is told three times', plain.filter((x) => /link/.test(x)), ['12 linked', '13 unlinked', '14 linked'])
    let late = at(12, 9, 10)
    const drive = path.join(base, 'Many')
    for (let i = 0; i < 24; i++) put(`M${i}.md`, `Many ${i}`, late, drive)
    const ml = new Library(drive, { now: () => late })
    const mb = new TimeBook(ml, path.join(base, 'state5'), () => late)
    ml.refresh(true)
    mb.look()
    for (let i = 0; i < 20; i++) fs.rmSync(path.join(drive, `M${i}.md`))
    ml.refresh(true)
    const soon = mb.look()!.events.length
    late += 11 * 60_000
    same('time: notes that stay gone are told, also when nothing else changes', [soon, mb.look()!.events.filter((e) => e[1] === 'g').length], [0, 20])
    // The clock goes back: what is recorded for later days waits, and is not today's.
    day = at(12, 11, 10)
    const back = see()
    check('time: with the clock set back, later entries are left out and counted', back.today === '2026-12-11' && back.events.every((e) => e.day <= '2026-12-11') && back.later! >= 5, JSON.stringify([back.today, back.later, back.events]))
    const backDays = timeModel(back, [])
    same('time: and today’s list is empty of them', [backDays.days, backDays.eventsOn.get(backDays.days) ?? [], backDays.per[backDays.days].linked], [3, [], 0])
    day = at(12, 14, 12)
    // A deleted note still counts on the days it was there.
    const totals = (x: CortexTime): string[] => {
      const m = timeModel(x, [])
      return Array.from({ length: m.days }, (_, i) => `${dateOf(m, i + 1).slice(8)} ${thereBy(m, i + 1)}`)
    }
    const beforeIt = totals(see())
    fs.rmSync(path.join(kept, 'To.md'))
    same('time: a deleted note is known to have been there from its day to the day it went', see().past, [{ from: '2026-12-09', to: '2026-12-14' }])
    const afterIt = totals(see())
    same('time: deleting a note leaves the totals of earlier days as they were', [afterIt.slice(0, -1), afterIt.at(-1)], [beforeIt.slice(0, -1), '14 1 note'])
    check('time: a day of which that is not known says "at least"', afterIt[0] === '09 at least 2 notes' && afterIt[1] === '10 2 notes' && /At least 2 notes by then/.test(spokenDay(timeModel(see(), []), 1)), afterIt.join(' | '))
    // Another note under the name of a deleted one has a story of its own.
    day = at(12, 15, 10)
    put('To.md', '---\ncreated: 2026-12-15\n---\nAnother one', day, kept)
    put('Plain.md', 'No date in it. [[To]]!', day, kept)
    const reused = see()
    const own = storyOf(aroundNote(reused, 'To.md'), 'To.md').map((s) => `${s.day!.slice(8)} ${s.text}`)
    same('time: a new note under a deleted one’s name does not inherit its story', [own, storyOf(reused, 'To.md').map((s) => `${s.day!.slice(8)} ${s.text}`)], [['15 Written', '15 Linked from'], ['15 Written', '15 Linked from']])
    // A record is only as good as its days: one that never was is damage.
    const bad = (entry: unknown): unknown => {
      const f = path.join(base, 'bad.json')
      fs.writeFileSync(f, JSON.stringify({ v: 1, since: at(12, 1), at: at(12, 2), notes: {}, names: [], events: [entry] }))
      const got = readBook(f, day)
      const m = timeModel(timeOf(kl, { book: got.book, saves: null, now: day, chats: 'read' }), [])
      return [got.hurt, got.book!.events.length, m.days < 60]
    }
    const tried = [[at(12, 2), 'g', 'X.md', '!'], [at(12, 2), 'g', 'X.md', '2026-02-31'], [at(12, 2), 'g', 'X.md', '2026-12-01', 'soon'], [-5, 'e', 'X.md'], [9e18, 'e', 'X.md']]
    const seenBad = tried.map((x) => { try { return bad(x) } catch (e) { return (e as Error).message } })
    same('time: an impossible day in the record is damage, and does not break the view', seenBad, tried.map(() => [true, 0, true]))
    // One note renamed and edited between two looks, or away for a while, is counted once on the days before.
    {
      const dir = path.join(base, 'Once')
      const dated = (rel: string, created: string, text: string): string => put(rel, `---\ncreated: ${created}\n---\n${text}`, day, dir)
      day = at(12, 10, 10)
      dated('Before.md', '2026-12-08', 'First version')
      const ol = new Library(dir, { now: () => day })
      const ob = new TimeBook(ol, path.join(base, 'state6'), () => day)
      const look = (d: number, h = 10): string[] => {
        day = at(12, d, h)
        ol.refresh(true)
        const m = timeModel(timeOf(ol, { book: ob.look(), saves: null, now: day, chats: 'read' }), [])
        return Array.from({ length: m.days }, (_, i) => `${dateOf(m, i + 1).slice(8)} ${thereBy(m, i + 1)}`)
      }
      look(10)
      fs.renameSync(path.join(dir, 'Before.md'), path.join(dir, 'After.md'))
      dated('After.md', '2026-12-08', 'Second version')
      same('time: a note renamed and edited between two looks is counted once', look(12), ['08 at least 1 note', '09 at least 1 note', '10 at least 1 note', '11 at least 1 note', '12 1 note'])
      fs.rmSync(path.join(dir, 'After.md'))
      const away = look(13)
      dated('Back/After.md', '2026-12-08', 'Second version')
      const back = look(14)
      fs.rmSync(path.join(dir, 'Back', 'After.md'))
      const twice = look(15)
      same('time: a note that went and came back is counted once', [away[3], back[3], twice[3], twice.at(-1)], ['11 at least 1 note', '11 at least 1 note', '11 at least 1 note', '15 0 notes'])
      dated('New.md', '2026-12-15', 'Here')
      look(16)
      fs.rmSync(path.join(dir, 'New.md'))
      dated('Old import.md', '2026-12-09', 'From elsewhere')
      const mixed = look(17)
      same('time: when it is not certain that two are one, the count says "at least"', mixed.slice(-4), ['14 at least 2 notes', '15 at least 1 note', '16 at least 1 note', '17 1 note'])
    }
    // Two notes that share a date, one gone and one brought in at the same look: they may be one, or two.
    {
      const dir = path.join(base, 'Twins')
      const text = (created: string, words: string): string => `---\ncreated: ${created}\n---\n${words}`
      day = at(12, 10, 10)
      put('Otter.md', text('2026-12-08', 'About otters'), day, dir)
      const tl = new Library(dir, { now: () => day })
      const tb = new TimeBook(tl, path.join(base, 'state7'), () => day)
      const look = (d: number): { t: CortexTime; said: string[] } => {
        day = at(12, d, 10)
        tl.refresh(true)
        const t = timeOf(tl, { book: tb.look(), saves: null, now: day, chats: 'read' })
        const m = timeModel(t, [])
        return { t, said: Array.from({ length: m.days }, (_, i) => `${dateOf(m, i + 1).slice(8)} ${thereBy(m, i + 1)}`) }
      }
      look(10)
      fs.rmSync(path.join(dir, 'Otter.md'))
      put('Falcon.md', text('2026-12-08', 'About falcons'), at(12, 12), dir)
      same('time: two notes that only share a date are counted with "at least"', look(12).said, ['08 at least 1 note', '09 at least 1 note', '10 at least 1 note', '11 at least 1 note', '12 1 note'])
      // With the clock set back to before a deletion, the note was there on the days up to now.
      fs.rmSync(path.join(dir, 'Falcon.md'))
      look(14)
      same('time: a deletion later than the clock does not empty the days before', look(11).said.slice(0, 3), ['08 at least 1 note', '09 at least 1 note', '10 at least 1 note'])
      // A folder that is away for a while: the days before keep their count, and it is said.
      const far = path.join(base, 'Away')
      day = at(12, 10, 10)
      for (let i = 0; i < 24; i++) put(`${i < 20 ? 'Drive' : 'Here'}/N${i}.md`, text('2026-12-08', `Note ${i}`), day, far)
      const al = new Library(far, { now: () => day })
      const ab = new TimeBook(al, path.join(base, 'state8'), () => day)
      const count = (d: number): unknown[] => {
        day = at(12, d, 10)
        al.refresh(true)
        const t = timeOf(al, { book: ab.look(), saves: null, now: day, chats: 'read' })
        const m = timeModel(t, [])
        return [thereBy(m, m.days - 1), thereBy(m, m.days), t.away ?? 0, t.events.filter((e) => e.kind === 'gone').length]
      }
      count(10)
      const whole = [count(12)]
      fs.renameSync(path.join(far, 'Drive'), path.join(base, 'Unplugged'))
      whole.push(count(13))
      fs.renameSync(path.join(base, 'Unplugged'), path.join(far, 'Drive'))
      whole.push(count(14))
      same('time: with a folder away the days before keep their count, and that it is away is said', whole, [['24 notes', '24 notes', 0, 0], ['at least 24 notes', 'at least 4 notes', 20, 0], ['24 notes', '24 notes', 0, 0]])
      // A small folder of it, too: too few notes to look like a drive, and all the same not known as deleted.
      const some = path.join(far, 'Drive', 'Small')
      day = at(12, 14, 11)
      for (let i = 0; i < 3; i++) put(`Drive/Small/S${i}.md`, text('2026-12-09', `Small ${i}`), day, far)
      const small = [count(15)]
      fs.renameSync(some, path.join(base, 'Unplugged small'))
      small.push(count(16))
      fs.renameSync(path.join(base, 'Unplugged small'), some)
      small.push(count(17))
      same('time: a small folder that is away is not told as deleted either', small, [['27 notes', '27 notes', 0, 0], ['at least 27 notes', 'at least 24 notes', 3, 0], ['27 notes', '27 notes', 0, 0]])
      // One that stays away looks the same whether it was moved elsewhere or deleted, so it is never told as deleted. A
      // single note, in a folder that is there, is.
      fs.rmSync(some, { recursive: true })
      small.length = 0
      small.push(count(18))
      day = at(12, 18, 10) + 11 * 60_000
      const late = timeOf(al, { book: ab.look(), saves: null, now: day, chats: 'read' })
      fs.rmSync(path.join(far, 'Here', 'N23.md'))
      small.push(count(19))
      same('time: a folder that stays away is not told as deleted, and a single note is', [small[0], late.away ?? 0, late.events.filter((e) => e.kind === 'gone').length, small[1]], [['at least 27 notes', 'at least 24 notes', 3, 0], 3, 0, ['at least 27 notes', 'at least 23 notes', 3, 1]])
      // Weeks later the folder comes back as it was: nothing was ever said to be deleted that was not.
      const trips = path.join(base, 'Trips')
      day = at(12, 1, 10)
      for (const f of ['Root.md', 'Trip/One.md', 'Trip/Two.md', 'Trip/Three.md']) put(f, text('2026-11-28', `About ${f}`), day, trips)
      const rl = new Library(trips, { now: () => day })
      const rb = new TimeBook(rl, path.join(base, 'state10'), () => day)
      const seen = (d: number, min = 0): unknown[] => {
        day = at(12, d, 10, min)
        rl.refresh(true)
        const t = timeOf(rl, { book: rb.look(), saves: null, now: day, chats: 'read' })
        return [thereBy(timeModel(t, []), timeModel(t, []).days), t.away ?? 0, t.events.filter((e) => e.kind === 'gone').length]
      }
      const trip = [seen(1)]
      fs.renameSync(path.join(trips, 'Trip'), path.join(base, 'Trip elsewhere'))
      trip.push(seen(2), seen(2, 11), seen(20))
      fs.renameSync(path.join(base, 'Trip elsewhere'), path.join(trips, 'Trip'))
      trip.push(seen(21))
      same('time: a folder moved out for weeks and back leaves no deletion behind', trip, [['4 notes', 0, 0], ['at least 1 note', 3, 0], ['at least 1 note', 3, 0], ['at least 1 note', 3, 0], ['4 notes', 0, 0]])
      // The folder is back before its files, as a sync or a restore does it. None of them is told as deleted, not then and not
      // once they are back, one after the other.
      fs.renameSync(path.join(trips, 'Trip'), path.join(base, 'Trip elsewhere'))
      const slow = [seen(22)]
      fs.mkdirSync(path.join(trips, 'Trip'))
      slow.push(seen(23), seen(23, 30))
      for (const [i, f] of ['One.md', 'Two.md', 'Three.md'].entries()) {
        fs.renameSync(path.join(base, 'Trip elsewhere', f), path.join(trips, 'Trip', f))
        slow.push(seen(24 + i))
      }
      same('time: a folder that is back empty and fills slowly leaves no deletion behind', slow.map((x) => x.slice(1)), [[3, 0], [3, 0], [3, 0], [2, 0], [1, 0], [0, 0]])
      fs.rmSync(path.join(trips, 'Trip', 'Two.md'))
      same('time: one note taken out of that folder afterwards is a deletion', seen(27).slice(1), [0, 1])
      // A folder that is there and cannot be read, however long: nobody deleted anything.
      const shut = path.join(far, 'Drive')
      const lock = (on: boolean): void => {
        if (process.platform !== 'win32') return fs.chmodSync(shut, on ? 0 : 0o755)
        const who = `${process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' : ''}${os.userInfo().username}`
        execFileSync('icacls', [shut, ...(on ? ['/deny', `${who}:(RD)`] : ['/remove:d', who])], { stdio: 'ignore', windowsHide: true })
      }
      lock(true)
      try {
        same('time: notes in a folder that cannot be read are never told as deleted', [count(20), count(25)], [['at least 26 notes', 'at least 3 notes', 23, 1], ['at least 26 notes', 'at least 3 notes', 23, 1]])
      } finally {
        lock(false)
      }
      same('time: and they are all there when it can be read again', count(26), ['at least 26 notes', 'at least 23 notes', 3, 1])
      // A folder renamed while one of its notes was edited: until it is known, the two are one note.
      const ways = path.join(base, 'Ways')
      day = at(12, 10, 10)
      put('Old/Heron.md', text('2026-12-08', 'Herons'), day, ways)
      const wl = new Library(ways, { now: () => day })
      const wb = new TimeBook(wl, path.join(base, 'state9'), () => day)
      const by = (d: number, m = 0): unknown[] => {
        day = at(12, d, 10, m)
        wl.refresh(true)
        const t = timeOf(wl, { book: wb.look(), saves: null, now: day, chats: 'read' })
        const w = timeModel(t, [])
        return [thereBy(w, dayIndex(w, '2026-12-11')), t.away ?? 0]
      }
      by(10)
      fs.renameSync(path.join(ways, 'Old'), path.join(ways, 'New'))
      put('New/Heron.md', text('2026-12-08', 'Herons, second version'), at(12, 12, 9), ways)
      same('time: a note in a renamed folder, edited meanwhile, is counted once at every look', [by(12), by(12, 5), by(12, 20), by(13)], [['at least 1 note', 1], ['at least 1 note', 1], ['at least 1 note', 1], ['at least 1 note', 1]])
    }
    day = at(12, 14, 12)
    // A damaged record: nothing breaks, what can be read is kept, and it is said.
    const bookFile = path.join(base, 'state4', 'time.json')
    const good = JSON.parse(fs.readFileSync(bookFile, 'utf8'))
    const reopen = (text: string): { t: CortexTime; file: { events: unknown[] } } => {
      fs.writeFileSync(bookFile, text)
      const b = new TimeBook(kl, path.join(base, 'state4'), () => day)
      kl.refresh(true)
      try {
        return { t: timeOf(kl, { book: b.look(), saves: null, now: day, chats: 'read' }), file: JSON.parse(fs.readFileSync(bookFile, 'utf8')) }
      } catch (e) {
        return { t: { hurt: `the view broke: ${(e as Error).message}`, events: [] as CortexTime['events'] } as CortexTime, file: { events: [] } }
      }
    }
    const some = reopen(JSON.stringify({ ...good, events: [null, ...good.events, [1, 'zz', 5], { a: 1 }] }))
    same('time: a record with broken entries keeps the good ones and says so', [some.t.hurt, some.file.events.length, some.t.events.filter((e) => e.kind === 'linked').length], ['2026-12-14', good.events.length, 2])
    const bare = reopen(JSON.stringify({ ...good, notes: null, names: 7 }))
    same('time: one that lost its list of notes does not call every note new', [bare.t.hurt, bare.file.events.length], ['2026-12-14', good.events.length])
    const none = reopen(JSON.stringify(good).slice(0, 200))
    same('time: one cut in half starts again, says so, and the damaged one is kept', [none.t.hurt, none.t.since, none.file.events.length, fs.existsSync(path.join(base, 'state4', 'time.damaged.json')) && fs.readFileSync(path.join(base, 'state4', 'time.damaged.json'), 'utf8').length], ['2026-12-14', '2026-12-14', 0, 200])
    const newer = JSON.stringify({ ...good, v: 9 })
    fs.writeFileSync(bookFile, newer)
    const held = new TimeBook(kl, path.join(base, 'state4'), () => day).look()
    check('time: the record of a newer Ensemble is not written over', held === null && fs.readFileSync(bookFile, 'utf8') === newer)
    // An answer is never kept past midnight, or past a clock that was set back.
    {
      const real = Date.now
      const api = timeApi({}, () => lib)
      try {
        const ask = async (t: number): Promise<string | undefined> => ((Date.now = () => t), (await api.cortexTime())?.today)
        const start = real()
        same('time: an answer is not kept past midnight or a clock that was set back', [await ask(start), await ask(start + DAY), await ask(start - DAY)], [start, start + DAY, start - DAY].map(dayOf))
      } finally {
        Date.now = real
      }
    }
    // The answer after sharing changed has no name in it, however soon it is asked for.
    let open = true
    let stamp: (() => string) | undefined = () => String(open)
    const api = timeApi({ chatsDir, time: { ...host, chat: (id) => (id === 'mine' ? { title: 'Pricing for shops', shared: !open } : null), get stamp() { return stamp } } as TimeHost }, () => lib)
    keepTime(lib, state)
    trace('mine', [line(at(10, 5, 14, 0) + 500, 'mcp__team__vault_save', 'Knowledge/Chat note.md', { library: root })])
    const names = async (): Promise<boolean> => /Pricing for shops|"mine"/.test(JSON.stringify(await api.cortexTime({ chats: true })))
    const seenNames = [await names()]
    open = false
    seenNames.push(await names())
    open = true
    stamp = undefined
    seenNames.push(await names())
    open = false
    seenNames.push(await names())
    same('time: a chat shared a moment ago is anonymous in the very next answer', seenNames, [true, false, true, false])
    check('time: and what the window still holds loses its names at once', !/Pricing for shops|"mine"|"s1"|how to test/.test(JSON.stringify(nameless(t))) && nameless(t).notes.length === t.notes.length)
    theBrain(c)
    const room = c.hub.createChat({ title: 'Kept apart', cwd: null })
    const before = room.everShared
    const mark = (c.hub.rooms as unknown as { host: { markShared(id: string, s: unknown): void } }).host
    mark.markShared(room.id, { projectId: 'p', role: 'host', name: 'n', people: [], connected: true })
    mark.markShared(room.id, null)
    same('time: a chat stays marked as shared after sharing stops', [before, room.shared, room.everShared], [false, undefined, true])
    // A note saved to the library through the team's tool: the trace says which library it was.
    const tracer = (c.hub as unknown as { tracer: { savedTo(c: string, n: string, l: string): void; tool(...a: unknown[]): void; flush(id: string): Promise<void> } }).tracer
    for (const n of ['One.md', 'Two.md']) {
      if (n === 'One.md') tracer.savedTo(room.id, n, root)
      tracer.tool(room.id, 'a1', n, 'mcp__team__vault_save', { path: n }, true, 3, undefined, now)
    }
    await tracer.flush(room.id)
    const written = fs.readFileSync(path.join(c.dataDir, 'chats', room.id, 'trace.jsonl'), 'utf8').split('\n').filter((l) => l.includes('vault_save')).map((l) => JSON.parse(l).library ?? null)
    same('time: the trace of a saved note says which library it went to', written, [root, null])
  }
  void keepTime
  await c.pause(1400) // the record's own timer
  fs.rmSync(base, { recursive: true, force: true })
}

/** The brain's own camera and clean-up, run without a graphics card: what they need of the drawing is stood in for. */
function theBrain(c: Ctx): void {
  const g = globalThis as unknown as Record<string, unknown>
  const had = { window: g.window, cancelAnimationFrame: g.cancelAnimationFrame }
  g.window ??= {}
  g.cancelAnimationFrame ??= () => {}
  try {
    // The Graph opens in a wide window and swings round for five seconds. After one of them a day is opened and the window made small.
    const stage = { clientWidth: 1172, clientHeight: 740 }
    let time = 0
    const camera = new THREE.PerspectiveCamera(32, stage.clientWidth / stage.clientHeight, 1, 20000)
    const extent = { x: 62, y: 58, z: 84 }
    const r = Object.assign(Object.create(BrainRenderer.prototype) as object, {
      container: stage, camera, extent, renderer: { domElement: stage, setSize() {} }, composer: { setSize() {}, render() {} },
      controls: { target: new THREE.Vector3(), update: () => camera.lookAt(r.controls.target) }, clock: { getElapsedTime: () => time },
      centroid: new THREE.Vector3(), homeDir: new THREE.Vector3(-0.82, 0.42, 0.5), insetLeft: 0, insetRight: 0, insetSum: 0,
      U: Object.fromEntries(['uTime', 'uFogNear', 'uFogRange', 'uRest', 'uFlat'].map((k) => [k, { value: 0 }])), bgCentre: { value: new THREE.Vector2() }, bgAspect: { value: 1 },
      orbit: null, fly: null, waves: [], lastFrame: 0, frames: 0, frameMs: 0, flatT: 0, flatTarget: 0, restT: 1, restTarget: 1, stepTime() {}, setThickOffsets() {},
    }) as unknown as { controls: { target: THREE.Vector3 }; intro(s: number): void; setInsets(l: number, r: number): void; frameAll(i: boolean): void; resize(): void; frame(): void }
    const run = (to: number): void => {
      for (; time < to; time += 1 / 60) r.frame()
    }
    r.resize()
    r.setInsets(276, 0)
    r.intro(5)
    run(1)
    r.setInsets(276, 344)
    r.frameAll(false)
    stage.clientWidth = 692
    stage.clientHeight = 500
    r.resize()
    r.setInsets(0, 300)
    r.frameAll(false)
    run(8)
    camera.updateMatrixWorld()
    // The brain's outline: an egg of its size, seen from where the camera came to rest.
    const across = Array.from({ length: 2000 }, (_, i) => {
      const y = 1 - (2 * i + 1) / 2000
      const [ring, turn] = [Math.sqrt(1 - y * y), i * 2.39996]
      return new THREE.Vector3(Math.cos(turn) * ring * extent.x, y * extent.y, Math.sin(turn) * ring * extent.z).project(camera).x
    })
    const [left, right] = [Math.min(...across), Math.max(...across)].map((x) => Math.round((x * 0.5 + 0.5) * stage.clientWidth))
    c.check('time: in a small window the brain ends up whole beside the day’s list', left >= 0 && right <= 692 - 300, `from ${left} to ${right} px, the list begins at ${692 - 300}`)

    // Leaving the Graph: React takes the canvas off the page first. The page must then hold nothing of it.
    // Listeners the way a browser keeps them, where `true` means capture (Node's EventTarget only knows the object form).
    const kept = new Map<string, (e: unknown) => void>()
    const ids = new Map<unknown, number>()
    const slot = (type: string, f: unknown, o?: boolean | { capture?: boolean }): string => `${type} ${ids.get(f) ?? ids.set(f, ids.size).get(f)} ${typeof o === 'object' ? !!o.capture : !!o}`
    const page = {
      addEventListener: (type: string, f: (e: unknown) => void, o?: boolean | { capture?: boolean }) => void kept.set(slot(type, f, o), f),
      removeEventListener: (type: string, f: unknown, o?: boolean | { capture?: boolean }) => void kept.delete(slot(type, f, o)),
    }
    let onPage = true
    const canvas = { style: {}, clientWidth: 1, clientHeight: 1, addEventListener() {}, removeEventListener() {}, remove() {}, getRootNode: () => (onPage ? page : canvas) }
    const controls = new OrbitControls(new THREE.PerspectiveCamera(), canvas as unknown as HTMLElement)
    const b = Object.assign(Object.create(BrainRenderer.prototype) as object, { controls, controlsRoot: page, clearMeshes() {}, composer: { dispose() {} }, renderer: { dispose() {}, domElement: canvas } }) as unknown as { dispose(): void }
    // The key is still held down as the Graph is left.
    for (const [k, f] of [...kept]) if (k.startsWith('keydown')) f({ key: 'Control' })
    const open = kept.size
    onPage = false
    b.dispose()
    c.same('time: the page lets go of the brain when the Graph is left', [open, [...kept.keys()]], [2, []])
  } finally {
    for (const [k, v] of Object.entries(had)) if (v === undefined) delete g[k]
  }
}
