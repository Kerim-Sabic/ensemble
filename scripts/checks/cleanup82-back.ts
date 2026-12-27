// What the last attack of 22 December 2026 on the clean-up found, each once: work that was only staged, git add -N, a
// bringing back that was cut off with nothing set aside or with a lock left behind, a Discard that would not have its
// own answer, and a project whose folder got another name.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { WorkCopies } from '../../src/main/copies'
import { WRITING } from '../../src/main/set-aside'
import { createWorktree } from '../../src/main/worktrees'
import * as words from '../../src/shared/work-copies'
import { differences, furnish, listed, picture, project, put, sh, yard, type Made } from './cleanup81-aside'
import type { Ctx } from './ctx'

const { asideWords, heldWords, lossWords } = words

const DAY = 86_400_000
const HOLD = '.ensemble-set-aside'

/** All that git says about a copy: what is staged, what is not, and what it lists. */
const state = (at: string): string[] => [sh(at, 'status', '--porcelain'), sh(at, 'ls-files', '-s'), sh(at, 'diff', '--cached'), sh(at, 'rev-parse', 'HEAD')]
/** The harshest tidying a person can do in the project meanwhile. */
const tidy = (p: string): void => {
  sh(p, 'worktree', 'prune', '--expire=now')
  sh(p, 'reflog', 'expire', '--expire=now', '--expire-unreachable=now', '--all')
  sh(p, 'gc', '-q', '--prune=now')
}
const adminOf = (at: string): string => path.resolve(at, /^gitdir: (.+?)\s*$/.exec(fs.readFileSync(path.join(at, '.git'), 'utf8'))![1])
const locks = (dir: string): string[] => fs.readdirSync(dir).filter((x) => /\.lock$|^ensemble/.test(x))

