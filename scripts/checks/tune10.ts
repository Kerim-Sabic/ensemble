// It tunes itself to this person's work (src/shared/tune.ts, src/main/tuner.ts). The proof over hundreds of made-up
// histories is scripts/bench/tune.ts; here is what must hold each time: the measure on real jobs, the rules, what is
// kept, the sentences, and the way through the app. No program and no model.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { Tuner, cleanRow, type TunerHost } from '../../src/main/tuner'
import type { AgentRuntime, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { leadStartLine, startsPay } from '../../src/shared/lead-model'
import { shapeOf } from '../../src/shared/shape'
import { gainOf, keyOf, settle, wayFor, type TuneRow, type TuneState, type Way } from '../../src/shared/tune'
import type { Chat } from '../../src/shared/types'
import type { Ctx } from './ctx'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
const root = path.join(os.tmpdir(), `ensemble-auto-tune10-${process.pid}`)
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 27)
const SPLIT = 'Build the iOS widget in ios/Widget, the Android widget in android/widget and the browser extension in extension/. They only share the finished API.'
const HIDES = 'Build a fix: the counter is sometimes wrong when two people press it at the same second, find the root cause.'

/** Real jobs of 27 December 2026, Opus 5.6: seconds from beginning to end, then each agent's own seconds, $ read and $ in all, the lead first. */
const REAL: [string, boolean, number, [number, number, number][]][] = [
  ['three booklets, copies of the lead', true, 218, [[168, 0.24, 0.62], [170, 0.21, 0.58], [210, 0.63, 1.01]]],
  ['three booklets, copies, one began anew', true, 264, [[166, 0.25, 0.63], [179, 0.34, 0.73], [194, 0.2, 0.65], [60, 0.62, 0.69]]],
  ['a shop, helpers', false, 297, [[295, 0.46, 0.84], [31, 0.14, 0.2], [29, 0.14, 0.19]]],
  ['a shop, helpers, once more', false, 278, [[277, 0.46, 0.83], [32, 0.29, 0.36], [45, 0.22, 0.31]]],
  ['a shop, helpers, a third time', false, 174, [[171, 0.43, 0.77], [29, 0.15, 0.21], [26, 0.17, 0.22]]],
  ['a website, helpers', false, 634, [[237, 0.56, 0.93], [551, 0.55, 0.75], [50, 0.24, 0.32]]],
  ['a website, helpers, once more', false, 473, [[205, 0.52, 0.98], [253, 0.38, 0.54], [100, 0.3, 0.44]]],
  ['a website, helpers, a third time', false, 344, [[86, 0.26, 0.46], [173, 0.36, 0.5], [126, 0.45, 0.65]]],
]

