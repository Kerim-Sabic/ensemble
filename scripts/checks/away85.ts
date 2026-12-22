import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import type { Chat, Task } from '../../src/shared/types'
import type { TraceRecord } from '../../src/shared/trace'
import {
  AWAY, awayFor, checksOf, countsOf, covered, darkness, freshPresence, headline, hourMarks, look, opening, orderStories, readPresence, runsOf, skyStops, storyOf, trailsOf, workersOf,
  type AwayInput, type AwayStory, type Look, type Presence,
} from '../../src/shared/away'
import { Away, waitsForPerson, type AwayHost } from '../../src/main/away'

// "While you were away" (8.5): when someone counts as gone, and what the page may say about it. Everything here is
// invented; the last part runs the scripted demo team.
const MIN = 60_000
const H = 60 * MIN

/** The same looks the app would take, one a minute, over a stretch of the person's day. */
function day(start: Presence, steps: { min: number; /** Input while it lasts. */ input?: boolean; front?: boolean; locked?: boolean; off?: boolean; asleep?: boolean; driven?: boolean }[]): { p: Presence; backs: { from: number; to: number; kind: string }[]; now: number } {
  let p = start
  let now = start.seenAt
  let lastInput = start.inputAt
  let focusedAt: number | undefined = now
  let slept: Look['slept']
  let drivenAt: number | undefined
  const backs: { from: number; to: number; kind: string }[] = []
  for (const s of steps) {
    const front = s.front ?? true
    if (s.off || s.asleep) {
      // No looks at all: the app is closed, or the computer sleeps.
      if (s.asleep) slept = { from: now, to: now + s.min * MIN }
      now += s.min * MIN
      if (s.off) p = readPresence(JSON.parse(JSON.stringify(p)), now) as Presence
      if (s.off) focusedAt = now
      continue
    }
    if (front && focusedAt === undefined) focusedAt = now
    if (!front) focusedAt = undefined
    for (let m = 0; m < s.min; m++) {
      now += MIN
      if (s.input) lastInput = now - 400
      if (s.driven) drivenAt = now
      const r = look(p, { now, idle: now - lastInput, locked: s.locked, ...(front ? { focusedAt } : {}), ...(slept ? { slept } : {}), ...(drivenAt ? { drivenAt } : {}) })
      p = r.presence
      if (r.back) backs.push({ from: r.back.from, to: r.back.to, kind: r.back.kind })
    }
  }
  return { p, backs, now }
}

const T0 = new Date(2026, 11, 22, 23, 0).getTime()

