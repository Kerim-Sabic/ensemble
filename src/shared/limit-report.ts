// What a stopped task leaves behind: the note an agent gets while there is still room to save its work,
// and the report whoever handed it out gets when the app stops it anyway. The report is put together
// from what the app itself saw (the transcript's rows), never by asking a model, and never calls
// unfinished work done.
import { commandOf, evidenceOf, inputLine, pathsOf, redact, runOf, runPassed, runSummary, type CheckRun, type TraceRecord } from './trace'
import type { Item } from './types'

/** Tool steps a task may still take when it was already past its limit before it could be told. */
export const WRAP_UP_STEPS = 10

/** For the agent, once, with room left. `near` comes from nearLimits (src/shared/runaway.ts). */
export const wrapUpNote = (near: string): string =>
  `(From Ensemble, not from the person.) This task is close to its limit: ${near}. At the limit it is stopped where it stands.\n` +
  'Save your work now. Write anything unfinished to its files, so nothing exists only in this conversation. Then end your turn with your report: what is done and how you checked it, what is not done, and the next step. Begin it with "Outcome: partial" if anything is left. Only finish something first if a step or two completes it.'

/** For a turn that starts with the task already past its limit. */
export const pastLimitNote = (over: string): string =>
  `(From Ensemble, not from the person.) This task is past its limit: ${over}. Do not start new work: it is stopped after about ${WRAP_UP_STEPS} more tool steps.\n` +
  'Write your report now from what you already have: what is done and how you checked it, what is not done, and the next step. Begin it with "Outcome: partial" if anything is left.'

/** The tool rows of a transcript as the trace keeps them, so they are judged by the same rules as everywhere else. */
function recordsOf(agent: string, items: Item[]): TraceRecord[] {
  return items.flatMap((i): TraceRecord[] => {
    if (i.kind !== 'tool' || i.status === 'running') return []
    const ok = i.status === 'done'
    const command = commandOf(i.name, i.input)
    const paths = pathsOf(i.name, i.input)
    const what = command ? runOf(command) : null
    const summary = i.output ? runSummary(i.output) : undefined
    return [{
      t: 'tool', ts: i.ts + (i.durationMs || 0), agent, id: i.id, name: i.name, input: inputLine(i.name, i.input), ok, ms: i.durationMs,
      ...(command ? { command } : {}),
      ...(paths.length ? { paths } : {}),
      ...(what && command ? { run: { what, passed: runPassed(ok, summary, command), summary } } : {}),
    }]
  })
}

const STATE: Record<CheckRun['state'], string> = {
  passed: 'passed',
  failed: 'failed',
  unknown: 'ran, but its result is not known',
  'not-run': 'was only listed, not run',
  stale: 'passed, but code changed after it',
}
const FILES_SHOWN = 20
const SAID_MAX = 6000

/** Forward slashes, and inside the project without its folder. */
function short(p: string, cwd: string): string {
  const flat = (s: string): string => s.replace(/\\/g, '/').replace(/\/+$/, '')
  const f = flat(p), root = flat(cwd)
  return root && f.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? f.slice(root.length + 1) : f
}

export interface StoppedFacts {
  /** The task's owner. */
  name: string
  agent: string
  taskId: string
  /** Why it was stopped, in plain words (overLimits, LoopWatch). */
  why: string
  /** Past a limit, as against going round in circles. */
  limit: boolean
  /** The owner's transcript since the task started. */
  items: Item[]
  cwd: string
  /** Its own checkout, when it has one. */
  copy?: { path: string; branch: string }
  /** What it had handed out itself, with where each stands. */
  out?: { id: string; to: string; title: string; status: string }[]
}

/** The report on a task the app stopped. */
export function stoppedReport(f: StoppedFacts): string {
  const e = evidenceOf(recordsOf(f.agent, f.items), 0, Number.MAX_SAFE_INTEGER)
  const said = f.items.filter((i): i is Extract<Item, { kind: 'assistant' }> => i.kind === 'assistant' && !!i.text.trim()).at(-1)?.text.trim()
  const parts: string[] = [
    `The app stopped this task because ${f.why}. It is not finished. ${f.name} did not get to report, so this is the app's own record of what it saw.`,
  ]
  if (said) {
    const text = said.length > SAID_MAX ? `…${said.slice(-SAID_MAX)}` : said
    parts.push(`**The last thing ${f.name} said**\n${redact(text).split('\n').map((l) => `> ${l}`).join('\n')}`)
  }
  if (e.changed.length) {
    const root = f.copy?.path || f.cwd
    const files = e.changed.slice(0, FILES_SHOWN).map((c) => `\`${short(c.path, root)}\`${c.edits > 1 ? ` (${c.edits} edits)` : ''}`)
    if (e.changed.length > FILES_SHOWN) files.push(`and ${e.changed.length - FILES_SHOWN} more`)
    // A few read best as a list; many as one paragraph, so how to go on stays in sight.
    parts.push(`**Files changed (${e.changed.length})**\n${files.length > 5 ? files.join(', ') : files.map((x) => `- ${x}`).join('\n')}${f.copy ? `\n\nThey are in its own copy of the project: \`${f.copy.path}\`, branch \`${f.copy.branch}\`. Nothing was merged.` : ''}`)
  }
  const runs = e.runs || []
  if (runs.length) parts.push(`**Checks it ran**\n${runs.map((r) => `- ${r.what}, \`${r.command.length > 160 ? `${r.command.slice(0, 159)}…` : r.command}\`: ${STATE[r.state]}${r.summary && r.state !== 'not-run' ? ` (${r.summary})` : ''}`).join('\n')}`)
  else if (e.changed.length) parts.push('**Checks it ran**\nNone were seen, so the changes are untested.')
  if (!said && !e.changed.length && !runs.length) {
    parts.push(`**What it left**\nNothing was said, no file was changed with its editing tools and no check was run${e.ran.length ? `. It ran ${e.ran.length} ${e.ran.length === 1 ? 'command' : 'commands'}, the last one \`${e.ran.at(-1)!.command.slice(0, 160)}\`` : ''}.`)
  } else if (e.ran.length > runs.length) parts.push('Commands it ran can change files too. Those are not listed here.')
  if (f.out?.length) parts.push(`**What it had handed out**\n${f.out.map((t) => `- ${t.id} to ${t.to}, "${t.title}": ${t.status}`).join('\n')}`)
  parts.push(`**To continue**\n${f.limit
    ? `Hand ${f.name} the rest as a new task and tell it to carry on from ${f.taskId}: its conversation and its files are as it left them. A narrower brief helps. If the work needs more room, the person can raise the limit in Settings, Models and allowance, Task limits.`
    : `It looked like the work was going round in circles, so the same brief would likely end the same way. Hand it out again with a narrower brief or a different approach. ${f.name}'s conversation and files are as it left them.`}`)
  return parts.join('\n\n')
}
