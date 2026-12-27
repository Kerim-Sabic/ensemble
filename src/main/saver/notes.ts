// What must not be lost when a conversation gets shorter, taken from the app's own record with no model: so it costs
// nothing, and the person's words and the brief stand word for word, where a summary would retell them.
//
// Given back to the agent right after a summary (claude-hooks.ts), told to a fresh conversation (hub freshStart), and
// kept in the chat's note in Cortex (hub writeChatNote), where later work finds it.
import type { Item } from '@shared/types'

export interface NotesInput {
  /** The agent's own rows, oldest first. */
  items: Item[]
  /** What the person wrote in this chat, oldest first. For the lead these are among its own rows. */
  person: string[]
  /** The task it is at work on, word for word. */
  task?: { id: string; title: string; brief: string }
  goal?: { text: string; doneWhen?: string }
  /** A file as it is now: changed at (ms), or null when it is gone. */
  stat?: (file: string) => number | null
}

export interface Notes {
  /** The person's words that read like a standing rule, and their latest messages, word for word. */
  rules: string[]
  asked: string[]
  task?: { id: string; title: string; brief: string }
  goal?: { text: string; doneWhen?: string }
  /** Files it changed, latest first, with when, and whether somebody changed them since. */
  files: { path: string; at: number; since: boolean; gone: boolean }[]
  /** The last run of each check, latest first. */
  checks: { command: string; ok: boolean; said: string }[]
  /** What it tried and what went wrong, where the same step has not worked since. */
  failed: { what: string; said: string }[]
  /** Points of its own plan that are not done. */
  open: string[]
  /** Where it said it was. */
  last: string
}

const EDITS = /^(Write|Edit|MultiEdit|NotebookEdit|apply_patch|FileChange|mcp__team__change_files|file_change|edit_file|write_file)$/i
const SHELL = /^(Bash|PowerShell|shell|local_shell|command_execution|exec_command)$/i
const CHECK = /\b(tests?|vitest|jest|pytest|mocha|tsc|typecheck|lint|eslint|build|check|cargo (?:test|build)|go (?:test|build))\b/i
/** English, German and Bosnian, the languages seen in use. What it misses still stands among the latest messages. */
const RULE = /\b(always|never|don'?t|do not|must|mustn'?t|instead|from now on|only|stop|no more|make sure|avoid|prefer|keep|without|remember|at most|at least|immer|nie(?:mals)?|nicht|kein\w*|muss|nur|statt|ab jetzt|ohne|höchstens|mindestens|uvijek|nikad\w*|nemoj\w*|mora\w*|samo|umjesto|od sada|bez|nije|ne)\b/i
const FAILED = /error|fail|exception|fatal|denied|refused|not found|no such|cannot|unable|✗|×/i

const one = (s: string, n: number): string => {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
const field = (o: unknown, ...keys: string[]): string => {
  for (const k of keys) {
    const v = (o as Record<string, unknown> | undefined)?.[k]
    if (typeof v === 'string' && v.trim()) return v
  }
  return ''
}

/** Sentences of the person's that read like a standing rule, word for word, latest last. Pasted material is not theirs. */
export function rulesIn(texts: string[]): string[] {
  const out = new Map<string, string>()
  for (const t of texts) {
    const own = String(t || '').replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/gi, ' ').replace(/```[\s\S]*?```/g, ' ')
    for (const raw of own.split(/(?<=[.!?])\s+|\n+/)) {
      const s = raw.trim()
      if (s.length < 8 || s.length > 400 || !RULE.test(s)) continue
      const key = s.toLowerCase()
      // Said again: the later place counts.
      out.delete(key)
      out.set(key, s)
    }
  }
  return [...out.values()]
}

export function notesFrom(i: NotesInput): Notes {
  const files = new Map<string, Notes['files'][number]>()
  const checks = new Map<string, Notes['checks'][number]>()
  const failed = new Map<string, Notes['failed'][number]>()
  let open: string[] = []
  let last = ''
  for (const it of i.items) {
    if (it.kind === 'assistant' && it.text.trim()) last = it.text.trim()
    if (it.kind !== 'tool' || it.parentId || it.status === 'running') continue
    const bad = it.status === 'error'
    if (it.name === 'TodoWrite' || it.name === 'Todo') {
      const todos = (it.input as { todos?: { content?: string; status?: string }[] } | undefined)?.todos
      if (Array.isArray(todos)) open = todos.filter((t) => t?.content && t.status !== 'completed').map((t) => one(t.content!, 160))
      continue
    }
    if (EDITS.test(it.name)) {
      const changes = (it.input as { changes?: { path?: string }[] } | undefined)?.changes
      const own = field(it.input, 'file_path', 'path', 'notebook_path')
      const paths = own ? [own] : Array.isArray(changes) ? changes.map((c) => c?.path || '').filter(Boolean) : []
      for (const p of paths) {
        const key = p.replace(/\\/g, '/').toLowerCase()
        if (bad) {
          failed.set(`edit ${key}`, { what: `Changing ${p}`, said: firstTrouble(it.output) })
          continue
        }
        failed.delete(`edit ${key}`)
        files.delete(key)
        files.set(key, { path: p, at: it.ts, since: false, gone: false })
      }
      continue
    }
    if (!SHELL.test(it.name)) continue
    const command = field(it.input, 'command', 'cmd')
    if (!command) continue
    const key = one(command, 400)
    if (CHECK.test(command)) {
      checks.delete(key)
      checks.set(key, { command: one(command, 200), ok: !bad, said: bad ? firstTrouble(it.output) : one(lastLine(it.output), 160) })
    }
    failed.delete(key)
    if (bad) failed.set(key, { what: one(command, 200), said: firstTrouble(it.output) })
  }
  for (const f of files.values()) {
    const now = i.stat?.(f.path)
    if (now === null) f.gone = true
    // A step's row carries when it began; writing a file takes a moment.
    else if (typeof now === 'number' && now > f.at + 60_000) f.since = true
  }
  const said = i.person.map((t) => t.trim()).filter(Boolean)
  return {
    rules: rulesIn(said),
    asked: said,
    task: i.task,
    goal: i.goal,
    files: [...files.values()].reverse(),
    checks: [...checks.values()].reverse(),
    // A failed check is already said there.
    failed: [...failed.values()].reverse().filter((f) => ![...checks.values()].some((c) => c.command === f.what)),
    open,
    last,
  }
}

