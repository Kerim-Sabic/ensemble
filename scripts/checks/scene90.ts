import type { Ctx } from './ctx'
import type { Item } from '../../src/shared/types'
import type { StepLive } from '../../src/shared/live'
import { changeOf, passed, plusMinus, resultsIn, sceneOf, trailOf, type Scene } from '../../src/renderer/src/lib/scene'

// What an agent's window shows at one moment, from made-up rows.
export default async function checks(c: Ctx): Promise<void> {
  let n = 0
  const T = 1_800_000_000_000
  const at = (sec: number): number => T + sec * 1000
  const row = (sec: number, rest: object): Item => ({ id: `r${++n}`, ts: at(sec), ...rest }) as Item
  const tool = (sec: number, name: string, input: unknown, output?: string, more: object = {}): Item => row(sec, { kind: 'tool', name, input, output, status: output === undefined ? 'running' : 'done', ...(output === undefined ? {} : { durationMs: 4000 }), ...more })
  const live = (map: Record<string, StepLive>) => (id: string): StepLive | undefined => map[id]
  const pick = (s: Scene | null, ...keys: string[]): unknown => (s ? Object.fromEntries(keys.map((k) => [k, (s as unknown as Record<string, unknown>)[k]])) : null)
  const names = { nameOf: (x: string): string => ({ m: 'Main', l: 'Lead' })[x] || x }

  const task = row(0, { kind: 'peer', from: 'l', tag: 'task', title: 'Build the page', text: 'Three tiers.' })
  c.same('scene: a new task shows what was asked', pick(sceneOf([task], names), 'kind', 'title', 'about', 'text'), { kind: 'note', title: 'Build the page', about: 'Task from Lead', text: 'Three tiers.' })
  const think = row(1, { kind: 'thinking', text: 'Hm', streaming: true })
  c.same('scene: thoughts show while there is nothing else', pick(sceneOf([task, think], names), 'kind', 'of', 'streaming'), { kind: 'words', of: 'thinking', streaming: true })

  // ---- a file ----
  const write = tool(3, 'Write', undefined)
  const half: StepLive = { kind: 'file', path: 'src/a.ts', change: 'write', text: 'one\ntw', lines: 2 }
  c.same('scene: a file shows while it is written', pick(sceneOf([task, think, write], { live: live({ [write.id]: half }) }), 'kind', 'path', 'text', 'lines', 'writing'), { kind: 'code', path: 'src/a.ts', text: 'one\ntw', lines: 2, writing: true })
  c.same('scene: before its first letter the window keeps what it had', pick(sceneOf([task, think, write]), 'kind', 'of'), { kind: 'words', of: 'thinking' })
  const wrote = tool(3, 'Write', { file_path: 'src/a.ts', content: 'one\ntwo\n' }, 'File created')
  const read = tool(8, 'Read', { file_path: 'b.ts' })
  c.same('scene: a finished file stays until the next thing has something to show', pick(sceneOf([task, wrote, read]), 'kind', 'path', 'writing', 'lines'), { kind: 'code', path: 'src/a.ts', writing: false, lines: 2 })
  const long = tool(3, 'Write', { file_path: 'big.ts', content: 'x\n'.repeat(1000) + '\n… 9000 more characters' }, 'ok')
  c.same('scene: a long file keeps the end that was seen, not the cut start', pick(sceneOf([long], { live: live({ [long.id]: { kind: 'file', path: 'big.ts', change: 'write', text: 'the end', lines: 5500 } }) }), 'text', 'lines'), { text: 'the end', lines: 5500 })
  c.same('scene: the lines of a cut file are not claimed', changeOf(long), null)
  const readDone = tool(8, 'Read', { file_path: 'b.ts' }, '    41\tconst a = 1\n    42\tconst b = 2\n\n<system-reminder>secret notes</system-reminder>')
  c.same('scene: a file being read shows with its own line numbers, without the notes to the model', sceneOf([task, wrote, readDone]), { kind: 'file', id: readDone.id, path: 'b.ts', text: 'const a = 1\nconst b = 2', first: 41 })
  const edit = tool(9, 'Edit', { file_path: 'b.ts', old_string: 'a\nb', new_string: 'c' }, 'ok')
  c.same('scene: an edit shows both sides', pick(sceneOf([edit]), 'change', 'text', 'old', 'lines', 'oldLines'), { change: 'edit', text: 'c', old: 'a\nb', lines: 1, oldLines: 2 })
  const patch = tool(9, 'FileChange', { summary: 'a', changes: [{ path: 'a.ts', kind: 'update' }, { path: 'n.ts', kind: 'add' }] }, 'done')
  c.same('scene: a change without its text lists the files', pick(sceneOf([patch]), 'kind', 'title', 'rows'), { kind: 'found', title: 'Changed 2 files', rows: ['Changed  a.ts', 'New  n.ts'] })
  const diffed = tool(9, 'FileChange', { changes: [{ path: 'a.ts', kind: 'update', diff: '@@ -1 +1,2 @@\n-a\n+b\n+c' }] }, 'done')
  c.same('scene: a patch counts its lines', [pick(sceneOf([diffed]), 'kind', 'change', 'lines', 'oldLines'), changeOf(diffed), plusMinus('--- a\n+++ b\n+x')], [{ kind: 'code', change: 'patch', lines: 2, oldLines: 1 }, { plus: 2, minus: 1 }, { plus: 1, minus: 0 }])

  // ---- a terminal ----
  const run = tool(10, 'Bash', undefined)
  c.same('scene: a command shows while it is written', pick(sceneOf([task, run], { live: live({ [run.id]: { kind: 'input', text: 'npm te', title: 'Run the tests' } }) }), 'kind', 'command', 'state', 'about'), { kind: 'terminal', command: 'npm te', state: 'writing', about: 'Run the tests' })
  const going = tool(10, 'Bash', { command: 'npm test' }, undefined, { wroteMs: 1000 })
  c.same('scene: then what it prints', pick(sceneOf([going], { live: live({ [going.id]: { kind: 'output', text: ' ✓ a' } }) }), 'command', 'output', 'state', 'since'), { command: 'npm test', output: ' ✓ a', state: 'running', since: at(11) })
  const ok = tool(10, 'Bash', { command: 'npm test' }, '\u001b[32m ✓ a\u001b[0m\n Tests  14 passed (14)\n', { wroteMs: 1000 })
  c.same('scene: and how it ended, in plain text', pick(sceneOf([ok]), 'output', 'state', 'ms', 'sum'), { output: ' ✓ a\n Tests  14 passed (14)', state: 'done', ms: 3000, sum: 'Tests  14 passed (14)' })
  const bad = tool(10, 'Bash', { command: 'npm test' }, ' Tests  2 failed | 12 passed (14)', { status: 'error' })
  c.same('scene: a failed run says so', pick(sceneOf([bad]), 'state', 'sum'), { state: 'failed', sum: 'Tests  2 failed | 12 passed (14)' })
  c.same('scene: counts are said shortly', [passed('Tests  14 passed (14)'), passed('Tests  2 failed | 12 passed'), passed('0 failed, 9 passed'), passed('built in 2 s'), passed(undefined)], ['14 passed', '2 failed', '9 passed', undefined, undefined])

  // ---- the web ----
  const out = 'Web search results for query: "x"\n\nLinks: [{"title":"A \\"good\\" page","url":"https://a.example/1"},{"title":"B","url":"https://b.example"}]\n\nSummary'
  c.same('scene: what a search found', resultsIn(out), [{ title: 'A "good" page', url: 'https://a.example/1' }, { title: 'B', url: 'https://b.example' }])
  const web = sceneOf([task, tool(1, 'WebSearch', { query: 'pricing' }, out), tool(6, 'WebFetch', { url: 'https://a.example/1' })])
  c.same('scene: searches and pages of one piece of research stand together', web?.kind === 'web' ? web.asks.map((a) => [a.query || a.url, a.running, a.results.length]) : web, [['pricing', false, 2], ['https://a.example/1', true, 0]])

  // ---- the team ----
  const writing = sceneOf([task, wrote], { live: live({ h1: { kind: 'input', text: 'Make it', title: 'The page', to: 'Main' } }), hidden: { id: 'h1', name: 'mcp__team__assign_task' } })
  c.same('scene: a brief shows while it is written', pick(writing, 'kind', 'title', 'about', 'to', 'writing'), { kind: 'note', title: 'The page', about: 'Writing a brief for', to: 'Main', writing: true })
  const gave = row(20, { kind: 'delegate', taskId: 't1', to: 'm', title: 'The page', brief: 'Make it' })
  c.same('scene: and who it went to', pick(sceneOf([task, gave], names), 'about', 'title', 'text'), { about: 'Handed to Main', title: 'The page', text: 'Make it' })
  const need = row(21, { kind: 'permission', requestId: 'q', toolName: 'Bash', title: 'Push', status: 'pending' })
  c.same('scene: what waits for the person comes first', pick(sceneOf([wrote, need]), 'kind', 'id'), { kind: 'need', id: need.id })
  c.check('scene: once answered it is gone', sceneOf([wrote, { ...need, status: 'allowed' } as Item])?.kind === 'code')
  const helper = tool(30, 'Agent', { description: 'Read the docs', prompt: 'Read' })
  const kid = tool(31, 'Read', { file_path: 'x/docs.md' }, 'text', { parentId: helper.id })
  c.same('scene: a helper shows its own steps', pick(sceneOf([helper, kid]), 'kind', 'title', 'rows'), { kind: 'found', title: 'Read the docs', rows: ['Read docs.md'] })

  // ---- going back in time ----
  const past = [task, tool(10, 'Write', { file_path: 'a.ts', content: 'abcdefghij' }, 'ok', { durationMs: 10_000 }), tool(30, 'Bash', { command: 'npm test' }, 'one\ntwo\nthree\nfour\n', { durationMs: 10_000, wroteMs: 2000 }), row(50, { kind: 'assistant', text: 'Done.' })]
  c.same('scene: half way through writing, half of the file is there', pick(sceneOf(past, { at: at(15) }), 'text', 'writing'), { text: 'abcde', writing: true })
  c.same('scene: a command half way through has printed part of it, in whole lines', pick(sceneOf(past, { at: at(36) }), 'command', 'output', 'state'), { command: 'npm test', output: 'one\ntwo\n', state: 'running' })
  c.same('scene: later rows do not show earlier', [sceneOf(past, { at: at(5) })?.kind, sceneOf(past, { at: at(49) })?.kind, sceneOf(past, { at: at(51) })?.kind], ['note', 'terminal', 'words'])
  c.same('scene: before anything there is nothing', sceneOf(past, { at: at(-5) }), null)

  // ---- the steps in a line each ----
  const trail = trailOf([task, tool(1, 'Read', { file_path: 'a' }, 'x'), tool(2, 'Read', { file_path: 'b' }, 'x'), tool(3, 'TodoWrite', { todos: [] }, 'ok'), wrote, ok, bad, going])
  c.same('scene: the steps so far, reads in one line, with what came of each', trail.map((m) => [m.text, m.note, m.state]), [
    ['Read 2 files', undefined, 'done'], ['Wrote a.ts', '+2', 'done'], ['Ran npm test', '14 passed', 'done'], ['Ran npm test', '2 failed', 'failed'], ['Running npm test', undefined, 'running'],
  ])
  c.check('scene: an odd row never breaks it', [null, 5, { file_path: 7, content: [] }, { edits: [null, 3] }, { changes: [null] }].every((input) => { sceneOf([tool(1, 'Write', input, 'x'), tool(2, 'Bash', input), tool(3, 'FileChange', input, '')]); trailOf([tool(1, 'Edit', input, 'x')]); return true }))
}