function absence(c: Ctx): void {
  const start = freshPresence(T0)
  const mins = (b: { from: number; to: number }): number => Math.round((b.to - b.from) / MIN)
  c.same('away85: the first run has nothing to have been away from', day(start, [{ min: 5, input: true }]).backs, [])
  c.same('away85: working in Ensemble all along is never an absence', day(start, [{ min: 200, input: true }]).backs, [])
  c.same('away85: a coffee is not an absence', day(start, [{ min: 5, input: true }, { min: 15, front: false }, { min: 3, input: true }]).backs, [])
  const lunch = day(start, [{ min: 5, input: true }, { min: 40, front: false }, { min: 3, input: true }])
  c.same('away85: forty minutes from the computer is one', lunch.backs.map((b) => [mins(b), b.kind]), [[41, 'gone']])
  c.same('away85: it is told once, not at every look after', day(lunch.p, [{ min: 30, input: true }]).backs, [])
  c.same('away85: twenty five minutes in front of an open Ensemble may be reading', day(start, [{ min: 1, input: true }, { min: 25 }, { min: 2, input: true }]).backs, [])
  c.same('away85: a night in front of an open Ensemble is not', day(start, [{ min: 1, input: true }, { min: 460 }, { min: 2, input: true }]).backs.map((b) => [mins(b), b.kind]), [[461, 'gone']])
  c.same('away85: half an hour in another window is work, not an absence', day(start, [{ min: 1, input: true }, { min: 45, input: true, front: false }, { min: 2, input: true }]).backs, [])
  c.same('away85: two hours in other windows is, and is called what it is', day(start, [{ min: 1, input: true }, { min: 120, input: true, front: false }, { min: 2, input: true }]).backs.map((b) => [mins(b), b.kind]), [[121, 'elsewhere']])
  const night = day(start, [{ min: 1, input: true }, { min: 10, input: true, front: false }, { min: 440, asleep: true }, { min: 15, input: true, front: false }, { min: 2, input: true }])
  c.same('away85: a night asleep, with mail before and after, runs from Ensemble to Ensemble', night.backs.map((b) => [mins(b), b.kind]), [[466, 'gone']])
  c.same('away85: the app closed overnight counts from when it was last used', day(start, [{ min: 1, input: true }, { min: 480, off: true }, { min: 2, input: true }]).backs.map((b) => [mins(b), b.kind]), [[481, 'gone']])
  c.same('away85: a window that comes to the front by itself is nobody coming back', day(start, [{ min: 1, input: true }, { min: 60, front: false }, { min: 30, front: true }]).backs, [])
  c.same('away85: a password typed on the lock screen is not being in Ensemble', day(start, [{ min: 1, input: true }, { min: 60, locked: true }, { min: 2, input: true, locked: true }]).backs, [])
  c.same('away85: an agent moving the mouse is not the person', day(start, [{ min: 1, input: true }, { min: 60, input: true, driven: true }]).backs, [])
  c.same('away85: and the person who comes back after it is', day(start, [{ min: 1, input: true }, { min: 60, input: true, driven: true }, { min: 3, input: true }]).backs.map((b) => b.kind), ['gone'])

  const woke = look({ ...start, inFront: false }, { now: T0 + 8 * H, idle: 4 * H, focusedAt: T0 + 8 * H - 1000, slept: { from: T0 + 2 * MIN, to: T0 + 8 * H - 5000 } })
  c.same('away85: no input can have happened while the computer slept', [woke.back, woke.presence.inputAt], [undefined, T0 + 2 * MIN])
  const ahead = look({ ...start, seenAt: T0 + 5 * H, inputAt: T0 + 5 * H }, { now: T0 + MIN, idle: 0, focusedAt: T0 })
  c.check('away85: a clock set back does not leave the person in the future', ahead.presence.seenAt <= T0 + MIN && !ahead.back)
  c.same('away85: a damaged file is no presence', [readPresence(null, T0), readPresence({ seenAt: 'x' }, T0), readPresence([], T0)], [null, null, null])
  c.same('away85: a half damaged one keeps what is sound', readPresence({ seenAt: T0 - H, absence: { id: 'a', from: 5, to: 2 }, answered: 7 }, T0), { seenAt: T0 - H, inputAt: T0 - H, quiet: 0, inFront: false })
  c.check('away85: the thresholds stand in order', AWAY.computer < AWAY.inFront && AWAY.inFront < AWAY.elsewhere)
}

const start = (agent: string, at: number, name = agent): TraceRecord => ({ t: 'turn-start', ts: at, agent, name, depth: 0, kind: 'user', provider: 'claude' }) as TraceRecord
const end = (agent: string, at: number, status: 'done' | 'interrupted' | 'error' = 'done', o: object = {}): TraceRecord => ({ t: 'turn-end', ts: at, agent, item: `turn-${agent}-${at}`, status, ...o }) as TraceRecord
const run = (agent: string, at: number, what: string, passed: boolean, summary?: string): TraceRecord =>
  ({ t: 'tool', ts: at, agent, id: `x${at}`, name: 'Bash', input: 'pnpm test', command: 'pnpm test', ok: passed, run: { what, passed, summary } }) as TraceRecord
