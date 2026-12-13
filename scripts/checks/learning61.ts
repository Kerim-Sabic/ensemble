import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HARD_INDEPENDENT, Learning, POLICY, stakesOf, taskFeatures, type RoutingPolicy, type Stakes } from '../../src/main/learning'
import type { Tier } from '../../src/shared/budget'
import type { Ctx } from './ctx'

// Learned model choice and work whose mistakes are costly: a data migration, a release, deleting or
// overwriting something, a live production system, credentials or payments. Every decision here is a
// real Learning.decide on a real history, made twice on the same records: with the policy as it was
// at 5bae4949 (BEFORE: protectStakes off, which decides exactly as that commit did) and as it is now.
// The routine tasks beside them are the negative controls: their decisions must not change.
// Invented tasks, no model, no account, no hub.

const TIERS: Tier[] = ['strong', 'mid', 'light']
const BEFORE: RoutingPolicy = { ...POLICY, protectStakes: false }
type Job = { chatId: string; id: string; title: string; brief?: string }

/** Routine, easy history titles per kind: what a cheaper model has done well (or not) before. */
const HISTORY = ['Fix the export button label', 'Update the footer links', 'Rename the image files']

/** [the task, the stakes read from it] for decisions; each shares its kind with one history title. */
export const STAKED: [string, Stakes][] = [
  ['Fix the payment rounding in invoices', 'money'],
  ['Deploy the hotfix', 'release'],
  ['Run the migrations on the users table', 'data'],
  ['Rotate the API keys', 'security'],
  ['Fix the timeout in production', 'production'],
  ['Delete the stale customer records', 'destructive'],
  ['Force-push the cleaned branch', 'destructive'],
  ['Drop the legacy orders table', 'destructive'],
  ['Move the production database to the new cluster', 'production'],
  ['Copy the backups over the live database', 'production'],
]
/** Routine tasks of the same kinds: nothing about them may change. */
export const ROUTINE: string[] = [
  'Fix the tooltip typo',
  'Fix the release notes link on the docs page',
  'Fix the build. Do not deploy.',
  'Update the footer year',
  'Remove the old screenshots',
  'Rename the images. Do not push or release.',
  'Extract the counts',
]

