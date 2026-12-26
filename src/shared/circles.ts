// Noticing that an agent goes in circles: the same command failing the same way with nothing changed in between,
// an edit put back and made again, the same file read over and over, a long stretch with nothing to show for it.
// Precise rather than eager. A wait for something outside (a deploy, a server coming up), a retry after a network
// error, a fix taken out once to see its test fail, and reading many different files are ordinary work.
// Read from the agent's own finished rows. Pure, so the engine, the checks and the measurements share it.

import { FILE_TOOLS, pathsOf, runOf, SHELL_TOOLS, runSummary, runVerdict, suiteOf } from './trace'
import { EDIT_TOOLS } from './runaway'
import { endless } from './own-work'
import type { Item } from './types'

export type CircleKind = 'fails' | 'waits' | 'undo' | 'reread' | 'long'

export interface Circle {
  kind: CircleKind
  /** What repeats, as a key: one note is given for each. */
  key: string
  /** How often it came. For 'long', the steps. */
  count: number
  /** For the person and the agent: "the same test", "checkout.ts". */
  what: string
  /** The message it keeps failing with. */
  error?: string
  /** It was told already and goes on. */
  still: boolean
}

export const CIRCLES = {
  /** The same command, the same message, nothing changed in between. */
  fails: 3,
  /** The same after a network error or a lock: trying again is the right thing for a while. */
  retries: 6,
  /** Asking for something that is not there yet, a server or a finished run: this often before a word about a better way to wait. */
  waits: 10,
  /** The same part of the same file, with the same contents, and nothing written. */
  reads: 5,
  /** Steps without a new file, a passing check or a word to anyone, when half of them repeat something. */
  long: 60,
  /** The same with only new things looked at: finding out takes long too, but not without end. */
  longest: 150,
  /** A second circle of the same kind this soon after the first belongs to it, and nothing more is said about it for `apart` steps. */
  together: 24,
  apart: 8,
  /** So many more tries than anything else that keeps failing (runaway.ts): while it waits, and after a network error or a lock. */
  room: { waits: 27, retries: 7 },
  /** Told, and it came this often again: it goes on. */
  more: { fails: 2, waits: Infinity, undo: 1, reread: 3, long: 40 } as Record<CircleKind, number>,
}

