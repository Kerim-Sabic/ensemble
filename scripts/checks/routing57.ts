import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { COST_MIN, HARD_INDEPENDENT, LEGACY_POLICY, Learning, POLICY, type RoutingPolicy } from '../../src/main/learning'
import type { Tier } from '../../src/shared/budget'
import type { Evidence } from '../../src/shared/trace'
import type { Ctx } from './ctx'

// Routing by verified outcomes and what the work really used. A controlled benchmark: the routing of
// 5.6 (LEGACY_POLICY) and the routing now (POLICY) each route the same simulated tasks, in a world
// whose true failure rates and costs are fixed and whose every random draw is shared, so a difference
// between the two is the policy and nothing else. Invented tasks, no model, no account, no hub.

/** A small seeded random source, so every run is the same. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type T3 = 'light' | 'mid' | 'strong'
const ORDER: T3[] = ['light', 'mid', 'strong']
const MODEL: Record<T3, string> = { light: 'haiku', mid: 'sonnet', strong: 'opus' }
const TIERS: Tier[] = ['strong', 'mid', 'light']
const HOUR = 3_600_000

export interface World {
  title: string
  brief?: string
  n: number
  /** The true share of attempts that fail at the work, and of finished ones that are not good enough. */
  fail: Record<T3, number>
  weak: Record<T3, number>
  /** What an attempt really costs, in dollars (drawn within a fifth either way). */
  cost: Record<T3, number>
  /** How often finished work is reviewed by someone independent, and how often that reviewer sees a weak result for what it is. */
  reviewed: number
  sees?: number
  /** How often the work's own test run is on record, and (per tier) how often whoever handed the task out rates it "more than needed". */
  runs?: number
  over?: Partial<Record<T3, number>>
  /** One task in this many was put on the light model by hand. Routing has no say in those; their outcomes are on record like any other, and they are not counted in the result. */
  byHand?: number
}

export interface Result {
  /** Where each routed task was sent first. */
  picks: T3[]
  /** Routed tasks whose first attempt was good: not failed, not weak. */
  right: number
  /** Allowance the routed tasks used in all, every redo of a miss included. */
  spent: number
}

/** What routing is asked for here, so the code as it was before can be run on the same tasks. */
type Router = Pick<Learning, 'decide' | 'outcome' | 'vote' | 'proveFrom' | 'flush'>
export type Maker = new (dir: string, now: () => number, policy: RoutingPolicy) => Router

const proof = (pass: boolean): Evidence =>
  ({ from: 0, to: 1, changed: [], ran: [], runs: [{ what: 'tests', state: pass ? 'passed' : 'failed' }], passed: pass ? [{ what: 'tests', ts: 1 }] : [], uncertain: [], reviewed: [] }) as unknown as Evidence

/**
 * Routes every task of a world with one policy. The draws depend on the seed and the task alone,
 * never on the policy: a task has the same luck on a tier whichever policy sends it there. A miss is
 * done again one tier up until it is right or the strong model has had it, and every attempt is on
 * record with the task's running cost, as the app records them.
 */
export function route(dir: string, policy: RoutingPolicy, w: World, seed: number, name: string, Make: Maker = Learning): Result {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  let now = Date.UTC(2026, 1, 1)
  const learn = new Make(dir, () => now, policy)
  const rnd = random(seed)
  const out: Result = { picks: [], right: 0, spent: 0 }
  for (let i = 0; i < w.n; i++) {
    const u = Array.from({ length: 13 }, () => rnd())
    const task = { chatId: `bench-${name}`, id: `t${i}`, title: w.title, brief: w.brief }
    const byHand = !!w.byHand && i % w.byHand === w.byHand - 1
    let tier: T3 = byHand ? 'light' : (learn.decide('mid', task, TIERS).tier as T3)
    if (!byHand) out.picks.push(tier)
    let total = 0
    for (let first = true; ; first = false) {
      const k = ORDER.indexOf(tier)
      const failed = u[k] < w.fail[tier]
      const weak = !failed && u[3 + k] < w.weak[tier]
      const cost = w.cost[tier] * (0.8 + 0.4 * u[6 + k])
      const started = now
      total += cost
      now += 20 * 60_000
      learn.outcome(MODEL[tier], !failed, { ...task, usage: { usd: total }, startedAt: started })
      if (!failed) {
        if (u[9] < (w.runs ?? 0)) learn.proveFrom(MODEL[tier], task, proof(!weak))
        if (u[10] < w.reviewed) learn.vote(MODEL[tier], weak && u[11] < (w.sees ?? 1) ? 'too_weak' : 'enough', undefined, task, true)
        if (!weak && u[12] < (w.over?.[tier] ?? 0)) learn.vote(MODEL[tier], 'more_than_needed', undefined, task, false)
      }
      if (!byHand) {
        out.spent += cost
        if (first && !failed && !weak) out.right++
      }
      if ((!failed && !weak) || tier === 'strong') break
      tier = tier === 'light' ? 'mid' : 'strong'
    }
    now += HOUR
  }
  learn.flush()
  return out
}

