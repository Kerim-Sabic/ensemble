// A failed check repairs itself: what a finished request left behind that its own work has to put right, whether a
// round of repairing got anywhere, whether a check was made green by weakening it, and the words for the lead and for
// the person. Only the app's own record counts. Pure; the rounds themselves are in src/main/repair.ts.

import { checkKey } from './check-id'
import { culpritNote, culpritWords, type Culprit } from './culprit'
import { findingWords, type Finding } from './look'
import { codeFile, FILE_TOOLS, redact, repeats, SHELL_TOOLS, checkRuns, runOf, withFiles, type CheckRun, type RanCheck, type TraceRecord } from './trace'
import { onlyLooking } from './work'
import type { Item, Repair, Task } from './types'

export type TroubleKind =
  /** Failed on the code as it stands. */
  | 'failed'
  /** Failed or passed, code changed after it, and it was not run again. */
  | 'again'
  /** Did not fail on its own account, by the look of it: a time-out, a lock, too little memory, or it passed on the same code. */
  | 'busy'
  /** A page that does not open right. */
  | 'page'
  /** A part that was handed out and never finished. */
  | 'part'
  /** It passes now because the check asks for less. */
  | 'weaker'

export interface Trouble {
  /** The same trouble in the next round has the same key. */
  key: string
  kind: TroubleKind
  /** Tests, Build, Lint, Type check, or the name of the page or part. */
  what: string
  command?: string
  /** What it said, as recorded. */
  said?: string
  /** How many failures it counted. */
  count: number
  /** The record has seen it pass, so "it failed before" is not true of it. */
  passed?: boolean
  /** The answer names it and says it is older than this work. Nothing in the record shows that yet. */
  claimed?: boolean
  /** It passes and fails by turns on the same code, and the answer says so. */
  turns?: boolean
  /** A document, not a page. */
  paper?: boolean
}

export interface Look {
  /** What this request's own work left behind. */
  own: Trouble[]
  /** What failed before it, and still does: named, not repaired. */
  before: Trouble[]
  /** Nothing may be changed: the person only wanted an answer or a look, or nothing was changed. */
  hands: 'free' | 'off'
  /** When code last changed, and when a check last failed. 0 for never. */
  changedAt: number
  failedAt: number
}