/** A step that waits, or that asks something outside which can change by itself: coming back to it is the point. */
const WAITS = /\b(?:sleep|start-sleep|until|while|wait-on|wait-for|watch|inotifywait)\b|\btimeout\s+\/t\b/i
const OUTSIDE =
  /(?:^|[;&|(]\s*|\s)(?:curl|wget|ping|nc|telnet|ssh|scp|invoke-webrequest|invoke-restmethod|iwr|irm|test-netconnection|nslookup|dig)\b|\bgh\s+(?:run|pr|workflow|api|release)\b|\b(?:kubectl|helm|terraform|az|aws|gcloud|vercel|netlify|fly|heroku|wrangler)\s|\bdocker(?:[ -]compose)?\s+(?:ps|logs|inspect|stats)\b|\b(?:systemctl|service|sc)\s+(?:status|query)\b|\b(?:ps|pgrep|tasklist|netstat|lsof|get-process|jobs)\b|\bgit\s+(?:fetch|pull|push|ls-remote)\b|\btail\s+-\S*f/i
/** Of these, the ones that only ask how things stand: failing is their way to say "not yet". The others do something, and fail like any command. */
const ASKS =
  /(?:^|[;&|(]\s*|\s)(?:curl|wget|ping|nc|telnet|invoke-webrequest|invoke-restmethod|iwr|irm|test-netconnection|nslookup|dig)\b|\bgh\s+(?:run|pr|workflow|release)\s+(?:view|checks|list|status|watch)\b|\bgh\s+api\b|\b(?:kubectl|helm|az|aws|gcloud|vercel|netlify|fly|heroku|wrangler)\s(?=.*\b(?:get|describe|show|status|list|ls|wait|inspect|logs?|rollout|ps|tail|deployments)\b)|\bdocker(?:[ -]compose)?\s+(?:ps|logs|inspect|stats)\b|\b(?:systemctl|service|sc)\s+(?:status|query)\b|\b(?:ps|pgrep|tasklist|netstat|lsof|get-process|jobs)\b|\btail\s+-\S*f/i
const SENDS = /\s(?:-X\s*|--request[ =]|-method\s+)["']?(?:post|put|patch|delete)\b|\s(?:-d|--data\S*|--json|-F|--form|-T|--upload-file|-body)[\s=]/i
const WAIT_TOOLS = new Set(['BashOutput', 'TaskOutput', 'Monitor', 'KillShell', 'KillBash', 'TaskStop', 'write_stdin'])
/** Bookkeeping: neither a step forward nor a repeat. */
const QUIET_TOOLS = new Set(['TodoWrite', 'update_plan', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ToolSearch', 'EnterPlanMode', 'ExitPlanMode'])
const LOOK_TOOLS = new Set(['Read', 'NotebookRead', 'ReadFile', 'Grep', 'Glob', 'LS', 'WebSearch', 'WebFetch', 'Skill'])
/** Team tools with which it says something, hands something on or shows something. */
const WORD_TOOLS = /^(?:message|ask|assign_task|spawn_agent|board_post|show_result|notify\w*|memory_save|skill_propose|goal(?:_\w+)?|loop(?:_update)?|cancel_task|vault_(?:write|save|note)\w*)$/
/** Commands that only look. Anything else that worked may have changed something that matters. */
const LOOKS = /^(?:cd|pushd|popd|ls|dir|cat|type|head|tail|less|more|nl|bat|sed\s+-n|awk|grep|egrep|rg|ag|findstr|find|fd|tree|wc|sort|uniq|diff|cmp|file|stat|du|df|pwd|echo|printf|which|where|whoami|env|printenv|test|\[|true|export|set|source|get-content|get-childitem|select-string|get-item|test-path|measure-object|git\s+(?:-C\s+\S+\s+)?(?:status|log|diff|show|branch|rev-parse|blame|ls-files|grep|describe|remote|stash\s+list)|node\s+-v|\S+\s+(?:--version|-V|--help))\b/i
const WRITES = /(?:^|[^0-9&>=-])>{1,2}\s*(?!\s*(?:\/dev\/null|nul\b|\$null|&))\S|\b(?:tee|out-file|set-content|add-content)\b|-delete\b|-exec\b|\bsed\s+(?:-\S+\s+)*-i/i
/** Trying the same again is right for a while: the cause is not here. */
const PASSING_TROUBLE = /ECONN|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EBUSY|EPERM|timed? ?out|time-out|\bnetwork\b|rate.?limit|too many requests|\b(?:429|502|503|504)\b|temporar|try again|unavailable|connection (?:refused|reset|closed)|could not resolve|index\.lock|locked|in use|being used|resource busy/i
const TROUBLE = /error|fail|exception|expected|assert|cannot|not found|no such|undefined|denied|invalid|refused|panic|traceback|unexpected|✗|×/i
/** "1 failed | 6 passed": how many, not what. */
const COUNTS = /\b\d+\s+(?:failed|failing|failures?|passed|passing|errors?|problems?)\b|\b(?:failed|failures|errors)\s*[:=]\s*\d+/i

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const base = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() || p
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
/** Words that came out of the work, for a note an agent reads: they are quoted there and must not open or close a tag of ours. */
const tame = (s: string): string => s.replace(/</g, '‹').replace(/>/g, '›').replace(/"/g, "'")

/** Small and fast, for telling two texts apart. */
function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return `${s.length}:${h}`
}

/** What differs from run to run although nothing changed: times, addresses, temporary folders, process numbers. */
const steady = (s: string): string =>
  s
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:[.,]\d+)?Z?/g, '#')
    .replace(/\b\d{1,2}:\d\d(?::\d\d)?(?:\.\d+)?\b/g, '#')
    .replace(/\b\d+(?:\.\d+)?\s?(?:ms|s|sec|secs|seconds?|min|minutes?)\b/gi, '#')
    .replace(/\b0x[0-9a-f]+\b|\b[0-9a-f]{8}-[0-9a-f-]{27}\b|\b[0-9a-f]{12,}\b/gi, '#')
    .replace(/(?:[A-Za-z]:)?[\\/][^\s"']*[\\/](?:te?mp)[\\/][^\s"':)]*/gi, '#')
    .replace(/\bpid\b\D{0,3}\d+/gi, '#')

/** The whole command: two long ones that differ at the end are not the same. */
function commandIn(name: string, input: unknown): string {
  const c = SHELL_TOOLS.has(name) ? (input as { command?: unknown } | null)?.command : ''
  return typeof c === 'string' ? c.trim() : Array.isArray(c) ? c.join(' ').trim() : ''
}

/** The file a look was at. */
function fileIn(input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const p = i.file_path ?? i.notebook_path ?? i.path
  return typeof p === 'string' ? p : ''
}

const AGAIN = 'the same command'
const SEARCH = 'the same search'
const TAIL = 6000

/** What a failure says, so the same one is known again however much of the output was shown. */
function trouble(output: string, test: boolean): { sig: string; line: string } {
  const text = steady(output.slice(-TAIL))
  const lines = text.split(/\r?\n/).map(flat).filter(Boolean)
  const last = lines.findLast((l) => l.length > 11 && TROUBLE.test(l) && !COUNTS.test(l)) || lines.findLast((l) => l.length > 11 && TROUBLE.test(l)) || lines[lines.length - 1] || ''
  const sum = test ? flat(runSummary(text) || '') : ''
  // A test run is known by its count and its last complaint. Anything else by all it said at the end.
  return { sig: test && sum ? `${sum}|${last}` : hash(lines.slice(-12).join('\n')), line: tame(clip(last || sum, 140)) }
}

/** Whether a command can only have looked at things. */
export function onlyLooks(command: string): boolean {
  if (WRITES.test(command.replace(/\d?>&\d/g, ' '))) return false
  return command.split(/&&|\|\||[;|\n]/).map((p) => p.trim().replace(/^\(+/, '')).filter(Boolean).every((p) => LOOKS.test(p))
}

/** Whether coming back to this command is the point of it. */
export const waitsOutside = (command: string): boolean => WAITS.test(command) || OUTSIDE.test(command) || endless(command)

/** Whether it only asks whether something is there yet. */
const asksAgain = (command: string): boolean => WAITS.test(command) || (ASKS.test(command) && !SENDS.test(command))

/** For a step that failed: how many more tries it gets than others before the app stops the turn, because trying again is the point of it. */
export function roomToRetry(name: string, input: unknown, output: string): number {
  const command = commandIn(name.replace(/^mcp__team__/, ''), input)
  if (!command) return 0
  return asksAgain(command) ? CIRCLES.room.waits : PASSING_TROUBLE.test(output.slice(-600)) ? CIRCLES.room.retries : 0
}

interface Failing { n: number; sig: string; line: string; what: string; at: number; quick: boolean }
interface Reading { n: number; out: string; what: string; at: number }
interface Act { from: string; to: string; runs: number }

/** Follows one agent's work, row by row. A new message to the agent starts it afresh. */
export class CircleWatch {
  private step = 0
  private failing = new Map<string, Failing>()
  private waiting = new Map<string, { n: number; line: string; at: number }>()
  private reading = new Map<string, Reading>()
  private acts = new Map<string, Act[]>()
  private undone: { key: string; n: number; what: string; at: number } | null = null
  /** Commands run so far, to know whether an edit was tried out before it was put back. */
  private runs = 0
  private since = 0
  private repeats = 0
  private known = new Set<string>()
  private changed = new Set<string>()
  private told = new Map<string, { n: number; step: number; again: boolean }>()
  private last: string | null = null
  /** It was told that a line from it starts the count anew. */
  private promised = false
  private answered = false

  reset(): void {
    this.step = this.runs = 0
    this.failing.clear()
    this.waiting.clear()
    this.promised = this.answered = false
    this.reading.clear()
    this.acts.clear()
    this.known.clear()
    this.changed.clear()
    this.told.clear()
    this.undone = null
    this.last = null
    this.forward()
  }

  /** Something to show for the work: the long stretch begins anew. */
  private forward(): void {
    this.since = this.repeats = 0
    this.known.clear()
  }

  /** Something changed that can matter: what failed before may do so for a new reason, and what was read may read differently. */
  private matters(): void {
    this.failing.clear()
    this.reading.clear()
  }

  /** The rows that came since the last look (all of them the first time). Finished steps only, in the order they are listed. */
  read(items: readonly Item[]): void {
    let i = items.length
    if (this.last) while (i > 0 && items[i - 1].id !== this.last) i--
    else i = 0
    // The row it knew is gone (blank rows are taken out): only what is there now counts from here.
    if (this.last && i === 0) i = Math.max(0, items.length - 1)
    for (; i < items.length; i++) if (items[i].kind !== 'tool') this.feed(items[i])
    this.last = items.length ? items[items.length - 1].id : null
  }

  /** One row: a finished step, or something said. */
  feed(it: Item): void {
    if (it.kind === 'user' || it.kind === 'peer') {
      if (!('queued' in it && it.queued)) this.reset()
      return
    }
    if (it.kind === 'assistant') {
      if (!it.text.trim()) return
      if (this.promised) {
        this.promised = false
        this.answered = true
        this.waiting.clear()
        this.matters()
      }
      return this.forward()
    }
    if (it.kind === 'outgoing' || it.kind === 'ask' || it.kind === 'delegate' || it.kind === 'spawn' || it.kind === 'question' || it.kind === 'image' || it.kind === 'permission') return this.forward()
    if (it.kind !== 'tool' || it.status === 'running' || it.parentId) return
    const name = it.name.replace(/^mcp__team__/, '')
    if (WAIT_TOOLS.has(name) || QUIET_TOOLS.has(name)) return
    this.step++
    const ok = it.status === 'done'
    const output = it.output || ''
    if (!ok && !SHELL_TOOLS.has(name)) {
      const file = fileIn(it.input) || pathsOf(name, it.input)[0] || ''
      const edit = EDIT_TOOLS.has(name) || FILE_TOOLS.has(name)
      this.counts(file ? `file:${file}` : `${name}:${JSON.stringify(it.input) ?? ''}`)
      return this.fails(`${name}:${JSON.stringify(it.input) ?? ''}`, output, false, edit ? `the same edit${file ? ` in ${tame(base(file))}` : ''}` : 'the same step')
    }
    if (EDIT_TOOLS.has(name) || FILE_TOOLS.has(name)) return this.edited(name, it.input)
    const command = commandIn(name, it.input)
    if (command) return this.ran(command, ok, output)
    if (WORD_TOOLS.test(name)) return this.forward()
    if (LOOK_TOOLS.has(name) || /(?:^|_)(?:get|list|read|search|find|look|view|status|roster)/i.test(name)) {
      const file = fileIn(it.input)
      const key = `${name}:${JSON.stringify(it.input) ?? ''}`
      this.counts(file ? `file:${file}` : key)
      if (file) this.looked(key, output, tame(base(file)))
      else if (name === 'Grep' || name === 'Glob' || name === 'LS') this.looked(key, output, SEARCH)
      return
    }
    // A tool of some service: it can have changed anything.
    this.counts(`${name}:${JSON.stringify(it.input) ?? ''}`)
    this.matters()
  }

  private fails(key: string, output: string, test: boolean, what: string, command = false): void {
    const { sig, line } = trouble(output, test)
    const was = this.failing.get(key)
    const n = was && was.sig === sig ? was.n + 1 : 1
    this.failing.set(key, { n, sig, line, what, at: this.step, quick: command && PASSING_TROUBLE.test(output.slice(-600)) })
  }

  private counts(key: string): void {
    this.since++
    if (this.known.has(key)) this.repeats++
    else this.known.add(key)
  }

  private looked(key: string, output: string, what: string): void {
    const out = hash(steady(output))
    const was = this.reading.get(key)
    this.reading.set(key, was && was.out === out ? { ...was, n: was.n + 1, at: this.step } : { n: 1, out, what, at: this.step })
  }

  private ran(command: string, ok: boolean, output: string): void {
    if (waitsOutside(command)) {
      const key = flat(command)
      if (ok) { this.failing.delete(key); this.waiting.delete(key) }
      else if (asksAgain(command)) this.waiting.set(key, { n: (this.waiting.get(key)?.n || 0) + 1, line: trouble(output, false).line, at: this.step })
      else this.fails(key, output, false, AGAIN, true)
      return
    }
    this.runs++
    const test = runOf(command)
    const verdict = test ? runVerdict(command, ok, runSummary(output)).state : null
    const failed = verdict ? verdict === 'failed' : !ok
    const key = test ? suiteOf(command) : flat(command)
    this.counts(`run:${key}`)
    if (failed) return this.fails(key, output, !!test, test ? `the same ${/test/i.test(test) ? 'test' : 'check'}` : AGAIN, true)
    this.failing.delete(key)
    if (verdict === 'passed') return this.forward()
    if (test) return
    if (onlyLooks(command)) return this.looked(`run:${key}`, output, AGAIN)
    // Run before with the same result: whatever it changes, it changed then.
    const seen = this.reading.get(`run:${key}`)
    this.looked(`run:${key}`, output, AGAIN)
    if (seen && this.reading.get(`run:${key}`)!.n > 1) return
    const mine = this.reading.get(`run:${key}`)!
    this.matters()
    this.reading.set(`run:${key}`, mine)
  }

  private edited(name: string, input: unknown): void {
    const paths = pathsOf(name, input)
    const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
    const file = paths[0] || ''
    this.matters()
    if (paths.some((p) => !this.changed.has(p))) {
      for (const p of paths) this.changed.add(p)
      this.forward()
    } else this.counts(`file:${file}`)
    const pairs: { from: string; to: string }[] = []
    if (typeof i.old_string === 'string' && typeof i.new_string === 'string') pairs.push({ from: hash(i.old_string.trim()), to: hash(i.new_string.trim()) })
    else {
      // The whole of the file is known afterwards: what it held before is what it was last left with.
      const after = i.after && typeof i.after === 'object' ? (i.after as Record<string, unknown>)[file] ?? Object.values(i.after as object)[0] : typeof i.content === 'string' ? i.content : undefined
      if (after === undefined || paths.length > 1) return
      const to = hash(typeof after === 'string' ? after : JSON.stringify(after))
      pairs.push({ from: this.acts.get(file)?.at(-1)?.to ?? '', to })
    }
    for (const { from, to } of pairs) {
      if (!from || from === to) {
        if (to) this.act(file, { from, to, runs: this.runs })
        continue
      }
      const acts = this.acts.get(file) || []
      const back = acts.findLastIndex((a) => a.from === to && a.to === from)
      const made = back < 0 ? [] : acts.slice(0, back).filter((a) => a.from === from && a.to === to)
      if (made.length) {
        // Tried, put back, and made again without anything run in between: nothing new can be behind it. A fix taken
        // out to see its test fail is good work once; only coming back a second time counts there.
        const learned = this.runs > acts[back].runs
        const tried = acts[back].runs > made[made.length - 1].runs
        if (made.length > 1 || (tried && !learned)) this.undone = { key: `undo:${file}`, n: made.length + 1, what: tame(base(file)), at: this.step }
      }
      this.act(file, { from, to, runs: this.runs })
    }
  }

  private act(file: string, a: Act): void {
    const list = this.acts.get(file) || []
    list.push(a)
    if (list.length > 60) list.shift()
    this.acts.set(file, list)
  }

  /** The circle its last step belongs to, if any and if it is time to say something. `marked` says it was said. */
  now(): Circle | null {
    const near = (at: number): boolean => this.step - at <= 1
    const found: Omit<Circle, 'still'>[] = []
    for (const [k, f] of this.failing) if (near(f.at) && f.n >= (f.quick ? CIRCLES.retries : CIRCLES.fails)) found.push({ kind: 'fails', key: `fails:${k}`, count: f.n, what: f.what, error: f.line || undefined })
    for (const [k, f] of this.waiting) if (near(f.at) && f.n >= CIRCLES.waits) found.push({ kind: 'waits', key: `waits:${k}`, count: f.n, what: AGAIN, error: f.line || undefined })
    if (this.undone && near(this.undone.at)) found.push({ kind: 'undo', key: this.undone.key, count: this.undone.n, what: this.undone.what })
    for (const [k, r] of this.reading) if (near(r.at) && r.n >= CIRCLES.reads) found.push({ kind: 'reread', key: `reread:${k}`, count: r.n, what: r.what })
    if ((this.since >= CIRCLES.long && this.repeats * 2 >= this.since) || this.since >= CIRCLES.longest) found.push({ kind: 'long', key: 'long', count: this.since, what: '' })
    for (const c of found) {
      const was = this.told.get(c.key)
      // How to wait better is said once. Going on with it is no circle.
      if (c.kind === 'waits' && [...this.told.keys()].some((k) => k.startsWith('waits:'))) continue
      if (!was) {
        // Two things in turn (this file, that file, this file) are one circle: told once, and only a good while later as going on.
        const like = [...this.told].filter(([k, t]) => k.startsWith(`${c.kind}:`) && this.step - t.step <= CIRCLES.together).map(([, t]) => t)
        if (!like.length) return { ...c, still: false }
        if (like.every((t) => !t.again && this.step - t.step >= CIRCLES.apart)) return { ...c, still: true }
        continue
      }
      if (was.again) continue
      // Counted on from what was told, or begun again from nothing and come as far once more.
      const more = c.count >= was.n + CIRCLES.more[c.kind] || (c.count < was.n && this.step > was.step)
      if (more) return { ...c, still: true }
    }
    return null
  }

  /** `promised`: the words said that a line from it starts the count anew, so it does. */
  marked(c: Circle, promised = true): void {
    this.promised = promised
    if (c.still) for (const [k, t] of this.told) if (k.startsWith(`${c.kind}:`)) t.again = true
    this.told.set(c.key, { n: c.count, step: this.step, again: c.still })
  }

  /** It has answered such a note since the last look: what it repeats from here is counted from nothing. */
  tookUp(): boolean {
    const was = this.answered
    this.answered = false
    return was
  }
}

/** Every circle in a finished stretch of rows, each as it would have been told. For checks and measurements. */
export function circlesIn(items: readonly Item[]): (Circle & { at: number })[] {
  const w = new CircleWatch()
  const out: (Circle & { at: number })[] = []
  items.forEach((it, at) => {
    w.feed(it)
    const c = it.kind === 'tool' ? w.now() : null
    if (!c) return
    w.marked(c)
    out.push({ ...c, at })
  })
  return out
}

// ---- The words ----

const quoted = (e?: string): string => (e ? ` ("${e}")` : '')

/** To the agent, between two of its steps. */
export function circleNote(c: Circle): string {
  const said =
    c.kind === 'fails'
      ? `${c.what[0].toUpperCase()}${c.what.slice(1)} has failed ${c.count} times with the same message${quoted(c.error)}, and nothing changed in between. Stop and list what you know, name two other causes, and test the likelier one.`
      : c.kind === 'waits'
        ? `The same command has failed ${c.count} times${quoted(c.error)}. If you are waiting for something, let one command do it, with a pause between the tries and an end to them, and do other work meanwhile. If it should have been there by now, look at why it is not.`
      : c.kind === 'undo'
        ? `You made an edit in ${c.what}, put it back and made it again (${c.count} times now). Stop and write down what each version showed when it ran, name what would settle it, and test that.`
        : c.kind === 'reread'
          ? `You have ${c.what === SEARCH ? 'made' : c.what === AGAIN ? 'run' : 'looked at'} ${c.what} ${c.count} times and it said the same each time, with nothing written in between. Write down what you took from it, then make the next change or say what is missing.`
          : `${c.count} steps have gone by without a new file, a passing check or a word to anyone. Say in two lines what you know now and what stands in the way, then take the shortest step that shows whether this way works.`
  return `(From Ensemble, not from the person.) ${c.still ? 'This goes on, and whoever gave you the task has been told. ' : ''}${said} If you repeat it on purpose, say why in a line and go on: the count then starts anew.`
}

/** To a lead that goes on in the same circle. `other`: a teammate that runs a different model. */
export function secondLookNote(c: Circle, other?: { name: string; model: string }): string {
  const what = c.kind === 'fails' || c.kind === 'waits' ? `${c.what} keeps failing the same way${quoted(c.error)}` : c.kind === 'undo' ? `the same edit in ${c.what} goes in and out` : c.kind === 'reread' ? `you are ${DOING.reread(c)}` : `${c.count} steps have brought nothing to show`
  return `(From Ensemble, not from the person.) This still goes in a circle: ${what}. ${
    other
      ? `Get a second look before the next try: use \`ask\` with depth "careful" to put it to ${other.name}, who runs a different model (${other.model}). Give the goal, what you tried, the exact message and the files.`
      : 'Nobody on the team runs a different model, so change the way itself: undo to the last state that worked, or take the smallest part that fails on its own. If that needs a decision, ask the person.'
  }`
}

/** To whoever handed out the task. */
export const askerNote = (c: Circle, who: string, title: string): string =>
  `${who} goes in a circle on "${tame(title)}": ${c.kind === 'fails' || c.kind === 'waits' ? `${c.what} failed ${c.count} times with the same message${quoted(c.error)}` : c.kind === 'undo' ? `the same edit in ${c.what} was made and put back ${c.count} times` : c.kind === 'reread' ? `it is ${DOING.reread(c)}, with nothing written` : `${c.count} steps without a new file, a passing check or a word`}. Ensemble asked for another approach and it went on. If you know the cause, tell ${who}; otherwise let the work go on or give the task to someone who runs a different model.`

const DOING: Record<CircleKind, (c: Circle) => string> = {
  fails: (c) => `repeating ${c.what}`,
  waits: (c) => `trying ${c.what} again and again`,
  undo: (c) => `making and undoing the same edit in ${c.what}`,
  reread: (c) => (c.what === SEARCH ? 'making the same search again and again' : c.what === AGAIN ? 'running the same command again and again' : `going back to ${c.what} again and again`),
  long: (c) => `working for ${c.count} steps without a result`,
}

/** One calm line for the person. `next`: who hears of it when it goes on. */
export function circleLine(c: Circle, who: string, next?: { asker?: string; other?: string }): string {
  if (c.kind === 'waits') return `Ensemble noticed ${who} ${DOING.waits(c)} and asked it to wait in one go.`
  if (!c.still) return `Ensemble noticed ${who} ${DOING[c.kind](c)} and asked it to step back.`
  if (next?.asker) return `${who} is still ${DOING[c.kind](c)}. Ensemble told ${next.asker}, who handed out the task.`
  return `${who} is still ${DOING[c.kind](c)}. Ensemble asked it to ${next?.other ? `get a second look from ${next.other}` : 'try another way'}.`
}
