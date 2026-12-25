// What the 9.0 delivery rules change, on made-up work: the same jobs, tasks and lengths under the old and the new rules.
// No chat data, no model and no team: lengths are drawn from two measured figures (task runs: median 12 min, 90th
// percentile 46; replies of whoever waits: median 9 min, 90th percentile 120), everything else is assumed and named below.
//
//   node --experimental-strip-types scripts/nowait-sim.ts [jobs] [seed]

const JOBS = Number(process.argv[2]) || 4000
const SEED = Number(process.argv[3]) || 90

// ───────────── the rules, in minutes ─────────────

interface Rules {
  /** An idle lead with other tasks still out waits this long for them before it reads a finished report. */
  hold: number
  /** A finished report goes into the reply under way, at its next step. */
  joins: boolean
}
const OLD: Rules = { hold: 12, joins: false }
const NEW_CLAUDE: Rules = { hold: 0, joins: true }
/** A lead whose program cannot take words in while a step runs: they go in between two steps, and idle it gathers 20 seconds. */
const NEW_OTHER: Rules = { hold: 1 / 3, joins: true }

// ───────────── made-up jobs ─────────────

/** Repeatable random numbers (mulberry32). */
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
const normal = (r: () => number): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())
/** Log-normal with this median and 90th percentile. */
const spread = (r: () => number, median: number, p90: number): number => median * Math.exp((normal(r) * Math.log(p90 / median)) / 1.2816)
const taskLength = (r: () => number): number => spread(r, 12, 46)
const replyLength = (r: () => number): number => spread(r, 9, 120)

interface Job {
  /** The lead hands these out during its first reply, each after so many minutes of it (share of the reply). */
  tasks: { at: number; run: number; next?: number }[]
  first: number
  /** Work the lead does on each report, in the order they are read: under the two assumptions below. */
  read: { long: number[]; short: number[] }
  /** Putting it all together once everything is in. */
  last: number
  step: number[]
}
/** Assumed: 2 to 5 tasks, handed out in the first 3 minutes; one in three brings a task that follows from its report. */
function job(r: () => number): Job {
  const n = 2 + Math.floor(r() * 4)
  const first = replyLength(r)
  return {
    first,
    tasks: Array.from({ length: n }, () => ({ at: Math.min(first, r() * 3), run: taskLength(r), ...(r() < 1 / 3 ? { next: taskLength(r) } : {}) })),
    // Assumed, and it decides how much there is to gain: a report sets off a third of a reply of work, or only a minute or three.
    read: { long: Array.from({ length: 2 * n }, () => replyLength(r) / 3), short: Array.from({ length: 2 * n }, () => 1 + r() * 2) },
    last: 2 + r() * 4,
    // Assumed: a step of an agent takes 20 seconds in the middle, and one in ten more than 3 minutes.
    step: Array.from({ length: 2 * n }, () => spread(r, 1 / 3, 3)),
  }
}

// ───────────── one job under one set of rules ─────────────

interface Report {
  done: number
  read?: number
  /** What the lead hands out on reading it. */
  next?: number
}

/** One lead. Its work on a report starts when it reads it; whatever was finished by then is read with it. */
function play(j: Job, rules: Rules, reads: 'long' | 'short'): { unread: number[]; end: number; replies: number } {
  const reports: Report[] = j.tasks.map((t) => ({ done: t.at + t.run, next: t.next }))
  let now = 0
  let busyUntil = j.first
  let work = 0
  let steps = 0
  let replies = 1
  const waiting = (): Report[] => reports.filter((q) => q.read === undefined).sort((a, b) => a.done - b.done)
  const take = (q: Report, at: number): void => {
    q.read = at
    if (q.next !== undefined) reports.push({ done: at + q.next })
    busyUntil = Math.max(busyUntil, at) + j.read[reads][work++ % j.read[reads].length]
  }
  for (;;) {
    // The reply under way: with joining, a report that lands in it is read at the next step.
    for (let q = waiting()[0]; rules.joins && q && q.done < busyUntil; q = waiting()[0]) {
      const at = q.done + j.step[steps++ % j.step.length]
      if (at >= busyUntil) break // the reply is over before its next step: read right after it
      take(q, at)
    }
    now = busyUntil
    const left = waiting()
    if (!left.length) break
    // Idle. The first report that is in, or comes in, wakes it: at once, or after the hold while others are still out.
    const first = left[0]
    const all = left.at(-1)!.done
    // What had landed in the reply is read as it ends; the hold is for what lands on an idle lead.
    const at = first.done <= now ? now : Math.min(first.done + rules.hold, Math.max(first.done, all))
    busyUntil = at
    replies++
    for (const q of left) if (q.done <= at) take(q, at)
  }
  return { unread: reports.map((q) => q.read! - q.done), end: now + j.last, replies }
}

// ───────────── the table ─────────────

const r = random(SEED)
const jobs = Array.from({ length: JOBS }, () => job(r))
const pick = (list: number[], p: number): number => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))]
const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length

const n = (x: number, d = 1): string => x.toFixed(d).padStart(9)
console.log(`${JOBS} made-up jobs (seed ${SEED}), the same for every row. Minutes.`)
for (const reads of ['short', 'long'] as const) {
  const row = (name: string, rules: Rules): { name: string; all: ReturnType<typeof play>[] } => ({ name, all: jobs.map((j) => play(j, rules, reads)) })
  const rows = [row('Old rules', OLD), row('New, Claude lead', NEW_CLAUDE), row('New, other lead', NEW_OTHER)]
  console.log(`\n${reads === 'short' ? 'A report sets off one to three minutes of work for the lead' : 'A report sets off a third of a reply of work for the lead'}\n`)
  console.log(`${''.padEnd(18)}| a finished report lies unread   | the last answer comes        | replies`)
  console.log(`${''.padEnd(18)}|   mean     median      90%      |   mean     median      90%   | per job`)
  for (const { name, all } of rows) {
    const unread = all.flatMap((a) => a.unread)
    const end = all.map((a) => a.end)
    console.log(`${name.padEnd(18)}|${n(mean(unread))}${n(pick(unread, 0.5))}${n(pick(unread, 0.9))}     |${n(mean(end))}${n(pick(end, 0.5))}${n(pick(end, 0.9))}  |${n(mean(all.map((a) => a.replies)))}`)
  }
  const [old, claude, other] = rows
  for (const now of [claude, other]) {
    const saved = old.all.map((a, i) => a.end - now.all[i].end)
    console.log(`${now.name}: the last answer comes ${mean(saved).toFixed(1)} min sooner on average (median ${pick(saved, 0.5).toFixed(1)}, one job in ten ${pick(saved, 0.9).toFixed(1)} or more); ` +
      `sooner in ${Math.round((100 * saved.filter((x) => x > 0.05).length) / JOBS)} %, later in ${Math.round((100 * saved.filter((x) => x < -0.05).length) / JOBS)} % of the jobs.`)
  }
}
