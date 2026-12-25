// How long it will take, and how much is left (9.0): what is written down of finished work (never a word of it), the
// estimate and when it keeps quiet, the time left while the clock jumps, and the words. Made-up work and names only.
import fs from 'node:fs'
import path from 'node:path'
import { MOST_LINES, PaceLog, PaceWatch, demoPace, type WatchHost } from '../../src/main/pace-log'
import type { AgentSession } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import {
  cleanLine, estimateLine, guessFor, isTight, leftWords, mayShowLeft, tightLead, look, rangeWords, readsAsWork, remaining, tightWords, usualTip, usualWords, worthSaying,
  type Expect, type Guess, type PaceFeatures, type PaceLine, type Shown,
} from '../../src/shared/pace'
import type { AgentState, Chat, Task } from '../../src/shared/types'
import { CASES, run as bench } from '../bench/pace.mjs'
import type { Ctx } from './ctx'

const MIN = 60_000
const T0 = Date.UTC(2026, 0, 10)
const HERE = 'a'.repeat(16)
const THERE = 'b'.repeat(16)

const like = (more: Partial<PaceFeatures> = {}): PaceFeatures => ({
  kind: 'build', size: 'medium', parts: 1, way: 'chat', words: 1, files: 0, pictures: 0, provider: 'claude', family: 'Opus', effort: 'usual', team: 3, known: true, later: false, speed: 0, box: false, place: HERE, ...more,
})
const line = (minutes: number, more: Partial<PaceLine> = {}): PaceLine => ({ ...like(), of: 'request', at: T0, ms: minutes * MIN, waited: 0, out: 0, more: 0, cut: false, ...more })
const lines = (list: number[], more: Partial<PaceLine> = {}): PaceLine[] => list.map((m) => line(m, more))
const FEW = [6, 8, 9, 10, 12, 7, 11]

export default async function pace90(c: Ctx): Promise<void> {
  await theLog(c)
  windows(c)
  await inTheApp(c)
  estimate(c)
  left(c)
  words(c)
}

// ───────────── what is written down ─────────────

let dirs = 0
const freshDir = (c: Ctx): string => {
  const d = path.join(c.dataDir, `pace90-${process.pid}-${++dirs}`)
  fs.mkdirSync(d, { recursive: true })
  return d
}
const read = (dir: string): string => {
  try {
    return fs.readFileSync(path.join(dir, 'pace.jsonl'), 'utf8')
  } catch {
    return ''
  }
}
const KEYS = Object.keys(line(1)).sort().join()

async function theLog(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = freshDir(c)
  const log = new PaceLog(dir)
  // Whatever is put into a line, words do not come out of it.
  log.add({ ...line(5), title: 'Harbor Audio', kind: 'build' } as PaceLine)
  log.add({ ...line(5), effort: 'Harbor Audio', family: 'Harbor Audio', provider: 'Harbor Audio', way: 'Harbor Audio', place: 'C:/Harbor Audio' } as unknown as PaceLine)
  log.add({ ...line(5), kind: 'Harbor Audio' } as unknown as PaceLine)
  await log.settled()
  const text = read(dir)
  same('pace90: a line with words in it is written without them, or not at all', [/Harbor/.test(text), text.trim().split('\n').length], [false, 2])
  same('pace90: a line holds exactly what it may', text.trim().split('\n').map((l) => Object.keys(JSON.parse(l) as object).sort().join()), [KEYS, KEYS])
  check('pace90: a line is small', text.length / 2 < 360, `${text.length / 2}`)

  const place = log.place(c.work)
  check('pace90: a folder is a hash that this computer alone can make', /^[0-9a-f]{16}$/.test(place) && place === log.place(path.join(c.work, '.')) && place === new PaceLog(dir).place(c.work) && place !== new PaceLog(freshDir(c)).place(c.work))

  // A damaged file: half a line, rubbish, a wrong number, and the end cut off.
  const bad = freshDir(c)
  const good = JSON.stringify(line(7))
  fs.writeFileSync(path.join(bad, 'pace.jsonl'), `${good}\n{"of":"requ\n\u0000\u0000\nnull\n[]\n${good.replace('420000', '-3')}\n${good.replace('420000', '1e999')}\n${good}\n${good.slice(0, 60)}`)
  const hurt = new PaceLog(bad)
  hurt.add(line(9))
  await hurt.settled()
  same('pace90: a damaged file gives what is whole in it, and goes on', [hurt.count, hurt.all().map((l) => l.ms / MIN)], [3, [7, 7, 9]])
  const again = new PaceLog(bad)
  await again.settled()
  same('pace90: a line cut off at the end does not spoil the next one', again.count, 3)

  // Never more than it should keep.
  const full = freshDir(c)
  fs.writeFileSync(path.join(full, 'pace.jsonl'), `${good}\n`.repeat(MOST_LINES))
  const big = new PaceLog(full)
  big.add(line(33))
  await big.settled()
  const kept = read(full).trim().split('\n')
  check(`pace90: never over ${MOST_LINES} lines, and the newest stays`, kept.length <= MOST_LINES && kept.length === big.count && (JSON.parse(kept.at(-1)!) as PaceLine).ms === 33 * MIN, `${kept.length}`)

  await big.reset()
  same('pace90: "Start over" leaves nothing of it', [big.count, fs.readdirSync(full)], [0, []])
  big.add(line(4))
  await big.settled()
  same('pace90: and it learns again', read(full).trim().split('\n').length, 1)
}

