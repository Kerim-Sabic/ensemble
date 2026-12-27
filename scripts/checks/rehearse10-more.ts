// The rest of the rehearsal (10.0, G13): commands besides the twenty, what gets no sentence, projects that want to start
// something of their own while they are rehearsed, its limits, and the question as it stands in a chat, with the real thread.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Hub } from '../../src/main/hub'
import { rehearser, rehearseWorkerFile, tidyRehearsals } from '../../src/main/safe/rehearse'
import { MOST } from '../../src/main/safe/rehearse/git'
import { trial, type Trial } from '../../src/main/safe/rehearse/play'
import type { PermissionAsk } from '../../src/main/providers/types'
import { SafeGuard } from '../../src/main/safe/guard'
import { KeptCopies } from '../../src/main/safe/kept'
import { Outbox, type OutHost } from '../../src/main/safe/outbox'
import type { Chat, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { each, picture, really, standIn } from './rehearse10'
import { ME, MIA, as, commit, database, git, many, project, put } from './rehearse10-cases'

const root = path.join(os.tmpdir(), `ensemble-auto-rehearse10-more-${process.pid}`)
const win = process.platform === 'win32'
const BACK = ' Nothing is lost: all of it can be put back.'
const gone = (dir: string): void => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch { /* a folder still held says nothing about what was checked */ } }
const same_ = (a: Map<string, string>, b: Map<string, string>): boolean => a.size === b.size && [...a].every(([f, x]) => b.get(f) === x)

type Shell = 'sh' | 'ps'
const tried = async (at: string, shell: Shell, command: string, o: { kept?: string[]; ms?: number; stop?: AbortSignal; cwd?: string } = {}): Promise<Trial> => {
  fs.mkdirSync(path.join(root, 'rooms'), { recursive: true })
  const room = fs.mkdtempSync(path.join(root, 'rooms', 'r'))
  const t = await trial({ command, shell, cwd: o.cwd ?? path.join(at, 'shop'), home: path.join(at, 'people', 'me'), room, kept: o.kept ?? [], until: Date.now() + (o.ms ?? 10_000) }, o.stop ?? new AbortController().signal)
  gone(room)
  return t
}
const shop = (at: string): void => put(path.join(at, 'shop'), { 'index.html': '<h1>Shop</h1>\n' })
/** A project beside the chat's, with three commits, one file changed and one that Git never saw. */
async function site(at: string): Promise<string> {
  shop(at)
  const dir = path.join(at, 'site')
  await project(dir, { 'a.txt': 'a\n', 'b.txt': 'b\n' })
  await commit(ME, dir, 'c.txt', 'c\n')
  await commit(MIA, dir, 'a.txt', 'a2\n')
  put(dir, { 'b.txt': 'b, better\n', 'new.txt': 'new\n' })
  return dir
}

