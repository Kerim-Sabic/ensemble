// "Keep it up to date" (src/main/stay): what a page was made from, what is unlike the last good time, the engine with
// real scripts, and the whole way in the app from a finished job to a source that changed and its repair.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { program } from '../../src/main/buttons/programs'
import { isOrders, layOrders, ORDERS_REQUEST, orders, ordersPage, ordersSteps } from '../../src/main/providers/demo-stay'
import { Stay, type StayHost } from '../../src/main/stay'
import { carry, kindOf, lookAt, odd } from '../../src/main/stay/look'
import { daysOf, turned } from '../../src/main/stay/days'
import { fetched } from '../../src/main/stay/source'
import { follows, writtenIn, zip } from '../../src/main/stay/trial'
import { readXlsx } from '../../src/main/stay/xlsx'
import { ofOneTime, sourcesOf, stayDetail, stayLine, type StayCard } from '../../src/shared/stay'
import { numbersIn, visible } from '../../src/shared/button'
import type { Ctx } from './ctx'

const temp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'stay100-'))

export async function rules({ check, same }: Ctx): Promise<void> {
  const disk: Record<string, 'file' | 'folder'> = { 'orders.csv': 'file', days: 'folder', 'days/1.csv': 'file', 'days/2.csv': 'file', 'data/a b.xlsx': 'file', data: 'folder', 'notes.md': 'file', 'README.md': 'file', 'page.html': 'file', '.env': 'file' }
  const from = (steps: [string, unknown][], asked = '', made = ['page.html']): string[] => sourcesOf(steps.map(([name, input]) => ({ name, input })), asked, 'C:\\work\\shop', made, (r) => disk[r] || null).map((s) => `${s.kind} ${s.at}`)
  same('a file that was read', from([['Read', { file_path: 'C:\\work\\shop\\orders.csv' }], ['Write', { file_path: 'C:\\work\\shop\\page.html', content: '<p>1</p>' }]]), ['file orders.csv'])
  same('one that a command opens, and one the person named', [from([['Bash', { command: 'node -e "fs.readFileSync(\'orders.csv\')"' }]]), from([], 'Make a page from orders.csv')], [['file orders.csv'], ['file orders.csv']])
  same('a folder whose files were read one by one', from([['Read', { file_path: 'days/1.csv' }], ['Read', { file_path: 'days/2.csv' }]], 'Make a page from the folder days'), ['folder days'])
  same('an address with data, not one of a page', from([['Bash', { command: 'curl -s https://shop.example/api/orders.json' }], ['WebFetch', { url: 'https://example.com/about' }]]), ['address https://shop.example/api/orders.json'])
  same('nothing outside, nothing hidden, no notes on how to work, not the page itself', from([['Read', { file_path: 'C:\\other\\orders.csv' }], ['Read', { file_path: '.env' }], ['Read', { file_path: 'README.md' }], ['Read', { file_path: 'page.html' }]]), [])
  same('without a source there is no offer', from([['Write', { file_path: 'page.html', content: 'Hello' }]], 'Make a page that says hello'), [])

  same('the file of one week is a job for a button, one that goes on is not', ['sales/2026-w48.csv', 'hours-march.xlsx', 'KW 12.csv', 'orders.csv', 'days2.json', 'marketing.csv'].map((at) => ofOneTime({ id: 's1', kind: 'file', at })), [true, true, true, false, false, false])
  same('how a cell is written', ['12', '1,234.50', '1.234,50', '€ 3.20', '2026-12-27', '27.12.2026', 'Graz', '', 4].map(kindOf), ['whole', '1,234.50', '1.234,50', '1,234.50', 'date 2026-12-31', 'date 31.12.2026', 'words', 'blank', 'number'])
  const root = temp()
  let n = 0
  const look = (t: string, ext = 'csv') => { const f = path.join(root, `${n++}.${ext}`); fs.writeFileSync(f, t); return lookAt(f) }
  const was = look(orders(40))
  const seen = (t: string): string | null => odd('orders.csv', was, look(t))
  same('more rows, another order, one more column: fine', [seen(orders(60)), seen(orders(30)), seen(orders(40).split('\n').map((l) => (l ? `${l},x` : l)).join('\n').replace(',x', ',till'))], [null, null, null])
  check('a renamed column', /no longer has “pieces”; new in it: “quantity”/.test(seen(orders(40, 'quantity')) || ''))
  check('a line cut in the middle', /cut off/.test(seen(orders(40).slice(0, -12)) || ''), String(seen(orders(40).slice(0, -12))))
  const wide = look(orders(44).split('\n').map((l, i) => (l ? `${l},${i ? 'web' : 'channel'}` : l)).join('\n'))
  same('a column that came later may go again, one the steps know may not', [odd('orders.csv', carry(was, wide), look(orders(46))), /“pieces”/.test(odd('orders.csv', carry(was, wide), look(orders(46, 'quantity'))) || '')], [null, true])
  same('a value of a record that is gone is called by its name', odd('rates.json', look('{"base":"EUR","rates":{"USD":1.1,"CHF":0.9,"GBP":0.8}}', 'json'), look('{"base":"EUR","rates":{"CHF":0.9,"GBP":0.8}}', 'json')), '“rates” in rates.json no longer has “USD”.')
  check('half of a file', /has only 10 rows now, it had 40/.test(seen(orders(10)) || ''))
  const cells = (f: (c: string[], i: number) => void): string => orders(40).trim().split('\n').map((l, i) => { const c = l.split(','); if (i) f(c, i); return c.join(',') }).join('\n')
  check('a value left out', /1 row has nothing under “unit_price”/.test(seen(cells((c, i) => { if (i === 5) c[4] = '' })) || ''))
  check('words where there were numbers', /holds words now, not numbers/.test(seen(cells((c, i) => { if (i === 5) c[3] = 'many' })) || ''))
  check('dates written another way', /dates written like 31.12.2026/.test(seen(cells((c) => { c[0] = c[0].split('-').reverse().join('.') })) || ''))
  // 05/12: the fifth of December here, the twelfth of May there.
  const book = (from: number, to: number, first: 'day' | 'month', keep = ''): string => `date,pieces\n${keep}` + Array.from({ length: to - from + 1 }, (_, i) => new Date(Date.UTC(2026, 10, from + i)).toISOString().slice(0, 10).split('-')).map(([y, m, d], i) => `${first === 'day' ? `${d}/${m}` : `${m}/${d}`}/${y},${i + 3}\n`).join('')
  const turn = (a: string, b: string): boolean => /^Day and month seem to have changed places under “date” in orders.csv, as in \d\d\/\d\d\/2026\.$/.test(odd('orders.csv', look(a), look(b)) || '')
  const nov = book(1, 30, 'day')
  same('day and month changed places: the whole file, a file of early days, only the new rows', [turn(nov, book(1, 35, 'month')), turn(book(31, 36, 'day'), book(31, 37, 'month')), turn(nov, book(31, 35, 'month', nov.slice(12)))], [true, true, true])
  same('more days, a month that does not show the order, fewer days: fine', [odd('orders.csv', look(nov), look(book(1, 36, 'day'))), odd('orders.csv', look(nov), look(book(31, 42, 'day'))), odd('orders.csv', look(nov), look(book(4, 28, 'day')))], [null, null, null])
  same('the order once seen stays known', [turn(nov, book(31, 60, 'month')), carry(look(nov), look(book(31, 36, 'day'))).grids[0].cols[0].days?.order], [true, 'day'])
  same('the same days in another order are no change', turned(daysOf(['28/11/2026', '29/11/2026', '30/11/2026', '01/12/2026'])!, daysOf(['01/12/2026', '29/11/2026', '30/11/2026', '28/11/2026'])!), null)
  check('cents instead of euros', /times larger/.test(seen(cells((c) => { c[4] = String(Math.round(Number(c[4]) * 100)) })) || ''), String(seen(cells((c) => { c[4] = String(Math.round(Number(c[4]) * 100)) }))))
  check('empty', /empty/.test(seen('') || ''))

  // What the scripts must not have in them, and what has to follow.
  check('a number of the first page in a script', writtenIn('<p>Total 12,345.60 €</p>', [{ name: 'a.mjs', text: 'const total = 12345.6' }]).length === 1)
  check('a date of the first page in a template', writtenIn('<p>December 2026</p>', [{ name: 'a.html', text: '<h1>Orders, December 2026</h1>' }]).length === 1)
  same('colours and sizes are none', writtenIn('<p>1234 pieces</p>', [{ name: 'a.html', text: '<style>a{color:#123456;width:1024px}</style>' }]), [])
  check('a name that stays when the data has another', follows('<p>Graz leads with 5,000</p>', '<p>Graz leads with 4,100</p>', new Map([['Graz', 'Gqraz']]), 'rows and names').length === 1)
  check('numbers that stay when a third of the rows is gone', follows('<p>Total 5,120</p>', '<p>Total 5,120</p>', new Map(), 'rows').length === 1)
  const packed = zip(new Map([['xl/workbook.xml', Buffer.from('<workbook xmlns:r="x"><sheets><sheet name="Plan" sheetId="1" r:id="r1"/></sheets></workbook>')], ['xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>')], ['xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1"><v>4.5</v></c></row></sheetData></worksheet>')]]))
  same('a workbook is packed and read again', readXlsx(packed).map((s) => [s.name, s.rows]), [['Plan', [['Name', 4.5]]]])

  const at = new Date(2026, 11, 27, 14, 5).getTime()
  const card = { state: 'current', asOf: at, made: ['orders.html'], reads: [{ id: 's1', kind: 'file', at: 'orders.csv' }], times: 2 } as unknown as StayCard
  same('the line', [stayLine(card, at + 6e4), stayLine({ ...card, state: 'stopped' }, at + 864e5), stayLine({ ...card, state: 'busy' }, at)], ['As of 14:05', 'Still as of 27 Dec, 14:05', 'As of 14:05. Being made anew'])
  same('what stands behind it', [stayDetail(card, at), stayDetail({ ...card, state: 'stopped', why: 'orders.csv is empty.' }, at)], ['Made from orders.csv. When that changes, it is made anew by itself (2 times so far).', 'orders.csv is empty. What you see is the last good one.'])
  fs.rmSync(root, { recursive: true, force: true })
}

