import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import type { Attachment, Chat, Item, OpenMove, Task } from '../../src/shared/types'
import { Hub } from '../../src/main/hub'
import { Moves } from '../../src/main/moves'
import type { MoveOrder } from './away85-child'
import type { TraceRecord } from '../../src/shared/trace'
import {
  AWAY, awayFor, checksOf, countsOf, covered, endOf, darkness, freshPresence, headline, hourMarks, look, opening, orderStories, readPresence, runsOf, skyStops, storyOf, trailsOf, workersOf, partWords, worthOffering,
  type AwayInput, type AwayStory, type Look, type Presence,
} from '../../src/shared/away'
import { Away, waitsForPerson, type AwayHost } from '../../src/main/away'
import { canMove, goneNote, MOVE_OFFERED, movePlaces, moveScope, moveWill, movedNote, plainFiles, type MoveWork } from '../../src/shared/move'
import { workState } from '../../src/shared/work'
import { ASIDE_KEPT, createDrafts, DRAFTS_KEPT, failedTarget, isNewSlot, newSlot, pathKey, placeMoved, settleMoved, type Draft } from '../../src/renderer/src/components/chat/drafts'
import { NO_EXTRAS } from '../../src/renderer/src/components/chat/composer/extras'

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
  c.same('away85: a failure put right since the person came back is told as what the night ended with, and that there is more by now', [later.state, later.later, later.words], ['failed', true, undefined])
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

/** What 8.2 added: work the app stopped at a limit, work that waits for allowance, and answers that cover only part of it. */
function limits(c: Ctx): void {
  const split = { said: 'Handed out in two parts.' }
  const turn = [start('lead', T0 + MIN), end('lead', T0 + 5 * MIN, 'done', split)]
  const at = (h: number): number => T0 + h * H
  const limit = task('t1', 'failed', at(2), { stopped: 'limit' })
  const s = storyOf(input(turn, { tasks: [limit] })) as AwayStory
  c.same('away85: a part stopped at its limit after the last reply: the chat is stopped, not finished, and says why', [s.state, s.why, s.part, s.at], ['stopped', '“Part t1” was stopped at its limit. Its report says what is there and how to go on.', 't1', at(2)])
  c.same('away85: and the part is stopped, not failed, in words of its own', s.tasks.map((t) => [t.state, t.by, partWords(t)]), [['stopped', 'limit', 'stopped at its limit']])
  c.same('away85: one that went round in circles, one that failed, one called off, one done', [task('a', 'failed', 1, { stopped: 'loop' }), task('b', 'failed', 1), task('c', 'cancelled', 1), task('d', 'done', 1)].map((t) => {
    const x = (storyOf(input(turn, { tasks: [{ ...t, finishedAt: at(1) }] })) as AwayStory)
    return [x.state, partWords(x.tasks[0])]
  }), [['stopped', 'stopped, going in circles'], ['failed', 'did not finish'], ['stopped', 'stopped'], ['done', '']])
  const answered = [...turn, start('lead', at(2) + MIN), end('lead', at(2) + 9 * MIN, 'done', { said: 'The first half is done. The rest is not.' })]
  const part = storyOf(input(answered, { tasks: [limit, task('t2', 'done', at(1))] })) as AwayStory
  c.same('away85: with a reply after it the chat is finished in part, and names the part', [part.state, part.short], ['done', ['t1']])
  c.same('away85: a part that was done again since is not held against it, nor one that was called off', [
    (storyOf(input(answered, { tasks: [limit, task('t3', 'done', at(3), { title: 'part T1 ' })] })) as AwayStory).short,
    (storyOf(input(answered, { tasks: [task('t1', 'cancelled', at(2))] })) as AwayStory).short,
  ], [undefined, undefined])
  const n = countsOf([part, { chatId: 'b', state: 'done' }, { chatId: 'c', state: 'done' }], new Set())
  c.same('away85: the headline does not count it as finished', [n, headline(n), headline({ done: 0, part: 1, running: 0, broke: 0, waiting: 0 }), worthOffering({ done: 0, part: 1, running: 0, broke: 0, waiting: 0 })], [{ done: 2, part: 1, running: 0, broke: 0, waiting: 0 }, 'Two chats finished and one in part.', 'One chat finished in part.', true])
  const parked = storyOf(input(turn, { tasks: [task('t1', 'queued', 0, { finishedAt: undefined, parkedUntil: at(9) }), task('t2', 'done', at(1))] })) as AwayStory
  c.same('away85: work that waits for allowance is not finished: it is still going, and says when it goes on', [parked.state, parked.resumesAt], ['running', at(9)])
  c.same('away85: after a crash the cut work is stopped, whatever its parts say', (storyOf(input(turn, { tasks: [task('t1', 'queued', 0, { finishedAt: undefined })], chat: { id: 'k', title: 't', cwd: 'C:/w', recovery: { at: at(1), tasks: ['t1'], agents: ['mate'] } } as unknown as Chat })) as AwayStory).state, 'stopped')
  const moved = (more: TraceRecord[] = [], tasks: Task[] = [], cause = ['u1']): AwayStory | null => storyOf(input([{ ...start('lead', at(1)), cause } as TraceRecord, { ...start('mate', at(1) + MIN), task: 't1' } as TraceRecord, end('mate', at(1) + 3 * MIN, 'interrupted'), end('lead', at(1) + 3 * MIN, 'interrupted'), { t: 'moved', ts: at(1) + 3 * MIN + 50, agent: 'lead', of: ['u1'], parts: ['t1'] }, ...more], { tasks }))
  c.same('away85: a message moved to another chat leaves no unfinished work on the page', moved([], [task('t1', 'cancelled', at(1) + 3 * MIN, { createdAt: at(1) + MIN })]), null)
  c.same('away85: and what the chat did besides is still told', [moved([start('lead', at(3)), end('lead', at(3) + MIN, 'done', split)])?.state, moved([], [task('t0', 'done', at(2), { createdAt: T0 - H })])?.tasks.map((t) => t.id)], ['done', ['t0']])
  c.same('away85: a part called off in the same minute for its own reasons, and a reply that was also for another message, stay on the page', [moved([], [task('t8', 'cancelled', at(1) + 3 * MIN)])?.tasks.map((t) => t.id), moved([], [], ['u1', 'u2'])?.state], [['t8'], 'stopped'])
}

