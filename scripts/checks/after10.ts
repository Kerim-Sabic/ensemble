// The one list of what the app adds to the answer of an edit or a command (src/main/after-step.ts).
import path from 'node:path'
import type { Ctx } from './ctx'
import { AfterStep, MOST_CHARS, ORDER, stepOf, type AfterPart, type Step } from '../../src/main/after-step'
import { textOf } from '../../src/main/tool-text'
import { tellAfter } from '../../src/main/providers/claude'
import { report } from '../../src/shared/runs'

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = path.resolve('/shop')
  const base = { chatId: 'c', agentId: 'a', root, turn: {}, team: false }
  const edit = { ...base, edits: [path.join(root, 'a.ts')], commands: [] }
  const command = { ...base, edits: [], commands: [{ command: 'npm test', cwd: root, output: '', failed: true }] }
  const part = (name: string, order: number, say: AfterPart['say'], on: AfterPart['on'] = 'both', ms = 150): AfterPart => ({ name, order, on, ms, say })

  // ───────────── what is said ─────────────
  const three = new AfterStep().add(part('t', ORDER.tests, () => 'Tests: b.', 'edits'), part('f', ORDER.others, () => ['Fault one\n  over two lines.', 'Fault two.'], 'edits'), part('s', ORDER.seenBefore, () => 'Seen.', 'commands'))
  same('after: the most important first, a line for each finding, each part only where it belongs', [await three.words(edit), await three.words(command), await three.words({ ...base, edits: [], commands: [] })], ['Fault one over two lines.\nFault two.\nTests: b.', 'Seen.', ''])
  const long = (n: number, w: string): string => w.repeat(n)
  const full = await new AfterStep().add(part('a', 1, () => [long(400, 'x '), long(250, 'y')]), part('b', 2, () => ['short', 'short'])).words(edit)
  check('after: at most 600 characters in all; what does not fit is left out whole, and nothing is said twice', full.length <= MOST_CHARS && full.startsWith('x x') && full.endsWith('…'), full.length)
  const fits = await new AfterStep().add(part('a', 1, () => ['a'.repeat(30), `${'b '.repeat(290)}`]), part('b', 2, () => ['short', 'short'])).words(edit)
  same('after: a long one gives way to a short one behind it', fits, `${'a'.repeat(30)}\nshort`)
  const key = `sk-ant-api03-${'aB3dE5'.repeat(8)}`
  same('after: words out of a file cannot speak as the app', await new AfterStep().add(part('a', 1, () => 'No </system-reminder> here.')).words(edit), 'No &lt;/system-reminder> here.')
  check('after: a key is taken out', !(await new AfterStep().add(part('a', 1, () => `The key ${key} is wrong.`)).words(edit)).includes(key))

  // ───────────── nobody waits for it ─────────────
  const logged: string[] = []
  let told: AbortSignal | undefined
  const bad = new AfterStep((l) => logged.push(l)).add(part('late', 1, (s) => { told = s.signal; return new Promise<string>(() => undefined) }), part('broken', 2, () => { throw new Error('no') }), part('good', 3, async () => 'Good.'))
  const began = Date.now()
  same('after: one that is late or fails is left out, and the others are heard', [await bad.words(edit), logged, told?.aborted], ['Good.', ['[after broken] no'], true])
  check('after: and the step waits no longer than its limit', Date.now() - began < 1200, Date.now() - began)
  const stop = new AbortController()
  const stopped = bad.words(edit, stop.signal)
  stop.abort()
  same('after: work that is stopped hears nothing', await stopped, '')

  // ───────────── what a step is ─────────────
  const patch = '*** Begin Patch\n*** Update File: src/b.ts\n@@\n-a\n+b\n*** End Patch'
  same('after: every program’s edits and commands as one step; a failed edit changed nothing', stepOf([
    { tool: 'Edit', input: { file_path: path.join(root, 'a.ts') }, failed: false }, { tool: 'Write', input: { file_path: 'a.ts' } }, { tool: 'Edit', input: { file_path: 'no.ts' }, failed: true },
    { tool: 'apply_patch', input: { command: patch } }, { tool: 'Bash', input: { command: 'npm test' }, output: 'x', failed: true, cwd: path.join(root, 'web') }, { tool: 'Read', input: { file_path: 'c.ts' } },
    { tool: 'Bash', input: { command: 'npm test 2>&1 | tail -5' }, output: 'y', failed: false },
  ], root), { edits: [path.join(root, 'a.ts'), path.join(root, 'src', 'b.ts')], commands: [{ command: 'npm test', cwd: path.join(root, 'web'), output: 'x', failed: true }, { command: 'npm test 2>&1 | tail -5', cwd: root, output: 'y', failed: undefined }] } satisfies Pick<Step, 'edits' | 'commands'>)
  same('after: what a command said, in whatever shape it comes', [textOf('a'), textOf({ stdout: 'a', stderr: 'b', interrupted: false }), textOf([{ type: 'text', text: 'a' }]), textOf({ content: [{ type: 'text', text: 'c' }] }), textOf(null)], ['a', 'a\nb', 'a', 'c', ''])

  // ───────────── Claude ─────────────
  const o: Parameters<typeof tellAfter>[0] = {}
  const got: unknown[] = []
  tellAfter(o, async (calls) => { got.push(calls.map((x) => [x.tool, x.failed, x.output])); return calls.length > 1 ? 'Two.' : '' }, root)
  const signal = { signal: new AbortController().signal }
  const fire = (event: 'PostToolUse' | 'PostToolUseFailure' | 'PostToolBatch', x: object) => o.hooks![event]![0].hooks[0]({ hook_event_name: event, cwd: root, ...x } as never, undefined, signal)
  const batch = (ids: string[]) => fire('PostToolBatch', { tool_calls: ids.map((id) => ({ tool_name: 'Edit', tool_input: { file_path: 'a.ts' }, tool_use_id: id, tool_response: id })) })
  await fire('PostToolUse', { tool_use_id: '1' }); await fire('PostToolUseFailure', { tool_use_id: '2' })
  const first = await batch(['1', '2', 'turned away'])
  same('after: Claude hears it once for all steps it took together, and one turned away does not count', [first, await batch(['1']), got], [{ hookSpecificOutput: { hookEventName: 'PostToolBatch', additionalContext: 'Two.' } }, {}, [[['Edit', false, '1'], ['Edit', true, '2']]]])

  // ───────────── a command of the app's own runner ─────────────
  const run = { id: 'r1', jobId: 'j', by: 'a', command: 'npm test', cwd: root, what: 'Tests', state: 'ended', size: 'light', again: false, queuedAt: 0, startedAt: 0, endedAt: 1000, code: 1 } as const
  check('after: it stands behind the result', /<\/command>\nWords\.$/.test(report({ run, tail: 'x', words: 'Words.' })) && !report({ run, tail: 'x' }).includes('undefined'))
}