export async function engine({ check, same, until }: Ctx): Promise<void> {
  const root = temp()
  const cwd = path.join(root, 'project')
  const data = path.join(root, 'data')
  fs.mkdirSync(cwd); fs.mkdirSync(data)
  layOrders(cwd)
  const src = path.join(cwd, 'orders.csv')
  const page = path.join(cwd, 'orders.html')
  fs.writeFileSync(page, ordersPage(cwd).html)
  const said: string[] = []
  let news: string[] = []
  const host: StayHost = {
    dataDir: data, waits: { settle: 80, files: 400, address: 400 }, changed: () => undefined, tell: (_c, _a, t) => { said.push(t); return true }, allowed: async () => null, say: (c) => news.push(c.why || ''),
    run: { env: () => ({ ...process.env }) as Record<string, string>, program: (n) => program(n), ask: async () => { throw new Error('no model here') } },
    get: async (u, signal) => { const r = await fetch(u, { signal }); return { status: r.status, type: r.headers.get('content-type') || '', body: Buffer.from(await r.arrayBuffer()) } },
  }
  let stay = new Stay(host)
  const reads = [{ id: 's1', kind: 'file' as const, at: 'orders.csv' }]
  const press = (): string => { const r = stay.keep({ chatId: 'c', agentId: 'a', turnId: 't', cwd, reads, made: ['orders.html'] }); return r.ok ? r.id : r.why }
  const now = (): StayCard | undefined => stay.list()[0]
  const total = (): boolean => { const rows = fs.readFileSync(src, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')); const t = rows.reduce((a, r) => a + Math.round(Number(r[3]) * Number(r[4]) * 100), 0) / 100; return numbersIn(visible(fs.readFileSync(page, 'utf8'))).includes(String(t)) }
  try {
    // ── the proof at the press ──
    press()
    check('the agent is asked with the source by name, and told what a run looks like', said.length === 1 && /"s1": a file \(orders\.csv\)/.test(said[0]) && /out\/orders\.html/.test(said[0]))
    check('nobody else can hand steps over', stay.take('c', 'b', '{}', []) === null)
    const good = ordersSteps()
    const html = fs.readFileSync(page, 'utf8')
    const stuck = { ...good, files: [{ name: 'page.mjs', text: `import fs from 'node:fs'\nimport path from 'node:path'\nfs.copyFileSync(path.join(import.meta.dirname, 'page.html'), path.join(JSON.parse(fs.readFileSync('in.json', 'utf8')).out, 'orders.html'))` }, { name: 'page.html', text: html }] }
    const first = await stay.take('c', 'a', stuck.button, stuck.files)!
    check('a page with its numbers written in is refused, although it repeats the result', !!first.isError && /written into it/.test(first.text), first.text)
    const lead = ordersPage(cwd).html.match(/say">(\S+) ordered the most/)![1]
    const name = await stay.take('c', 'a', good.button, good.files.map((f) => ({ ...f, text: f.text.replace("esc(cafes[0][0]) + ' ordered", `'${lead}' + ' ordered`) })))!
    check('so is one with a name written into a sentence', !!name.isError && name.text.includes(`still says “${lead}”`), name.text)
    const kept = await stay.take('c', 'a', good.button, good.files)!
    check('steps that follow the source are kept', !kept.isError && now()?.state === 'current', kept.text)
    const id = now()!.id
    const saved = (): { anchors: { col: string }[] } => JSON.parse(fs.readFileSync(path.join(data, 'stay', id, 'stay.json'), 'utf8'))
    same('trying them left the page as it was', fs.readFileSync(page, 'utf8'), html)
    same('and nothing beside it', [fs.readdirSync(cwd).sort(), fs.readdirSync(path.join(data, 'stay', id)).sort()], [['orders.csv', 'orders.html'], ['stay.json', 'stay.json.sum', 'steps']])
    check('the pieces are added up by the app itself, each time', JSON.stringify(saved().anchors).includes('pieces'), JSON.stringify(saved().anchors))

    // ── the source changes ──
    const change = async (t: string, state: StayCard['state'], what: string): Promise<void> => {
      const before = now()!
      fs.writeFileSync(src, t)
      await until(what, () => now()!.state === state && (state === 'stopped' || now()!.asOf > before.asOf), 20_000)
    }
    await change(orders(90), 'current', 'six more orders: made anew by itself')
    check('the new page is right', total() && now()!.times === 1)
    const nice = fs.readFileSync(page, 'utf8')
    await change(orders(90, 'quantity'), 'stopped', 'another name for a column: it stops')
    same('the last good page stays, and one word is said', [fs.readFileSync(page, 'utf8') === nice, news.length], [true, 1])
    check('the reason is one sentence', /no longer has “pieces”/.test(now()!.why || ''), now()!.why)
    await change(orders(92), 'current', 'back in its form: current again without anybody')
    check('right again', total() && !now()!.why)
    await change(orders(92).slice(0, -9), 'stopped', 'half written: it stops')
    await change(orders(93), 'current', 'and goes on when it is whole')
    for (let i = 94; i < 100; i++) fs.writeFileSync(src, orders(i))
    await until('six changes in one breath: the last one counts', () => now()!.state === 'current' && total(), 20_000)

    // ── hands off ──
    const own = fs.readFileSync(page, 'utf8').replace('Orders of the cafés</h1>', 'Our cafés</h1>')
    fs.writeFileSync(page, own)
    await until('a page somebody worked on is no longer called current', () => now()!.state === 'stopped', 20_000)
    await change(orders(104), 'stopped', 'and stays so when the source changes')
    await until('told apart', () => /changed, but orders\.html was changed by hand/.test(now()!.why || ''), 20_000)
    same('it is not written over', [fs.readFileSync(page, 'utf8') === own, now()!.hand], [true, true])
    fs.rmSync(page)
    await until('gone, it is made again', () => fs.existsSync(page) && now()!.state === 'current' && total(), 20_000)

    // ── the page is open in a program that holds it ──
    if (process.platform === 'win32') {
      const hold = spawn('powershell.exe', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${page}', 'Open', 'Read', 'Read'); 'held'; Start-Sleep 60`], { windowsHide: true })
      await new Promise<void>((r) => hold.stdout.once('data', () => r()))
      await change(orders(106), 'stopped', 'held by another program: it cannot be written, and it does not say current')
      check('it says why', /orders\.html is open in another program/.test(now()!.why || ''), now()!.why)
      hold.kill()
      await until('let go: made anew without anybody', () => now()!.state === 'current' && total(), 20_000)
      same('nothing is left beside it', fs.readdirSync(cwd).sort(), ['orders.csv', 'orders.html'])
    }

    // ── while the app was closed ──
    stay.dispose()
    fs.writeFileSync(src, orders(110))
    stay = new Stay(host)
    same('after a start it does not say current before it has looked', now()!.state, 'looking')
    await until('then it is made anew', () => now()!.state === 'current' && total(), 20_000)
    const script = path.join(data, 'stay', id, 'steps', 'page.mjs')
    const steps = fs.readFileSync(script, 'utf8')
    fs.writeFileSync(script, `${steps}\n// other`)
    await change(orders(111), 'stopped', 'steps somebody changed do not run')
    check('and it says so', /not the ones that were proven/.test(now()!.why || ''))
    fs.writeFileSync(script, steps)
    stay.check(id)
    await until('put back, it goes on', () => now()!.state === 'current' && total(), 20_000)

    // ── the repair ──
    await change(orders(111, 'quantity'), 'stopped', 'a new form again')
    const old = fs.readFileSync(page, 'utf8')
    check('one press puts it to the team, with the reason', stay.repair(id).ok && /do not fit any more: orders\.csv no longer has “pieces”/.test(said.at(-1)!) && !!now()!.repairing)
    check('not twice', !stay.repair(id).ok)
    stay.turnEnded('c', 'a', 'The file has no prices. Nothing can be made of it.')
    same('a repair that came to nothing leaves the good page', [now()!.state, now()!.why, fs.readFileSync(page, 'utf8') === old], ['stopped', 'The file has no prices. Nothing can be made of it.', true])
    stay.repair(id)
    const mend = ordersSteps(true)
    const mended = await stay.take('c', 'a', mend.button, mend.files)!
    check('repaired steps make it current', !mended.isError && now()?.state === 'current' && total(), mended.text)
    // The team gave the page another heading: kept again as it is now, by steps that know the heading.
    const headed = fs.readFileSync(page, 'utf8').replace('cafés</h1>', 'week</h1>').replace('#6c8f4e', '#a04040')
    fs.writeFileSync(page, headed)
    await until('changed by the team: it says so', () => now()!.state === 'stopped' && !!now()!.hand, 20_000)
    stay.repair(id)
    const half = { ...mend, files: mend.files.map((f) => ({ ...f, text: f.text.replace('cafés</h1>', 'week</h1>') })) }
    const pale = await stay.take('c', 'a', half.button, half.files)!
    check('the same words in another colour are not the page as it is now', !!pale.isError && /does not look as it does now/.test(pale.text), pale.text)
    const right = await stay.take('c', 'a', half.button, half.files.map((f) => ({ ...f, text: f.text.replace('#6c8f4e', '#a04040') })))!
    same('with it, it is kept again and the change stays', [!!right.isError, now()!.state, now()!.hand, fs.readFileSync(page, 'utf8') === headed], [false, 'current', undefined, true])
    stay.remove(id)
    same('no longer kept: its steps are gone, the page stays', [fs.existsSync(path.join(data, 'stay', id)), fs.existsSync(page), stay.list()], [false, true, []])

    // ── what cannot be kept ──
    fs.writeFileSync(src, orders(40)); fs.writeFileSync(page, ordersPage(cwd).html)
    press()
    let last = { text: '', isError: false as boolean | undefined }
    for (let i = 0; i < 3; i++) last = (await stay.take('c', 'a', stuck.button, stuck.files)) || last
    same('three tries, then it says no', [now()!.state, /last try/.test(last.text), fs.readdirSync(path.join(data, 'stay'))], ['failed', true, []])
    press()
    const out = await stay.take('c', 'a', good.button, [{ name: 'page.mjs', text: "fetch('https://x.example', { method: 'POST' })" }])!
    check('steps that send something are refused', !!out.isError && /sends or changes/.test(out.text))
    const online = await stay.take('c', 'a', JSON.stringify({ ...JSON.parse(good.button), reaches: ['api.example.com'] }), good.files)!
    check('steps that want to go online too', !!online.isError && /does not go online/.test(online.text), online.text)
    stay.turnEnded('c', 'a', 'The page holds an opinion no script can work out.')
    same('the agent’s own reason is shown', now()!.why, 'The page holds an opinion no script can work out.')
    stay.remove(now()!.id)

    // ── an address ──
    let body = orders(50)
    let code = 200
    const server = http.createServer((_q, r) => { r.writeHead(code, { 'content-type': 'text/csv' }); r.end(body) })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/orders.csv`
    fs.writeFileSync(src, body); fs.writeFileSync(page, ordersPage(cwd).html)
    stay.keep({ chatId: 'c', agentId: 'a', turnId: 't', cwd, reads: [{ id: 's1', kind: 'address', at: url }], made: ['orders.html'] })
    const web = await stay.take('c', 'a', good.button, good.files)!
    check('a page from an address is kept too', !web.isError, web.text)
    body = orders(56); fs.writeFileSync(src, body)
    await until('the address has more: made anew', () => now()!.state === 'current' && total(), 20_000)
    code = 503
    await until('the address does not answer: it does not say current', () => now()!.state === 'stopped', 20_000)
    code = 200
    await until('and it is current again when it does', () => now()!.state === 'current', 20_000)
    server.closeAllConnections(); server.close()
    const shut = await fetched({ id: 's1', kind: 'address', at: url }, path.join(root, 'x'), host.get, new AbortController().signal)
    check('nobody there: said in plain words', !shut.ok && /could not be reached/.test(shut.why), JSON.stringify(shut))
  } finally {
    stay.dispose()
    await new Promise((r) => setTimeout(r, 150))
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

export async function whole(c: Ctx): Promise<void> {
  const { check, same, until } = c
  const { hub, dataDir } = await c.freshHub('stay100')
  const cwd = path.join(dataDir, 'work', 'Bakery')
  fs.mkdirSync(cwd, { recursive: true })
  layOrders(cwd)
  // The clock and the disk's own times can be some milliseconds apart: a file made in the same moment as the request looks made by the job.
  await c.pause(200)
  try {
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd, title: 'Orders' })
    hub.setPermission?.(chat.id, 'auto')
    chat.permission = 'auto'
    const items = () => hub.openChat(chat.id).items[lead.id] || []
    const ended = () => items().filter((i) => i.kind === 'turn')
    // Looking the page over takes long on a loaded computer. Once it is over, the chat must not go on "taking shape".
    const looks = hub.results.broken.bind(hub.results)
    hub.results.broken = async (...a) => { await new Promise((r) => setTimeout(r, 2500)); return looks(...a) }
    hub.send({ chatId: chat.id, to: lead.id, text: ORDERS_REQUEST })
    await until('the page is made', () => ended().length === 1 && fs.existsSync(path.join(cwd, 'orders.html')), 60_000)
    const state = () => (hub.things as unknown as { told: Map<string, string> }).told.get(chat.id)?.match(/"state":"(\w+)"/)?.[1]
    await until('after the look the page is called ready, though nothing was wrong with it', () => state() === 'ready', 8_000)
    check('the demo knows the job', isOrders(ORDERS_REQUEST))
    const turn = ended()[0]
    const o = { chatId: chat.id, accountId: lead.id, turnId: turn.id, made: [path.join(cwd, 'orders.html')] }
    same('the app knows what it was made from', hub.stayOffer(o), { reads: [{ id: 's1', kind: 'file', at: 'orders.csv' }], made: ['orders.html'] })
    same('a page made from nothing is not offered', hub.stayOffer({ ...o, made: [path.join(cwd, 'other.html')] }), null)
    check('pressed', hub.keepCurrent(o).ok && hub.stay.list()[0].state === 'making')
    await until('it is kept up to date', () => hub.stay.list()[0]?.state === 'current', 60_000)
    await until('the agent has ended its turn', () => ended().length === 2, 60_000)
    fs.writeFileSync(path.join(cwd, 'orders.csv'), orders(91))
    await until('a changed file: made anew', () => hub.stay.list()[0].times === 1, 30_000)
    same('it is the page of the new file', fs.readFileSync(path.join(cwd, 'orders.html'), 'utf8'), ordersPage(cwd).html)
    same('no turn of an agent was used for it', ended().length, 2)
    fs.writeFileSync(path.join(cwd, 'orders.csv'), orders(91, 'quantity'))
    await until('another form: it stops', () => hub.stay.list()[0].state === 'stopped', 30_000)
    check('the team is let at it', hub.stay.repair(hub.stay.list()[0].id).ok)
    await until('repaired and current', () => hub.stay.list()[0].state === 'current', 60_000)
    hub.stay.remove(hub.stay.list()[0].id)
    same('nothing is left of it but the page', [fs.readdirSync(path.join(dataDir, 'stay')), fs.existsSync(path.join(cwd, 'orders.html'))], [[], true])
  } finally {
    await hub.dispose()
  }
}