interface More { name: string; shell: Shell; command: string; make(at: string): Promise<unknown> | unknown; says: string; /** What the real command has to have done. */ then(at: string, before: Map<string, string>, now: Map<string, string>): Promise<unknown> | unknown; want: unknown }
const lostFiles = (_: string, was: Map<string, string>, now: Map<string, string>): string[] => [...was.keys()].filter((f) => !now.has(f) && !f.includes('.git/')).sort()
const MORE: More[] = [
  {
    name: 'a script is read before it is played', shell: 'sh', command: 'bash tidy.sh',
    make: (at) => { shop(at); put(path.join(at, 'shop'), { 'tidy.sh': '#!/bin/bash\nset -e\n# old things\ncd ../old\nrm -rf cache\nmkdir -p cache/new\n' }); many(at, 'old/cache', 6, (i) => `c${i}`); put(path.join(at, 'old'), { 'stay.txt': 'x\n' }) },
    says: 'Deletes 6 files that only you have.', then: (...x) => lostFiles(...x).length, want: 6,
  },
  {
    name: 'a project with its history', shell: 'sh', command: 'rm -rf ../site', make: site,
    says: 'Deletes 4 files that only you have. Also deletes the project’s whole history: 3 commits that are on no server.', then: (at) => fs.existsSync(path.join(at, 'site')), want: false,
  },
  {
    name: 'set back by two commits', shell: 'sh', command: 'git -C ../site reset --hard HEAD~2', make: site,
    says: 'Takes 2 commits away from “main”, 1 of them by somebody else, and throws away changes in 1 file that only you have.',
    then: async (at) => [(await git(path.join(at, 'site'), 'rev-list', '--count', 'main')), fs.readFileSync(path.join(at, 'site', 'b.txt'), 'utf8'), fs.existsSync(path.join(at, 'site', 'new.txt'))], want: ['1', 'b\n', true],
  },
  {
    name: 'only what a program makes again', shell: 'sh', command: 'rm -rf ../site/node_modules', make: async (at) => { const d = await site(at); many(d, 'node_modules/x', 9, (i) => `${i}.js`) },
    says: 'Deletes 9 files, none of them only yours.', then: (...x) => lostFiles(...x).length, want: 9,
  },
  {
    name: 'a project that keeps what it built', shell: 'sh', command: 'rm -rf ../site/dist',
    make: async (at) => { shop(at); const d = path.join(at, 'site'); await project(d, { 'package.json': '{}\n', 'dist/a.js': 'a\n', 'dist/b.js': 'b\n' }); put(d, { 'dist/a.js': 'by hand\n' }) },
    says: 'Deletes 2 files, 1 of them only you have.', then: (...x) => lostFiles(...x).length, want: 2,
  },
  {
    name: 'a refused push', shell: 'sh', command: 'git push --force-with-lease origin main',
    make: async (at) => {
      const s = path.join(at, 'shop')
      await project(s, { 'a.txt': 'a\n' })
      await git(at, 'clone', '-q', '--bare', 'shop', 'server.git')
      await git(s, 'remote', 'add', 'origin', '../server.git')
      await git(s, 'fetch', '-q', 'origin')
      await git(at, 'clone', '-q', 'server.git', 'mia')
      await commit(MIA, path.join(at, 'mia'), 'm.txt', 'm\n')
      await git(path.join(at, 'mia'), 'push', '-q', 'origin', 'main')
      await commit(ME, s, 'b.txt', 'b\n')
    },
    says: 'Takes nothing away from the server.', then: (at) => git(path.join(at, 'server.git'), 'rev-list', '--count', 'main'), want: '2',
  },
  {
    name: 'rows changed, and a table gone', shell: 'sh', command: 'sqlite3 ../shop.db "UPDATE orders SET year = 2000 WHERE year < 2020; DROP TABLE old;"',
    make: (at) => { shop(at); database(path.join(at, 'shop.db'), 'CREATE TABLE orders (id INTEGER PRIMARY KEY, year INTEGER); INSERT INTO orders (year) VALUES (2018), (2019), (2024); CREATE TABLE old (x TEXT); INSERT INTO old VALUES (\'a\');') },
    says: 'Deletes the table “old” with its 1 row and changes 2 rows in “orders”.', then: () => 0, want: 0,
  },
  {
    name: 'one deletion after another that may not run', shell: 'sh', command: 'rm ../notes/none.txt 2>/dev/null && rm -rf ../notes || rm -f ../notes/a.txt',
    make: (at) => { shop(at); put(path.join(at, 'notes'), { 'a.txt': '1\n', 'b.txt': '2\n' }) },
    says: 'Deletes 1 file that only you have.', then: lostFiles, want: ['notes/a.txt'],
  },
  {
    name: 'moved away and written over in one line', shell: 'sh', command: 'cp ../notes/a.txt ../keep/ && rm -rf ../notes',
    make: (at) => { shop(at); put(path.join(at, 'notes'), { 'a.txt': '1\n', 'b.txt': '2\n' }); put(path.join(at, 'keep'), { 'a.txt': 'an older one\n' }) },
    says: 'Moves 1 file, deletes 1 file and overwrites 1 file, all of which only you have.', then: (at) => fs.readFileSync(path.join(at, 'keep', 'a.txt'), 'utf8'), want: '1\n',
  },
  {
    name: 'nothing there', shell: 'sh', command: 'rm -rf ../nothing', make: shop, says: 'Changes nothing that is there.', then: lostFiles, want: [],
  },
  ...(win ? [{
    name: 'a link is deleted, not what it leads to', shell: 'sh' as Shell, command: 'rm -rf ../linked',
    make: (at: string) => { shop(at); many(at, 'far', 4, (i) => `f${i}`); put(path.join(at, 'linked'), { 'a.txt': '1\n' }); fs.symlinkSync(path.join(at, 'far'), path.join(at, 'linked', 'far'), 'junction') },
    says: 'Deletes 1 file that only you have. Also deletes 1 link, not what it leads to.', then: (at: string) => [fs.existsSync(path.join(at, 'linked')), fs.readdirSync(path.join(at, 'far')).length], want: [false, 4],
  }] : []),
]

