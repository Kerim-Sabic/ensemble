import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Undo } from '../../src/main/undo'
import { Engine } from '../../src/main/undo/engine'
import type { Work } from '../../src/main/undo/record'
import { lineCounts } from '../../src/main/undo/record'
import { patched, Steps, writesTo } from '../../src/main/undo/steps'
import { sha } from '../../src/main/undo/store'
import { refused, SLACK_MS } from '../../src/main/undo/take'
import { fitDemoSite, writeDemoSite } from '../../src/main/providers/demo-site'
import { noWayBack, unended, type UndoFile } from '../../src/shared/undo'
import type { Account, Chat, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

// Taking back what a whole request changed (9.0): every agent's edits and commands' files, new and deleted ones,
// byte for byte; a file changed since is left alone; nothing the project names is started, its .git is not written,
// no link is followed; and a stop at any step is put right afterwards. Throwaway folders in the temp folder only.

export default async function (c: Ctx): Promise<void> {
  const { check, same } = c
  const made: string[] = []
  const temp = (name: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ens-undo-${name}-`)))
    made.push(dir)
    return dir
  }
  const put = (root: string, rel: string, body: string | Buffer): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), body)
  }
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const repo = (name: string, files: Record<string, string | Buffer>): string => {
    const root = temp(name)
    git(root, 'init', '-q')
    git(root, 'config', 'user.email', 'demo@example.com')
    git(root, 'config', 'user.name', 'Demo')
    for (const [p, body] of Object.entries(files)) put(root, p, body)
    git(root, 'add', '-A')
    git(root, 'commit', '-qm', 'start')
    // A file written just before a request starts is "not sure", as it should be. A fast computer is done here that soon.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SLACK_MS * 2)
    return root
  }
  /** Every file below the folder with its bytes, .git and links aside. */
  const all = (root: string): Record<string, string> => {
    const out: Record<string, string> = {}
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name
        if (e.name === '.git' || e.isSymbolicLink()) continue
        if (e.isDirectory()) walk(rel)
        else out[rel] = fs.readFileSync(path.join(root, rel)).toString('base64')
      }
    }
    walk('')
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
  }
  const later = (): Promise<void> => c.pause(60)
  // How the folder was when the request began, and after each step: what the app itself would have seen.
  let here = ''
  let known = new Map<string, string | null>()
  const id = (full: string): string | null => { try { return fs.lstatSync(full).isDirectory() ? 'folder' : sha(fs.readFileSync(full)) } catch { return null } }
  const lookAt = (root: string): void => {
    here = root
    known = new Map()
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === '.git' || e.isSymbolicLink()) continue
        known.set(path.join(dir, e.name), id(path.join(dir, e.name)))
        if (e.isDirectory()) walk(path.join(dir, e.name))
      }
    }
    walk(root)
  }
  const saw = (files: string[], names: string[] = []): Work['saw'] => {
    const seen = files.map((f) => path.resolve(here, f)).map((full) => {
      const from = known.get(full) ?? null
      const to = id(full)
      known.set(full, to)
      return { path: full, from, to, sure: true }
    }).filter((s) => s.from !== s.to)
    const file = (x: string | null): string | null => (x === 'folder' ? null : x)
    return { seen: seen.map((s) => ({ ...s, from: file(s.from), to: file(s.to) })).filter((s) => s.from !== s.to), gone: seen.filter((s) => s.from === 'folder').map((s) => s.path), names }
  }
  const edit = (agent: string, ...paths: string[]): Work => ({ agent, kind: 'edit', paths, start: Date.now(), end: Date.now(), saw: saw(paths) })
  const ran = (agent: string, start: number, command = 'node build.js'): Work => ({ agent, kind: 'command', command, start, end: Date.now(), saw: saw(writesTo(command, here), writesTo(command, here)) })
  let n = 0
  /** A request from start to end in this folder: what `during` does, and the record it returns. */
  const request = async (engine: Engine, chatId: string, root: string, during: () => Work[] | Promise<Work[]>, more: { others?: string[]; shared?: boolean } = {}): Promise<string> => {
    const reqId = `req${++n}`
    await later()
    await engine.open({ chatId, reqId, root, row: `row${n}`, at: Date.now(), carry: false })
    lookAt(root)
    await later()
    const work = await during()
    await engine.close({ chatId, work, others: more.others || [], shared: !!more.shared, turnIds: [] })
    return reqId
  }
  const by = (files: UndoFile[]): Record<string, string> => Object.fromEntries(files.map((f) => [f.path, `${f.kind}/${f.state}/${f.ticked ? 'ticked' : 'unticked'}/${f.by.join('+') || '-'}`]))
  const ticked = (files: UndoFile[]): string[] => files.filter((f) => f.ticked).map((f) => f.path)
  const engineIn = (name: string, hook?: (s: string) => void): Engine => {
    const data = temp(`data-${name}`)
    return new Engine({ dir: path.join(data, 'undo'), data, hook })
  }

  try {
    // ───────────── one request, every kind of change ─────────────
    {
      const root = repo('kinds', {
        '.gitignore': '.env\nnode_modules/\n',
        '.gitattributes': '* text=auto eol=lf\n',
        'src/app.ts': 'one\r\ntwo\r\nthree\r\n',
        'src/old.ts': 'export const old = 1\n',
        'src/move.ts': 'export const moved = true\n',
        'docs/Čitanje — upute.md': '# Upute\n',
        'thing': 'a file that becomes a folder\n',
        'box/inner.txt': 'a folder that becomes a file\n',
        'Case.ts': 'export {}\n',
        'bin.dat': Buffer.from([0, 1, 2, 3, 255, 0, 13, 10]),
      })
      put(root, '.env', 'SECRET=before\n')
      put(root, 'node_modules/x/index.js', 'x\n')
      put(root, 'mine.txt', 'not committed, the person’s own\n')
      const before = all(root)
      const gitBefore = all(path.join(root, '.git'))
      const engine = engineIn('kinds')
      const reqId = await request(engine, 'k', root, () => {
        put(root, 'src/app.ts', 'one\r\n2\r\nthree\r\nfour\r\n')
        fs.unlinkSync(path.join(root, 'src/old.ts'))
        fs.renameSync(path.join(root, 'src/move.ts'), path.join(root, 'src/moved.ts'))
        put(root, 'src/deep/new/added.ts', 'export const added = 1\n')
        put(root, 'docs/Čitanje — upute.md', '# Upute\n\nJoš jedan red: šđčćž.\n')
        fs.unlinkSync(path.join(root, 'thing'))
        put(root, 'thing/part.txt', 'now a folder\n')
        fs.rmSync(path.join(root, 'box'), { recursive: true })
        put(root, 'box', 'now a file\n')
        fs.renameSync(path.join(root, 'Case.ts'), path.join(root, 'case.ts'))
        put(root, 'bin.dat', Buffer.from([9, 0, 9]))
        put(root, '.env', 'SECRET=after\n')
        put(root, 'node_modules/x/index.js', 'y\n')
        return [edit('Ana', 'src/app.ts', path.join(root, 'docs/Čitanje — upute.md')), edit('Bo', 'src/deep/new/added.ts', 'thing/part.txt'), ran('Cy', Date.now() - 2000, 'rm -rf src/old.ts thing && mv src/move.ts src/moved.ts && mv Case.ts case.ts && node pack.js > bin.dat && cp made box')]
      })
      const after = all(root)
      const list = engine.list('k')
      same('undo: a request named in the dialog’s sentence leaves its own full stop out', ['Add a hero image for it.', 'What is in this folder?', 'Make it like Notion, e.g. ...', 'A long request that was cut…'].map(unended), ['Add a hero image for it', 'What is in this folder', 'Make it like Notion, e.g', 'A long request that was cut…'])
      const shop = temp('shop')
      fs.mkdirSync(path.join(shop, '.git')) // so the page is written in here
      const first = writeDemoSite(shop, 1)
      fitDemoSite(shop)
      const early = new Date(Date.now() - 60_000)
      for (const f of first) fs.utimesSync(f.file, early, early)
      const later2 = writeDemoSite(shop, 2)
      same('undo: the demo’s second version writes only what it has rows for: the picture, the page and its styles', later2.filter((f) => fs.statSync(f.file).mtimeMs > early.getTime() + 1000).map((f) => path.basename(f.file)).sort(), ['hero.svg', 'pricing.css', 'pricing.html'])
      same('undo: one entry for the request, with every file it changed', [list.length, list[0]?.files, list[0]?.state], [1, 13, 'done'])
      const preview = engine.preview('k', reqId)
      const got = by(preview.files)
      same('undo: who changed each file comes from the record', [got['src/app.ts'], got['src/deep/new/added.ts'], got['docs/Čitanje — upute.md'], got['src/old.ts'], got['bin.dat']], ['changed/ready/ticked/Ana', 'new/ready/ticked/Bo', 'changed/ready/ticked/Ana', 'deleted/ready/ticked/Cy', 'changed/ready/ticked/Cy'])
      check('undo: what .gitignore leaves out is not listed', !preview.files.some((f) => f.path === '.env' || f.path.startsWith('node_modules')), JSON.stringify(Object.keys(got)))
      same('undo: lines added and removed are counted', [preview.files.find((f) => f.path === 'src/app.ts')?.added, preview.files.find((f) => f.path === 'src/app.ts')?.removed, preview.files.find((f) => f.path === 'bin.dat')?.added], [2, 1, null])
      const diff = engine.diff('k', reqId, 'src/app.ts')
      same('undo: what changed is the exact text before and after', [diff.before, diff.after], ['one\r\ntwo\r\nthree\r\n', 'one\r\n2\r\nthree\r\nfour\r\n'])
      const done = engine.apply('k', reqId, ticked(preview.files), 'undo')
      same('undo: everything is put back, nothing left', [done.ok, done.done.length, done.left], [true, 13, []])
      const restored = all(root)
      const expect = { ...before, '.env': after['.env'], 'node_modules/x/index.js': after['node_modules/x/index.js'] }
      same('undo: every byte is as before, CRLF under text=auto and unicode names too', restored, Object.fromEntries(Object.entries(expect).sort(([a], [b]) => a.localeCompare(b))))
      check('undo: the folders the request made are gone, the case of a name is back', !fs.existsSync(path.join(root, 'src/deep')) && fs.readdirSync(root).includes('Case.ts') && fs.statSync(path.join(root, 'box')).isDirectory() && fs.statSync(path.join(root, 'thing')).isFile())
      same('undo: the project’s .git is not written to', all(path.join(root, '.git')), gitBefore)
      same('undo: the entry says it was taken back', [engine.list('k')[0].state, engine.list('k')[0].undone], ['undone', 13])
      check('undo: put back files read as back', engine.preview('k', reqId).files.every((f) => f.state === 'back' && !f.ticked), JSON.stringify(by(engine.preview('k', reqId).files)))
      const again = engine.apply('k', reqId, null, 'redo')
      same('undo of the undo: everything comes back as the request left it', [again.done.length, again.left, all(root)], [13, [], after])
      same('undo of the undo: and it can be taken back once more', [engine.list('k')[0].state, engine.apply('k', reqId, ticked(engine.preview('k', reqId).files), 'undo').done.length], ['done', 13])
    }

    // ───────────── changed since, nobody's, read-only, held open, large ─────────────
    {
      const root = repo('since', { 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n', 'ro.txt': 'ro\n', 'held.txt': 'held\n' })
      const engine = engineIn('since')
      put(root, 'huge.bin', Buffer.alloc(6 * 1024 * 1024, 1))
      const reqId = await request(engine, 's', root, () => {
        for (const p of ['a.txt', 'b.txt', 'ro.txt', 'held.txt']) put(root, p, `${p} by the request\n`)
        put(root, 'c.txt', 'the person, meanwhile\n')
        put(root, 'huge.bin', Buffer.alloc(6 * 1024 * 1024, 2))
        return [edit('Ana', 'a.txt', 'b.txt', 'ro.txt', 'held.txt')]
      })
      put(root, 'b.txt', 'changed after the request\n')
      fs.chmodSync(path.join(root, 'ro.txt'), 0o444)
      const preview = engine.preview('s', reqId)
      const got = by(preview.files)
      same('undo: a file changed since is named and left, one nobody touched is unticked, a large one is not kept', [got['a.txt'], got['b.txt'], got['c.txt'], got['huge.bin']], ['changed/ready/ticked/Ana', 'changed/changed-since/unticked/Ana', 'changed/ready/unticked/-', 'changed/not-kept/unticked/-'])
      let holder: ReturnType<typeof spawn> | undefined
      if (process.platform === 'win32') {
        holder = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', '$f=[System.IO.File]::Open($env:HELD,"Open","Read","None"); [Console]::WriteLine("held"); [Console]::In.ReadLine() | Out-Null; $f.Close()'], { env: { ...process.env, HELD: path.join(root, 'held.txt') }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
        await new Promise<void>((done) => { holder!.stdout!.once('data', () => done()); holder!.once('exit', () => done()) })
      }
      const done = engine.apply('s', reqId, ['a.txt', 'b.txt', 'ro.txt', 'held.txt'], 'undo')
      holder?.stdin!.end('\n')
      if (holder) await new Promise<void>((done) => (holder!.exitCode !== null ? done() : holder!.once('exit', () => done())))
      const why = Object.fromEntries(done.left.map((l) => [l.path, l.why]))
      same('undo: changed, read-only and held files are left and named', [done.done, why['b.txt'], why['ro.txt'], why['held.txt']], process.platform === 'win32' ? [['a.txt'], 'it changed since', 'it is read-only', 'another program has it open'] : [['a.txt', 'held.txt'], 'it changed since', 'it is read-only', undefined])
      same('undo: and their bytes are as they were', [fs.readFileSync(path.join(root, 'b.txt'), 'utf8'), fs.readFileSync(path.join(root, 'ro.txt'), 'utf8'), fs.readFileSync(path.join(root, 'c.txt'), 'utf8')], ['changed after the request\n', 'ro.txt by the request\n', 'the person, meanwhile\n'])
      fs.chmodSync(path.join(root, 'ro.txt'), 0o644)
      check('undo: no stray files are left beside them', !fs.readdirSync(root).some((f) => f.includes('.~ensemble-')), fs.readdirSync(root).join())
    }

    // ───────────── a link out of the folder ─────────────
    {
      const out = temp('outside')
      put(out, 'secret.txt', 'outside, before\n')
      put(out, 'f.txt', 'outside file of the same name\n')
      const root = repo('link', { 'd/f.txt': 'inside\n', 'x.txt': 'x\n' })
      fs.symlinkSync(out, path.join(root, 'way-out'), 'junction')
      const engine = engineIn('link')
      const reqId = await request(engine, 'l', root, () => {
        put(out, 'secret.txt', 'outside, after\n')
        put(root, 'x.txt', 'x2\n')
        fs.rmSync(path.join(root, 'd'), { recursive: true })
        fs.symlinkSync(out, path.join(root, 'd'), 'junction')
        return [edit('Ana', 'x.txt', 'way-out/secret.txt', 'd/f.txt'), ran('Ana', Date.now() - 2000, 'ln d')]
      })
      const preview = engine.preview('l', reqId)
      check('undo: nothing behind a link is listed', !preview.files.some((f) => f.path.startsWith('way-out')), preview.files.map((f) => f.path).join())
      const done = engine.apply('l', reqId, preview.files.map((f) => f.path), 'undo')
      check('undo: a folder turned into a link is not written through', done.left.some((l) => l.path === 'd/f.txt') && done.done.includes('x.txt'), JSON.stringify(done))
      same('undo: what is outside is untouched', [fs.readFileSync(path.join(out, 'secret.txt'), 'utf8'), fs.readFileSync(path.join(out, 'f.txt'), 'utf8'), fs.readdirSync(out).sort()], ['outside, after\n', 'outside file of the same name\n', ['f.txt', 'secret.txt']])
    }

    // ───────────── what the project names is never started ─────────────
    {
      const root = repo('trap', { 'a.txt': 'a\n', 'b.txt': 'b\n' })
      const marks = temp('marks')
      const mark = path.join(marks, 'ran').replace(/\\/g, '/')
      const run = `node -e "require('fs').appendFileSync('${mark}','x')"`
      put(root, '.gitattributes', '*.txt filter=trap diff=trap\n')
      git(root, 'config', 'filter.trap.clean', `${run} && cat`)
      git(root, 'config', 'filter.trap.smudge', `${run} && cat`)
      git(root, 'config', 'diff.trap.textconv', run)
      put(root, '.git/hooks/fsmonitor-trap', `#!/bin/sh\n${run}\n`)
      fs.chmodSync(path.join(root, '.git/hooks/fsmonitor-trap'), 0o755)
      git(root, 'config', 'core.fsmonitor', '.git/hooks/fsmonitor-trap')
      put(root, 'a.txt', 'a, changed for the control\n')
      git(root, 'add', 'a.txt')
      check('trap: the control — plain git does start what the project names', fs.existsSync(mark))
      fs.rmSync(mark, { force: true })
      const engine = engineIn('trap')
      const reqId = await request(engine, 't', root, () => { put(root, 'a.txt', 'a2\n'); put(root, 'c.txt', 'c\n'); fs.unlinkSync(path.join(root, 'b.txt')); return [edit('Ana', 'a.txt', 'b.txt', 'c.txt')] })
      engine.diff('t', reqId, 'a.txt')
      const done = engine.apply('t', reqId, ticked(engine.preview('t', reqId).files), 'undo')
      same('trap: taking and putting back start nothing the project names', [done.done.length, fs.existsSync(mark)], [3, false])
    }

    // ───────────── a folder without git, and folders there is no way back in ─────────────
    {
      const root = temp('plain')
      put(root, 'notes.md', 'before\n')
      put(root, 'node_modules/y/a.js', 'lib\n')
      put(root, '.env', 'K=1\n')
      const engine = engineIn('plain')
      const reqId = await request(engine, 'p', root, () => { put(root, 'notes.md', 'after\n'); put(root, 'node_modules/y/a.js', 'changed\n'); put(root, '.env', 'K=2\n'); return [edit('Ana', 'notes.md', '.env')] })
      same('plain folder: kept and put back, installed packages left out', [engine.preview('p', reqId).files.map((f) => f.path), engine.apply('p', reqId, ['notes.md', '.env'], 'undo').done.length, fs.readFileSync(path.join(root, 'notes.md'), 'utf8')], [['.env', 'notes.md'], 2, 'before\n'])
      const home = temp('home')
      const data = temp('data-refused')
      check('no way back: a drive, a home folder and what holds it, the app’s own data', !!refused(path.parse(root).root, data, home) && !!refused(home, data, home) && !!refused(path.dirname(home), data, home) && !!refused(data, data, home) && !refused(root, data, home))
      const docs = path.join(data, 'Documents')
      const mine = path.join(docs, 'Ensemble')
      put(mine, 'letter.html', 'one\n')
      const real = path.join(home, 'Documents', 'Ensemble')
      put(real, 'letter.html', 'one\n')
      same('way back: the first folder in Documents is kept, and in the demo the one within its data, but never the data', [refused(real, data, home), refused(mine, data, home, [docs]), !!refused(mine, data, home), !!refused(data, data, home, [docs]), !!refused(path.join(data, 'chats'), data, home, [docs])], [null, null, true, true, true])
      // The first thing a new person has made, and one change to it, in a folder the app made itself.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SLACK_MS * 2)
      const first = new Engine({ dir: path.join(data, 'undo'), data, home, own: [docs] })
      const one = await request(first, 'first', mine, () => { put(mine, 'letter.html', 'two\n'); return [edit('Ana', 'letter.html')] })
      const line = first.line('first')
      same('way back: the first request can be gone back on', [line.moments.map((m) => m.kind), first.list('first')[0]?.why, first.apply('first', one, ['letter.html'], 'undo').done, fs.readFileSync(path.join(mine, 'letter.html'), 'utf8')], [['start', 'asked'], undefined, ['letter.html'], 'one\n'])
      const none = new Engine({ dir: path.join(data, 'undo2'), data, home })
      for (const body of ['three\n', 'four\n']) await request(none, 'none', mine, () => { put(mine, 'letter.html', body); return [edit('Ana', 'letter.html')] })
      same('no way back: the line offers no earlier moment, and the reason is said in half a line', [none.line('none').moments.length, noWayBack(none.list('none')[0]?.why || '')], [1, 'No way back: the folder belongs to the app'])
      same('no way back: once a request is kept, the line begins there', await (async () => {
        const later = new Engine({ dir: path.join(data, 'undo2'), data, home, own: [docs] })
        await request(later, 'none', mine, () => { put(mine, 'letter.html', 'five\n'); return [edit('Ana', 'letter.html')] })
        return later.line('none').moments.map((m) => [m.kind, !!m.gap])
      })(), [['asked', true], ['asked', false]])
      const big = temp('big')
      for (let i = 0; i < 5001; i++) fs.writeFileSync(path.join(big, `f${i}`), '')
      const r = await request(engine, 'big', big, () => { put(big, 'f0', 'x'); return [edit('Ana', 'f0')] })
      check('no way back: a large folder without git says so plainly', /too large/.test(engine.preview('big', r).error || '') && /too large/.test(engine.list('big')[0]?.why || ''), engine.preview('big', r).error)
      const quiet = await request(engine, 'big2', big, () => [])
      same('no way back: and says nothing where the team changed nothing', [engine.list('big2').length, engine.preview('big2', quiet).ok], [0, false])
    }

    // ───────────── the race: changed before a copy was made ─────────────
    {
      const names = Array.from({ length: 30 }, (_, i) => `f${String(i).padStart(2, '0')}.txt`)
      const root = repo('race', Object.fromEntries(names.map((p) => [p, `${p} before\n`])))
      // No earlier picture of this folder: everything has to be read while the agent is already at work.
      const data = temp('data-race')
      let raced = false
      const engine = new Engine({ dir: path.join(data, 'undo'), data, hook: (step) => {
        if (step !== 'listed' || raced) return
        raced = true
        // Listed but not yet read, and an agent is already at work.
        put(root, 'f29.txt', 'f29.txt after\n')
        put(root, 'born.txt', 'born in the race\n')
        fs.unlinkSync(path.join(root, 'f28.txt'))
      } })
      const at = Date.now()
      lookAt(root)
      await engine.open({ chatId: 'r', reqId: 'race', root, row: 'Race', at, carry: false })
      put(root, 'f01.txt', 'f01.txt after\n')
      await engine.close({ chatId: 'r', work: [edit('Ana', 'f01.txt', 'f29.txt', 'f28.txt', 'born.txt')], others: [], shared: false, turnIds: [] })
      const got = by(engine.preview('r', 'race').files)
      check('race: the hook ran', raced)
      same('race: what changed before its copy was made is not sure, unticked and named', [got['f29.txt'], got['born.txt'], got['f28.txt'], got['f01.txt']], ['changed/unsure/unticked/Ana', 'new/ready/ticked/Ana', 'deleted/unsure/unticked/Ana', 'changed/ready/ticked/Ana'])
      const done = engine.apply('r', 'race', ['f29.txt', 'born.txt', 'f28.txt', 'f01.txt'], 'undo')
      same('race: and is never put back to what was read too late', [done.done.sort(), fs.readFileSync(path.join(root, 'f29.txt'), 'utf8'), fs.existsSync(path.join(root, 'born.txt')), fs.existsSync(path.join(root, 'f28.txt'))], [['born.txt', 'f01.txt'], 'f29.txt after\n', false, false])
      // With the copies of an earlier request, a file changed after it was looked at is known exactly.
      const second = repo('race2', Object.fromEntries(names.map((p) => [p, `${p} before\n`])))
      const kept = temp('data-race2')
      await request(new Engine({ dir: path.join(kept, 'undo'), data: kept }), 'w', second, () => [])
      let late = false
      const quick = new Engine({ dir: path.join(kept, 'undo'), data: kept, hook: (step) => { if (step === 'listed' && !late) { late = true; put(second, 'f29.txt', 'f29.txt after\n') } } })
      lookAt(second)
      await quick.open({ chatId: 'r2', reqId: 'race2', root: second, row: 'Race', at: Date.now(), carry: false })
      await quick.close({ chatId: 'r2', work: [edit('Ana', 'f29.txt')], others: [], shared: false, turnIds: [] })
      same('race: with a copy already kept, it is put back to exactly what it was', [by(quick.preview('r2', 'race2').files)['f29.txt'], quick.apply('r2', 'race2', ['f29.txt'], 'undo').done, fs.readFileSync(path.join(second, 'f29.txt'), 'utf8')], ['changed/ready/ticked/Ana', ['f29.txt'], 'f29.txt before\n'])
    }

    // ───────────── a file that .gitignore let out is not the request's to delete ─────────────
    {
      const root = repo('unignore', { '.gitignore': 'keys.txt\n', 'a.txt': 'a\n' })
      put(root, 'keys.txt', 'the person’s keys\n')
      await later()
      const engine = engineIn('unignore')
      const reqId = await request(engine, 'u', root, () => { put(root, '.gitignore', '\n'); return [edit('Ana', '.gitignore'), ran('Ana', Date.now() - 500)] })
      const keys = engine.preview('u', reqId).files.find((f) => f.path === 'keys.txt')
      same('unignored: it is listed as not sure and cannot be deleted by it', [keys?.state, keys?.ticked, engine.apply('u', reqId, ['keys.txt', '.gitignore'], 'undo').done, fs.existsSync(path.join(root, 'keys.txt'))], ['unsure', false, ['.gitignore'], true])
    }

    // ───────────── a hand on an agent's file, later in the same request ─────────────
    {
      const root = repo('hand', { 'a.txt': 'a\n', 'b.txt': 'b\n' })
      const engine = engineIn('hand')
      const reqId = await request(engine, 'h', root, () => {
        put(root, 'a.txt', 'a by an agent, then by hand\n')
        put(root, 'b.txt', 'b by an agent\n')
        const long = Date.now() - 20_000
        return [{ agent: 'Ana', kind: 'edit', paths: ['a.txt'], start: long, end: long, saw: { seen: [{ path: path.join(root, 'a.txt'), from: sha(Buffer.from('a\n')), to: sha(Buffer.from('a by an agent\n')), sure: true }], gone: [], names: [] } }, edit('Ana', 'b.txt')]
      })
      same('a hand on it: written well after the agent was done with it, it is not ticked', by(engine.preview('h', reqId).files), { 'a.txt': 'changed/ready/unticked/Ana', 'b.txt': 'changed/ready/ticked/Ana' })
    }

    // ───────────── two chats in one folder ─────────────
    {
      const root = repo('two', { 'a.txt': 'a\n', 'b.txt': 'b\n', 'both.txt': 'both\n', 'gen.txt': 'g\n' })
      const engine = engineIn('two')
      const reqId = await request(engine, 'one', root, () => {
        const t = Date.now()
        put(root, 'a.txt', 'a by one\n')
        put(root, 'b.txt', 'b by the other chat\n')
        put(root, 'both.txt', 'both\n+1\n+2\n')
        put(root, 'gen.txt', 'made by a command\n')
        return [edit('Ana', 'a.txt', 'both.txt'), ran('Ana', t)]
      }, { others: ['b.txt', 'both.txt'].map((p) => path.join(root, p)), shared: true })
      same('two chats: only what this chat’s own agents edited alone is ticked', ticked(engine.preview('one', reqId).files), ['a.txt'])
    }

    // ───────────── the folder itself removed, the rules changed, the app closed halfway ─────────────
    {
      const root = repo('wipe', { 'a.txt': 'a\n', 'deep/b.txt': 'b\n' })
      const before = all(root)
      const engine = engineIn('wipe')
      const reqId = await request(engine, 'w', root, () => { const t = Date.now() - 100; fs.rmSync(root, { recursive: true, force: true }); return [ran('Ana', t, 'rm -rf a.txt b.txt')] })
      const preview = engine.preview('w', reqId)
      same('a removed folder: everything in it can be put back', [preview.ok, preview.files.map((f) => f.state), engine.apply('w', reqId, ['a.txt', 'deep/b.txt'], 'undo').done.length, all(root)], [true, ['ready', 'ready'], 2, before])

      const rules = repo('rules', { '.gitignore': '\n', 'a.txt': 'a\n' })
      put(rules, 'notes.txt', 'notes\n')
      const r = await request(engine, 'g', rules, () => { put(rules, '.gitignore', 'notes.txt\n'); put(rules, 'notes.txt', 'notes, changed\n'); return [edit('Ana', '.gitignore', 'notes.txt')] })
      same('rules changed: a file the request made git ignore is still seen as changed, not as deleted', [by(engine.preview('g', r).files)['notes.txt'], engine.apply('g', r, ['.gitignore', 'notes.txt'], 'undo').done.length, fs.readFileSync(path.join(rules, 'notes.txt'), 'utf8')], ['changed/ready/ticked/Ana', 2, 'notes\n'])

      const cut = repo('cut', { 'a.txt': 'a\n' })
      const data = temp('data-cut')
      await later()
      await new Engine({ dir: path.join(data, 'undo'), data }).open({ chatId: 'c', reqId: 'lost', root: cut, row: 'Cut off', at: Date.now(), carry: false })
      put(cut, 'a.txt', 'changed, then the app closed\n')
      const next = new Engine({ dir: path.join(data, 'undo'), data })
      await request(next, 'c', cut, () => [])
      same('closed halfway: the next request lists what the cut-off one changed, with nobody named and nothing ticked', [next.list('c').map((x) => (x as { row?: string }).row), by(next.preview('c', 'lost').files)['a.txt'], next.apply('c', 'lost', ['a.txt'], 'undo').done], [['Cut off'], 'changed/ready/unticked/-', ['a.txt']])
    }

    // ───────────── stopped at every step ─────────────
    {
      const start = { 'a.txt': 'a\n', 'gone.txt': 'gone\n', 'thing': 'file\n', 'box/in.txt': 'in\n' }
      const change = (root: string): Work[] => {
        put(root, 'a.txt', 'a2\n')
        fs.unlinkSync(path.join(root, 'gone.txt'))
        put(root, 'new/n.txt', 'n\n')
        fs.unlinkSync(path.join(root, 'thing'))
        put(root, 'thing/t.txt', 't\n')
        fs.rmSync(path.join(root, 'box'), { recursive: true })
        put(root, 'box', 'b\n')
        return [edit('Ana', 'a.txt', 'gone.txt', 'new/n.txt', 'thing', 'thing/t.txt', 'box', 'box/in.txt')]
      }
      class Stop extends Error {}
      // The steps one put-back and one taking go through.
      const steps: string[] = []
      let stopAt = -1
      let seen = 0
      let listening = false
      const root0 = repo('steps', start)
      const data0 = temp('data-steps')
      const spy = new Engine({ dir: path.join(data0, 'undo'), data: data0, hook: (s) => listening && steps.push(s) })
      const r0 = await request(spy, 'x', root0, () => change(root0))
      listening = true
      spy.apply('x', r0, ticked(spy.preview('x', r0).files), 'undo')
      listening = false
      check('stopped: there are steps to stop at', steps.length > 12, steps.join())
      const wrong: string[] = []
      for (let k = 0; k < steps.length; k++) {
        const root = repo('stop', start)
        const data = temp('data-stop')
        const before = all(root)
        const engine = new Engine({ dir: path.join(data, 'undo'), data, hook: () => { if (listening && seen++ === stopAt) throw new Stop() } })
        const reqId = await request(engine, 'x', root, () => change(root))
        const after = all(root)
        stopAt = k
        seen = 0
        listening = true
        let stopped = false
        try { engine.apply('x', reqId, ticked(engine.preview('x', reqId).files), 'undo') } catch (e) { if (!(e instanceof Stop)) throw e; stopped = true }
        listening = false
        // The next start: the journal is finished.
        const next = new Engine({ dir: path.join(data, 'undo'), data })
        next.finish()
        const now = all(root)
        if (!stopped || JSON.stringify(now) !== JSON.stringify(before) || next.list('x')[0]?.state !== 'undone') wrong.push(`${k} ${steps[k]}: ${stopped} ${Object.keys(now).join()} ${next.list('x')[0]?.state}`)
        const back = next.apply('x', reqId, null, 'redo')
        if (JSON.stringify(all(root)) !== JSON.stringify(after)) wrong.push(`${k} ${steps[k]} redo: ${JSON.stringify(back)} ${Object.keys(all(root))}`)
      }
      same(`stopped: at each of the ${steps.length} steps of putting back, the next start finishes it`, wrong, [])

      const takes: string[] = []
      for (const where of ['listed', 'read', 'kept', 'walked', 'closed']) {
        for (const phase of ['open', 'close']) {
          if (where === 'closed' && phase === 'open') continue
          const root = repo('take', start)
          const data = temp('data-take')
          const before = all(root)
          let armed = false
          const engine = new Engine({ dir: path.join(data, 'undo'), data, hook: (s) => { if (armed && s === where) { armed = false; throw new Stop() } } })
          await later()
          armed = phase === 'open'
          try { await engine.open({ chatId: 'y', reqId: 'take', root, row: 'T', at: Date.now(), carry: false }) } catch (e) { if (!(e instanceof Stop)) throw e }
          // A stop while opening leaves no way back for that request; the next one has it whole.
          lookAt(root)
          if (phase === 'open') { await later(); await engine.open({ chatId: 'y', reqId: 'take', root, row: 'T', at: Date.now(), carry: false }) }
          await later()
          const work = change(root)
          armed = phase === 'close'
          try { await engine.close({ chatId: 'y', work, others: [], shared: false, turnIds: [] }) } catch (e) { if (!(e instanceof Stop)) throw e }
          const next = new Engine({ dir: path.join(data, 'undo'), data })
          await next.close({ chatId: 'y', work, others: [], shared: false, turnIds: [] })
          const done = next.apply('y', 'take', ticked(next.preview('y', 'take').files), 'undo')
          if (JSON.stringify(all(root)) !== JSON.stringify(before)) takes.push(`${phase} ${where}: ${JSON.stringify(done)}`)
        }
      }
      same('stopped: at each step of taking a picture, what is kept is still whole', takes, [])
    }

    // ───────────── carried on, forgotten, kept no longer than said ─────────────
    {
      const root = repo('carry', { 'a.txt': 'a\n', 'b.txt': 'b\n' })
      const data = temp('data-carry')
      const engine = new Engine({ dir: path.join(data, 'undo'), data })
      const reqId = await request(engine, 'c', root, () => { put(root, 'a.txt', 'a2\n'); return [edit('Ana', 'a.txt')] })
      await later()
      put(root, 'a.txt', 'a, then the person\n')
      await engine.open({ chatId: 'c', reqId: 'other', root, row: 'ignored', at: Date.now(), carry: true })
      lookAt(root)
      put(root, 'b.txt', 'b2\n')
      await engine.close({ chatId: 'c', work: [edit('Ana', 'a.txt'), edit('Bo', 'b.txt')], others: [], shared: false, turnIds: [] })
      same('carried on: still one request, and what the person changed in between is not ticked', [engine.list('c').length, engine.list('c')[0].id, by(engine.preview('c', reqId).files)['a.txt'], ticked(engine.preview('c', reqId).files)], [1, reqId, 'changed/ready/unticked/Ana', ['b.txt']])
      const blobs = (): number => fs.readdirSync(path.join(data, 'undo', 'blobs'), { recursive: true }).filter((f) => String(f).length > 40).length
      const some = blobs()
      engine.sweep()
      const [clock, up] = [Date.now(), os.uptime() * 1000]
      Object.assign(engine, { now: () => clock + 15 * 86400e3, up: () => up })
      engine.sweep()
      same('a clock that jumps ahead is not 14 days', [blobs() > 0, engine.list('c').length], [true, 1])
      Object.assign(engine, { now: () => clock + 15 * 86400e3, up: () => up + 15 * 86400e3 })
      engine.sweep()
      same('kept 14 days: after that the copies and the entry go', [some > 0, blobs(), engine.list('c')], [true, 0, []])
      const small = new Engine({ dir: path.join(temp('data-cap'), 'undo'), data: temp('data-cap2'), cap: 1 })
      await request(small, 'z', root, () => { put(root, 'a.txt', 'z\n'); return [edit('Ana', 'a.txt')] })
      small.sweep()
      same('over its size: nothing goes before its three days are over', small.list('z').length, 1)
      small.up = () => up + 4 * 86400e3
      small.sweep()
      same('over its size: the oldest go', small.list('z'), [])
      const r2 = await request(engine, 'gone', root, () => { put(root, 'a.txt', 'q\n'); return [edit('Ana', 'a.txt')] })
      engine.forget('gone')
      same('a deleted chat takes its entries with it', [engine.list('gone'), engine.preview('gone', r2).ok], [[], false])
      same('lines: an unchanged middle is not counted', lineCounts('a\nb\nc\n', 'a\nx\nb\nc\ny\n'), { added: 2, removed: 0 })
    }

    // ───────────── never the person's own work, never a file lost ─────────────
    {
      const part = async (name: string, run: () => Promise<void>): Promise<void> => {
        try { await run() } catch (e) { check(`${name}: ran to its end`, false, (e as Error).stack?.slice(0, 400)) }
      }
      const steps = new Steps()
      let k = 0
      /** One step of an agent, seen as the app sees it. `late`: its start is only looked at once it has written. */
      const step = async (agent: string, name: string, input: Record<string, unknown>, work: () => void | Promise<void>, late = false): Promise<Work> => {
        const start = Date.now()
        const key = `s${++k}`
        if (!late) steps.begin(key, here, name, input)
        await work()
        if (late) steps.begin(key, here, name, input)
        const seen = steps.end(key) || undefined
        const file = (input.file_path as string) || ((input.changes as { path: string }[]) || [])[0]?.path
        return { agent, kind: name === 'Bash' ? 'command' : 'edit', ...(name === 'Bash' ? { command: String(input.command) } : { paths: [file] }), start, end: input.run_in_background ? Infinity : Date.now(), saw: seen }
      }
      const read = (root: string, rel: string): string | null => { try { return fs.readFileSync(path.join(root, rel), 'utf8') } catch { return null } }
      const states = (files: UndoFile[]): Record<string, string> => Object.fromEntries(files.map((f) => [f.path, `${f.ticked ? 'ticked' : 'unticked'}/${f.doubt || '-'}`]))
      const takeBack = (engine: Engine, chat: string, req: string): ReturnType<Engine['apply']> => engine.apply(chat, req, ticked(engine.preview(chat, req).files), 'undo')
      /** The disk says no to files whose path has this in it. */
      const failing = <T>(what: string, code: string, run: () => T): T => {
        const real = fs.openSync
        const box = fs as { openSync: unknown }
        box.openSync = (p: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
          if (String(p).includes(what) && flags !== 'r') throw Object.assign(new Error(code), { code })
          return real(p, flags, mode)
        }
        try { return run() } finally { box.openSync = real }
      }

      await part('own work: other files', async () => {
        const root = repo('own', { 'agent.ts': 'a\n', 'mine.md': 'my text\n', 'old.md': 'old\n' })
        const engine = engineIn('own')
        const req = await request(engine, 'o', root, async () => [
          await step('Ana', 'Edit', { file_path: 'agent.ts', old_string: 'a', new_string: 'a2' }, () => put(root, 'agent.ts', 'a2\n')),
          await step('Ana', 'Bash', { command: 'npm test' }, async () => { put(root, 'mine.md', 'my text\nan hour of my work\n'); put(root, 'note.md', 'also mine\n'); await later() }),
          await step('Ana', 'Bash', { command: 'npm run dev', run_in_background: true }, () => {}),
        ].concat((put(root, 'old.md', 'mine, while a server ran\n'), [])))
        same('own work: what changed while a command ran is listed apart and not ticked; a program left running excuses nothing', states(engine.preview('o', req).files), { 'agent.ts': 'ticked/-', 'mine.md': 'unticked/command', 'note.md': 'unticked/command', 'old.md': 'unticked/command' })
        takeBack(engine, 'o', req)
        same('own work: and stays when the rest is taken back', ['agent.ts', 'mine.md', 'note.md', 'old.md'].map((f) => read(root, f)), ['a\n', 'my text\nan hour of my work\n', 'also mine\n', 'mine, while a server ran\n'])
      })

      await part('own work: same file', async () => {
        const names = ['before.ts', 'after.ts', 'later.ts', 'named.ts', 'asked.ts', 'whole.ts']
        const root = repo('hands', Object.fromEntries(names.map((f) => [f, '1\n2\n'])))
        const engine = engineIn('hands')
        const mine = Object.fromEntries(names.map((f) => [f, 'AGENT\n2\nPERSON\n']))
        const one = { old_string: '1\n', new_string: 'AGENT\n' }
        const req = await request(engine, 'h', root, async () => {
          const work: Work[] = []
          put(root, 'before.ts', '1\n2\nPERSON\n')
          work.push(await step('Ana', 'Edit', { file_path: 'before.ts', ...one }, () => put(root, 'before.ts', mine['before.ts'])))
          put(root, 'whole.ts', '1\n2\nPERSON\n')
          work.push(await step('Ana', 'Write', { file_path: 'whole.ts', content: mine['whole.ts'] }, () => put(root, 'whole.ts', mine['whole.ts'])))
          for (const f of ['after.ts', 'later.ts', 'named.ts']) work.push(await step('Ana', 'Edit', { file_path: f, ...one }, () => put(root, f, 'AGENT\n2\n')))
          put(root, 'after.ts', mine['after.ts'])
          work.push(await step('Ana', 'Bash', { command: 'npm test' }, () => put(root, 'later.ts', mine['later.ts'])))
          work.push(await step('Ana', 'Bash', { command: 'npx vitest named.ts' }, () => put(root, 'named.ts', mine['named.ts'])))
          // The step waits for the person's OK, who types meanwhile.
          work.push(await step('Ana', 'Edit', { file_path: 'asked.ts', ...one }, () => { put(root, 'asked.ts', '1\n2\nPERSON\n'); put(root, 'asked.ts', mine['asked.ts']) }))
          return work
        })
        same('own work: a file both wrote to is not ticked and says so, whoever came first, and however soon', states(engine.preview('h', req).files), Object.fromEntries([...names].sort().map((f) => [f, 'unticked/mixed'])))
        takeBack(engine, 'h', req)
        same('own work: what the person typed is still there', Object.fromEntries(names.map((f) => [f, read(root, f)])), mine)
      })

      await part('own work: the team’s own', async () => {
        const root = repo('ours', { 'crlf.ts': 'one\r\ntwo\r\n', 'twice.ts': 'x x\n', 'patch.ts': 'a\nb\nc\n', 'late.ts': 'a\nb\nc\n', 'sed.ts': 's\n', 'gone.ts': 'g\n', 'dir/x.ts': 'x in a folder\n', 'from.ts': 'moved\n', 'late2.ts': 'l\n' })
        const engine = engineIn('ours')
        const diff = '@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n'
        const req = await request(engine, 't', root, async () => [
          await step('Ana', 'Edit', { file_path: 'crlf.ts', old_string: 'one\ntwo', new_string: 'one\n2' }, () => put(root, 'crlf.ts', 'one\r\n2\r\n')),
          await step('Ana', 'Edit', { file_path: 'crlf.ts', old_string: '2', new_string: '2 and 3' }, () => put(root, 'crlf.ts', 'one\r\n2 and 3\r\n')),
          await step('Bo', 'Edit', { file_path: 'twice.ts', old_string: 'x', new_string: 'y', replace_all: true }, () => put(root, 'twice.ts', 'y y\n')),
          await step('Bo', 'FileChange', { changes: [{ path: 'patch.ts', kind: 'update' }], diffs: [diff] }, () => put(root, 'patch.ts', 'a\nB\nc\n')),
          await step('Bo', 'FileChange', { changes: [{ path: 'late.ts', kind: 'update' }], diffs: [diff] }, () => put(root, 'late.ts', 'a\nB\nc\n'), true),
          await step('Ana', 'Edit', { file_path: 'late2.ts', old_string: 'l', new_string: 'long' }, () => put(root, 'late2.ts', 'long\n'), true),
          await step('Ana', 'Write', { file_path: 'new/n.ts', content: 'new\n' }, () => put(root, 'new/n.ts', 'new\n')),
          await step('Ana', 'Bash', { command: "sed -i 's/s/S/' sed.ts && rm gone.ts; mv dir folder && mv from.ts to.ts; echo hi > said.txt" }, () => {
            put(root, 'sed.ts', 'S\n'); fs.unlinkSync(path.join(root, 'gone.ts')); fs.renameSync(path.join(root, 'dir'), path.join(root, 'folder')); fs.renameSync(path.join(root, 'from.ts'), path.join(root, 'to.ts')); put(root, 'said.txt', 'hi\n')
          }),
        ])
        const files = engine.preview('t', req).files
        same('own work: what the team surely did alone is ticked: edits, patches, and files a command names', files.filter((f) => !f.ticked).map((f) => `${f.path} ${f.doubt}`), [])
        same('own work: and all of it goes back', [files.length, takeBack(engine, 't', req).left, git(root, 'status', '--porcelain')], [13, [], ''])
        same('own work: a copy only names where it goes', ['cp a.ts b.ts', 'cp -r -t out a.ts c.ts', 'Copy-Item -Destination b.ts -Path a.ts', 'cp a.ts', 'mv a.ts b.ts'].map((x) => writesTo(x, root).map((p) => path.relative(root, p)).join()), ['b.ts', 'out', 'b.ts', '', 'a.ts,b.ts'])
        same('own work: a command’s words', [writesTo('cat a.ts | grep x; npm test b.ts 2>&1 | tee log.txt; cd sub && rm -f c.ts "d e.ts"; prettier --check f.ts; prettier -w g.ts', root).map((p) => path.relative(root, p).replace(/\\/g, '/')), patched('a\nB\nc\n', diff, true)], [['log.txt', 'sub/c.ts', 'sub/d e.ts', 'sub/g.ts'], 'a\nb\nc\n'])
      })

      await part('carried on', async () => {
        const root = repo('hours', { 'first.ts': 'a\n', 'z.ts': 'z\n', 'agent.ts': 'x\n' })
        const data = temp('data-hours')
        const undo = new Undo({ titleOf: (_: string, row: string) => row, dataDir: data, workerFile: null, enabled: () => true, changed: () => {}, quietMs: 100 })
        const work: Work[] = []
        const round = async (fresh: boolean, run: () => Promise<Work[]>): Promise<void> => {
          undo.starting({ id: 'c', cwd: root }, { fresh, row: 'Ship it', gather: () => ({ work, others: [], shared: false, turnIds: [] }) })
          await undo.settled()
          here = root
          await later()
          work.push(...(await run()))
          undo.turnOver('c', () => true)
          await c.pause(160)
          await undo.settled()
        }
        await round(true, async () => [await step('Ana', 'Edit', { file_path: 'first.ts', old_string: 'a', new_string: 'a2' }, () => put(root, 'first.ts', 'a2\n'))])
        put(root, 'z.ts', 'z\nhours of the person\n')
        put(root, 'plan.md', 'the person’s plan\n')
        await round(false, async () => [
          await step('Ana', 'Edit', { file_path: 'z.ts', old_string: 'z\n', new_string: 'agent\nz\n' }, () => put(root, 'z.ts', 'agent\nz\nhours of the person\n')),
          await step('Ana', 'Edit', { file_path: 'agent.ts', old_string: 'x', new_string: 'x2' }, () => put(root, 'agent.ts', 'x2\n')),
        ])
        const list = await undo.list('c')
        const shown = (await undo.preview('c', list[0].id)).files
        same('carried on: hours of the person’s own work in between are not ticked, whatever the agent did to the file afterwards', [list.length, states(shown)], [1, { 'agent.ts': 'ticked/-', 'first.ts': 'ticked/-', 'plan.md': 'unticked/between', 'z.ts': 'unticked/between' }])
        await undo.apply('c', list[0].id, ticked(shown), 'undo', ['x'])
        same('carried on: and stay', [read(root, 'z.ts'), read(root, 'plan.md'), read(root, 'first.ts')], ['agent\nz\nhours of the person\n', 'the person’s plan\n', 'a\n'])
        undo.dispose()
        // The same when the app was closed in the middle.
        const cut = engineIn('cutoff')
        const other = repo('cutoff', { 'z.ts': 'z\n' })
        await cut.open({ chatId: 'x', reqId: 'x1', root: other, row: 'Cut', at: Date.now(), carry: false })
        await later()
        put(other, 'z.ts', 'the person\n')
        await later()
        await cut.open({ chatId: 'x', reqId: 'x2', root: other, row: 'Goal', at: Date.now(), carry: true })
        here = other
        await later()
        const went = await step('Ana', 'Edit', { file_path: 'z.ts', old_string: 'the', new_string: 'agent, the' }, () => put(other, 'z.ts', 'agent, the person\n'))
        await cut.close({ chatId: 'x', work: [went], others: [], shared: false, turnIds: [] })
        same('carried on: nor after the app was closed in the middle', states(cut.preview('x', 'x1').files), { 'z.ts': 'unticked/between' })
      })

      await part('born before', async () => {
        const root = repo('born', { '.gitignore': '.env\n', 'a.ts': 'a\n', 'was.ts': 'a file to rename\n' })
        put(root, '.env', 'KEY=person\n')
        put(root, 'inner/mine.ts', 'mine\n')
        git(path.join(root, 'inner'), 'init', '-q')
        await c.pause(120)
        const engine = engineIn('born')
        const req = await request(engine, 'b', root, async () => [
          await step('Ana', 'Write', { file_path: '.gitignore', content: '\n' }, () => put(root, '.gitignore', '\n')),
          await step('Ana', 'Edit', { file_path: '.env', old_string: 'person\n', new_string: 'person\nPORT=1\n' }, () => put(root, '.env', 'KEY=person\nPORT=1\n')),
          await step('Ana', 'Bash', { command: 'rm -rf inner/.git && prettier -w inner/mine.ts && mv was.ts is.ts' }, () => { fs.rmSync(path.join(root, 'inner/.git'), { recursive: true, force: true }); put(root, 'inner/mine.ts', 'mine formatted\n'); fs.renameSync(path.join(root, 'was.ts'), path.join(root, 'is.ts')) }),
        ])
        const files = engine.preview('b', req).files
        const done = engine.apply('b', req, files.map((f) => f.path), 'undo')
        same('born before: a file that was there before the request is never deleted, even when all is ticked', [files.filter((f) => f.state === 'unsure').map((f) => f.path).sort(), read(root, '.env'), read(root, 'inner/mine.ts')], [['.env', 'inner/mine.ts'], 'KEY=person\nPORT=1\n', 'mine formatted\n'])
        same('born before: a renamed one still goes back to its name', [done.done.includes('is.ts'), read(root, 'was.ts'), read(root, 'is.ts')], [true, 'a file to rename\n', null])
      })

      await part('written first', async () => {
        const move = async (name: string): Promise<{ root: string; engine: Engine; req: string }> => {
          const root = repo(name, { 'src/a.ts': 'content\n', 'b.ts': 'b\n' })
          const engine = engineIn(name)
          const req = await request(engine, 'm', root, async () => [
            await step('Ana', 'Bash', { command: 'mv src/a.ts a.ts' }, () => { fs.renameSync(path.join(root, 'src/a.ts'), path.join(root, 'a.ts')); fs.rmdirSync(path.join(root, 'src')) }),
            await step('Ana', 'Edit', { file_path: 'b.ts', old_string: 'b', new_string: 'b2' }, () => put(root, 'b.ts', 'b2\n')),
          ])
          return { root, engine, req }
        }
        const full = await move('full')
        const res = failing('.~ensemble-', 'ENOSPC', () => takeBack(full.engine, 'm', full.req))
        same('written first: on a full disk a renamed file keeps its new name, and the reason is said', [res.done, res.left.map((l) => l.why).sort(), read(full.root, 'a.ts'), read(full.root, 'b.ts')], [[], ['a.ts could not be put back', 'the disk is full', 'the disk is full'], 'content\n', 'b2\n'])
        const other = await move('way')
        put(other.root, 'src', 'a file of the person\n')
        const got = takeBack(other.engine, 'm', other.req)
        same('written first: nor is it lost when something stands in the old place; the rest goes back', [got.done, got.left.map((l) => l.path).sort(), read(other.root, 'a.ts'), read(other.root, 'src'), read(other.root, 'b.ts')], [['b.ts'], ['a.ts', 'src/a.ts'], 'content\n', 'a file of the person\n', 'b\n'])
        const half = await move('half')
        const alone = half.engine.apply('m', half.req, ['a.ts'], 'undo')
        same('written first: ticking only the new name does not make the file vanish', [alone.done, read(half.root, 'a.ts')], [[], 'content\n'])
        const store = await move('store')
        const no = failing('journal.json', 'ENOSPC', () => takeBack(store.engine, 'm', store.req))
        same('written first: with no room to begin, nothing is changed and it says why', [no.ok, /disk is full/.test(no.error || ''), read(store.root, 'b.ts')], [false, true, 'b2\n'])
      })

      await part('either as it was or as it should be', async () => {
        // Every single file operation of a put-back refused once: whatever happens, each file is one or the other, and what is said is true.
        const start = { 'a.txt': 'a\n', 'gone.txt': 'gone\n', 'thing': 'file\n', 'box/in.txt': 'in\n', 'src/m.txt': 'moved\n', 'Case.txt': 'case\n' }
        const change = (root: string): Work[] => {
          put(root, 'a.txt', 'a2\n'); fs.unlinkSync(path.join(root, 'gone.txt')); put(root, 'new/n.txt', 'n\n')
          fs.unlinkSync(path.join(root, 'thing')); put(root, 'thing/t.txt', 't\n'); fs.rmSync(path.join(root, 'box'), { recursive: true }); put(root, 'box', 'b\n')
          fs.renameSync(path.join(root, 'src/m.txt'), path.join(root, 'm2.txt')); fs.renameSync(path.join(root, 'Case.txt'), path.join(root, 'case.txt'))
          return [edit('Ana', 'a.txt', 'gone.txt', 'new/n.txt', 'thing', 'thing/t.txt', 'box', 'box/in.txt', 'src/m.txt', 'm2.txt', 'Case.txt', 'case.txt')]
        }
        const root = repo('each', start)
        const engine = engineIn('each')
        const before = all(root)
        const req = await request(engine, 'e', root, () => change(root))
        const after = all(root)
        const paths = engine.preview('e', req).files.map((f) => f.path)
        const wrong: string[] = []
        let runs = 0
        const box = fs as unknown as Record<string, (...a: unknown[]) => unknown>
        for (const op of ['renameSync', 'unlinkSync', 'rmdirSync', 'mkdirSync', 'openSync']) for (let at = 0; at < 40; at++) {
          const real = box[op]
          let seen = 0
          let hit = false
          box[op] = (...a: unknown[]) => {
            if (String(a[0]).startsWith(root) && !(op === 'openSync' && a[1] === 'r') && !(op === 'unlinkSync' && !fs.existsSync(String(a[0]))) && seen++ === at) { hit = true; throw Object.assign(new Error('refused'), { code: 'EPERM' }) }
            return real(...a)
          }
          let res: ReturnType<Engine['apply']>
          try { res = engine.apply('e', req, paths, 'undo') } finally { box[op] = real }
          // What could not be cleared away goes with the next look.
          engine.finish()
          const now = all(root)
          runs++
          for (const p of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(now)])) {
            const ok = now[p] === before[p] || now[p] === after[p]
            const said = res.done.includes(p) ? now[p] === before[p] : true
            if (!ok || !said) wrong.push(`${op} ${at}: ${p}`)
          }
          for (const body of Object.values(before)) if (!Object.values(now).includes(body) && !Object.entries(after).some(([p, b]) => now[p] === b && before[p] === body) && Object.values(after).includes(body)) wrong.push(`${op} ${at}: a file is nowhere`)
          // Back to how the request left it, for the next one.
          for (const e of fs.readdirSync(root)) if (e !== '.git') fs.rmSync(path.join(root, e), { recursive: true, force: true })
          for (const [p, b] of Object.entries(after)) put(root, p, Buffer.from(b, 'base64'))
          if (!hit) break
        }
        check('either or: refused at each of its file operations in turn', runs > 25, String(runs))
        same('either or: every file is as it was or as it should be, none is nowhere, and what is said is true', wrong, [])
      })

      await part('copies', async () => {
        const data = temp('data-copies')
        const engineFolders = (dir: string): number => { try { return fs.readdirSync(path.join(dir, 'undo', 'folders')).length } catch { return 0 } }
        const blobs = (dir: string): number => { try { return fs.readdirSync(path.join(dir, 'undo', 'blobs'), { recursive: true }).filter((f) => String(f).length > 40).length } catch { return 0 } }
        const engine = new Engine({ dir: path.join(data, 'undo'), data })
        const plain = temp('secret')
        put(plain, '.env', 'KEY=1\n')
        const one = async (chat: string): Promise<string> => request(engine, chat, plain, () => { put(plain, 'a.ts', `${chat}\n`); return [edit('Ana', 'a.ts')] })
        await one('c1')
        await one('c2')
        engine.forget('c1')
        const between = blobs(data)
        engine.forget('c2')
        same('copies: the folder’s go with its last chat, not before', [between > 0, blobs(data)], [true, 0])
        // Its chat moves to another folder and is deleted there: the first folder's go too.
        const first = temp('moved-a'), second = temp('moved-b')
        put(first, 'one.ts', '1\n')
        put(second, 'two.ts', '2\n')
        await request(engine, 'm', first, () => [])
        await request(engine, 'm', second, () => [])
        engine.forget('m')
        same('copies: a chat that worked in two folders leaves nothing of either', [blobs(data), engineFolders(data)], [0, 0])
        // Taken back lately: kept from then on.
        const req = await one('c3')
        engine.apply('c3', req, ['a.ts'], 'undo')
        const file = path.join(data, 'undo', 'chats', 'c3.json')
        const recs = JSON.parse(fs.readFileSync(file, 'utf8')) as { endedAt: number }[]
        recs[0].endedAt -= 20 * 86400e3
        fs.writeFileSync(file, JSON.stringify(recs))
        engine.sweep()
        same('copies: 14 days count from the last undo too', engine.apply('c3', req, null, 'redo').done, ['a.ts'])
        // Off, and on again after a long time.
        let on = true
        const host = { dataDir: data, workerFile: null, enabled: () => on, changed: () => {}, quietMs: 50 }
        const old = path.join(data, 'undo', 'folders')
        for (const f of fs.readdirSync(old)) { const x = JSON.parse(fs.readFileSync(path.join(old, f), 'utf8')) as { at: number }; x.at -= 40 * 86400e3; fs.writeFileSync(path.join(old, f), JSON.stringify(x)) }
        fs.rmSync(path.join(data, 'undo', 'chats'), { recursive: true })
        const late = new Undo(host)
        await late.begin()
        same('copies: old ones go at the start of the app, before anything is asked', blobs(data), 0)
        late.dispose()
        await one('c4')
        const some = blobs(data)
        on = false
        const off = new Undo(host)
        await off.begin()
        same('copies: with it switched off, none is left', [some > 0, blobs(data), fs.existsSync(path.join(data, 'undo', 'chats'))], [true, 0, false])
        off.dispose()
      })

      await part('size limit', async () => {
        const data = temp('data-limit')
        const engine = new Engine({ dir: path.join(data, 'undo'), data })
        const big = temp('biggest')
        put(big, 'noise.bin', Buffer.from(Array.from({ length: 90_000 }, (_, i) => (Math.imul(i + 7, 2654435761) >>> 13) & 255)))
        const small = temp('small')
        put(small, 'a.ts', 'a\n')
        const fresh = await request(engine, 'fresh', small, () => { put(small, 'a.ts', 'mine and the agent’s\n'); return [edit('Ana', 'a.ts')] })
        engine.apply('fresh', fresh, ['a.ts'], 'undo')
        await request(engine, 'big', big, () => { put(big, 'x', 'x'); return [edit('Ana', 'x')] })
        const tight = new Engine({ dir: path.join(data, 'undo'), data, cap: 5_000 })
        tight.sweep()
        same('size limit: a large folder’s copies go first; what was just taken back can still be brought back', [tight.list('fresh').length, tight.apply('fresh', fresh, null, 'redo').done, tight.store.names('folders').length], [1, ['a.ts'], 0])
      })

      await part('the rest', async () => {
        const root = repo('rest', { 'a.ts': 'a\n', 'b.ts': 'b\n' })
        const engine = engineIn('rest')
        const req = await request(engine, 'p', root, () => { put(root, 'a.ts', 'a2\n'); put(root, 'b.ts', 'b2\n'); return [edit('Ana', 'a.ts', 'b.ts')] })
        engine.apply('p', req, ['a.ts'], 'undo')
        const { state, undone, rest } = engine.list('p')[0]
        same('the rest: after a part, it says how many are back and how many can still go', [state, undone, rest, ticked(engine.preview('p', req).files)], ['undone', 1, 1, ['b.ts']])
        engine.apply('p', req, ['b.ts'], 'undo')
        same('the rest: then nothing is left, and one step brings all of it back', [engine.list('p')[0].rest, engine.apply('p', req, null, 'redo').done.length], [0, 2])
      })

      await part('right after a reply', async () => {
        const root = repo('soon', { 'a.ts': 'a\n', 'b.ts': 'b\n' })
        const undo = new Undo({ titleOf: (_: string, row: string) => row, dataDir: temp('data-soon'), workerFile: null, enabled: () => true, changed: () => {}, quietMs: 400 })
        const turn = async (title: string, file: string): Promise<void> => {
          const work: Work[] = []
          undo.starting({ id: 'c', cwd: root }, { fresh: true, row: title, gather: () => ({ work, others: [], shared: false, turnIds: [] }) })
          await undo.settled()
          lookAt(root)
          await later()
          put(root, file, `${title}\n`)
          work.push(edit('Ana', file))
          undo.turnOver('c', () => true)
        }
        await turn('one', 'a.ts')
        await c.pause(450)
        await undo.settled()
        await turn('two', 'b.ts')
        const first = (await undo.list('c')).find((r) => r.title === 'one')!
        await undo.apply('c', first.id, ['a.ts'], 'undo', ['x'])
        await c.pause(450)
        await undo.settled()
        same('right after a reply: an undo of an older request does not cost the newest its own', (await undo.list('c')).map((r) => [r.title, r.state, r.names]), [['two', 'done', ['b.ts']], ['one', 'undone', ['a.ts']]])
        undo.dispose()
      })

      await part('forgotten words', async () => {
        const root = repo('words', { 'a.ts': 'a\n' })
        const data = temp('data-words')
        const chat = new Map<string, string>()
        const undo = new Undo({ titleOf: (_: string, row: string) => chat.get(row) || '', dataDir: data, workerFile: null, enabled: () => true, changed: () => {}, quietMs: 100 })
        const secret = 'the staging key is zebra-quartz-17'
        const turn = async (row: string, title: string): Promise<void> => {
          const work: Work[] = []
          chat.set(row, title)
          const about = { fresh: true, row, title, gather: () => ({ work, others: [], shared: false, turnIds: [] }) }
          undo.starting({ id: 'w', cwd: root }, about)
          await undo.settled()
          lookAt(root)
          await later()
          put(root, 'a.ts', `${title}\n`)
          work.push(edit('Ana', 'a.ts'))
          undo.turnOver('w', () => true)
          await c.pause(160)
          await undo.settled()
        }
        await turn('u1', `Remember: ${secret}.`)
        await undo.apply('w', (await undo.list('w'))[0].id, ['a.ts'], 'undo', ['x'])
        await later()
        await turn('u2', 'Use this: the staging key is zebra-q…')
        const holding = (): string[] => (fs.readdirSync(data, { recursive: true }) as string[]).filter((f) => f.endsWith('.json') && /zebra/.test(fs.readFileSync(path.join(data, f), 'utf8')))
        same('forgotten words: no file kept for the way back holds what the person wrote, only which row it was', holding(), [])
        const told = undo.note('w', 'x')
        same('forgotten words: the name is read from the chat, where the list and the agents see it', [(await undo.list('w')).map((r) => r.title), told.includes(`took back the file changes of "Remember: ${secret}.": a.ts`)], [['Use this: the staging key is zebra-q…', `Remember: ${secret}.`], true])
        const latest = (await undo.list('w'))[0].id
        await undo.apply('w', latest, ['a.ts'], 'undo', ['x'])
        chat.clear()
        const after = undo.note('w', 'x')
        same('forgotten words: once the row is gone it is an earlier request', [(await undo.list('w')).map((r) => [r.title, r.files]), after.includes('the file changes of an earlier request: a.ts'), (await undo.preview('w', latest)).request?.title], [[['An earlier request', 1], ['An earlier request', 1]], true, 'An earlier request'])
        undo.dispose()
      })

      await part('folder away', async () => {
        const root = repo('away', { 'a.ts': 'a\n', 'b.ts': 'b\n' })
        const engine = engineIn('away')
        const req = await request(engine, 'w', root, () => { put(root, 'a.ts', 'a2\n'); fs.unlinkSync(path.join(root, 'b.ts')); return [edit('Ana', 'a.ts', 'b.ts')] })
        const moved = `${root}-renamed`
        fs.renameSync(root, moved)
        made.push(moved)
        const res = engine.apply('w', req, ['a.ts', 'b.ts'], 'undo')
        const shown = engine.preview('w', req)
        same('folder away: it says so, and makes no folder in the old place', [res.ok, res.done, /not where it was/.test(res.error || ''), shown.ok, fs.existsSync(root)], [false, [], true, false, false])
        fs.renameSync(moved, root)
        same('folder away: back in its place, it all works', takeBack(engine, 'w', req).done.length, 2)
      })

      await part('a large project', async () => {
        const large = temp('large')
        git(large, 'init', '-q')
        for (let i = 0; i < 3000; i++) { if (i % 100 === 0) fs.mkdirSync(path.join(large, `d${i / 100}`)); fs.writeFileSync(path.join(large, `d${Math.floor(i / 100)}/f${i}.ts`), `${i}\n`) }
        const small = repo('beside', { 'a.ts': 'a\n' })
        const engine = engineIn('large')
        const req = await request(engine, 's', small, () => { put(small, 'a.ts', 'a2\n'); return [edit('Ana', 'a.ts')] })
        const budget = (engine as unknown as { opts: { budget?: number } }).opts
        budget.budget = 60
        const at = Date.now()
        await engine.run('open', [{ chatId: 'l', reqId: 'l1', root: large, row: 'Big', at, carry: false }])
        budget.budget = undefined
        const reading = (engine as unknown as { warming: Map<string, unknown> }).warming.size
        const res = (await engine.run('apply', ['s', req, ['a.ts'], 'undo'])) as ReturnType<Engine['apply']>
        const still = (engine as unknown as { warming: Map<string, unknown> }).warming.size
        same('a large project: read behind, while another chat’s undo is done at once', [reading, res.done, still], [1, ['a.ts'], 1])
        engine.sweep()
        lookAt(large)
        put(large, 'd0/f0.ts', 'x\n')
        await engine.run('close', [{ chatId: 'l', work: [edit('Ana', 'd0/f0.ts')], others: [], shared: false, turnIds: [] }])
        same('a large project: its first request says that it is still being read', [engine.list('l')[0]?.files, engine.list('l')[0]?.why], [0, 'The project is still being read.'])
        await engine.warmed()
        const next = await request(engine, 'l', large, () => { put(large, 'd1/f100.ts', 'x\n'); return [edit('Ana', 'd1/f100.ts')] })
        same('a large project: the next one has its way back', takeBack(engine, 'l', next).done, ['d1/f100.ts'])
        // Deleted while it is still being read: what was read by then goes too.
        const gone = engineIn('large-gone')
        ;(gone as unknown as { opts: { budget?: number } }).opts.budget = 60
        await gone.run('open', [{ chatId: 'g', reqId: 'g1', root: large, row: 'Big', at: Date.now(), carry: false }])
        void gone.run('forget', ['g'])
        await gone.warmed()
        same('a large project: a chat deleted while it is being read leaves no copies', gone.list('g').length + (gone as unknown as { store: { sizes(): Map<string, number>; names(d: string): string[] } }).store.sizes().size + (gone as unknown as { store: { names(d: string): string[] } }).store.names('folders').length, 0)
      })

      await part('killed', async () => {
        const root = repo('emptied', { 'a.txt': 'a\n' })
        const data = temp('data-emptied')
        let armed = false
        const engine = new Engine({ dir: path.join(data, 'undo'), data, hook: (s) => { if (armed && s.startsWith('deleted')) throw new Error('stopped here') } })
        const req = await request(engine, 'e', root, () => { put(root, 'new/deep/n.txt', 'n\n'); return [edit('Ana', 'new/deep/n.txt')] })
        armed = true
        try { takeBack(engine, 'e', req) } catch { /* as a crash */ }
        new Engine({ dir: path.join(data, 'undo'), data }).finish()
        same('killed between a deletion and its tidying: the empty folder goes at the next start', fs.readdirSync(root).filter((f) => f !== '.git'), ['a.txt'])
      })

      await part('the right reason', async () => {
        const root = repo('locked', { 'sheet.xlsx': 'x\n' })
        const engine = engineIn('locked')
        const real = fs.promises.open
        const box = fs.promises as { open: unknown }
        box.open = (p: fs.PathLike, ...rest: []) => (String(p).endsWith('sheet.xlsx') ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : real(p, ...rest))
        await engine.open({ chatId: 'x', reqId: 'x1', root, row: 'T', at: Date.now(), carry: false })
        box.open = real
        lookAt(root)
        await later()
        put(root, 'sheet.xlsx', 'x2\n')
        await engine.close({ chatId: 'x', work: [edit('Ana', 'sheet.xlsx')], others: [], shared: false, turnIds: [] })
        const f = engine.preview('x', 'x1').files[0]
        same('the right reason: a file another program held at the start is not called too large', [f.state, f.locked], ['not-kept', true])
        // A copy of what is there now that cannot be kept is the disk's doing, not a change.
        const other = repo('nospace', { 'a.ts': 'a\n' })
        const e2 = engineIn('nospace')
        const req = await request(e2, 'y', other, () => { put(other, 'a.ts', 'a2\n'); return [edit('Ana', 'a.ts')] })
        const name = sha(Buffer.from('a2\n'))
        fs.unlinkSync(path.join(e2.store.dir, 'blobs', name.slice(0, 2), name))
        same('the right reason: a full disk is called that', failing(name, 'ENOSPC', () => takeBack(e2, 'y', req)).left, [{ path: 'a.ts', why: 'the disk is full' }])
      })
    }

    // ───────────── in the app: three agents on three providers and a command, one button ─────────────
    {
      const { hub } = await c.freshHub('undo90')
      try {
        const root = repo('hub', { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n', 'src/c.ts': 'c\n', 'out.txt': 'old\n' })
        const before = all(root)
        const chat = hub.createChat({ cwd: root }) as Chat
        const accounts = (hub as unknown as { accounts: { accounts: Account[] } }).accounts.accounts
        const team = (['claude', 'chatgpt', 'gemini'] as const).map((p) => accounts.find((a) => a.provider === p)!)
        // The demo team has no Google account of its own: one is added for this run.
        if (!team[2]) { team[2] = { ...team[0], id: 'u90-gemini', name: 'Gemini', provider: 'gemini' }; accounts.push(team[2]) }
        check('hub: the demo team has all three providers', team.every(Boolean))
        type S = { items: Item[]; add(i: Item): void; account: Account }
        const inner = hub as unknown as { session(c: Chat, a: Account): S; undoTurn(s: S, p: unknown): void; settleTurnForCheck?: unknown; chats: Map<string, Chat> }
        const sessions = team.map((a) => inner.session(inner.chats.get(chat.id)!, a))
        sessions[0].add({ id: 'u90-ask', kind: 'user', ts: Date.now(), text: 'Change the three files' } as unknown as Item)
        const turn = { kind: 'user', text: 'Change the three files', itemIds: ['u90-ask'], origin: { kind: 'human' } }
        inner.undoTurn(sessions[0], turn)
        await hub.undo.settled()
        await later()
        let k = 0
        const onStep = (hub as unknown as { onStep(s: S, ev: unknown): void }).onStep.bind(hub)
        /** One step as the agent's program reports it: its start, what it does, its end, and the row it leaves. */
        const row = (s: S, name: string, input: unknown, work: () => void): void => {
          onStep(s, { type: 'tool-start', id: `u90-${k + 1}`, name, input })
          work()
          onStep(s, { type: 'tool-end', id: `u90-${k + 1}`, output: '', isError: false })
          s.add({ id: `u90-${++k}`, kind: 'tool', ts: Date.now(), name, input, status: 'done', durationMs: 4 } as unknown as Item)
        }
        row(sessions[0], 'Edit', { file_path: path.join(root, 'src/a.ts'), old_string: 'a', new_string: 'a by Claude' }, () => put(root, 'src/a.ts', 'a by Claude\n'))
        const patch = { changes: [{ path: 'src/b.ts', kind: 'update' }], diffs: ['@@ -1 +1 @@\n-b\n+b by ChatGPT\n'] }
        row(sessions[1], 'FileChange', patch, () => put(root, 'src/b.ts', 'b by ChatGPT\n'))
        check('hub: the patch itself is not kept with the step', !('diffs' in patch), JSON.stringify(patch))
        row(sessions[2], 'Edit', { file_path: 'src/c.ts' }, () => put(root, 'src/c.ts', 'c by Gemini\n'))
        row(sessions[1], 'Shell', { command: 'npm run build > out.txt' }, () => put(root, 'out.txt', 'made by the build\n'))
        const said: unknown[] = []
        const off = (hub as unknown as { emit: (e: { type: string }) => void })
        const emit = off.emit.bind(hub)
        off.emit = (e) => { if (e.type === 'undo') said.push(e); emit(e) }
        ;(hub as unknown as { undo: { turnOver(id: string, q: () => boolean): void } }).undo.turnOver(chat.id, () => true)
        await c.until('the request to close', () => said.length > 0, 20_000)
        const list = await hub.undo.list(chat.id)
        const preview = await hub.undo.preview(chat.id, list[0].id)
        same('hub: one entry covers three agents and a command', [list.length, list[0].title, preview.files.map((f) => [f.path, f.via, f.by.join()])], [1, 'Change the three files', [['out.txt', 'command', team[1].name], ['src/a.ts', 'edit', team[0].name], ['src/b.ts', 'edit', team[1].name], ['src/c.ts', 'edit', team[2].name]]])
        const done = await hub.undoApply(chat.id, list[0].id, ticked(preview.files), 'undo')
        same('hub: one undo takes it all back', [done.ok, done.done.length, all(root)], [true, 4, before])
        const note = hub.undo.note(chat.id, team[1].id)
        check('hub: the next message to an agent says so, once', note.includes('took back the file changes of "Change the three files"') && note.includes('src/b.ts') && !hub.undo.note(chat.id, team[1].id) && !!hub.undo.note(chat.id, team[0].id), note)
        const back = await hub.undoApply(chat.id, list[0].id, null, 'redo')
        check('hub: and brought back', back.done.length === 4 && /brought back/.test(hub.undo.note(chat.id, team[2].id)), JSON.stringify(back))
        await c.until('the chat to be quiet', () => sessions.every((s) => !(s as unknown as { busy: boolean }).busy))

        // A real turn of the scripted team: the request opens at its start and closes when the chat is quiet.
        const other = repo('hub2', { 'x.txt': 'x\n' })
        const second = hub.createChat({ cwd: other }) as Chat
        const lead = accounts.find((a) => a.id === second.leadId) || team[0]
        said.length = 0
        hub.send({ chatId: second.id, to: lead.id, text: 'Which day is best to send a newsletter?' })
        await hub.undo.settled()
        const refusedNow = await hub.undoApply(second.id, 'none', [], 'undo')
        put(other, 'x.txt', 'changed while the team worked\n')
        await c.until('the second request to close', () => said.length > 0, 60_000)
        const two = await hub.undo.list(second.id)
        check('hub: nothing is put back while an agent works there', /still working/.test(refusedNow.error || ''), refusedNow.error)
        same('hub: a real turn gives one entry, and a file nobody on the record touched is unticked', [two.length, two[0]?.title, two[0] ? by((await hub.undo.preview(second.id, two[0].id)).files)['x.txt'] : ''], [1, 'Which day is best to send a newsletter?', 'changed/ready/unticked/-'])
        // A goal's next round is the same request; a loop's run is a new one.
        const goalChat = inner.chats.get(chat.id)!
        await c.until('the chat to be quiet again', () => sessions.every((s) => !(s as unknown as { busy: boolean }).busy))
        const counted = async (turnOf: object, file: string): Promise<number> => {
          said.length = 0
          inner.undoTurn(inner.session(goalChat, team[0]), turnOf)
          await hub.undo.settled()
          await later()
          put(root, file, `${file}\n`)
          ;(hub as unknown as { undo: { turnOver(id: string, q: () => boolean): void } }).undo.turnOver(chat.id, () => true)
          await c.until('the round to close', () => said.length > 0, 20_000)
          return (await hub.undo.list(chat.id)).length
        }
        sessions[0].add({ id: 'u90-ship', kind: 'user', ts: Date.now(), text: 'Ship it' } as unknown as Item)
        const n0 = await counted({ kind: 'user', text: 'Ship it', itemIds: ['u90-ship'], origin: { kind: 'human' } }, 'g1.txt')
        const n1 = await counted({ kind: 'auto', text: '<goal-check>', itemIds: [], origin: { kind: 'human' } }, 'g2.txt')
        const n2 = await counted({ kind: 'auto', auto: { of: 'loop', ref: 'l' }, text: 'run', itemIds: [], origin: { kind: 'human' } }, 'g3.txt')
        same('hub: a goal’s next round stays in its request, a loop’s run is a new one', [n1 - n0, n2 - n1, (await hub.undo.list(chat.id)).find((r) => r.title === 'Ship it')?.files], [0, 1, 2])

        await hub.deleteChat(second.id)
        same('hub: deleting the chat drops its entries', await hub.undo.list(second.id), [])
        const store = path.join((hub as unknown as { dataDir: string }).dataDir, 'undo')
        const had = fs.existsSync(path.join(store, 'blobs'))
        hub.updateSettings({ keepUndo: false })
        await hub.undo.settled()
        same('hub: switched off in Settings, every copy is gone', [had, fs.existsSync(store) && fs.readdirSync(store).length > 0], [true, false])
      } finally {
        await hub.dispose()
      }
    }
  } finally {
    for (const dir of made) {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch { /* the system's temp folder clears itself */ }
    }
  }
}
