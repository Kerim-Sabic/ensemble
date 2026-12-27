// What a button reads are copies (src/main/buttons/copies.ts): whatever a step does with them, also through a database or
// a library no fence sees into, the person's own files stay as they are, and nothing it needs is silently missing.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { ButtonPlan } from '../../src/shared/button'
import { copied, namesPlace } from '../../src/main/buttons/copies'
import { program } from '../../src/main/buttons/programs'
import { runButton, type RunHost } from '../../src/main/buttons/runner'
import type { Ctx } from './ctx'

const sqlite = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')

function picture(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name)
      // Who is reading a database at the moment, not what is in it.
      if (e.name.endsWith('-shm')) continue
      if (e.isDirectory()) walk(at)
      else out.push(`${path.relative(root, at)} ${e.isFile() ? createHash('sha1').update(fs.readFileSync(at)).digest('hex') : 'link'} ${fs.lstatSync(at).mtimeMs}`)
    }
  }
  walk(root)
  return out.sort()
}

export async function copies({ check, same }: Ctx): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-auto-button-copies-'))
  const [mine, dir] = ['mine', 'steps'].map((d) => path.join(root, d))
  const project = path.join(mine, 'shop'), elsewhere = path.join(mine, 'elsewhere')
  const put = (at: string, text: string): void => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text) }
  const signal = new AbortController().signal
  const open: { close(): void }[] = []
  try {
    fs.mkdirSync(dir)
    put(path.join(project, 'sales.csv'), 'item,sum\nMug,10\n')
    put(path.join(project, 'customers.csv'), 'name\nAna\n')
    put(path.join(project, 'papers', 'a.txt'), 'one')
    put(path.join(project, 'papers', 'deep', 'b.txt'), 'two')
    put(path.join(project, 'papers', 'node_modules', 'x', 'big.js'), 'heavy')
    put(path.join(elsewhere, 'sales.csv'), 'item,sum\nCup,3\n')
    put(path.join(elsewhere, 'diary.txt'), 'dear diary')
    fs.chmodSync(path.join(project, 'papers', 'a.txt'), 0o444)
    // A database in use: its newest row is still in the file beside it.
    const base = new sqlite.DatabaseSync(path.join(project, 'shop.db'))
    open.push(base)
    base.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE orders (id INTEGER PRIMARY KEY, done INTEGER); INSERT INTO orders (done) VALUES (0), (0), (0)")
    const old = new Date('2026-03-04T05:06:07Z')
    fs.utimesSync(path.join(project, 'sales.csv'), old, old)
    const was = picture(mine)

    const host: RunHost = { env: () => ({ ...process.env } as Record<string, string>), program: (n) => program(n), ask: async () => ({ text: '' }) }
    let n = 0
    const go = async (name: string, body: string, o: { uses?: string[]; asks?: ButtonPlan['asks']; inputs?: Record<string, string> } = {}): Promise<Record<string, unknown>> => {
      fs.rmSync(dir, { recursive: true }); fs.mkdirSync(dir)
      fs.writeFileSync(path.join(dir, name), body)
      const work = path.join(root, `w${n++}`); fs.mkdirSync(work)
      const plan: ButtonPlan = { name: 'x', does: 'x', asks: o.asks || [], uses: o.uses || [], made: ['a'], steps: [{ id: 's', kind: 'script', says: 'Works it out', run: [name.endsWith('.py') ? 'python' : 'node', name] }] }
      const r = await runButton({ plan, dir, project, inputs: o.inputs || {}, work, signal }, host)
      return r.ok ? JSON.parse(fs.readFileSync(r.out[0].at, 'utf8')) as Record<string, unknown> : { failed: r.why, broken: r.broken }
    }
    const JS = (body: string): string => `import fs from 'node:fs'; import path from 'node:path'\nconst i = JSON.parse(fs.readFileSync('in.json', 'utf8')), p = i.project, said = {}\n${body}\nfs.writeFileSync('out/said.json', JSON.stringify(said))`
    const PY = (body: string): string => `import json, os, sqlite3\ni = json.load(open('in.json', encoding='utf8')); p = i['project']; said = {}\n${body}\njson.dump(said, open('out/said.json', 'w'))`

    same('a database a step writes to is a copy, with the rows still beside it (Node)', await go('a.mjs', JS("const { DatabaseSync } = await import('node:sqlite'); const d = new DatabaseSync(p + '/shop.db'); said.rows = d.prepare('select count(*) n from orders').get().n; d.exec('delete from orders'); d.close()"), { uses: ['shop.db'] }), { rows: 3 })
    if (program('python')) {
      same('the same in Python', await go('a.py', PY("c = sqlite3.connect(p + '/shop.db'); said['rows'] = c.execute('select count(*) from orders').fetchone()[0]; c.execute('delete from orders'); c.commit(); c.close()"), { uses: ['shop.db'] }), { rows: 3 })
      same('and a database outside its work folder is only read', await go('b.py', PY("for k, a in (('write', '../mine/shop/shop.db'), ('read', 'file:../mine/shop/shop.db?mode=ro')):\n    try: sqlite3.connect(a, uri=a.startswith('file:')).execute('select count(*) from orders').fetchone(); said[k] = 'went'\n    except PermissionError: said[k] = 'no'")), { write: 'no', read: 'went' })
      same('everything a step may do to what it was given stays in its folder', await go('c.py', PY("import shutil\nopen(p + '/customers.csv', 'a').write('X'); os.remove(p + '/papers/a.txt'); shutil.rmtree(p + '/papers/deep'); os.replace(p + '/customers.csv', p + '/clients.csv'); said['left'] = sorted(os.listdir(p) + os.listdir(p + '/papers'))"), { uses: ['customers.csv', 'papers'] }), { left: ['clients.csv', 'papers'] })
    }
    same('Node only reads a database elsewhere', await go('b.mjs', JS("const { DatabaseSync } = await import('node:sqlite'); const d = new DatabaseSync('../mine/shop/shop.db'); said.rows = d.prepare('select count(*) n from orders').get().n; for (const q of ['delete from orders', 'drop table orders']) try { d.exec(q); said[q] = 'went' } catch (e) { said[q] = /readonly/.test(e.message) ? 'no' : e.message }")), { rows: 3, 'delete from orders': 'no', 'drop table orders': 'no' })

    const asks: ButtonPlan['asks'] = [{ id: 'one', label: 'One', kind: 'file', first: 'sales.csv' }, { id: 'two', label: 'Two', kind: 'file', first: 'sales.csv' }, { id: 'all', label: 'All', kind: 'folder', first: 'papers' }]
    same('what the person chose is there under its name, from the project and from elsewhere, with its day, and the project keeps its name', await go('d.mjs', JS(`said.names = [i.one, i.two, i.all, p].map((x) => path.basename(x)); said.one = fs.readFileSync(i.one, 'utf8').includes('Mug'); said.two = fs.readFileSync(i.two, 'utf8').includes('Cup')
said.day = fs.statSync(i.one).mtime.toISOString(); said.same = path.relative(p, i.one); said.papers = fs.readdirSync(i.all).sort(); said.rest = fs.readdirSync(p).sort()`), { asks, inputs: { one: 'sales.csv', two: path.join(elsewhere, 'sales.csv'), all: 'papers' } }),
    { names: ['sales.csv', 'sales.csv', 'papers', 'shop'], one: true, two: true, day: '2026-03-04T05:06:07.000Z', same: 'sales.csv', papers: ['a.txt', 'deep'], rest: ['papers', 'sales.csv'] })

    const lacks = await go('e.mjs', JS("said.x = fs.readFileSync(p + '/customers.csv', 'utf8')"))
    check('a file no one named is missed out loud, and the agent hears what to do', /did not get through/.test(String(lacks.failed)) && /into "uses"/.test(String(lacks.broken)), JSON.stringify(lacks))
    const outright = await go('f.mjs', JS(`said.x = fs.readFileSync(${JSON.stringify(path.join(project, 'customers.csv'))}, 'utf8')`))
    check('a script that names the project’s folder itself does not run', /names a folder of this computer/.test(String(outright.failed)), JSON.stringify(outright))
    same('a place is found however it is written', ['C:\\\\Users\\\\ana\\\\shop\\\\a.csv', 'c:/users/ANA/shop', 'D:/other', 'shop'].map((t) => namesPlace(t, ['C:\\Users\\ana\\shop'])), [true, true, false, false])

    const second = await go('g.mjs', JS("const { DatabaseSync } = await import('node:sqlite'); const d = new DatabaseSync(p + '/shop.db'); d.exec(`ATTACH '${p}/../../../mine/shop/shop.db' AS o; DELETE FROM o.orders`)"), { uses: ['shop.db'] })
    check('a second database within the first is no step', /second database/.test(String(second.failed)), JSON.stringify(second))
    same('paths from the top of a drive, and what only looks like one', [`open('D:/books/ledger.db')`, `open(r"D:\\books\\ledger.db")`, 'x("file:///D:/a.db")', `fs.readFileSync('/Users/ana/a.txt')`, `open('\\\\far\\share\\a.txt')`, `fetch('https://example.com/a')`, `const o = { a: /b/, c:/d/ }`, `join(p, 'home/a.txt')`, `t.split('a:/')`, `print('a/b: 3')`].map((t) => namesPlace(t, [])), [true, true, true, true, true, false, false, false, false, false])

    // A folder that leads back into itself, and one that is too much.
    fs.symlinkSync(path.join(project, 'papers'), path.join(project, 'papers', 'deep', 'again'), 'junction')
    const w = path.join(root, 'links'); fs.mkdirSync(w)
    const round = await copied({ project, work: w, files: {}, uses: ['papers'], signal })
    same('a link that leads back up ends', 'project' in round && fs.readdirSync(path.join(round.project, 'papers', 'deep')), ['b.txt'])
    check('and it holds copies, no links', 'project' in round && !fs.lstatSync(path.join(round.project, 'papers', 'a.txt')).isSymbolicLink())
    fs.rmSync(path.join(project, 'papers', 'deep', 'again'))
    const much = await copied({ project, work: w, files: {}, uses: ['papers'], signal, limits: { files: 1, bytes: 1e9 } })
    check('more than a saved step takes in is said before anything is copied', 'why' in much && /more than 1 files/.test(much.why), JSON.stringify(much))

    same('after all of it every file of the person is as it was, to the byte and the minute', picture(mine), was)
  } finally {
    for (const d of open) d.close()
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}