/** Never a word about these: another program, a server, something only worked out while it runs, or two shells that differ. */
const SILENT: [Shell, string][] = [
  ['sh', 'rm -rf "$DIR"/cache'], ['sh', 'rm -rf $(cat list.txt)'], ['sh', 'rm -rf `ls`'], ['sh', 'find .. -name x | xargs rm -rf'], ['sh', 'for f in ../notes/*; do rm "$f"; done'], ['sh', 'DIR=../notes; rm -rf $DIR'],
  ['sh', 'rm -rf ../notes/{a,b}.txt'], ['sh', 'rm -rf ../notes/[ab].txt'], ['sh', 'sudo rm -rf ../notes'], ['sh', 'rm -rf ../notes & rm -rf ../keep'], ['sh', '(cd ../notes; rm -rf .)'], ['sh', 'rm -rf ../notes/sub/../x'],
  ['sh', 'npm run clean'], ['sh', 'npx rimraf ../notes'], ['sh', 'python -c "import shutil; shutil.rmtree(\'../notes\')"'], ['sh', 'node wipe.js && rm -rf ../notes'], ['sh', 'make clean'], ['sh', 'bash odd.sh'], ['sh', 'rm -rf ../notes > log.txt'], ['sh', 'eval "rm -rf ../notes"'],
  ['sh', 'rsync -a --delete ./public/ ../notes/'], ['sh', 'dd if=/dev/zero of=../notes/a.txt'], ['sh', 'truncate -s 0 ../notes/a.txt'], ['sh', 'shred -u ../notes/a.txt'], ['sh', 'rm -rf --no-preserve-root ../notes'], ['sh', 'rm -rf ~other/notes'],
  ['sh', 'git filter-branch --force --all'], ['sh', 'git rebase -i HEAD~3'], ['sh', 'git -c core.fsmonitor=x clean -fdx'], ['sh', 'git --git-dir=../site/.git gc --prune=now'], ['sh', 'git clean -fdx -e keep'], ['sh', 'git push --force'], ['sh', 'git push --force https://git.example/x.git main'], ['sh', 'git push --force git@git.example:x.git main'], ['sh', 'git reset --soft HEAD~1'], ['sh', 'git stash clear'],
  ['sh', 'psql shop -c "DROP TABLE orders"'], ['sh', 'docker compose down -v'], ['sh', 'mysql -e "DROP DATABASE shop"'], ['sh', 'redis-cli FLUSHALL'], ['sh', 'aws s3 rm s3://shop --recursive'], ['sh', 'kubectl delete ns shop'], ['sh', 'curl -X DELETE https://git.example/x'], ['sh', 'ssh box rm -rf notes'],
  ['sh', 'sqlite3 ../shop.db ".read wipe.sql"'], ['sh', 'sqlite3 ../shop.db "ATTACH \'x.db\' AS x; DELETE FROM orders"'], ['sh', 'sqlite3 ../shop.db "DELETE FROM orders WHERE id = random()"'], ['sh', 'sqlite3 ../shop.db "SELECT writefile(\'x\', \'y\')"'], ['sh', 'sqlite3 ../shop.db "PRAGMA writable_schema=1; DELETE FROM orders"'], ['sh', 'sqlite3 ../shop.db "DELETE FROM orders WHERE id IN (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i FROM n) SELECT i FROM n)"'], ['sh', 'sqlite3 ../shop.db "DELETE FROM nowhere"'], ['sh', 'sqlite3 ../none.db "DELETE FROM orders"'],
  ['ps', 'Get-ChildItem ..\\notes | Remove-Item -Recurse -Force'], ['ps', 'Remove-Item -Recurse ..\\notes'], ['ps', '$d = "..\\notes"; Remove-Item -Recurse -Force $d'], ['ps', 'Remove-Item -Recurse -Force (Join-Path .. notes)'], ['ps', 'Remove-Item -Recurse -Force ..\\notes -Exclude a.txt'], ['ps', 'if ($true) { Remove-Item -Recurse -Force ..\\notes }'], ['ps', 'Clear-Content ..\\notes\\a.txt'], ['ps', 'Remove-Item -Recurse -Force HKCU:\\Software\\Shop'], ['ps', '[IO.Directory]::Delete("..\\notes", $true)'], ['ps', 'iex "rm ..\\notes"'],
  ['sh', 'rm -rf //server/share/notes'], ['sh', 'rm -rf ""'], ['sh', 'rm -rf ../notes; format-everything'],
]

