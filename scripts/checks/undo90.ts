import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Engine } from '../../src/main/undo/engine'
import type { Work } from '../../src/main/undo/record'
import { lineCounts } from '../../src/main/undo/record'
import { refused } from '../../src/main/undo/take'
import { fitDemoSite, writeDemoSite } from '../../src/main/providers/demo-site'
import { unended, type UndoFile } from '../../src/shared/undo'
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
  const edit = (agent: string, ...paths: string[]): Work => ({ agent, kind: 'edit', paths, start: Date.now(), end: Date.now() })
  const ran = (agent: string, start: number, command = 'node build.js'): Work => ({ agent, kind: 'command', command, start, end: Date.now() })
  let n = 0
  /** A request from start to end in this folder: what `during` does, and the record it returns. */
  const request = async (engine: Engine, chatId: string, root: string, during: () => Work[] | Promise<Work[]>, more: { others?: string[]; shared?: boolean } = {}): Promise<string> => {
    const reqId = `req${++n}`
    await later()
    await engine.open({ chatId, reqId, root, title: `Request ${n}`, at: Date.now(), carry: false })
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
        return [edit('Ana', 'src/app.ts', path.join(root, 'docs/Čitanje — upute.md')), edit('Bo', 'src/deep/new/added.ts', 'thing/part.txt'), ran('Cy', Date.now() - 2000, 'rm -rf src/old.ts box && mv src/move.ts src/moved.ts')]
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
      await engine.open({ chatId: 'r', reqId: 'race', root, title: 'Race', at, carry: false })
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
      await quick.open({ chatId: 'r2', reqId: 'race2', root: second, title: 'Race', at: Date.now(), carry: false })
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
        return [{ agent: 'Ana', kind: 'edit', paths: ['a.txt'], start: long, end: long }, edit('Ana', 'b.txt')]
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
      await new Engine({ dir: path.join(data, 'undo'), data }).open({ chatId: 'c', reqId: 'lost', root: cut, title: 'Cut off', at: Date.now(), carry: false })
      put(cut, 'a.txt', 'changed, then the app closed\n')
      const next = new Engine({ dir: path.join(data, 'undo'), data })
      await request(next, 'c', cut, () => [])
      same('closed halfway: the next request lists what the cut-off one changed, with nobody named and nothing ticked', [next.list('c').map((x) => x.title), by(next.preview('c', 'lost').files)['a.txt'], next.apply('c', 'lost', ['a.txt'], 'undo').done], [['Cut off'], 'changed/ready/unticked/-', ['a.txt']])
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
          try { await engine.open({ chatId: 'y', reqId: 'take', root, title: 'T', at: Date.now(), carry: false }) } catch (e) { if (!(e instanceof Stop)) throw e }
          // A stop while opening leaves no way back for that request; the next one has it whole.
          if (phase === 'open') { await later(); await engine.open({ chatId: 'y', reqId: 'take', root, title: 'T', at: Date.now(), carry: false }) }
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
      await engine.open({ chatId: 'c', reqId: 'other', root, title: 'ignored', at: Date.now(), carry: true })
      put(root, 'b.txt', 'b2\n')
      await engine.close({ chatId: 'c', work: [edit('Ana', 'a.txt'), edit('Bo', 'b.txt')], others: [], shared: false, turnIds: [] })
      same('carried on: still one request, and what the person changed in between is not ticked', [engine.list('c').length, engine.list('c')[0].id, by(engine.preview('c', reqId).files)['a.txt'], ticked(engine.preview('c', reqId).files)], [1, reqId, 'changed/ready/unticked/-', ['b.txt']])
      const blobs = (): number => fs.readdirSync(path.join(data, 'undo', 'blobs'), { recursive: true }).filter((f) => String(f).length > 40).length
      const some = blobs()
      engine.sweep(Date.now() + 15 * 86400e3)
      same('kept 14 days: after that the copies and the entry go', [some > 0, blobs(), engine.list('c')], [true, 0, []])
      const small = new Engine({ dir: path.join(temp('data-cap'), 'undo'), data: temp('data-cap2'), cap: 1 })
      await request(small, 'z', root, () => { put(root, 'a.txt', 'z\n'); return [edit('Ana', 'a.txt')] })
      small.sweep()
      same('over its size: the oldest go', small.list('z'), [])
      const r2 = await request(engine, 'gone', root, () => { put(root, 'a.txt', 'q\n'); return [edit('Ana', 'a.txt')] })
      engine.forget('gone')
      same('a deleted chat takes its entries with it', [engine.list('gone'), engine.preview('gone', r2).ok], [[], false])
      same('lines: an unchanged middle is not counted', lineCounts('a\nb\nc\n', 'a\nx\nb\nc\ny\n'), { added: 2, removed: 0 })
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
        const turn = { kind: 'user', text: 'Change the three files', itemIds: [] as string[], origin: { kind: 'human' } }
        inner.undoTurn(sessions[0], turn)
        await hub.undo.settled()
        await later()
        let k = 0
        const row = (s: S, name: string, input: unknown): void => s.add({ id: `u90-${++k}`, kind: 'tool', ts: Date.now(), name, input, status: 'done', durationMs: 4 } as unknown as Item)
        put(root, 'src/a.ts', 'a by Claude\n'); row(sessions[0], 'Edit', { file_path: path.join(root, 'src/a.ts') })
        put(root, 'src/b.ts', 'b by ChatGPT\n'); row(sessions[1], 'FileChange', { changes: [{ path: 'src/b.ts', kind: 'update' }] })
        put(root, 'src/c.ts', 'c by Gemini\n'); row(sessions[2], 'Edit', { file_path: 'src/c.ts' })
        const t = Date.now()
        await c.pause(30)
        put(root, 'out.txt', 'made by the build\n')
        sessions[1].add({ id: `u90-${++k}`, kind: 'tool', ts: t, name: 'Shell', input: { command: 'npm run build' }, status: 'done', durationMs: 200 } as unknown as Item)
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
        hub.send({ chatId: second.id, to: lead.id, text: 'What is in this folder?' })
        await hub.undo.settled()
        const refusedNow = await hub.undoApply(second.id, 'none', [], 'undo')
        put(other, 'x.txt', 'changed while the team worked\n')
        await c.until('the second request to close', () => said.length > 0, 60_000)
        const two = await hub.undo.list(second.id)
        check('hub: nothing is put back while an agent works there', /still working/.test(refusedNow.error || ''), refusedNow.error)
        same('hub: a real turn gives one entry, and a file nobody on the record touched is unticked', [two.length, two[0]?.title, two[0] ? by((await hub.undo.preview(second.id, two[0].id)).files)['x.txt'] : ''], [1, 'What is in this folder?', 'changed/ready/unticked/-'])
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
        const n0 = await counted({ kind: 'user', text: 'Ship it', itemIds: [], origin: { kind: 'human' } }, 'g1.txt')
        const n1 = await counted({ kind: 'auto', text: '<goal-check>', itemIds: [], origin: { kind: 'human' } }, 'g2.txt')
        const n2 = await counted({ kind: 'auto', auto: { of: 'loop', ref: 'l' }, text: 'run', itemIds: [], origin: { kind: 'human' } }, 'g3.txt')
        same('hub: a goal’s next round stays in its request, a loop’s run is a new one', [n1 - n0, n2 - n1, (await hub.undo.list(chat.id)).find((r) => r.title === 'Ship it')?.files], [0, 1, 2])

        await hub.deleteChat(second.id)
        same('hub: deleting the chat drops its entries', await hub.undo.list(second.id), [])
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