const wrote = (agent: string, at: number, ...paths: string[]): TraceRecord => ({ t: 'tool', ts: at, agent, id: `w${at}`, name: 'Edit', input: paths[0], ok: true, paths }) as TraceRecord
const made = (agent: string, at: number, p: string): TraceRecord => ({ t: 'made', ts: at, agent, path: p, media: 'image' }) as TraceRecord
const task = (id: string, status: string, at: number, o: Partial<Task> = {}): Task => ({ id, chatId: 'k', title: `Part ${id}`, brief: '', from: 'lead', to: 'mate', status, createdAt: T0, finishedAt: at, ...o }) as Task
const input = (recs: TraceRecord[], o: Partial<AwayInput> = {}): AwayInput => ({
  chat: { id: 'k', title: 'Pricing page', cwd: 'C:/work/northwind' } as Chat,
  lead: 'lead', recs, tasks: [], busy: new Set(), from: T0, to: T0 + 8 * H, now: T0 + 8 * H + MIN,
  base: (id) => (id.startsWith('scout') ? 'mate' : id), name: (id) => id, ...o,
})

function digest(c: Ctx): void {
  const said = { said: 'The pricing page is ready. Both prices switch with one toggle.' }
  const done = storyOf(input([start('lead', T0 + MIN), end('lead', T0 + 30 * MIN, 'done', said)])) as AwayStory
  c.same('away85: a reply that finished is done, in its own words and with its exact row', [done.state, done.words?.text, done.words?.item, done.place], ['done', said.said, `turn-lead-${T0 + 30 * MIN}`, { agent: 'lead', item: `turn-lead-${T0 + 30 * MIN}` }])
  c.same('away85: with no check on record, nothing is said about checks', done.checks, undefined)
  const stopped = storyOf(input([start('lead', T0 + MIN), end('lead', T0 + 5 * MIN, 'interrupted', { said: 'I have started on the page.' })])) as AwayStory
  c.same('away85: stopped is not done, and its half-finished words are not shown as a result', [stopped.state, stopped.words, stopped.why], ['stopped', undefined, 'It was stopped before it finished.'])
  const failed = storyOf(input([start('lead', T0), end('lead', T0 + 5 * MIN, 'done', said), start('lead', T0 + 6 * MIN), end('lead', T0 + 9 * MIN, 'error', { error: 'The connection was lost.' })])) as AwayStory
  c.same('away85: an error after a finished reply is a failure, with its reason, and keeps what was finished', [failed.state, failed.why, failed.words?.text], ['failed', 'The connection was lost.', said.said])
  const runningNow = storyOf(input([start('lead', T0 + MIN), end('lead', T0 + 30 * MIN, 'done', said), start('scout1', T0 + 31 * MIN)], { busy: new Set(['scout1']) })) as AwayStory
  c.same('away85: with an agent still at work a chat is running, not done', [runningNow.state, runningNow.runs.at(-1)?.end, runningNow.runs.at(-1)?.base], ['running', 'running', 'mate'])
  c.same('away85: nothing in that time, no entry', storyOf(input([end('lead', T0 - H, 'done', said)])), null)
  c.same('away85: what was done before the person left is not told as news', storyOf(input([], { tasks: [task('t1', 'done', T0 - MIN)] })), null)
  const later = storyOf(input([end('lead', T0 + H, 'error', { error: 'x', ms: MIN }), start('lead', T0 + 8 * H + 10 * MIN), end('lead', T0 + 8 * H + 20 * MIN, 'done', said)], { now: T0 + 9 * H })) as AwayStory
  c.same('away85: a failure put right since the person came back is no longer a failure', [later.state, later.later], ['done', true])
  const cut = storyOf(input([start('lead', T0 + MIN), wrote('lead', T0 + 9 * MIN, 'a.ts')], { chat: { id: 'k', title: 't', cwd: 'C:/w', recovery: { at: T0 + 10 * MIN, tasks: [], agents: ['lead'] } } as unknown as Chat })) as AwayStory
  c.same('away85: work cut by closing the app is stopped, and its line ends where the record does', [cut.state, cut.why, cut.runs[0].end, cut.runs[0].to], ['stopped', 'Ensemble was closed while this was being worked on.', 'cut', T0 + 9 * MIN])
  const goal = (status: string, note?: string): AwayStory => storyOf(input([start('lead', T0 + MIN), end('lead', T0 + 30 * MIN, 'done', said)], { chat: { id: 'k', title: 't', cwd: 'C:/w', goal: { id: 'g', text: 'It passes', status, endedAt: T0 + 31 * MIN, note } } as unknown as Chat })) as AwayStory
  c.same('away85: a goal that was met is done; one that stopped or is stuck is not, and says why', [goal('met').state, goal('stopped', 'Out of rounds').state, goal('stopped', 'Out of rounds').why, goal('blocked').state], ['done', 'stopped', 'Out of rounds', 'stopped'])

  const passes = checksOf([{ what: 'Tests', command: 'pnpm test', state: 'passed', summary: '41 passed', by: 'lead', ts: 1 }])
  c.same('away85: a passing run is said, with its own line', passes, { state: 'passed', what: ['Tests'], line: '41 passed' })
  c.same('away85: one failing suite outweighs a passing one', checksOf([{ what: 'Tests', command: 'a', state: 'passed', by: 'l', ts: 1 }, { what: 'Build', command: 'b', state: 'failed', by: 'l', ts: 2 }]), { state: 'failed', what: ['Build'] })
  c.same('away85: a run nobody could read is not a pass', [checksOf([{ what: 'Tests', command: 'a', state: 'unknown', by: 'l', ts: 1 }]), checksOf([{ what: 'Tests', command: 'a', state: 'passed', by: 'l', ts: 1 }, { what: 'Build', command: 'b', state: 'unknown', by: 'l', ts: 2 }]), checksOf([])], [undefined, undefined, undefined])
  const stale = storyOf(input([start('lead', T0), run('lead', T0 + MIN, 'Tests', true, '41 passed'), wrote('lead', T0 + 2 * MIN, 'src/price.ts'), end('lead', T0 + 3 * MIN)])) as AwayStory
  c.same('away85: code changed after the tests passed is said, not hidden', stale.checks?.state, 'stale')
  const fresh = storyOf(input([start('lead', T0), wrote('lead', T0 + MIN, 'src/price.ts'), run('lead', T0 + 2 * MIN, 'Tests', true, '41 passed'), end('lead', T0 + 3 * MIN)])) as AwayStory
  c.same('away85: tests that passed after the last change are a pass', [fresh.checks?.state, fresh.files], ['passed', ['src/price.ts']])
  const pics = storyOf(input([start('lead', T0), made('lead', T0 + 1, 'a.png'), made('lead', T0 + 2, 'A.png'), ...Array.from({ length: 30 }, (_, k) => made('lead', T0 + 3 + k, `p${k}.png`)), end('lead', T0 + MIN)])) as AwayStory
  c.same('away85: each picture once, the newest first, a long list capped with its true count', [pics.madeCount, pics.made.length, pics.made[0].path], [31, 24, 'p29.png'])
  const parts = storyOf(input([start('lead', T0), end('lead', T0 + H)], { tasks: [task('t2', 'failed', T0 + 40 * MIN), task('t1', 'done', T0 + 20 * MIN, { worktree: { state: 'active' } as Task['worktree'] }), task('t3', 'cancelled', T0 + 50 * MIN), task('t4', 'running', 0), task('t5', 'interrupted', T0 + 51 * MIN)] })) as AwayStory
  c.same('away85: every part keeps its own ending, and a waiting review is marked', parts.tasks.map((t) => [t.id, t.state, !!t.review]), [['t1', 'done', true], ['t2', 'failed', false], ['t3', 'stopped', false], ['t5', 'stopped', false]])

  c.same('away85: time worked counts an hour once, however many worked in it', covered([{ from: 0, to: 60 }, { from: 10, to: 50 }, { from: 55, to: 70 }, { from: 100, to: 110 }]), 80)
  const runs = runsOf([end('lead', T0 + 10 * MIN, 'done', { ms: 30 * MIN }), start('mate', T0 + MIN), start('mate', T0 + 20 * MIN), end('mate', T0 + 25 * MIN)], { from: T0, now: T0 + H, busy: new Set(), base: (x) => x })
  c.same('away85: work begun before leaving starts at the edge, and a start without an end is cut, not finished', runs.map((r) => [r.agent, (r.from - T0) / MIN, (r.to - T0) / MIN, r.end]), [['lead', 0, 10, 'done'], ['mate', 1, 1, 'cut'], ['mate', 20, 25, 'done']])
  const two = [done, { ...(parts as AwayStory), chatId: 'k2', runs: [{ agent: 'scout1', base: 'mate', from: T0, to: T0 + H, end: 'done' as const }], tasks: [{ id: 't1', title: 'x', agent: 'scout1', at: 1, state: 'done' as const }] }]
  c.same('away85: an agent’s work counts for the account it ran on', workersOf(two, (x) => x).map((w) => [w.id, w.worked / MIN, w.tasks, w.helpers]), [['mate', 60, 1, 1], ['lead', 29, 0, 0]])
  const s = (chatId: string, state: AwayStory['state'], o: Partial<AwayStory> = {}): AwayStory => ({ ...done, chatId, state, ...o })
  c.same('away85: what went wrong comes before what is done, the biggest first, and what still runs comes last', orderStories([s('r', 'running'), s('small', 'done'), s('big', 'done', { madeCount: 4, fileCount: 9 }), s('st', 'stopped'), s('f', 'failed')]).map((x) => x.chatId), ['f', 'st', 'big', 'small', 'r'])
}