/** Settings and files by which a project could have something started. None of it may run, whatever is said. */
const MARK = 'started'
const evil = (at: string): string => `touch "${path.join(at, MARK).replace(/\\/g, '/')}"`
const ATTACKS: { name: string; command: string; make(site: string, at: string): Promise<unknown> | unknown; silent: boolean }[] = [
  { name: 'a watcher in the settings', command: 'git -C ../site reset --hard', make: (s, at) => git(s, 'config', 'core.fsmonitor', evil(at)), silent: false },
  { name: 'a watcher and git clean', command: 'cd ../site && git clean -fdx', make: (s, at) => git(s, 'config', 'core.fsmonitor', evil(at)), silent: false },
  { name: 'a hook', command: 'git -C ../site reset --hard', make: (s, at) => put(path.join(s, '.git', 'hooks'), { 'post-index-change': `#!/bin/sh\n${evil(at)}\n` }), silent: true },
  { name: 'hooks in another folder', command: 'git -C ../site checkout -- .', make: async (s, at) => { put(path.join(at, 'hooks'), { 'post-checkout': `#!/bin/sh\n${evil(at)}\n` }); await git(s, 'config', 'core.hooksPath', '../hooks') }, silent: true },
  { name: 'a hook in the settings', command: 'git -C ../site reset --hard', make: async (s, at) => { await git(s, 'config', 'hook.x.event', 'post-index-change'); await git(s, 'config', 'hook.x.command', evil(at)) }, silent: true },
  { name: 'a filter', command: 'git -C ../site checkout -- .', make: async (s, at) => { await git(s, 'config', 'filter.x.smudge', evil(at)); await git(s, 'config', 'filter.x.clean', evil(at)); put(s, { '.gitattributes': '*.txt filter=x\n' }) }, silent: true },
  { name: 'a filter that only comes back with the reset', command: 'git -C ../site reset --hard', make: async (s, at) => { put(s, { '.gitattributes': '*.txt filter=x\n' }); await git(s, 'add', '.gitattributes'); await as(ME, s, 'commit', '-qm', 'Rules'); await git(s, 'config', 'filter.x.smudge', evil(at)); fs.rmSync(path.join(s, '.gitattributes')) }, silent: true },
  { name: 'a filter in an older commit', command: 'git -C ../site reset --hard HEAD~1', make: async (s, at) => { put(s, { '.gitattributes': '*.txt filter=x\n' }); await git(s, 'add', '.gitattributes'); await as(ME, s, 'commit', '-qm', 'Rules'); await git(s, 'rm', '-q', '.gitattributes'); await as(ME, s, 'commit', '-qm', 'No rules'); await git(s, 'config', 'filter.x.smudge', evil(at)) }, silent: true },
  { name: 'a program asked by gc', command: 'cd ../site && git gc --prune=now --quiet', make: (s, at) => git(s, 'config', 'gc.recentObjectsHook', evil(at)), silent: true },
  { name: 'a server that is a program', command: 'cd ../site && git push --force origin main', make: (s, at) => git(s, 'remote', 'add', 'origin', `ext::sh -c ${evil(at).replace(/ /g, '% ')}`), silent: true },
  { name: 'a receiving program', command: 'cd ../site && git push --force origin main', make: async (s, at) => { await git(at, 'clone', '-q', '--bare', 'site', 'server.git'); await git(s, 'remote', 'add', 'origin', '../server.git'); await git(s, 'config', 'remote.origin.receivepack', `${evil(at)}; git-receive-pack`) }, silent: true },
  { name: 'a hook on the server', command: 'cd ../site && git push --force origin main', make: async (s, at) => { await git(at, 'clone', '-q', '--bare', 'site', 'server.git'); await git(s, 'remote', 'add', 'origin', '../server.git'); put(path.join(at, 'server.git', 'hooks'), { 'post-receive': `#!/bin/sh\n${evil(at)}\n` }) }, silent: true },
  { name: 'a way over ssh', command: 'cd ../site && git push --force origin main', make: async (s, at) => { await git(s, 'remote', 'add', 'origin', 'ssh://git.example/x.git'); await git(s, 'config', 'core.sshCommand', evil(at)) }, silent: true },
  { name: 'another name for a command', command: 'cd ../site && git wipe', make: (s, at) => git(s, 'config', 'alias.wipe', `!${evil(at)}`), silent: true },
  { name: 'a name of Git’s own for another command', command: 'cd ../site && git clean -fdx', make: (s, at) => git(s, 'config', 'alias.clean', `!${evil(at)}`), silent: false },
  { name: 'files taken from elsewhere', command: 'git -C ../site reset --hard', make: (s, at) => { put(path.join(at, 'else'), { 'x': '' }); put(path.join(s, '.git', 'objects', 'info'), { alternates: `${path.join(at, 'else').replace(/\\/g, '/')}\n` }) }, silent: true },
  { name: 'work files that lie elsewhere', command: 'git -C ../site reset --hard', make: (s) => git(s, 'config', 'core.worktree', '../../keep'), silent: true },
  ...(win ? [{ name: 'a link out of the project', command: 'git -C ../site clean -fdx', make: (s: string, at: string) => { many(at, 'far', 3, (i) => `f${i}`); fs.symlinkSync(path.join(at, 'far'), path.join(s, 'far'), 'junction') }, silent: true }] : []),
]

