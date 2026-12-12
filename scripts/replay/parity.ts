// Paired, single-turn prompt benchmark. Each arm sees the same task. No generated code
// is executed, and neither the expected results nor a previous answer enter the prompt.
import { isDeepStrictEqual } from 'node:util'
import { autoNote, jsonBriefing, jsonOnlyRequest, jsonPlan, leadBriefing, type BriefingContext } from '../../src/main/prompts'
import { taskProfile } from '../../src/shared/taskfit'
import type { Account } from '../../src/shared/types'

const release = { jobs: { win: { required: true }, arm: { required: false }, intel: { required: false }, audit: { required: false } }, publish: { needs: ['win'], draft: false, channels: ['stable'] } }
const expected = structuredClone(release)
expected.jobs.arm.required = expected.jobs.intel.required = expected.publish.draft = true
expected.publish.needs.push('arm', 'intel')

function patchWorks(answer: unknown): boolean {
  if (!Array.isArray(answer) || answer.length > 8) return false
  const copy = structuredClone(release)
  for (const op of answer) {
    if (!op || typeof op !== 'object') return false
    const { path, value } = op
    if (op.op === 'replace' && typeof value === 'boolean') {
      if (path === '/jobs/arm/required') copy.jobs.arm.required = value
      else if (path === '/jobs/intel/required') copy.jobs.intel.required = value
      else if (path === '/publish/draft') copy.publish.draft = value
      else return false
    } else if (op.op === 'replace' && path === '/publish/needs' && Array.isArray(value)) copy.publish.needs = [...value]
    else if (op.op === 'add' && path === '/publish/needs/-' && typeof value === 'string') copy.publish.needs.push(value)
    else return false
  }
  return isDeepStrictEqual(copy, expected)
}

export const tasks = [
  {
    id: 'release',
    text: 'Fix a release bug in this JSON configuration. Require arm and intel as well as win, set publish.needs to win, arm, intel in that order and stage a draft. Preserve everything else. Return a JSON Patch array using only replace on the changed fields or add with /- for array appends. Config: ' + JSON.stringify(release),
    check: patchWorks,
  },
  {
    id: 'proof',
    text: 'Debug a false green test report. For each independent trace, classify the final evidence as pass, fail, unknown or stale. Nonzero or explicit failures beat exit zero. Piped exit zero needs an explicit positive test count. A later passing retry replaces its own failure only. Code edits invalidate earlier passes, documentation edits do not. Return the ordered array of strings. Traces: (1) unit exit 1, e2e exit 0. (2) unit exit 1, unit exit 0, edit README.md. (3) test | tail exit 0 "finished". (4) test exit 0 "38 passed, 2 failed". (5) build exit 0, edit src/app.ts. (6) test | tail exit 0 "38 passed, 0 failed".',
    check: (x: unknown) => isDeepStrictEqual(x, ['fail', 'pass', 'unknown', 'fail', 'stale', 'pass']),
  },
  {
    id: 'conversion',
    text: 'Calculate conversion by signup channel. Count distinct users on their first signup, even if they never pay. Only a payment strictly after that signup and at most seven days later counts. Return an object mapping each signup channel to [converted, signups, percent rounded to two decimals]. Rows (user, signup channel or pay, day), unsorted: 1 pay 9, 3 pay 3, 2 web 1, 1 ads 2, 3 web 3, 4 web 3, 1 web 5, 2 pay 9, 4 pay 6, 4 pay 7, 5 store 2, 6 web 4, 6 pay 4, 7 ads 3, 8 web 9, 9 web 3, 9 pay 10.',
    check: (x: unknown) => isDeepStrictEqual(x, { ads: [1, 2, 50], web: [2, 6, 33.33], store: [0, 1, 0] }),
  },
  {
    id: 'timeline',
    text: 'Reconstruct this incident. A build starts at 09:55 UTC. Step A takes 7 minutes. Then B (11 minutes) and C (5 minutes) start together. C fails and waits 4 minutes before a 6 minute retry. D takes 3 minutes after both B and C succeed. Ignore other delays. Return [end time as HH:MM, elapsed minutes, minutes saved if the first C succeeds in 5 minutes].',
    check: (x: unknown) => isDeepStrictEqual(x, ['10:20', 25, 4]),
  },
  {
    id: 'inventory',
    text: 'A store opened with 180 units including 24 reserved. It shipped 18 of the reserved units, then sold 40 unreserved units, received 16 sellable returns and released half of the remaining reservations. A new order then reserved 11 more. Return [physical stock, reserved, immediately available].',
    check: (x: unknown) => isDeepStrictEqual(x, [138, 14, 124]),
  },
]

