// "What did this job make?" has one answer for every job, and never an empty frame: which thing of several, the newest
// version that opens well, the honest best for a change of code or an answer, and how fast it is with 200 chats.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { beingMade, calledFor, goodVersion, headlineOf, sentences, sheetOf, tableOf, sepOf, thingOf, wantedKinds, yours, type Thing, type ThingFacts } from '../../src/shared/thing'
import type { Shown, ShownVersion } from '../../src/shared/preview'
import type { Finding } from '../../src/shared/look'
import { frontOf } from '../../src/renderer/src/components/home/front'
import { ShownStore } from '../../src/main/preview/shown'
import { Things } from '../../src/main/preview/things'
import type { Chat, Item } from '../../src/shared/types'
import type { TraceRecord } from '../../src/shared/trace'

const T = 1_800_000_000_000
const shown = (kind: Shown['kind'], title: string, more: Partial<Shown> = {}): Shown => ({ id: title.toLowerCase().replace(/\W+/g, '-'), chatId: 'c', kind, title, full: `C:\\p\\${title.toLowerCase().replace(/\W+/g, '-')}.${kind === 'page' ? 'html' : kind === 'picture' ? 'png' : kind === 'table' ? 'csv' : kind === 'video' ? 'mp4' : 'md'}`, at: T + 1000, from: 'found', version: 1, ...more })
const facts = (more: Partial<ThingFacts>): ThingFacts => ({ chatId: 'c', chat: 'A chat', busy: false, since: T, ended: T + 5000, status: 'done', request: '', said: 'Done.', shown: [], files: [], checks: [], review: 0, ...more })
const bad = (kind: string): Finding[] => [{ kind } as unknown as Finding]