/** Nothing false (8.5, after the independent checks): the page tells how things stood when the person came back, and counts every chat once. */
function truth(c: Ctx): void {
  const BACK = T0 + 8 * H
  const after = [
    start('lead', BACK + MIN), made('lead', BACK + 2 * MIN, 'after.png'), wrote('lead', BACK + 2 * MIN, 'src/after.ts'), run('lead', BACK + 3 * MIN, 'Tests', true, '12 passed'),
    end('lead', BACK + 5 * MIN, 'done', { said: 'Everything is finished now.' }),
  ]
  const cutShort = [start('lead', T0 + MIN), end('lead', T0 + 10 * MIN, 'interrupted')]
  const s = storyOf(input([...cutShort, ...after], { now: BACK + H })) as AwayStory
  c.same('away85 truth: work interrupted while the person was gone stays unfinished, whatever was done after they came back', [s.state, s.at, s.why, s.later], ['stopped', T0 + 10 * MIN, 'It was stopped before it finished.', true])
  c.same('away85 truth: and nothing made, said, changed or checked after they came back is told as the night’s', [s.words, s.madeCount, s.fileCount, s.checks, s.runs.length, s.worked], [undefined, 0, 0, undefined, 1, 9 * MIN])
  c.same('away85 truth: what only happened after they came back is no story of the night', storyOf(input(after, { now: BACK + H })), null)
  const still = storyOf(input([start('lead', BACK - 10 * MIN), ...after.slice(1)], { now: BACK + H })) as AwayStory
  c.same('away85 truth: work under way when they came back is told as that, though it has ended since', [still.state, still.runs.map((r) => [r.end, r.to]), still.madeCount, still.later], ['running', [['running', BACK]], 0, true])
  c.same('away85 truth: with no word in the record yet, somebody at work all along is still at work', storyOf(input([], { busy: new Set(['lead']) }))?.state, 'running')
  const goalMet = { id: 'k', title: 't', cwd: 'C:/w', goal: { id: 'g', text: 'It passes', status: 'met', createdAt: T0, endedAt: BACK + 6 * MIN } } as unknown as Chat
  c.same('away85 truth: a goal met after they came back was not met while they were gone', ((x) => [x.state, x.goal])(storyOf(input([start('lead', T0), end('lead', T0 + H), ...after], { chat: goalMet, now: BACK + H })) as AwayStory), ['running', undefined])

  const answered = [start('lead', T0), start('mate', T0 + MIN), end('mate', T0 + 20 * MIN, 'interrupted'), end('lead', T0 + 30 * MIN, 'done', { said: 'The plan is written.' })]
  const cutPart = storyOf(input(answered, { tasks: [task('t1', 'interrupted', T0 + 20 * MIN)] })) as AwayStory
  c.same('away85 truth: a part that was interrupted leaves the chat finished in part, whatever the lead replied after it', [cutPart.state, cutPart.short, headline(countsOf([cutPart], new Set()))], ['done', ['t1'], 'One chat finished in part.'])
  const since = task('t1', 'done', BACK + 10 * MIN, { startedAt: BACK + 2 * MIN })
  const told = { t: 'task', ts: T0 + 20 * MIN, id: 't1', from: 'lead', to: 'mate', title: 'Part t1', status: 'interrupted' } as TraceRecord
  c.same('away85 truth: finishing that part after they came back does not change what the night left open', (storyOf(input([...answered, told].sort((a, b) => a.ts - b.ts), { tasks: [since], now: BACK + H })) as AwayStory).short, ['t1'])
  const some = storyOf(input(answered, { tasks: [task('t1', 'done', T0 + 20 * MIN, { result: 'Outcome: partial\nThree pages are left.' })] })) as AwayStory
  c.same('away85 truth: a part whose own report says that something is left is not done', [some.short, some.tasks.map((t) => [t.state, partWords(t)])], [['t1'], [['stopped', 'finished only in part']]])
  const open = (recs: TraceRecord[]): (string | undefined)[] => ((x) => [x?.state, x?.why])(storyOf(input(recs)))
  c.same('away85 truth: work that breaks off in the record is said to, after a finished reply and on its own', [open([start('lead', T0), end('lead', T0 + H, 'done', { said: 'Done.' }), start('lead', T0 + 2 * H), wrote('lead', T0 + 2 * H + MIN, 'a.ts')]), open([start('lead', T0 + MIN), wrote('lead', T0 + 2 * MIN, 'a.ts')])], [['stopped', 'It was cut off before it finished.'], ['stopped', 'It was cut off before it finished.']])
  c.same('away85 truth: a line that trails in after a reply is no work cut off', open([start('lead', T0), end('lead', T0 + H, 'done', { said: 'Done.' }), made('lead', T0 + H + 40, 'a.png')]), ['done', undefined])

  // Eight chats: four finished, of which one also needs the person, one in part, three stopped or failed.
  const eight = (['done', 'done', 'done', 'done', 'part', 'failed', 'stopped', 'stopped'] as const).map((x, n) => ({ chatId: `c${n}`, state: x === 'part' ? ('done' as const) : x, short: x === 'part' }))
  const n = countsOf(eight, new Set(['c0']))
  c.same('away85 truth: a chat that needs the person is counted there and nowhere else', [n, headline(n), n.done + (n.part || 0) + n.running + n.broke + n.waiting], [{ done: 3, part: 1, running: 0, broke: 3, waiting: 1 }, 'Three chats finished, one in part, one needs you and three did not finish.', 8])
  const inPart = countsOf(eight, new Set(['c4']))
  c.same('away85 truth: so is one that finished in part', [inPart.part, inPart.waiting], [undefined, 1])
  c.same('away85 truth: its mark in the night and its list say the same as the number', eight.map((x) => endOf(x, new Set(['c0', 'c5']))), ['waiting', 'done', 'done', 'done', 'part', 'waiting', 'broke', 'broke'])
  c.same('away85 truth: what was running is not said to run still, once that is in the past', [headline({ done: 0, running: 1, broke: 0, waiting: 0 }, true), headline({ done: 0, running: 2, broke: 0, waiting: 0 })], ['One chat was still being worked on when you came back.', 'Two chats are still being worked on.'])
  const spring = hourMarks(new Date(2026, 2, 29, 1, 30).getTime(), new Date(2026, 2, 29, 4, 30).getTime())
  c.check('away85 truth: on the night the clocks go forward no time stands under the line twice', spring.length > 1 && spring.every((m, k) => !k || m > spring[k - 1]) && new Set(spring).size === spring.length)
}