export default async function tune10(c: Ctx): Promise<void> {
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  try {
    rules(c)
    await keeps(c)
    await through(c)
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}

function rules({ same, check }: Ctx): void {
  same('tune: what several made of a real job is told from inside it: booklets paid, a shop and a website did not',
    REAL.filter(([, paid, wall, hands]) => { const g = gainOf(hands.map(([ms, read, usd], i) => ({ lead: !i, ms, read, usd })), wall); return g === undefined || g < 0 !== paid }).map((r) => r[0]), [])
  // Known to be too kind: these three booklets took 464 s and $3.07 where one agent took about 500 s and $1.98.
  const kind = gainOf([[226, 0.8, 1.29], [211, 0.37, 0.92], [200, 0.37, 0.86]].map(([ms, read, usd], i) => ({ lead: !i, ms, read, usd })), 464)!
  check('tune: booklets with new helpers look about even: what is written twice cannot be seen, and it never makes them look worth it', kind > -0.05 && kind < 0.2, kind)
  same('tune: one agent alone, or no clock, is no measure', [gainOf([{ lead: true, ms: 1, read: 1, usd: 2 }], 9), gainOf([], 9), gainOf([{ lead: true, ms: 1, read: 1, usd: 2 }, { lead: false, ms: 1, read: 1, usd: 2 }], 0)], [undefined, undefined, undefined])

  /** A history: what each job showed is given, the way is chosen by the learner. */
  const live = (usual: Way, n: number, show: (way: Way, i: number) => Partial<TuneRow>, o: { stakes?: boolean; model?: string; rows?: TuneRow[]; state?: TuneState } = {}) => {
    const rows = o.rows ?? [], state = o.state ?? {}, ways: Way[] = []
    let trials = 0
    for (let i = 0; i < n; i++) {
      const ask = { kind: 'code', model: o.model ?? 'm-1', usual, stakes: !!o.stakes }, at = NOW + rows.length * DAY / 2, t = wayFor(rows, state, ask, at)
      if (t.trial) trials++
      ways.push(t.way)
      rows.push({ at, kind: 'code', model: ask.model, usual, way: t.way, ...(t.held ? { held: true } : {}), ...(t.trial ? { trial: true } : {}), ...show(t.way, i) })
    }
    return { rows, state, ways, trials }
  }
  const wave = (i: number): number => ((i * 7) % 5 - 2) / 20
  const poor = (way: Way, i: number): Partial<TuneRow> => (way === 'split' ? { gain: 0.2 + wave(i) } : {})
  const good = (way: Way, i: number): Partial<TuneRow> => (way === 'split' ? { gain: -0.35 + wave(i) } : {})
  const a = live('split', 60, poor)
  check('tune: where several do not pay, one agent is the way within thirty jobs, and several are tried at most once in ten', a.ways.indexOf('alone') > 2 && a.ways.indexOf('alone') < 30 && a.trials > 0 && a.trials <= 6, { from: a.ways.indexOf('alone'), trials: a.trials })
  same('tune: where they pay nothing changes and nothing is tried', [new Set(live('split', 60, good).ways).size, live('split', 60, good).trials], [1, 0])
  const turned = live('split', 30, good, { rows: a.rows, state: a.state })
  check('tune: once they pay again, several come back within thirty jobs', turned.ways.at(-1) === 'split' && turned.ways.filter((w) => w === 'split').length > 3, turned.ways.join())
  same('tune: another model starts anew', wayFor(a.rows, {}, { kind: 'code', model: 'm-2', usual: 'split', stakes: false }, NOW).way, 'split')
  const risky = live('split', 60, poor, { stakes: true })
  same('tune: with stakes nothing is tried and the usual way stays', [risky.trials, new Set(risky.ways).size], [0, 1])
  const none = live('checked', 40, (way) => (way === 'checked' ? { found: false, share: 0.25 } : { bad: false }))
  check('tune: a checker that never finds anything goes', none.ways.at(-1) === 'alone' && none.ways.indexOf('alone') >= 7, none.ways.indexOf('alone'))
  same('tune: not where a mistake costs something', wayFor(none.rows, none.state, { kind: 'code', model: 'm-1', usual: 'checked', stakes: true }, NOW + 30 * DAY).way, 'checked')
  same('tune: one that finds something stays', new Set(live('checked', 40, (_w, i) => ({ found: i % 2 === 0, share: 0.25 })).ways).size, 1)
  check('tune: and it comes back when the work falls short without it', live('checked', 30, (way, i) => (way === 'checked' ? { found: i % 2 === 0, share: 0.25 } : { bad: i % 2 === 0 }), { rows: none.rows, state: none.state }).ways.includes('checked'))
  same('tune: where nobody checks nothing is changed: that proof failed', live('alone', 40, () => ({ bad: true })).ways.filter((w) => w !== 'alone').length, 0)
  const row = (gain: number, held?: true, at = NOW): TuneRow => ({ at, kind: 'code', model: 'm', usual: 'split', way: 'split', gain, ...(held ? { held } : {}) })
  const key = keyOf(row(0))
  same('tune: without the held-back jobs agreeing nothing moves', [settle([...Array(9)].map(() => row(0.3)), key, 'split', NOW), settle([...[...Array(9)].map(() => row(0.3)), row(-0.1, true), row(-0.1, true)], key, 'split', NOW), settle([...[...Array(9)].map(() => row(0.3)), row(0.3, true), row(0.2, true)], key, 'split', NOW)], ['split', 'split', 'alone'])
  same('tune: praise is nothing it could take in', cleanRow({ ...row(0.1), praise: 5, title: 'secret', way: 'split' }), row(0.1))
  same('tune: anything odd is no row', [cleanRow(null), cleanRow({}), cleanRow({ ...row(0), kind: 'a name here' }), cleanRow({ ...row(0), way: 'x' }), cleanRow({ ...row(0), model: 'C:\\Users' })], [null, null, null, null, null])
  const t0 = performance.now()
  const many = [...Array(300)].map((_, i) => row(0.1 + wave(i), i % 3 ? undefined : true, NOW - i * DAY / 4))
  for (let i = 0; i < 100; i++) wayFor(many, {}, { kind: 'code', model: 'm', usual: 'split', stakes: false }, NOW)
  check('tune: with everything it keeps it takes no time a person could notice', (performance.now() - t0) / 100 < 5, `${((performance.now() - t0) / 100).toFixed(2)} ms`)
  const past = (n: number, fell: number): Any[] => Array.from({ length: n }, (_, i) => ({ createdAt: i, leadOn: { on: i < fell ? 'up' : 'mid', why: 'x', ...(i < fell ? { fell: true } : {}) } }))
  same('tune: the lead’s start is told by the same count, and forgotten from a day on', [leadStartLine(past(4, 0)), leadStartLine(past(20, 2)), leadStartLine(past(20, 9)), startsPay(past(20, 9)), startsPay(past(20, 9), 9), leadStartLine(past(20, 9), 18)],
    [null, 'Short and clear first requests: a chat starts on the mid-sized model. In 18 of 20 that was enough.', 'Short and clear first requests: a chat starts on the strong model again. The mid-sized one fell short in 9 of 20.', false, true, null])
}

const USE = { input: 20_000, cacheWrite: 0, cacheRead: 100_000, output: 4_000 }
async function keeps({ same, check }: Ctx): Promise<void> {
  const dir = path.join(root, 'kept')
  let now = NOW, edited = false, away = false
  const chat = { id: 'c1', cwd: root } as Any as Chat
  let tasks: Any[] = []
  const host: TunerHost = { chats: () => [], tasks: () => tasks, model: () => 'claude-opus-5-6[1m]', lead: () => 'lead', unattended: () => away, edited: () => edited, evidence: () => Promise.reject(new Error('none')) }
  const t = new Tuner(dir, host, () => now)
  /** One job: the lead works a minute, two others 40 seconds each at the same time; `wall` says how long it all took. */
  const job = (text: string, wall: number, o: { more?: number; cut?: boolean; waited?: number; model?: string } = {}): ReturnType<typeof shapeOf> => {
    now += DAY / 4
    t.begin(chat.id)
    const s = t.shape(chat, text, shapeOf(text))
    t.turn(chat.id, 'lead', o.model ?? 'claude-opus-5-6', 60_000, USE)
    if (s.kind !== 'alone') for (const id of ['h1', 'h2']) t.turn(chat.id, id, o.model ?? 'claude-opus-5-6', 40_000, USE)
    t.end(chat, wall, o.waited ?? 0, o.more ?? 0, !!o.cut)
    return s
  }
  const kept = (): TuneRow[] => (fs.existsSync(path.join(dir, 'tuned.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'tuned.json'), 'utf8')).rows : [])
  job('What is the capital of France?', 5000)
  job(SPLIT, 100_000, { cut: true })
  job(SPLIT, 100_000, { more: 1 })
  same('tune: a question, a job that was stopped and one with more said on the way leave nothing', kept(), [])
  job(SPLIT, 100_000, { waited: 50_000 })
  job(SPLIT, 100_000, { model: 'somebody-elses-model' })
  same('tune: time spent waiting for the person, or a model without a price, gives no measure', kept().map((r) => r.gain), [undefined, undefined])
  for (let i = 0; i < 12; i++) job(SPLIT, 150_000)
  const last = shapeOf(SPLIT), now1 = job(SPLIT, 150_000)
  same('tune: after a dozen jobs in which several did not pay one agent does it, and one line says why', [last.kind, now1.kind, now1.parts.length, /^One at work, though the parts stand apart: in \d+ jobs like this several took \d+ % more than one would have, time and allowance together\.$/.test(now1.why)], ['split', 'alone', 0, true])
  same('tune: the sentence in Settings says the same', t.lines().map((l) => l.text.replace(/\d+/g, 'N')), ['Code in several parts: one agent does it alone. In N jobs like this, several took N % more than one would have, time and allowance together.'])
  const costly = `${SPLIT} It also changes how payments and refunds are calculated.`
  away = true
  const unwatched = job(SPLIT, 150_000).kind
  away = false
  same('tune: a chat nobody watches, and work with stakes, keep the usual way', [unwatched, t.shape(chat, costly, { ...shapeOf(SPLIT) }).kind], ['split', 'split'])
  const text = fs.readFileSync(path.join(dir, 'tuned.json'), 'utf8')
  check('tune: only kinds and numbers are kept, never a word', !/widget|android|extension|share|c1|"lead"/i.test(text) && kept().every((r) => JSON.stringify(cleanRow(r)) === JSON.stringify(r)), text.slice(0, 300))
  same('tune: after a start of the app it knows the same', new Tuner(dir, host, () => now).lines(), t.lines())
  // A checker.
  for (let i = 0; i < 14; i++) { tasks = [{ to: 'h1', createdAt: now + DAY, finishedAt: now + DAY, status: 'done', kind: 'review', title: 'Review it' }]; job(HIDES, 100_000) }
  const h = job(HIDES, 100_000)
  same('tune: a checker that never led to a change goes, and it says so', [shapeOf(HIDES).kind, h.kind, /^One at work, without a checker: in (\d+) of \1 jobs like this a checker found nothing to change\.$/.test(h.why)], ['checked', 'alone', true])
  const before = kept().length
  t.corrected('c1'); t.corrected('c1'); t.corrected('nobody')
  same('tune: "that’s wrong" counts against the job before it, once', [kept().length, kept().filter((r) => r.bad).length], [before, 1])
  edited = true
  same('tune: both are told, at most five', t.lines().length, 2)
  t.forget(t.lines()[0].id)
  same('tune: "Forget this" takes one away, for good', [t.lines().length, new Tuner(dir, host).lines().length], [1, 1])
  t.reset()
  same('tune: "Start over" takes all', [t.lines(), kept()], [[], []])
  fs.writeFileSync(path.join(dir, 'tuned.json'), '{"rows":[{"at":')
  same('tune: what was forgotten does not come back from a copy, not even when the file is torn', new Tuner(dir, host).lines(), [])
}

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  constructor(readonly s: AgentSession, private heard: (s: AgentSession, text: string) => void) { this.host = s.runtimeHost() }
  send(i: { text: string }): void { this.host.emit({ type: 'session', sessionId: 'demo' }); this.heard(this.s, i.text) }
  async interrupt(): Promise<void> { this.host.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void {}
}
async function through(c: Ctx): Promise<void> {
  const { same, check } = c
  const hub = new Hub({ dataDir: path.join(root, 'app'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine: true })
  const h = hub as Any
  try {
    hub.contextInDemo = true
    await hub.start()
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    hub.updateSettings({ smartTitles: false, handover: false })
    const heard = new Map<string, string>()
    hub.buildRuntime = (s: AgentSession) => new Fake(s, (at, text) => void heard.set(at.key, text))
    const work = path.join(root, 'work')
    fs.mkdirSync(work)
    const ask = async (text: string): Promise<{ chat: Chat; note: string; lines: string[] }> => {
      const chat = hub.createChat({ cwd: work, title: 'Made up' }), lead = h.lead(chat)
      const s = h.session(chat, lead)
      s.state.model = 'claude-opus-5-6'
      hub.send({ chatId: chat.id, to: lead.id, text })
      await c.until('the lead has it', () => heard.has(s.key), 20_000)
      return { chat, note: heard.get(s.key)!, lines: s.items.flatMap((i: Any) => (i.kind === 'notice' ? [i.text] : [])) }
    }
    const first = await ask(SPLIT), lead = h.lead(first.chat), s = h.session(first.chat, lead)
    check('tune: at first the app does as before', first.lines.some((l) => /side by side/.test(l)), first.lines.join(' | '))
    s.runtime.host.emit({ type: 'turn-end', status: 'done', resultText: 'All of it is done.', durationMs: 60_000, usage: USE })
    await c.until('the job is written down', () => h.tuner.d.rows.length === 1, 10_000)
    same('tune: a job through the whole app leaves one row', h.tuner.d.rows.map((r: TuneRow) => [r.kind, r.model, r.usual, r.way]), [['code', 'claude-opus-5-6', 'split', 'split']])
    for (let i = 0; i < 9; i++) h.tuner.d.rows.push(cleanRow({ at: Date.now() - (9 - i) * 1000, kind: 'code', model: 'claude-opus-5-6', usual: 'split', way: 'split', gain: 0.2, ...(i % 3 === 1 ? { held: true } : {}) }))
    const now = await ask(SPLIT)
    check('tune: what it learned decides the next one: one line, and the lead is not told to hand out', now.lines.some((l) => /^One at work, though the parts stand apart/.test(l)) && !now.lines.some((l) => /side by side/.test(l)) && !/hand out the independent|one angle each|at the same time, and the person was told so/i.test(now.note), `${now.lines.join(' | ')} ${now.note.slice(0, 500)}`)
    const named = await ask(`Use three agents, side by side. ${SPLIT}`)
    check('tune: the person who asks for several gets several', !named.lines.some((l) => /^One at work/.test(l)) && !h.tuner.open.has(named.chat.id), named.lines.join(' | '))
    await hub.resetLearning()
    same('tune: "Start over" in Settings takes it along', hub.tuner.lines(), [])
    for (const x of [first, now, named]) await hub.stop(x.chat.id)
  } finally {
    await hub.dispose()
  }
}