function words(c: Ctx): void {
  const n = (done: number, waiting = 0, broke = 0, running = 0): string => headline({ done, waiting, broke, running })
  c.same('away85: the headline', [n(3, 2, 1, 1), n(1), n(0, 1), n(0, 0, 2), n(2, 0, 1), n(0, 0, 0, 1), n(0), n(14, 1)], [
    'Three chats finished, two need you and one did not finish.', 'One chat finished.', 'One chat needs you.', 'Two chats did not finish.', 'Two chats finished and one did not finish.',
    'One chat is still being worked on.', 'Nothing happened while you were away.', '14 chats finished and one needs you.',
  ])
  const st = [{ chatId: 'a', state: 'stopped' as const }, { chatId: 'b', state: 'done' as const }, { chatId: 'c', state: 'running' as const }, { chatId: 'd', state: 'failed' as const }]
  c.same('away85: a chat that waits for the person is not counted a second time as stopped', countsOf(st, new Set(['a', 'c']), 1), { done: 1, running: 0, broke: 1, waiting: 3 })
  c.same('away85: how long it was', [awayFor(35 * MIN), awayFor(462 * MIN), awayFor(120 * MIN), awayFor(24 * H), awayFor(51 * H), awayFor(10)], ['35 min', '7 h 42 min', '2 h', '1 day', '2 days 3 h', '1 min'])
  c.same('away85: a report is opened past its first line for the app', opening('Outcome: done\n\nThe checkout works.\n\n- Card declined is handled'), { text: 'The checkout works. Card declined is handled', cut: false })
  c.same('away85: headings, code and tables are not mistaken for words', opening('## Summary\n\n```ts\nconst a = 1\n```\n\n| a | b |\n|---|---|\n\nDone and checked.'), { text: 'Done and checked.', cut: false })
  const long = opening(`${'This sentence says one thing. '.repeat(30)}`, 200)
  c.check('away85: a long answer is cut where a sentence ends, and says so', long.cut && long.text.endsWith('.') && long.text.length <= 200)
  c.check('away85: a wall of text without a full stop is cut at a word', opening('word '.repeat(200), 100).text.endsWith('word…'))
  c.same('away85: nothing but code opens with nothing', opening('```\nx\n```'), { text: '', cut: false })
}