// Opt in by id. Keep the original five cases and historical reports comparable.
export const arithmetic = [
  {
    id: 'studio',
    text: 'A studio takes 12 minutes to prepare. Then audio and video run in parallel. Audio takes 26 minutes. Video takes 8 minutes to render and 11 more to upload. Packaging takes 7 minutes once both finish. Return [total elapsed minutes, minutes saved if rendering takes only 3 minutes].',
    check: (x: unknown) => isDeepStrictEqual(x, [12 + Math.max(26, 8 + 11) + 7, Math.max(26, 8 + 11) - Math.max(26, 3 + 11)]),
  },
  {
    id: 'depot',
    text: 'Two vans leave a depot together at 23:42. The first drives 13 minutes, waits 6 and drives another 9. The second drives 20 minutes. Unloading starts after both arrive and lasts 4 minutes. Return [finish time as 24-hour HH:MM, elapsed minutes, elapsed minutes if the first van skips its wait].',
    check: (x: unknown) => isDeepStrictEqual(x, ['00:14', Math.max(13 + 6 + 9, 20) + 4, Math.max(13 + 9, 20) + 4]),
  },
  {
    id: 'seats',
    text: 'A theatre has 120 unsold seats, including 30 held for groups. A group buys 12 of its held seats. The theatre releases 9 holds, sells 17 unheld seats and places 8 new holds. Return [unsold seats, held seats, seats available to anyone].',
    check: (x: unknown) => isDeepStrictEqual(x, [120 - 12 - 17, 30 - 12 - 9 + 8, 90 + 9 - 17 - 8]),
  },
  {
    id: 'credits',
    text: 'Of a 640 credit balance, 80 are held. A 50 credit payment settles out of those holds, a refund adds 25 free credits, 10 remaining held credits are unlocked, then 60 free credits are put on hold. Return an object with keys total, held and available.',
    check: (x: unknown) => isDeepStrictEqual(x, { total: 640 - 50 + 25, held: 80 - 50 - 10 + 60, available: 560 + 25 + 10 - 60 }),
  },
  {
    id: 'returns',
    text: 'Find the repeat rate. Count distinct buyers with a second order strictly after and within 3 days of their first order, inclusive of day 3. Orders by buyer and day: A 6, B 4, A 3, C 1, C 5, D 8, B 4, D 9, D 10, E 6. Return [repeat buyers, distinct buyers, percent as a number].',
    check: (x: unknown) => isDeepStrictEqual(x, [2, 5, 40]),
  },
  {
    id: 'delivery',
    text: 'Compute on-time rate from these parcel events in hours. Each distinct parcel counts once. Delivery must be after the first pickup and strictly before 12 hours have passed. Events: A delivered 22, B pickup 6, C pickup 5, D pickup 8, A pickup 10, C delivered 16, A pickup 15, D delivered 8, D delivered 19. Return an object with keys onTime, parcels and percent as numbers.',
    check: (x: unknown) => isDeepStrictEqual(x, { onTime: 2, parcels: 4, percent: 50 }),
  },
]
export const allTasks = [...tasks, ...arithmetic]