/** A long night: every chat is read and counted, however many there are. */
async function many(c: Ctx): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-away85-many-'))
  try {
    const chats = Array.from({ length: 60 }, (_, k) => ({ id: `chat${k}`, title: `Chat ${k}`, cwd: dir }) as Chat)
    const a = new Away({
      dataDir: dir, now: () => T0 + 8 * H, chats: () => chats, tasks: () => [], lead: () => 'lead', atWork: () => ({ busy: [], waiting: [] }),
      read: async (id) => ({ recs: [start('lead', T0 + 2 * MIN), end('lead', T0 + 20 * MIN + Number(id.slice(4)), 'done', { said: 'Done.' })], partial: false }),
      writtenAt: async (id) => T0 + 20 * MIN + Number(id.slice(4)), who: (id) => ({ name: id }), base: (id) => id, offer: () => undefined,
    })
    await a.see({ now: T0 + MIN, idle: 0, focusedAt: T0 })
    await a.see({ now: T0 + 8 * H, idle: 0, focusedAt: T0 + 8 * H - 1000 })
    const d = await a.digest()
    c.same('away85 truth: sixty finished chats are sixty, in the offer and on the page', [a.current()?.chats.length, d.stories.length, headline(countsOf(d.stories, new Set()))], [60, 60, '60 chats finished.'])
    a.dispose()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** A night in which nothing happened still leads somewhere: to what was finished last before it. */
async function before(c: Ctx): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-away85-before-'))
  try {
    const recs: Record<string, TraceRecord[]> = {
      new: [start('lead', T0 - 2 * H), end('lead', T0 - H, 'done', { said: 'The newest.' })],
      broken: [start('lead', T0 - 3 * H), end('lead', T0 - 2 * H, 'error')],
      asks: [start('lead', T0 - 3 * H), end('lead', T0 - 2 * H, 'done', { said: 'Shall I?' })],
      second: [start('lead', T0 - 6 * H), end('lead', T0 - 5 * H, 'done', { said: 'The second.' }), start('lead', T0 + 9 * H), end('lead', T0 + 10 * H, 'done', { said: 'Said in the morning.' })],
      third: [start('lead', T0 - 50 * H), end('lead', T0 - 49 * H, 'done', { said: 'The third.' })],
      fourth: [start('lead', T0 - 70 * H), end('lead', T0 - 69 * H, 'done', { said: 'The fourth.' })],
    }
    const chats = Object.keys(recs).map((id) => ({ id, title: `Chat ${id}`, cwd: dir, ...(id === 'asks' ? { goal: { id: 'g', text: 'x', status: 'blocked', createdAt: T0 - 9 * H } } : {}) }) as Chat)
    let now = T0
    const a = new Away({
      dataDir: dir, now: () => now, chats: () => chats, tasks: () => [], lead: () => 'lead', atWork: () => ({ busy: [], waiting: [] }),
      read: async (id, from) => ({ recs: recs[id].filter((r) => r.ts >= from), partial: false }),
      writtenAt: async (id) => recs[id].at(-1)!.ts, who: (id) => ({ name: id === 'lead' ? 'Main' : id, accent: 'blue' }), base: (id) => id, offer: () => undefined,
    })
    await a.see({ now: T0, idle: 0, focusedAt: T0 })
    now = T0 + 8 * H
    await a.see({ now, idle: 0, focusedAt: now - 1000 })
    now = T0 + 11 * H
    const d = await a.digest()
    c.same('away85: on a quiet night the page names the last three finished chats, none that failed or waits, as they stood then', [d.stories.length, d.before?.map((b) => [b.chatId, b.at, b.words?.text])], [0, [['new', T0 - H, 'The newest.'], ['second', T0 - 5 * H, 'The second.'], ['third', T0 - 49 * H, 'The third.']]])
    // Two chats in an offer nobody has answered yet, and one of them is deleted.
    const told: (string[] | null)[] = []
    const b = new Away({
      dataDir: fs.mkdtempSync(path.join(dir, 'gone-')), now: () => now, chats: () => chats, tasks: () => [], lead: () => 'lead', atWork: () => ({ busy: [], waiting: [] }),
      read: async (id, from) => ({ recs: recs[id].filter((r) => r.ts >= from), partial: false }),
      writtenAt: async (id) => recs[id].at(-1)!.ts, who: (id) => ({ name: id }), base: (id) => id, offer: (o) => told.push(o && o.chats.map((x) => x.chatId)),
    })
    recs.new.push(start('lead', T0 + 13 * H), end('lead', T0 + 14 * H, 'done', { said: 'One more.' }))
    recs.third.push(start('lead', T0 + 13 * H), end('lead', T0 + 14 * H, 'done', { said: 'One more.' }))
    const come = async (ms: number): Promise<void> => void (await b.see({ now: (now = ms), idle: 0, focusedAt: ms - 1000 }))
    await come(T0 + 12 * H)
    await come(T0 + 20 * H)
    b.chatGone('new')
    b.chatGone('new')
    c.same('away85: a chat deleted while its offer stands is out of the offer, in the window too', [told, b.current()?.chats.map((x) => x.chatId)], [[['new', 'third'], ['third']], ['third']])
    await come(T0 + 30 * H)
    c.same('away85: a quiet absence after an unanswered one takes the old offer back', [told.at(-1), b.current()], [null, null])
    recs.second.push(start('lead', T0 + 31 * H), end('lead', T0 + 32 * H))
    await come(T0 + 40 * H)
    b.chatGone('second')
    c.same('away85: and with its last chat gone an offer ends', [told.slice(-2), b.current()], [[['second'], null], null])
    b.dispose()
    c.same('away85: with the name of who answered there', d.names.lead?.name, 'Main')
    c.same('away85: and leaves them out once there is something to tell', (await a.digest('day')).before, undefined)
    a.dispose()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

type UserRow = Extract<Item, { kind: 'user' }>
const asked = (id: string, ts: number, o: Partial<UserRow> = {}): UserRow => ({ id, kind: 'user', ts, text: 'Fix the yearly toggle on the pricing page', from: null, ...o }) as UserRow
const turnRow = (id: string, ts: number, status = 'done', steps = 4): Item => ({ id, kind: 'turn', ts, status, durationMs: 1, steps }) as Item
const said = (id: string, ts: number, text: string): Item => ({ id, kind: 'assistant', ts, text }) as Item

/** Moving a message: when it is offered, what it stops, and what is said about it. */
function moving(c: Ctx): void {
  const u = asked('u1', T0)
  // Both ways in ask useCanMove, and nothing else opens the dialog: hidden is hidden.
  const src = (f: string): string => fs.readFileSync(path.resolve('src/renderer/src/components/chat', f), 'utf8')
  c.check('away85 move: it is not offered in this version, on a sent message or on a waiting one', !MOVE_OFFERED && /if \(!MOVE_OFFERED \|\|/.test(src('MoveMessage.tsx')) && /const movable = useCanMove\(/.test(src('Cards.tsx')) && src('Cards.tsx').split("kind: 'move'").length === 2 && /\{movable && \(\s*<>[\s\S]{0,300}kind: 'move'/.test(src('Cards.tsx')))
  const can = (item: Item, list: Item[] = [item], busy = false, now = T0 + MIN): boolean => canMove(item, list, busy, now)
  c.same('away85 move: offered on the person’s latest message, on one that waits, and for half an hour after', [
    can(u), can(u, [u], false, T0 + 31 * MIN), can(u, [u], true, T0 + 90 * MIN), can(u, [u, asked('u2', T0 + 1)]), can(u, [u, asked('u2', T0 + 1, { queued: true })]), can(asked('q', T0, { queued: true }), [asked('q', T0, { queued: true })], false, T0 + 5 * H),
  ], [true, false, true, false, true, true])
  c.same('away85 move: never on one that was moved, taken back, answered with a button, or is empty', [asked('a', T0, { withdrawn: true }), asked('b', T0, { control: true }), asked('c', T0, { inputOnly: true }), asked('d', T0, { work: true }), asked('e', T0, { text: ' ' }), said('f', T0, 'x')].map((i) => can(i)), [false, false, false, false, false, false])

  // What stops with it goes by what each piece of work says it is for.
  const work = (o: Partial<MoveWork>): ReturnType<typeof moveScope> => moveScope('u1', { agents: [], tasks: [], gone: new Set(), ...o })
  const part = (id: string, cause: string[] | undefined, status = 'running', waitingOn?: string[]): Task => task(id, status, 0, { cause, waitingOn })
  c.same('away85 move: the parts that are there for the message stop, however deep; older, later, finished and unmarked ones do not', work({ tasks: [part('mine', ['u1']), part('sub', ['u1'], 'queued'), part('older', ['u0']), part('later', ['u2']), part('over', ['u1'], 'done'), part('unknown', undefined)] }).tasks, ['mine', 'sub'])
  c.same('away85 move: what is also there for another message goes on, unless that one was taken back too', [work({ tasks: [part('both', ['u1', 'u2'])], agents: [{ id: 'lead', cause: ['u2', 'u1'] }] }), work({ tasks: [part('both', ['u1', 'u2'])], gone: new Set(['u2']) }).tasks], [{ agents: [], tasks: [], goal: null, loops: [], shared: true }, ['both']])
  c.same('away85 move: a part that something else is lined up behind is not taken from under it', [work({ tasks: [part('mine', ['u1']), part('next', ['u2'], 'queued', ['mine'])] }).tasks, work({ tasks: [part('mine', ['u1']), part('next', ['u1'], 'queued', ['mine'])] }).tasks], [[], ['mine', 'next']])
  c.same('away85 move: of two agents at work only the one that is on the message is stopped', work({ agents: [{ id: 'lead', cause: ['u1'] }, { id: 'mate', cause: ['L7'] }] }).agents, ['lead'])
  const standing = work({ goal: { id: 'G1', status: 'active' }, loops: [{ id: 'L1', status: 'active' }, { id: 'L2', status: 'active', cause: ['u1'] }] })
  c.same('away85 move: a goal and a loop with no word of the message stay, one it set up goes', [standing.goal, standing.loops, work({ goal: { id: 'G1', status: 'active', cause: ['u1'] } }).goal], [null, ['L2'], 'G1'])

  const files = [{ path: 'C:/a.mp4', name: 'a.mp4', kind: 'file', nativeVideoFor: 'acc', nativeAudioFor: 'acc' }] as unknown as Attachment[]
  c.same('away85 move: an approval to send video or sound never goes along', plainFiles(files), [{ path: 'C:/a.mp4', name: 'a.mp4', kind: 'file' }])
  const chats = [{ id: 'here', title: 'Cover pictures', cwd: 'C:/w/launch', updatedAt: 9 }, { id: 'a', title: 'Refunds', cwd: 'C:/w/api', updatedAt: 8 }, { id: 'b', title: 'Pricing page', cwd: 'C:/w/shop', updatedAt: 1 }]
  c.same('away85 move: the chat the words name comes first, then the latest; never the one it is in', [movePlaces(chats, 'here', u.text).map((p) => [p.chat.id, p.named]), movePlaces(chats, 'here', '', 'refu').map((p) => p.chat.id)], [[['b', ['pricing']], ['a', []]], ['a']])
  const will = (o: object): string => moveWill({ name: 'Main', waiting: false, shared: false, busy: false, tasks: 0, changed: 0, ...o })
  c.same('away85 move: what it will do is said first, and that work already done stays', [will({ waiting: true }), will({ busy: true }), will({ busy: true, tasks: 2, changed: 1 }), will({}), will({ shared: true }), will({ shared: true, busy: true })], [
    'Main has not read it yet, so nothing was done with it here.',
    'Main stops working on it here. Work already done here stays.',
    'Main stops working on it here, and the 2 parts handed to teammates are called off. One file already changed here since you sent it stays as it is.',
    'Main has already answered it. Work already done here stays.',
    'The work under way here is also for something else, so it goes on. Stop it yourself if you want to. Work already done here stays.',
    'Main stops working on it here. What is also for something else goes on. Work already done here stays.',
  ])
  c.same('away85 move: the note left behind', [movedNote('unread', 0, []), movedNote('stopped', 1, ['a.png'])], ['It is a draft there. Nothing was done with it here.', 'It is a draft there. The work on it here was stopped, and the part handed to teammates called off. What was already done here stays. a.png is no longer on this computer and did not go along.'])

  // The box it lands in.
  const now = (() => { let t = 1000; return () => t++ })()
  const d = createDrafts(null, { now, schedule: (fn) => fn(), cancel: () => undefined })
  let made = 0
  const put = (slot: string, text: string, files: Attachment[] = []): string => placeMoved(d, { id: `m${++made}`, to: slot, cwd: 'C:/w/launch', text, files }, (cwd) => `new:${cwd}`).how
  c.same('away85 move: an empty box takes it, word for word, with its files', [put('k', '  Two\n\nlines ', plainFiles(files)), d.get('k')?.text, d.get('k')?.attachments.length], ['box', '  Two\n\nlines ', 1])
  c.same('away85 move: a draft already there keeps the box, untouched, and the message waits beside it', [put('k', 'Second'), d.get('k')?.text, d.get('k')?.aside?.map((a) => [a.text, a.why])], ['beside', '  Two\n\nlines ', [['Second', 'moved']]])
  for (let n = 0; n < ASIDE_KEPT + 2; n++) put('k', `More ${n}`)
  c.same('away85 move: however many wait there, none is pushed out', d.get('k')?.aside?.length, ASIDE_KEPT + 3)
  d.set('files', { text: '', attachments: plainFiles(files), extras: NO_EXTRAS, undo: null })
  c.same('away85 move: a draft of files alone counts as one', [put('files', 'x'), d.get('files')?.text], ['beside', ''])
  // Which message a draft was is kept through everything that happens to it, and told once it is gone.
  const over: string[][] = []
  const e = createDrafts(null, { now, schedule: (fn) => fn(), cancel: () => undefined })
  e.onGone((ids) => over.push(ids))
  const box = (text: string): { text: string; attachments: Attachment[]; extras: typeof NO_EXTRAS; undo: null } => ({ text, attachments: [], extras: NO_EXTRAS, undo: null })
  const m = (id: string, to: string | null = 'k'): OpenMove => ({ id, to, cwd: 'C:/w/launch', text: `words of ${id}`, files: [] })
  const slotOf = (cwd: string): string => `new:${cwd}`
  placeMoved(e, m('a'), slotOf)
  e.set('k', box('words of a, and more'))
  placeMoved(e, m('b'), slotOf)
  c.same('away85 move: written on, or beside another draft, it is still known which message it was', [e.holds('a'), e.holds('b'), over], [true, true, []])
  e.discardAside('k', 0)
  e.set('k', box(''))
  c.same('away85 move: discarded or emptied, it is told', over, [['b'], ['a']])
  c.same('away85 move: a window that lost it gets it again, one that has it does not', [settleMoved(e, { open: [m('c'), m('d', null)], sent: [] }, slotOf, ['k']), settleMoved(e, { open: [m('c'), m('d', null)], sent: [] }, slotOf, ['k']), e.list().map(([slot, x]) => [slot, x.text]).sort()], [{ kept: [], placed: ['c', 'd'] }, { kept: ['c', 'd'], placed: [] }, [['k', 'words of c'], ['new:C:/w/launch', 'words of d']]])
  e.chatGone('k', slotOf)
  c.same('away85 move: with its chat deleted it waits where a new chat is written, beside what is there', [e.get('k'), e.get('new:C:/w/launch')?.text, e.get('new:C:/w/launch')?.aside?.map((x) => x.text), e.holds('c')], [undefined, 'words of d', ['words of c'], true])
  settleMoved(e, { open: [], sent: ['c', 'd'] }, slotOf, ['k'])
  c.same('away85 move: a draft of one that has been sent, read back from before a crash, is not kept', e.list(), [])

  // The chat it left.
  const rows: Item[] = [asked('u0', T0, { text: 'Build the covers' }), turnRow('t0', T0 + 1), asked('u1', T0 + 2, { withdrawn: true, moved: { chatId: 'b', title: 'Pricing page', at: T0 + 9, note: '', ran: true } }), said('a1', T0 + 3, 'I will look.'), turnRow('t1', T0 + 4, 'interrupted')]
  const w = (lead: Item[], tasks: Task[] = []): ReturnType<typeof workState> => workState({ lead, leadId: 'lead', tasks, names: { lead: 'Main' }, busy: false } as unknown as Parameters<typeof workState>[0])
  c.same('away85 move: the chat it left does not offer to continue it', [w(rows).gaps.map((g) => g.kind), w(rows, [task('t9', 'failed', 1, { createdAt: T0 + 3 })]).gaps.map((g) => g.kind)], [[], []])
  c.check('away85 move: while a reply that was really stopped still does', w([rows[0], ...rows.slice(3)]).gaps.some((g) => g.kind === 'stopped'))
}

function words(c: Ctx): void {
  const was = movedNote('stopped', 1, [])
  c.same('away85 move: the note does not point into a chat that has been deleted since', [was.startsWith('It is a draft there.'), goneNote(was)], [true, 'That chat has been deleted since. If you had not sent it, it is now a draft for a new chat. The work on it here was stopped, and the part handed to teammates called off. What was already done here stays.'])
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
  c.same('away85: a bold line is a heading too, and points without a full stop are kept apart', opening('It is in.\n\n**What changed**\n- The page has three tiers\n- The session is created'), { text: 'It is in. The page has three tiers · The session is created', cut: false })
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

/** More moved messages than any limit, through everything that puts a message aside: each is still there, with its file. */
function uncounted(c: Ctx): void {
  let at = 1
  const disk = new Map<string, string>()
  const storage = { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, v: string) => void disk.set(key, v) }
  const open = (): ReturnType<typeof createDrafts> => createDrafts(storage, { now: () => at++ })
  const slotOf = (cwd: string): string => newSlot(cwd, true)
  const file = (n: number): Attachment[] => [{ path: `C:/x/${n}.txt`, name: `${n}.txt`, kind: 'file' }]
  const msg = (n: number, to: string | null = 'k'): OpenMove => ({ id: `m${n}`, to, cwd: 'C:/w/launch', text: `moved ${n}`, files: file(n) })
  const box = (text: string, attachments: Attachment[] = []): Draft => ({ text, attachments, extras: NO_EXTRAS, undo: null })
  const all = (d: ReturnType<typeof createDrafts>): { text: string; file?: string; moves?: string }[] => d.list().flatMap(([, x]) => [x, ...(x.aside || [])]).filter((p) => p.text || p.attachments.length).map((p) => ({ text: p.text, file: p.attachments[0]?.name, moves: p.moves?.map((m) => m.id).join() }))
  const moved = (d: ReturnType<typeof createDrafts>): string[] => all(d).filter((p) => /^moved/.test(p.text) && p.file === p.text.replace('moved ', '') + '.txt' && !!p.moves).map((p) => p.text).sort()
  const N = ASIDE_KEPT + 2
  const every = [...Array(N).keys()].map((n) => `moved ${n}`)
  const fill = (): ReturnType<typeof createDrafts> => {
    disk.clear()
    const d = open()
    for (let n = 0; n < N; n++) placeMoved(d, msg(n), slotOf)
    d.save(true)
    const back = open()
    settleMoved(back, { open: every.map((_, n) => msg(n)), sent: [] }, slotOf, ['k'])
    return back
  }
  /** As the message box does it: what is in the box changes places with one above it. */
  const swap = (d: ReturnType<typeof createDrafts>, index: number): void => {
    const was = d.get('k')!
    const one = d.takeAside('k', index)
    if (!one) return
    d.setAside('k', { text: was.text, attachments: was.attachments, extras: was.extras, moves: was.moves, why: 'earlier' })
    d.set('k', { text: one.text, attachments: one.attachments, extras: one.extras, undo: null, moves: one.moves || [] })
  }
  const after = (d: ReturnType<typeof createDrafts>): string[][] => (d.save(true), [moved(d), moved(open())])
  let d = fill()
  c.same(`away85 limits: ${N} moved messages in one chat survive a restart`, after(d), [every, every])
  swap(d, N - 2)
  c.same('away85 limits: swapping the newest with the box loses none', after(d), [every, every])
  for (let n = 0; n < N * 2; n++) swap(d, n % (N - 1))
  c.same('away85 limits: nor does swapping them all, twice', after(d), [every, every])
  for (let n = 0; n < ASIDE_KEPT + 3; n++) d.setAside('k', { ...box(`did not send ${n}`), why: 'failed' })
  c.same('away85 limits: messages that did not send push none out, and only the latest of those are kept, as before', [...after(d), all(d).filter((p) => /^did/.test(p.text)).map((p) => p.text)], [every, every, [3, 4, 5, 6, 7].map((n) => `did not send ${n}`)])
  placeMoved(d, msg(N), slotOf)
  c.same('away85 limits: nor does another move', after(d), [[...every, `moved ${N}`], [...every, `moved ${N}`]])
  d = fill()
  const inBox = d.get('k')!
  d.clearBox('k')
  c.same('away85 limits: sending the one in the box takes that one alone', after(d), [every.slice(1), every.slice(1)])
  d.setAside('k', { text: inBox.text, attachments: inBox.attachments, extras: inBox.extras, moves: inBox.moves, why: 'failed' })
  d.set('k', box('typing something new'))
  c.same('away85 limits: when it does not send it is back beside the box, and a new draft pushes none out', after(d), [every, every])
  // A new chat's message is carried into a folder where moved ones wait.
  disk.clear()
  d = open()
  for (let n = 0; n < N; n++) placeMoved(d, msg(n, null), slotOf)
  d.set(slotOf('C:/w/other'), { ...box('mine'), cwd: 'C:/w/other' })
  const how = d.carry(slotOf('C:/w/other'), slotOf('C:/w/launch'), 'C:/w/launch')
  c.same('away85 limits: a message carried into their folder pushes none out', [how, ...after(d)], ['kept-both', every, every])
  disk.clear()
  d = open()
  placeMoved(d, msg(0, null), slotOf)
  placeMoved(d, { ...msg(0, null), id: 'twin', cwd: 'C:/w/other' }, slotOf)
  d.carry(slotOf('C:/w/other'), slotOf('C:/w/launch'), 'C:/w/launch')
  c.same('away85 limits: the same message carried onto itself stands for both', [all(d).length, d.holds('m0'), d.holds('twin')], [1, true, true])
  // Drafts in more chats than are kept.
  disk.clear()
  d = open()
  placeMoved(d, msg(0, 'old'), slotOf)
  d.set('box', box('ordinary'))
  d.setAside('box', { text: 'moved 1', attachments: file(1), extras: NO_EXTRAS, moves: [{ id: 'm1', cwd: 'C:/w/launch' }], why: 'earlier' })
  for (let n = 0; n < DRAFTS_KEPT + 4; n++) d.set(`chat${n}`, box(`words ${n}`))
  d.save(true)
  const back = open()
  c.same('away85 limits: drafts in ever more chats do not push out a slot that holds a moved one, and the rest keep their limit', [moved(back), back.list().filter(([slot]) => /^chat/.test(slot)).length, back.get('chat3'), back.get('chat4')?.text], [['moved 0', 'moved 1'], DRAFTS_KEPT, undefined, 'words 4'])
  // Drafts of chats that are gone.
  disk.clear()
  d = open()
  for (let n = 0; n < N; n++) placeMoved(d, msg(n), slotOf)
  d.setAside('k', { ...box('mine, never moved'), why: 'failed' })
  d.set('k2', box('typed there'))
  d.setAside('k2', { text: `moved ${N}`, attachments: file(N), extras: NO_EXTRAS, moves: [{ id: `m${N}`, cwd: 'C:/w/other' }], why: 'moved' })
  d.save(true)
  d = open()
  const r = settleMoved(d, { open: [msg(0, null), msg(N, null)], sent: [] }, slotOf, ['stays'])
  c.same('away85 limits: of chats deleted unheard, every moved message goes on to its folder, and none counts as arrived yet', [r.kept, r.placed.sort(), ...after(d), d.get(slotOf('C:/w/launch'))?.aside?.length, d.get(slotOf('C:/w/other'))?.aside?.map((x) => x.text)], [[], [...every, `moved ${N}`].map((_, n) => `m${n}`), [...every, `moved ${N}`], [...every, `moved ${N}`], N, [`moved ${N}`]])
  c.same('away85 limits: and their slots are gone, as when a chat is deleted in front of the window', [d.get('k'), d.get('k2')], [undefined, undefined])
  c.same('away85 limits: read back at a later start they have arrived', settleMoved(open(), { open: [msg(0, null), msg(N, null)], sent: [] }, slotOf, ['stays']), { kept: ['m0', `m${N}`], placed: [] })
  // A deleted chat that held words of the person's beside a moved message, with as many other drafts as are kept.
  const full = (): ReturnType<typeof createDrafts> => {
    disk.clear()
    const x = open()
    for (let n = 0; n < DRAFTS_KEPT; n++) x.set(`chat${n}`, box(`words ${n}`))
    x.set('k', box('typed there'))
    placeMoved(x, msg(0), slotOf)
    x.save(true)
    return open()
  }
  const chats = [...Array(DRAFTS_KEPT).keys()].map((n) => `chat${n}`)
  const ordinary = (x: ReturnType<typeof createDrafts>): number => chats.filter((slot, n) => x.get(slot)?.text === `words ${n}`).length
  d = full()
  settleMoved(d, { open: [], sent: [] }, slotOf, chats)
  d.save(true)
  d = open()
  settleMoved(d, { open: [], sent: [] }, slotOf, chats)
  d.save(true)
  c.same('away85 limits: recovery pushes out no draft of a chat that exists', [ordinary(open()), moved(open()), open().get('k')], [DRAFTS_KEPT, ['moved 0'], undefined])
  // Without a list of chats nothing is known to be deleted.
  d = full()
  const unknown = settleMoved(d, { open: [msg(0), msg(1)], sent: [] }, slotOf, null)
  d.save(true)
  c.same('away85 limits: with the list of chats unread every draft stays, none counts as arrived, and one that is nowhere is still put where it can be seen', [unknown, ordinary(open()), open().get('k')?.text, open().get('k')?.aside?.map((x) => x.text), open().get(slotOf('C:/w/launch'))?.text], [{ kept: [], placed: ['m1'] }, DRAFTS_KEPT, 'typed there', ['moved 0'], 'moved 1'])
  disk.clear()
  d = open()
  d.set('k', box('typed there'))
  placeMoved(d, msg(0), slotOf)
  settleMoved(d, { open: [], sent: [] }, slotOf, [])
  d.save(true)
  c.same('away85 limits: with an empty list the moved one goes on and the other words stay', [open().get('k')?.text, moved(open()), open().get(slotOf('C:/w/launch'))?.aside?.length], ['typed there', ['moved 0'], 1])
  const gone = { chats: ['stays'], slot: slotOf('C:/w/launch') }
  c.same('away85 limits: one that did not send goes back to its chat, or to a new chat once that is deleted', [failedTarget('stays', null, gone), failedTarget('k', null, gone), failedTarget('k', 'made', gone), failedTarget(slotOf('C:/w/other'), null, gone)], ['stays', gone.slot, 'made', slotOf('C:/w/other')])
}

/** A window that opens again in the same run may only be reading its own memory. */
async function reopened(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('away85again')
  try {
    const entry = { id: 'x', at: 1, from: 'a', to: null, title: 'a new chat', cwd: c.work, text: 'words', files: [], rows: [], tasks: [], left: true }
    hub.moves.add(entry as never)
    const first = new Moves(path.join(dataDir, 'moves.json'))
    first.open()
    first.open()
    first.settle(['x'], 'kept')
    const next = new Moves(path.join(dataDir, 'moves.json'))
    const waits = next.all().length
    next.open()
    next.settle(['x'], 'kept')
    c.same('away85 move: a window that crashed and opened again does not end it, the next start does', [first.all().length, waits, next.all().length], [1, 1, 0])
  } finally {
    await hub.dispose()
  }
}

/** A moved message goes once, by its id, whether or not its entry is still open. Ordinary ones go as often as they are sent. */
async function once(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('away85once')
  try {
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd: c.work, title: 'Pricing page' })
    const rows = (text: string): number => (hub.openChat(chat.id).items[lead.id] || []).filter((i) => i.kind === 'user' && i.text === text).length
    const go = (text: string, moves?: string[], to = lead.id): string => {
      try {
        hub.send({ chatId: chat.id, to, text, ...(moves ? { moves } : {}) })
        return 'sent'
      } catch (e) {
        return (e as Error).message
      }
    }
    const saved = path.join(dataDir, 'moves.json')
    const disk = (): { sent?: string[]; going?: unknown[] } => (fs.existsSync(saved) ? JSON.parse(fs.readFileSync(saved, 'utf8')) : {})
    c.same('away85 once: one that cannot be sent is a draft as before, and can be sent then', [go('Look at the covers', ['a'], 'nobody'), hub.moves.open().sent, go('Look at the covers', ['a']), rows('Look at the covers')], ['That teammate is no longer on the team.', [], 'sent', 1])
    c.same('away85 once: it is remembered by its id, with no entry open', [hub.moves.open().sent, disk().sent, disk().going], [['a'], ['a'], []])
    c.same('away85 once: and refused after that', [/already sent/.test(go('Look at the covers', ['a'])), rows('Look at the covers')], [true, 1])
    c.same('away85 once: two joined in one draft both count', [go('Look at the prices', ['b', 'c']), hub.moves.open().sent, /already sent/.test(go('Look at the prices', ['c'])), rows('Look at the prices')], ['sent', ['a', 'b', 'c'], true, 1])
    c.same('away85 once: so does one that joins a reply under way', [hub.steer({ chatId: chat.id, to: lead.id, text: 'And the footer', moves: ['d'] }), hub.moves.open().sent.includes('d'), rows('And the footer')].slice(1), [true, 1])
    // The lead is still at work, so this one waits behind it.
    go('Look at the menu', ['f'])
    const waits = hub.openChat(chat.id).items[lead.id].findLast((i): i is UserRow => i.kind === 'user')!
    c.same('away85 once: one that waited and was taken back can be sent again', [!!waits.queued, hub.moves.open().sent.includes('f'), hub.takeBack(chat.id, lead.id, waits.id), hub.moves.open().sent.includes('f'), hub.takeBack(chat.id, lead.id, waits.id), go('Look at the menu', ['f'])], [true, true, true, false, false, 'sent'])
    // It is saved in the chat, and something after that goes wrong.
    const touch = hub.touch
    hub.touch = () => {
      hub.touch = touch
      throw new Error('after it was saved')
    }
    c.same('away85 once: one that stands in the chat was sent, whatever went wrong after that', [go('Look at the header', ['e']), rows('Look at the header'), hub.moves.open().sent.includes('e')], ['sent', 1, true])
    const kept = disk()
    c.same('away85 once: ordinary messages go as often as they are sent, and nothing is written down for them', [go('Once more'), go('Once more'), rows('Once more'), disk()], ['sent', 'sent', 2, kept])
    hub.touch = () => {
      hub.touch = touch
      throw new Error('after it was saved')
    }
    c.same('away85 once: and one that goes wrong is told as before', go('Once again'), 'after it was saved')
  } finally {
    await hub.dispose()
  }
}

/** Only a list of chats that was really read says that one was deleted. */
async function unread(c: Ctx): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-away85-list-'))
  try {
    const told = async (name: string, files: Record<string, string>): Promise<unknown> => {
      const dataDir = path.join(root, name)
      fs.mkdirSync(dataDir)
      for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dataDir, f), text)
      const hub = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
      try {
        return hub.openMoves().chats
      } finally {
        await hub.dispose()
      }
    }
    const list = JSON.stringify([{ id: 'k', title: 'Pricing page', cwd: c.work, createdAt: 1, updatedAt: 1, permission: 'ask', sessions: {} }])
    c.same('away85 list: read, read and empty, missing, damaged, and an older copy in its place', [await told('read', { 'chats.json': list }), await told('empty', { 'chats.json': '[]' }), await told('missing', {}), await told('damaged', { 'chats.json': '[{"id":' }), await told('older', { 'chats.json': '[{"id":', 'chats.json.bak': list })], [['k'], [], null, null, null])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/** Ends the app for real at each step of a move, starts it again, and looks for the message everywhere the person can. */
async function unlosable(c: Ctx): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-away85-kill-'))
  const windows = process.platform === 'win32'
  const slotOf = (cwd: string): string => newSlot(cwd, windows)
  try {
    const bundle = path.join(root, 'child.mjs')
    const outside = ((JSON.parse(fs.readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts['auto-test'].match(/--external \S+/g) || []).flatMap((x) => x.split(' '))
    execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/away85-child.ts'), '--platform', 'node', '--format', 'esm', ...outside, '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
    // What the program does not carry in itself is found from here.
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(root, 'node_modules'), 'junction')
    const clip = path.join(root, 'notes.txt')
    fs.writeFileSync(clip, 'x')
    const text = 'Ask a teammate to read every page without stopping\n  and keep its two spaces'
    const files = [{ path: clip, name: 'notes.txt', kind: 'file' }]
    interface Case {
      step: string; waiting?: boolean; send?: boolean; twin?: string; back?: boolean; arrived?: boolean; remove?: ('here' | 'there')[]; fresh?: boolean
      /** The window's storage had reached the disk. */
      stored?: boolean
      /** Other words of the person's in the target's box, and in the box of a new chat, as the window stored them. */
      beside?: boolean
      /** The next start is ended too: at this step, or in the window before its storage reached the disk ('window'; 'told' when the app had already been told). */
      again?: string
      name?: string
      want: 'here' | 'draft' | 'new' | 'sent'
      /** What the chat it left says it went to, when it is not simply the target. */
      note?: null
    }
    const cases: Case[] = [
      { step: 'stopped', want: 'here' }, { step: 'saved', want: 'draft' }, { step: 'withdrawn', want: 'draft' }, { step: 'left', want: 'draft' }, { step: 'returned', want: 'draft' }, { step: 'returned', stored: true, want: 'draft' },
      { step: 'saved', waiting: true, want: 'draft' }, { step: 'withdrawn', waiting: true, want: 'draft' }, { step: 'sending', send: true, want: 'draft' }, { step: 'sent', send: true, stored: true, want: 'sent' },
      // Sent, and the app ends before the emptied box is on disk: with its entry still open, and long after that was over.
      { name: 'sending, not saved yet', step: 'sending', send: true, stored: true, want: 'draft' },
      { name: 'sending, not saved yet, long arrived', step: 'sending', send: true, stored: true, arrived: true, want: 'draft' },
      { name: 'sent and saved, long arrived', step: 'sent', send: true, stored: true, arrived: true, want: 'sent' },
      { name: 'sent, before the window emptied its storage', step: 'handed', send: true, stored: true, want: 'sent' },
      { name: 'sent, before the window emptied its storage, long arrived', step: 'handed', send: true, stored: true, arrived: true, want: 'sent' },
      { name: 'sent and saved, long arrived, and the next window ended before its storage was written', step: 'sent', send: true, stored: true, arrived: true, again: 'window', want: 'sent' },
      { name: 'two joined in one draft, sent and saved, long arrived', step: 'sent', send: true, stored: true, arrived: true, twin: 'twin', want: 'sent' },
      { name: 'sent and taken back, before the window wrote its storage', step: 'handed', send: true, back: true, stored: true, want: 'draft' },
      { name: 'sent and taken back, before the window wrote its storage, long arrived', step: 'handed', send: true, back: true, stored: true, arrived: true, want: 'draft' },
      // The target is deleted, and the app ends before the window can carry the draft on.
      { name: 'target deleted, its draft on disk', step: 'removed', remove: ['there'], stored: true, want: 'new', note: null },
      { name: 'target deleted, its draft on disk and long arrived', step: 'removed', remove: ['there'], stored: true, arrived: true, want: 'new' },
      { name: 'target deleted, its draft not yet on disk', step: 'removed', remove: ['there'], want: 'new', note: null },
      { name: 'target deleted, but not yet on disk', step: 'unlinked', remove: ['there'], stored: true, want: 'draft', note: null },
      { name: 'target deleted with other drafts there and in a new chat', step: 'removed', remove: ['there'], stored: true, beside: true, want: 'new', note: null },
      { name: 'target deleted, then the window ended before its drafts were on disk', step: 'removed', remove: ['there'], stored: true, again: 'window', want: 'new', note: null },
      { name: 'target deleted, then the window ended just after it said the draft is placed', step: 'removed', remove: ['there'], stored: true, again: 'told', want: 'new', note: null },
      { name: 'the chat it left deleted', step: 'removed', remove: ['here'], stored: true, want: 'draft' },
      { name: 'both deleted, the last chats of the project', step: 'removed', remove: ['here', 'there'], stored: true, want: 'new' },
      { name: 'both deleted, the chat it left last', step: 'removed', remove: ['there', 'here'], stored: true, want: 'new' },
      { name: 'ended before it was withdrawn, and again at the next start before that was finished', step: 'saved', again: 'withdrawn', want: 'draft' },
      { name: 'ended before it was withdrawn, and again at the next start just after', step: 'saved', again: 'left', want: 'draft' },
      { name: 'target deleted, then sent into a chat made for it just before', step: '-', remove: ['there'], fresh: true, want: 'sent', note: null },
    ]
    const other = 'Other words of mine'
    const one = async (k: Case, n: number): Promise<void> => {
      const name = k.name ? `away85 move: ${k.name}` : `away85 move: ended at “${k.step}”${k.waiting ? ', before anyone had read it' : ''}${k.stored ? ', with the draft on disk' : ''}`
      const dataDir = path.join(root, `data-${n}`)
      const out = path.join(root, `out-${n}.json`)
      const order = path.join(root, `order-${n}.json`)
      const o: MoveOrder = { dataDir, work: c.work, out, clip, step: k.step, waiting: !!k.waiting, text, send: k.send, twin: k.twin, back: k.back, arrived: k.arrived, remove: k.remove, fresh: k.fresh }
      const run = (): Promise<string> => new Promise<string>((done) => {
        let all = ''
        const p = spawn(process.execPath, [bundle, order], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_DEMO_SPEED: '20' } })
        const t = setTimeout(() => p.kill(), 30_000)
        p.stdout.on('data', (d) => (all += d))
        p.on('close', () => (clearTimeout(t), done(all.trim())))
      })
      fs.writeFileSync(order, JSON.stringify(o))
      const said = await run()
      c.same(`${name}: the app was really killed there`, said, 'killed')
      if (said !== 'killed') return
      const { here, there, lead, move } = JSON.parse(fs.readFileSync(out, 'utf8')) as { here: string; there: string; lead: string; move?: string }
      // The window's storage, as the crash left it: with the draft in it, or without.
      const disk = new Map<string, string>()
      const storage = { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, v: string) => void disk.set(key, v) }
      const kept = (JSON.parse(fs.existsSync(path.join(dataDir, 'moves.json')) ? fs.readFileSync(path.join(dataDir, 'moves.json'), 'utf8') : '{}') as { open?: OpenMove[] }).open || []
      if (k.stored) {
        const d = createDrafts(storage)
        const words = { text: other, attachments: [], extras: NO_EXTRAS, undo: null }
        if (k.beside) [there, slotOf(c.work)].forEach((slot) => d.set(slot, { ...words, ...(slot === there ? {} : { cwd: c.work }) }))
        for (const m of kept.length ? kept : [{ id: move, cwd: c.work, text, files } as OpenMove]) placeMoved(d, { ...m, to: there }, slotOf)
        if (k.twin) d.set(there, { ...d.get(there)!, moves: [...d.get(there)!.moves!, { id: k.twin, cwd: c.work }] })
        d.save(true)
      }
      if (k.again === 'withdrawn' || k.again === 'left') {
        fs.writeFileSync(order, JSON.stringify({ ...o, start: true, step: k.again }))
        c.same(`${name}: the start was really killed there`, await run(), 'killed')
      }
      const where = async (ends?: string): Promise<unknown> => {
        const hub = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
        await hub.start()
        try {
          const was = new Map(disk)
          const d = createDrafts(storage)
          d.onGone((ids) => hub.moves.settle(ids, 'gone'))
          const r = settleMoved(d, hub.moves.open(), slotOf, [...hub.chats.keys()])
          if (ends !== 'window') {
            hub.moves.settle(r.kept, 'kept')
            hub.moves.settle(r.placed, 'placed')
          }
          d.save(true)
          // What the window wrote never reached the disk.
          if (ends) for (const [key, v] of was) disk.set(key, v)
          const rows = (chat: string): UserRow[] => (hub.chats.has(chat) ? hub.openChat(chat).items[lead] || [] : []).filter((i): i is UserRow => i.kind === 'user' && i.text === text)
          const live = rows(here).filter((i) => !i.withdrawn)
          const drafts = d.list().flatMap(([slot, x]) => [x, ...(x.aside || [])].filter((p) => p.text === text).map((p) => ({ slot, files: p.attachments })))
          const sent = rows(there).filter((i) => !i.withdrawn)
          const found = [...live.map((i) => ['here', i.attachments]), ...drafts.map((x) => [isNewSlot(x.slot) ? (pathKey(x.slot) === pathKey(slotOf(c.work)) ? 'new' : x.slot) : !hub.chats.has(x.slot) ? 'draft nobody can open' : x.slot === there ? 'draft' : `draft in ${x.slot}`, x.files]), ...sent.map((i) => ['sent', i.attachments])]
          return [found, rows(here).map((i) => i.moved?.chatId ?? null), hub.moves.all().length]
        } finally {
          await hub.dispose()
        }
      }
      if (k.again === 'window' || k.again === 'told') await where(k.again)
      const left = k.remove?.includes('here') ? [] : [k.want === 'here' || k.note === null ? null : there]
      c.same(`${name}: after the next start it is in one place, with its file, and the chat it left says which`, (await where() as unknown[]).slice(0, 2), [[[k.want, files]], left])
      c.same(`${name}: and after another one still, with nothing left on the way`, await where(), [[[k.want, files]], left, 0])
      if (k.beside) c.same(`${name}: the one of a new chat is as it was, the target's own went with it`, [there, slotOf(c.work)].map((slot) => createDrafts(storage).get(slot)?.text), [undefined, other])
    }
    // Three at a time.
    const line = cases.entries()
    await Promise.all([0, 1, 2].map(async () => {
      for (const [n, k] of line) await one(k, n)
    }))
  } finally {
    fs.rmSync(path.join(root, 'node_modules'), { force: true })
    // The link by itself first, so clearing up can never reach what it leads to.
    const link = path.join(root, 'node_modules')
    if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(link)
    if (!fs.lstatSync(link, { throwIfNoEntry: false })) fs.rmSync(root, { recursive: true, force: true })
  }
}