export default async function (c: Ctx): Promise<void> {
  const { check, same } = c
  const { root, copy, note, app, clear } = yard('ensemble-back82-')
  try {
    // ───── every way work can be in git's list and nowhere else ─────
    const staged = async (): Promise<void> => {
      const p = project(root, 'shop')
      const ways: [string, (at: string) => void, RegExp][] = [
        ['a change that is staged', (at) => { put(at, 'src/app.js', 'three hours of work\n'); sh(at, 'add', '-A') }, /src\/app\.js/],
        ['a new file that is staged', (at) => { put(at, 'src/new.js', 'a new module\n'); sh(at, 'add', '-A') }, /src\/new\.js/],
        ['a file that was deleted', (at) => fs.rmSync(path.join(at, 'notes.md')), /notes\.md \(deleted\)/],
        ['a folder left empty, its files deleted', (at) => { fs.rmSync(path.join(at, 'tools/run.txt')); fs.mkdirSync(path.join(at, 'tools'), { recursive: true }) }, /tools\/run\.txt \(deleted\)/],
        ['a file that was deleted, staged', (at) => sh(at, 'rm', '-q', 'notes.md'), /notes\.md \(deleted\)/],
        ['a file with a new name, staged', (at) => sh(at, 'mv', 'notes.md', 'words.md'), /words\.md/],
        ['an empty file with git add -N', (at) => { put(at, 'pkg/__init__.py', ''); sh(at, 'add', '-N', 'pkg/__init__.py') }, /pkg\/__init__\.py/],
        ['a new file with git add -N', (at) => { put(at, 'src/idea.js', 'an idea\n'); sh(at, 'add', '-N', 'src/idea.js') }, /src\/idea\.js/],
        ['a file marked as a program, staged', (at) => sh(at, 'update-index', '--chmod=+x', 'tools/run.txt'), /tools\/run\.txt/],
        ['staged, and changed again', (at) => { put(at, 'src/app.js', 'first\n'); sh(at, 'add', '-A'); put(at, 'src/app.js', 'second\n') }, /src\/app\.js/],
      ]
      const rows: { what: string; a: Made; was: Record<string, string>; git: string[]; id: string }[] = []
      const w = app('ways-app', p, () => [])
      for (const [n, [what, make, said]] of ways.entries()) for (const more of [false, true]) {
        // With something else beside it the note is kept anyway: two are enough, one staged and one with git add -N.
        if (more && n !== 1 && n !== 6) continue
        const a = await copy(p)
        make(a.at)
        if (more) put(a.at, '.env', 'KEY=only here')
        const was = picture(a.at, listed(a.at), [])
        const git = state(a.at)
        const r = await w.discard(a.wt, (await w.loss(a.wt)).stamp)
        const row = w.view().history[0]
        const name = `${what}${more ? ', with a .env beside it' : ', and nothing else'}`
        check(`${name}: discarded, and named in the list`, r.ok && !!row?.held && said.test(heldWords(row.held, 9)) && !/hidden note/.test(heldWords(row.held, 9)), JSON.stringify([r.error, row?.held]))
        rows.push({ what: name, a, was, git, id: row.id })
      }
      tidy(p)
      for (const { what, a, was, git, id } of rows) {
        const b = await w.back(id)
        same(`${what}: all of it is back, and git says what it said before`, b.ok ? [differences(was, picture(a.at, listed(a.at), [])), state(a.at)] : b, [[], git])
      }
      same('nothing is left where they were set aside', fs.readdirSync(path.join(root, HOLD)).filter((x) => /^[0-9a-f]{10}/.test(x)), [])

      // The set-aside folder is deleted by the person: what was staged is in git, and comes back all the same.
      const a = await copy(p)
      put(a.at, 'src/new.js', 'a new module\n')
      sh(a.at, 'add', '-A')
      put(a.at, '.env', 'KEY=only here')
      await w.discard(a.wt, (await w.loss(a.wt)).stamp)
      const id = w.view().history[0].id
      const gone = await w.drop([id])
      tidy(p)
      const b = await w.back(id)
      check('after Delete now, Bring back still returns what was staged', gone.deleted === 1 && b.ok && fs.readFileSync(path.join(a.at, 'src/new.js'), 'utf8') === 'a new module\n' && !fs.existsSync(path.join(a.at, '.env')), JSON.stringify([gone, b]))

      // Closed in the middle of the removal, with nothing but staged work in it.
      for (const at of ['noted', 'emptying', 'emptied', 'deleted'] as const) {
        const x = await copy(p)
        put(x.at, 'src/new.js', 'a new module\n')
        sh(x.at, 'add', '-A')
        put(x.at, 'pkg/__init__.py', '')
        sh(x.at, 'add', '-N', 'pkg/__init__.py')
        fs.rmSync(path.join(x.at, 'notes.md'))
        const was = picture(x.at, listed(x.at), [])
        const git = state(x.at)
        const one = app(`cut-${at}`, p, () => [])
        const stamp = (await one.loss(x.wt)).stamp
        one.between = (s) => {
          if (s === at) throw new Error('the app is closed')
        }
        await one.discard(x.wt, stamp).catch(() => undefined)
        await one.dispose()
        const two = app(`cut-${at}`, p, () => [])
        await two.recover()
        const row = two.view().history[0]
        const got = row && (await two.back(row.id))
        same(`closed at "${at}" while only staged work was discarded: all of it comes back`, got?.ok ? [differences(was, picture(x.at, listed(x.at), [])), state(x.at), two['saved'].journals.length] : [got, row], [[], git, 0])
        await two.dispose()
      }
      await w.dispose()
    }

    // ───── the same copy gives the same answer twice ─────
    const twice = async (): Promise<void> => {
      const p = project(path.join(root, 'same'), 'shop')
      const a = await copy(p)
      for (const f of ['.env', 'x.txt', 'y.txt', 'a.db', 'b.db', 'c.db', 'z.json', 'q.md', 'notes/one.txt', 'notes/two.txt', 'notes/three.txt', 'dist/a.js', 'dist/b.js', 'dist/c.js']) put(a.at, f, 'same')
      furnish(a.at, path.join(root, 'same'))
      const w = app('same-app', p, () => [])
      // A disk that answers in any order, as a busy one does.
      const real = fs.promises.lstat
      Object.assign(fs.promises, { lstat: async (...x: Parameters<typeof real>) => {
        const st = await real(...x)
        await new Promise((r) => (Math.random() < 0.3 ? setTimeout(r, 1) : setImmediate(r)))
        return st
      } })
      try {
        const looks = []
        for (let i = 0; i < 8; i++) looks.push(await w.loss(a.wt))
        same('nothing changed, and eight looks agree', [new Set(looks.map((l) => l.stamp)).size, new Set(looks.map((l) => JSON.stringify(l.files))).size], [1, 1])
        const r = await w.discard(a.wt, looks[0].stamp)
        check('so Discard does what was agreed to, the first time', r.ok, r.error)
      } finally {
        Object.assign(fs.promises, { lstat: real })
      }
      const b = await copy(p)
      put(b.at, '.env', 'one')
      const stamp = (await w.loss(b.wt)).stamp
      put(b.at, '.env', 'two and more')
      const no = await w.discard(b.wt, stamp)
      check('one that did change is still asked about again', !no.ok && /changed since/.test(no.error || '') && fs.existsSync(b.at), JSON.stringify(no))
      await w.dispose()
    }

    // ───── cut off on the way back ─────
    const cutOff = async (): Promise<void> => {
      const p = project(path.join(root, 'cut'), 'shop')
      let n = 0
      for (const kind of ['with a .env', 'with nothing set aside'] as const) for (const at of ['added', 'returned', 'written', 'placing', 'filled'] as const) {
        // Nothing set aside: nothing is ever returned.
        if (kind !== 'with a .env' && at === 'returned') continue
        const a = await copy(p)
        if (kind === 'with a .env') put(a.at, '.env', 'KEY=only here')
        const was = picture(a.at, listed(a.at), [])
        const name = `cut-back-${n++}`
        const one = app(name, p, () => [note(a)])
        const cleaned = await one.clean('button')
        const id = one.view().history[0].id
        one.between = (s) => {
          if (s !== at) return
          // As a git that was ended leaves it.
          const admin = adminOf(a.at)
          for (const x of ['index.lock', 'ensemble-index.lock']) fs.writeFileSync(path.join(admin, x), '')
          throw new Error('the app is closed')
        }
        await one.back(id).catch(() => undefined)
        one.between = undefined
        // Pressed once more, without a new start.
        const again = await one.back(id)
        const admin = again.ok ? adminOf(again.path) : ''
        same(`cut off at "${at}" ${kind}: pressing Bring back once more finishes it`, again.ok ? [cleaned.removed, again.path, differences(was, picture(a.at, listed(a.at), [])), fs.existsSync(path.join(a.at, WRITING)), locks(admin).filter((x) => x !== 'index.lock'), one['saved'].journals.length] : again, [1, a.at, [], false, [], 0])
        await one.dispose()
      }
      // The words, when it cannot be finished: where the folder is now, not where it was.
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      const w = app('words-app', p, () => [note(a)])
      await w.clean('button')
      const id = w.view().history[0].id
      w.between = (s) => {
        if (s === 'written') throw new Error('the app is closed')
      }
      await w.back(id)
      w.between = undefined
      const admin = adminOf(a.at)
      fs.renameSync(admin, `${admin}-away`)
      const no = await w.back(id)
      check('what stands in the way is said, with the place the folder is in', !no.ok && no.error.includes(a.at) && !no.error.includes(HOLD), JSON.stringify(no))
      fs.renameSync(`${admin}-away`, admin)
      const yes = await w.back(id)
      check('and once it is out of the way the same press finishes it', yes.ok && yes.path === a.at && fs.readFileSync(path.join(a.at, '.env'), 'utf8') === 'KEY=only here' && sh(a.at, 'status', '--porcelain') === '', JSON.stringify(yes))
      await w.dispose()
    }

    // ───── a git that outlives the app is not disturbed ─────
    const running = async (): Promise<void> => {
      const p = project(path.join(root, 'running'), 'shop')
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      const was = picture(a.at, listed(a.at), [])
      const w = app('running-app', p, () => [note(a)])
      await w.clean('button')
      const id = w.view().history[0].id
      w.between = (s) => {
        if (s === 'written') throw new Error('the app is closed')
      }
      await w.back(id)
      w.between = undefined
      const list = path.join(adminOf(a.at), 'ensemble-index')
      // A real one, waiting for input with its lock in place.
      // The program itself: on Windows the `git` in the PATH can be a small one that starts it, and ending that one lets it finish.
      const own = path.join(sh(p, '--exec-path').trim(), process.platform === 'win32' ? 'git.exe' : 'git')
      const git = spawn(fs.existsSync(own) ? own : 'git', ['update-index', '--index-info'], { cwd: a.at, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/.test(k))), GIT_INDEX_FILE: list } })
      const over = new Promise((r) => git.once('close', r))
      for (let i = 0; i < 200 && !fs.existsSync(`${list}.lock`); i++) await new Promise((r) => setTimeout(r, 50))
      const began = fs.existsSync(`${list}.lock`)
      const no = await w.back(id)
      check('a git still at work keeps its lock, and that is what Bring back says', began && !no.ok && /git is still at work/.test(no.error) && no.error.includes(a.at) && fs.existsSync(`${list}.lock`) && git.exitCode === null, JSON.stringify([began, no, fs.existsSync(`${list}.lock`), git.exitCode]))
      git.kill('SIGKILL')
      await over
      const left = fs.existsSync(`${list}.lock`)
      const yes = await w.back(id)
      same('once that git has ended, the lock it left is cleared and all of it is back', yes.ok ? [left, differences(was, picture(a.at, listed(a.at), [])), sh(a.at, 'status', '--porcelain'), locks(adminOf(a.at))] : yes, [true, [], '', []])
      await w.dispose()
    }

    // ───── the words before anything goes: how long it is kept, and what comes after ─────
    const said = (): void => {
      const loss = { exists: true, uncommitted: ['idea.txt'], files: ['.env'], commits: 1, stamp: '' }
      const read = (f: string): string => fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components', f), 'utf8')
      const ends = /kept for 30 days[^.]*, then deleted\./
      check('Discard says before it that all of it is deleted after 30 days', ends.test(lossWords(loss)) && /for 30 days.*After that it is gone\./.test(lossWords({ ...loss, uncommitted: [], files: [], commits: 0 })), lossWords(loss))
      const merge = (words as { MERGE_WORDS?: string }).MERGE_WORDS || ''
      const review = read('ReviewDialog.tsx')
      check('Merge says it before the button', ends.test(merge) && /removes this task’s own copy/.test(merge) && review.includes('{MERGE_WORDS}') && review.indexOf('{MERGE_WORDS}') < review.indexOf("'Add to my project'"), merge)
      check('and so do the notice, the setting and the list', [['settings/CopiesNotice.tsx', ends], ['Dialogs.tsx', ends], ['settings/WorkCopies.tsx', ends], ['settings/WorkCopies.tsx', /note="What removed copies held[^"]*deleted after 30 days/]].every(([f, x]) => (x as RegExp).test(read(f as string))))
      check('and what is said right after it', /kept until at least 21 Jan.* then deleted\.$/.test(asideWords({ dir: '', bytes: 0, files: 0, items: [], more: 0 }, new Date(2027, 0, 21).getTime()) || ''))
      const row = read('settings/WorkCopies.tsx')
      check('a refusal that names the folder has a button that opens it', /openPath\(away\.at\)/.test(row) && /Open the folder/.test(row))
    }

    // ───── really ended by the system while git writes, at moments nobody chose ─────
    const ended = async (): Promise<void> => {
      const p = project(path.join(root, 'kill'), 'shop')
      for (let i = 0; i < 500; i++) put(p, `many/${i % 30}/f${i}.txt`, `${i} ${'x'.repeat(3000)}\n`)
      put(p, 'many/film.bin', Buffer.alloc(12_000_000, 'a film '))
      sh(p, 'add', '-A')
      sh(p, 'commit', '-q', '-m', 'many')
      const bundle = path.join(root, 'child.mjs')
      execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/cleanup81-child.ts'), '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--external', 'electron', '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
      let real = 0
      for (const [i, after] of [20, 60, 120, 200, 320, 500].entries()) {
        const bare = i % 2 === 1
        const a = await copy(p)
        if (!bare) put(a.at, '.env', 'KEY=only here')
        const was = picture(a.at, listed(a.at), [])
        const name = `kill-${i}`
        const one = app(name, p, () => [note(a)])
        await one.clean('button')
        const id = one.view().history[0].id
        await one.dispose()
        const order = put(root, `orders/${name}.json`, JSON.stringify({ dataDir: path.join(root, name), project: p, tasks: [note(a)], act: 'back', id, step: 'added', after }))
        const said = await new Promise<string>((done) => {
          let out = ''
          const k = spawn(process.execPath, [bundle, order], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
          k.stdout.on('data', (d) => (out += d))
          k.on('close', () => done(out.trim()))
        })
        if (said === 'killed') real++
        const two = app(name, p, () => [note(a)])
        await two.recover()
        const trouble = two.view().trouble
        const got = two.view().history[0].backAt ? { ok: true as const, path: two.view().history[0].backPath! } : await two.back(id)
        same(`ended ${after} ms into bringing back${bare ? ' a copy with nothing set aside' : ''}: whole again after one press at most`, got.ok ? [trouble, got.path, differences(was, picture(a.at, listed(a.at), [])).slice(0, 3), sh(a.at, 'status', '--porcelain'), locks(adminOf(a.at)), two['saved'].journals.length] : [trouble, got], [undefined, a.at, [], '', [], 0])
        await two.dispose()
      }
      check('most of them were really ended', real >= 4, `${real} of 6`)

      // Git outlives the app that started it: it may still be writing when the next start clears what it left. Here it is
      // played by a program that goes on writing for a second and a half, so it happens every time.
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      const was = picture(a.at, listed(a.at), [])
      const one = app('kill-late', p, () => [note(a)])
      await one.clean('button')
      const id = one.view().history[0].id
      await one.dispose()
      const order = put(root, 'orders/kill-late.json', JSON.stringify({ dataDir: path.join(root, 'kill-late'), project: p, tasks: [note(a)], act: 'back', id, step: 'written' }))
      const said = await new Promise<string>((done) => {
        let out = ''
        const k = spawn(process.execPath, [bundle, order], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
        k.stdout.on('data', (d) => (out += d))
        k.on('close', () => done(out.trim()))
      })
      const aside = path.join(a.at, WRITING)
      const left = fs.existsSync(aside)
      const late = spawn(process.execPath, ['-e', `const fs = require('fs'), path = require('path'), d = path.join(process.argv[1], 'many'), end = Date.now() + 1500
        let n = 0
        const go = () => { for (let k = 0; k < 5; k++) try { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'late' + n++), 'git') } catch {} ; if (!(n % 100)) console.log(n); if (Date.now() < end) setTimeout(go, 2) }
        console.log('on'); go()`, aside], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      const over = new Promise<void>((done) => late.on('close', () => done()))
      await new Promise<void>((done) => late.stdout.once('data', () => done()))
      const two = app('kill-late', p, () => [note(a)])
      await two.recover()
      const trouble = two.view().trouble
      const by = two.view().history[0].backAt ? 'the start' : (await two.back(id)).ok ? 'a press' : 'nothing'
      await over
      same('git still at work after the app ended is waited for: the next start makes the copy whole, and says nothing went wrong', [said, left, trouble, by, differences(was, picture(a.at, listed(a.at), [])).slice(0, 3), sh(a.at, 'status', '--porcelain'), fs.existsSync(aside), two['saved'].journals.length], ['killed', true, undefined, by, [], '', false, 0])
      await two.dispose()
    }

    // ───── the project's folder gets another name during the 30 days ─────
    const renamed = async (): Promise<void> => {
      const home = path.join(root, 'renamed')
      const p = project(home, 'shop')
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      let wall = Date.now()
      let up = 5 * DAY
      const w: WorkCopies = app('renamed-app', p, () => [], { days: () => null })
      w.now = () => wall
      w.up = () => up
      const days = async (n: number): Promise<void> => {
        for (let i = 0; i < n; i++) {
          wall += DAY
          up += DAY
          await w.tick()
        }
      }
      await w.discard(a.wt, (await w.loss(a.wt)).stamp)
      const row = w.view().history[0]
      const env = path.join(row.held!.dir, '.env')
      await days(1)
      fs.renameSync(p, `${p}-2`)
      const no = await w.back(row.id)
      check('Bring back says that the project is not there, and where the files are', !no.ok && no.error.includes(p) && no.error.includes(row.held!.dir), JSON.stringify(no))
      same('and hands the window the folder to open', (no as { at?: string }).at, row.held!.dir)
      await days(40)
      check('nothing is deleted while the project is not where it was', fs.existsSync(env) && !w.view().history[0].endedAt, JSON.stringify(w.view().history[0]))
      fs.renameSync(`${p}-2`, p)
      const yes = await w.back(row.id)
      check('with its name back, all of it comes back', yes.ok && fs.readFileSync(path.join(a.at, '.env'), 'utf8') === 'KEY=only here', JSON.stringify(yes))
      const b = await copy(p)
      put(b.at, '.env', 'KEY=only here')
      await w.discard(b.wt, (await w.loss(b.wt)).stamp)
      const held = w.view().history[0].held!.dir
      await days(29)
      const still = fs.existsSync(held)
      await days(3)
      check('and with the project there, the 30 days end as before', still && !fs.existsSync(held) && !!w.view().history[0].endedAt, JSON.stringify([still, w.view().history[0]]))
      await w.dispose()
    }

    // ───── away for longer than the 30 days, and then back: the project, or the drive with the files ─────
    const returned = async (): Promise<void> => {
      type What = { gone: string; other?: boolean; back?: (from: string, to: string) => void }
      const cases: [string, (home: string, p: string) => What][] = [
        ['the project folder', (_h, p) => ({ gone: p })],
        ['the drive its files are set aside on', (h) => ({ gone: path.join(h, 'copies') })],
        ['the project, with another one in its place meanwhile', (_h, p) => ({ gone: p, other: true })],
      ]
      for (const [i, [what, how]] of cases.entries()) {
        const home = path.join(root, `returned-${i}`)
        const p = project(home, 'shop')
        const base = path.join(home, 'copies')
        fs.mkdirSync(base, { recursive: true })
        const wt = await createWorktree({ cwd: p, taskId: 't1', title: 'Raise the price', root: base })
        put(wt.path, '.env', 'KEY=only here')
        let wall = Date.now()
        let up = 5 * DAY
        const begin = (): WorkCopies => {
          // Somebody works in some chat for as long as the project is away: that it is away is seen all the same.
          const x: WorkCopies = app(`returned-app-${i}`, p, () => [], { days: () => null, busy: () => i === 0 && fs.existsSync(`${p}-away`) })
          x.now = () => wall
          x.up = () => up
          return x
        }
        let w = begin()
        const pass = async (ms: number, times = 1): Promise<void> => {
          for (let k = 0; k < times; k++) {
            wall += ms
            up += ms
            await w.tick()
          }
        }
        await w.discard(wt, (await w.loss(wt)).stamp)
        const row = w.view().history[0]
        const env = path.join(row.held!.dir, '.env')
        await pass(DAY)
        const { gone, other } = how(home, p)
        fs.renameSync(gone, `${gone}-away`)
        if (other) project(home, 'shop')
        await pass(DAY, 40)
        const due = w.view().history[0].due!
        // The app is started anew while it is away: what it knows of that is on the disk.
        await w.dispose()
        w = begin()
        await pass(DAY)
        const no = await w.back(row.id)
        if (other) fs.renameSync(gone, `${gone}-other`)
        fs.renameSync(`${gone}-away`, gone)
        await pass(60_000)
        const now = w.view().history[0]
        check(`${what} away for 40 days, then back: the next round of the app deletes nothing`, fs.existsSync(env) && !now.endedAt && !now.held?.goneAt, JSON.stringify([no, now]))
        check(`${what}: the list gives it 30 days from the day it is seen again, and never a day that is over`, due >= wall + 28 * DAY && now.due! === wall + 30 * DAY, JSON.stringify([(due - wall) / DAY, (now.due! - wall) / DAY]))
        await pass(DAY, 29)
        const b = await w.back(row.id)
        check(`${what}: Bring back returns all of it, 29 days later`, !no.ok && b.ok && b.path === wt.path && fs.existsSync(path.join(wt.path, '.env')) && fs.readFileSync(path.join(wt.path, '.env'), 'utf8') === 'KEY=only here', JSON.stringify([no, b]))
        if (other) check('and the refusal said that its files stay', !no.ok && no.error.includes(row.held!.dir) && /not deleted/.test(no.error) && no.at === row.held!.dir, JSON.stringify(no))
        if (i === 0 && b.ok) {
          // Nobody wants it: the time does end.
          await w.discard(wt, (await w.loss(wt)).stamp)
          const next = w.view().history[0]
          await pass(DAY, 29)
          // Away only between two rounds of the app, which never sees it: whoever was told that the files stay is not wrong.
          fs.renameSync(p, `${p}-away`)
          const told = await w.back(next.id)
          fs.renameSync(`${p}-away`, p)
          await pass(DAY, 30)
          const kept = fs.existsSync(next.held!.dir)
          await pass(DAY)
          check('told between two rounds that the files stay, so they do; 30 days after it was seen again the time is over', !told.ok && kept && !fs.existsSync(next.held!.dir) && !!w.view().history[0].endedAt, JSON.stringify([told, kept, w.view().history[0]]))
        }
        await w.dispose()
      }
    }

    // ───── git ended while it makes the folder: it leaves a lock of its own on it ─────
    const begun = async (): Promise<void> => {
      const p = project(path.join(root, 'begun'), 'shop')
      let n = 0
      for (const [left, files] of [['all but the end', []], ['no commit yet', ['HEAD', 'commondir']], ['only its place', ['HEAD', 'commondir', 'gitdir']]] as const) for (const bare of [false, true]) {
        if (bare && files.length) continue
        const a = await copy(p)
        if (!bare) put(a.at, '.env', 'KEY=only here')
        const was = picture(a.at, listed(a.at), [])
        const name = `begun-${n++}`
        const one = app(name, p, () => [note(a)])
        await one.clean('button')
        const id = one.view().history[0].id
        one.between = (s) => {
          if (s !== 'added') return
          const admin = adminOf(a.at)
          fs.writeFileSync(path.join(admin, 'locked'), 'initializing\n')
          for (const f of files) fs.rmSync(path.join(admin, f))
          if (files.length) fs.rmSync(path.join(a.at, '.git'))
          // The app ends here: nothing it would still do is done.
          fs.copyFileSync(path.join(root, name, 'work-copies.json'), path.join(root, `${name}.json`))
          throw new Error('the app is closed')
        }
        const admin = path.join(p, '.git/worktrees', path.basename(a.at))
        const held = one.view().history[0].held?.dir
        await one.back(id).catch(() => undefined)
        await one.dispose()
        // What the app did after it "ended" is taken back.
        const cut = path.join(root, `${name}-cut`)
        fs.mkdirSync(cut, { recursive: true })
        fs.copyFileSync(path.join(root, `${name}.json`), path.join(cut, 'work-copies.json'))
        if (!fs.existsSync(admin)) {
          sh(p, 'worktree', 'add', '-q', '-f', '--no-checkout', a.at, a.branch)
          fs.writeFileSync(path.join(admin, 'locked'), 'initializing\n')
          for (const f of files) fs.rmSync(path.join(admin, f))
          if (files.length) fs.rmSync(path.join(a.at, '.git'))
        }
        const two = app(`${name}-cut`, p, () => [note(a)])
        await two.recover()
        const b = two.view().history[0].backAt ? { ok: true as const, path: two.view().history[0].backPath! } : await two.back(id)
        same(`git ended while it made the folder, leaving ${left}${bare ? ', and nothing was set aside' : ''}: Bring back returns it where it was`, b.ok ? [b.path, differences(was, picture(a.at, listed(a.at), [])), sh(a.at, 'status', '--porcelain'), fs.existsSync(path.join(adminOf(a.at), 'locked')), !!held && fs.existsSync(held)] : b, [a.at, [], '', false, false])
        await two.dispose()
      }

      // Ended between making the file that names the project and writing it: from then on git refuses every command about
      // folders in this project, also the ones that would take that entry off its list.
      const half = (admin: string, at: string, whole = true): void => {
        fs.writeFileSync(path.join(admin, 'locked'), 'initializing')
        fs.writeFileSync(path.join(admin, 'commondir'), '')
        for (const f of fs.readdirSync(admin)) if (!['locked', 'commondir', 'gitdir', 'HEAD', 'refs'].includes(f)) fs.rmSync(path.join(admin, f), { recursive: true })
        fs.rmSync(at, { recursive: true, force: true })
        if (whole) put(at, '.git', `gitdir: ${admin.replace(/\\/g, '/')}\n`)
      }
      const lists = (at: string): string => {
        try {
          return sh(at, 'worktree', 'list', '--porcelain')
        } catch {
          return 'git refuses'
        }
      }
      for (const [n, what] of ['the app ended with it', 'the app ended with it, and nothing was set aside', 'the app ran on'].entries()) {
        const at = project(path.join(root, `half-${n}`), 'shop')
        const a = await copy(at)
        if (n !== 1) put(a.at, '.env', 'KEY=only here')
        const was = picture(a.at, listed(a.at), [])
        const name = `half-app-${n}`
        const one = app(name, at, () => [note(a)])
        await one.clean('button')
        const id = one.view().history[0].id
        const admin = path.join(at, '.git/worktrees', path.basename(a.at))
        const saved = path.join(root, `${name}.json`)
        one.between = (s) => {
          if (s !== 'added') return
          half(admin, a.at)
          fs.copyFileSync(path.join(root, name, 'work-copies.json'), saved)
          throw new Error('git was ended')
        }
        await one.back(id).catch(() => undefined)
        one.between = undefined
        let w = one
        if (n < 2) {
          await one.dispose()
          // What the app did after it "ended" is taken back.
          const cut = path.join(root, `${name}-cut`)
          fs.mkdirSync(cut, { recursive: true })
          fs.copyFileSync(saved, path.join(cut, 'work-copies.json'))
          if (!fs.existsSync(admin)) sh(at, 'worktree', 'add', '-q', '-f', '--no-checkout', a.at, a.branch)
          half(admin, a.at)
          w = app(`${name}-cut`, at, () => [note(a)])
        }
        const refused = n === 2 || lists(at) === 'git refuses'
        if (n < 2) await w.recover()
        const free = lists(at) !== 'git refuses'
        const b = w.view().history[0].backAt ? { ok: true as const, path: w.view().history[0].backPath! } : await w.back(id)
        same(`git ended with its file about the project still empty, ${what}: git answers in the project again, and Bring back returns the copy where it was`, b.ok ? [refused, free, b.path, differences(was, picture(a.at, listed(a.at), [])), sh(a.at, 'status', '--porcelain'), fs.existsSync(path.join(adminOf(a.at), 'locked'))] : [free, b], [true, true, a.at, [], '', false])
        await w.dispose()
      }
      {
        // Left by 8.4, which took the folder away and could not take the entry off the list: one press is enough.
        const at = project(path.join(root, 'half-old'), 'shop')
        const a = await copy(at)
        put(a.at, '.env', 'KEY=only here')
        const w = app('half-old-app', at, () => [note(a)])
        await w.clean('button')
        const other = await copy(at)
        const admin = path.join(at, '.git/worktrees', path.basename(a.at))
        const lay = (): void => {
          sh(at, 'worktree', 'add', '-q', '-f', '--no-checkout', a.at, a.branch)
          half(admin, a.at, false)
        }
        // One that is not surely git's own beginning of this very folder is left alone, whatever that costs.
        const keeps: boolean[] = []
        for (const make of [
          () => fs.writeFileSync(path.join(admin, 'locked'), 'on a stick in my drawer'),
          () => fs.writeFileSync(path.join(admin, 'gitdir'), `${path.join(root, 'half-old', 'elsewhere', '.git').replace(/\\/g, '/')}\n`),
          () => fs.writeFileSync(path.join(admin, 'index'), 'what somebody has staged'),
        ]) {
          lay()
          make()
          const no = await w.back(w.view().history[0].id)
          keeps.push(!no.ok && fs.existsSync(path.join(admin, 'commondir')) && fs.existsSync(path.join(w.view().history[0].held!.dir, '.env')))
          fs.rmSync(admin, { recursive: true })
        }
        same('an entry with a lock of somebody, of another place, or with something staged is left alone, and nothing set aside is lost', keeps, [true, true, true])
        lay()
        const before = lists(at)
        const b = await w.back(w.view().history[0].id)
        check('the same left behind by an older Ensemble: the first Bring back works, and the other copies of the project stay on the list', before === 'git refuses' && b.ok && b.path === a.at && fs.existsSync(path.join(a.at, '.env')) && lists(at).includes(`branch refs/heads/${other.branch}`), JSON.stringify([before, b, lists(at)]))
        await w.dispose()
      }

      // A lock somebody made, whatever it says, is not the app's to take away.
      for (const why of ['on a stick in my drawer', '']) {
        const a = await copy(p)
        put(a.at, '.env', 'KEY=only here')
        const w = app(`theirs-${why.length}`, p, () => [note(a)])
        await w.clean('button')
        const id = w.view().history[0].id
        sh(p, 'worktree', 'add', '-q', '-b', `mine-${why.length}`, a.at)
        sh(p, 'worktree', 'lock', ...(why ? ['--reason', why] : []), a.at)
        fs.renameSync(a.at, `${a.at}-stick`)
        const b = await w.back(id)
        const list = sh(p, 'worktree', 'list', '--porcelain')
        check(`a folder of somebody's that is away and locked${why ? ` "${why}"` : ' without a reason'} keeps its place and its lock; the copy comes back beside it`, b.ok && b.path === `${a.at}-2` && fs.readFileSync(path.join(b.path, '.env'), 'utf8') === 'KEY=only here' && list.includes(`branch refs/heads/mine-${why.length}\nlocked`), JSON.stringify([b, list]))
        await w.dispose()
      }
    }

    // ───── somebody made a folder of their own where the copy was, and it is away while Bring back is pressed ─────
    const theirs = async (): Promise<void> => {
      const p = project(path.join(root, 'theirs'), 'shop')
      const list = (at: string): string => sh(at, 'ls-files', '-s')
      for (const [n, own] of ['a branch of their own', 'the very branch of the task', 'the very branch of the task, made before the clean-up and moved there'].entries()) {
        const a = await copy(p)
        put(a.at, '.env', 'KEY=only here')
        const before = path.join(root, 'theirs', 'made before')
        if (n === 2) sh(p, 'worktree', 'add', '-q', '-b', 'older', before)
        const w = app(`theirs-app-${n}`, p, () => [note(a)])
        await w.clean('button')
        const id = w.view().history[0].id
        if (n === 2) {
          sh(p, 'worktree', 'move', before, a.at)
          sh(a.at, 'checkout', '-q', a.branch)
        } else sh(p, 'worktree', 'add', '-q', ...(n ? [a.at, a.branch] : ['-b', 'mine', a.at]))
        // Only git's list of that folder knows this one.
        put(a.at, 'only staged.txt', 'three hours of work')
        sh(a.at, 'add', '-A')
        fs.rmSync(path.join(a.at, 'only staged.txt'))
        const was = list(a.at)
        // The checks' clock is 20 days ahead: it was made, or got that branch, the day after the clean-up.
        const day = new Date(Date.now() + 21 * DAY)
        fs.utimesSync(path.join(adminOf(a.at), n === 2 ? 'HEAD' : 'commondir'), day, day)
        fs.renameSync(a.at, `${a.at}-away`)
        let b = await w.back(id)
        const first = b
        if (n) b = await w.back(id, true)
        const beside = b.ok && b.path !== a.at && fs.readFileSync(path.join(b.path, '.env'), 'utf8') === 'KEY=only here'
        const free = !fs.existsSync(a.at)
        if (free) fs.renameSync(`${a.at}-away`, a.at)
        let now = ''
        try {
          now = list(a.at)
        } catch (e) {
          now = (e as Error).message
        }
        check(`somebody's own folder on ${own}, away for now: what they staged in it stays, and the copy comes back beside it`, free && beside && now === was && (!n || (!first.ok && !!first.moved)), JSON.stringify([first, b, now === was, now.slice(0, 200)]))
        await w.dispose()
      }

      // What a clean-up that was cut off left on git's list is no reason to come back anywhere else.
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      const admin = adminOf(a.at)
      // Kept outside: git takes every folder in there for one of its own.
      const kept = path.join(root, 'left-entry')
      fs.cpSync(admin, kept, { recursive: true, preserveTimestamps: true })
      const w = app('left-app', p, () => [note(a)])
      await w.clean('button')
      fs.cpSync(kept, admin, { recursive: true, preserveTimestamps: true })
      const on = sh(p, 'worktree', 'list', '--porcelain').includes(`branch refs/heads/${a.branch}`)
      const b = await w.back(w.view().history[0].id)
      check("the copy's own entry, left on git's list by a clean-up that was cut off, does not stand in the way", on && b.ok && b.path === a.at && b.branch === a.branch && fs.existsSync(path.join(a.at, '.env')), JSON.stringify([on, b]))
      await w.dispose()
    }

    // ───── git will not have the old name of the branch again ─────
    const names = async (): Promise<void> => {
      const p = project(path.join(root, 'names'), 'shop')
      const more = project(path.join(root, 'names-task'), 'shop')
      const cases: [string, string, (branch: string) => string[], RegExp][] = [
        ['a branch below it', p, (b) => [`${b}/more`], /^task\/t\d+-raise-the-price-restored$/],
        ['a branch below it, and below the next name', p, (b) => [`${b}/more`, `${b}-restored/more`], /^task\/t\d+-raise-the-price-restored-2$/],
        ['a branch named like the folder it is in', more, () => ['task'], /^restored-task-t\d+-raise-the-price$/],
        ['that one, and the first name outside it', more, (b) => ['task', `restored-${b.replace(/\//g, '-')}`], /^restored-task-t\d+-raise-the-price-2$/],
      ]
      for (const [n, [what, at, make, called]] of cases.entries()) {
        const a = await copy(at)
        put(a.at, '.env', 'KEY=only here')
        put(a.at, 'src/new.js', 'a new module\n')
        sh(a.at, 'add', 'src/new.js')
        const was = picture(a.at, listed(a.at), [])
        const git = state(a.at)
        const w = app(`names-app-${n}`, at, () => [])
        await w.discard(a.wt, (await w.loss(a.wt)).stamp)
        const id = w.view().history[0].id
        const made = make(a.branch)
        for (const b of made) sh(at, 'branch', b, 'main')
        const first = await w.back(id)
        const b = await w.back(id, true)
        check(`${what}: Bring back names what is in the way, and offers a new branch`, !first.ok && !!first.moved && first.error.includes(made[0]) && !/refs\/heads|fatal/.test(first.error), JSON.stringify(first))
        same(`${what}: and on a new branch all of it comes back`, b.ok ? [called.test(b.branch) || b.branch, b.path, differences(was, picture(a.at, listed(a.at), [])), state(a.at), made.map((x) => sh(at, 'rev-parse', x)).every((x) => x === sh(at, 'rev-parse', 'main'))] : b, [true, a.at, [], git, true])
        for (const x of made) sh(at, 'branch', '-D', x)
        await w.dispose()
      }

      // Refused for a reason nobody can see from the names: a lock that a git of long ago left on it.
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      const w = app('names-lock', p, () => [])
      await w.discard(a.wt, (await w.loss(a.wt)).stamp)
      const lock = put(p, `.git/refs/heads/${a.branch}.lock`, '')
      const first = await w.back(w.view().history[0].id)
      const b = await w.back(w.view().history[0].id, true)
      check('a name git refuses for another reason: a new branch is offered, gets another name, and the lock is left alone', !first.ok && !!first.moved && b.ok && b.branch === `${a.branch}-restored` && fs.existsSync(path.join(b.path, '.env')) && fs.existsSync(lock), JSON.stringify([first, b]))
      fs.rmSync(lock)
      await w.dispose()
    }

    // ───── whatever stopped it: who tried to bring it back has 30 days from then ─────
    const tried = async (): Promise<void> => {
      const p = project(path.join(root, 'tried'), 'shop')
      const w = app('tried-app', p, () => [], { days: () => null })
      let wall = Date.now()
      let up = 5 * DAY
      w.now = () => wall
      w.up = () => up
      const pass = async (n: number): Promise<void> => {
        for (let i = 0; i < n; i++) {
          wall += DAY
          up += DAY
          await w.tick()
        }
      }
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      await w.discard(a.wt, (await w.loss(a.wt)).stamp)
      const row = w.view().history[0]
      await pass(29)
      w.between = (s) => {
        if (s === 'added') throw new Error('a reason nobody thought of')
      }
      const no = await w.back(row.id)
      w.between = undefined
      const due = w.view().history[0].due
      await pass(29)
      const kept = fs.existsSync(path.join(row.held!.dir, '.env'))
      await pass(2)
      check('a Bring back that failed for whatever reason starts the 30 days again, and they do end', !no.ok && !no.moved && due === wall - 31 * DAY + 30 * DAY && kept && !fs.existsSync(row.held!.dir) && !!w.view().history[0].endedAt, JSON.stringify([no, due, kept, w.view().history[0]]))

      // Delete now, pressed for several while one of them is on its way back.
      const two = [await copy(p), await copy(p)]
      for (const x of two) {
        put(x.at, '.env', 'KEY=only here')
        await w.discard(x.wt, (await w.loss(x.wt)).stamp)
      }
      const [second, one] = w.view().history
      const [b, gone] = await Promise.all([w.back(one.id), w.drop([one.id, second.id]).catch((e: Error) => e.message)])
      check('Delete now while one of them is coming back: that one is back, whole, and the other is deleted', b.ok && fs.existsSync(path.join(two[0].at, '.env')) && typeof gone !== 'string' && gone.deleted === 1 && gone.bytes === second.held!.bytes && gone.left.length === 1 && /back already/.test(gone.left[0].why) && !fs.existsSync(second.held!.dir), JSON.stringify([b, gone]))
      await w.dispose()
    }

    // ───── the computer lost its power: the app's own list of the files is there, and is rubbish ─────
    const rubbish = async (): Promise<void> => {
      const p = project(path.join(root, 'rubbish'), 'shop')
      const ways: [string, (b: Buffer) => Buffer][] = [
        ['empty', () => Buffer.alloc(0)],
        ['zeros', (b) => Buffer.alloc(b.length)],
        ['zeros from the middle on', (b) => Buffer.concat([b.subarray(0, b.length >> 1), Buffer.alloc(b.length - (b.length >> 1))])],
        ['short of one file, and otherwise sound', () => Buffer.alloc(0)],
      ]
      for (const [n, [what, make]] of ways.entries()) for (const bare of [false, true]) {
        if (bare && n % 2 === 0) continue
        const a = await copy(p)
        if (!bare) put(a.at, '.env', 'KEY=only here')
        put(a.at, 'src/new.js', 'a new module\n')
        sh(a.at, 'add', 'src/new.js')
        const was = picture(a.at, listed(a.at), [])
        const git = state(a.at)
        const name = `rubbish-${n}-${bare}`
        const one = app(name, p, () => [note(a)])
        await one.discard(a.wt, (await one.loss(a.wt)).stamp)
        const id = one.view().history[0].id
        one.between = (s) => {
          if (s !== 'written') return
          const list = path.join(adminOf(a.at), 'ensemble-index')
          if (n === 3) execFileSync('git', ['rm', '-q', '--cached', 'notes.md'], { cwd: a.at, windowsHide: true, env: { ...process.env, GIT_INDEX_FILE: list } })
          else fs.writeFileSync(list, make(fs.readFileSync(list)))
          throw new Error('the app is closed')
        }
        await one.back(id)
        await one.dispose()
        const two = app(name, p, () => [note(a)])
        await two.recover()
        const row = two.view().history[0]
        same(`the list of files is ${what}${bare ? ', with nothing set aside' : ''}: the next start finishes it, staged work and all`, row.backAt ? [two.view().trouble, differences(was, picture(a.at, listed(a.at), [])), state(a.at), locks(adminOf(a.at))] : [two.view().trouble, row], [undefined, [], git, []])
        await two.dispose()
      }
    }

    // The one that slows every answer of the disk is alone; the others share nothing.
    said()
    await twice()
    const done = await Promise.allSettled([staged(), cutOff(), running(), ended(), renamed(), returned(), begun(), theirs(), names(), tried(), rubbish()])
    for (const d of done) if (d.status === 'rejected') throw d.reason
  } finally {
    clear()
  }
}