export function promptFor(id: string, provider: 'chatgpt' | 'claude', auto: boolean, adaptive = false) {
  const task = allTasks.find(t => t.id === id)
  if (!task) throw new Error('Unknown parity task')
  const user = task.text + ' Use only the supplied input. No tools. Return only valid JSON, without markdown or explanation.'
  const self = { id: 'ada', name: 'Ada', provider, enabled: true, configDir: null } as Account
  const context: BriefingContext = {
    self, lead: self, teammates: [], depth: 0, spawn: 0, smart: true, cwd: '/work/northwind',
    hasTools: false, hands: { browser: false, computer: false }, memory: null, vault: null,
    menus: { claude: '', chatgpt: '' }, context: 'turn',
  }
  const compact = auto && jsonOnlyRequest(user)
  const briefing = compact ? jsonBriefing(context) : auto ? leadBriefing(context) : ''
  // Match the native control to the effort Auto chose, including when native runs first.
  const luna = adaptive && provider === 'chatgpt' ? { value: 'gpt-6-luna', label: 'Luna', defaultEffort: 'medium', efforts: ['medium', 'high'] } : undefined
  const plan = jsonPlan(user, luna)
  const prefix = compact ? plan.hint : auto ? autoNote(taskProfile(user), { team: false, spawn: false }).note : ''
  return {
    effort: plan.run?.effort ?? 'medium' as const,
    system: provider === 'claude' ? briefing : '',
    text: (briefing && provider === 'chatgpt' ? '<team-briefing>\n' + briefing + '\n</team-briefing>\n\n' : '') + prefix + user,
  }
}

export function score(id: string, answer: string): boolean {
  const task = allTasks.find(t => t.id === id)
  if (!task) throw new Error('Unknown parity task')
  try { return task.check(JSON.parse(answer)) } catch { return false }
}

interface Sample {
  effort?: 'medium' | 'high'
  id: string
  provider: string
  model: string
  auto: boolean
  ms: number
  tokens: number
  output: number
  chars: number
  pass: boolean
}

/** Missing or duplicate attempts invalidate a comparison. Only compare within a model. */
export function parityReport(lines: string, ids = tasks.map(t => t.id)): string {
  const rows: Sample[] = lines.trim().split(/\r?\n/).map(s => JSON.parse(s))
  const models = new Map([['gpt-6-luna', 'chatgpt'], ['sonnet', 'claude'], ['gpt-6.3-astra', 'chatgpt'], ['opus', 'claude']])
  const seen = new Set<string>()
  const efforts = new Map<string, string>()
  const present = new Set<string>()
  for (const r of rows) {
    const key = [r.model, r.id, r.auto].join('/')
    if (!models.has(r.model) || r.provider !== models.get(r.model) || !ids.includes(r.id) ||
      typeof r.auto !== 'boolean' || typeof r.pass !== 'boolean' ||
      ![r.ms, r.tokens, r.output, r.chars].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('Invalid result ' + key)
    if (seen.has(key)) throw new Error('Duplicate result ' + key)
    const pair = r.model + '/' + r.id
    const effort = r.effort === undefined ? 'medium' : r.effort
    if (!['medium', 'high'].includes(effort) || (efforts.has(pair) && efforts.get(pair) !== effort)) throw new Error('Invalid or mismatched effort ' + key)
    efforts.set(pair, effort)
    seen.add(key)
    present.add(r.model)
  }
  for (const [a, b] of [['gpt-6-luna', 'sonnet'], ['gpt-6.3-astra', 'opus']]) {
    if (present.has(a) !== present.has(b)) throw new Error('Missing provider')
  }
  const report = ['Single-turn prompt comparison. Counts include cached input. No agent teams or app startup.']
  for (const model of present) for (const auto of [false, true]) {
    const part = rows.filter(r => r.model === model && r.auto === auto)
    if (part.length !== ids.length) throw new Error('Incomplete comparison for ' + model)
    const times = part.map(r => r.ms).sort((a, b) => a - b)
    const median = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2
    const failed = part.filter(r => !r.pass).map(r => r.id)
    report.push([model, auto ? 'Auto' : 'Native', (part.length - failed.length) + '/' + part.length,
      part.filter(r => r.effort === 'high').length + ' high effort',
      'median ' + median + ' ms', part.reduce((s, r) => s + r.tokens, 0) + ' input tokens',
      part.reduce((s, r) => s + r.output, 0) + ' output tokens', failed.length ? 'missed ' + failed.join(', ') : ''].filter(Boolean).join(' | '))
  }
  for (const model of present) {
    const delta = rows.filter(r => r.model === model).reduce((sum, r) => sum + (r.auto ? r.tokens : -r.tokens), 0)
    report.push(model + ' | Auto minus Native | ' + (delta >= 0 ? '+' : '') + delta + ' input tokens across ' + ids.length + (ids.length === 1 ? ' task' : ' tasks'))
  }
  return report.join('\n')
}