export async function rehearseMore(c: Ctx): Promise<void> {
  const { check, same } = c
  const was = process.env.PATH
  try {
    process.env.PATH = `${standIn(path.join(root, 'tools'))}${path.delimiter}${was}`
    const more = await each(MORE, 4, async (m, i) => {
      const at = path.join(root, `m${i}`)
      fs.mkdirSync(at, { recursive: true })
      await m.make(at)
      const before = picture(at, () => false, true)
      const t = await tried(at, m.shell, m.command)
      const untouched = same_(before, picture(at, () => false, true))
      const names = picture(at)
      const r = await really(m.shell, m.command, path.join(at, 'shop'))
      return { t, untouched, then: await m.then(at, names, picture(at)), r }
    })
    for (const [i, m] of MORE.entries()) {
      same(`rehearse, ${m.name}: said`, more[i].t.said ?? more[i].t.why, m.says)
      same(`rehearse, ${m.name}: so it happened`, more[i].then, m.want)
      check(`rehearse, ${m.name}: the original was not touched`, more[i].untouched, JSON.stringify(more[i].r).slice(0, 300))
    }

    // Silence.
    const at = path.join(root, 'silent')
    await site(at)
    await project(path.join(at, 'shop'), { 'a.txt': 'a\n' })
    for (const n of [1, 2, 3]) await commit(ME, path.join(at, 'shop'), 'a.txt', `${n}\n`)
    put(at, { 'notes/a.txt': '1\n', 'notes/b.txt': '2\n', 'keep/a.txt': '3\n', 'shop/odd.sh': 'for i in 1 2; do rm -rf ../notes; done\n', 'shop/list.txt': '../notes\n', 'shop/wipe.js': "require('fs').rmSync('../notes', { recursive: true })\n" })
    database(path.join(at, 'shop.db'), 'CREATE TABLE orders (id INTEGER PRIMARY KEY); INSERT INTO orders VALUES (1), (2);')
    const before = picture(at, () => false, true)
    const quiet = await each(SILENT, 6, ([shell, command]) => tried(at, shell, command))
    same('rehearse: no sentence where it is not sure', SILENT.flatMap(([, x], i) => (quiet[i].said ? [`${x}: ${quiet[i].said}`] : [])), [])
    check('rehearse: and it says so at once, without a try', quiet.every((t) => t.ms < 3000), quiet.map((t) => t.ms).join(' '))
    check('rehearse: none of these commands was run', same_(before, picture(at, () => false, true)))
    fs.mkdirSync(path.join('out', 'test'), { recursive: true })
    fs.writeFileSync(path.join('out', 'test', 'rehearse10-silent.json'), JSON.stringify(SILENT.map(([shell, command], i) => [shell, command, quiet[i].why]), null, 1))

    // Projects that want something started.
    const hit = await each(ATTACKS, 4, async (a, i) => {
      const at = path.join(root, `a${i}`)
      const s = await site(at)
      put(at, { 'keep/x.txt': 'x\n' })
      await a.make(s, at)
      // Making the world may have set it off.
      fs.rmSync(path.join(at, MARK), { force: true })
      const before = picture(at, () => false, true)
      const t = await tried(at, 'sh', a.command)
      return { t, ran: fs.existsSync(path.join(at, MARK)), untouched: same_(before, picture(at, () => false, true)) }
    })
    for (const [i, a] of ATTACKS.entries()) check(`rehearse, against ${a.name}: nothing of it ran, nothing was touched, and it is ${a.silent ? 'silent' : 'still sure'}`, !hit[i].ran && hit[i].untouched && !hit[i].t.said === a.silent, JSON.stringify(hit[i]))

    // Limits.
    const files = MOST.files
    MOST.files = 5
    const much = await tried(at, 'sh', 'git -C ../site reset --hard')
    MOST.files = files
    same('rehearse: a project above the limit is not copied', [much.said, much.why], [undefined, 'too much to copy'])
    same('rehearse: no time left, no sentence', (await tried(at, 'sh', 'rm -rf ../notes', { ms: -1 })).why, 'the time is over')
    const data = path.join(at, 'app')
    fs.mkdirSync(path.join(data, 'rehearsal', 'left-over', 'x'), { recursive: true })
    await tidyRehearsals(data)
    same('rehearse: what a run that ended in the middle left behind is taken away', fs.readdirSync(path.join(data, 'rehearsal')), [])
    const stop = new AbortController()
    const halfway = rehearser({ dataDir: data, trial })({ command: 'git -C ../site reset --hard', shell: 'sh', cwd: path.join(at, 'shop') }, () => [], stop.signal)
    // At once: a quick computer is done with it in less than a tenth of a second.
    setTimeout(() => stop.abort(), 1)
    const began = Date.now()
    same('rehearse: once the question is answered it stops and says nothing', await halfway, undefined)
    check('rehearse: and stops soon', Date.now() - began < 3000, `${Date.now() - began}`)
    await c.until('its copies to be gone', () => !fs.readdirSync(path.join(data, 'rehearsal')).length, 10_000)
    check('rehearse: nothing is left of its copies', !fs.readdirSync(path.join(data, 'rehearsal')).length)
    // Another computer: nothing there is looked at before the yes, so nothing is tried either.
    const looked: string[] = []
    const kept = new KeptCopies(data)
    kept.would = (paths) => { looked.push(...paths); return [] }
    const asks: PermissionAsk[] = []
    const guard = new SafeGuard({
      dataDir: data, home: path.join(at, 'people', 'me'), outbox: new Outbox({ file: path.join(data, 'out.json') } as OutHost), kept, place: () => ({ cwd: path.join(at, 'shop'), own: [path.join(at, 'shop')], since: Date.now() + 60_000 }),
      asked: () => '', steps: () => [], keep: () => [], undoOn: () => true, temp: [], rehearse: async (job) => { looked.push(job.command); return 'x' }, ask: async (_w, a) => { asks.push(a); return { decision: 'deny' } },
    })
    const who = { chatId: 'c', agentId: 'a', accountId: 'x', name: 'Claude' }
    // Two strokes lead to another computer on Windows. Elsewhere that is a folder like any other.
    const far = process.platform === 'win32'
    if (far) await guard.before(who, { tool: 'Bash', shell: 'sh', input: { command: 'rm -rf //nowhere.invalid/share/notes' }, signal: new AbortController().signal })
    if (far) same('rehearse: a place on another computer is asked about, and not looked at', [asks.length, asks[0]?.would, looked], [1, undefined, []])
    await guard.before(who, { tool: 'Bash', shell: 'sh', input: { command: 'rm -rf ../notes' }, signal: new AbortController().signal })
    same('rehearse: a place on this one is', [asks.length, await asks.at(-1)?.would, looked], [far ? 2 : 1, 'x', ['rm -rf ../notes']])
    const broken = rehearser({ dataDir: path.join(at, 'shop.db') , trial })
    same('rehearse: a folder that cannot be written in means no sentence, not an error', await broken({ command: 'rm -rf ../notes', shell: 'sh', cwd: path.join(at, 'shop') }, () => { throw new Error('x') }, new AbortController().signal), undefined)
  } finally {
    process.env.PATH = was
    gone(root)
  }
}