/**
 * The simulation scripts/checks/routing.ts has run since 5.4, draw for draw (same seeds, same order,
 * the clock standing still), with one thing added: every attempt carries a cost, cheaper tiers costing less.
 */
export function replay(dir: string, policy: RoutingPolicy, bucket: 'easy' | 'hard', Make: Maker = Learning): T3[] {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const now = Date.UTC(2026, 1, 1)
  const learn = new Make(dir, () => now, policy)
  const t = {
    easy: { fail: { light: 0.02, mid: 0.01, strong: 0.01 }, weak: { light: 0.03, mid: 0.01, strong: 0.01 }, cost: { light: 0.08, mid: 0.25, strong: 0.6 }, reviewed: 0.9, n: 1200 },
    hard: { fail: { light: 0.5, mid: 0.35, strong: 0.03 }, weak: { light: 0.6, mid: 0.4, strong: 0.05 }, cost: { light: 0.2, mid: 0.5, strong: 1 }, reviewed: 0.6, n: 300 },
  }[bucket]
  const rnd = random(bucket === 'easy' ? 7 : 11)
  const picks: T3[] = []
  for (let i = 0; i < t.n; i++) {
    const task = { chatId: `sim-${bucket}`, id: `t${i}`, title: bucket === 'easy' ? 'Extract the counts' : 'Implement a concurrent architecture migration' }
    const tier = learn.decide('mid', task, TIERS).tier as T3
    picks.push(tier)
    const failed = rnd() < t.fail[tier]
    learn.outcome(MODEL[tier], !failed, { ...task, usage: { usd: t.cost[tier] }, startedAt: now - 60_000 })
    if (!failed && rnd() < t.reviewed) learn.vote(MODEL[tier], rnd() < t.weak[tier] ? 'too_weak' : 'enough', undefined, task, true)
  }
  learn.flush()
  return picks
}

const CODE = { title: 'Fix the cart total', brief: 'In cart.ts and totals.ts' }
const HARD = { title: 'Implement a concurrent architecture migration' }

/** The worlds of the benchmark. Each is made up; the rates and costs are what is true in it, which routing can only learn from outcomes. */
export const WORLDS = {
  // The light model does this work well enough to pass the line (about 1 task in 8 falls short), but an attempt on it
  // uses nearly what the usual model does. With its misses done again, a finished task costs a little more there ($0.271 against $0.263 on average).
  same: { ...CODE, n: 600, byHand: 3, fail: { light: 0.04, mid: 0.01, strong: 0.01 }, weak: { light: 0.08, mid: 0.01, strong: 0.01 }, cost: { light: 0.24, mid: 0.25, strong: 0.6 }, reviewed: 0.9 },
  // The usual model misses about a quarter of these: too few to count as poor, too many to count as good.
  // Each miss is done again on the strong model, which costs little more an attempt than the usual one.
  grey: { ...CODE, n: 600, fail: { light: 0.3, mid: 0.1, strong: 0.02 }, weak: { light: 0.4, mid: 0.19, strong: 0.03 }, cost: { light: 0.3, mid: 0.55, strong: 0.6 }, reviewed: 0.9 },
  // The same misses, but the strong model costs two thirds more an attempt: stepping up would cost more in all.
  dear: { ...CODE, n: 300, fail: { light: 0.3, mid: 0.1, strong: 0.02 }, weak: { light: 0.4, mid: 0.19, strong: 0.03 }, cost: { light: 0.3, mid: 0.55, strong: 0.92 }, reviewed: 0.9 },
  // On the light model the work's own test run fails six times in ten; the reviewer waves nine in ten of those through.
  lenient: { ...CODE, n: 600, byHand: 3, fail: { light: 0.02, mid: 0.01, strong: 0.01 }, weak: { light: 0.6, mid: 0.02, strong: 0.01 }, cost: { light: 0.1, mid: 0.25, strong: 0.6 }, reviewed: 0.9, sees: 0.1, runs: 1 },
  // Hard tasks nobody independent looks at much, which whoever hands them out keeps rating "more than needed". The light model misses over half of them.
  hard: { ...HARD, n: 400, fail: { light: 0.25, mid: 0.03, strong: 0.02 }, weak: { light: 0.4, mid: 0.05, strong: 0.03 }, cost: { light: 0.2, mid: 0.5, strong: 1 }, reviewed: 0.1, over: { mid: 0.9 } },
} satisfies Record<string, World>