export default async (c: Ctx): Promise<void> => {
  const { check, same } = c

  // ----- eight kinds of jobs, nothing handed over by an agent -----
  const page = shown('page', 'Pricing page')
  const doc = shown('document', 'Notes on the api')
  const say = (f: Partial<ThingFacts>): string => { const t = thingOf(facts(f)); return t ? `${t.kind}|${t.headline}|${t.line}|${t.step.label}` : 'nothing' }
  same('thing10: a page', say({ request: 'Build a pricing page', said: 'The page is there.\n\nIt has three plans and a switch for yearly prices.', shown: [page, doc], files: [page.full!, 'C:\\p\\site.css'] }), 'page|Your pricing page is ready|The page is there.|Change something')
  same('thing10: a program', say({ shown: [doc, shown('app', 'Habit tracker', { full: undefined, url: 'http://localhost:5173/' })], files: ['a.ts'], said: 'It runs now.' }), 'app|Habit tracker is ready|It runs now.|Change something')
  same('thing10: a report, though a page was made beside it', thingOf(facts({ request: 'Write me a report about ferries', shown: [page, shown('document', 'Ferry report')] }))!.name, 'Ferry report')
  same('thing10: a table', say({ request: 'Make a table of all suppliers', shown: [doc, shown('table', 'Suppliers')] }), 'table|Suppliers are ready||Change something')
  same('thing10: pictures of one request are one thing', thingOf(facts({ request: 'Draw four posters', shown: [1, 2, 3, 4].map((n) => shown('picture', `Poster ${n}`)) }))!.headline, 'Your 4 pictures are ready')
  same('thing10: a video', thingOf(facts({ shown: [shown('video', 'Launch film')] }))!.full, 'C:\\p\\launch-film.mp4')
  same('thing10: only code: what changed for the person, and what was checked', say({ said: '**The checkout no longer charges twice.** It now waits for the answer of the bank.', files: ['src/pay.ts', 'src/pay.test.ts'], checks: [{ what: 'Tests', passed: true }], shown: [doc] }), 'change|The checkout no longer charges twice|The tests pass. 2 files changed.|Change something')
  same('thing10: only an answer: the answer itself', say({ said: 'Take the night train. It leaves Zagreb at 23:35 and you wake up in Zurich.' }), 'answer|Take the night train|It leaves Zagreb at 23:35 and you wake up in Zurich.|Ask more')
  check('thing10: an answer comes with its own words on a sheet', thingOf(facts({ said: '## Trains\n\n- One\n- Two' }))!.sheet!.map((l) => l.t).join() === 'h,li,li')

  // ----- honest -----
  same('thing10: a failing check is said, and the next step is to have it fixed', say({ said: 'Moved the date code.', files: ['a.ts'], checks: [{ what: 'Tests', passed: false }] }), 'change|Moved the date code|The tests fail. 1 file changed.|Have it fixed')
  same('thing10: what the app could not repair is not offered to be fixed once more', (['stuck', 'blocked', 'before'] as const).map((repair) => thingOf(facts({ said: 'Moved the date code.', files: ['a.ts'], checks: [{ what: 'Tests', passed: false }], repair }))!.step.label), ['Say what is right', 'Change something', 'Repair it too'])
  const v = (n: number, more: Partial<ShownVersion>): ShownVersion => ({ v: n, at: T + n, look: `look-${n}.jpg`, looked: T + n, found: [], ...more })
  const broke = { ...page, version: 3, versions: [v(1, {}), v(2, {}), v(3, { found: bad('blank') })] }
  same('thing10: a page that broke is shown as it last stood well', [goodVersion(broke).v?.v, thingOf(facts({ shown: [broke] }))!.older, thingOf(facts({ shown: [broke] }))!.looks, thingOf(facts({ shown: [broke] }))!.step.do], [2, true, ['look-2.jpg'], 'write'])
  same('thing10: too wide on a phone is no reason to show an older one', [goodVersion({ ...page, versions: [v(1, {}), v(2, { found: bad('wide') })] }).v?.v, thingOf(facts({ shown: [{ ...page, versions: [v(2, { found: bad('wide') })] }] }))!.line], [2, 'On a phone it runs past the edge of the screen.'])
  same('thing10: stopped, in part and still going on are not called ready', (['interrupted', 'error'] as const).map((status) => thingOf(facts({ status, shown: [page] }))!.headline).concat(thingOf(facts({ said: 'Outcome: partial\n\nThe rest is open.', shown: [page] }))!.headline, thingOf(facts({ busy: true, shown: [page] }))!.headline), ['Your pricing page, as far as it got', 'Your pricing page, as far as it got', 'Your pricing page is partly done', 'Your pricing page is taking shape'])
  same('thing10: a word of thanks does not take its place, a long answer does', [thingOf(facts({ since: T + 9000, said: 'You are welcome.', shown: [page] }))!.kind, thingOf(facts({ since: T + 9000, said: 'Because yearly plans keep people longer. '.repeat(9), shown: [page] }))!.kind], ['page', 'answer'])
  same('thing10: what waits for a look, and what was asked, come first', [thingOf(facts({ shown: [page], review: 3 }))!.step.label, thingOf(facts({ shown: [page], asked: 'Shall yearly be 20 % off?' }))!.step.label, thingOf(facts({ shown: [page], asked: 'Shall yearly be 20 % off?' }))!.line], ['Review 3 changes', 'Answer', 'Shall yearly be 20 % off?'])
  same('thing10: nothing yet is nothing, not an empty frame', [thingOf(facts({ busy: true })), thingOf(facts({ said: '' }))], [null, null])

  same('thing10: asked to change something, what stands there stays in sight and is not called new', [thingOf(facts({ busy: true, since: T + 9000, shown: [page] }))!.headline, thingOf(facts({ busy: true, since: T + 9000, shown: [page] }))!.state, thingOf(facts({ busy: true, since: T + 9000, files: ['a.css'], shown: [page] }))!.name], ['Your pricing page', 'growing', 'Pricing page'])
  same('thing10: a page that is to go online is the page, though a picture was made since', (() => { const t = thingOf(facts({ busy: true, since: T + 100, request: 'Put the page online, and ask me before you deploy', shown: [{ ...page, at: T - 9000 }, shown('picture', 'Boat at night', { at: T + 500 })] }))!; return [t.name, t.headline, t.state] })(), ['Pricing page', 'Your pricing page', 'growing'])
  same('thing10: what was cut short is carried on, what needs a look comes first', [thingOf(facts({ status: 'interrupted', shown: [page] }))!.step, thingOf(facts({ status: 'interrupted', shown: [page], review: 1 }))!.step.label], [{ do: 'write', label: 'Carry on', text: 'Please carry on where you stopped.' }, 'Review the change'])
  same('thing10: before there is anything, the request says what is coming, and only when it plainly does', ['Add a pricing page with a checkout flow, and a hero image for it.', 'Write me a guide for six days on the islands', 'Build a website about poster design', 'Make a list of our suppliers', 'Fix the login page', 'What makes a good website?', 'Create a plan. Then look at the page.', 'Napravi stranicu', ''].map(beingMade), ['Your page is being made', 'Your guide is being written', 'Your website is being made', 'Your table is being made', '', '', '', '', ''])

  // ----- which one opens the start page -----
  const t = (chatId: string, at: number, more: Partial<Thing> = {}): Thing => ({ ...thingOf(facts({ shown: [page] }))!, chatId, at: T + at * 3600_000, ...more })
  const set = (...x: string[]): ReadonlySet<string> => new Set(x)
  const front = (l: Thing[], unread = set(), asks = set(), busy = set()): string => { const r = frontOf(l, { unread, asks, busy }); return [r.lead?.chatId, ...r.also.map((x) => x.chatId)].join() }
  same('thing10: Home opens on the newest, on one not seen before one that was, and on a thing before words', [front([t('a', 0), t('b', 5)]), front([t('a', 0), t('b', 5)], set('a')), front([t('a', 0), t('b', 5, { kind: 'answer' })]), front([])], ['b,a', 'a,b', 'a', ''])
  same('thing10: what waits for an OK stands with its question, what is still made in its own window, and three more at most', [front([t('a', 0), t('b', 5), t('c', 6)], set(), set('b'), set('c')), front([1, 2, 3, 4, 5, 6].map((n) => t(`c${n}`, n)))], ['a', 'c6,c5,c4,c3'])

  // ----- words -----
  same('thing10: names of people and places keep their capital', [yours('Berlin guide'), yours('Landing page'), yours('The report'), headlineOf('Quarterly figures', 'ready'), headlineOf('Analysis', 'ready')], ['Berlin guide', 'Your landing page', 'Your report', 'Your quarterly figures are ready', 'Analysis is ready'])
  same('thing10: a page is called what a person would call it', ([['Pricing · Storefront', 'page'], ['Pricing page', 'page'], ['Habit tracker - localhost', 'app'], ['Dashboard', 'page'], ['Rome in three days', 'page'], ['A | B', 'page'], ['Costs - 2026', 'table']] as const).map(([a, b]) => calledFor(a, b)), ['Pricing page', 'Pricing page', 'Habit tracker', 'Dashboard', 'Rome in three days', 'A | B', 'Costs - 2026'])
  same('thing10: the first sentence ends where it ends', ['It costs 3.50 euros. More below.', 'Changed `a.test.ts`. Fine.', '# Title\n\nHello there. Bye.', '**Done.** All good'].map((s) => sentences(s).first), ['It costs 3.50 euros.', 'Changed a.test.ts.', 'Hello there.', 'Done.'])
  same('thing10: a table with quotes and semicolons', [tableOf('a;b\n"x;1";2\n', sepOf('a;b\n')), tableOf('n,t\n1,"two ""x""\nlines"\n', ',')], [[['a', 'b'], ['x;1', '2']], [['n', 't'], ['1', 'two "x" lines']]])
  check('thing10: a request names what it wants', wantedKinds('Please make a landing page with a picture').has('page') && wantedKinds('Fix the tests').size === 0)
  const t0 = performance.now()
  for (const s of ['*'.repeat(60_000), '['.repeat(60_000), '`'.repeat(60_000), '<a '.repeat(20_000), '# '.repeat(30_000), '"'.repeat(60_000), '_a'.repeat(30_000)]) { sheetOf(s); sentences(s); tableOf(s, ',') }
  check('thing10: words made to be slow are read as fast as any', performance.now() - t0 < 900, `${(performance.now() - t0).toFixed(0)} ms`)

  // ----- from the disk, with 200 chats -----
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-thing10-')))
  const store = new ShownStore((id) => path.join(dir, 'chats', id, 'result'))
  const chats: Chat[] = []
  const recs = new Map<string, TraceRecord[]>()
  for (let n = 0; n < 200; n++) {
    const id = `chat${n}`
    const at = T + n * 60_000
    const work = path.join(dir, 'work', id)
    fs.mkdirSync(path.join(dir, 'chats', id), { recursive: true })
    fs.mkdirSync(work, { recursive: true })
    const kind = ['page', 'document', 'table', 'code'][n % 4]
    const file = path.join(work, kind === 'page' ? 'index.html' : kind === 'document' ? 'report.md' : kind === 'table' ? 'list.csv' : 'a.ts')
    fs.writeFileSync(file, kind === 'document' ? '# Ferries\n\nThey sail at eight.' : kind === 'table' ? 'Name,City\nAna,Split\nIvo,Zadar\n' : '<h1>Hi</h1>')
    if (kind !== 'code') store.put(id, { kind: kind as Shown['kind'], title: `Thing ${n}`, full: file, from: 'found', at })
    const rows = [{ kind: 'user', id: 'u', ts: at - 1000, text: 'Make it' }, ...Array.from({ length: 120 }, (_, i) => ({ kind: 'assistant', id: `x${i}`, ts: at, text: 'Working on it. '.repeat(20) })), { kind: 'assistant', id: 'a', ts: at, text: `The thing ${n} is made. Have a look.` }, { kind: 'turn', id: 't', ts: at, status: 'done' }]
    fs.writeFileSync(path.join(dir, 'chats', id, 'lead.json'), JSON.stringify(rows))
    chats.push({ id, title: `Chat ${n}`, cwd: work, createdAt: at, updatedAt: at, permission: 'auto', sessions: {} } as Chat)
    recs.set(id, [{ t: 'turn-start', ts: at - 1000, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' }, { t: 'tool', ts: at - 500, agent: 'lead', id: 'w', name: 'Write', input: '', ok: true, paths: [file] }, { t: 'turn-end', ts: at, agent: 'lead', item: 't', status: 'done', said: 'The thing is made.' }] as TraceRecord[])
  }
  store.flush()
  const heard: string[] = []
  let read = 0
  const fresh = new ShownStore((id) => path.join(dir, 'chats', id, 'result'))
  const things = new Things({
    dataDir: dir, emit: (ev) => { if (ev.type === 'thing') heard.push(ev.chatId) }, chats: () => chats, chat: (id) => chats.find((x) => x.id === id), busy: () => false, lead: () => ({ id: 'lead', name: 'Main' }), rows: () => undefined,
    records: async (id) => { read++; return recs.get(id) || [] }, writtenAt: async () => 1, made: async (id) => fresh.list(id),
  })
  const t1 = performance.now()
  const all = await things.of()
  const cold = performance.now() - t1
  same('thing10: the newest nine of 200 chats, each with its thing', [all.length, all.slice(0, 4).map((t) => t.kind)], [9, ['change', 'table', 'document', 'page']])
  same('thing10: a table and a document come with their start', [all[1].table, all[2].sheet], [{ rows: [['Name', 'City'], ['Ana', 'Split'], ['Ivo', 'Zadar']], count: 2 }, [{ t: 'h', s: 'Ferries' }, { t: 'p', s: 'They sail at eight.' }]])
  const t2 = performance.now()
  await things.of()
  const warm = performance.now() - t2
  check('thing10: quick the first time and quicker after', cold < 250 && warm < 60 && read === 9, `${cold.toFixed(0)} ms, then ${warm.toFixed(1)} ms`)
  same('thing10: a name that is no chat asks for nothing', await things.of(['../../x', 'nobody']), [])
  things.observe({ type: 'item', chatId: 'chat3', accountId: 'lead', item: { kind: 'turn', id: 't', ts: T, status: 'done' } as Item })
  things.observe({ type: 'item', chatId: 'chat3', accountId: 'lead', item: { kind: 'turn', id: 't', ts: T, status: 'done' } as Item })
  await c.until(3000, () => heard.length > 0)
  same('thing10: the window hears of it once', heard, ['chat3'])
  // The answer under way when a job ends still says that somebody is at work: it is not handed out as the new one.
  {
    let busy = true
    let slow = 900
    const said: string[] = []
    const late = new Things({ dataDir: dir, emit: (ev) => { if (ev.type === 'thing') said.push(ev.thing?.state || '') }, chats: () => chats, chat: (id) => chats.find((x) => x.id === id), busy: () => busy, lead: () => ({ id: 'lead', name: 'Main' }), rows: () => undefined, writtenAt: async () => 1, made: async (id) => fresh.list(id),
      records: async (id) => { const wait = slow; slow = 0; await new Promise((r) => setTimeout(r, wait)); return recs.get(id) || [] } })
    const first = late.one('chat192')
    busy = false
    late.observe({ type: 'item', chatId: 'chat192', accountId: 'lead', item: { kind: 'turn', id: 't', ts: T, status: 'done' } as Item })
    await c.until(3000, () => said.length > 0)
    same('thing10: a slow answer from before the end is not the last word', [(await first)?.state, said], ['growing', ['ready']])
    late.dispose()
  }
  // Old pictures are cleared away to save room: the newest one still there stands in, and with none left the thing goes by its name.
  const pageId = 'chat196'
  const pic = (n: number): string => path.join(dir, `look-${n}.jpg`)
  const real = fresh.list(pageId) as Shown[]
  const pictured = (found2: ShownVersion['found'] = []): Shown[] => [{ ...real[0], versions: [{ v: 1, at: T, look: pic(1), found: [] }, { v: 2, at: T + 1, look: pic(2), found: found2 }, { v: 3, at: T + 2, look: pic(3), found: [] }] }]
  const lookOf = async (shown: Shown[], cut = false): Promise<string[]> => {
    const one = new Things({ dataDir: dir, emit: () => {}, chats: () => chats, chat: (id) => { const x = chats.find((y) => y.id === id); return x && cut ? { ...x, recovery: { at: T } as Chat['recovery'] } : x }, busy: () => false, lead: () => ({ id: 'lead', name: 'Main' }), rows: () => undefined, records: async (id) => recs.get(id) || [], writtenAt: async () => 1, made: async () => shown })
    const looks = (await one.one(pageId))?.looks.map((x) => path.basename(x)) || ['no thing']
    one.dispose()
    return looks
  }
  for (const n of [1, 2]) fs.writeFileSync(pic(n), 'x')
  const without3 = [await lookOf(pictured()), await lookOf(pictured([{ kind: 'blank' }] as ShownVersion['found']))]
  // The app was ended between a version and its picture: the picture of the version before it stands in, if that one looks like itself.
  const bare = (found2: ShownVersion['found']): Shown[] => pictured(found2).map((s) => ({ ...s, versions: s.versions!.map((v) => (v.v === 1 ? { ...v, found: [{ kind: 'missing', file: 'a.css' }] as ShownVersion['found'] } : v.v === 3 ? { v: 3, at: v.at } : v)) }))
  same('thing10: work cut off before the picture of its last version was taken shows the one before it, too wide for a phone or with a dead button too, but none without its styles and none while it only waits for its picture', [
    await lookOf(bare([]), true), await lookOf(bare([{ kind: 'wide', over: 364 }]), true), await lookOf(bare([{ kind: 'dead' }]), true), await lookOf(bare([{ kind: 'error', text: 'x' }]), true), await lookOf(bare([])),
  ], [['look-2.jpg'], ['look-2.jpg'], ['look-2.jpg'], [], []])
  for (const n of [1, 2]) fs.rmSync(pic(n))
  same('thing10: a picture that was cleared away is stood in for by the last good one, and never by an empty frame', [...without3, await lookOf(pictured())], [['look-2.jpg'], ['look-1.jpg'], []])
  things.dispose()
  fs.rmSync(dir, { recursive: true, force: true })
}
