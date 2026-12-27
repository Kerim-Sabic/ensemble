// What fills the drives, and the presses that follow from it: other programs' caches by their own command, the person's
// own files only one at a time and only when they said so. On folders made here; no real cache and no real bin is touched.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { minutesWords, winnable } from '../../src/shared/disk-map'
import { CACHES, dockerBytes, programAt, runProgram, type Cache, type RunProgram } from '../../src/main/storage/caches'
import { carryFile, recoverFile, type FileCarry } from '../../src/main/storage/carry'
import { DiskMap, unseenWords, type MapHost } from '../../src/main/storage/map'
import { windowsLister, type Ent } from '../../src/main/storage/lister'
import { walk, type Root } from '../../src/main/storage/walk'
import { folderIn, most, readRows } from '../../src/main/storage/writers'
import { DAY, engine, link, MB, put, unlink as unlinkOnly, type Clocked } from './storage10-kit'
import type { Ctx } from './ctx'

const win = process.platform === 'win32'
const yard = (name: string): string => {
  const dir = path.join(os.tmpdir(), `ensemble-storage10-${name}`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  return fs.realpathSync.native(dir)
}
const old = (at: string, days: number): string => {
  const t = new Date(Date.now() - days * DAY)
  fs.utimesSync(at, t, t)
  return at
}
/** A large file, by the measure of these checks. */
const BIG = MB
const long = (dir: string, rel: string, bytes: number, days = 90, fill = 7): string => {
  const at = put(dir, rel, bytes)
  fs.writeFileSync(at, Buffer.alloc(bytes, fill))
  return old(at, days)
}

interface Yard { root: string; home: string; c: string; d: string; data: string; clock: Clocked; map: DiskMap; host: MapHost; said: string[]; binned: string[]; ran: string[][]; s: ReturnType<typeof engine>['s']; end(): Promise<void> }
async function make(name: string, over: Partial<MapHost> = {}, sizes = { c: 900 * MB, d: 900 * MB }): Promise<Yard> {
  const root = yard(name)
  const c = path.join(root, 'c')
  const d = path.join(root, 'd')
  const home = path.join(c, 'home')
  const data = path.join(c, 'data')
  for (const x of [home, data, d]) fs.mkdirSync(x, { recursive: true })
  const clock: Clocked = { wall: Date.now(), up: 40 * DAY }
  const { s, said } = engine(data, [{ root: c, size: sizes.c }, { root: d, size: sizes.d }], clock, { home })
  const binned: string[] = []
  const ran: string[][] = []
  const tool = path.join(home, 'tool-cache')
  const roots: Root[] = [{ id: 'ours', dir: data, how: 'sum' }, { id: 'cache:tool', dir: tool, how: 'sum' }, { id: 'home', dir: home, how: 'sort' }, { id: 'drive', dir: d, how: 'sort' }]
  const run: RunProgram = async (command) => {
    ran.push([...command])
    fs.rmSync(path.join(tool, 'files'), { recursive: true, force: true })
    return { ok: true, out: '' }
  }
  const caches: Cache[] = [{ id: 'tool', title: 'Downloads tool keeps', dirs: () => [tool], command: ['tool', 'cache', 'clean'], removes: 'all of it', cost: 'Comes back by itself.', doc: 'https://example.invalid', waits: true }]
  const host: MapHost = {
    dataDir: data, demo: false, storage: s, home, env: { PATH: '' }, folders: () => [], uses: () => [], busy: () => false, changed: () => undefined, toast: (_l, t) => void said.push(t), roots, caches, run, sizes: { big: BIG, least: 16 * 1024 }, writer: async () => null,
    trash: async (at) => {
      binned.push(at)
      fs.renameSync(at, path.join(root, `bin-${binned.length}`))
    },
    ...over,
  }
  const map = new DiskMap(host)
  return { root, home, c, d, data, clock, map, host, said, binned, ran, s, end: async () => {
    await map.dispose()
    await s.dispose()
  } }
}

export async function explains(c: Ctx): Promise<void> {
  const { check, same } = c
  same('how long, in words', [20_000, 4 * 60_000, 100 * 60_000].map(minutesWords), ['about a minute', 'about 4 minutes', 'about 2 hours'])
  const y = await make('explain', { usual: (p, cmd) => (p.endsWith('shop') && cmd === 'npm ci' ? 4 * 60_000 : null) })
  try {
    put(y.home, 'tool-cache/files/a.bin', 60 * MB)
    for (const p of ['shop', 'bakery']) {
      put(y.home, `work/${p}/package.json`, '{}')
      put(y.home, `work/${p}/node_modules/x/a.bin`, 30 * MB)
      put(y.home, `work/${p}/dist/a.js`, 2 * MB)
      put(y.home, `work/${p}/src/a.ts`, 'x')
    }
    old(path.join(y.home, 'work/bakery/node_modules/x/a.bin'), 60)
    put(y.home, 'notes/dist/letter.txt', 9000)
    const outside = path.join(y.root, 'outside')
    put(outside, 'secret.bin', 70 * MB)
    link(outside, path.join(y.home, 'link'))
    long(y.home, 'Videos/film.mov', 4 * MB)
    fs.mkdirSync(path.join(y.home, 'Downloads'))
    long(y.home, 'Downloads/film (1).mov', 4 * MB, 80)
    long(y.home, 'Downloads/other.mov', 4 * MB, 70, 9)
    long(y.home, 'Downloads/paint-setup.exe', 4 * MB, 70)
    long(y.home, 'Backups/pc.vhdx', 4 * MB, 90, 3)
    long(y.home, 'AppData/Local/Game/world.pak', 4 * MB, 90, 4)
    let onlineAt = ''
    if (win) {
      onlineAt = put(y.home, 'Cloud/holiday.mov', '')
      execFileSync('fsutil', ['sparse', 'setflag', onlineAt], { windowsHide: true })
      fs.truncateSync(onlineAt, 500 * MB)
    }
    const parts: [number, number][] = []
    const f = await walk(y.host.roots!, { skip: new Set(), big: BIG, rest: async () => true, progress: (x) => void parts.push([Object.keys(x.sums).length, x.made.length + x.big.length]) })
    check('caches are counted first, so there is an answer in seconds', parts.find((x) => x[0] === 2)?.[1] === 0, JSON.stringify(parts))
    same('packages and builds are told by the tool beside them, not by a folder’s name alone', f.made.map((m) => `${path.basename(m.project)}/${m.name}`).sort(), ['bakery/dist', 'bakery/node_modules', 'shop/dist', 'shop/node_modules'])
    check('no link is entered', !JSON.stringify(f).includes('secret') && f.sums['cache:tool'].bytes === 60 * MB)
    if (win) check('a file that is only online counts as nothing on this drive, and is not opened', f.online.files === 1 && !f.big.some((b) => b.at === onlineAt) && fs.lstatSync(onlineAt).blocks === 0, JSON.stringify(f.online))
    same('the same film twice is found, and one that is only as long is not', f.same.map((g) => g.map((x) => path.basename(x)).sort()), [['film (1).mov', 'film.mov']])

    if (win) {
      const l = await windowsLister()
      const g = await walk(y.host.roots!, { skip: new Set(), big: BIG, rest: async () => true, progress: () => undefined, lister: l! })
      l!.end()
      const near = (a: number, b: number): boolean => Math.abs(a - b) <= 64 * 1024
      check('Windows’ own listing finds the same, link and online files included', !!l && JSON.stringify([g.big, g.installers, g.same, g.online, g.made.map((m) => m.name)]) === JSON.stringify([f.big, f.installers, f.same, f.online, f.made.map((m) => m.name)]) && g.seen === f.seen && near(g.sums['cache:tool'].bytes, f.sums['cache:tool'].bytes) && g.areas.every((a, i) => near(a.bytes, f.areas[i].bytes)), JSON.stringify([[g.big, f.big], [g.same, f.same], [g.online, f.online], [g.made.map((m) => m.name), f.made.map((m) => m.name)], g.seen, f.seen, g.sums, f.sums, g.areas.map((a) => a.bytes), f.areas.map((a) => a.bytes)]))
      const cut = (await windowsLister())!
      const half = cut.list([y.home, path.join(y.home, 'Videos')])
      cut.end()
      check('a helper that is ended in the middle is no harm', (await half)[1].length === 1 && (await cut.list([path.join(y.home, 'Videos')]))[0].length === 1)
    }

    // Many small folders, deep down, and a film near the top of the other drive.
    const deep = new Map<string, Ent[]>()
    const dir = (name: string): Ent => ({ name, dir: true, size: 0, changed: 0 })
    const top = path.join(y.root, 'invented')
    for (let i = 0, at = path.join(top, 'a'); i < 60; i++, at = path.join(at, 'x')) deep.set(at, [dir('x'), ...Array.from({ length: 40 }, (_, n) => dir(`s${n}`))])
    deep.set(top, [dir('a')])
    deep.set(path.join(top, 'other'), [dir('Videos')])
    deep.set(path.join(top, 'other', 'Videos'), [dir('2025')])
    const film = long(path.join(top, 'other', 'Videos'), '2025/long.mov', 2 * MB)
    deep.set(path.dirname(film), [{ name: 'long.mov', dir: false, size: 2 * MB, changed: 1 }])
    let when = 0
    const wide = await walk([{ id: 'home', dir: top, how: 'sort' }, { id: 'drive', dir: path.join(top, 'other'), how: 'sort' }], { skip: new Set(), big: BIG, rest: async () => true, progress: (x) => void (when ||= x.big.length ? x.seen : 0), lister: { list: async (dirs) => dirs.map((d) => deep.get(d) ?? []), end: () => undefined } })
    check('large things near the top of any drive are found before the many small folders below', wide.seen > 2000 && when > 0 && when < 400, `${when} of ${wide.seen}`)

    // Windows does not even say how large its page file is.
    const real = fs.lstatSync
    const shut = long(top, 'pagefile.sys', 2 * MB)
    const list = new Map([[top, [{ name: 'pagefile.sys', dir: false, size: 2 * MB, changed: 1 }, dir('other')]], ...[...deep].filter(([k]) => k !== top)])
    fs.lstatSync = ((p: string, o: never) => {
      if (p === shut) throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
      return real(p, o)
    }) as typeof fs.lstatSync
    const past = await walk([{ id: 'drive', dir: top, how: 'sort' }], { skip: new Set(), big: BIG, rest: async () => true, progress: () => undefined, lister: { list: async (dirs) => dirs.map((d) => list.get(d) ?? []), end: () => undefined } }).finally(() => { fs.lstatSync = real })
    same('a file the system keeps to itself does not end the look', past.big.map((b) => path.basename(b.at)), ['long.mov'])
    let looks = 0
    const halted = new DiskMap({ ...y.host, dataDir: path.join(y.root, 'broken'), changed: () => void looks++ })
    ;(halted as unknown as { walkIt: () => Promise<null> }).walkIt = async () => null
    await halted.look()
    const once = looks
    for (let i = 0; i < 3; i++) await halted.view()
    check('a look that broke off is not begun again by every glance at the page', once > 0 && looks === once && !halted.looking, `${once} ${looks}`)
    await halted.view(true)
    check('but by a press on Look again', looks > once)
    await halted.dispose()

    let shown = 0
    const demo = new DiskMap({ ...y.host, demo: true, roots: undefined, caches: undefined, run: undefined, writer: undefined, changed: () => void shown++ })
    await demo.look()
    check('the demo shows an invented computer and never looks at a real folder', !demo.looking && shown === 0 && (await demo.view(true)).piles.some((x) => x.title === 'Downloads npm keeps') && fs.existsSync(path.join(y.data, 'disk-map.json')) === false)
    await demo.dispose()

    await y.map.look()
    const v = await y.map.view()
    const p = (id: string) => v.piles.find((x) => x.id === id)
    same('what a press can win comes first, then what is the person’s, then the rest', v.piles.map((x) => x.cls), [...v.piles.map((x) => x.cls)].sort((a, b) => ['again', 'yours', 'ours', 'rest'].indexOf(a) - ['again', 'yours', 'ours', 'rest'].indexOf(b)))
    same('one press wins the cache', [winnable(v), p('cache:tool')?.clean?.command], [60 * MB, 'tool cache clean'])
    same('packages in words, with the time only where it was measured', [p('packages')?.title, p('packages')?.cost], ['Installed packages of 2 projects', 'Can be made again with one install in each project. For 1 project that takes about 4 minutes. 30 MB of it was not touched for a month.'])
    check('they are shown, not offered: nothing in a project is deleted here', p('packages')!.pieces.every((x) => !x.offer))
    same('large files of the person’s: no disk image, no program’s own, nothing online', p('big')?.pieces.map((x) => x.name).sort(), ['film (1).mov', 'film.mov', 'other.mov'])
    same('the newer of two twins says where the other is', p('big')?.pieces.filter((x) => x.twin).map((x) => [x.name, path.basename(x.twin!)]), [['film (1).mov', 'film.mov']])
    same('installers are a pile of their own', p('installers')?.title, '1 installer from earlier')
    const again = new DiskMap(y.host)
    check('the answer is there at once after a restart', (await again.view()).piles.length === v.piles.length)
    await again.dispose()
    fs.writeFileSync(path.join(y.data, 'disk-map.json'), '{"v":1,"at":"x","found":7,"always":["rm -rf"],"waiting":{}}')
    fs.rmSync(path.join(y.data, 'disk-map.json.bak'), { force: true })
    const broken = new DiskMap({ ...y.host, busy: () => true })
    same('a damaged note of it is no harm', [(await broken.view()).piles.length, (await broken.view()).lookedAt], [0, null])
    await broken.dispose()
  } finally {
    await y.end()
  }

  // ───── who writes right now ─────
  const a = readRows('4\tSystem\t10\t\n12\tnode.exe\t1000\tnode build.mjs --basetemp "C:\\Shop One\\tmp" --token sk-secret\nnonsense\n13\tcode.exe\t5\tcode')
  const b = readRows(`4\tSystem\t99999999999\t\n12\tnode.exe\t${1000 + 500 * MB}\tnode build.mjs --basetemp "C:\\Shop One\\tmp" --token sk-secret\n13\tcode.exe\t${20 * MB}\tcode\n14\tnew.exe\t${30 * MB}\tnew`)
  same('the program that writes most, and the folder its command names', most(a, b, 60), { name: 'node', perMinute: 500 * MB, folder: win ? 'C:\\Shop One\\tmp' : undefined })
  same('a little writing is nobody’s fault', most(a, a, 60), null)
  if (win) same('only a folder is taken from a command line, never anything else of it', ['x --out=D:\\a\\b --key abc', 'ffmpeg -i C:\\in\\a.mp4 D:\\out\\b.mp4', 'x --password hunter2', '"C:\\p q\\x.exe" C:\\work\\run.mjs', 'x --token C:x'].map(folderIn), ['D:\\a\\b', 'D:\\out', undefined, undefined, undefined])
}

export async function presses(c: Ctx): Promise<void> {
  const { check, same } = c
  check('every kind has its maker’s page, a fixed command and says what goes', CACHES.every((x) => /^https:\/\//.test(x.doc) && x.command.every((w) => /^[a-z0-9-]+$/.test(w)) && x.removes && x.cost) && new Set(CACHES.map((x) => x.id)).size === CACHES.length)
  same('Docker’s own figure', [dockerBytes('{"Type":"Images","Size":"9GB"}\n{"Type":"Build Cache","Size":"12.5GB","Reclaimable":"8.2GB (60%)"}'), dockerBytes('error')], [8.2e9, null])

  // ───── running a program ─────
  const tools = yard('tools')
  const ext = win ? '.cmd' : ''
  const script = (name: string, body: string): void => fs.writeFileSync(path.join(tools, name + ext), win ? `@echo off\r\n${body}\r\n` : `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  script('says', win ? 'echo %CD%^|%*' : 'echo "$PWD|$*"')
  script('fails', win ? 'echo npm warn x 1>&2\r\necho it is locked 1>&2\r\nexit /b 3' : 'echo "npm warn x" >&2; echo "it is locked" >&2; exit 3')
  script('hangs', win ? 'ping -n 30 127.0.0.1 >nul' : 'sleep 30')
  const work = path.join(tools, 'empty')
  fs.mkdirSync(work)
  fs.writeFileSync(path.join(work, 'only-here' + ext), 'x')
  const PATH = process.env.PATH
  process.env.PATH = `${tools}${path.delimiter}.${path.delimiter}${PATH}`
  try {
    same('a program runs with its fixed words, in a folder of the app’s own', (await runProgram(['says', 'cache', 'clean', '--force'], work, 20_000)).out.trim(), `${work}|cache clean --force`)
    same('one that fails says why, without the chatter', await runProgram(['fails'], work, 20_000).then((r) => [r.ok, r.why]), [false, 'it is locked'])
    const t = performance.now()
    const r = await runProgram(['hangs'], work, 600)
    const quit = new AbortController()
    const t1 = performance.now()
    const running = runProgram(['hangs'], work, 60_000, quit.signal)
    setTimeout(() => quit.abort(), 300)
    check('closing the app ends one that runs', !(await running).ok && performance.now() - t1 < 15_000)
    check('one that hangs is ended', !r.ok && /did not finish and was stopped/.test(r.why!) && performance.now() - t < 15_000, JSON.stringify(r))
    same('one in the working folder is not taken for the program', [programAt('only-here', { PATH: '.' }), (await runProgram(['not-there-at-all'], work, 1000)).why], [null, 'not-there-at-all is not on this computer.'])
  } finally {
    process.env.PATH = PATH
  }

  let busy = false
  const y = await make('presses', { busy: () => busy })
  try {
    put(y.home, 'tool-cache/files/a.bin', 60 * MB)
    put(y.home, 'tool-cache/keep.txt', 'x')
    await y.map.look()
    busy = true
    const wait = await y.map.clean('tool')
    check('while agents work it waits: an install may need these files', wait.ok && /as soon as nobody works/.test(wait.words) && !y.ran.length && !!(await y.map.view()).piles[0].clean?.waits)
    await y.map.tick(false)
    check('and keeps waiting', !y.ran.length)
    busy = false
    await y.map.tick(false)
    same('then it runs once, and says what the drive shows', [y.ran, y.said], [[['tool', 'cache', 'clean']], ['Downloads tool keeps: Freed 60 MB.']])
    check('it is written down', y.s.view().did[0]?.bytes === 60 * MB && /own command/.test(y.s.view().did[0].words))
    await y.map.tick(false)
    same('and does not run again by itself', y.ran.length, 1)
    same('nothing left to win is said as it is', await y.map.clean('tool'), { ok: true, words: 'There was nothing it could let go.' })
    same('a name that is not a kind does nothing', [(await y.map.clean('tool; rm -rf /')).ok, y.ran.length], [false, 2])

    // Allowed for good.
    let now = Date.now()
    y.map.now = () => now
    y.map.always('tool', true)
    y.map.always('nonsense', true)
    ;(y.map as unknown as { kept: { found: { sums: Record<string, object> }; always: string[] } }).kept.found.sums['cache:tool'] = { bytes: 600 * MB, files: 1 }
    now += 2 * DAY
    await y.map.tick(false)
    same('an allowed kind waits for its week', y.ran.length, 2)
    now += 6 * DAY
    await y.map.tick(false)
    same('and goes by itself after it', y.ran.length, 3)
    same('the permission outlives a restart, and only for a kind there is', new DiskMap(y.host)['kept'].always, ['tool'])
    y.map.always('tool', false)
    ;(y.map as unknown as { kept: { found: { sums: Record<string, object> } } }).kept.found.sums['cache:tool'] = { bytes: 600 * MB, files: 1 }
    now += 30 * DAY
    await y.map.tick(true)
    same('taken back, it is over, on a full drive too', y.ran.length, 3)
  } finally {
    await y.end()
  }
  // Two kinds are allowed; work begins while the first is cleaned.
  let works = false
  const w = await make('presses3', { busy: () => works })
  try {
    const kinds = ['one', 'two'].map((id): Cache => ({ ...w.host.caches![0], id, dirs: () => [path.join(w.home, id)] }))
    const twoMap = new DiskMap({ ...w.host, caches: kinds, run: async (command) => ((works = true), void w.ran.push([...command]), { ok: true, out: '' }) })
    const kept = (twoMap as unknown as { kept: { waiting: string[] } }).kept
    kept.waiting = ['one', 'two']
    await twoMap.tick(false)
    same('when work begins in between, the next one waits', [w.ran.length, kept.waiting], [1, ['two']])
    await twoMap.dispose()
  } finally {
    await w.end()
  }
  // Something else fills the drive while it cleans; and a program that fails.
  const z = await make('presses2')
  try {
    put(z.home, 'tool-cache/files/a.bin', 60 * MB)
    await z.map.look()
    z.host.run = async () => {
      fs.renameSync(path.join(z.home, 'tool-cache/files/a.bin'), path.join(z.home, 'elsewhere.bin'))
      return { ok: true, out: '' }
    }
    same('nothing is called freed that the drive does not show', await z.map.clean('tool'), { ok: true, words: unseenWords(60 * MB) })
    same('and a Mac, which can keep it in a snapshot for a day, is not told that something else fills the drive', [unseenWords(60 * MB, false), unseenWords(60 * MB, true)], ['60 MB is gone, but the drive does not show more room: something else is filling it.', '60 MB is gone, but the drive does not show more room yet: a Time Machine snapshot can hold it for up to a day, or something else is filling it.'])
    check('nor written down', !z.s.view().did.length)
    z.host.run = async () => ({ ok: false, out: '', why: 'it is locked' })
    same('a program that fails is quoted', await z.map.clean('tool'), { ok: false, words: 'tool could not finish: it is locked' })
  } finally {
    await z.end()
  }
}

/** An attack on the part that touches the person's own files. */
export async function own(c: Ctx): Promise<void> {
  const { check, same } = c
  let uses: { dir: string; why: string }[] = []
  const y = await make('own', { uses: () => uses }, { c: 900 * MB, d: 900 * MB })
  try {
    const images = ['server.img', 'old.iso', 'pc.ova', 'phone.sparseimage', 'shop.ibd'].map((x) => long(y.home, `Things/${x}`, 3 * MB))
    long(y.home, 'Downloads/system.iso', 3 * MB)
    long(y.home, 'AppData/Local/Package Cache/runtime.msi', 3 * MB)
    const swapped = long(y.home, 'Videos/swapped.mov', 3 * MB)
    const film = long(y.home, 'Videos/film.mov', 3 * MB)
    const second = long(y.home, 'Videos/second.mov', 4 * MB)
    const third = long(y.home, 'Videos/third.mov', 5 * MB)
    const fourth = long(y.home, 'Videos/fourth.mov', 6 * MB)
    await y.map.look()
    const id = async (at: string): Promise<string> => (await y.map.view()).piles.flatMap((p) => p.pieces).find((x) => x.at === at)?.id ?? 'none'
    const offered = (await y.map.view()).piles.flatMap((p) => p.pieces).filter((x) => x.offer).map((x) => x.name)
    same('disk images and databases are not offered, nor what a program keeps; an image among the downloads is an installer', [images.filter((x) => offered.includes(path.basename(x))), offered.includes('runtime.msi'), offered.includes('system.iso')], [[], false, true])
    const swappedId = await id(swapped)
    const date = fs.statSync(swapped)
    fs.writeFileSync(swapped, Buffer.alloc(MB * 2, 1))
    fs.utimesSync(swapped, date.atime, date.mtime)
    check('another file under the same name and date stays', /changed since/.test((await y.map.trash(swappedId)).words) && fs.existsSync(swapped))
    same('an id that was never shown, or a path in its place, does nothing', [(await y.map.trash('none')).ok, (await y.map.trash(film)).ok, (await y.map.moveTo(film, y.d)).ok, y.binned.length], [false, false, false, 0])
    for (const again of [1, 2, 3]) await y.map.tick(!!again)
    same('nothing of the person’s ever goes by itself, on a full drive neither', [film, second, third, fourth].map((x) => fs.existsSync(x)), [true, true, true, true])

    fs.appendFileSync(film, 'more')
    check('a file that changed since it was shown stays', /changed since the last look/.test((await y.map.trash(await id(film))).words) && fs.existsSync(film))
    uses = [{ dir: path.join(y.home, 'Videos/second.mov'), why: 'the chat “Film”' }]
    const keepId = [...(y.map as unknown as { pieces: Map<string, { at: string }> }).pieces].find(([, b]) => b.at === second)![0]
    const held = await y.map.trash(keepId)
    check('one that something works with stays', !held.ok && /in use by the chat/.test(held.words) && fs.existsSync(second), JSON.stringify(held))
    uses = []
    // The folder became a link to somebody else's between the look and the press.
    const thirdId = await id(third)
    fs.renameSync(path.join(y.home, 'Videos'), path.join(y.root, 'moved'))
    link(path.join(y.root, 'moved'), path.join(y.home, 'Videos'))
    check('one that now lies behind a link stays', /behind a link/.test((await y.map.trash(thirdId)).words) && /behind a link/.test((await y.map.moveTo(thirdId, y.d)).words) && !y.binned.length)
    unlinkOnly(path.join(y.home, 'Videos'))
    fs.renameSync(path.join(y.root, 'moved'), path.join(y.home, 'Videos'))
    const trash = y.host.trash
    y.host.trash = async () => { throw new Error('too large') }
    check('when the bin does not take it, it is where it was, and it is said', /left where it is/.test((await y.map.trash(await id(third))).words) && fs.existsSync(third))
    y.host.trash = async () => undefined
    check('a bin that only says yes is not believed', /still there/.test((await y.map.trash(await id(third))).words))
    y.host.trash = trash
    const gone = await y.map.trash(await id(third))
    check('one press puts one file into the bin, and says when the room is free', gone.ok && /^“third\.mov” is in the (recycle bin|Trash)\. The 5 MB are free once you empty it\.$/.test(gone.words) && y.binned.length === 1 && !fs.existsSync(third) && fs.existsSync(fourth), JSON.stringify(gone))
    same('it is off the list', await id(third), 'none')

    // ───── to another drive ─────
    same('a drive that was not offered is refused', (await y.map.moveTo(await id(fourth), y.root)).ok, false)
    const four = await id(fourth)
    const two = await Promise.all([y.map.moveTo(four, y.d), y.map.moveTo(four, y.d)])
    const at = path.join(y.d, `From ${win ? path.parse(fourth).root[0].toUpperCase() : 'this disk'}`, 'Videos', 'fourth.mov')
    same('moved once although pressed twice', [two.map((r) => r.ok), fs.existsSync(fourth), fs.statSync(at).size], [[true, false], false, 6 * MB])
    check('its date came along', Date.now() - fs.statSync(at).mtimeMs > 80 * DAY)
  } finally {
    await y.end()
  }

  // ───── moving one file, cut off or disturbed at every step ─────
  const root = yard('file')
  const [from, to] = [path.join(root, 'a'), path.join(root, 'b')]
  const fresh = (): string => {
    fs.rmSync(from, { recursive: true, force: true })
    fs.rmSync(to, { recursive: true, force: true })
    fs.mkdirSync(to, { recursive: true })
    return old(put(from, 'film.mov', 3 * MB), 10)
  }
  const target = path.join(to, 'film.mov')
  for (const step of ['copied', 'placed', 'aside', 'removing']) {
    const file = fresh()
    let j: FileCarry | null = null
    let seen: { j: FileCarry; copy: string } | null = null
    await carryFile(file, target, { journal: (x) => ((j = x), true), room: async () => 1e12, between: (s) => {
      if (s !== step) return
      const copy = path.join(root, `at-${step}`)
      fs.rmSync(copy, { recursive: true, force: true })
      for (const x of ['a', 'b']) fs.cpSync(path.join(root, x), path.join(copy, x), { recursive: true, preserveTimestamps: true })
      fs.cpSync(copy, path.join(root, 'saved', step), { recursive: true, preserveTimestamps: true })
      seen = { j: { ...j!, from: path.join(copy, 'a/film.mov'), to: path.join(copy, 'b/film.mov') }, copy }
    } })
    const { j: left, copy } = seen!
    const r = await recoverFile(left)
    const files = [...fs.readdirSync(path.join(copy, 'a')).map((x) => `a/${x}`), ...fs.readdirSync(path.join(copy, 'b')).map((x) => `b/${x}`)]
    if (['aside', 'removing'].includes(step)) {
      const gone = path.join(root, `gone-${step}`)
      fs.cpSync(path.join(root, 'saved', step), gone, { recursive: true, preserveTimestamps: true })
      const far = { ...left, from: path.join(gone, 'a/film.mov'), to: path.join(gone, 'not here/film.mov') }
      const back = await recoverFile(far)
      check(`cut off after “${step}” with the other drive away: the old one is back under its own name, and it is said`, fs.readdirSync(path.join(gone, 'a')).join() === 'film.mov' && /is not there now/.test(back.why || ''), JSON.stringify(back))
    }
    check(`cut off after “${step}”: exactly one whole file is left, under its own name`, r.done && files.length === 1 && files[0] === (step === 'removing' ? 'b/film.mov' : 'a/film.mov') && fs.statSync(path.join(copy, files[0])).size === 3 * MB, JSON.stringify([r, files]))
  }
  const go = (over: Partial<Parameters<typeof carryFile>[2]>, file = fresh()): ReturnType<typeof carryFile> => carryFile(file, target, { journal: () => true, room: async () => 1e12, ...over })
  const was = (): string => fs.readFileSync(path.join(from, 'film.mov')).length + ':' + fs.readdirSync(to).join()
  let r = await go({ between: (s, at) => void (s === 'copied' && fs.writeFileSync(at, 'broken')) })
  same('a copy that is not the same is thrown away', [r.ok, was()], [false, `${3 * MB}:`])
  r = await go({ between: (s, at) => void (s === 'aside' && fs.appendFileSync(at, 'late')) })
  same('something written at the last moment is kept', [r.ok, was()], [false, `${3 * MB + 4}:`])
  r = await go({ between: (s) => void (s === 'copied' && fs.writeFileSync(target, 'somebody else’s')) })
  same('a file that came to the new place meanwhile is not written over', [r.ok, fs.readFileSync(target, 'utf8'), fs.statSync(path.join(from, 'film.mov')).size], [false, 'somebody else’s', 3 * MB])
  r = await go({ room: async () => MB })
  same('without room nothing is begun', [r.ok, was()], [false, `${3 * MB}:`])
  r = await go({ journal: () => false })
  same('nor when the note of it cannot be saved', [r.ok, was()], [false, `${3 * MB}:`])
  const unlink = fs.promises.unlink
  fs.promises.unlink = async (p) => { if (/\.moved$/.test(String(p))) throw Object.assign(new Error('in use'), { code: 'EBUSY' }); return unlink(p) }
  const stuck = await go({}).finally(() => { fs.promises.unlink = unlink })
  same('when the old one cannot be taken away yet, no room is claimed', stuck, { ok: true, bytes: 0 })
  const twice = fresh()
  fs.linkSync(twice, path.join(from, 'second name.mov'))
  check('a file with a second name stays: moving it frees nothing', /second name/.test(JSON.stringify(await go({}, twice))))
  const bad: FileCarry = { step: 'removing', key: 'x/../../y', from: put(from, 'mine.txt', 'x'), to: target }
  await recoverFile(bad)
  check('a journal that names something else is not believed', fs.existsSync(path.join(from, 'mine.txt')))
}