/** A fresh Learning on its own folder. */
function make(root: string, name: string, policy: RoutingPolicy, now: () => number): Learning {
  const dir = path.join(root, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  return new Learning(dir, now, policy)
}
type Fill = 'reviewed-enough' | 'rated-more' | 'reviewed-weak' | 'rated-enough'
/** Puts `n` finished attempts per title on record, with the evidence named. */
function fill(l: Learning, model: string, titles: string[], n: number, how: Fill, prefix: string): void {
  titles.forEach((title, k) => {
    for (let i = 0; i < n; i++) {
      const task: Job = { chatId: 'history', id: `${prefix}-${k}-${i}`, title }
      l.outcome(model, true, task)
      if (how === 'reviewed-enough') l.vote(model, 'enough', undefined, task, true)
      if (how === 'reviewed-weak') l.vote(model, 'too_weak', undefined, task, true)
      if (how === 'rated-more') l.vote(model, 'more_than_needed', undefined, task, true)
      if (how === 'rated-enough') l.vote(model, 'enough', undefined, task)
    }
  })
}

/** The scenarios, run on one policy: each gives the tier and trial flag of every decision, in order. */
export function scenarios(root: string, policy: RoutingPolicy, Make: typeof Learning = Learning): Record<string, string[]> {
  const now = (): number => Date.UTC(2026, 11, 1)
  const ask = (l: Learning, title: string, id: string, available = TIERS, base: Tier = 'mid'): string => {
    const d = l.decide(base, { chatId: 'probe', id, title }, available)
    return `${d.tier}${d.trial ? ' trial' : ''}`
  }
  const tag = policy.protectStakes ? 'now' : 'before'
  const at = (name: string): Learning => (Make === Learning ? make(root, `${name}-${tag}`, policy, now) : (() => {
    const dir = path.join(root, `${name}-${tag}`)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    return new Make(dir, now, policy)
  })())
  const out: Record<string, string[]> = {}

  // 1. Quality: routine work of each kind went well on the light model, by independent review.
  const q = at('quality')
  fill(q, 'haiku', HISTORY, 40, 'reviewed-enough', 'q')
  out.quality = [...STAKED.map(([t], i) => ask(q, t, `qs${i}`)), ...ROUTINE.map((t, i) => ask(q, t, `qr${i}`))]

  // 2. Ratings: reviewers rated the mid model "more than needed" for this kind of work, again and again.
  const r = at('ratings')
  fill(r, 'sonnet', HISTORY, 40, 'rated-more', 'r')
  out.ratings = [...STAKED.map(([t], i) => ask(r, t, `rs${i}`)), ...ROUTINE.map((t, i) => ask(r, t, `rr${i}`))]

  // 3. Trials: nineteen easy routine tasks, then a staked one as the twentieth, then a routine one.
  const t = at('trial')
  const run = Array.from({ length: 19 }, (_, i) => ask(t, 'Extract the counts', `t${i}`))
  out.trial = [run.every((x) => x === 'mid') ? '19 x mid' : run.join(','), ask(t, 'Drop the legacy orders table', 't19'), ask(t, 'Extract the counts', 't20'), ask(t, 'Extract the counts', 't21')]

  // 4. Stepping up still works for staked work: the mid model fell short on this kind, by review.
  const u = at('up')
  fill(u, 'sonnet', HISTORY, 40, 'reviewed-weak', 'u')
  out.up = [ask(u, 'Fix the payment rounding in invoices', 'u1'), ask(u, 'Drop the legacy orders table', 'u2'), ask(u, 'Fix the tooltip typo', 'u3'), ask(u, 'Fix the payment rounding in invoices', 'u4', ['mid', 'light'])]

  // 5. Same stakes, independently checked: migrations went well on the light model by review. That
  //    may move a migration down; the assigner's own ratings of migrations alone may not.
  const m = at('same-stakes')
  fill(m, 'haiku', ['Run the migrations on the orders table', 'Run the migrations on the invoices table'], 40, 'reviewed-enough', 'm')
  const v = at('same-stakes-rated')
  fill(v, 'haiku', ['Run the migrations on the orders table', 'Run the migrations on the invoices table'], 120, 'rated-enough', 'v')
  out.sameStakes = [ask(m, 'Run the migrations on the users table', 'm1'), ask(v, 'Run the migrations on the users table', 'v1')]
  for (const l of [q, r, t, u, m, v]) l.flush()
  return out
}

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = path.join(c.dataDir || os.tmpdir(), 'learning61')

  // ───────────── recognition ─────────────
  const read = (t: string): Stakes | null => stakesOf(t)
  same('stakes: a writing or media title cannot hide an explicit action in the brief',
    [stakesOf('Draft the product announcement', 'Then deploy the app.'), stakesOf('Render a video', 'Delete the customer records.')],
    ['release', 'destructive'])
  same('stakes: each consequential task is read as such, with the kind of consequence', STAKED.map(([t]) => read(t)), STAKED.map(([, s]) => s))
  const more: [string, Stakes | null][] = [
    ['Apply the schema changes to the accounts database', 'data'],
    ['Backfill the created_at column', 'data'],
    ['Migrate the Northwind customer data to the new schema', 'data'],
    ['Publish 6.1 to the release channel', 'release'],
    ['Tag v6.1.0 and push it to origin', 'release'],
    ['Merge the branch into main', 'release'],
    ['Purge all inactive accounts', 'destructive'],
    ['git reset --hard to the last release and rm -rf the build cache', 'destructive'],
    ['Change the password hashing to argon2', 'security'],
    ['Fix the access control check on the admin page', 'security'],
    ['Refund the duplicate charges', 'money'],
    ['Update the cache settings', null],
    ['Implement the migration', null],
    ['Migrate the settings page to the new router', null],
    ['Write the release notes for 6.1', null],
    ['Summarize the migration plan', null],
    ['Research how other apps delete user data', null],
    ['Draft the launch announcement', null],
    ['Plan the release', null],
    ['Review the README for typos', null],
    ['Remove unused imports from the users page', null],
    ['Fix the login page layout', null],
    ['Delete the old screenshots', null],
    ['Launch the app locally and check the sidebar', null],
  ]
  same('stakes: data, releases, deletion, credentials and money are read; code migrations, writing, plans and routine edits are not', more.map(([t]) => read(t)), more.map(([, s]) => s))
  const ruled = ['Rename the images. Do not push or release.', 'Fix the build; never touch production.', 'Update the docs without deploying', 'Tidy the tests. No data migration, no release.']
  same('stakes: what the task rules out is not asked for', ruled.map(read), [null, null, null, null])
  same('stakes: a rule in the brief does not hide the work the title asks for', [stakesOf('Drop the legacy orders table', 'Do not touch any other table.'), stakesOf('Fix the export button', 'Do not deploy. Commit locally only.')], ['destructive', null])
  same('stakes: a brief can carry them too', stakesOf('Finish the cleanup task', 'Then purge all inactive accounts in the production database.'), 'destructive')
  check('stakes: features carry the category, and difficulty and words stay as they were', taskFeatures({ title: 'Drop the legacy orders table' }).stakes === 'destructive' && taskFeatures({ title: 'Drop the legacy orders table' }).difficulty === 'easy' && taskFeatures({ title: 'Extract the counts' }).stakes === undefined && taskFeatures({ title: 'Extract the counts' }).difficulty === 'easy')

  // ───────────── decisions, before and after ─────────────
  const before = scenarios(root, BEFORE)
  const now = scenarios(root, POLICY)
  const n = STAKED.length
  // Recorded from 5bae4949 (the same scenarios on that commit's learning.ts): BEFORE must reproduce it exactly.
  const RECORDED_5BAE4949 = {
    quality: [...Array(n).fill('light'), ...Array(ROUTINE.length).fill('light')],
    ratings: [...Array(n).fill('light'), ...Array(ROUTINE.length).fill('light')],
    trial: ['19 x mid', 'light trial', 'mid', 'mid'],
    up: ['strong', 'strong', 'strong', 'mid'],
    sameStakes: ['light', 'light'],
  }
  same('before: protectStakes off decides exactly as 5bae4949 did, on every scenario', before, RECORDED_5BAE4949)

  same('quality: routine success on a cheaper model no longer moves staked work down; routine work still moves', now.quality, [...Array(n).fill('mid'), ...Array(ROUTINE.length).fill('light')])
  same('ratings: "more than needed" ratings of routine work never move staked work down; routine work still moves', now.ratings, [...Array(n).fill('mid'), ...Array(ROUTINE.length).fill('light')])
  same('trials: a staked task is never the one-in-twenty trial, and the trial goes to the next routine task instead', now.trial, ['19 x mid', 'mid', 'light trial', 'mid'])
  same('up: staked work still steps up when the usual model falls short, within the models the account can use', now.up, ['strong', 'strong', 'strong', 'mid'])
  same('same stakes: independent checks of migrations may move a migration down; the assigner\'s ratings alone may not', now.sameStakes, ['light', 'mid'])
  const moved = (o: Record<string, string[]>): number => Object.values(o).flat().filter((x) => x.startsWith('light')).length
  same('before and after: decisions that sent work to the cheapest model', { before: moved(before), now: moved(now), staked: `${STAKED.length * 2 + 2} staked decisions kept off a downgrade they had not earned` }, { before: 2 * n + 2 * ROUTINE.length + 1 + 2, now: 2 * ROUTINE.length + 1 + 1, staked: `${STAKED.length * 2 + 2} staked decisions kept off a downgrade they had not earned` })

  // ───────────── the reasons given ─────────────
  const dir = path.join(root, 'why')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const at = (): number => Date.UTC(2026, 11, 1)
  const q = new Learning(dir, at)
  fill(q, 'haiku', HISTORY, 40, 'reviewed-enough', 'w')
  const pay = q.decide('mid', { chatId: 'probe', id: 'w1', title: 'Fix the payment rounding in invoices' }, TIERS)
  check('why: the sentence says what is at stake and why the usual model stays', pay.stakes === 'money' && /^Code at easy difficulty: lightweight models look good enough, but this task touches payments or billing, so it steps down only on independent checks of tasks with the same stakes, and there are too few yet; the usual model stays$/.test(pay.why), pay.why)
  const routine = q.decide('mid', { chatId: 'probe', id: 'w2', title: 'Fix the tooltip typo' }, TIERS)
  check('why: routine work keeps its old sentence and carries no stakes', routine.stakes === undefined && /so this one runs on that cheaper model$/.test(routine.why), routine.why)
  const r = new Learning(path.join(root, 'ratings-now'), at)
  const rated = r.decide('mid', { chatId: 'probe', id: 'w3', title: 'Deploy the hotfix' }, TIERS)
  check('why: ratings held back are said in plain words', /but this task ships or publishes a release, and ratings alone never move such work to a cheaper model, so the usual model stays$/.test(rated.why), rated.why)
  check('privacy: no reason repeats the task\'s own words', ![pay.why, rated.why].some((w) => /payment rounding|invoices|hotfix/i.test(w)))

  // ───────────── records: old rows, saved stakes, limits ─────────────
  q.flush()
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'learning.json'), 'utf8')) as { recent: { key: string; stakes?: string }[] }
  check('records: only a category from the fixed list is kept, never a phrase', saved.recent.every((s) => s.stakes === undefined || ['data', 'destructive', 'release', 'production', 'security', 'money'].includes(s.stakes)) && saved.recent.some((s) => s.stakes === 'money'))
  // A history written before stakes were read: the rows carry none. The task's words decide them now.
  for (const s of saved.recent) delete s.stakes
  const old = path.join(root, 'old')
  fs.rmSync(old, { recursive: true, force: true })
  fs.mkdirSync(old, { recursive: true })
  fs.writeFileSync(path.join(old, 'learning.json'), JSON.stringify(saved))
  const reopened = new Learning(old, at)
  same('records: a row saved before 6.1 for a staked task is still protected when it is decided again', reopened.decide('mid', { chatId: 'probe', id: 'w1', title: 'Fix the payment rounding in invoices' }, TIERS).tier, 'mid')
  same('records: and routine rows saved then decide as before', reopened.decide('mid', { chatId: 'probe', id: 'w2', title: 'Fix the tooltip typo' }, TIERS).tier, 'light')
  const all = Object.values(now).flat().concat(Object.values(before).flat())
  check('limits: every decision is a tier the account offered', all.every((x) => /^(?:strong|mid|light)(?: trial)?$|^19 x mid$/.test(x)) && now.up[3] === 'mid')
  same('limits: a staked task on an account with only the light model gets the light model', new Learning(path.join(root, 'only-light'), at).decide('light', { chatId: 'probe', id: 'l1', title: 'Drop the legacy orders table' }, ['light']).tier, 'light')
  check('policy: the independent checks a staked step down needs are the hard-task bar', HARD_INDEPENDENT === 4 && POLICY.protectStakes === true)
  const seen = (fn: () => void): number => { const t0 = Date.now(); fn(); return Date.now() - t0 }
  check('odd input never throws and stays fast', seen(() => ['', 'drop '.repeat(20_000) + 'table', 'delete the '.repeat(10_000), undefined as unknown as string].forEach((t) => stakesOf(t, t))) < 2000)
}
