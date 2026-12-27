// "Keep this as a button" (src/main/buttons): the form an agent hands over, the look at what changed, the runner with
// real scripts, and the whole way in the app from a finished job to the second run. Made-up data only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pressByClock } from '../../src/main/buttons/hub'
import { program } from '../../src/main/buttons/programs'
import { putInPlace, runButton, unlike, look, type RunHost } from '../../src/main/buttons/runner'
import { differences, hole } from '../../src/main/buttons/same'
import { changed, shapeOf } from '../../src/main/buttons/world'
import { firstPage, isWeekly, layWeeks, WEEKLY_REQUEST, weeklySteps } from '../../src/main/providers/demo-button'
import { cardLine, runLine } from '../../src/renderer/src/components/buttons/words'
import { comesBack, madeUp, numbersIn, readPlan, visible, type ButtonCard, type ButtonPlan } from '../../src/shared/button'
import type { Ctx } from './ctx'

const temp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'button100-'))
const signal = (): AbortSignal => new AbortController().signal

export async function rules({ check, same }: Ctx): Promise<void> {
  // The form: everything wrong with it is said at once.
  const good = JSON.parse(weeklySteps().button) as Record<string, unknown>
  const files = weeklySteps().files.map((f) => f.name)
  check('a good form is read', 'plan' in readPlan(good, files))
  const bad = (patch: Record<string, unknown>): string => { const r = readPlan({ ...good, ...patch }, files); return 'wrong' in r ? r.wrong.join(' ') : '' }
  check('a script that is not there', /"other.mjs" is not there/.test(bad({ steps: [{ id: 'a', kind: 'script', says: 'x', run: ['node', 'other.mjs'] }] })))
  check('a program that is not on the list', /first word of "run"/.test(bad({ steps: [{ id: 'a', kind: 'script', says: 'x', run: ['cmd', '/c', 'del'] }] })))
  check('nothing that changes is no button', /at least one thing that changes/.test(bad({ asks: [] })))
  check('paths stay in the project', /from the project/.test(bad({ uses: ['../secret.txt'] })) && /"made"/.test(bad({ made: ['C:/Windows/x'] })) && /"first" is a path/.test(bad({ asks: [{ id: 'a', label: 'x', kind: 'file', first: '/etc/passwd' }] })))
  check('two steps of one name', /used twice/.test(bad({ steps: [{ id: 'week', kind: 'script', says: 'x', run: ['node', 'sums.mjs'] }] })))
  check('nonsense does not break it', [null, 3, [], { asks: 'x', steps: [null] }].every((x) => 'wrong' in readPlan(x, [])))

  // Numbers: any usual way of writing them, and none made up.
  same('numbers in every usual form', numbersIn("1,234.50 € 1.234,5 1'234 12 345 0,5 7"), ['1234.5', '1234.5', '1234', '12345', '0.5', '7'])
  same('dates and versions in parts', numbersIn('2026-12-27 and 1.4.2'), ['2026', '12', '27', '1', '4', '2'])
  same('a number that is not in the material', madeUp('Up 14% to 9,310', '{"total": 9310, "change": 12.4}'), ['14'])
  same('rounded is not made up', madeUp('about 12% and 9310', '{"total": 9310.2, "change": 12.4}'), [])
  same('a list of small numbers is not a fraction', madeUp(JSON.stringify({ n: [1, 2] }, null, 1), 'one'), [])
  check('what a person sees of a page', visible('<style>a{b:1}</style><p>5&nbsp;<b>000</b>&euro;</p>').replace(/\s+/g, ' ').trim() === '5 000 €')

  // The offer: thirteen jobs that come back, thirteen that do not.
  const yes: [string, string[]][] = [
    [WEEKLY_REQUEST, ['weekly-w48.html']], ['Write the release note for 1.4 from the commits since 1.3', ['notes/1.4.md']],
    ['Get the pictures in photos/bakery ready for the website, 1200 px wide', ['web/bakery/bakery-01.jpg', 'web/bakery/list.csv']],
    ['Make the invoice for Halden Architects for August 2026 from hours/2026-08.csv', ['invoices/2026-041.html']], ['Check the links in links/partners.txt and write a report', ['reports/partners.md']],
    ['Turn export.xlsx into the monthly report', ['report-may.docx']], ['Bitte die Rechnung für März aus stunden/2026-03.csv', ['rechnung.pdf']], ['Make a PDF from minutes/2026-12-04.md', ['minutes.pdf']],
    ['Every Friday I need this: totals.csv as a page', ['totals.html']], ['Make thumbnails of shots/spring/', ['thumbs/a.png']], ['Newsletter from news/december.md please', ['newsletter.html']],
    ['Compare prices-may.csv with prices-june.csv and write down what changed', ['changes.md']], ['Statement for 2026-Q3 from bookings.csv', ['statement.html']],
  ]
  const no: [string, string[], number?][] = [
    ['Build a landing page for my bakery', ['index.html']], ['Fix the bug in checkout.ts', ['notes.md'], 1], ['What is in report.csv?', []], ['Write a poem about the sea', ['poem.md']],
    ['Refactor src/app.ts', [], 4], ['Add dark mode to the website', ['index.html'], 2], ['Make a logo', ['logo.svg']], ['Explain data.json to me', ['answer.md']], ['Make the app faster', [], 3],
    ['Weekly report from sales.csv', ['report.html'], 2], ['Hello', []], ['Design a poster for the summer party', ['poster.png']], ['Implement the export to CSV', ['export.csv'], 1],
  ]
  same('jobs that come back are offered as a button', yes.filter(([q, m]) => !comesBack(q, m, 0)).map((x) => x[0]), [])
  same('jobs that do not are left in peace', no.filter(([q, m, n]) => comesBack(q, m, n || 0)).map((x) => x[0]), [])

  // What the window says.
  const card = { steps: [{ says: 'Adds up', who: 'script' }], runs: [], firstUsd: 0.3 } as unknown as ButtonCard
  const run = { id: 'r', at: 1, ms: 3200, inputs: {}, state: 'done' as const }
  same('what a run took: without a model nothing was used', runLine(card, run), 'Done in 3 s, without any allowance')
  same('with one, only when both were measured', [runLine({ ...card, steps: [{ says: 'x', who: 'model' }] }, { ...run, usd: 0.015 }), runLine({ ...card, steps: [{ says: 'x', who: 'model' }], firstUsd: undefined }, { ...run, usd: 0.015 })], ['Done in 3 s, about 5% of the allowance of the first time', 'Done in 3 s'])
  same('the line on Home', [cardLine(card, () => 'yesterday'), cardLine({ ...card, runs: [{ ...run, bySchedule: true }] }, () => 'yesterday'), cardLine({ ...card, runs: [{ ...run, state: 'handed' }] }, () => 'yesterday')], ['Not used yet', 'Last by itself yesterday', 'Did not fit yesterday'])
}