const lastLine = (s: string | undefined): string => (s || '').trimEnd().split('\n').pop() || ''
function firstTrouble(output: string | undefined): string {
  const lines = (output || '').split('\n').map((l) => l.trim()).filter(Boolean)
  return one(lines.find((l) => FAILED.test(l)) || lines[0] || 'no output', 200)
}

/** What an agent may be handed back at most, in characters: about 3,000 tokens, a fiftieth of what a summary frees. */
export const HAND_BACK = 9000

/**
 * The notes as an agent reads them, or '' when there is nothing. What was said word for word comes first and is
 * never cut in the middle without a sign; lists give up their oldest entries first.
 */
export function handBack(n: Notes, most = HAND_BACK): string {
  const out: string[] = []
  let room = most
  const add = (head: string, lines: string[], share: number): void => {
    let mine = Math.min(room, share)
    const taken: string[] = []
    for (const l of lines) {
      if (l.length + 1 > mine) break
      taken.push(l)
      mine -= l.length + 1
      room -= l.length + 1
    }
    if (!taken.length) return
    out.push(head, ...taken, ...(taken.length < lines.length ? [`(${lines.length - taken.length} older not shown)`] : []), '')
    room -= head.length + 25
  }
  const cut = (s: string, m: number): string => (s.length <= m ? s : `${s.slice(0, m)}\n[… ${s.length - m} more characters]`)
  if (n.task) {
    const brief = cut(n.task.brief, 3500)
    out.push(`Your task ${n.task.id}, "${one(n.task.title, 120)}", word for word:`, brief, '')
    room -= brief.length + 160
  }
  if (n.goal) add('The goal:', [`- ${one(n.goal.text, 500)}${n.goal.doneWhen ? ` (done when: ${one(n.goal.doneWhen, 300)})` : ''}`], 900)
  add('What the person said that still holds, word for word, latest first:', [...n.rules].reverse().map((r) => `- "${r}"`), 2500)
  const rules = new Set(n.rules.map((r) => r.toLowerCase()))
  add('Their latest messages, word for word, latest first:', [...n.asked].reverse().filter((a) => !rules.has(a.toLowerCase())).slice(0, 6).map((a) => `- "${cut(a, 900)}"`), 2200)
  add('Open points of your plan:', n.open.map((o) => `- ${o}`), 900)
  add('Files you changed, latest first:', n.files.slice(0, 40).map((f) => `- ${f.path}${f.gone ? ' (gone now)' : f.since ? ' (changed again since, not by your editing tools: read it before you change it)' : ''}`), 1600)
  add('Checks, last run of each, latest first:', n.checks.slice(0, 10).map((c) => `- ${c.ok ? 'passed' : 'FAILED'}: ${c.command}${c.said ? ` → ${c.said}` : ''}`), 1400)
  add('Tried, and did not work:', n.failed.slice(0, 8).map((f) => `- ${f.what} → ${f.said}`), 1200)
  return out.join('\n').trim()
}

/** The parts of a chat's note in Cortex that a later chat needs: rules, checks and what failed. Markdown lines. */
export function noteSections(n: Notes): string[] {
  const quote = n.rules.slice(-12).map((r) => `- "${one(r, 400)}"`)
  return [
    ...(quote.length ? ['', '## Said by the person, word for word', ...quote] : []),
    ...(n.checks.length ? ['', '## How it was checked', ...n.checks.slice(0, 8).map((c) => `- \`${c.command.replace(/`/g, "'")}\`: ${c.ok ? 'passed' : 'failed'}`)] : []),
    ...(n.failed.length ? ['', '## Tried, and did not work', ...n.failed.slice(0, 8).map((f) => `- \`${f.what.replace(/`/g, "'")}\`: ${f.said}`)] : []),
  ]
}