// ───────────── from a request to its end ─────────────

/** A chat, its agents and two clocks, all set by hand. */
function stage(c: Ctx): { w: PaceWatch; chat: Chat; at: { now: number; mono: number }; go(ms: number): void; phase(who: string, phase: AgentState['phase'], chat?: Chat): void; tasks: Task[]; out: { on: boolean }; other: Chat } {
  const at = { now: T0, mono: 0 }
  const states = new Map<string, AgentState>()
  const tasks: Task[] = []
  const out = { on: false }
  const host: WatchHost = {
    tasks: (id) => tasks.filter((t) => t.chatId === id), states: (id) => [...states.values()].filter((s) => s.chatId === id),
    leads: (_c, id) => id === 'lead', out: () => out.on, waits: () => false, changed: () => undefined,
  }
  const w = new PaceWatch(new PaceLog(freshDir(c)), host)
  w.now = () => at.now
  w.mono = () => at.mono
  const chat = { id: 'c1' } as Chat
  return {
    w, chat, other: { id: 'c2' } as Chat, at, tasks, out,
    go: (ms) => { at.now += ms; at.mono += ms },
    phase: (who, phase, on = chat) => {
      const s = { chatId: on.id, accountId: who, phase } as AgentState
      states.set(`${on.id}:${who}`, s)
      w.state(s)
    },
  }
}

function windows(c: Ctx): void {
  const { same, check } = c
  const s = stage(c)
  void s.w.log.settled().then(() => undefined)
  const done = (): PaceLine[] => s.w.log.all()
  const start = (id = 'i1', chat = s.chat): void => { s.w.sent(chat, 'lead', id, like()); s.w.turnStart(chat, 'lead', [id]); s.phase('lead', 'thinking', chat) }
  later.push(async () => {
    await s.w.log.settled()
    const [a, b, d, e, f, g, h, i] = done()
    // 1: two agents ask, one after the other and at once: 2 to 5 and 4 to 9 min, everyone waiting from 4 on.
    same('pace90: two waits that overlap are counted once, and only while nobody works', [a.ms / MIN, a.waited / MIN, a.cut], [12, 5, false])
    same('pace90: two chats at once keep their own time', [b.ms / MIN, d.ms / MIN, b.waited, d.waited], [6, 10, 0, 0])
    same('pace90: a reply with tasks still out is not the end of it', [e.ms / MIN, e.out], [20, 1])
    same('pace90: stopped work took "at least this long"', [f.ms / MIN, f.cut], [3, true])
    same('pace90: a clock that was set does not count', g.ms / MIN, 5)
    same('pace90: neither does a night’s sleep', [h.ms / MIN, h.waited / MIN], [485, 480])
    same('pace90: what the person adds on the way is noted', i.more, 1)
    same('pace90: and nothing else was written', done().length, 8)
  })
  start()
  s.phase('mate', 'tool')
  s.go(2 * MIN); s.phase('lead', 'waiting')
  s.go(2 * MIN); s.phase('mate', 'waiting')
  check('pace90: while everyone waits for the person, the chat says since when', s.chat.expect?.hold === s.at.now)
  s.go(1 * MIN); s.phase('lead', 'waiting')
  s.go(4 * MIN); s.phase('lead', 'thinking')
  s.go(3 * MIN); s.phase('mate', 'idle')
  s.w.turnEnd(s.chat, 'lead', 'done', false)
  check('pace90: once it is over the chat says nothing any more', !s.chat.expect)

  start('i2'); s.go(4 * MIN); start('i3', s.other); s.go(2 * MIN)
  s.w.turnEnd(s.chat, 'lead', 'done', false)
  s.go(8 * MIN)
  s.w.turnEnd(s.other, 'lead', 'done', false)

  start('i4')
  s.go(5 * MIN)
  s.tasks.push({ id: 't1', chatId: 'c1', createdAt: s.at.now, to: 'mate' } as Task)
  s.out.on = true
  s.w.turnEnd(s.chat, 'lead', 'done', false)
  s.go(15 * MIN)
  s.out.on = false
  s.w.turnEnd(s.chat, 'mate', 'done', false)
  s.tasks.length = 0

  start('i5'); s.go(3 * MIN); s.w.stopped('c1')

  start('i6'); s.go(2 * MIN); s.at.now += 3 * 3_600_000; s.go(3 * MIN)
  s.w.turnEnd(s.chat, 'lead', 'done', false)

  start('i7'); s.go(2 * MIN)
  const night = { from: s.at.now, to: s.at.now + 480 * MIN }
  s.go(480 * MIN)
  s.w.sleep(night); s.w.sleep(night)
  s.go(3 * MIN)
  s.w.turnEnd(s.chat, 'lead', 'done', false)

  start('i8'); s.go(1 * MIN)
  s.w.sent(s.chat, 'lead', 'i9', like())
  s.go(1 * MIN)
  s.w.turnEnd(s.chat, 'lead', 'done', false)

  // A goal's rounds end where the person set the limit: no length to learn from.
  start('i10'); s.go(1 * MIN)
  s.chat.goal = { status: 'active' } as Chat['goal']
  s.w.turnEnd(s.chat, 'lead', 'done', false)
}
const later: (() => Promise<void>)[] = []

