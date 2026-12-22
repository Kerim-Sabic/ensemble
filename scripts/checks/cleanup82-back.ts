// What the last attack of 22 December 2026 on the clean-up found, each once: work that was only staged, git add -N, a
// bringing back that was cut off with nothing set aside or with a lock left behind, a Discard that would not have its
// own answer, and a project whose folder got another name.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { WorkCopies } from '../../src/main/copies'
import { WRITING } from '../../src/main/set-aside'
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
        // With something else beside it the note is kept anyway: every other one is enough.
        if (more && n % 2) continue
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
      const git = spawn('git', ['update-index', '--index-info'], { cwd: a.at, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/.test(k))), GIT_INDEX_FILE: list } })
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
      check('Merge says it before the button', ends.test(merge) && /folder/.test(merge) && review.includes('{MERGE_WORDS}') && review.indexOf('{MERGE_WORDS}') < review.indexOf("'Merge into '"), merge)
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
      execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/cleanup81-child.ts'), '--platform', 'node', '--format', 'esm', '--external', 'electron', '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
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

    // The one that slows every answer of the disk is alone; the others share nothing.
    said()
    await twice()
    const done = await Promise.allSettled([staged(), cutOff(), running(), ended(), renamed()])
    for (const d of done) if (d.status === 'rejected') throw d.reason
  } finally {
    clear()
  }
}
