import { build, withCounts } from '../../src/renderer/src/components/chat/blocks'
import { factsIn, safeName, sayDone, type TaskInfo } from '../../src/renderer/src/components/chat/recap'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

// The line finished work folds into (src/renderer/src/components/chat/recap.ts): what the production logic says about
// a stretch of work from the rows the transcript already holds. Pure: no window, no store, no model. Every name, file
// and title below is invented.
export default async function progress65(c: Ctx) {
  const { check, same } = c
  let n = 0
  const id = (): string => `r${++n}`
  const at = (): { id: string; ts: number } => ({ id: id(), ts: 1_700_000_000_000 + n * 1000 })
  const user = (text = 'Please update the pricing page', extra: object = {}): Item => ({ ...at(), kind: 'user', text, ...extra }) as Item
  const reply = (text = 'Done.'): Item => ({ ...at(), kind: 'assistant', text }) as Item
  const tool = (name: string, input: object = {}, status: 'running' | 'done' | 'error' = 'done', extra: object = {}): Item =>
    ({ ...at(), kind: 'tool', name, input, status, output: 'OUTPUT-MUST-NOT-LEAK', ...extra }) as Item
  const read = (file = 'C:\\work\\northwind\\src\\prices.ts', status: 'running' | 'done' | 'error' = 'done'): Item => tool('Read', { file_path: file }, status)
  const edit = (file: string, status: 'running' | 'done' | 'error' = 'done'): Item => tool('Edit', { file_path: file }, status)
  const run = (command = 'node build.js', status: 'running' | 'done' | 'error' = 'done'): Item => tool('Bash', { command, description: 'Build the Harbor Audio bundle' }, status)
  const turn = (status: 'done' | 'interrupted' | 'error' = 'done', durationMs = 92_000): Item => ({ ...at(), kind: 'turn', status, durationMs }) as Item
  const delegate = (taskId: string, to: string, title: string): Item => ({ ...at(), kind: 'delegate', taskId, to, title, brief: 'BRIEF-MUST-NOT-LEAK sk-live-123' }) as Item
  const spawn = (name: string): Item => ({ ...at(), kind: 'spawn', agentId: 'agent-' + name, name, role: 'ROLE-MUST-NOT-LEAK', base: 'claude' }) as Item
  const thinking = (): Item => ({ ...at(), kind: 'thinking', text: 'THOUGHT-MUST-NOT-LEAK', durationMs: 4000 }) as Item
  const names = (id: string): string => ({ ada: 'Ada', ben: 'Ben', cy: 'Cy', dee: 'Dee' } as Record<string, string>)[id] || 'a teammate'
  const held = (items: Item[]) => {
    const { blocks, children } = build(items)
    withCounts(blocks, children)
    return factsIn(blocks)
  }
  const say = (items: Item[], tasks?: Map<string, TaskInfo>) => sayDone(held(items), tasks, names)
  const reads = (count: number): Item[] => Array.from({ length: count }, (_, i) => read(`C:\\work\\northwind\\src\\file${i}.ts`))

  // ───────────── reading is not editing ─────────────
  const mixed = [user(), ...reads(5), edit('C:\\work\\northwind\\src\\Pricing.tsx'), edit('C:\\work\\northwind\\src\\Checkout.tsx'), reply(), turn()]
  same('done line: one summary, most telling first', say(mixed), { title: 'Edited Pricing.tsx and Checkout.tsx, read 5 files', steps: 7, failed: 0 })
  same('done line: four files are counted, not listed', say([user(), ...reads(2), edit('a/A.ts'), edit('a/B.ts'), edit('a/C.ts'), edit('a/D.ts')]).title, 'Edited 4 files, read 2 files')
  same('done line: a new file is "wrote", and an edit and a new file together read as changed files', [say([tool('Write', { file_path: '/tmp/notes.md' })]).title, say([edit('x/A.ts'), tool('Write', { file_path: 'x/B.ts' })]).title], ['Wrote notes.md', 'Edited A.ts and B.ts'])
  same('done line: many repeats stay one phrase', say([...reads(60), ...Array.from({ length: 40 }, () => run())]).title, 'Ran 40 commands, read 60 files')
  const bs = String.fromCharCode(92)
  same('done line: the same file read again is one file, and every read is still a step', say([read('C:/work/n/a.ts'), read('c:' + bs + 'work' + bs + 'n' + bs + 'A.ts'), read('C:/work/n/a.ts'), read('C:/work/n/b.ts'), read('C:/work/n/c.ts')]), { title: 'Read 3 files', steps: 5, failed: 0 })
  same('done line: it stops at three things', say([...reads(2), edit('s/A.ts'), run(), tool('Grep', { pattern: 'x' }), tool('WebSearch', { query: 'q' }), tool('TodoWrite', {})]).title, 'Edited A.ts, ran a command, read 2 files and more')
  same('done line: bookkeeping is counted, and told only when there is nothing else', [say([...reads(2), tool('TodoWrite', {}), tool('mcp__team__roster', {})]), say([tool('TodoWrite', {})]).title], [{ title: 'Read 2 files', steps: 4, failed: 0 }, 'Updated the plan'])
  same('done line: nothing done, nothing said', say([user(), thinking(), thinking(), reply(), turn()]), { title: '', steps: 0, failed: 0 })
  same('done line: a step still running is not counted', say([...reads(3), read('C:\\work\\a.ts', 'running')]).steps, 3)

  // ───────────── nothing private reaches it ─────────────
  const secret = [
    user('My card number is 4111-SECRET'), thinking(),
    tool('Bash', { command: 'curl -H "Authorization: Bearer sk-live-123" https://internal.example/secret', description: 'Call the private billing service' }),
    tool('PowerShell', { command: 'Get-Content C:\\Users\\ada\\.ssh\\id_rsa' }), tool('Grep', { pattern: 'password=hunter2' }),
    tool('WebFetch', { url: 'https://example.test/reset?token=abc123' }), tool('Operator', { description: 'Opened the bank dashboard' }),
    tool('mcp__team__vault_read', { note: 'Private/Diary 2026' }), tool('mcp__social__post', { text: 'Launch tomorrow' }),
    edit('C:\\Users\\ada\\project\\.env.production'), edit('C:\\Users\\ada\\project\\credentials.json'), edit('/home/ada/app/keys/server.pem'), edit('C:\\Users\\ada\\project\\Pricing.tsx'),
    { ...at(), kind: 'permission', requestId: 'p', toolName: 'Bash', title: 'Run rm -rf /secret', detail: 'DETAIL-MUST-NOT-LEAK', status: 'pending' } as Item,
    { ...at(), kind: 'question', requestId: 'q', questions: [{ question: 'QUESTION-MUST-NOT-LEAK', options: [] }], status: 'pending' } as Item,
    { ...at(), kind: 'notice', level: 'error', text: 'NOTICE-MUST-NOT-LEAK C:\\Users\\ada' } as Item,
    delegate('t1', 'ada', 'Tidy the Northwind price table'), spawn('Scout'),
  ]
  const shown = say(secret, new Map([['t1', { status: 'done' }]]))
  const kept = JSON.stringify(held(secret).facts.map(({ of: _, ...f }) => f)) + JSON.stringify(shown)
  check('done line: no command, query, address, note name, output, thought, brief, role, question or notice text anywhere', !/sk-live|Bearer|internal\.example|hunter2|token=|bank dashboard|Diary|Launch tomorrow|OUTPUT-MUST|THOUGHT-MUST|BRIEF-MUST|ROLE-MUST|QUESTION-MUST|NOTICE-MUST|DETAIL-MUST|rm -rf|4111|id_rsa|\.ssh|C:\\\\Users|ada\\\\project/i.test(kept), kept)
  same('done line: a file that may hold a secret is not named, and the others keep only a file name', safeName('C:\\Users\\ada\\project\\.env.production') + '|' + safeName('/home/ada/app/keys/server.pem') + '|' + safeName('C:\\Users\\ada\\project\\Pricing.tsx') + '|' + safeName('C:\\work\\token-list.txt'), 'a private file|a private file|Pricing.tsx|a private file')
  same('done line: a long name is cut and a missing one is not invented', [safeName('x/' + 'a'.repeat(80) + '.ts')!.length, safeName(undefined), safeName(42), safeName('')], [48, undefined, undefined, undefined])

  // ───────────── success and failure, kept apart ─────────────
  same('done line: a failed step is never counted as one that got done', say([...reads(2), edit('s/A.ts'), edit('s/B.ts', 'error'), run('x', 'error'), run('y')]), { title: 'Edited A.ts, ran a command, read 2 files', steps: 4, failed: 2 })
  same('done line: nothing but failures says nothing got done', say([edit('a/A.ts', 'error'), edit('a/B.ts', 'error')]), { title: '', steps: 0, failed: 2 })
  same('done line: an error notice is a problem, an info notice is nothing', [say([...reads(4), { ...at(), kind: 'notice', level: 'error', text: 'x' } as Item]).failed, say([...reads(4), { ...at(), kind: 'notice', level: 'info', text: 'x' } as Item]).failed], [1, 0])
  const tasks = new Map<string, TaskInfo>([['t1', { status: 'done' }], ['t2', { status: 'failed' }], ['t3', { status: 'cancelled' }], ['t4', { status: 'interrupted' }], ['t5', { status: 'running' }], ['t6', { status: 'done', parentTaskId: 't1' }], ['t7', { status: 'done', parentTaskId: 't6' }], ['t8', { status: 'done' }]])
  const handed = [delegate('t1', 'ada', 'old'), delegate('t2', 'ben', 'old'), delegate('t3', 'cy', 'old'), delegate('t4', 'dee', 'old'), delegate('t5', 'dee', 'old')]
  same('done line: only tasks known to be finished count, with what they handed on, and nothing of anyone else', say(handed, tasks), { title: 'Finished 3 tasks', steps: 0, failed: 1 })
  same('done line: a task nothing is known about is not finished', say(handed).title, '')
  same('done line: reports are told when nothing else is there', say([{ ...at(), kind: 'peer', from: 'ada', tag: 'result', text: 'x', status: 'done', title: 'T' } as Item, { ...at(), kind: 'peer', from: 'ben', tag: 'result', text: 'x', status: 'done', title: 'T' } as Item]).title, 'Read 2 reports')
  same('done line: agents by name while there are few', [say([spawn('Scout')]).title, say([spawn('Scout'), spawn('Lens')]).title, say([spawn('A'), spawn('B'), spawn('C')]).title], ['Started Scout', 'Started Scout and Lens', 'Started 3 agents'])

  // ───────────── tools that are not steps of their own ─────────────
  same('done line: a step of another step, a handed-out task, a started agent and a browser call are counted by their own rows', say([
    ...reads(3),
    tool('Read', { file_path: 'x/y.ts' }, 'done', { parentId: 'parent-1' }),
    tool('mcp__team__assign_task', { to: 'ada', title: 'T', brief: 'B' }), tool('mcp__team__spawn_agent', { role: 'R' }), tool('mcp__team__browser', { action: 'open' }),
  ]).steps, 3)
  same('done line: a picture is one step, not two', say([...reads(3), tool('ImageGen', { prompt: 'a harbor' }), { ...at(), kind: 'image', path: 'C:\\work\\harbor.png' } as Item]), { title: 'Made an image or clip, read 3 files', steps: 4, failed: 0 })
  same('done line: a failed picture is a failure', say([...reads(4), tool('ImageGen', { prompt: 'a harbor' }, 'error')]).failed, 1)
  same('done line: browser steps are grouped by what they are', say(Array.from({ length: 4 }, () => ({ ...at(), kind: 'screen', surface: 'browser', action: 'click', label: 'Clicked Sign in', status: 'done' }) as Item)).title, 'Took 4 steps in the browser')

  // ───────────── a declined social request is the person's choice ─────────────
  const social = (output: string): Item => tool('mcp__team__social_call', {}, 'error', { output })
  same('done line: a declined social request is not counted as a failure', say([...reads(3), social('The person declined or the review expired. Nothing was sent. Do not repeat the action.')]).failed, 0)
  same('done line: a social request that really failed still counts as failed', say([...reads(3), social('The service did not confirm the result. The request may have gone through.')]).failed, 1)
}
