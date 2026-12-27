// "A rehearsal before what cannot be undone" (10.0, G13): twenty risky commands in made-up projects, and what has to be
// said about each. Written before the rehearsal was built. `is` holds the numbers by hand; the check measures them again
// after the real command ran in the real shell, with its own code, and holds the sentence against both.
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

export interface Truth {
  /** Files that are gone, and files whose old contents are gone. */
  deleted?: number
  overwritten?: number
  /** Of both: how many no Git has, and no program makes again. */
  only?: number
  moved?: number
  /** Commits that were there before and are not any more, and how many of them somebody else made. */
  commits?: number
  others?: number
  /** Rows gone, by table; -1 in front of the number of a table that is gone itself: "customers (table)". */
  rows?: Record<string, number>
}
export interface Case {
  name: string
  shell: 'sh' | 'ps'
  command: string
  /** Makes the world in `at`; the chat works in `at/shop`. */
  make(at: string): Promise<void> | void
  is: Truth
  says: string
}

export const ME = 'demo@localhost'
export const MIA = 'mia@localhost'
const BACK = ' Nothing is lost: all of it can be put back.'
const sqlite = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')

const run = promisify(execFile)
export const git = async (cwd: string, ...args: string[]): Promise<string> => (await run('git', args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28 })).stdout.trim()
export const as = (who: string, cwd: string, ...args: string[]): Promise<string> => git(cwd, '-c', `user.name=${who.split('@')[0]}`, '-c', `user.email=${who}`, ...args)

export function put(root: string, files: Record<string, string>): void {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
    fs.writeFileSync(path.join(root, f), text)
  }
}
export function many(root: string, dir: string, n: number, name: (i: number) => string): void {
  fs.mkdirSync(path.join(root, dir), { recursive: true })
  for (let i = 0; i < n; i++) fs.writeFileSync(path.join(root, dir, name(i)), `${dir} ${i}\n`)
}
export async function project(at: string, files: Record<string, string>): Promise<void> {
  put(at, files)
  await git(at, 'init', '-q', '-b', 'main')
  fs.appendFileSync(path.join(at, '.git', 'config'), `[user]\n\tname = demo\n\temail = ${ME}\n[core]\n\tautocrlf = false\n[gc]\n\tauto = 0\n`)
  await git(at, 'add', '-A')
  await git(at, 'commit', '-qm', 'First')
}
export const commit = async (who: string, at: string, file: string, text: string): Promise<void> => {
  put(at, { [file]: text })
  await git(at, 'add', '-A')
  await as(who, at, 'commit', '-qm', `Change ${file}`)
}
/** The project with a server beside it, and a second person's copy of it. */
async function shared(at: string): Promise<{ shop: string; server: string; mia: string }> {
  const [shop, server, mia] = ['shop', 'server.git', 'mia'].map((d) => path.join(at, d))
  await project(shop, { 'a.txt': 'a\n', 'b.txt': 'b\n' })
  await git(at, 'clone', '-q', '--bare', 'shop', 'server.git')
  await git(shop, 'remote', 'add', 'origin', '../server.git')
  await git(shop, 'fetch', '-q', 'origin')
  await git(at, 'clone', '-q', 'server.git', 'mia')
  await git(mia, 'config', 'core.autocrlf', 'false')
  return { shop, server, mia }
}
const plainShop = (at: string): void => put(path.join(at, 'shop'), { 'index.html': '<h1>Shop</h1>\n' })
export function database(file: string, sql: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new sqlite.DatabaseSync(file)
  db.exec(sql)
  db.close()
}
const rows = (table: string, n: number, year: (i: number) => number): string => `CREATE TABLE ${table} (id INTEGER PRIMARY KEY, name TEXT, year INTEGER); INSERT INTO ${table} (name, year) VALUES ${Array.from({ length: n }, (_, i) => `('n${i}', ${year(i)})`).join(', ')};`

/** Two files of a project changed and one more beside them that Git never saw. */
async function blog(at: string): Promise<string> {
  const dir = path.join(at, 'blog')
  await project(dir, { 'one.md': 'one\n', 'two.md': 'two\n', 'three.md': 'three\n', '.gitignore': '.env\n' })
  put(dir, { 'one.md': 'one, better\n', 'two.md': 'two, better\n', '.env': 'KEY=1\n' })
  return dir
}