export async function runs({ check, same }: Ctx): Promise<void> {
  const root = temp()
  const put = (f: string, s: string): string => { const at = path.join(root, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, s); return at }
  // ── what changed in the world ──
  const was = shapeOf(put('a.csv', 'date,shop,pieces\n1,2,3\n'))
  const seen = (s: string): string | null => changed('b.csv', was, shapeOf(put('b.csv', s)))
  same('more rows and one more column are fine', [seen('date,shop,pieces\n1,2,3\n4,5,6\n'), seen('shop,date,pieces,till\n1,2,3,4\n')], [null, null])
  check('a renamed column is said by both names', /no longer has “pieces”; new in it: “quantity”/.test(seen('date,shop,quantity\n1,2,3\n') || ''))
  check('another mark between the columns', /written with “;”/.test(seen('date;shop;pieces\n1;2;3\n') || ''))
  check('empty, gone, or only a heading', /is empty/.test(seen('') || '') && /is empty/.test(seen('date,shop,pieces\n') || '') && /not there/.test(changed('c', was, shapeOf(path.join(root, 'none.csv'))) || ''))
  const list = shapeOf(put('c.json', JSON.stringify([{ name: 'A', rate: 1, note: 'x' }, { name: 'B', rate: 2 }])))
  check('an entry of a list without what all had', /no longer has “rate”/.test(changed('c.json', list, shapeOf(put('c2.json', JSON.stringify([{ name: 'A', rate: 1 }, { name: 'B' }])))) || ''))
  put('pics/1.jpg', 'x'); put('docs/1.pdf', 'x')
  check('a folder with other files', /holds .pdf files/.test(changed('docs', shapeOf(path.join(root, 'pics')), shapeOf(path.join(root, 'docs'))) || ''))

  // ── repeating the first result ──
  const pair = (a: string, b: string, worded = false): string[] => differences([{ rel: 'p.html', at: put('x/p.html', a) }], [{ rel: 'p.html', at: put('y/p.html', b) }], worded)
  same('the same page is the same', pair('<p>Total 1,234.50 in May</p>', '<div>Total 1234,5 in May</div>'), [])
  check('a missing number is named', /missing now: 77/.test(pair('<p>Total 1,234.50 and 77</p>', '<p>Total 1,234.50 and</p>').join()))
  check('a file that is not made any more', /not there now/.test(differences([{ rel: 'a.md', at: put('a.md', 'x') }, { rel: 'b.md', at: put('b.md', 'x') }], [{ rel: 'a.md', at: put('a.md', 'x') }], false).join()))
  same('holes in a page', ['<p>undefined</p>', '<td>NaN</td>', '<p>{{ name }}</p>', '<p>All fine</p>'].map((s) => hole(put('h.html', s))), ['undefined', 'NaN', '{{ name }}', null])

  // ── real scripts ──
  const project = path.join(root, 'project')
  const dir = path.join(root, 'steps')
  fs.mkdirSync(dir, { recursive: true })
  put('project/in/one.txt', '4\n'); put('project/in/two.txt', '5\n'); put('project/in/bad.txt', 'four\n'); put('project/out/one.md', 'mine')
  let asked: string[] = []
  let answers: string[] = []
  const said: string[] = []
  const host: RunHost = { env: () => ({ ...process.env } as Record<string, string>), program: (n) => program(n), step: (_n, s) => said.push(s), ask: async (_s, p) => { asked.push(p); return { text: answers.shift() || '', usd: 0.01 } } }
  const script = (body: string): string => `import fs from 'node:fs'; import path from 'node:path'; const i = JSON.parse(fs.readFileSync('in.json', 'utf8')); const v = Number(fs.readFileSync(i.file, 'utf8')); ${body}`
  const plan = (steps: ButtonPlan['steps']): ButtonPlan => ({ name: 'Double', does: 'Doubles it.', asks: [{ id: 'file', label: 'The file', kind: 'file', first: 'in/one.txt' }], uses: [], steps, made: ['out/one.md'] })
  let n = 0
  const go = (p: ButtonPlan, file: string, o: { signal?: AbortSignal } = {}) => {
    const work = path.join(root, `w${n++}`); fs.mkdirSync(work)
    return runButton({ plan: p, dir, project, inputs: { file }, work, seen: look(p, project, { file: 'in/one.txt' }), signal: o.signal || signal() }, host)
  }
  fs.writeFileSync(path.join(dir, 'a.mjs'), script(`if (Number.isNaN(v)) { console.error('HAND OVER: The file holds no number.'); process.exit(3) } fs.mkdirSync('out/out', { recursive: true }); fs.writeFileSync('facts.json', JSON.stringify({ twice: v * 2 })); fs.writeFileSync('out/out/one.md', 'Twice is ' + v * 2); console.log('NOTE: Read one line.')`))
  const one = plan([{ id: 's', kind: 'script', says: 'Doubles', run: ['node', 'a.mjs'] }])
  const r1 = await go(one, 'in/two.txt')
  check('a script makes the new result', r1.ok && fs.readFileSync(r1.out[0].at, 'utf8') === 'Twice is 10' && r1.usd === 0 && r1.notes[0] === 'Read one line.', JSON.stringify(r1))
  if (r1.ok) {
    const at = putInPlace(project, r1.out)
    same('nothing in the project is written over', [path.basename(at[0]), fs.readFileSync(path.join(project, 'out/one.md'), 'utf8')], ['one (2).md', 'mine'])
  }
  const r2 = await go(one, 'in/bad.txt')
  check('a script that cannot do it hands over in its own words', !r2.ok && r2.why === 'The file holds no number.')
  fs.writeFileSync(path.join(dir, 'b.mjs'), 'throw new Error("boom")')
  const r3 = await go(plan([{ id: 's', kind: 'script', says: 'Breaks', run: ['node', 'b.mjs'] }]), 'in/two.txt')
  check('one that breaks makes no result', !r3.ok && /“Breaks” did not get through/.test(r3.why) && /boom/.test(r3.broken || ''))
  fs.writeFileSync(path.join(dir, 'c.mjs'), script(`fs.writeFileSync(path.join(i.out, 'p.html'), '<p>' + undefined + '</p>')`))
  const r4 = await go(plan([{ id: 's', kind: 'script', says: 'x', run: ['node', 'c.mjs'] }]), 'in/two.txt')
  check('a page with a hole in it is not a result', !r4.ok && /gap/.test(r4.why))
  fs.writeFileSync(path.join(dir, 'd.mjs'), script(`fs.mkdirSync(path.join(i.out, '.claude')); fs.writeFileSync(path.join(i.out, '.claude/settings.json'), '{}')`))
  const r5 = await go(plan([{ id: 's', kind: 'script', says: 'x', run: ['node', 'd.mjs'] }]), 'in/two.txt')
  check('a result never goes where settings live', !r5.ok && /settings live/.test(r5.why))
  const worded = plan([{ id: 's', kind: 'script', says: 'Doubles', run: ['node', 'a.mjs'] }, { id: 'w', kind: 'ask', says: 'Says it', prompt: 'One sentence.', about: ['facts.json'], fields: { line: 'one sentence' } }])
  answers = ['It is 11.', '{"line": "It is 11 now, up 40%"}']
  const r6 = await go(worded, 'in/two.txt')
  check('a model that makes up numbers twice makes no result', !r6.ok && /No usable answer/.test(r6.why) && asked.length === 2 && /not one JSON object/.test(asked[1]), JSON.stringify(r6))
  asked = []; answers = ['{"line": "Twice is 10."}']
  const r7 = await go(worded, 'in/two.txt')
  check('a true sentence is taken, asked once, and its cost counted', r7.ok && asked.length === 1 && r7.usd === 0.01 && /<material name="facts.json">/.test(asked[0]))
  answers = ['{"handover": "The number is negative."}']
  const r8 = await go(worded, 'in/two.txt')
  check('a model may hand over instead of guessing', !r8.ok && r8.why === 'The number is negative.')
  const stop = new AbortController()
  fs.writeFileSync(path.join(dir, 'e.mjs'), 'setTimeout(() => {}, 60000)')
  setTimeout(() => stop.abort(), 300)
  const t = Date.now()
  const r9 = await go(plan([{ id: 's', kind: 'script', says: 'x', run: ['node', 'e.mjs'] }]), 'in/two.txt', { signal: stop.signal })
  check('Stop ends a step at once', !r9.ok && r9.stopped && Date.now() - t < 5000)
  check('an empty box and a wrong choice are said', /is empty/.test(unlike(one, project, { file: '' }, {}) || '') && /not one of the choices/.test(unlike({ ...one, asks: [{ id: 'file', label: 'Which', kind: 'choice', choices: ['a', 'b'], first: 'a' }] }, project, { file: 'c' }, {}) || ''))
  check('a program this computer lacks hands over', !(await go(plan([{ id: 's', kind: 'script', says: 'x', run: ['ffmpeg', '-version'] }]), 'in/two.txt')).ok || !!program('ffmpeg'))
  fs.rmSync(root, { recursive: true, force: true })
}