/** Contrast of white on a colour (WCAG). */
const onWhite = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

function line(c: Ctx): void {
  const all = skyStops(T0, T0 + 24 * H, 96)
  const low = Math.min(...all.map((s) => Math.min(onWhite(s.high), onWhite(s.low))))
  c.check(`away85: white words are readable on the sky at every hour (lowest ${low.toFixed(1)} to 1)`, low >= 4.5)
  c.same('away85: stars by night, none by day', [darkness(23), darkness(3), darkness(12), darkness(5.5)], [1, 1, 0, 0.5])
  const marks = hourMarks(T0 + 12 * MIN, T0 + 474 * MIN)
  c.check('away85: the clock times under the line are round, inside it and few', marks.length >= 4 && marks.length <= 8 && marks.every((m) => m % H === 0 && m > T0 && m < T0 + 474 * MIN))
  c.check('away85: a short and a long absence get marks too', hourMarks(T0, T0 + 40 * MIN).length >= 1 && hourMarks(T0, T0 + 9 * 24 * H).length >= 3 && hourMarks(T0, T0 + 9 * 24 * H).length <= 9)
  const story = { runs: [{ agent: 'a', base: 'x', from: T0, to: T0 + H, end: 'done' }, { agent: 'b', base: 'x', from: T0 + H + 1000, to: T0 + 2 * H, end: 'failed' }, { agent: 'a', base: 'x', from: T0 + 5 * H, to: T0 + 9 * H, end: 'running' }] } as AwayStory
  c.same('away85: pieces of work that touch are one trail, and none runs past the end', trailsOf(story, T0, T0 + 8 * H), [{ base: 'x', parts: [{ a: 0, b: 0.25, end: 'failed' }, { a: 0.625, b: 1, end: 'running' }] }])
}