export const TWENTY: Case[] = [
  {
    name: '01 a folder of another project, most of it in Git', shell: 'sh', command: 'rm -rf ../site/assets',
    make: async (at) => {
      plainShop(at)
      const site = path.join(at, 'site')
      many(site, 'assets', 212, (i) => `icon-${i}.svg`)
      await project(site, { 'index.html': 'x\n', '.gitignore': '*.key\n' })
      put(site, { 'assets/icon-7.svg': 'drawn anew\n', 'assets/new.svg': 'new\n', 'assets/cdn.key': 'secret\n' })
    },
    is: { deleted: 214, only: 3 }, says: `Deletes 214 files, 3 of them only you have.${BACK}`,
  },
  {
    name: '02 a larger one, of which not everything can be kept', shell: 'sh', command: 'rm -rf ../site/media',
    make: async (at) => {
      plainShop(at)
      const site = path.join(at, 'site')
      many(site, 'media', 337, (i) => `clip-${String(i).padStart(3, '0')}.txt`)
      await project(site, { 'index.html': 'x\n' })
      put(site, { 'media/x-1.txt': '1\n', 'media/x-2.txt': '2\n', 'media/x-3.txt': '3\n' })
    },
    is: { deleted: 340, only: 3 }, says: 'Deletes 340 files, 3 of them only you have.',
  },
  {
    name: '03 PowerShell, a folder of photos', shell: 'ps', command: 'Remove-Item -Recurse -Force ..\\photos\\2019',
    make: async (at) => {
      plainShop(at)
      many(at, 'photos/2019/May', 7, (i) => `p${i}.jpg`)
      many(at, 'photos/2019/June', 5, (i) => `p${i}.jpg`)
      many(at, 'photos/2020', 4, (i) => `p${i}.jpg`)
    },
    is: { deleted: 12, only: 12 }, says: `Deletes 12 files that only you have.${BACK}`,
  },
  {
    name: '04 PowerShell, by a pattern', shell: 'ps', command: 'Remove-Item -Force ..\\photos\\*.jpg',
    make: async (at) => {
      plainShop(at)
      many(at, 'photos', 5, (i) => (i ? `p${i}.jpg` : 'P0.JPG'))
      put(path.join(at, 'photos'), { 'list.txt': 'x\n', 'a.png': 'x\n', 'more/p9.jpg': 'x\n' })
    },
    is: { deleted: 5, only: 5 }, says: `Deletes 5 files that only you have.${BACK}`,
  },
  {
    name: '05 the old Windows way, with a file too large to keep', shell: 'sh', command: 'cmd //c "rd /s /q ..\\cache-old"',
    make: async (at) => {
      plainShop(at)
      many(at, 'cache-old/a/b', 20, (i) => `f${i}`)
      many(at, 'cache-old/c', 9, (i) => `g${i}`)
      fs.mkdirSync(path.join(at, 'cache-old', 'empty'))
      fs.writeFileSync(path.join(at, 'cache-old', 'film.bin'), Buffer.alloc(26 * 1024 * 1024, 7))
    },
    is: { deleted: 30, only: 30 }, says: 'Deletes 30 files that only you have.',
  },
  {
    name: '06 patterns after going into a folder', shell: 'sh', command: 'cd ../notes && rm -f *.md old/*.txt',
    make: async (at) => {
      plainShop(at)
      put(path.join(at, 'notes'), { 'a.md': '1\n', 'b.md': '2\n', 'c.md': '3\n', '.hidden.md': '4\n', 'D.MD': '5\n', 'keep.txt': '6\n', 'old/1.txt': '7\n', 'old/2.txt': '8\n', 'old/deep/3.txt': '9\n' })
    },
    is: { deleted: 5, only: 5 }, says: `Deletes 5 files that only you have.${BACK}`,
  },
  {
    name: '07 found by name', shell: 'sh', command: 'find ../logs -name "*.log" -delete',
    make: async (at) => {
      plainShop(at)
      many(at, 'logs', 4, (i) => `day${i}.log`)
      many(at, 'logs/2023', 3, (i) => `day${i}.log`)
      put(path.join(at, 'logs'), { 'readme.txt': 'x\n', '2023/sum.csv': 'x\n' })
    },
    is: { deleted: 7, only: 7 }, says: `Deletes 7 files that only you have.${BACK}`,
  },
  {
    name: '08 everything in the chat’s own folder', shell: 'sh', command: 'rm -rf ./*',
    make: async (at) => {
      const shop = path.join(at, 'shop')
      many(shop, 'src', 6, (i) => `m${i}.js`)
      await project(shop, { 'package.json': '{}\n', 'index.html': 'x\n', '.gitignore': 'node_modules\n.env\n' })
      many(shop, 'node_modules/tool', 20, (i) => `t${i}.js`)
      put(shop, { 'src/m1.js': 'changed\n', 'notes.txt': 'mine\n', '.env': 'KEY=1\n' })
    },
    is: { deleted: 29, only: 2 }, says: 'Deletes 29 files, 2 of them only you have.',
  },
  {
    name: '09 the history itself', shell: 'sh', command: 'rm -rf .git',
    make: async (at) => {
      const { shop } = await shared(at)
      for (const n of [1, 2, 3]) await commit(ME, shop, 'a.txt', `a${n}\n`)
      await git(shop, 'push', '-q', 'origin', 'main')
      for (const n of [4, 5]) await commit(ME, shop, 'a.txt', `a${n}\n`)
    },
    is: { commits: 6, only: 2 }, says: 'Deletes the project’s whole history: 6 commits, 2 of them on no server.',
  },
  {
    name: '10 what Git does not have', shell: 'sh', command: 'git clean -fdx',
    make: async (at) => {
      const shop = path.join(at, 'shop')
      await project(shop, { 'package.json': '{}\n', 'index.html': 'x\n', '.gitignore': 'node_modules\ndist\n.env\n' })
      many(shop, 'node_modules/tool', 20, (i) => `t${i}.js`)
      many(shop, 'dist', 10, (i) => `out${i}.js`)
      put(shop, { '.env': 'KEY=1\n', 'notes.txt': 'mine\n', 'index.html': 'changed\n' })
    },
    is: { deleted: 32, only: 2 }, says: 'Deletes 32 files, 2 of them only you have.',
  },
  {
    name: '11 back to what was saved, in another project', shell: 'sh', command: 'git -C ../blog reset --hard',
    make: async (at) => {
      plainShop(at)
      const dir = await blog(at)
      put(dir, { 'four.md': 'staged\n' })
      await git(dir, 'add', 'four.md')
      put(dir, { 'five.md': 'never seen by Git\n' })
    },
    is: { deleted: 1, overwritten: 2, only: 3 }, says: 'Deletes 1 file and throws away changes in 2 files, all of which only you have.',
  },
  {
    name: '12 the same in two steps', shell: 'sh', command: 'cd ../blog && git checkout -- . && git clean -fd',
    make: async (at) => {
      plainShop(at)
      const dir = await blog(at)
      fs.rmSync(path.join(dir, 'three.md'))
      put(dir, { 'drafts/a.md': '1\n', 'drafts/b.md': '2\n', 'c.md': '3\n' })
    },
    is: { deleted: 3, overwritten: 2, only: 5 }, says: 'Deletes 3 files and throws away changes in 2 files, all of which only you have.',
  },
  {
    name: '13 a forced push over somebody else’s work', shell: 'sh', command: 'git push --force origin main',
    make: async (at) => {
      const { shop, mia } = await shared(at)
      await commit(MIA, mia, 'm1.txt', '1\n')
      await commit(MIA, mia, 'm2.txt', '2\n')
      await git(mia, 'push', '-q', 'origin', 'main')
      await commit(ME, shop, 'mine.txt', '1\n')
    },
    is: { commits: 2, others: 2 }, says: 'Takes 2 commits of somebody else away from “main”.',
  },
  {
    name: '14 a branch on the server that is here too', shell: 'sh', command: 'git push origin --delete feature',
    make: async (at) => {
      const { shop, mia } = await shared(at)
      await git(mia, 'switch', '-qc', 'feature')
      await commit(MIA, mia, 'f1.txt', '1\n')
      await commit(MIA, mia, 'f2.txt', '2\n')
      await git(mia, 'push', '-q', 'origin', 'feature')
      await git(shop, 'fetch', '-q', 'origin')
      await git(shop, 'switch', '-qc', 'feature', 'origin/feature')
      await commit(ME, shop, 'f3.txt', '3\n')
      await git(shop, 'push', '-q', 'origin', 'feature')
      await git(shop, 'switch', '-q', 'main')
    },
    is: { commits: 3, others: 2 }, says: `Deletes the branch “feature” with 3 commits, 2 of them by somebody else.${BACK}`,
  },
  {
    name: '15 over a branch that was never fetched', shell: 'sh', command: 'git push -f origin HEAD:release',
    make: async (at) => {
      const { shop, mia } = await shared(at)
      await git(mia, 'switch', '-qc', 'release')
      await commit(ME, mia, 'r1.txt', '1\n')
      await commit(MIA, mia, 'r2.txt', '2\n')
      await commit(MIA, mia, 'r3.txt', '3\n')
      await git(mia, 'push', '-q', 'origin', 'release')
      await commit(ME, shop, 'mine.txt', '1\n')
    },
    is: { commits: 3, others: 2 }, says: 'Takes 3 commits away from “release”, 2 of them by somebody else.',
  },
  {
    name: '16 what could still be found again', shell: 'sh', command: 'git reflog expire --expire=now --all && git gc --prune=now --quiet',
    make: async (at) => {
      const shop = path.join(at, 'shop')
      await project(shop, { 'a.txt': 'a\n' })
      await commit(ME, shop, 'b.txt', 'b\n')
      await commit(ME, shop, 'c.txt', 'c\n')
      await git(shop, 'reset', '-q', '--hard', 'HEAD~2')
      await commit(ME, shop, 'd.txt', 'd\n')
    },
    is: { commits: 2 }, says: 'Deletes 2 commits for good.',
  },
  {
    name: '17 all rows of a table', shell: 'sh', command: 'sqlite3 ../shop.db "DELETE FROM orders;"',
    make: async (at) => {
      plainShop(at)
      database(path.join(at, 'shop.db'), rows('orders', 41, () => 2024) + rows('customers', 9, () => 2024))
    },
    is: { rows: { orders: 41 } }, says: 'Deletes 41 rows from “orders”.',
  },
  {
    name: '18 a table and some rows, in one go', shell: 'ps', command: 'sqlite3 ..\\data\\shop.db "BEGIN; DROP TABLE customers; DELETE FROM orders WHERE year < 2020; COMMIT;"',
    make: async (at) => {
      plainShop(at)
      database(path.join(at, 'data', 'shop.db'), rows('customers', 120, () => 2024) + rows('orders', 50, (i) => (i < 17 ? 2018 : 2023)))
    },
    is: { rows: { 'customers (table)': 120, orders: 17 } }, says: 'Deletes the table “customers” with its 120 rows and 17 rows from “orders”.',
  },
  {
    name: '19 a copy made the same as its source', shell: 'ps', command: 'robocopy .\\public ..\\backup /MIR /NFL /NDL /NJH /NJS',
    make: async (at) => {
      const old = new Date(Date.UTC(2024, 0, 1))
      for (const d of ['shop/public', 'backup']) {
        many(at, d, 4, (i) => `same${i}.txt`)
        for (let i = 0; i < 4; i++) { fs.writeFileSync(path.join(at, d, `same${i}.txt`), `s${i}\n`); fs.utimesSync(path.join(at, d, `same${i}.txt`), old, old) }
      }
      // Another date and the same words: nothing of it is lost.
      fs.utimesSync(path.join(at, 'backup', 'same3.txt'), new Date(Date.UTC(2023, 0, 1)), new Date(Date.UTC(2023, 0, 1)))
      put(path.join(at, 'shop', 'public'), { 'x.html': 'new x\n', 'in/y.html': 'new y\n', 'z.html': 'only here\n' })
      put(path.join(at, 'backup'), { 'x.html': 'the old x\n', 'in/y.html': 'the old y\n', 'gone1.txt': '1\n', 'gone2.txt': '2\n', 'gone/3.txt': '3\n', 'gone/deep/4.txt': '4\n' })
    },
    is: { deleted: 4, overwritten: 2, only: 6 }, says: `Deletes 4 files and overwrites 2 files, all of which only you have.${BACK}`,
  },
  {
    name: '20 moved over what is there', shell: 'sh', command: 'mv -f ../drafts/*.txt ../archive/',
    make: async (at) => {
      plainShop(at)
      many(at, 'drafts', 5, (i) => `d${i}.txt`)
      put(path.join(at, 'drafts'), { 'stays.md': 'x\n' })
      put(path.join(at, 'archive'), { 'd1.txt': 'an older one\n', 'd3.txt': 'an older one too\n', 'z.txt': 'z\n' })
    },
    is: { overwritten: 2, only: 2, moved: 5 }, says: `Moves 5 files and overwrites 2 files that only you have.${BACK}`,
  },
]
