// What must not cost a person a file, beside the ten ways of attack10-files.ts: their sisters in the storage page, the one
// line of time and the kept copies (10.0). Throwaway folders only; no real cache, no real bin.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { KeptCopies } from '../../src/main/safe/kept'
import { CACHES, foldersSaid, stranger, type RunProgram } from '../../src/main/storage/caches'
import { DiskMap, type MapHost } from '../../src/main/storage/map'
import type { Root } from '../../src/main/storage/walk'
import { Engine } from '../../src/main/undo/engine'
import type { Work } from '../../src/main/undo/record'
import { sha } from '../../src/main/undo/store'
import { lineWords } from '../../src/shared/disk-map'
import { trueUntil } from '../../src/shared/storage'
import type { Ctx } from './ctx'
import { DAY, engine, HOUR, link, MB, pass, put, type Clocked } from './storage10-kit'

const win = process.platform === 'win32'
const rest = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const made: string[] = []
const folder = (name: string): string => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `ens-keepsafe-${name}-`)))
  made.push(dir)
  return dir
}
const sweepUp = (): void => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })
}
const old = (at: string, days: number): string => {
  const t = new Date(Date.now() - days * DAY)
  fs.utimesSync(at, t, t)
  return at
}
/** An archive with one file of this name and nothing in it. */
function zip(at: string, name: string, bytes: number): string {
  const n = Buffer.from(name)
  const head = Buffer.alloc(30)
  head.writeUInt32LE(0x04034b50, 0)
  head.writeUInt16LE(n.length, 26)
  const body = Buffer.alloc(bytes)
  const entry = Buffer.alloc(46)
  entry.writeUInt32LE(0x02014b50, 0)
  entry.writeUInt16LE(n.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(46 + n.length, 12)
  end.writeUInt32LE(30 + n.length + bytes, 16)
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.writeFileSync(at, Buffer.concat([head, n, body, entry, n, end]))
  return at
}

export async function storage(c: Ctx): Promise<void> {
  const { check, same } = c
  const page = async (name: string, fill: (y: { home: string; d: string }) => void, over: Partial<MapHost> = {}) => {
    const root = folder(name)
    const [cc, d, bin] = ['c', 'd', 'bin'].map((x) => path.join(root, x))
    const [home, data] = [path.join(cc, 'home'), path.join(cc, 'data')]
    for (const x of [home, data, d, bin]) fs.mkdirSync(x, { recursive: true })
    fill({ home, d })
    const { s } = engine(data, [{ root: cc, size: 900 * MB }, { root: d, size: 900 * MB }], { wall: Date.now(), up: 40 * DAY }, { home })
    const map = new DiskMap({
      dataDir: data, demo: false, storage: s, home, env: { PATH: '' }, folders: () => [], uses: () => [], busy: () => false, changed: () => undefined, toast: () => undefined, caches: [], sizes: { big: MB, least: 16 * 1024 }, writer: async () => null,
      roots: [home, d].map((dir): Root => ({ id: 'home', dir, how: 'sort' })), trash: async (at) => fs.renameSync(at, path.join(bin, path.basename(at))), ...over,
    })
    await map.look()
    return { home, d, bin, map, pile: async (id: string) => (await map.view()).piles.find((x) => x.id === id)?.pieces || [], end: async () => { await map.dispose(); await s.dispose() } }
  }
  try {
    {
      const y = await page('twin', ({ home }) => {
        for (const [n, x] of [['a', 3], ['b', 4]] as const) {
          old(put(home, `Videos/${n}.mov`, x * MB), 90)
          old(put(home, `Downloads/${n} (1).mov`, x * MB), 80)
        }
      })
      const two = (await y.pile('big')).filter((x) => x.twin)
      same('two real pairs are named as the same', two.map((x) => x.name).sort(), ['a (1).mov', 'b (1).mov'])
      const [a, b] = ['a', 'b'].map((n) => two.find((x) => x.name.startsWith(n))!)
      const fine = await y.map.trash(a.id)
      check('one of two goes while the other is there, and that one stays', fine.ok && !fs.existsSync(a.at) && fs.existsSync(path.join(y.home, 'Videos', 'a.mov')), fine.words)
      // The other one was worked on meanwhile: as long as before, and not the same any more.
      const other = path.join(y.home, 'Videos', 'b.mov')
      const fd = fs.openSync(other, 'r+')
      fs.writeSync(fd, 'new cut', 2 * MB)
      fs.closeSync(fd)
      const no = await y.map.trash(b.id)
      check('the other one changed: the press takes nothing and says why', !no.ok && fs.existsSync(b.at) && /gone or has changed/.test(no.words), no.words)
      same('… and it is not called the same any more', (await y.pile('big')).filter((x) => x.twin).length, 0)
      const yes = await y.map.trash(b.id)
      check('… pressed again it goes: it is theirs to decide', yes.ok && !fs.existsSync(b.at) && fs.existsSync(other), yes.words)
      await y.end()
    }
    {
      const y = await page('names', ({ home }) => {
        const one = old(put(home, 'Videos/film.mov', 3 * MB), 90)
        fs.linkSync(one, path.join(home, 'Videos', 'film again.mov'))
      })
      const list = await y.pile('big')
      same('one file under two names is one file', [list.length, list.filter((x) => x.twin).length], [1, 0])
      await y.end()
    }
    {
      const y = await page('zips', ({ home }) => {
        zip(path.join(home, 'Downloads', 'studio setup.zip'), 'setup.exe', 3 * MB)
        zip(path.join(home, 'Downloads', 'Installation Biennale.zip'), 'IMG_0001.jpg', 3 * MB)
        zip(path.join(home, 'Documents', 'my setup.zip'), 'setup.exe', 3 * MB)
        put(home, 'code/player/.git/HEAD', 'ref: refs/heads/main\n')
        put(home, 'code/player/package.json', '{}')
        put(home, 'code/player/release/Player Setup.exe', 3 * MB)
        for (const f of ['Downloads/studio setup.zip', 'Downloads/Installation Biennale.zip', 'Documents/my setup.zip', 'code/player/release/Player Setup.exe']) old(path.join(home, f), 400)
      })
      same('an archive is an installer only in Downloads and with one inside; what a project built is not', (await y.pile('installers')).map((x) => x.name), ['studio setup.zip'])
      await y.end()
    }
    // What the programs make themselves, as their real ones did in empty folders, and one thing of the person's in it.
    const hex = (n: number): string => 'a1b2c3d4e5'.repeat(8).slice(0, n)
    const its: Record<string, [string[], string]> = {
      npm: [['_cacache/content-v2/sha512/aa/x', '_cacache/index-v5/aa/x', '_cacache/tmp/x', '_logs/a.log'], '_cacache/tax 2025.pdf'],
      pnpm: [['v10/files/a1/x', 'v10/index/a1/x', 'v10/projects/x'], 'photos/a.jpg'],
      yarn: [['v6/.tmp/x', `v6/npm-left-pad-1.3.0-${hex(40)}-integrity/node_modules/left-pad/index.js`, 'v6/.yarn-tarball.tgz'], 'v6/thesis.docx'],
      pip: [['http-v2/a/b/x', 'wheels/a1/b2/x.whl', 'selfcheck/x'], 'wheels/mine/x.whl'],
      uv: [['archive-v0/x/a', 'wheels-v5/pypi/a', 'CACHEDIR.TAG', '.gitignore', 'sdists-v9/.git'], 'offline maps/alps.txt'],
      go: [[`a1/${hex(64)}-d`, 'README', 'trim.txt'], 'a1/letter.txt'],
    }
    for (const [id, [own, mine]] of Object.entries(its)) {
      const cache = CACHES.find((x) => x.id === id)!
      const dir = folder(`own-${id}`)
      for (const f of own) put(dir, f, 'x')
      const before = await stranger(cache, [dir])
      put(dir, mine, 'mine')
      const after = await stranger(cache, [dir])
      same(`${id}: what it made itself is its own, a thing of the person’s in it is seen`, [before, after?.name], [null, id === 'npm' || id === 'yarn' || id === 'go' ? path.basename(mine) : mine.split('/').at(-2)])
    }
    const by = (id: string) => CACHES.find((x) => x.id === id)!
    const at = win ? 'C:\\Users\\x' : '/home/x'
    same('the folders in what the programs answer', [
      foldersSaid(by('nuget'), `http-cache: ${path.join(at, 'v3-cache')}\nglobal-packages: ${path.join(at, 'my packages')}\n`), foldersSaid(by('conda'), `pkgs_dirs:\n  - ${path.join(at, 'mini', 'pkgs')}\n`), foldersSaid(by('yarn'), `${path.join(at, 'Yarn', 'v6')}\n`), foldersSaid(by('pip'), 'ERROR: unknown command\n'), foldersSaid(by('uv'), `${path.parse(at).root}\n`),
    ], [[path.join(at, 'v3-cache'), path.join(at, 'my packages')], [path.join(at, 'mini', 'pkgs')], [path.join(at, 'Yarn')], [], []])
    {
      // The person's settings file names a folder nothing in the environment knows of.
      const real = folder('real-uv')
      put(real, 'archive-v0/x/wheel.bin', 2 * MB)
      const mine = put(real, 'letter.txt', 'mine\n')
      const ran: string[] = []
      const run: RunProgram = async (command) => {
        ran.push(command.join(' '))
        if (command[2] === 'dir') return { ok: true, out: `${real}\n` }
        fs.rmSync(real, { recursive: true, force: true })
        return { ok: true, out: '' }
      }
      const y = await page('asked', () => undefined, { run, caches: [by('uv')] })
      const no = await y.map.clean('uv')
      check('the folder the program really uses is looked at, not the usual one', !no.ok && fs.existsSync(mine) && no.words.includes('letter.txt') && !ran.includes('uv cache clean'), `${no.words} · ${ran.join(', ')}`)
      fs.rmSync(mine)
      const yes = await y.map.clean('uv')
      check('… and once nothing of theirs is in it, it is cleaned', yes.ok && ran.includes('uv cache clean'), yes.words)
      await y.end()
    }
    {
      const root = folder('promise')
      const clock: Clocked = { wall: Date.now(), up: 40 * DAY }
      const c1 = path.join(root, 'c')
      const { s, said } = engine(path.join(c1, 'data'), [{ root: c1, size: 100 * MB }], clock, {})
      const p = await s.place({ kind: 'big', name: 'wedding render', chatId: 'c1', taskId: 't1' })
      if (!p.ok) throw new Error(p.why)
      const film = put(p.dir, 'wedding.mp4', 60 * MB)
      await s.tick()
      put(c1, 'something else', 33 * MB)
      pass(clock, HOUR)
      await s.tick()
      check('what is kept as promised is named in the one line, with how to let it go', said.some((x) => /wedding-render.*60 MB.*3 more days, as promised.*open Settings, Memory and storage\./.test(x)), JSON.stringify(said))
      const bin = path.join(root, 'bin')
      fs.mkdirSync(bin)
      const map = new DiskMap({ dataDir: path.join(c1, 'data'), demo: false, storage: s, home: root, env: { PATH: '' }, folders: () => [], uses: () => [], busy: () => false, changed: () => undefined, toast: () => undefined, roots: [], caches: [], sizes: { big: MB, least: 1024 }, writer: async () => null, trash: async (x) => fs.renameSync(x, path.join(bin, path.basename(x))) })
      const line = map.line()
      check('… in the line of the window too', !!line && /“wedding-render” \(60 MB\) is kept for 3 more days/.test(lineWords(line)), line ? lineWords(line) : 'no line')
      const piece = (await map.view()).piles.find((x) => x.id === 'ours')?.pieces.find((x) => x.name === 'wedding-render')
      const r = piece && (await map.trash(piece.id))
      check('… and one press lets it go, into the bin', !!r?.ok && !fs.existsSync(film) && fs.readdirSync(bin).length === 1, r?.words)
      await map.dispose()
      await s.dispose()
    }
    same('a date from a clock that was a month behind keeps all of its time', [trueUntil({ used: 10, until: 13 }, [{ from: 12, to: 42 }]), trueUntil({ used: 50, until: 53 }, [{ from: 12, to: 42 }]), trueUntil({ used: 1, until: 4 }, [{ from: 12, to: 42 }])], [43, 53, 4])
    {
      const root = folder('begun')
      const clock: Clocked = { wall: Date.now(), up: 40 * DAY }
      const { s } = engine(path.join(root, 'c', 'data'), [{ root: path.join(root, 'c'), size: 900 * MB }], clock, {})
      const p = await s.project({ name: 'shop', home: path.join(root, 'c', 'Projects'), draft: true })
      const dir = p.ok ? p.dir : ''
      await s.tick()
      clock.wall += 40 * DAY
      await s.tick()
      check('an empty new project folder outlives a clock that jumps', !!dir && fs.existsSync(dir), dir)
      await s.dispose()
    }
    {
      const [data, away] = [folder('kept'), folder('kept-files')]
      const copies = new KeptCopies(data)
      const start = Date.now()
      let [wall, up] = [start, 9 * DAY]
      Object.assign(copies, { now: () => wall, up: () => up })
      copies.take('a', [put(away, 'letter.txt', 'the one before\n')])
      const keeper = copies.keeper()
      const [one] = await keeper.list()
      copies.tidy()
      wall += 400 * DAY
      copies.tidy()
      const dropped = await keeper.drop(one.key)
      same('a kept copy outlives a clock that jumps by a year', [dropped, copies.view().length], [false, 1])
      wall = start + 61 * DAY
      up += 61 * DAY
      copies.tidy()
      same('… and goes when its days have really passed', copies.view().length, 0)
    }
  } finally {
    sweepUp()
  }
}

export async function time(c: Ctx): Promise<void> {
  const { check, same } = c
  let n = 0
  const idOf = (full: string): string | null => { try { return sha(fs.readFileSync(full)) } catch { return null } }
  const engineIn = (name: string): Engine => {
    const data = folder(`data-${name}`)
    return new Engine({ dir: path.join(data, 'undo'), data })
  }
  type Step = { names: string[]; act: () => void; command?: string; outside?: string[] }
  const request = async (e: Engine, chatId: string, root: string, steps: Step[]): Promise<string> => {
    const reqId = `r${++n}`
    rest(70)
    await e.open({ chatId, reqId, root, row: reqId, at: Date.now(), carry: false })
    const work: Work[] = []
    for (const { names, act, command, outside = [] } of steps) {
      rest(5)
      const start = Date.now()
      const all = [...names.map((x) => path.join(root, x)), ...outside]
      const from = all.map(idOf)
      act()
      const saw = { seen: all.map((at, i) => ({ path: at, from: from[i], to: idOf(at), sure: true })), gone: [], names: command ? all : [] }
      work.push(command ? { agent: 'Ana', kind: 'command', command, start, end: Date.now(), saw } : { agent: 'Ana', kind: 'edit', paths: all, start, end: Date.now(), saw })
    }
    await e.close({ chatId, work, others: [], shared: false, turnIds: [reqId] })
    return reqId
  }
  const text = (root: string, ...names: string[]): (string | null)[] => names.map((x) => { try { return fs.readFileSync(path.join(root, x), 'utf8').trim() } catch { return null } })
  /** A folder on a drive that can be pulled. A plain file in its place: nothing can be made there meanwhile. */
  const stick = (name: string) => {
    const drive = path.join(folder(name), 'drive')
    const root = path.join(drive, 'shop')
    put(root, 'a.txt', 'first\n')
    return {
      root,
      pull: () => { fs.renameSync(drive, `${drive}-pulled`); fs.writeFileSync(drive, '') },
      back: () => { fs.rmSync(drive); fs.renameSync(`${drive}-pulled`, drive) },
    }
  }
  const work = (root: string): Step[] => [{ names: ['a.txt', 'new.txt'], act: () => { put(root, 'a.txt', 'the new work\n'); put(root, 'new.txt', 'more of it\n') } }]
  const cutOff = (e: Engine, stop: string, act: () => void): string => {
    e.store.hook = (step) => { if (step === stop) throw new Error('ended') }
    try { act(); return 'went through' } catch (x) { return (x as Error).message } finally { e.store.hook = () => undefined }
  }
  const [WAS, IS] = [['first', null], ['the new work', 'more of it']]
  try {
    // The plain undo of one request, and bringing it back: the app ends in the middle, and the drive is away at the next start.
    for (const kind of ['undo', 'redo'] as const) {
      const e = engineIn('plain')
      const y = stick('plain')
      const id = await request(e, 'a', y.root, work(y.root))
      if (kind === 'redo') e.apply('a', id, ['a.txt', 'new.txt'], 'undo')
      const [goal, back] = kind === 'undo' ? [WAS, IS] : [IS, WAS]
      const ended = cutOff(e, 'written 0', () => e.apply('a', id, kind === 'undo' ? ['a.txt', 'new.txt'] : null, kind))
      y.pull()
      e.sweep()
      const meanwhile = e.finish()
      const no = e.apply('a', id, ['a.txt', 'new.txt'], 'undo')
      y.back()
      const did = e.finish()
      same(`plain ${kind}: ended in the middle, the drive away at the next start: it is finished when the drive is back`, [ended, meanwhile, no.ok, did?.files.length, text(y.root, 'a.txt', 'new.txt'), e.finish()], ['ended', null, false, 2, goal, null])
      const r = kind === 'undo' ? e.apply('a', id, null, 'redo') : e.apply('a', id, ['a.txt', 'new.txt'], 'undo')
      same('… and the other way still leads back, with every file', [r.ok, r.left, text(y.root, 'a.txt', 'new.txt')], [true, [], back])
    }
    for (const way of ['go', 'apply'] as const) {
      // Pulled out while it is put back.
      const e = engineIn('during')
      const y = stick('during')
      const id = await request(e, 'a', y.root, work(y.root))
      const first = e.line('a').moments[0].id
      let out = false
      e.store.hook = (step) => { if (step === 'written 0' && !out) { out = true; y.pull() } }
      const r = way === 'go' ? e.go('a', first, false) : e.apply('a', id, ['a.txt', 'new.txt'], 'undo')
      e.store.hook = () => undefined
      // Others go on meanwhile, and what they do costs nothing of it.
      const near = folder('near')
      put(near, 'x.txt', 'x\n')
      await request(e, 'b', near, [{ names: ['x.txt'], act: () => void put(near, 'x.txt', 'y\n') }])
      const other = e.go('b', e.line('b').moments[0].id, false)
      e.sweep()
      const shed = e.held().filter((h) => h.chatId === 'a').map((h) => e.shed(h.key).ok)
      y.back()
      e.finish()
      same(`${way}: the drive is pulled out meanwhile: said, other chats go on, and it is finished later`, [out, r.ok, /connect its drive/.test(r.error || ''), other.ok, shed.includes(true), text(y.root, 'a.txt', 'new.txt')], [true, false, true, true, false, WAS])
      const again = way === 'go' ? e.go('a', id, false) : e.apply('a', id, null, 'redo')
      same('… and forward again to all of the work', [again.ok, text(y.root, 'a.txt', 'new.txt')], [true, IS])
    }
    for (const end of ['wipe', 'forget', 'forget while away'] as const) {
      const e = engineIn('end')
      const y = stick('end')
      await request(e, 'a', y.root, work(y.root))
      cutOff(e, 'written 0', () => e.go('a', e.line('a').moments[0].id, false))
      y.pull()
      if (end === 'wipe') e.wipe()
      else if (end === 'forget') e.sweep()
      else e.forget('a')
      y.back()
      if (end === 'forget') e.forget('a')
      e.finish()
      const left = fs.readdirSync(y.root).filter((f) => f.startsWith('.~ensemble-'))
      const is = text(y.root, 'a.txt', 'new.txt')
      same(`${end} with one unfinished: the folder is whole, of one moment, and no copy and no record is left`, [is, left, e.store.sizes().size, e.line('a').moments.length], [WAS, [], 0, 0])
    }
    {
      // The drive goes while the team works: nothing was deleted.
      const e = engineIn('during-work')
      const y = stick('during-work')
      rest(70)
      await e.open({ chatId: 'a', reqId: 'w', root: y.root, row: 'w', at: Date.now(), carry: false })
      y.pull()
      await e.close({ chatId: 'a', work: [{ agent: 'Ana', kind: 'command', command: 'npm test', start: Date.now(), end: Date.now() }], others: [], shared: false, turnIds: ['w'] })
      y.back()
      const [r] = e.list('a')
      same('a drive that goes while the team works is not “everything was deleted”', [r?.files, /not there any more/.test(r?.why || '')], [0, true])
    }
    // A file that came from outside and is nowhere else now.
    for (const how of ['moved', 'two steps', 'renamed after', 'own temp'] as const) {
      const e = engineIn('fetched')
      const [root, inbox] = [folder('fetched'), folder('inbox')]
      put(root, 'site.txt', 'first\n')
      const letter = path.join(inbox, 'letter.txt')
      if (how !== 'own temp') old(put(inbox, 'letter.txt', 'the only one\n'), 5)
      const here = path.join(root, 'letter.txt')
      const copy: Step = { names: ['letter.txt'], command: `cp "${letter}" letter.txt`, act: () => fs.copyFileSync(letter, here) }
      const gone: Step = { names: [], outside: [letter], command: `rm "${letter}"`, act: () => fs.rmSync(letter) }
      const move: Step = { names: ['letter.txt'], command: `mv "${letter}" letter.txt`, act: () => fs.renameSync(letter, here) }
      const write: Step = { names: [], outside: [letter], act: () => fs.writeFileSync(letter, 'made by the team\n') }
      const steps = { moved: [move], 'two steps': [copy, gone], 'renamed after': [move], 'own temp': [write, copy, gone] }[how]
      await request(e, 'a', root, steps)
      const first = e.line('a').moments[0].id
      if (how === 'renamed after') await request(e, 'a', root, [{ names: ['letter.txt', 'post.txt'], command: 'mv letter.txt post.txt', act: () => fs.renameSync(here, path.join(root, 'post.txt')) }])
      const plan = e.plan('a', first).files.filter((f) => /letter|post/.test(f.path)).map((f) => f.stays)
      e.go('a', first, false)
      const stays = text(root, 'letter.txt', 'post.txt').some((x) => x !== null)
      if (how === 'own temp') same('what the team made itself outside and brought in is its own: it goes back', [plan, stays], [[undefined], false])
      else same(`fetched from outside (${how}): it stays, and the plan says it may be theirs`, [plan, stays], [['maybe'], true])
    }
  } finally {
    sweepUp()
  }
}