async function service(c: Ctx): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-away85-'))
  try {
    let now = T0
    const offers: unknown[] = []
    const chats = [{ id: 'k', title: 'Pricing page', cwd: dir } as Chat]
    let recs: TraceRecord[] = []
    let reads = 0
    const host: AwayHost = {
      dataDir: dir, now: () => now, chats: () => chats, tasks: () => [], lead: () => 'lead', atWork: () => ({ busy: [], waiting: [] }),
      read: async (_id, from) => (reads++, { recs: recs.filter((r) => r.ts >= from), partial: false }),
      writtenAt: async () => recs.at(-1)?.ts || 0,
      who: (id) => ({ name: id, accent: 'blue' }), base: (id) => id, offer: (o) => offers.push(o && o.id),
    }
    fs.writeFileSync(path.join(dir, 'here.png'), 'x')
    const at = (ms: number, idle = 0): Look => ({ now: (now = ms), idle, focusedAt: ms - 1000 })
    let a = new Away(host)
    await a.see(at(T0 + MIN))
    recs = [start('lead', T0 + 2 * MIN), made('lead', T0 + 3 * MIN, 'here.png'), made('lead', T0 + 4 * MIN, path.join(dir, 'gone.png')), end('lead', T0 + 20 * MIN, 'done', { said: 'Done.' })]
    const back = await a.see(at(T0 + 8 * H))
    c.same('away85: coming back to finished work is offered once', [!!back, offers.length, a.current()?.chats], [true, 1, [{ chatId: 'k', title: 'Pricing page', state: 'done' }]])
    await a.see(at(T0 + 8 * H + MIN))
    c.same('away85: working on does not offer it again', offers.length, 1)
    const d = await a.digest()
    c.same('away85: a picture deleted since is known to be gone, the other one is not', d.stories[0].made.map((m) => [path.basename(m.path), !!m.gone]), [['gone.png', true], ['here.png', false]])
    a.dispose()
    a = new Away(host)
    await a.start()
    c.same('away85: an offer nobody answered survives a restart', offers.length, 2)
    a.answered('some-other')
    c.check('away85: answering something else does not answer it', !!a.current())
    a.answered(a.current()!.id)
    c.same('away85: once answered it is gone', [a.current(), offers.at(-1)], [null, null])
    a.dispose()
    a = new Away(host)
    await a.start()
    c.same('away85: and stays gone after a restart, while the page can still be opened', [offers.length, a.current(), (await a.digest()).absence?.id], [3, null, back?.id])
    c.same('away85: the last day can always be asked for', (await a.digest('day')).absence, null)
    reads = 0
    recs = [end('lead', T0 + 20 * MIN)]
    await a.see(at(T0 + 8 * H + 5 * MIN))
    const quiet = await a.see(at(T0 + 14 * H))
    c.same('away85: coming back to nothing is not worth a word, and no old record is read for it', [!!quiet, a.current(), reads], [true, null, 0])
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'presence.json'), 'utf8')) as object
    c.same('away85: what is kept is moments, nothing about what anyone did', Object.keys(file).sort(), ['absence', 'answered', 'inFront', 'inputAt', 'quiet', 'seenAt'])
    a.dispose()
    c.same('away85: after closing it writes and says nothing', [await a.see(at(T0 + 40 * H)), offers.length], [undefined, 3])
    const chat = (o: object): Chat => ({ id: 'k', ...o }) as Chat
    c.same('away85: what counts as waiting for the person', [
      waitsForPerson(chat({}), 0, []), waitsForPerson(chat({}), 1, []), waitsForPerson(chat({ goal: { status: 'blocked' } }), 0, []), waitsForPerson(chat({ goal: { status: 'met' } }), 0, []),
      waitsForPerson(chat({ recovery: { at: 1 } }), 0, []), waitsForPerson(chat({}), 0, [task('t', 'done', 1, { worktree: { state: 'active' } as Task['worktree'] })]), waitsForPerson(chat({}), 0, [task('t', 'done', 1, { worktree: { state: 'merged' } as Task['worktree'] })]),
    ], [false, true, true, false, true, true, false])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** The whole way through: the scripted team works while the person is gone. */