export const count = (r: Result, t: T3, from = 0): number => r.picks.slice(from).filter((x) => x === t).length
export const share = (r: Result): string => (r.right / r.picks.length).toFixed(3)
export const per = (r: Result): string => `$${(r.spent / r.picks.length).toFixed(3)}`

export default async function (c: Ctx): Promise<void> {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'routing57-'))
  const both = (name: keyof typeof WORLDS, seed: number): { old: Result; now: Result } => ({ old: route(path.join(base, `${name}-old`), LEGACY_POLICY, WORLDS[name], seed, name), now: route(path.join(base, `${name}-new`), POLICY, WORLDS[name], seed, name) })
  const line = (r: Result): string => `right first time ${share(r)}, ${per(r)} a task (light ${count(r, 'light')}, mid ${count(r, 'mid')}, strong ${count(r, 'strong')})`
  const say = (name: string, r: { old: Result; now: Result }): void => console.log(`  routing57 ${name}\n    before: ${line(r.old)}\n    now:    ${line(r.now)}`)

  try {
    // ───────────── 1. good enough, and no cheaper ─────────────
    const a = both('same', 21)
    const half = a.old.picks.length / 2
    say('a lighter model that passes the line and saves nothing', a)
    c.check('bench: before, work moved to the lighter model once it passed the line, though a finished task cost more there', count(a.old, 'light', half) >= half * 0.9, `${count(a.old, 'light', half)} of the last ${half}`)
    c.check('bench: now it stays on the usual model, because measured use says the step saves nothing', count(a.now, 'light') === 0, `${count(a.now, 'light')} sent to the lighter model`)
    c.check('bench: more of the work is right the first time, for about the same allowance (within 3%)', a.now.right > a.old.right * 1.03 && a.now.spent <= a.old.spent * 1.03, `${share(a.old)} to ${share(a.now)}; ${per(a.old)} to ${per(a.now)}`)

    // ───────────── 2. between the two lines ─────────────
    const b = both('grey', 22)
    say('misses that cost more than the step up', b)
    c.check('bench: before, the usual model kept work it missed a quarter of the time', count(b.old, 'mid') === WORLDS.grey.n)
    c.check('bench: now, once the misses done again are seen to cost more, the work moves to the stronger model and stays', count(b.now, 'strong', 300) === 300 && count(b.now, 'mid') >= COST_MIN, `strong for ${count(b.now, 'strong')} of ${WORLDS.grey.n}, first at task ${b.now.picks.indexOf('strong')}`)
    c.check('bench: more of it is right the first time, for less allowance in all', b.now.right > b.old.right * 1.1 && b.now.spent < b.old.spent * 0.95, `${share(b.old)} to ${share(b.now)}; ${per(b.old)} to ${per(b.now)}`)
    const d = both('dear', 22)
    say('the same misses, a strong model that costs two thirds more', d)
    c.check('bench: where the step up would cost more in all, it is not taken: every task goes where it went before', d.now.picks.join() === d.old.picks.join() && count(d.now, 'mid') === WORLDS.dear.n, `strong for ${count(d.now, 'strong')}`)

    // ───────────── 3. a reviewer who says yes, and tests that say no ─────────────
    const e = both('lenient', 23)
    say('a yes from the reviewer, a no from the tests', e)
    c.check("bench: before, the reviewer's yes hid the failing runs and the work moved to the lighter model", count(e.old, 'light', 200) >= 180, `${count(e.old, 'light', 200)} of the last 200`)
    c.check('bench: now both count, and the lighter model does not earn the work', count(e.now, 'light') === 0, `${count(e.now, 'light')} sent to the lighter model`)
    c.check('bench: far more is right the first time, for about the same allowance (within 3%)', e.now.right > e.old.right * 1.3 && e.now.spent <= e.old.spent * 1.03, `${share(e.old)} to ${share(e.now)}; ${per(e.old)} to ${per(e.now)}`)

    // ───────────── 4. hard tasks ─────────────
    const f = both('hard', 24)
    say('hard tasks rated "more than needed" by whoever hands them out', f)
    c.check('bench: before, those ratings sent hard tasks to a lighter model nothing was known about', count(f.old, 'light') >= 20, `${count(f.old, 'light')} of ${WORLDS.hard.n}`)
    c.check('bench: now no hard task steps down on ratings alone', count(f.now, 'light') === 0)
    c.check('bench: more hard tasks are right the first time, for a little more allowance (within 5%)', f.now.right > f.old.right * 1.1 && f.now.spent <= f.old.spent * 1.05, `${share(f.old)} to ${share(f.now)}; ${per(f.old)} to ${per(f.now)}`)

    // ───────────── 5. where nothing should change ─────────────
    // The simulation the routing checks have always run, with a cost on every attempt and cheaper tiers costing less.
    const easy = { old: replay(path.join(base, 'easy-old'), LEGACY_POLICY, 'easy'), now: replay(path.join(base, 'easy-new'), POLICY, 'easy') }
    c.check('unchanged: easy work a light model does well and cheaply still ends on it', easy.now.slice(-200).every((x) => x === 'light'), `first light for good at task ${easy.now.lastIndexOf('mid') + 1}`)
    c.same('unchanged: and every easy task goes where it went before', easy.now.join(''), easy.old.join(''))
    const tough = { old: replay(path.join(base, 'tough-old'), LEGACY_POLICY, 'hard'), now: replay(path.join(base, 'tough-new'), POLICY, 'hard') }
    c.check('unchanged: hard work only the strong model does well still ends on it', tough.now.slice(-200).every((x) => x === 'strong'), `first strong at task ${tough.now.indexOf('strong')}`)
    c.check('unchanged: and it gets there no later than before', tough.now.indexOf('strong') <= tough.old.indexOf('strong'), `${tough.old.indexOf('strong')} then ${tough.now.indexOf('strong')}`)

    // ───────────── hard tasks, exactly ─────────────
    const dir = path.join(base, 'unit')
    fs.mkdirSync(dir, { recursive: true })
    let now = Date.UTC(2026, 1, 1)
    let id = 0
    const hard = (): { chatId: string; id: string; title: string } => ({ chatId: 'unit', id: `h${++id}`, ...HARD })
    const job = (key: string): { chatId: string; id: string; title: string; brief: string } => ({ chatId: 'unit', id: key, ...CODE })
    const rated = (policy: RoutingPolicy, reviews: number): Tier => {
      const l = new Learning(path.join(dir, `rated-${id}`), () => now, policy)
      // A hundred and twenty hard tasks on the light model, each rated "enough" by whoever handed it out; some also reviewed by someone independent.
      for (let i = 0; i < 120; i++) {
        const t = hard()
        l.outcome('haiku', true, t)
        l.vote('haiku', 'enough', undefined, t, false)
        if (i < reviews) l.vote('haiku', 'enough', undefined, t, true)
      }
      return l.decide('mid', hard(), TIERS).tier
    }
    c.same('hard: before, "enough" ratings from the assigner alone (120 of them) stepped a hard task down', rated(LEGACY_POLICY, 0), 'light')
    c.same('hard: now they do not', rated(POLICY, 0), 'mid')
    c.same('hard: the step is not closed for good: with independent reviews of the lighter model on record it is taken', rated(POLICY, 30), 'light')
    c.check('hard: the independent evidence it asks for is small and stated', HARD_INDEPENDENT === 4)

    // ───────────── sparse, stale and missing evidence ─────────────
    const learn = new Learning(dir, () => now)
    // Sparse: five misses are not enough to move anything, with or without costs.
    for (let i = 0; i < 5; i++) {
      learn.outcome('sonnet', true, { ...job(`s${i}`), usage: { usd: 0.9 }, startedAt: now - 60_000 })
      learn.vote('sonnet', 'too_weak', undefined, job(`s${i}`), true)
    }
    c.same('sparse: five reviewed misses and five costs move nothing', learn.decide('mid', job('probe1'), TIERS).tier, 'mid')
    // No measured cost at all: decisions are what quality alone says.
    learn.reset()
    const chore = (key: string): { chatId: string; id: string; title: string } => ({ chatId: 'unit', id: key, title: 'Extract the counts' })
    for (let i = 0; i < 40; i++) {
      learn.outcome('haiku', true, chore(`n${i}`))
      learn.vote('haiku', 'enough', undefined, chore(`n${i}`), true)
    }
    c.same('no costs on record: a step down that quality supports is still taken', learn.decide('mid', chore('probe2'), TIERS).tier, 'light')
    // Too few costs to tell: four attempts with a cost on the usual model say nothing, however dear the lighter one looks.
    for (let i = 0; i < 40; i++) learn.outcome('haiku', true, { ...chore(`c${i}`), usage: { usd: 0.9 }, startedAt: now - 60_000 })
    for (let i = 0; i < COST_MIN - 1; i++) learn.outcome('sonnet', true, { ...chore(`d${i}`), usage: { usd: 0.1 }, startedAt: now - 60_000 })
    c.same(`sparse costs: ${COST_MIN - 1} measured attempts on the usual model are too few for cost to stop a step down`, learn.decide('mid', chore('probe3'), TIERS).tier, 'light')
    learn.outcome('sonnet', true, { ...chore('d-last'), usage: { usd: 0.1 }, startedAt: now - 60_000 })
    const kept = learn.decide('mid', chore('probe4'), TIERS)
    c.check(`sparse costs: with ${COST_MIN} it can, and the reason is given in plain words with both figures`, kept.tier === 'mid' && /measured use says a finished task costs about as much there \(\$0\.9\d against \$0\.1\d at API prices, misses redone\)/.test(kept.why), kept.why)
    // Stale: the same evidence a year and a half on has faded below what a move needs.
    now += 540 * 86_400_000
    c.same('stale: evidence from a year and a half ago no longer moves the model', learn.decide('mid', chore('probe5'), TIERS).tier, 'mid')

    // ───────────── what is measured, and what is kept ─────────────
    learn.reset()
    now = Date.UTC(2026, 5, 1)
    for (let i = 0; i < 6; i++) learn.outcome('sonnet', true, { ...job(`m${i}`), usage: { usd: 0.4, turns: 2 }, startedAt: now - 5 * 60_000 })
    // A task that failed on the light model and was done again on a stronger one carries both in its total: each is charged its own part.
    learn.outcome('haiku', false, { ...job('retry'), usage: { usd: 0.1 }, startedAt: now - 60_000 })
    learn.outcome('opus', true, { ...job('retry'), usage: { usd: 0.9 }, startedAt: now - 60_000 })
    learn.outcome('opus', true, job('bare'))
    learn.outcome('opus', true, { ...job('partial'), usage: { input: 500, usd: 0.9, unpriced: 1, turns: 2 } })
    // With no dollar figure from the provider, the tokens are priced at the model's list price.
    learn.outcome('claude-sonnet-4-5', true, { ...job('tokens'), usage: { input: 1_000_000, output: 0 } })
    learn.flush()
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'learning.json'), 'utf8')) as { recent: { key: string; attempts: Record<string, { cost?: number; ms?: number }> }[] }
    const at = (key: string): Record<string, { cost?: number; ms?: number }> => file.recent.find((r) => r.key === `unit/${key}`)!.attempts
    c.same('measured: a retried task charges each model its own part of the total', [at('retry').Haiku.cost, at('retry').Opus.cost], [0.1, 0.8])
    c.check('measured: a task with no usage has no cost, and none is guessed', at('bare').Opus.cost === undefined && at('bare').Opus.ms === undefined)
    c.check('measured: a partly priced task cannot look cheaper than it was', at('partial').Opus.cost === undefined)
    c.check('measured: tokens with no dollar figure are priced at the list price of the model that ran', (at('tokens').Sonnet.cost || 0) > 0, String(at('tokens').Sonnet.cost))
    const again = new Learning(dir, () => now)
    c.same('measured: cost and time survive a restart', again.measured().find((m) => m.family === 'Opus'), { family: 'Opus', n: 1, usd: null, minutes: null })
    c.check('measured: the line the lead reads says what a task took, only where enough were measured', /- Sonnet: finished 7 of 7 attempts; a task took about \$\d\.\d\d at API prices and 5 min \(7 measured\)/.test(again.summary()) && !/(Haiku|Opus)[^\n]*took about/.test(again.summary()), again.summary())
    c.check('kept: the file holds numbers about attempts, and no brief, usage record or path', !/"usage"|"brief"|"title"|totals\.ts|cart\.ts/.test(fs.readFileSync(path.join(dir, 'learning.json'), 'utf8')))
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}