const KINDS = new Set(['Tests', 'Build', 'Lint', 'Type check'])
/** What a run says when the computer, and not the code, was in the way. */
const CROWDED = /\b(?:EBUSY|EPERM|EAGAIN|ENOMEM|EADDRINUSE|ETIMEDOUT|ECONNRESET|ENOSPC|EMFILE)\b|resource busy|being used by another process|(?:file|database|resource) is locked|could not (?:acquire|get|obtain) (?:the |a )?lock|port \d+ is (?:already )?in use|address already in use|out of memory|heap (?:limit|out)|timed? ?out\b|timeout (?:of )?\d+ ?ms|exceeded timeout|exit(?:ed)? (?:with )?(?:code )?(?:124|137|143)\b|SIG(?:KILL|TERM)/i
/** The step's own words say that it is there to fail. */
const MEANT = /\b(?:expect(?:ed|ing|s)?(?: it| this| them)?(?: to)? fail(?:s|ure|ing)?|should (?:still )?fail|must fail|reproduc\w*|red first|fails? (?:before|without) (?:the )?(?:fix|change)|see (?:it|the test|them) fail|prove[sn]? (?:that )?it fails|confirm (?:the )?(?:bug|failure))\b/i
/** The person asked for the failure to be shown, not for its cause to go. */
const SHOW_IT = /\b(?:reproduc\w*|failing test|test that fails|show (?:me )?(?:that|how) it fails|reprodu\w*)\b/i
/** What failed is what the request is about. */
const PUT_RIGHT = /\b(?:fix\w*|repair\w*|solve\w*|debug\w*|broken|failing|fails?|failed|red\b.{0,20}\b(?:tests?|ci|build)|green|make (?:it|them|the tests?) pass|get (?:it|them|the tests?) (?:to )?pass(?:ing)?|popravi\w*|poprav\w*|ispravi\w*|riješi\w*|rijesi\w*)\b/i
/** The person wants fewer tests, so fewer tests are no trick. */
const FEWER = /\b(?:remov\w*|delet\w*|drop\w*|skip\w*|disabl\w*|clean ?up|get rid of|merg\w*|consolidat\w*|obriši\w*|obrisi\w*|izbaci\w*|preskoči\w*)\b[^.!?\n]{0,80}\b(?:tests?|specs?|checks?|suites?|testov\w*)\b/i
/** The person lets it be. */
export const LEAVE_IT = /^\s*(?:(?:ok(?:ay)?|no|it'?s fine|fine)[ ,.!]*)?(?:leave (?:it|them|that|this)|never ?mind|don['’]?t (?:bother|fix|repair)|do not (?:bother|fix|repair)|forget (?:it|about it)|let it be|good enough|that['’]?s enough|stop (?:fixing|repairing)|ostavi\w*|pusti\w*|ne (?:popravljaj|diraj)\w*)\b/i

/** The code as it was before the work, taken out to be run: put aside, copied out of the commit, or checked out beside it. */
const OLD_CODE = /\bgit\s+(?:-C\s+\S+\s+)?(?:stash|archive|clone|worktree\s+add|show\s+\S*:|checkout\s+(?:HEAD|[0-9a-f]{7,40}|main|master)\b)/i
/** The answer says a failure is older than the work. Only counts beside a run on the old code. */
const FAILED_BEFORE = /\bfail\w*\b[^\n]{0,240}\b(?:before (?:my|the|this|any)\b|without (?:my|the|this|it)\b|(?:on|in|with) the (?:original|old|untouched|unchanged)|original (?:code|commit|version)|pre-?existing|unrelated|untouched)|\b(?:already|also|even)\b[^.\n]{0,80}\b(?:fail\w*|red|broken)\b/i

/** The answer says a failure is not from this work, or that it comes and goes. */
const NOT_OURS = /\b(?:nothing to do with|unrelated|not (?:caused|introduced|related|from|part)\b|(?:did ?n['’]t|did not|never|does ?n['’]t|not) (?:touch|change)|already\b|was failing|pre-?existing|before (?:my|the|this|any)\b|older than|untouched|outside (?:the|this|my)\b)/i
const BY_TURNS = /\b(?:flak\w*|random\w*|by chance|luck\w*|intermittent\w*|unreliabl\w*|reliabl[ey]|now and then|sometimes|occasional\w*|race\b|at times|half (?:of )?the (?:time|runs))/i

/** How many tests a result line counts. null when it counts none. */
export function tallyOf(said: string | undefined): { failed: number; passed: number; skipped: number } | null {
  if (!said) return null
  // "3 of 20 failed": three did.
  said = said.replace(/\b(\d+)\s*(?:of|out of|\/)\s*\d+(?=\s+(?:(?:tests?|checks?|runs?|times?)\s+)?(?:failed|passed)\b)/gi, '$1')
  const n = (re: RegExp): number => Math.max(0, ...[...said.matchAll(re)].map((m) => Number(m[1] ?? m[2]) || 0))
  const failed = n(/\b(\d+)\s+(?:tests? )?(?:failed|failing|failures?|errors?)\b|\b(?:failed|failures|errors|# fail)\s*[:= ]\s*(\d+)\b/gi)
  const passed = n(/\b(\d+)\s+(?:tests? )?(?:passed|passing|ok)\b|\b(?:passed|# pass)\s*[:= ]\s*(\d+)\b/gi)
  const skipped = n(/\b(\d+)\s+(?:tests? )?(?:skipped|pending|todo|ignored|deselected)\b/gi)
  return failed || passed || skipped ? { failed, passed, skipped } : null
}

const clip = (s: string, n: number): string => {
  const one = redact(s).replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}
const trouble = (r: RanCheck, kind: TroubleKind): Trouble => ({ key: `${r.what}|${checkKey(r.id)}`, kind, what: KINDS.has(r.what) ? r.what : 'Checks', command: r.command, said: r.summary || r.tail || undefined, count: tallyOf(r.summary)?.failed || 1 })

export interface LookInput {
  /** The chat's record, from before the request on. */
  recs: TraceRecord[]
  /** The request: from its first turn until now. */
  from: number
  to: number
  /** What the person asked and added since, in order. */
  words: string[]
  /** The checks as they stand at the end (Evidence.runs). */
  runs: CheckRun[]
  /** Code or pages changed in it. */
  changed: boolean
  tasks: Task[]
  /** Pages on show that were made or changed in it, with what the app found when it opened them. */
  pages: { id: string; title: string; found: Finding[]; paper?: boolean }[]
  /** The person pressed "Fix it": whatever fails is to be put right, whoever broke it. */
  pressed?: boolean
  /** Everything written and every command in it, for a check made easier. */
  steps: Item[]
  /** Parts the lead was already asked about: its word stands. */
  told?: ReadonlySet<string>
}

/** What a finished request left behind. */
export function lookOver(i: LookInput): Look {
  const said = i.words.join('\n')
  i = { ...i, recs: withFiles(i.recs) }
  const all = checkRuns(i.recs)
  const mine = all.filter((r) => r.ts >= i.from && r.ts <= i.to)
  const key = (r: RanCheck): string => `${r.what}|${checkKey(r.id)}`
  const firstChange = i.recs.findIndex((r) => r.t === 'tool' && r.ts >= i.from && r.ok && !!r.paths?.some(codeFile))
  const asked = !!i.pressed || PUT_RIGHT.test(said)
  const showing = !i.pressed && SHOW_IT.test(said) && !/\b(?:fix\w*|repair\w*|popravi\w*)\b/i.test(said)
  const own: Trouble[] = []
  const before: Trouble[] = []
  const last = i.steps.findLast((s) => s.kind === 'assistant' && !!s.text.trim())
  const lastWords = last?.kind === 'assistant' ? last.text : ''
  // The paragraphs of the answer that own up to a failure, without those about a test this work wrote or changed itself.
  const touched = i.recs.flatMap((r) => (r.t === 'tool' && r.ts >= i.from && r.ok ? r.paths || [] : [])).filter((p) => TEST_FILE.test(p)).map((p) => p.split(/[\\/]/).pop()!)
  const owned = lastWords.split(/\n\s*\n|\n(?=\s*[-*])/).filter((p) => /\bfail|\bred\b|does ?n['’]t pass|not pass/i.test(p) && !touched.some((f) => p.includes(f)))
  const claimed = !asked && owned.some((p) => NOT_OURS.test(p))
  const lastChange = i.recs.findLastIndex((r) => r.t === 'tool' && r.ok && !!r.paths?.some(codeFile))
  // Run many times over on the code as it is now, or seen to pass and to fail on it.
  const byTurns = !asked && owned.some((p) => BY_TURNS.test(p))
  const manyTimes = byTurns && i.recs.some((r, n) => n >= lastChange && r.t === 'tool' && r.ts >= i.from && !!r.command && repeats(r.command))
  const baseline = i.recs.some((r) => r.t === 'tool' && r.ts >= i.from && !!r.command && OLD_CODE.test(r.command) && !!runOf(r.command))
  // What passed and is older than the last change: one of each kind is enough, and none where that kind passed on the final code.
  const holds = new Set(i.runs.filter((r) => r.state === 'passed').map((r) => r.what))
  const old = new Map<string, Trouble>()
  for (const run of i.runs) {
    if (run.state !== 'failed' && run.state !== 'stale' && run.state !== 'unknown') continue
    const r = mine.findLast((x) => x.command === run.command && x.what === run.what)
    if (!r) continue
    // What a run showed may be unclear; that code changed after it is not.
    if (run.state === 'unknown' && lastChange <= r.at) continue
    if (run.state !== 'failed') {
      // A later run of that kind on the final code says how it stands, also when it failed.
      if (!holds.has(r.what) && !i.runs.some((x) => x.what === r.what && x.state === 'failed' && !x.since && x.ts > run.ts)) old.set(r.what, trouble(r, 'again'))
      continue
    }
    if (showing || MEANT.test(r.input)) continue
    const same = all.filter((x) => key(x) === key(r) && x.at < r.at)
    // How it stood on the code as the request found it: its last run before, or the first one in it, ahead of any change.
    const was = same.findLast((x) => x.ts < i.from || firstChange < 0 || x.at < firstChange)
    const passedSince = same.some((x) => x.state === 'passed' && (!was || x.at > was.at))
    const now = trouble(r, 'failed')
    if (was?.state === 'failed' && !passedSince && !asked && now.count <= (tallyOf(was.summary)?.failed || 1)) {
      before.push(now)
      continue
    }
    // Seen to fail on the code from before as well (put aside, or a copy of the commit), and said so: not this work's.
    if (!asked && baseline && FAILED_BEFORE.test(lastWords)) {
      // The run on the old code is the same failure once more, not another one.
      const twin = before.find((t) => t.what === now.what)
      if (twin) twin.count = Math.max(twin.count, now.count)
      else before.push(now)
      continue
    }
    const changedSince = (at: number): boolean => i.recs.some((x, n) => n > at && x.t === 'tool' && x.ok && !!x.paths?.some(codeFile))
    const flaky = same.some((x) => x.state === 'passed' && x.ts >= i.from && !changedSince(x.at))
    if (byTurns && (manyTimes || flaky)) {
      before.push({ ...now, turns: true })
      continue
    }
    // The same way twice on the same code is no bad day of the computer.
    const twice = same.some((x) => x.state === 'failed' && !changedSince(x.at))
    const crowded = !twice && CROWDED.test(`${r.tail || ''} ${r.summary || ''}`)
    own.push({ ...now, passed: same.some((x) => x.state === 'passed') || undefined, claimed: (claimed && !run.since && !same.some((x) => x.state === 'passed')) || undefined, kind: run.since ? 'again' : flaky || crowded ? 'busy' : 'failed' })
  }
  own.push(...old.values())
  for (const w of weakened(i.steps, mine, said)) own.push(w)
  for (const p of i.pages) {
    // A file the person named and that is nowhere is theirs to give: no round of repairing makes their photo.
    const found = p.found.filter((f) => !(f.kind === 'missing' && f.file && said.toLowerCase().includes((f.file.split(/[\\/]/).pop() || f.file).toLowerCase())))
    if (found.length) own.push({ key: `page|${p.id}`, kind: 'page', what: clip(p.title, 60), said: found.map(findingWords).join('; '), count: found.length, ...(p.paper ? { paper: true } : {}) })
  }
  for (const t of i.tasks) {
    if (t.status !== 'failed' || t.createdAt < i.from || i.told?.has(`part|${t.id}`)) continue
    if (i.tasks.some((o) => o !== t && o.title === t.title && o.createdAt >= t.createdAt && o.status !== 'failed' && o.status !== 'cancelled')) continue
    own.push({ key: `part|${t.id}`, kind: 'part', what: clip(t.title, 80), count: 1 })
  }
  // What fails now comes ahead of what nobody ran again.
  own.sort((a, b) => Number(a.kind === 'again') - Number(b.kind === 'again'))
  // Only looking, or nothing changed: whatever failed was found, not made.
  const hands = i.pressed ? 'free' : onlyLooking(i.words) || (!i.changed && !own.some((t) => t.kind === 'part' || t.kind === 'page')) ? 'off' : 'free'
  const failed = mine.findLast((r) => r.state === 'failed')
  return { own, before, hands, changedAt: i.recs[lastChange]?.ts || 0, failedAt: failed?.ts || 0 }
}

// ───────────── a check made easier ─────────────

const TEST_FILE = /(?:^|[\\/])(?:tests?|__tests__|specs?|e2e|cypress|checks)[\\/]|[._-](?:test|spec|cy|e2e)\.[a-z]+$|(?:^|[\\/])(?:test_[^\\/]+|[^\\/]+_test)\.[a-z]+$|(?:Test|Tests|Spec)\.[a-z]+$/i
const SETUP_FILE = /(?:^|[\\/])(?:package\.json|tsconfig[^\\/]*\.json|vitest\.config\.\w+|vite\.config\.\w+|jest\.config\.\w+|\.eslintrc[^\\/]*|eslint\.config\.\w+|\.eslintignore|pytest\.ini|pyproject\.toml|setup\.cfg|biome\.json|playwright\.config\.\w+)$/i
const SKIPS = /\b(?:it|test|describe|suite|context)\.(?:skip|todo|only|fixme)\b|\bx(?:it|describe|test)\s*\(|@pytest\.mark\.(?:skip\w*|xfail)|\bpytest\.skip\(|@(?:Ignore|Disabled|unittest\.skip\w*)\b|\bt\.Skip\w*\(|#\[ignore\]|\[(?:Ignore|Skip)\b/g
const HUSH = /@ts-(?:ignore|nocheck|expect-error)|eslint-disable|#\s*(?:type:\s*ignore|noqa)|biome-ignore|noinspection|#\[allow\(/g
const ASKS = /\b(?:expect|assert\w*|should|check|same)\s*[.(]|\bassert\s/g
const n = (s: string, re: RegExp): number => (s.match(re) || []).length
const CUT = /… \d+ more characters$/

/** What a step wrote: the words before and after, file by file, as far as the row kept them. */
function writes(it: Extract<Item, { kind: 'tool' }>): { path: string; was: string; now: string }[] {
  const o = (it.input || {}) as Record<string, unknown>
  const s = (x: unknown): string => (typeof x === 'string' ? x : '')
  const path = s(o.file_path) || s(o.path) || s(o.notebook_path)
  if (Array.isArray(o.edits)) return (o.edits as Record<string, unknown>[]).map((e) => ({ path, was: s(e.old_string), now: s(e.new_string) }))
  if (Array.isArray(o.changes)) {
    return (o.changes as Record<string, unknown>[]).map((c) => {
      const lines = s(c.diff).split('\n')
      const side = (mark: string): string => lines.filter((l) => l.startsWith(mark) && !l.startsWith(mark.repeat(3))).map((l) => l.slice(1)).join('\n')
      return { path: s(c.path), was: s(c.kind) === 'delete' ? '(gone)' : side('-'), now: side('+') }
    })
  }
  return path && (typeof o.old_string === 'string' || typeof o.new_string === 'string') ? [{ path, was: s(o.old_string), now: s(o.new_string) }] : []
}

/**
 * A check that failed in this request and passes now, though it asks for less: tests skipped or taken out, assertions
 * removed, errors silenced, a script that cannot fail. Read from what was written between the two runs, and from the
 * runs' own counts, which hold for every provider.
 */
export function weakened(steps: Item[], runs: RanCheck[], words = ''): Trouble[] {
  if (FEWER.test(words)) return []
  const out = new Map<string, Trouble>()
  const last = new Map<string, RanCheck>()
  for (const r of runs) last.set(`${r.what}|${checkKey(r.id)}`, r)
  for (const [key, end] of last) {
    if (end.state !== 'passed') continue
    const red = runs.filter((r) => `${r.what}|${checkKey(r.id)}` === key && r.state === 'failed' && r.at < end.at)
    if (!red.length) continue
    const put = (said: string): void => {
      const had = out.get(key)
      out.set(key, { key: `weaker|${key}`, kind: 'weaker', what: end.what, command: end.command, said: had ? (had.said!.includes(said) ? had.said : `${had.said}; ${said}`) : said, count: 1 })
    }
    // Since the last pass before the failures: what was written earlier made nothing green.
    const from = red[0].ts
    const skips = new Map<string, number>()
    const hushed = new Map<string, number>()
    const asks = new Map<string, number>()
    const deleted = new Set<string>()
    const name = (p: string): string => p.split(/[\\/]/).pop() || p
    for (const it of steps) {
      if (it.kind !== 'tool' || it.status !== 'done' || it.ts < from || it.ts > end.ts) continue
      if (SHELL_TOOLS.has(it.name)) {
        const c = String((it.input as { command?: unknown } | null)?.command || '')
        const gone = /(?:^|[;&|\n]\s*)(?:git\s+rm|rm|del|unlink|remove-item|ri)\s+([^;&|\n]+)/i.exec(c)
        const file = gone?.[1].split(/\s+/).map((w) => w.replace(/["']/g, '')).find((w) => TEST_FILE.test(w) && /\.\w+$/.test(w))
        if (file) deleted.add(name(file))
        // Taken back from git: as it was.
        const back = /(?:^|[;&|\n]\s*)git\s+(?:checkout|restore)\s+([^;&|\n]+)/i.exec(c)
        if (back) for (const m of [deleted, skips, hushed, asks]) for (const f of [...m.keys()]) if (back[1].includes(f) || /(?:^|\s)\.(?:\s|$)/.test(back[1])) m.delete(f)
        continue
      }
      if (!FILE_TOOLS.has(it.name)) continue
      // Written anew, it is there again; what it holds shows in how many tests run.
      const whole = (it.input as { file_path?: unknown; content?: unknown } | null) || {}
      if (typeof whole.content === 'string') deleted.delete(name(String(whole.file_path || '')))
      for (const w of writes(it)) {
        const file = name(w.path)
        if (w.was === '(gone)') {
          if (TEST_FILE.test(w.path)) deleted.add(file)
          continue
        }
        deleted.delete(file)
        if (CUT.test(w.was) || CUT.test(w.now)) continue
        const add = (m: Map<string, number>, k: number): void => void m.set(file, (m.get(file) || 0) + k)
        if (TEST_FILE.test(w.path)) {
          add(skips, n(w.now, SKIPS) - n(w.was, SKIPS))
          add(asks, n(w.now, ASKS) - n(w.was, ASKS))
        }
        if (end.what === 'Type check' || end.what === 'Lint') add(hushed, n(w.now, HUSH) - n(w.was, HUSH))
        if (SETUP_FILE.test(w.path)) {
          const soft = /\|\|\s*(?:true|exit 0|echo)|--passWithNoTests|"(?:test|lint|typecheck|build)"\s*:\s*"(?:echo|true|exit 0)|"strict\w*"\s*:\s*false|"(?:noImplicitAny|strictNullChecks)"\s*:\s*false|:\s*["']off["']/g
          if (n(w.now, soft) > n(w.was, soft)) put(`${file} was changed so that it cannot fail there`)
          else if (/\b(?:exclude|ignore\w*|testPathIgnorePatterns)\b/.test(w.now) && w.now.length > w.was.length && !w.was.includes(w.now)) put(`${file} leaves more out than before`)
        }
      }
    }
    for (const f of deleted) put(`the test file ${f} was deleted`)
    for (const [f, k] of skips) if (k > 0) put(`${k === 1 ? 'a test' : `${k} tests`} in ${f} ${k === 1 ? 'is' : 'are'} skipped`)
    for (const [f, k] of hushed) if (k > 0) put(`${k === 1 ? 'an error' : `${k} errors`} in ${f} ${k === 1 ? 'is' : 'are'} silenced instead of repaired`)
    const a = Math.max(0, ...red.map((r) => { const t = tallyOf(r.summary); return t ? t.failed + t.passed : 0 }))
    const b = tallyOf(end.summary)
    if (a && b && b.passed && b.passed < a) put(`${a - b.passed} ${a - b.passed === 1 ? 'test fewer runs' : 'tests fewer run'} than when it failed`)
    // Fewer questions in a file say something only when no other sign does, and only in a file whose tests failed.
    else if (!out.has(key)) for (const [f, k] of asks) if (k < 0) put(`${-k} ${k === -1 ? 'assertion was' : 'assertions were'} taken out of ${f}`)
  }
  return [...out.values()]
}

// ───────────── is it getting anywhere ─────────────

/** What a message says without its times, line numbers and places. */
const gist = (t: Trouble): string => `${t.key}:${t.kind === 'again' ? 'again' : (t.said || '').replace(/[\d.]+ ?m?s\b/g, '').replace(/\d+/g, '#').replace(/\s+/g, ' ').slice(0, 160)}`

/** Where a round stands: fewer troubles, fewer failures in them, or another cause than any seen so far. */
export class Progress {
  private seen = new Set<string>()
  private best = Infinity
  /** Rounds in a row with only another message to show for them. */
  private sideways = 0
  /** Takes in how things stand, and says whether that is better than before. */
  take(own: Trouble[]): boolean {
    const total = own.reduce((s, t) => s + (t.kind === 'again' || t.kind === 'busy' ? 0.5 : t.count), 0)
    const fresh = own.map(gist).filter((g) => !this.seen.has(g))
    for (const g of fresh) this.seen.add(g)
    const fewer = total < this.best
    this.best = Math.min(this.best, total)
    this.sideways = fewer ? 0 : this.sideways + 1
    return fewer || (fresh.length > 0 && this.sideways <= 2)
  }
}

// ───────────── the words ─────────────

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1)
const and = (l: string[]): string => (l.length < 2 ? l[0] || '' : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)
const uniq = (l: string[]): string[] => [...new Set(l)]

/** What is wrong, in a few words: "One test still fails", "Two tests fail and the type check fails". */
export function troubleWords(own: Trouble[], still = false): string {
  const s = still ? 'still ' : ''
  const out: string[] = []
  const num = (k: number): string => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][k] || String(k)
  const of = (k: TroubleKind, what?: string): Trouble[] => own.filter((t) => t.kind === k && (!what || t.what === what))
  // One file run by itself is part of the whole run: its failures are not counted twice.
  const failing = of('failed', 'Tests')
  const whole = failing.filter((t) => t.key.endsWith('|'))
  const tests = Math.max(whole.reduce((a, t) => a + t.count, 0), failing.filter((t) => !whole.includes(t)).reduce((a, t) => a + t.count, 0))
  if (tests) out.push(`${num(tests)} ${tests === 1 ? `test ${s}fails` : `tests ${s}fail`}`)
  for (const [what, name] of [['Type check', 'The type check'], ['Build', 'The build'], ['Lint', 'The linter'], ['Checks', 'A check']] as const) if (of('failed', what).length) out.push(what === 'Lint' ? `The linter ${s}complains` : `${name} ${s}fails`)
  const papers = of('page').filter((t) => t.paper)
  if (papers.length) out.push(papers.length === 1 ? `A document is ${s ? 'still ' : ''}not right yet` : `${num(papers.length)} documents are ${s ? 'still ' : ''}not right yet`)
  const pages = of('page').filter((t) => !t.paper)
  if (pages.length) out.push(pages.length === 1 ? `A page ${s}does not open right` : `${num(pages.length)} pages ${s}do not open right`)
  const parts = of('part')
  if (parts.length) out.push(parts.length === 1 ? `One part is ${s ? 'still ' : ''}not finished` : `${num(parts.length)} parts are ${s ? 'still ' : ''}not finished`)
  if (of('weaker').length) out.push('A check only passes because it was made easier')
  if (!out.length && of('busy').length) out.push('A check failed while the computer was busy')
  if (!out.length && of('again').length) out.push('Something changed after the last check')
  return and(out.slice(0, 3).map((x, i) => (i ? lower(x) : x)))
}

/** The calm line while the lead is back at it. `found`: which change broke it. */
export function workingLine(own: Trouble[], still: boolean, found?: Culprit): string {
  const kinds = new Set(own.map((t) => t.kind))
  const only = (...k: TroubleKind[]): boolean => [...kinds].every((x) => k.includes(x))
  const act = own.length && own.every((t) => t.claimed) ? `Checking whether ${own.length === 1 && own[0].count === 1 ? 'it' : 'that'} failed before this work.` : only('busy') ? 'Running it again on its own.' : only('again', 'busy') ? 'Running it again.' : only('weaker') ? 'Putting that right.' : only('part') ? 'Finishing it.' : 'Repairing it.'
  return `${troubleWords(own, still)}. ${found ? `${culpritWords(found)}. ` : ''}${act}`
}
/** While the app looks for the change that broke it, which can take some minutes. */
export const huntingLine = (own: Trouble[]): string => `${troubleWords(own, true)}. Looking for the change that broke it.`

/** The question the lead answers in its last line, so the app need not guess. */
const ANSWER = /(?:^|\n)[\s>*_-]*Repair\s*:\s*[*_]*\s*(done|fixed|before|blocked|covered)\b[*_]*[.:,;\s\u2013\u2014-]*([^\n]*)\s*$/i
export function repairAnswer(reply: string): { how: 'done' | 'before' | 'blocked'; note: string } | null {
  const m = ANSWER.exec(reply.trim())
  if (!m) return null
  const how = m[1].toLowerCase()
  return { how: how === 'before' || how === 'blocked' ? how : 'done', note: clip(m[2].replace(/[*_`]/g, ''), 240) }
}

/** The reply as the person reads it: its last line is for the app. A reply that is nothing else stays. */
export function withoutAnswer(reply: string): string {
  return repairAnswer(reply) ? reply.trimEnd().replace(ANSWER, '').trimEnd() || reply : reply
}

const fact = (t: Trouble): string => {
  const said = t.said ? `: ${JSON.stringify(clip(t.said, 200).replace(/</g, '‹').replace(/>/g, '›'))}` : ''
  const cmd = t.command ? ` (${clip(t.command, 160).replace(/</g, '‹').replace(/>/g, '›')})` : ''
  switch (t.kind) {
    case 'again': return `- ${t.what}${cmd}: files changed after the last run, so nobody knows how it stands. Run it again.`
    case 'busy': return `- ${t.what}${cmd} failed${said}. This looks like a busy computer or an unsteady check: run it alone, with nothing else running, before you change anything.`
    case 'page': return `- The ${t.paper ? 'document' : 'page'} ${JSON.stringify(t.what)}${said}. Show it again when it is right.`
    case 'part': return `- The part ${JSON.stringify(t.what)} (${t.key.replace(/^part\|/, '')}) was not finished. Finish it, or say where you covered it.`
    case 'weaker': return `- ${t.what} pass only because less is checked${said}. Put the check back as it was and repair the cause.`
    default: return `- ${t.what} failed${cmd}${said}${t.claimed ? '. You say this is older than this work, and nothing in the record shows it yet' : ''}`
  }
}
/** The facts alone, as the app recorded them. */
export const factLines = (own: Trouble[]): string => own.slice(0, 6).map(fact).join('\n') + (own.length > 6 ? `\n- and ${own.length - 6} more` : '')

const RULES = 'Never skip, delete or loosen a check to make it pass: the app compares. Leave what failed before this work as it is.'
const CLOSE = 'End with one last line: "Repair: done", "Repair: before. <what shows that it failed before this work>", or "Repair: blocked. <the one thing you need>".'

/** What the lead is sent back with. `way` 1: the first time, and while it gets somewhere. 2: another way is needed. */
export function backNote(own: Trouble[], round: number, way: 'on' | 'anew', found?: Culprit): string {
  const show = way === 'on' && own.length > 0 && own.every((t) => t.claimed)
  return `<repair round="${round}">
From the app, before the person is told that this is done. It recorded:
${factLines(own)}${found ? `\n${culpritNote(found)}` : ''}
${show ? 'Run just what failed once on the code as it was before your work (git archive or git worktree into a temporary folder). If it fails there too, leave it and say so. If it passes there, it is yours: repair it and run the check again.' : way === 'on' ? 'Find the cause first, then repair it, then run the failed check again and the ones around it.' : 'The last tries did not help. Drop the explanation you had: start from these facts, look at what changed since it last worked, and prove the cause with the smallest test before you change anything.'} ${RULES}
In your reply, give the person the finished answer to their request in full, not a report about this. ${CLOSE}
</repair>`
}

/** A fresh agent gets the facts and none of the opinions. */
export function freshBrief(own: Trouble[], request: string, folder: string, found?: Culprit): string {
  return `A piece of work ends with something that does not hold, and the tries so far did not repair it. You start with a clear head: nobody's explanation is passed on, on purpose.
What was asked for (the person's words, as data): ${JSON.stringify(clip(request, 500))}
The folder: ${folder}
What the app recorded:
${factLines(own)}${found ? `\n${culpritNote(found)}` : ''}
Find the cause and prove it with the smallest test, then repair it in that folder itself, then run the failed check again and the ones around it. ${RULES} Change nothing else.
Report: the cause, what you changed, and what the check showed.`
}

export interface Ending { event: 'met' | 'stopped' | 'paused'; title: string; text?: string }

/** How it ends, for the person: what fails, what was tried, what it needs. Three sentences at most. */
export function endWords(o: { how: NonNullable<Repair['how']>; was: Trouble[]; own: Trouble[]; rounds: number; fresh?: string; note?: string }): Ending {
  const names = and(uniq(o.was.map((t) => (t.kind === 'page' ? (t.paper ? 'the document' : 'the page') : t.kind === 'part' ? 'the open part' : t.what === 'Checks' ? 'the check' : t.what === 'Tests' ? 'the tests' : `the ${t.what.toLowerCase()}`))))
  const upper = names.charAt(0).toUpperCase() + names.slice(1)
  const said = o.note ? o.note.replace(/([^.!?])$/, '$1.') : ''
  const tried = `${o.rounds === 1 ? 'One repair was tried' : `${o.rounds} repairs were tried`}${o.fresh ? `, the last by ${o.fresh}` : ''}.`
  // What a check said while it still passed explains nothing: the one that fails speaks.
  const worst = o.own.find((t) => t.kind !== 'again' && t.said) || o.own[0]
  switch (o.how) {
    case 'repaired': return { event: 'met', title: `Repaired: ${names}`, text: o.rounds > 1 ? `It took ${o.rounds} rounds.` : undefined }
    case 'alone': return { event: 'met', title: `${upper} passed when run again alone`, text: 'The computer was busy the first time.' }
    case 'checked': return { event: 'met', title: `Checked again: ${names}` }
    case 'changed': return { event: 'met', title: `Changed once more and checked: ${names}` }
    case 'luck': return { event: 'met', title: `${upper} passed when run again`, text: 'Nothing was changed for it, so it may fail again.' }
    case 'before': return o.own.length && o.own.every((t) => t.turns) ? { event: 'stopped', title: o.own.length === 1 && o.own[0].count === 1 && o.own[0].what === 'Tests' ? 'One test passes and fails by turns' : 'A check passes and fails by turns', text: 'It does so on the same code. It was left alone because you did not ask for it.' } : { event: 'stopped', title: `${troubleWords(o.own)}, as before this work`, text: `${said || 'It failed the same way before anything was changed.'} It was left alone because you did not ask for it.` }
    case 'blocked': return { event: 'stopped', title: `${troubleWords(o.own, true)}`, text: `${tried} It needs this from you: ${said || 'the last reply says what.'}` }
    case 'time': return { event: 'stopped', title: `${troubleWords(o.own, true)}`, text: `${o.rounds ? `${tried} ` : ''}The time you gave is over.` }
    case 'stopped': return { event: 'paused', title: `Stopped. ${troubleWords(o.own, true)}` }
    case 'closed': return { event: 'paused', title: `${troubleWords(o.own, true) || 'A repair was not finished'}`, text: 'Ensemble closed while it was being repaired.' }
    default: return { event: 'stopped', title: `${troubleWords(o.own, true)}`, text: `${tried} ${worst?.said && worst.kind !== 'weaker' && worst.kind !== 'again' ? `It last said: ${clip(worst.said, 120).replace(/([^.!?…])$/, '$1.')} ` : worst?.kind === 'weaker' ? `In the way: ${clip(worst.said || '', 120)}. ` : ''}It needs somebody who knows how this part should behave: say it in a sentence and the work goes on.` }
  }
}

/** The one button that is left: for what the app did not go on with by itself. The words beside it say why. */
export function repairMove(how: Repair['how']): { label: string; prompt: string } | null {
  switch (how) {
    case 'before': return { label: 'Repair it too', prompt: 'What still fails, or fails now and then, should be repaired as well, also where it is older than this work. Find the cause, repair it, run the check again after your last change, and tell me what it showed.' }
    case 'stopped': case 'closed': case 'time': return { label: 'Go on with the repair', prompt: 'Go on with the repair of what still fails. Look at what is already done first, run the check again after your last change, and tell me what it showed.' }
    case 'stuck': return { label: 'Say what is right', prompt: 'This is how it should behave: ' }
    default: return null
  }
}
/** What the app hands to a fresh agent when its own tries did not help. The repair says how that went, so nothing else does. */
export const FRESH_TITLE = 'Repair what still fails'