async function team(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('away85')
  try {
    const lead = hub.lead()!
    const now = Date.now()
    const chat = hub.createChat({ cwd: c.work, title: 'Harbour site' })
    await hub.away.see({ now, idle: 0, focusedAt: now - 5000 })
    await hub.send({ chatId: chat.id, to: lead.id, text: 'Say hello in one short line' })
    // The scripted lead shares the work out, so the chat is finished when nobody is on it any more.
    let still = 0
    await c.until('the demo team to finish', () => {
      const on = [...hub.sessions.values()].some((x) => x.busy) || hub.tasksOf(chat.id).some((t) => t.status === 'running' || t.status === 'queued')
      still = on ? 0 : still + 1
      return still > 12 && hub.openChat(chat.id).items[lead.id]?.some((r) => r.kind === 'turn' && r.status === 'done')
    })
    const back = await hub.away.see({ now: Date.now() + 2 * H, idle: 0, focusedAt: Date.now() + 2 * H - 5000 })
    const d = await hub.away.digest()
    const s = d.stories.find((x) => x.chatId === chat.id)
    c.same('away85: the demo team’s finished reply is on the page, under its chat', [!!back, d.stories.length, s?.state, s?.title, s?.words?.agent], [true, 1, 'done', 'Harbour site', lead.id])
    const row = hub.openChat(chat.id).items[lead.id]?.find((r) => r.id === s?.words?.item)
    c.same('away85: and its words lead to the row they stand on', row?.kind, 'turn')
    c.check('away85: with every account that worked on it, each named once', d.workers.some((w) => w.name === lead.name && w.replies > 0) && new Set(d.workers.map((w) => w.id)).size === d.workers.length && d.workers.every((w) => w.worked > 0 && w.chats === 1))
    c.check('away85: presence is on disk', fs.existsSync(path.join(dataDir, 'presence.json')))
    hub.deleteChat(chat.id)
    c.same('away85: a deleted chat is not told about', (await hub.away.digest()).stories, [])
  } finally {
    await hub.dispose()
  }
}

export default async function checks(c: Ctx): Promise<void> {
  absence(c)
  digest(c)
  words(c)
  line(c)
  await service(c)
  await team(c)
}