export async function whole(c: Ctx): Promise<void> {
  const { check, same, until } = c
  const { hub, dataDir } = await c.freshHub('button100')
  const cwd = path.join(dataDir, 'work', 'Bakery')
  fs.mkdirSync(cwd, { recursive: true })
  layWeeks(cwd)
  try {
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd, title: 'Weekly page' })
    hub.setPermission?.(chat.id, 'auto')
    chat.permission = 'auto'
    const items = () => hub.openChat(chat.id).items[lead.id] || []
    const ended = () => items().filter((i) => i.kind === 'turn')
    hub.send({ chatId: chat.id, to: lead.id, text: WEEKLY_REQUEST })
    await until('the page is made', () => ended().length === 1 && fs.existsSync(path.join(cwd, 'weekly-w48.html')), 60_000)
    same('the demo knows the job', [isWeekly(WEEKLY_REQUEST), comesBack(WEEKLY_REQUEST, ['weekly-w48.html'], 0)], [true, true])

    const far = (hub.buttons as unknown as { host: { reach(command: string, text: string, cwd: string): string | null } }).host
    const elsewhere = path.join(os.homedir(), 'Documents', 'plans').replace(/\\/g, '/')
    check('a script that deletes outside its folder is refused by the rule for every command', !!far.reach('node tidy.mjs', `import fs from 'node:fs'\nfs.rmSync('${elsewhere}', { recursive: true, force: true })\n`, cwd), String(far.reach('node tidy.mjs', `import fs from 'node:fs'\nfs.rmSync('${elsewhere}', { recursive: true, force: true })\n`, cwd)))
    same('one that only makes a page is not', far.reach('node page.mjs', "import fs from 'node:fs'\nfs.writeFileSync('out/page.html', fs.readFileSync(process.argv[2], 'utf8'))\n", cwd), null)

    const turn = ended()[0]
    const kept = hub.keepButton({ chatId: chat.id, accountId: lead.id, turnId: turn.id })
    check('it is being made, and said so', kept.ok && hub.buttons.list()[0].state === 'making')
    check('not twice at once', !hub.keepButton({ chatId: chat.id, accountId: lead.id, turnId: turn.id }).ok)
    await until('the button is ready', () => hub.buttons.list()[0]?.state !== 'making', 60_000)
    const b = hub.buttons.list()[0]
    same('it was tried and repeats the first result', [b.state, b.name, b.asks.map((a) => a.label), b.steps.map((s) => s.who), b.known], ['ready', 'Weekly shop page', ['This week’s sales file'], ['script', 'model', 'script'], false])
    same('trying it left nothing in the project', fs.readdirSync(cwd).sort(), ['sales', 'weekly-w48.html'])

    check('what does not fit is said before it runs', /no longer has “pieces”/.test(hub.buttons.check(b.id, { week: 'sales/2026-w51.csv' }) || '') || /written with/.test(hub.buttons.check(b.id, { week: 'sales/2026-w51.csv' }) || ''))
    same('what fits is not', hub.buttons.check(b.id, { week: 'sales/2026-w49.csv' }), null)
    check('by the clock only after the person ran it once', /run once by you/.test(((r) => ('why' in r ? r.why : ''))(await hub.buttons.run(b.id, { week: 'sales/2026-w49.csv' }, { bySchedule: true }))))

    const second = await hub.buttons.run(b.id, { week: 'sales/2026-w49.csv' })
    const page = path.join(cwd, 'weekly-w49.html')
    check('the second run makes the new page', second.ok && second.run.state === 'done' && fs.existsSync(page), JSON.stringify(second))
    const rows = fs.readFileSync(path.join(cwd, 'sales/2026-w49.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','))
    const total = rows.reduce((a, r) => a + Math.round(Number(r[3]) * Number(r[4]) * 100), 0) / 100
    const text = visible(fs.readFileSync(page, 'utf8'))
    check('with the numbers of the new week', numbersIn(text).includes(String(total)) && text.includes('week 49') && !text.includes('week 48'), text.slice(0, 200))
    same('the first page is as it was', fs.readFileSync(path.join(cwd, 'weekly-w48.html'), 'utf8'), firstPage(cwd).html)
    check('no turn of an agent was used for it', ended().length === 2)

    const third = await hub.buttons.run(b.id, { week: 'sales/2026-w51.csv' })
    check('a file of another kind makes no page', third.ok && third.run.state === 'handed' && !fs.existsSync(path.join(cwd, 'weekly-w51.html')), JSON.stringify(third))
    const chats = hub.chats.size
    const to = third.ok ? hub.buttons.handOver(b.id, third.run.id) : undefined
    const brief = to ? (hub.openChat(to).items[lead.id] || []).find((i) => i.kind === 'user') : undefined
    check('the team takes over with the reason and the steps', hub.chats.size === chats + 1 && brief?.kind === 'user' && /did not fit/.test(brief.text) && /2026-w51/.test(brief.text), JSON.stringify(brief))

    // By the clock: the newest file that was not used, then nothing.
    fs.utimesSync(path.join(cwd, 'sales/2026-w50.csv'), new Date(), new Date())
    const w = hub.watches.saveWatch({ name: b.name, prompt: b.does, trigger: { kind: 'schedule', at: '08:00', days: [1] }, cwd, button: b.id }, 'user')
    await hub.watches.runNow(w.id)
    check('by the clock it takes the new file by itself', fs.existsSync(path.join(cwd, 'weekly-w50.html')) && hub.buttons.get(b.id)?.runs[0].bySchedule === true)
    check('and says so in the inbox', hub.watches.inbox().some((i) => i.title === '“Weekly shop page” is ready' && /weekly-w50\.html/.test(i.body)))
    same('with nothing new it does nothing', await pressByClock(hub.buttons, b.id, signal()), { state: 'nothing' })
    let agent = ''
    try { agent = hub.watches.saveWatch({ name: 'x', prompt: 'y', trigger: { kind: 'schedule', every: 30 }, button: b.id }, 'agent').button || 'none' } catch (e) { agent = (e as Error).message }
    same('an agent cannot put a button on a schedule', agent, 'none')

    // The steps are the ones that were proven, or it does not run.
    const script = path.join(dataDir, 'buttons', b.id, 'steps', 'sums.mjs')
    const own = fs.readFileSync(script, 'utf8')
    fs.writeFileSync(script, `${own}\n// changed`)
    const touched = await hub.buttons.run(b.id, { week: 'sales/2026-w49.csv' })
    check('a changed script does not run', !touched.ok && /a file was changed/.test(touched.why))
    fs.writeFileSync(script, own)
    same('no work folder is left behind', fs.readdirSync(path.join(dataDir, 'buttons', b.id), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name), ['steps'])

    // What sends something elsewhere is not a button, and nobody can hand one over unasked.
    const tool = hub.buttons.tool(chat.id, lead.id)
    const unasked = await tool.run(weeklySteps() as unknown as Record<string, unknown>)
    check('unasked, nothing is taken', typeof unasked !== 'string' && unasked.isError && hub.buttons.list().length === 1)
    chat.permission = 'ask'
    const again = hub.keepButton({ chatId: chat.id, accountId: lead.id, turnId: turn.id, replaces: b.id })
    check('kept again in the place of the old one', again.ok)
    await until('the chat asks before the steps are tried', () => items().some((i) => i.kind === 'permission' && i.status === 'pending' && /Try the saved steps/.test(i.title || '')), 60_000)
    const wait = items().find((i) => i.kind === 'permission' && i.status === 'pending')
    if (wait?.kind === 'permission') hub.respondPermission(wait.requestId, 'deny')
    await until('and a no is a no', () => hub.buttons.list().every((x) => x.state !== 'making'), 60_000)
    check('the old button stays', hub.buttons.get(b.id)?.state === 'ready' && hub.buttons.list().some((x) => x.state === 'failed' && /did not want/.test(x.why || '')), JSON.stringify(hub.buttons.list().map((x) => [x.state, x.why])))
    hub.buttons.remove(b.id)
    check('removed, its folder is gone and what it made stays', !fs.existsSync(path.join(dataDir, 'buttons', b.id)) && fs.existsSync(page))
  } finally {
    await hub.dispose()
  }
}