// ───────────── in the app ─────────────

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  constructor(s: AgentSession) { this.host = s.runtimeHost() }
  say(ev: RuntimeEvent): void { this.host.emit(ev) }
  send(): void { this.say({ type: 'session', sessionId: 'demo' }); this.say({ type: 'progress', kind: 'thinking' }) }
  finish(): void { this.say({ type: 'turn-end', status: 'done', resultText: 'Done.', durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void {}
}

async function inTheApp(c: Ctx): Promise<void> {
  const { check, same } = c
  for (const run of later.splice(0)) await run()
  const { hub, dataDir } = await c.freshHub('pace90')
  const programs = new Map<string, Fake>()
  hub.buildRuntime = (s: AgentSession) => {
    const f = new Fake(s)
    programs.set(s.key, f)
    return f
  }
  const chat = hub.createChat({ cwd: c.work, title: 'Harbor Audio' })
  const lead = hub['lead'](chat)!
  const mate = hub.accounts.accounts.find((a) => a.enabled && a.id !== lead.id && a.provider === 'claude')!
  const run = (id: string): Fake => programs.get(`${chat.id}:${id}`)!
  const say = (text: string): void => hub.send({ chatId: chat.id, to: lead.id, text })
  const log = hub.pace.log
  await log.settled()

  say('Build the Zanzibar price list for Harbor Audio and check every figure in it.')
  const e = hub.chats.get(chat.id)?.expect
  check('pace90: a request under way is on its chat, with what is known of its kind', e && e.like.kind === 'build' && e.guess?.n, JSON.stringify(e))
  hub['assign'](chat, lead, { to: mate.name, title: 'Zanzibar totals', brief: 'Check the Zanzibar totals and report.', worktree: false })
  run(lead.id).finish()
  await log.settled()
  same('pace90: nothing is written while a task is out', read(dataDir), '')
  run(mate.id).finish()
  run(lead.id).finish()
  await c.until('the request to be over', () => !hub.chats.get(chat.id)?.expect, 5000)
  await log.settled()
  const wrote = read(dataDir)
  same('pace90: one line for the task and one for the request', wrote.trim().split('\n').map((l) => { const x = JSON.parse(l) as PaceLine; return [x.of, x.out, x.cut] }), [['task', 0, false], ['request', 1, false]])
  check('pace90: no message, title, name or path is in the file', !/zanzibar|harbor|price|totals/i.test(wrote) && !wrote.includes(lead.id) && !wrote.includes(chat.id) && !wrote.includes(path.basename(c.work)), wrote)

  say('Thanks a lot, looks great!')
  run(lead.id).finish()
  await log.settled()
  same('pace90: a thank-you is no work', read(dataDir), wrote)

  say('Build the second Zanzibar list and check every figure in it.')
  // One over within the same thousandth of a second is no work and not written down.
  await c.pause(20)
  await hub.stop(chat.id)
  await log.settled()
  const last = (): PaceLine => JSON.parse(read(dataDir).trim().split('\n').at(-1)!) as PaceLine
  same('pace90: Stop writes it down as cut short', [last().of, last().cut, !!hub.chats.get(chat.id)?.expect], ['request', true, false])

  same('pace90: asked about a message, the answer needs no words of it', typeof hub.paceFor({ chatId: chat.id, to: lead.id, kind: 'build', size: 'medium', parts: 1, way: 'chat', words: 1, files: 0, pictures: 0, box: false })?.mid, 'number')
  same('pace90: and nonsense gets none', hub.paceFor({ kind: 'x' } as never), null)

  // The app was closed in the middle of something.
  const was = log.count
  chat.expect = { itemId: 'x', from: Date.now() - 9 * MIN, waited: MIN, like: like() }
  chat.updatedAt = Date.now() - 2 * MIN
  hub.pace.resume([chat])
  await log.settled()
  same('pace90: work the app was closed on took at least until then', [log.count - was, Math.round(last().ms / MIN), last().waited / MIN, last().cut, !!chat.expect], [1, 7, 1, true, false])

  await hub.resetLearning()
  same('pace90: "Start over" in Settings takes it all', [log.count, read(dataDir), fs.existsSync(path.join(dataDir, 'pace.key'))], [0, '', false])
  check('pace90: the demo’s history is made up in memory, and never in the file', log.all(HERE).length > 50 && log.count === 0 && demoPace(HERE).every((l) => cleanLine(l)))
  await hub.dispose()
}

// ───────────── the estimate ─────────────

function estimate(c: Ctx): void {
  const { check, same } = c
  const g = (q: PaceFeatures, l: PaceLine[]): Guess | null => guessFor(q, l, T0)
  const here = g(like(), [...lines([60, 70, 80, 65, 75, 72], { place: THERE }), ...lines(FEW)])
  check('pace90: work like this in this project comes first', here?.from === 'project' && here.n === 7 && here.lo >= 6 * MIN && here.hi <= 12 * MIN && here.mid > here.lo && here.mid < here.hi, JSON.stringify(here))
  const kind = g(like(), [...lines(FEW, { place: THERE }), ...lines([9, 10])])
  check('pace90: with too little here, this kind of work anywhere', kind?.from === 'kind' && kind.n === 9)
  same('pace90: another kind of work says nothing about it', g(like(), lines(FEW, { kind: 'research' })), null)
  same('pace90: under five finished ones it keeps quiet', [g(like(), lines([6, 7, 8, 9])), g(like(), [...lines([6, 7, 8, 9]), ...lines([5, 6, 7], { cut: true })])], [null, null])
  same('pace90: five that differ too much are no answer', g(like(), lines([1, 2, 30, 70, 5, 100, 1, 90])), null)
  const stopped = g(like(), [...lines(FEW), ...lines([9, 10], { cut: true })])
  check('pace90: stopped work pushes the range up, as "at least this long"', stopped && here && stopped.hi > here.hi * 1.02 && stopped.n === 7, `${stopped?.hi} ${here?.hi}`)
  const waits = g(like(), FEW.map((m) => line(m + 100, { waited: 100 * MIN })))
  same('pace90: waiting for the person is not in it', Math.round(waits!.mid / MIN), Math.round(here!.mid / MIN))
  const faster = g(like({ family: 'Fable' }), [...lines([30, 33, 28, 35, 31, 29]), ...lines([10, 12, 9, 11, 13], { family: 'Fable' })])
  check('pace90: a faster model is judged by its own record once it has one', faster!.hi < 15 * MIN, JSON.stringify(faster))
  const quick = g(like({ size: 'small' }), [...lines([3, 4, 3, 5, 4, 4], { size: 'small' }), ...lines([40, 44, 38, 42, 41, 39], { size: 'large' })])
  check('pace90: a small job is not measured by large ones', quick!.mid < 8 * MIN, JSON.stringify(quick))
  // The bench, in short: on made-up histories the true time falls inside the range about as often as "half of them" says.
  const r = bench(CASES['mixed kinds'], 8)
  const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1]
  check('pace90: over 1,280 made-up jobs the range holds 45 to 60%, and the middle beats a plain average', r.inside / r.said > 0.45 && r.inside / r.said < 0.6 && middle(r.err) < middle(r.plain) * 0.7 && r.bad === 0,
    `${(r.inside / r.said).toFixed(2)} ${middle(r.err).toFixed(2)} ${middle(r.plain).toFixed(2)} ${r.bad}`)
  const t = performance.now()
  const many = Array.from({ length: 2000 }, (_, i) => line(5 + (i % 9), { at: T0 - i }))
  for (let i = 0; i < 10; i++) g(like(), many)
  check('pace90: with a full log an answer takes a few milliseconds', (performance.now() - t) / 10 < 25, `${((performance.now() - t) / 10).toFixed(1)} ms`)
}

// ───────────── how much is left ─────────────

function left(c: Ctx): void {
  const { check, same } = c
  const g = guessFor(like(), lines(FEW), T0)!
  const min = (at: number, p = {}): number | 'long' => { const l = remaining(g, at * MIN, p); return l === 'long' ? l : l / MIN }
  check('pace90: at the start, all of it is left', Math.abs((min(0) as number) - g.mid / MIN) < 1, `${min(0)}`)
  check('pace90: it gets less as it goes on', (min(3) as number) < (min(0) as number) && (min(6) as number) < (min(3) as number), `${min(3)} ${min(6)}`)
  same('pace90: longer than anything known is no number', [min(12.5), min(60)], ['long', 'long'])
  check('pace90: a plan that moves quickly brings the end nearer', (min(3, { steps: { done: 4, total: 5 } }) as number) < (min(3) as number) * 0.6)
  check('pace90: one that crawls pushes it away', (min(5, { steps: { done: 1, total: 8 } }) as number) > (min(5) as number) * 1.2)
  check('pace90: the last step takes no more than a step', (min(8, { steps: { done: 3, total: 4 } }) as number) <= 2.01)
  check('pace90: a task at its start pushes it away, one nearly over does not', (min(6, { tasks: { done: [10 * MIN], running: [0], queued: 2 } }) as number) > (min(6, { tasks: { done: [6 * MIN, 5 * MIN], running: [5 * MIN], queued: 0 } }) as number))

  // On show: looked at every five seconds, by a clock that is set, sleeps and goes backwards.
  const e: Expect = { itemId: 'i', from: T0, waited: 0, like: like(), guess: g }
  let s: Shown | undefined
  const seen: string[] = []
  const see = (now: number, mono: number, ex = e, p = {}): string => { s = look(s, ex, p, now, mono)!; const w = leftWords(s); if (seen.at(-1) !== w) seen.push(w); return w }
  let ups = 0
  for (let at = 0; at <= 11 * MIN; at += 5000) { const was = s; see(T0 + at, at); if (was && s!.notch > was.notch) ups++ }
  check('pace90: over a whole job it says a handful of things, and hardly ever goes back up', seen.length <= 12 && ups <= 2 && /^about (8|10) min left$/.test(seen[0]), seen.join(' | '))
  check('pace90: never a past or a broken time', seen.every((w) => /^(about \d+(\.\d)? (min|h) left|a minute or two left|longer than usual)$/.test(w)), seen.join(' | '))
  see(T0 + 13 * MIN, 13 * MIN)
  same('pace90: then it says so in words, and stays with them', [leftWords(s!), see(T0 + 14 * MIN, 14 * MIN, e, { steps: { done: 4, total: 5 } })], ['longer than usual', 'longer than usual'])

  s = undefined
  const first = see(T0 + 2 * MIN, 2 * MIN)
  const usual = [see(T0 + 2 * MIN + 5000, 2 * MIN + 5000), see(T0 + 2 * MIN + 10_000, 2 * MIN + 10_000)]
  s = undefined
  see(T0 + 2 * MIN, 2 * MIN)
  same('pace90: the computer’s clock is set three hours on: nothing changes', see(T0 + 182 * MIN + 5000, 2 * MIN + 5000), usual[0])
  same('pace90: and set back', see(T0 - 600 * MIN, 2 * MIN + 10_000), usual[1])
  s = undefined
  see(T0 + 2 * MIN, 2 * MIN)
  same('pace90: a sleep the app has counted is not counted twice', [see(T0 + 482 * MIN + 5000, 2 * MIN + 5000), see(T0 + 482 * MIN + 10_000, 2 * MIN + 10_000, { ...e, waited: 480 * MIN })], usual)
  check('pace90: all of that from a sensible start', /^about \d+ min left$/.test(first), first)
  s = undefined
  see(T0 + 3 * MIN, 3 * MIN)
  const held = { ...e, hold: T0 + 3 * MIN }
  const at3 = leftWords(s!)
  same('pace90: it stands still while everyone waits for the person', [see(T0 + 30 * MIN, 30 * MIN, held), see(T0 + 90 * MIN, 90 * MIN, held)], [at3, at3])
  s = undefined
  see(T0 + MIN, MIN)
  const big = { tasks: { done: [30 * MIN], running: [0], queued: 3 } }
  const from = s!.notch
  for (let i = 1; i <= 12; i++) see(T0 + MIN + i * 5000, MIN + i * 5000, e, big)
  check('pace90: however far the numbers jump, it moves one small step at a time, and up slowly', s!.notch > from && s!.notch - from <= 3, `${s!.notch - from}`)
  same('pace90: nothing known, nothing shown', look(undefined, { ...e, guess: undefined }, {}, T0, 0), null)

  // What may be said, and how it comes down.
  same('pace90: no time left is named before a step of the plan is done, or a task where there is no plan', [{}, { steps: { done: 0, total: 4 } }, { steps: { done: 1, total: 4 } }, { tasks: { done: [], running: [0], queued: 1 } }, { tasks: { done: [MIN], running: [], queued: 0 } }].map((p) => mayShowLeft(p)), [false, false, true, false, true])
  const first6 = look(undefined, e, { steps: { done: 2, total: 8 } }, T0 + 2 * MIN, 2 * MIN)!
  const same6 = look(first6, e, { steps: { done: 2, total: 3 } }, T0 + 2 * MIN + 5000, 2 * MIN + 5000)!
  const more6 = look(first6, e, { steps: { done: 7, total: 8 } }, T0 + 2 * MIN + 5000, 2 * MIN + 5000)!
  check('pace90: with nothing more finished it falls no faster than the clock', same6.left! >= first6.left! - 5000, `${first6.left} ${same6.left}`)
  check('pace90: something finished may bring it down at once', more6.left! < first6.left! - 30_000, `${first6.left} ${more6.left}`)
  same('pace90: at the end, what was said beside what it took', [estimateLine(10 * MIN, 6 * MIN), estimateLine(2 * MIN, 36_000), estimateLine(150 * MIN, 180 * MIN)], ['Estimated 10 min, took 6 min', 'Estimated 2 min, took 36 s', 'Estimated 2.5 h, took 3 h'])
}

// ───────────── in words ─────────────

function words(c: Ctx): void {
  const { check, same } = c
  const w = (a: number, b: number, long = false): string => rangeWords(a * MIN, b * MIN, long)
  same('pace90: a range reads as a person would say it', [w(6.2, 11.8), w(19, 36), w(44, 92), w(88, 185), w(7.9, 8.2), w(0.4, 1.2), w(58, 61)],
    ['6 to 12 min', '20 to 35 min', '45 min to 1.5 h', '1.5 to 3 h', 'about 8 min', 'about 1 min', 'about 1 h'])
  const g: Guess = { from: 'project', n: 14, lo: 20 * MIN, mid: 26 * MIN, hi: 35 * MIN, top: 50 * MIN }
  same('pace90: before it is sent', usualWords(g), 'Usually 20 to 35 min')
  check('pace90: and where that comes from', usualTip(g).startsWith('Half of 14 similar jobs in this project') && usualTip({ ...g, from: 'kind' }).includes('in your projects'))
  same('pace90: much less time given than it takes is said kindly', [isTight(g, 10), isTight(g, 20), isTight(g, null), isTight({ ...g, lo: 11 * MIN, mid: 22 * MIN }, 10), tightWords(g)],
    [true, false, false, true, 'Usually takes 20 to 35 min: the team will do the most important part first'])
  check('pace90: the lead hears of it only with a time that is too short, in one line', tightLead(g).startsWith('Work like this usually takes 20 to 35 minutes here, more than the time given') && !tightLead(g).includes('\n'))
  same('pace90: what takes a moment is not worth saying', [worthSaying({ ...g, lo: 20_000, hi: 90_000 }), worthSaying(g)], [false, true])
  same('pace90: work, and what is not', [readsAsWork('build', 'Build a page'), readsAsWork('talk', 'hi'), readsAsWork('question', 'What is this?'), readsAsWork('other', 'hello team')], [true, false, false, false])
}