/** Only what the message itself set off is stopped, and a chat deleted on the way takes nothing with it. */
async function narrow(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('away85narrow')
  try {
    const lead = hub.lead()!
    const here = hub.createChat({ cwd: c.work, title: 'Cover pictures' })
    const row = (text: string): UserRow | undefined => hub.openChat(here.id).items[lead.id]?.find((i): i is UserRow => i.kind === 'user' && i.text === text)
    const text = 'Ask a teammate to read every page without stopping'
    const go = async (): Promise<string> => {
      hub.send({ chatId: here.id, to: lead.id, text })
      await c.until('a part to be under way', () => hub.tasksOf(here.id).some((t) => t.status === 'running'))
      return hub.openChat(here.id).items[lead.id].findLast((i) => i.kind === 'user')!.id
    }
    const chat = here as Chat
    const there = hub.createChat({ cwd: c.work, title: 'Pricing page' })
    const id = await go()
    // Everything the person set going by themselves in the same chat, all of it after the message.
    hub.addLoop(here.id, { prompt: 'Look at the deploy', every: 60 * MIN, startNow: false } as Parameters<typeof hub.addLoop>[1])
    const loop = chat.loops!.at(-1)!.id
    const mine = hub.auto.addLoop(chat, { prompt: 'Read the pages again', every: 60 * MIN }, false, true, [id]).id
    const other = task('t90', 'queued', 0, { chatId: here.id, from: lead.id, to: 'nobody', createdAt: Date.now(), finishedAt: undefined, cause: ['another-message'], waitingOn: ['t99'] })
    hub.tasksOf(here.id).push(other)
    const { goal } = hub.auto.setGoal(chat, { text: 'The covers are all in' })
    const got = await hub.moveMessage(here.id, lead.id, id, there.id)
    c.same('away85 move: a loop, a goal and a part that have nothing to do with the message go on', [got.how, chat.loops!.map((l) => [l.id, l.status]), chat.goal?.id === goal.id && chat.goal?.status, other.status], ['stopped', [[loop, 'active']], 'active', 'queued'])
    c.check('away85 move: a loop the message itself had set up went with it', !chat.loops!.some((l) => l.id === mine))
    c.same('away85 move: its own part was called off, by what it was for', hub.tasksOf(here.id).filter((t) => t !== other).map((t) => [t.cause, t.status]), [[[id], 'cancelled']])
    hub.tasksOf(here.id).splice(hub.tasksOf(here.id).indexOf(other), 1)
    await hub.auto.goalAction(chat, 'clear')
    await hub.stop(here.id)
    await c.until('everybody to stop', () => ![...hub.sessions.values()].some((x) => x.busy))

    // Written on disk with the row, and gone again once the window has said that it was emptied.
    c.same('away85 move: the draft is on disk until it has arrived', [hub.moves.open().open.map((m) => [m.id, m.to, m.text]), fs.readFileSync(path.join(dataDir, 'moves.json'), 'utf8').includes(text)], [[[got.id, there.id, text]], true])
    await hub.deleteChat(there.id)
    const left = hub.openChat(here.id).items[lead.id].find((i): i is UserRow => i.id === id)
    c.same('away85 move: the chat it went to is deleted before it was sent: it becomes a draft for a new chat, and the note says so', [hub.moves.open().open.map((m) => [m.to, m.cwd]), left?.moved?.chatId, left?.moved?.title], [[[null, c.work]], null, 'a new chat'])
    hub.moves.settle([got.id], 'gone')
    c.same('away85 move: emptied by the person, it is not kept any longer', hub.moves.open().open, [])

    // The other chat goes while the work here is being stopped.
    const second = hub.createChat({ cwd: c.work, title: 'Harbour site' })
    const next = await go()
    hub.moveStep = async (s) => { if (s === 'stopped') await hub.deleteChat(second.id) }
    const why = await hub.moveMessage(here.id, lead.id, next, second.id).then(() => 'went through', (e: Error) => e.message)
    hub.moveStep = undefined
    const stays = hub.openChat(here.id).items[lead.id].find((i): i is UserRow => i.id === next)
    c.same('away85 move: the other chat deleted meanwhile: the message stays where it was, and that is said', [why, !!stays?.withdrawn, stays?.moved, stays?.text === text, hub.moves.all().length], ['“Harbour site” has been deleted, so your message stays where it was. The work on it here was stopped.', false, undefined, true, 0])
    void row
  } finally {
    await hub.dispose()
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
    const stood = hub.away.current()?.chats.length
    hub.deleteChat(chat.id)
    c.same('away85: a deleted chat is not told about, and not offered', [stood, (await hub.away.digest()).stories, hub.away.current()], [1, [], null])
  } finally {
    await hub.dispose()
  }
}