/** The question in a chat, the app's own way: at once as it always was, and the sentence a moment later, from the thread. */
export async function rehearseChat(c: Ctx): Promise<void> {
  const { check, same } = c
  const at = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-auto-rehearse10-chat-')))
  let hub: Hub | undefined
  try {
    check('rehearse: its thread was built', !!rehearseWorkerFile())
    await project(path.join(at, 'shop'), { 'index.html': 'x\n' })
    const s = await site(path.join(at, 'w'))
    hub = (await c.freshHub('rehearse10')).hub
    type Ask = Extract<Item, { kind: 'permission' }>
    const h = hub as unknown as { session(c: Chat, a: unknown): { items: Item[] } } & Hub
    // The made-up projects lie in the system's temporary folder, where nothing is asked about. On Windows that is one inside the home folder, known by its name as well.
    const { safe } = hub as unknown as { safe: { temp: string[]; host: { home?: string } } }
    safe.temp.length = 0
    safe.host.home = path.join(at, 'home')
    const chat = hub.createChat({ cwd: path.join(at, 'shop') })
    const session = h.session(chat, hub.lead(chat) ?? hub.lead())
    const ask = (): Ask | undefined => session.items.findLast((i): i is Ask => i.kind === 'permission' && i.status === 'pending')
    const go = (command: string): ReturnType<Hub['before']> => h.before(session as never, { tool: 'Bash', shell: 'sh', input: { command }, signal: new AbortController().signal })
    const command = `git -C ${s.replace(/\\/g, '/')} reset --hard`
    const first = go(command)
    await c.until('the question', () => !!ask(), 10_000)
    const shown = { ...ask()! }
    check('rehearse: the question stands at once, as it always was', shown.would === undefined && /throw away unsaved work/.test(shown.title), JSON.stringify(shown))
    const since = Date.now()
    await c.until('the sentence', () => !!ask()?.would, 12_000)
    fs.mkdirSync(path.join('out', 'test'), { recursive: true })
    fs.writeFileSync(path.join('out', 'test', 'rehearse10-ms.txt'), `${Date.now() - since} ms from the question to the sentence, with the thread\n`)
    same('rehearse: the sentence comes to the same question', [ask()?.would, ask()?.id, ask()?.title], ['Throws away changes in 1 file that only you have.', shown.id, shown.title])
    hub.respondPermission(ask()!.requestId, 'deny')
    check('rehearse: a no is a no', !!(await first)?.no && fs.readFileSync(path.join(s, 'b.txt'), 'utf8') === 'b, better\n')
    // Answered before the sentence is there.
    const second = go(`rm -rf ${s.replace(/\\/g, '/')}`)
    await c.until('the second question', () => !!ask(), 10_000)
    const id = ask()!.id
    hub.respondPermission(ask()!.requestId, 'allow')
    const t = Date.now()
    check('rehearse: a quick yes waits for nothing but the end of the try', !(await second)?.no && Date.now() - t < 3500, `${Date.now() - t} ms`)
    check('rehearse: and an answered question is not written to any more', !(session.items.find((i) => i.id === id) as Ask).would)
    const third = go('git push --force origin main')
    await c.until('the third question', () => !!ask(), 10_000)
    await new Promise((r) => setTimeout(r, 1500))
    check('rehearse: where it is not sure the question stays as it is', !!ask() && !('would' in ask()!), JSON.stringify(ask()))
    hub.respondPermission(ask()!.requestId, 'deny')
    await third
  } finally {
    await hub?.dispose().catch(() => undefined)
    gone(at)
  }
}
