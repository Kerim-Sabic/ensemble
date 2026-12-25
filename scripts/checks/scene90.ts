import type { Ctx } from './ctx'
import type { Item } from '../../src/shared/types'
import type { StepLive } from '../../src/shared/live'
import { countRows, editRows, editSoFar, foldRows, type EditRow } from '../../src/renderer/src/lib/edit-rows'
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

  const blank = row(1, { kind: 'thinking', text: '', streaming: true })
  const reply = row(1, { kind: 'assistant', text: '', streaming: true })
  c.same('scene: a thought or an answer without its first word hides nothing', [blank, reply].map((r) => sceneOf([task, r])?.kind), ['note', 'note'])
  c.same('scene: with its first word it shows, though the words themselves go another way', [blank, reply].map((r) => pick(sceneOf([task, r], { wrote: (x) => x === r.id }), 'kind', 'of', 'streaming')), [{ kind: 'words', of: 'thinking', streaming: true }, { kind: 'words', of: 'answer', streaming: true }])
  c.same('scene: and with nothing before it, it thinks', pick(sceneOf([reply]), 'kind', 'of'), { kind: 'words', of: 'thinking' })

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
  const paged = sceneOf([{ kind: 'tool', id: 'p1', ts: 1, name: 'WebSearch', input: { query: 'https://b.example/plans', reading: true, opened: 'https://b.example/plans' }, status: 'running' } as never], {})
  c.same('scene: a page ChatGPT opens with its search tool is a page, not a search for its address', paged?.kind === 'web' ? paged.asks.map((a) => [a.query, a.url]) : paged, [[undefined, 'https://b.example/plans']])
  c.same('scene: searches and pages of one piece of research stand together', web?.kind === 'web' ? web.asks.map((a) => [a.query || a.url, a.running, a.results.length]) : web, [['pricing', false, 2], ['https://a.example/1', true, 0]])

  // ---- a page put on show ----
  const put = tool(8, 'mcp__team__show_result', { title: 'Pricing page', path: 'site/index.html' }, 'On show.')
  c.same('scene: a page put on show is a picture of it, once there is one, and until then what led to it', [pick(sceneOf([task, wrote, put], { shownAs: () => 'C:/looks/1.png' }), 'kind', 'path', 'title'), sceneOf([task, wrote, put])?.kind], [{ kind: 'picture', path: 'C:/looks/1.png', title: 'Pricing page' }, 'code'])
  c.same('scene: a web step without a page or a search opens no empty window', sceneOf([task, wrote, tool(9, 'mcp__team__social_call', { action: 'x' }, 'ok')])?.kind, 'code')

  const noted = row(39, { kind: 'peer', from: 'm', tag: 'result', title: 'Build the page', text: 'Outcome: done\n\nNote from the app: this work is on branch `task/t1` in its own worktree (C:/x). The user reviews it and merges it into `main`, so do not merge it yourself.' })
  c.same('scene: a report shows without what the app tells the lead about its copy', pick(sceneOf([noted]), 'text'), { text: 'Outcome: done' })
  // ---- under a chat that shows the words ----
  const back = row(40, { kind: 'peer', from: 'm', tag: 'task-result', title: 'Build the page', text: 'Outcome: done' })
  const mind = row(41, { kind: 'thinking', text: 'Do the pieces fit?', streaming: true })
  const said = row(42, { kind: 'assistant', text: 'Got it.' })
  c.same('scene: beside the chat its answer is not said again', sceneOf([row(0, { kind: 'user', text: 'Build the page' }), said], { steps: true, before: true }), null)
  c.same('scene: beside the chat, before its first step, it shows what it thinks', pick(sceneOf([task, wrote, back, mind, said], { steps: true, before: true }), 'kind', 'of', 'text'), { kind: 'words', of: 'thinking', text: 'Do the pieces fit?' })
  c.same('scene: and until it thinks, the report it was given', pick(sceneOf([task, wrote, back], { steps: true, before: true }), 'kind', 'text'), { kind: 'note', text: 'Outcome: done' })
  c.same('scene: what it made stays while it thinks about the next step', sceneOf([task, wrote, mind], { steps: true, before: true })?.kind, 'code')
  c.same('scene: a line under a chat shows no thoughts and no reports', [sceneOf([task, wrote, back], { steps: true }), sceneOf([task, mind], { steps: true })], [null, null])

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

  // ---- an edit, line by line ----
  const say = (rows: EditRow[]): string => rows.map((r) => `${r.sign || (r.ahead ? '.' : ' ')}${r.text}${r.here ? '|' : ''}`).join('\n')
  const five = 'const a = 1\nconst b = 2\n\nrun(a, b)\n}'
  c.same('edit: only the line that changed is marked', say(editRows(five, five.replace('b = 2', 'b = 3'))), ' const a = 1\n-const b = 2\n+const b = 3\n \n run(a, b)\n }')
  c.same('edit: a line put in between is all that is new', say(editRows('a\nb\n', 'a\nx\nb\n')), ' a\n+x\n b')
  c.same('edit: what goes stands before what comes', say(editRows('one\ntwo\nthree', 'eins\nzwei\nthree')), '-one\n-two\n+eins\n+zwei\n three')
  c.same('edit: nothing changed, all gone, all new', [countRows(editRows(five, five)), countRows(editRows('a\nb', '')), countRows(editRows('', 'a\nb\n'))], [{ plus: 0, minus: 0 }, { plus: 0, minus: 2 }, { plus: 2, minus: 0 }])
  const many = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
  c.same('edit: a long stretch that stays is left out, a few lines around the change are not', say(foldRows(editRows(many, many.replace('line 20', 'LINE 20')))), '@17 lines the same\n line 17\n line 18\n line 19\n-line 20\n+LINE 20\n line 21\n line 22\n line 23\n@6 lines the same')
  c.same('edit: before the new text begins the old one stands there as it is', say(editSoFar('a\nb', '')), ' a\n b|')
  c.same('edit: while a line is only typed again it stays plain, and the rest waits', say(editSoFar(five, 'const a = 1\ncon')), ' const a = 1\n const b = 2|\n.\n.run(a, b)\n.}')
  c.same('edit: once it reads differently the old line goes and the new one comes', say(editSoFar(five, 'const a = 1\nconst b = 3')), ' const a = 1\n-const b = 2\n+const b = 3|\n.\n.run(a, b)\n.}')
  c.same('edit: a new line takes nothing away', say(editSoFar(five, 'const a = 1\n// both\nconst b = 2\n')), ' const a = 1\n+// both\n const b = 2|\n.\n.run(a, b)\n.}')
  c.same('edit: a bracket further down is not taken for the one being typed', say(editSoFar('if (x) {\n  go()\n}', 'if (x) {\n  if (y) {\n  }\n')), ' if (x) {\n+  if (y) {\n+  }|\n.  go()\n.}')
  let seed = 7
  const dice = (max: number): number => (seed = (seed * 48271) % 2147483647) % max
  const wrong: string[] = []
  for (let k = 0; k < 400; k++) {
    const words = ['alpha', 'beta', '}', '', 'gamma()', 'x']
    const from = Array.from({ length: dice(9) + 1 }, () => words[dice(6)])
    const to = from.flatMap((l) => (dice(4) ? [l] : dice(2) ? [] : [l, words[dice(6)]]))
    const read = (rows: EditRow[], skip: '+' | '-'): string => rows.filter((r) => r.sign !== skip && !(skip === '-' && r.ahead)).map((r) => r.text).join('\n')
    const done = editRows(from.join('\n') + '\n', to.join('\n') + '\n')
    const half = editSoFar(from.join('\n') + '\n', to.join('\n') + '\n')
    if (to.length && [done, half].some((rows) => read(rows, '+') !== from.join('\n') || read(rows, '-') !== to.join('\n'))) wrong.push(JSON.stringify([from, to]))
  }
  c.same('edit: 400 made-up edits read back as exactly the old and the new text', wrong.slice(0, 2), [])
  const kept = tool(9, 'Edit', { file_path: 'b.ts', old_string: five, new_string: five.replace('b = 2', 'b = 3') }, 'ok')
  const both = tool(9, 'Edit', { file_path: 'b.ts', edits: [{ oldText: 'a\nb', newText: 'a\nc' }, { oldText: 'x', newText: 'x\ny' }] }, 'ok')
  c.same('edit: lines that only stand around the change are not counted', [changeOf(kept), changeOf(both)], [{ plus: 1, minus: 1 }, { plus: 2, minus: 1 }])
  const typing = sceneOf([tool(9, 'Edit', undefined)], { live: () => ({ kind: 'file', path: 'b.ts', change: 'edit', text: 'const a = 1\nconst b = 3', lines: 2, old: five, oldLines: 5 }) })
  c.same('edit: the window shows it in place while it is written', typing?.kind === 'code' && typing.rows ? countRows(typing.rows) : null, { plus: 1, minus: 1 })
  const ends = sceneOf([tool(9, 'Edit', undefined)], { live: () => ({ kind: 'file', path: 'b.ts', change: 'edit', text: 'z', lines: 900, old: five, oldLines: 700 }) })
  c.same('edit: of a very long one only the ends are there, so it is not laid side by side', pick(ends, 'rows', 'lines', 'oldLines'), { rows: undefined, lines: 900, oldLines: 700 })
}
