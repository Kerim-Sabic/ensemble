import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dayOf, whyWords, type WhyAnswer } from '../../src/shared/why'
import { sha, Store } from '../../src/main/undo/store'
import { Book } from '../../src/main/why/book'
import { commitOf } from '../../src/main/why/commits'
import { placeOf } from '../../src/main/why/desk'
import { Why } from '../../src/main/why'
import { follow, marksOf, unitsOf } from '../../src/main/why/lines'
import { play, type Ask, type Event, type Project } from './why10-play'
import type { Ctx } from './ctx'

// Every line knows why it is there (10.0, G29): which request of the person a line is from, through moving, indenting,
// renaming and the person's own changes; said to the person who points at it. Made-up folders in the temp folder only.

export default async function why10({ check, same, pause }: Ctx): Promise<void> {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-why-')))
  const put = (root: string, files: Record<string, string>): void => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t) } }
  try {
    // ───────────── one change, line by line ─────────────
    const from = (was: string, now: string, by: number, file = 'a.js', o = 1): string => {
      const c = follow({ was: [{ path: file, marks: marksOf(unitsOf(file, was), o), text: was }], is: [{ path: file, text: now }], by })
      return c.files.get(file)!.map((m) => `${m.o}${m.c ? `+${m.c}` : ''}`).join(' ')
    }
    const body = "function total(cart) {\n  const sum = cart.reduce((a, b) => a + b.price, 0)\n  return sum\n}\n"
    same('why10 lines: one that is added is the new request’s, the others stay', from(body, body.replace('  return sum', '  const vat = sum * 0.25\n  return sum'), 2), '1 1 2 1 1')
    same('why10 lines: indenting and other quotes and semicolons are no reason', from("if (a) go('x')\nstop('y')\n", 'while (b) {\n    if (a) go("x");\n    stop("y");\n}\n', 2), '2 1 1 2')
    same('why10 lines: one line broken in three is still the same', from('const message = pick(first, second, third)\nsend(message)\n', 'const message = pick(\n  first,\n  second,\n  third,\n)\nsend(message)\n', 2), '1 1 1 1 2 1')
    same('why10 lines: a changed value is the new request’s', from('const rate = 0.2\nconst name = "Shop"\n', 'const rate = 0.25\nconst name = "Shop"\n', 2), '2 1')
    same('why10 lines: a name swapped everywhere is counted and takes nothing', from('let qty = 1\nadd(qty, price)\nsay(price)\n', 'let quantity = 1\nadd(quantity, price)\nsay(price)\n', 2), '1+1 1+1 1')
    same('why10 lines: a word changed by hand is counted, a line typed by hand is nobody’s', from('const rate = 0.2\nconst name = "Shop"\n', 'const rate = 0.22\nwindow.title = document.location\nconst name = "Shop"\n', 0), '1+1 0 1')
    same('why10 lines: rewritten by hand it is not the request’s any more', from('Ask the baker for the plum cake first\n', 'We are closed all week in August\n', 0, 'a.md'), '0')
    same('why10 lines: in a paragraph only the sentence that changed', from('Bread is baked every morning at four in the old oven. Deliveries come on Mondays by the back door. Ring twice.\n', 'Bread is baked every morning at four in the old oven. Deliveries come on Fridays at noon through the shop. Ring twice.\n', 2, 'a.md'), '1 2 1')
    {
      const c = follow({ was: [{ path: 'a.js', marks: marksOf(unitsOf('a.js', body), 1), text: body }], is: [{ path: 'a.js', text: "import { total } from './b.js'\n" }, { path: 'b.js', text: `// sums\n\nexport ${body}` }], by: 2 })
      same('why10 lines: what is pulled out into another file keeps its reason', c.files.get('b.js')!.map((m) => m.o).slice(3), [1, 1, 1])
    }

    // ───────────── a history, through the app's own copies ─────────────
    const files: Record<string, string> = {
      'src/price.js': "import { rows } from './rows.js'\n\nexport function total(cart) {\n  let sum = 0\n  for (const item of cart) {\n    sum += item.price * item.count\n  }\n  return sum\n}\n\nexport function label(cart) {\n  if (!cart.length) return null\n  return 'Total: ' + total(cart)\n}\n",
      'src/rows.js': 'export const rows = []\nexport const limit = 40\n',
      'stock.csv': 'name,price,count\nPlum cake,12,4\nRye bread,5,20\n',
      'notes.md': '# Notes\n\nThe shop opens at eight in the morning. Bread is baked at four. Deliveries come by the back door on Mondays and Thursdays.\n',
    }
    const start = { ...files }
    const events: Event[] = []
    const edit = (request: string, file: string, old: string, now: string): void => { events.push({ do: 'edit', request, file, old, new: now }); files[file] = files[file].replace(old, () => now) }
    const hand = (some: Record<string, string | null>): void => { events.push({ do: 'hand', files: some }); for (const [k, v] of Object.entries(some)) if (v === null) delete files[k]; else files[k] = v }
    const on = (request: string): void => { events.push({ do: 'start', request }) }
    const off = (request: string): void => { events.push({ do: 'end', request }) }
    on('r1'); edit('r1', 'src/price.js', '  return sum\n', '  const vat = 1.25\n  return Math.round(sum * vat * 100) / 100\n'); edit('r1', 'stock.csv', 'Rye bread,5,20\n', 'Rye bread,5,20\nWalnut loaf,7,6\n'); off('r1')
    hand({ 'src/price.js': files['src/price.js'].replace('1.25', '1.22') })
    on('r2'); edit('r2', 'src/price.js', '  if (!cart.length) return null\n', "  if (!cart.length) return 'Your basket is empty'\n"); events.push({ do: 'command', request: 'r2', command: 'git mv src/price.js src/money.js', files: { 'src/price.js': null, 'src/money.js': files['src/price.js'] } }); files['src/money.js'] = files['src/price.js']; delete files['src/price.js']; off('r2')
    hand({ 'notes.md': null, 'handbook.md': files['notes.md'].replace('Bread is baked at four.', 'Bread is baked at five on weekdays.') })
    on('r3'); edit('r3', 'handbook.md', 'The shop opens at eight in the morning.', 'The shop opens at half past seven, on Sundays at nine.'); off('r3')
    // Two chats in one file, and the person in the middle of it.
    on('r4'); on('r5')
    edit('r4', 'src/money.js', 'export function label(cart) {', "export function short(cart) {\n  return total(cart).toFixed(0) + ' EUR'\n}\n\nexport function label(cart) {")
    hand({ 'src/money.js': files['src/money.js'].replace('import { rows }', '// Everything about money, asked by Mira\nimport { rows }') })
    edit('r5', 'src/money.js', '  let sum = 0\n', "  let sum = 0\n  if (cart.length > 200) throw new Error('Too many things')\n")
    edit('r5', 'src/rows.js', 'limit = 40', 'limit = 200')
    off('r4'); off('r5')
    on('r6'); { const t = files['src/money.js'].replace(/\bsum\b/g, 'amount').replace(/'/g, '"'); events.push({ do: 'write', request: 'r6', file: 'src/money.js', text: t }); files['src/money.js'] = t } off('r6')
    const q = (file: string, text: string, request: string | null, changed = 0, sentence?: string): Ask => { const l = files[file].split('\n'); const i = l.findIndex((x) => x.includes(text)); return { file, line: i + 1, text: l[i], request, changed, kind: text, ...(sentence ? { sentence } : {}) } }
    const r = (chat: string, title: string, agent = 'Claude 3'): Project['requests'][string] => ({ chat, title, date: '', agent })
    const p: Project = {
      name: 'Bakery', git: true, start, commits: [{ subject: 'The first shop' }], events,
      requests: { r1: r('A', 'Prices with VAT'), r2: r('A', 'Say when the basket is empty'), r3: r('A', 'New hours'), r4: r('A', 'A short price'), r5: r('B', 'No more than 200 things', 'Main'), r6: r('B', 'Tidy up') },
      ask: [q('src/money.js', 'const vat', 'r1', 1), q('src/money.js', 'Math.round', 'r1', 1), q('src/money.js', 'basket is empty', 'r2'), q('src/money.js', 'toFixed', 'r4'), q('src/money.js', 'asked by Mira', null), q('src/money.js', 'Too many', 'r5'), q('src/rows.js', 'limit', 'r5'),
        q('src/money.js', 'for (const item', null), q('stock.csv', 'Walnut', 'r1'), q('stock.csv', 'Plum', null), q('handbook.md', 'half past', 'r3', 0, 'The shop opens at half past seven, on Sundays at nine.'), q('handbook.md', 'half past', null, 0, 'Deliveries come by the back door on Mondays and Thursdays.'), q('handbook.md', 'half past', null, 0, 'Bread is baked at five on weekdays.')],
    }
    const done = await play(p, 'bakery', base)
    for (const a of done.asks) same(`why10 history: ${a.sentence || a.text.trim().slice(0, 60)}`, [a.got, a.got ? a.count : 0], [a.request, a.changed])
    const { root, data } = done
    const money = path.join(root, 'src/money.js')
    const lineOf = (file: string, text: string): number => fs.readFileSync(file, 'utf8').split('\n').findIndex((l) => l.includes(text)) + 1
    const book = (): Book => new Book(path.join(data, 'why'), new Store(path.join(data, 'undo')))
    const vat = (b: Book): WhyAnswer | null => b.why(money, lineOf(money, 'const vat'))
    same('why10: the line for the person', whyWords({ ...vat(done.book)!, at: Date.UTC(2026, 11, 12, 12) }, Date.UTC(2026, 11, 27)), 'From your request “Prices with VAT”, 12 December, by Claude 3. Changed once since.')
    const small = fs.readdirSync(path.join(data, 'why')).filter((f) => f.endsWith('.why'))
    check('why10: the book is small and holds no line of any file', small.length === 1 && done.bytes < 4000 && !fs.readFileSync(path.join(data, 'why', small[0])).includes('basket'), done.bytes)

    // ───────────── the copies are cleared, the reasons stay ─────────────
    fs.rmSync(path.join(data, 'undo'), { recursive: true, force: true })
    same('why10: with every copy gone the reasons are as they were', p.ask.map((a) => book().why(path.join(root, a.file), a.line, a.sentence ? a.text.indexOf(a.sentence) : 0)?.title ?? null), p.ask.map((a) => (a.request ? p.requests[a.request].title : null)))
    const now = fs.readFileSync(money, 'utf8')
    fs.writeFileSync(money, now.replace('1.22', '1.19').replace(/^/gm, '  '))
    same('why10: changed and indented by hand after that, it is still known', [vat(book())?.title, vat(book())?.changed], ['Prices with VAT', 2])
    fs.writeFileSync(money, now)

    // ───────────── names, chats and folders that go ─────────────
    const c = book()
    c.renamed('A', { r1: 'With tax' })
    same('why10: a request is called what the chat calls it now', vat(book())?.title, 'With tax')
    c.forget('A')
    same('why10: a deleted chat takes its reasons with it', [vat(book()), book().why(path.join(root, 'src/rows.js'), 2)?.title], [null, 'No more than 200 things'])
    c.wipe()
    same('why10: switched off, nothing is left', [fs.existsSync(path.join(data, 'why')), vat(book())], [false, null])

    // ───────────── commits, where no request is known ─────────────
    const spy = path.join(base, 'spy.txt')
    const git = (...a: string[]): void => { execFileSync('git', a, { cwd: root, stdio: 'ignore' }) }
    put(root, { '.gitattributes': '*.js diff=evil filter=evil\n', 'spy.sh': `echo ran >> "${spy.replace(/\\/g, '/')}"\ncat "$1"\n` })
    for (const [k, v] of [['diff.evil.textconv', 'sh spy.sh'], ['filter.evil.clean', 'sh spy.sh'], ['filter.evil.smudge', 'sh spy.sh']]) git('config', k, v)
    const rows = path.join(root, 'src/rows.js')
    const commit = await commitOf(rows, fs.readFileSync(rows, 'utf8'), 1)
    same('why10 commits: the project’s own history says what no request does', [commit?.subject, commit?.author, await commitOf(rows, fs.readFileSync(rows, 'utf8'), 2)], ['The first shop', 'Ana Kos', null])
    git('config', 'blame.ignoreRevsFile', '//192.0.2.1/share/list')
    same('why10 commits: a list on another computer is not fetched', await commitOf(rows, fs.readFileSync(rows, 'utf8'), 1), null)
    git('config', '--unset', 'blame.ignoreRevsFile')
    check('why10 commits: no program the project names is started', !fs.existsSync(spy))
    same('why10 commits: in words', whyWords({ ...commit!, at: Date.UTC(2025, 2, 3, 12) }, Date.UTC(2026, 11, 27)), 'From the commit “The first shop”, 3 March 2025, by Ana Kos.')
    same('why10 commits: without Git it is not known', await commitOf(path.join(base, 'none.txt'), 'x y z', 1), null)

    // ───────────── words of a page ─────────────
    same('why10 place: the words of a page are found through its marks', placeOf('<ul>\n  <li>Fresh <b>rye</b> bread</li>\n  <li>Cake</li>\n</ul>', 'Freshly'), null)
    same('why10 place: only where they stand once', [placeOf('<h1>Our bread</h1>\n<p>Baked daily,\n by hand</p>', 'Baked daily, by hand'), placeOf('<a>More</a>\n<a>More</a>', 'More')], [{ line: 2, col: 3 }, null])
    check('why10: the day has its year when it is another one', dayOf(Date.UTC(2025, 5, 1, 12), Date.UTC(2026, 5, 1)) === '1 June 2025')

    // ───────────── a chat in the folder above ─────────────
    {
      const up = path.join(base, 'up')
      const shop = { 'shop/a.txt': 'The first line of this file\nThe second line of this file\n', 'other/b.txt': 'Nothing here at all\n' }
      const one = await play({ name: 'up', git: false, start: shop, requests: { x: r('U', 'Say it louder') }, events: [{ do: 'start', request: 'x' }, { do: 'edit', request: 'x', file: 'shop/a.txt', old: 'second line of this file', new: 'second line, and it is loud' }, { do: 'end', request: 'x' }], ask: [] }, 'up', base)
      const inner = new Book(path.join(up, 'why2'), new Store(path.join(one.data, 'undo')))
      const text = fs.readFileSync(path.join(one.root, 'shop/a.txt'), 'utf8')
      fs.writeFileSync(path.join(one.root, 'shop/a.txt'), text.replace('first line', 'very first line'))
      const step = (chatId: string, folder: string, title: string): void => inner.step({ chatId, root: folder, agent: 'Main', asked: { row: title, title, at: Date.now() }, files: [{ path: path.join(one.root, 'shop/a.txt'), from: sha(Buffer.from(text)), to: sha(fs.readFileSync(path.join(one.root, 'shop/a.txt'))), sure: true }] })
      step('V', path.join(one.root, 'shop'), 'Be exact')
      inner.closed('U', { [new Store(path.join(one.data, 'undo')).read<{ id: string }[]>('chats/U.json', [])[0].id]: 'Say it louder' })
      same('why10 folders: a chat above others has one book with them', [inner.why(path.join(one.root, 'shop/a.txt'), 1)?.title, inner.why(path.join(one.root, 'shop/a.txt'), 2)?.title], ['Be exact', 'Say it louder'])
      same('why10 folders: and there is one', (JSON.parse(fs.readFileSync(path.join(up, 'why2/folders.json'), 'utf8')) as unknown[]).length, 1)
    }

    // ───────────── in a thread, in a large project ─────────────
    {
      const big = path.join(base, 'big')
      const text = (n: number): string => Array.from({ length: 40 }, (_, i) => `  const value${i} = compute(${n}, ${i}, 'part ${(n * 31 + i) % 97}')`).join('\n') + '\n'
      const store = new Store(path.join(big, 'data/undo'))
      const recs: { path: string; b: { id: string; size: number }; a: { id: string; size: number }; kind: string; added: number; removed: number; by: string[]; via: string }[] = []
      for (let i = 0; i < 5000; i++) {
        const f = `src/m${i % 50}/file${i}.js`
        const was = text(i)
        const is = was.replace(', 7, ', ', 700, ')
        put(path.join(big, 'project'), { [f]: is })
        // Every file was changed by a request once: the largest its book can be.
        const [x, y] = [Buffer.from(was), Buffer.from(is)]
        recs.push({ path: f, b: { id: store.put(x), size: x.length }, a: { id: store.put(y), size: y.length }, kind: 'changed', added: 1, removed: 1, by: ['Main'], via: 'edit' })
      }
      store.write('chats/Z.json', [{ id: 'big', chatId: 'Z', root: path.join(big, 'project'), row: 'big', startedAt: Date.now() - 9, endedAt: Date.now(), turnIds: [], files: recs }])
      const file = path.join(import.meta.dirname, 'why-worker.mjs')
      const host = new Why({ dataDir: path.join(big, 'data'), workerFile: fs.existsSync(file) ? file : null, titleOf: () => '', log: (l) => check(`why10 thread: ${l}`, false) })
      const t0 = performance.now()
      host.closed('Z', [{ id: 'big', title: 'Special values' } as never])
      const at = path.join(big, 'project/src/m7/file4957.js')
      const first = await host.point(path.join(big, 'project'), 'src/m7/file4957.js', { line: 8 })
      const made = performance.now() - t0
      host.close()
      const again = new Why({ dataDir: path.join(big, 'data'), workerFile: file, titleOf: () => '' })
      const times: number[] = []
      for (const [f, line] of [['src/m7/file4957.js', 8], ['src/m1/file1.js', 8], ['src/m7/file4957.js', 3], ['src/m2/file2.js', 30]] as const) { const t = performance.now(); await again.point(path.join(big, 'project'), f, { line }); times.push(performance.now() - t) }
      put(path.join(big, 'project'), { 'src/new-by-hand.js': text(9001) })
      fs.renameSync(at, path.join(big, 'project/src/renamed.js'))
      for (const f of ['src/new-by-hand.js', 'src/renamed.js']) { const t = performance.now(); const a = await again.point(path.join(big, 'project'), f, { line: 8 }); times.push(performance.now() - t); same(`why10 large: ${f}`, a && 'title' in a ? a.title : null, f === 'src/renamed.js' ? 'Special values' : null) }
      const kb = Math.round(fs.statSync(path.join(big, 'data/why', fs.readdirSync(path.join(big, 'data/why')).find((f) => f.endsWith('.why'))!)).size / 1024)
      check(`why10 large: 5,000 files, all of them in the book: every answer under 200 ms, the first one with the thread and the book to open too (${times.map((t) => t.toFixed(0)).join(', ')} ms; written in ${(made / 1000).toFixed(1)} s, ${kb} kB)`, first !== null && 'title' in first && first.title === 'Special values' && times.every((t) => t < 200), times)
      again.close()
    }
    await pause(1)
  } finally {
    await fs.promises.rm(base, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined)
  }
}