/** Moving a message for real: the scripted team is on it, a second message waits, and the app restarts after. */
async function move(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('away85move')
  let dir = ''
  try {
    const lead = hub.lead()!
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-away85-files-'))
    const clip = path.join(dir, 'toggle.mp4')
    fs.writeFileSync(clip, 'x')
    const here = hub.createChat({ cwd: c.work, title: 'Cover pictures' })
    const there = hub.createChat({ cwd: c.work, title: 'Pricing page' })
    const row = (text: string): UserRow | undefined => hub.openChat(here.id).items[lead.id]?.find((i): i is UserRow => i.kind === 'user' && i.text === text)
    const quiet = (): boolean => ![...hub.sessions.values()].some((x) => x.busy) && !hub.tasksOf(here.id).some((t) => t.status === 'running' || t.status === 'queued')
    const refused = async (p: Promise<unknown>): Promise<string> => p.then(() => 'went through', (e: Error) => e.message)
    const first = 'Ask a teammate to read every page without stopping'
    const second = 'And the yearly price as well\n  with its two spaces'
    await hub.send({ chatId: here.id, to: lead.id, text: first })
    await c.until('a part to be under way', () => hub.tasksOf(here.id).some((t) => t.status === 'running'))
    await c.until('the lead to have answered', () => !hub.sessions.get(`${here.id}:${lead.id}`)?.busy)

    // The lead has ended its reply, and the part goes on because of the message.
    const got = await hub.moveMessage(here.id, lead.id, row(first)!.id, there.id)
    await c.until('everybody to stop', quiet)
    const left = row(first)
    c.same('away85 move: the part it had handed out is stopped with it', [got.how, got.tasks, got.text, hub.tasksOf(here.id).map((t) => t.status)], ['stopped', 1, first, ['cancelled']])
    c.same('away85 move: a note stays, marked so that nothing runs it again', [left?.withdrawn, left?.moved?.chatId, left?.moved?.title, left?.moved?.ran, /stopped/.test(left?.moved?.note || '')], [true, there.id, 'Pricing page', true, true])
    c.same('away85 move: nothing is sent to the other chat', [hub.openChat(there.id).items[lead.id]?.length || 0, hub.tasksOf(there.id).length, hub.sessions.get(`${there.id}:${lead.id}`)?.busy || false], [0, 0, false])
    c.same('away85 move: not twice, not to where it is, not to a chat that is gone', [await refused(hub.moveMessage(here.id, lead.id, left!.id, there.id)), await refused(hub.moveMessage(here.id, lead.id, left!.id, here.id)), (await refused(hub.moveMessage(here.id, lead.id, left!.id, 'nowhere'))) !== 'went through'], ['That message was already moved or taken back.', 'That message is already in this chat.', true])
    await c.pause(400)
    c.check('away85 move: the lead is not woken by it', quiet())

    // One that still waits its turn: the reply under way is not touched.
    await hub.send({ chatId: here.id, to: lead.id, text: 'Say hello in one short line' })
    await c.until('the lead to be on the next one', () => !!hub.sessions.get(`${here.id}:${lead.id}`)?.busy)
    await hub.send({ chatId: here.id, to: lead.id, text: second, attachments: [{ path: clip, name: 'toggle.mp4', kind: 'file' }, { path: path.join(dir, 'lost.png'), name: 'lost.png', kind: 'image' }] as Attachment[] })
    await c.until('the second to wait', () => !!row(second)?.queued)
    const busyBefore = !!hub.sessions.get(`${here.id}:${lead.id}`)?.busy
    const waited = await hub.moveMessage(here.id, lead.id, row(second)!.id, null)
    c.same('away85 move: one nobody has read leaves the line, and the reply under way goes on', [waited.how, waited.text === second, busyBefore && !!hub.sessions.get(`${here.id}:${lead.id}`)?.busy, row(second)?.moved?.chatId, row(second)?.moved?.ran], ['unread', true, true, null, undefined])
    c.same('away85 move: its file goes along, a lost one is named', [waited.files, waited.missing, /lost\.png is no longer/.test(row(second)?.moved?.note || '')], [[{ path: clip, name: 'toggle.mp4', kind: 'file' }], ['lost.png'], true])
    c.check('away85 move: files are where they were', fs.existsSync(clip))
    await hub.stop(here.id)
    await c.until('everybody to stop again', quiet)

    // What is kept, and what a restart makes of it.
    c.check('away85 move: a copy of the chat says where it went', hub.chatMarkdown(here.id).includes('> Moved to Pricing page'))
    c.check('away85 move: a new lead is not told to do it', !hub.sessions.get(`${here.id}:${lead.id}`)!.lastUserText().includes('every page'))
    await hub.dispose()
    const kept = JSON.parse(fs.readFileSync(path.join(dataDir, 'chats', here.id, `${lead.id}.json`), 'utf8')) as Item[]
    c.same('away85 move: the notes are on disk, and neither message waits there for an answer', kept.filter((i): i is UserRow => i.kind === 'user' && !!i.moved).map((i) => [i.text === first || i.text === second, i.withdrawn, !!i.queued, !!i.awaitingReply]), [[true, true, false, false], [true, true, false, false]])
  } finally {
    await hub.dispose().catch(() => undefined)
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
}

export default async function checks(c: Ctx): Promise<void> {
  absence(c)
  digest(c)
  limits(c)
  truth(c)
  await many(c)
  await before(c)
  moving(c)
  uncounted(c)
  words(c)
  line(c)
  await service(c)
  await team(c)
  await move(c)
  await narrow(c)
  await reopened(c)
  await once(c)
  await unlosable(c)
  await unread(c)
}
