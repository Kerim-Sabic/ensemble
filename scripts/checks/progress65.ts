import { build, keepSame, withCounts } from '../../src/renderer/src/components/chat/blocks'
import { MIN_STEPS, present, recapsOf, safeName, withRecaps, type RecapBlock, type TaskInfo } from '../../src/renderer/src/components/chat/recap'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

// The work recap in the transcript (src/renderer/src/components/chat/recap.ts): what the production logic says
// about a run from the rows the transcript already holds. Pure: no window, no store, no model. Every name,
// file and title below is invented.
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
  const blocksOf = (items: Item[]) => {
    const { blocks, children } = build(items)
    withCounts(blocks, children)
    return blocks
  }
  const recapsFor = (items: Item[], busy = false) => recapsOf(blocksOf(items), busy)
  const viewOf = (items: Item[], busy = false, tasks?: Map<string, TaskInfo>) => {
    const r = recapsFor(items, busy)
    return r.length ? present(r[r.length - 1], tasks, names) : null
  }
  const reads = (count: number): Item[] => Array.from({ length: count }, (_, i) => read(`C:\\work\\northwind\\src\\file${i}.ts`))

  // ───────────── a short, simple answer gets no row ─────────────
  same('a reply with nothing else has no recap', recapsFor([user(), reply(), turn()]).length, 0)
  same('a couple of steps is still a short answer', recapsFor([user(), ...reads(2), reply(), turn()]).length, 0)
  same('thinking alone is not work', recapsFor([user(), thinking(), thinking(), thinking(), thinking(), thinking(), reply(), turn()]).length, 0)
  same('a run shows up at four finished steps', [recapsFor([user(), ...reads(MIN_STEPS - 1), turn()]).length, recapsFor([user(), ...reads(MIN_STEPS), turn()]).length], [0, 1])
  same('steps still running do not count towards it', recapsFor([user(), ...reads(3), read('C:\\work\\a.ts', 'running')]).length, 0)

  // ───────────── reading is not editing ─────────────
  const mixed = [user(), ...reads(5), edit('C:\\work\\northwind\\src\\Pricing.tsx'), edit('C:\\work\\northwind\\src\\Checkout.tsx'), reply(), turn()]
  const v = viewOf(mixed)!
  same('reads are one grouped line, edits another, in the order they happened', v.lines.map((l) => [l.kind, l.text]), [['read', 'Read 5 files'], ['edit', 'Edited Pricing.tsx and Checkout.tsx']])
  same('only edits are marked as a win', v.lines.map((l) => l.tone), ['info', 'win'])
  same('every finished step counts once', v.steps, 7)
  same('a finished run reads as one summary, most telling first', v.title, 'Edited Pricing.tsx and Checkout.tsx, read 5 files')
  same('its length is the turn\'s own', v.durationMs, 92_000)
  const four = [user(), ...reads(2), edit('a/A.ts'), edit('a/B.ts'), edit('a/C.ts'), edit('a/D.ts'), turn()]
  same('four files are counted and the first few named', viewOf(four)!.lines.find((l) => l.kind === 'edit'), {
    key: 'edit', tone: 'win', kind: 'edit', text: 'Edited 4 files', detail: 'A.ts, B.ts, C.ts…', jump: { item: four[6].id }, at: 5,
  })
  const wrote = viewOf([user(), ...reads(3), tool('Write', { file_path: '/tmp/notes.md' }), turn()])!
  same('a new file is "wrote", and an edit and a new file together read as changed files', [wrote.lines.at(-1)!.text, viewOf([user(), ...reads(2), edit('x/A.ts'), tool('Write', { file_path: 'x/B.ts' }), turn()])!.lines.at(-1)!.text], ['Wrote notes.md', 'Edited A.ts and B.ts'])
  same('many repeats stay one line', viewOf([user(), ...reads(60), ...Array.from({ length: 40 }, () => run()), turn()])!.lines.map((l) => l.text), ['Read 60 files', 'Ran 40 commands'])
  const five = [user(), ...reads(5), turn()]
  same('the jump goes to the latest of a group', viewOf(five)!.lines[0].jump, { item: five[5].id })

  const bs = String.fromCharCode(92)
  const rereads = [user(), read('C:/work/n/a.ts'), read('c:' + bs + 'work' + bs + 'n' + bs + 'A.ts'), read('C:/work/n/a.ts'), read('C:/work/n/b.ts'), read('C:/work/n/c.ts'), turn()]
  same('the same file read again is one file, and every read is still a step', [viewOf(rereads)!.lines[0].text, viewOf(rereads)!.steps], ['Read 3 files', 5])

  // ───────────── nothing private reaches it ─────────────
  const secret = viewOf([
    user('My card number is 4111-SECRET'), thinking(),
    tool('Bash', { command: 'curl -H "Authorization: Bearer sk-live-123" https://internal.example/secret', description: 'Call the private billing service' }),
    tool('PowerShell', { command: 'Get-Content C:\\Users\\ada\\.ssh\\id_rsa' }), tool('Grep', { pattern: 'password=hunter2' }),
    tool('WebFetch', { url: 'https://example.test/reset?token=abc123' }), tool('Operator', { description: 'Opened the bank dashboard' }),
    tool('mcp__team__vault_read', { note: 'Private/Diary 2026' }), tool('mcp__social__post', { text: 'Launch tomorrow' }),
    edit('C:\\Users\\ada\\project\\.env.production'), edit('C:\\Users\\ada\\project\\credentials.json'), edit('/home/ada/app/keys/server.pem'), edit('C:\\Users\\ada\\project\\Pricing.tsx'),
    { ...at(), kind: 'permission', requestId: 'p', toolName: 'Bash', title: 'Run rm -rf /secret', detail: 'DETAIL-MUST-NOT-LEAK', status: 'pending' } as Item,
    { ...at(), kind: 'question', requestId: 'q', questions: [{ question: 'QUESTION-MUST-NOT-LEAK', options: [] }], status: 'pending' } as Item,
    { ...at(), kind: 'notice', level: 'error', text: 'NOTICE-MUST-NOT-LEAK C:\\Users\\ada' } as Item,
    delegate('t1', 'ada', 'Tidy the Northwind price table'),
  ], true)!
  const everything = JSON.stringify(secret)
  check('no command, query, address, note name, output, thought, brief, role, question or notice text anywhere', !/sk-live|Bearer|internal\.example|hunter2|token=|bank dashboard|Diary|Launch tomorrow|OUTPUT-MUST|THOUGHT-MUST|BRIEF-MUST|ROLE-MUST|QUESTION-MUST|NOTICE-MUST|DETAIL-MUST|rm -rf|4111|id_rsa|\.ssh|C:\\\\Users|ada\\\\project/i.test(everything), everything)
  same('a file that may hold a secret is not named, and the others keep only a file name', safeName('C:\\Users\\ada\\project\\.env.production') + '|' + safeName('/home/ada/app/keys/server.pem') + '|' + safeName('C:\\Users\\ada\\project\\Pricing.tsx') + '|' + safeName('C:\\work\\token-list.txt'), 'a private file|a private file|Pricing.tsx|a private file')
  same('a long name is cut and a missing one is not invented', [safeName('x/' + 'a'.repeat(80) + '.ts')!.length, safeName(undefined), safeName(42), safeName('')], [48, undefined, undefined, undefined])
  same('the edit line names the one safe file and counts the private ones', secret.lines.find((l) => l.kind === 'edit')?.text, 'Edited a private file and Pricing.tsx')

  // ───────────── success, failure and stopping, kept apart ─────────────
  const rough = viewOf([user(), ...reads(2), edit('s/A.ts'), edit('s/B.ts', 'error'), run('x', 'error'), run('y'), turn('done')])!
  same('a failed step is never counted as one that got done', [rough.steps, rough.failed], [4, 2])
  same('failures are their own line and never a tick', rough.lines.filter((l) => l.tone === 'bad').map((l) => [l.kind, l.text]), [['failed', '2 steps failed']])
  same('a run with failures is not green', [rough.tone, rough.title], ['warn', 'Edited A.ts, ran a command, read 2 files'])
  same('one failure is named by what failed', viewOf([user(), ...reads(4), edit('s/B.ts', 'error'), turn()])!.lines.find((l) => l.tone === 'bad')?.text, 'An edit failed')
  check('the failure line jumps to the first failure', (() => { const items = [user(), ...reads(4), edit('s/B.ts', 'error'), run('x', 'error'), turn()]; return JSON.stringify(viewOf(items)!.lines.find((l) => l.tone === 'bad')?.jump) === JSON.stringify({ item: items[5].id }) })())
  same('nothing but failures is red', [viewOf([user(), edit('a/A.ts', 'error'), edit('a/B.ts', 'error'), edit('a/C.ts', 'error'), edit('a/D.ts', 'error'), turn('error')])!.tone, viewOf([user(), edit('a/A.ts', 'error'), edit('a/B.ts', 'error'), edit('a/C.ts', 'error'), edit('a/D.ts', 'error'), turn('error')])!.title], ['bad', 'Ended with an error'])
  same('an error notice is a problem, not a win', viewOf([user(), ...reads(4), { ...at(), kind: 'notice', level: 'error', text: 'x' } as Item, turn()])!.lines.filter((l) => l.tone === 'bad').map((l) => l.text), ['A problem was reported'])
  same('an info notice is nothing', viewOf([user(), ...reads(4), { ...at(), kind: 'notice', level: 'info', text: 'x' } as Item, turn()])!.failed, 0)
  const stopped = viewOf([user(), ...reads(3), edit('s/A.ts'), turn('interrupted')])!
  same('a stopped run says so and keeps what was done', [stopped.tone, stopped.title], ['muted', 'Stopped · edited A.ts, read 3 files'])
  same('a stopped run with nothing done', viewOf([user(), run('a', 'error'), run('b', 'error'), run('c', 'error'), run('d', 'error'), turn('interrupted')])!.title, 'Stopped')
  const tasks = new Map<string, TaskInfo>([['t1', { status: 'done', title: 'Tidy the price table' }], ['t2', { status: 'failed', title: 'Rewrite the footer' }], ['t3', { status: 'cancelled', title: 'Resize the logo' }], ['t4', { status: 'interrupted', title: 'Check the copy' }], ['t5', { status: 'running', title: 'Wire up the cart' }]])
  const handed = [user(), delegate('t1', 'ada', 'old'), delegate('t2', 'ben', 'old'), delegate('t3', 'cy', 'old'), delegate('t4', 'dee', 'old'), turn()]
  const tv = viewOf(handed, false, tasks)!
  same('each task is told by how it ended, with the live title', tv.lines.map((l) => [l.tone, l.kind, l.text, l.detail]), [['win', 'task', 'Finished Tidy the price table', 'Ada'], ['bad', 'failed', 'Rewrite the footer failed', 'Ben'], ['info', 'cancelled', 'Cancelled Resize the logo', 'Cy'], ['warn', 'paused', 'Check the copy paused', 'Dee']])
  same('only the finished one is a win; the failed one is counted as failed', [tv.tasks, tv.failed, tv.tone], [{ done: 1, total: 4 }, 1, 'warn'])
  check('a task opens its teammate', tv.lines.every((l, i) => JSON.stringify(l.jump) === JSON.stringify({ agent: ['ada', 'ben', 'cy', 'dee'][i] })))

  // ───────────── many agents ─────────────
  const crowd = [user(), ...Array.from({ length: 7 }, (_, i) => delegate('x' + i, 'ada', 'job ' + i)), turn()]
  const crowdTasks = new Map<string, TaskInfo>(Array.from({ length: 7 }, (_, i) => ['x' + i, { status: i < 6 ? 'done' : 'failed', title: 'Job number ' + i }] as [string, TaskInfo]))
  const cv = viewOf(crowd, false, crowdTasks)!
  same('seven tasks become two lines, not seven', cv.lines.map((l) => l.text), ['Finished 6 tasks', 'Job number 6 failed'])
  same('the line lists a few and says how many more', [cv.lines[0].sub?.length, cv.lines[0].detail], [5, 'and 1 more'])
  same('the lead\'s summary counts finished tasks first', cv.title, 'Finished 6 tasks')
  const live = viewOf([user(), delegate('x0', 'ada', 'a'), delegate('x1', 'ben', 'b'), delegate('x2', 'cy', 'c'), delegate('x3', 'dee', 'd')], true, new Map<string, TaskInfo>([['x0', { status: 'running' }], ['x1', { status: 'running' }], ['x2', { status: 'queued' }], ['x3', { status: 'done', title: 'Sort the invoices' }]]))!
  same('while it works, the line says who is working and who waits', [live.now?.text, live.active, live.lines.map((l) => l.text), live.tasks], ['2 teammates are working · 1 waiting', true, ['Finished Sort the invoices'], { done: 1, total: 4 }])
  same('one working teammate is named with the live title', viewOf([user(), delegate('x0', 'ada', 'old title')], true, new Map([['x0', { status: 'running', title: 'Wire up the cart' }]]))!.now?.text, 'Ada is working on Wire up the cart')
  const working = new Map<string, TaskInfo>([['x0', { status: 'running', title: 'Wire up the cart' }], ['x1', { status: 'done', title: 'Sort the invoices' }]])
  const lateRun = [user(), ...reads(4), delegate('x0', 'ada', 'a'), delegate('x1', 'ben', 'b'), turn()]
  const late = viewOf(lateRun, false, working)!
  const nested = new Map<string, TaskInfo>([
    ['x0', { status: 'running', title: 'Cart', holding: true }],
    ['x1', { status: 'done', title: 'Invoices' }],
    ['x2', { status: 'running', to: 'dee', title: 'Test totals', parentTaskId: 'x0' }],
    ['x3', { status: 'done', to: 'cy', title: 'Data', parentTaskId: 'x2' }],
    ['old', { status: 'failed', to: 'dee', title: 'Other job', parentTaskId: 'unrelated' }],
  ])
  const subtree = viewOf(lateRun, false, nested)!
  same('Count nested assignments once without absorbing unrelated work or counting a waiting parent as active',
    [subtree.tasks,subtree.failed,subtree.now?.text], [{done:2,total:4},0,'Dee is working on Test totals · 1 waiting'])
  nested.set('x0', {status:'done',to:'dee',parentTaskId:'x2'})
  same('A damaged cycle in saved ancestry terminates and never counts a task twice', viewOf(lateRun,false,nested)?.tasks, {done:3,total:4})
  same('tasks still going keep the run live after the turn of the one who handed them out is over', [late.active, late.title, late.now?.text, late.tasks], [true, 'Done so far', 'Ada is working on Wire up the cart', { done: 1, total: 2 }])
  const lateDone = viewOf(lateRun, false, new Map<string, TaskInfo>([['x0', { status: 'done', title: 'Wire up the cart' }], ['x1', { status: 'done', title: 'Sort the invoices' }]]))!
  same('and it settles when the last one is done', [lateDone.active, lateDone.title, lateDone.now], [false, 'Finished 2 tasks, read 4 files', undefined])
  same('a task the app knows nothing about does not hold a finished run open', viewOf(lateRun, false, undefined)!.active, false)
  const parentOnly = new Map<string, TaskInfo>([['x0', {status:'running',holding:true}],['x1',{status:'queued'}]])
  same('A lead which already started is waiting for a teammate, not waiting to start',viewOf(lateRun,false,parentOnly)?.now?.text,'1 task is waiting for a teammate · 1 queued')
  parentOnly.set('x0',{status:'done'})
  parentOnly.set('x2',{status:'done',parentTaskId:'x0'})
  const parentChild = viewOf(lateRun,false,parentOnly)!
  same('A returned parent and child linking to the same handoff have distinct row keys',new Set(parentChild.lines.map(l=>l.key)).size,parentChild.lines.length)
  same('a task the app does not know yet is handed out and waiting', viewOf([user(), delegate('zz', 'ben', 'Plan the launch')], true)!.now?.text, '1 task is waiting to start')
  same('started agents are named, and many are counted', [viewOf([user(), spawn('Scout'), spawn('Tester'), turn()])!.lines[0].text, viewOf([user(), spawn('A'), spawn('B'), spawn('C'), turn()])!.lines[0].text], ['Started Scout and Tester', 'Started 3 agents'])
  same('an answered question to a teammate is a step, a failed one is a failure', (() => {
    const ask = (status: string): Item => ({ ...at(), kind: 'ask', to: 'ben', text: 'ASK-MUST-NOT-LEAK', status, answer: 'ANSWER-MUST-NOT-LEAK' }) as Item
    const a = viewOf([user(), ask('answered'), ask('failed'), spawn('S'), turn()])!
    return [a.lines.map((l) => l.text), a.failed, JSON.stringify(a).includes('MUST-NOT-LEAK')]
  })(), [['Asked Ben', 'A question to a teammate failed', 'Started S'], 1, false])

  // ───────────── while it is going on ─────────────
  const going = viewOf([user(), ...reads(4), edit('s/Pricing.tsx', 'running')], true)!
  same('the step under way is shown as now and not counted as done', [going.now?.text, going.steps, going.title, going.active], ['Editing Pricing.tsx', 4, 'Done so far', true])
  same('a run that is over has no now', viewOf([user(), ...reads(4), edit('s/Pricing.tsx', 'running'), turn()])!.now, undefined)
  same('a private file under way is not named', viewOf([user(), ...reads(4), edit('s/.env', 'running')], true)!.now?.text, 'Editing a private file')
  same('a command under way is never quoted', viewOf([user(), ...reads(4), run('rm -rf /', 'running')], true)!.now?.text, 'Running a command')
  const purpose = viewOf([user(), ...reads(4), run('pnpm run typecheck'), run('git diff --secret=PRIVATE'),run('npm test --auth PRIVATE'),run('npm run build','running')], true)!
  same('Distinguishes checks from a build with no arguments, results or claims that checks passed',
    [purpose.lines.at(-1)?.detail, purpose.now?.text, JSON.stringify(purpose).includes('PRIVATE')], ['Type check, Git inspection, Tests','Running a command · Build',false])
  same('A command mentioning tests is not proof of running a test command', viewOf([user(), ...reads(4), run('echo npm test')],true)?.lines.at(-1)?.detail,undefined)
  same('A run of only planning steps still has a real summary',viewOf([user(),...Array.from({length:4},()=>tool('TodoWrite',{})),turn()])?.title,'Updated the plan')
  same('parallel steps are counted, not listed', viewOf([user(), ...reads(4), run('a', 'running'), run('b', 'running')], true)!.now?.text, '2 steps running')
  const needs = viewOf([user(), ...reads(4), { ...at(), kind: 'permission', requestId: 'p', toolName: 'Edit', title: 't', status: 'pending' } as Item, { ...at(), kind: 'permission', requestId: 'p2', toolName: 'Edit', title: 't', status: 'allowed' } as Item, { ...at(), kind: 'signin', requestId: 's', site: 'example.test', url: 'https://example.test', status: 'pending' } as Item], true)!
  same('what waits for the person is its own line, once per kind', needs.needs.map((x) => x.text), ['Waiting for your approval', 'Needs you to sign in'])
  same('and it is not counted as work', [needs.steps, needs.lines.length, needs.tone], [4, 1, 'warn'])
  check('a handled request is no longer waiting', viewOf([user(), ...reads(4), { ...at(), kind: 'question', requestId: 'q', questions: [], status: 'answered' } as Item], true)!.needs.length === 0)

  // ───────────── new turns and steering ─────────────
  const steered = recapsFor([user(), ...reads(3), user('Also use the green button', { steered: true }), ...reads(2), turn()])
  same('a steering message joins the run: one recap, with both stretches of work', [steered.length, steered[0]?.facts.length], [1, 5])
  const queued = recapsFor([user(), ...reads(3), user('Next, update the docs', { queued: true }), ...reads(2)], true)
  same('a message waiting in line does not split the run', queued.length, 1)
  const twoItems = [user('First'), ...reads(4), reply(), turn(), user('Second'), ...reads(5), edit('s/A.ts')]
  const two = recapsFor(twoItems, true)
  same('a new message starts a new run with a recap of its own', [two.length, two.map((r) => r.state), two.map((r) => r.facts.length)], [2, ['done', 'active'], [4, 6]])
  const grownTwo = recapsFor([...twoItems, edit('s/B.ts')], true)
  check('their keys differ, and stay the same as the run grows', grownTwo.length === 2 && grownTwo[0].key === two[0].key && grownTwo[1].key === two[1].key && two[0].key !== two[1].key)
  const report = (): Item => ({ ...at(), kind: 'peer', from: 'ada', tag: 'result', text: 'x' }) as Item
  same('a report from a teammate arriving in the middle of a run does not cut it in two', recapsFor([user(), ...reads(3), report(), ...reads(3), turn()]).length, 1)
  same('a run begun by a report is its own, after the turn row that ended the last', recapsFor([user(), ...reads(4), turn(), report(), ...reads(4), turn()]).length, 2)
  same('a goal check or a loop run starts a run, like a message', recapsFor([user(), ...reads(4), { ...at(), kind: 'auto', of: 'goal', event: 'check', ref: 'g', title: 'Check 1' } as Item, ...reads(4)], true).length, 2)
  same('a withdrawn message starts nothing', recapsFor([user(), ...reads(3), user('x', { withdrawn: true }), ...reads(2), turn()]).length, 1)
  same('a finished run keeps its summary when a new one begins', present(two[0], undefined, names).title, 'Read 4 files')
  same('an end that never came is shown as it stands', recapsFor([user(), ...reads(5)], false)[0].state, 'open')
  same('a run cut by a restart still reads as done work', present(recapsFor([user(), ...reads(5)], false)[0], undefined, names).title, 'Read 5 files')

  // ───────────── where it goes, and what is redrawn ─────────────
  const items = [user(), ...reads(3), reply('Looking.'), edit('s/A.ts'), edit('s/B.ts'), reply('All set.'), turn()]
  const blocks = blocksOf(items)
  const placed = withRecaps(blocks, false, new Map())
  const kinds = placed.blocks.map((b) => (b.type === 'item' ? b.item.kind : b.type))
  same('the recap sits after the latest work, before the closing reply', kinds, ['user', 'label', 'activity', 'assistant', 'activity', 'recap', 'assistant', 'turn'])
  check('no recap block for a short answer, and the blocks are the very same list', (() => { const short = blocksOf([user(), reply(), turn()]); const r = withRecaps(short, false, new Map()); return r.blocks === short && r.kept.size === 0 })())
  const again = withRecaps(blocks, false, placed.kept)
  check('nothing changed: the very same recap block', again.blocks.find((b) => b.type === 'recap') === placed.blocks.find((b) => b.type === 'recap'))
  const grown = [...items.slice(0, -1), edit('s/C.ts'), items.at(-1)!]
  const more = withRecaps(keepSame(blocks, blocksOf(grown)), false, placed.kept)
  check('more work: a new recap block, and the block key stays', (() => { const a = placed.blocks.find((b): b is RecapBlock => b.type === 'recap')!; const b = more.blocks.find((x): x is RecapBlock => x.type === 'recap')!; return a !== b && a.key === b.key && b.recap.facts.length === a.recap.facts.length + 1 })())
  const oldRun = [user('First'), ...reads(4), reply(), turn()]
  const second = [user('Second'), ...reads(5)]
  const p1 = withRecaps(blocksOf([...oldRun, ...second]), true, new Map())
  const p2 = withRecaps(blocksOf([...oldRun, ...second, edit('s/A.ts')]), true, p1.kept)
  const [settledKey, liveKey] = [...p1.kept.keys()]
  check('a settled run is not redrawn when a later one grows, and the growing one is', p2.kept.get(settledKey) === p1.kept.get(settledKey) && p2.kept.get(liveKey) !== p1.kept.get(liveKey))
  same('a long chat gets a recap only where there was work', (() => {
    const chat: Item[] = []
    for (let i = 0; i < 1500; i++) chat.push(user('q' + i), ...(i % 5 === 0 ? reads(6) : [reply()]), turn())
    const t0 = Date.now()
    const r = recapsFor(chat)
    return [r.length, Date.now() - t0 < 3000]
  })(), [300, true])

  // ───────────── tools that are not steps of their own ─────────────
  same('a step of another step, a handed-out task, a started agent and a browser call are counted by their own rows', recapsFor([
    user(), ...reads(3),
    tool('Read', { file_path: 'x/y.ts' }, 'done', { parentId: 'parent-1' }),
    tool('mcp__team__assign_task', { to: 'ada', title: 'T', brief: 'B' }), tool('mcp__team__spawn_agent', { role: 'R' }), tool('mcp__team__browser', { action: 'open' }),
    turn(),
  ]).length, 0)
  same('a picture is one step, not two', viewOf([user(), ...reads(3), tool('ImageGen', { prompt: 'a harbor' }), { ...at(), kind: 'image', path: 'C:\\work\\harbor.png' } as Item, turn()])!.lines.map((l) => l.text), ['Read 3 files', 'Made an image or clip'])
  same('a failed picture is a failure', viewOf([user(), ...reads(4), tool('ImageGen', { prompt: 'a harbor' }, 'error'), turn()])!.lines.filter((l) => l.tone === 'bad').map((l) => l.text), ['An image failed'])
  same('browser steps are grouped by what they are', viewOf([user(), ...Array.from({ length: 4 }, () => ({ ...at(), kind: 'screen', surface: 'browser', action: 'click', label: 'Clicked Sign in', status: 'done' }) as Item), turn()])!.lines.map((l) => l.text), ['Took 4 steps in the browser'])
  same('the summary stops at three things', viewOf([user(), ...reads(2), edit('s/A.ts'), run(), tool('Grep', { pattern: 'x' }), tool('WebSearch', { query: 'q' }), tool('TodoWrite', {}), turn()])!.title, 'Edited A.ts, ran a command, read 2 files and more')
  same('lines never flood: every kind of step at once stays a short list', viewOf([user(), ...['Read', 'Grep', 'Edit', 'Write', 'Bash', 'WebSearch', 'TodoWrite', 'Skill', 'mcp__team__roster', 'mcp__team__vault_read', 'Agent'].flatMap((name) => [tool(name, { file_path: 'f/' + name + '.ts', command: 'c' }), tool(name, { file_path: 'f/' + name + '.ts', command: 'c' })]), turn()])!.lines.length <= 12, true)
  same('bookkeeping is counted but told as one line', (() => { const x = viewOf([user(), ...reads(2), tool('TodoWrite', {}), tool('mcp__team__roster', {}), tool('Skill', { skill: 's' }), edit('s/A.ts'), turn()])!; return [x.steps, x.lines.map((l) => l.text)] })(), [6, ['Read 2 files', '3 other steps', 'Edited A.ts']])
  same('lines come in the order things last happened', viewOf([user(), ...reads(2), edit('s/A.ts'), read(), run(), turn()])!.lines.map((l) => l.kind), ['edit', 'read', 'run'])

  // ───────────── what is offered, and what is not ─────────────
  check('the view has no percentage, estimate or remaining time', !/%|percent|remaining|eta|left/i.test(JSON.stringify(viewOf([user(), ...reads(4), run('x', 'running'), delegate('t', 'ada', 'job')], true, new Map([['t', { status: 'running' }]])))))
  check('the logic reads no clock: the same rows give the same view', JSON.stringify(viewOf(mixed)) === JSON.stringify(viewOf(mixed)))

  // ───────────── a declined social request is the person's choice ─────────────
  const social = (output: string): Item => tool('mcp__team__social_call', {}, 'error', { output })
  const declinedView = viewOf([user(), ...reads(3), social('The person declined or the review expired. Nothing was sent. Do not repeat the action.'), reply(), turn()])
  same('a declined social request is not counted as a failure', [declinedView?.failed, declinedView?.lines.some((l) => l.kind === 'failed')], [0, false])
  const brokenView = viewOf([user(), ...reads(3), social('The service did not confirm the result. The request may have gone through.'), reply(), turn()])
  same('a social request that really failed still counts as failed', brokenView?.failed, 1)
}
