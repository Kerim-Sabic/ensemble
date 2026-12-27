// Storage that never fills up (src/main/storage/): the way from a tight drive to a job that goes on, and every way the
// clean-up or a move could lose something, tried on folders made here. The drives have an invented size.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { believe, type Believed } from '../../src/main/sure-time'
import { readDrives, readVolumes } from '../../src/main/storage/drives'
import { online, precious } from '../../src/main/storage/guard'
import { Reserve } from '../../src/main/storage/reserve'
import { readJson, Saver, saveIo, writeJson } from '../../src/main/util'
import { budgetOf, driveName, fillRate, goesFirst, homeIn, levelOf, nextLook, noRoomWords, tidyName, type Kept } from '../../src/shared/storage'
import type { Ctx } from './ctx'
import { DAY, engine, HOUR, link, MB, pass, picture, put, used, type Clocked, type Fake } from './storage10-kit'

const GB = 1024 ** 3
const yard = (name: string): string => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `ensemble-storage10-${name}-`)))
const clear = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
const QUIET = 4 * DAY
const start = (): Clocked => ({ wall: Date.now(), up: 5 * DAY })

/** A drive of 100 MB with a data folder and one finished folder of the desk, seen and quiet for longer than the three days it was promised. */
async function tight(root: string, name: string, o: { bytes?: number; size?: number; more?: (dir: string) => void; over?: Parameters<typeof engine>[3]; quiet?: number } = {}) {
  const drive = path.join(root, name)
  const drives: Fake[] = [{ root: drive, size: o.size ?? 100 * MB }]
  const clock = start()
  const data = path.join(drive, 'data')
  const e = engine(data, drives, clock, o.over)
  const p = await e.s.place({ kind: 'temporary', name: 'poster render', chatId: 'c1', taskId: 't1' })
  if (!p.ok) throw new Error(p.why)
  put(p.dir, 'frames/one.bin', o.bytes ?? 40 * MB)
  o.more?.(p.dir)
  await e.s.tick()
  pass(clock, o.quiet ?? QUIET)
  return { ...e, drive, drives, clock, data, dir: p.dir }
}

export async function room(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = yard('room')
  try {
    // ───── what is worked out ─────
    same('how tight a drive is follows its size', [levelOf(50 * GB, 1862 * GB), levelOf(15 * GB, 1862 * GB), levelOf(2 * GB, 1862 * GB), levelOf(15 * GB, 120 * GB), levelOf(50 * GB, 1862 * GB, 40 * GB)], ['ok', 'tight', 'full', 'ok', 'soon'])
    const every = (n: number, free: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ up: i * 60_000, free: free(i) }))
    same('a drive that fills by 1 GB a minute fills by 60 an hour, whatever one large file did', Math.round(fillRate(every(20, (i) => 100 * GB - i * GB - (i > 10 ? 30 * GB : 0)), 19 * 60_000) / GB), 60)
    same('one large file is not a trend, nor is too little to go by', [fillRate(every(20, (i) => (i > 10 ? 70 : 100) * GB), 19 * 60_000), fillRate(every(3, (i) => (9 - i) * GB), 120_000)], [0, 0])
    same('it looks again sooner the less time is left', [nextLook(100 * GB, 1000 * GB, 0), nextLook(4 * GB, 1000 * GB, 60 * GB)], [600_000, 30_000])
    same('names a tidy person would give', ['The FINAL poster render (v2) 2026', 'Šuma čaj', 'con', '...', 'temp', 'Landing page for the new shop please, with a test'].map((x) => tidyName(x)), ['poster-render', 'suma-caj', 'work', 'work', 'temp', 'landing-page-shop'])
    const homes = ['D:\\code\\shop-app-wt-t3', 'D:\\code\\Shop App', 'C:\\x\\cinema']
    same('a project that has a home is found under any spelling, and never a task’s copy of it', [homeIn('the shop app', homes), homeIn('app shop', homes), homeIn('shop', homes), homeIn('', homes)], ['D:\\code\\Shop App', 'D:\\code\\Shop App', null, null])
    const vol = (at: string, whole: string, o: Record<string, string> = {}): string => Object.entries({ 'Device Identifier': `${whole}s1`, 'Part of Whole': whole, 'Mount Point': at, 'File System Personality': 'APFS', Protocol: 'PCI-Express', 'Volume Read-Only': 'No', 'Device Location': 'Internal', 'Removable Media': 'Fixed', 'Solid State': 'Yes', ...o }).map(([k, v]) => `   ${`${k}:`.padEnd(27)}${v}`).join('\n')
    const mac = [vol('/', 'disk3', { 'Volume Read-Only': 'Yes (read-only mount flag set)' }), vol('/Volumes/Work', 'disk3'), vol('/Volumes/Second', 'disk5', { 'Solid State': 'No' }), vol('/Volumes/Second too', 'disk5'), vol('/Volumes/Stick', 'disk6', { 'Device Location': 'External' }), vol('/Volumes/Setup', 'disk7', { Protocol: 'Disk Image' }), vol('/System/Volumes/VM', 'disk8')].join('\n\n**********\n\n')
    same('a Mac: the system’s disk and a second one inside it, no volume that shares its room and nothing that can be pulled out', [readVolumes(mac), readVolumes('')], [[{ root: '/', ssd: true }, { root: '/Volumes/Second', ssd: false }], [{ root: '/', ssd: true }]])
    same('only what Windows lists as a real disk counts as a drive', readDrives('D|SSD\r\nC|SSD\r\nE|HDD\r\nnoise\r\n'), [{ root: 'D:\\', ssd: true }, { root: 'C:\\', ssd: true }, { root: 'E:\\', ssd: false }])
    check('the names on screen', driveName('c:\\x') === 'C:' && driveName('/Volumes/Big One/x') === '“Big One”' && noRoomWords('C:\\', 2 * GB, 4 * GB, 'the render') === 'Only 2.0 GB is free on C: and the render needs about 4.0 GB, so it was not made.')
    const file = (size: number, blocks: number) => ({ size, blocks, isFile: () => true })
    const kept = ['.git', 'a/.claude-main/x', '.codex', 'x/Login Data', '.env', 'data/shop.sqlite', 'vm/disk.vhdx', 'old.bak', '.ssh', 'User Data'].map((r) => r.split('/').some((_, i, l) => precious(l.slice(0, i + 1).join('/'), file(10, 1))))
    check('sign-ins, repositories, databases, disks and backups keep a folder', kept.every(Boolean), JSON.stringify(kept))
    check('ordinary work does not, nor do samples in installed packages', !['src/a.ts', 'poster.png', 'node_modules/x/test/key.pem', 'node_modules/y/a.db'].some((r) => precious(r, file(10, 1))) && !!precious('node_modules/x/.git', file(10, 1)))
    check('a file that is only online is told by its size without room, and keeps its folder', online({ size: 9e6, blocks: 0 }) && !online({ size: 100, blocks: 0 }) && !!precious('film.mp4', file(9e6, 0)))
    let b: Believed | undefined
    b = believe(b, 1000 * DAY, DAY)
    b = believe(b, 1400 * DAY, DAY + HOUR)
    const jumped = b.now - 1000 * DAY
    b = believe(b, 1400 * DAY + 25 * HOUR, 2 * DAY + 2 * HOUR)
    same('a clock set 400 days ahead moves the date by the hour that passed, and is believed after a day of use', [jumped, b.now - 1400 * DAY], [HOUR, 25 * HOUR])
    same('one set back is believed at once', believe(b, 900 * DAY, 2 * DAY + 3 * HOUR).now, 900 * DAY)
    const k = (key: string, again: Kept['again'], usedAt: number, until?: number): Kept => ({ key, at: '', bytes: 1, used: usedAt, again, until })
    same('what goes first: what makes itself again, then what costs, then what nobody has to keep any more', goesFirst([k('no', 'no', 1), k('due', 'no', 1, 5), k('safe', 'no', 1, 50), k('cost2', 'costly', 9), k('cost1', 'costly', 2), k('yes', 'yes', 99), k('costkept', 'costly', 1, 50)], 10).map((x) => x.key), ['yes', 'cost1', 'cost2', 'due'])
    same('the budget shrinks as the drive fills', [budgetOf(500 * GB, 10 * GB), budgetOf(30 * GB, 10 * GB)].map((x) => x / GB), [20, 10])

    // ───── the one path: tight, cleaned, the job goes on, one sentence ─────
    {
      const t = await tight(root, 'path')
      put(t.drive, 'others/film.bin', 45 * MB)
      const r = await t.s.room({ at: path.join(t.drive, 'new'), bytes: 30 * MB, what: 'the render' })
      check('a drive with 15 MB left takes a job of 30: the app’s own finished folder went first', r.ok && !fs.existsSync(t.dir) && !t.s.view().desk.length, JSON.stringify(r))
      same('and one sentence says so, with what the drive really shows', r.ok && r.said, `${driveName(t.drive)} was getting full, so Ensemble cleaned up 1 finished temporary folder of its own and freed 40 MB.`)
      check('nothing of anybody else was touched', used(path.join(t.drive, 'others')) === 45 * MB)
      const two = await t.s.room({ at: t.drive, bytes: 30 * MB, what: 'the second render' })
      check('while the first one writes, its room is not promised twice', !two.ok && /^Only \d+ MB is free on .* and the second render needs about 30 MB, so it was not made\.$/.test(two.why), JSON.stringify(two))
      if (r.ok) r.done()
      check('and once it gave its room back there is some', (await t.s.room({ at: t.drive, bytes: 30 * MB, what: 'x' })).ok)
      await t.s.dispose()
    }
    {
      const t = await tight(root, 'race')
      put(t.drive, 'others/film.bin', 50 * MB)
      const all = await Promise.all([1, 2, 3, 4].map((n) => t.s.room({ at: t.drive, bytes: 20 * MB, what: `job ${n}` })))
      same('four jobs at once and room for two: two go on, two are told', [all.filter((r) => r.ok).length, all.filter((r) => !r.ok).length], [2, 2])
      await t.s.dispose()
    }
    for (const [what, over] of [['its task is at work', { owner: () => 'working' as const }], ['somebody works in it', {}], ['it was quiet for only two of its three days', {}], ['its chat is open and it was quiet for two days', { owner: () => 'open' as const }]] as const) {
      const uses: { dir: string; why: string }[] = []
      const t = await tight(root, what.replace(/\W/g, ''), { over: { ...over, uses: () => uses }, quiet: what.includes('quiet') ? 2 * DAY : undefined })
      if (what.startsWith('somebody')) uses.push({ dir: path.join(t.dir, 'frames'), why: 'the chat “Poster”' })
      put(t.drive, 'others/film.bin', 50 * MB)
      const r = await t.s.room({ at: t.drive, bytes: 30 * MB, what: 'the render' })
      check(`it stays when ${what}, and the job is told`, !r.ok && fs.existsSync(path.join(t.dir, 'frames/one.bin')), JSON.stringify(r))
      await t.s.dispose()
    }
    for (const [what, more] of [
      ['a repository', (d: string) => void put(d, 'site/.git/HEAD', 'ref')], ['a sign-in', (d: string) => void put(d, 'home/.claude-x/.credentials.json', '{}')],
      ['a database', (d: string) => void put(d, 'shop.sqlite', 'x')], ['a browser profile', (d: string) => void put(d, 'p/User Data/Default/x', 'x')],
    ] as const) {
      const t = await tight(root, what.replace(/\W/g, ''), { more })
      put(t.drive, 'others/film.bin', 50 * MB)
      const was = picture(t.dir)
      const r = await t.s.room({ at: t.drive, bytes: 30 * MB, what: 'the render' })
      check(`a finished folder with ${what} in it stays whole, on a full drive too`, !r.ok && picture(t.dir) === was && /^it holds/.test(t.s.view().desk[0].why || ''), JSON.stringify([r, t.s.view().desk]))
      await t.s.dispose()
    }

    // ───── the other drive ─────
    {
      const [small, big, cloud] = ['small', 'big', 'cloud'].map((n) => path.join(root, 'drives', n))
      for (const d of [small, big, cloud]) fs.mkdirSync(d, { recursive: true })
      const drives: Fake[] = [{ root: small, size: 100 * MB }, { root: big, size: 1000 * MB }, { root: cloud, size: 9000 * MB, real: false }]
      put(small, 'others/film.bin', 90 * MB)
      const { s } = engine(path.join(small, 'data'), drives, start())
      const r = await s.room({ at: small, bytes: 40 * MB, what: 'the work copy of “Shop”', elsewhere: 'copies' })
      check('no room and nothing to clean: a work copy goes to the roomy drive, never to a cloud program’s', r.ok && !!r.moved && r.at === path.join(big, 'Ensemble', 'copies') && /is nearly full, so the work copy of “Shop” is on .* free\.$/.test(r.said || ''), JSON.stringify(r))
      const p = await s.place({ kind: 'big', name: 'The final film export v3', bytes: 200 * MB })
      check('so does something big, in a folder with a plain name of its own', p.ok && p.dir.startsWith(path.join(big, 'Ensemble', 'work')) && path.basename(p.dir) === 'film-export' && !fs.readdirSync(p.dir).length, JSON.stringify(p))
      const q = await s.place({ kind: 'big', name: 'too much', bytes: 5000 * MB })
      check('what fits nowhere is not begun, and it is said', !q.ok && /^Only .* needs about 4\.9 GB, so it was not made\.$/.test(q.why) && !fs.readdirSync(cloud).length, JSON.stringify(q))
      await s.dispose()
    }
    {
      const drive = path.join(root, 'tick')
      const clock = start()
      let size = 100 * MB
      const drives = [{ root: drive, get size() { return size } }]
      const { s, said } = engine(path.join(drive, 'data'), drives, clock)
      const heard: string[] = []
      s.onLevel((l) => heard.push(l))
      put(drive, 'others/a.bin', 40 * MB)
      await s.tick()
      check('with room there is a reserve for saves, and not a word', s.reserve.whole() && !said.length && s.level(drive) === 'ok', JSON.stringify(said))
      size = 44 * MB
      await s.tick()
      await s.tick()
      check('a drive that got tight is said once, not at every look', said.length === 1 && /has only \d MB left\..* Ensemble has nothing more of its own to clean up there\.$/.test(said[0]) && heard.join() === 'tight' && s.level(drive) === 'tight', JSON.stringify([said, heard]))
      await s.dispose()
    }

    {
      // Finished work copies come last, stop when there is enough, and are not looked through again and again.
      const drive = path.join(root, 'copies')
      const clock = start()
      const at = [1, 2, 3].map((n) => put(drive, `copy${n}/a.bin`, 10 * MB))
      let asked = 0
      const { s } = engine(path.join(drive, 'data'), [{ root: drive, size: 34 * MB }], clock, {
        copies: async (enough) => {
          asked++
          let n = 0
          for (const x of at) if (fs.existsSync(x) && !enough(n * 10 * MB)) n += (fs.rmSync(x), 1)
          return { removed: n, bytes: n * 10 * MB }
        },
      })
      const r = await s.room({ at: drive, bytes: 12 * MB, what: 'the render' })
      same('finished work copies go one by one until there is enough', [r.ok, r.ok && /cleaned up 1 finished work copy of its own and freed 10 MB\.$/.test(r.said || ''), at.map((x) => fs.existsSync(x))], [true, true, [false, true, true]])
      const big = async () => (await s.room({ at: drive, bytes: 900 * MB, what: 'x' })).ok
      const all = [await big(), await big(), await big()]
      check('and when nothing is left there it does not look again within the hour', !all.some(Boolean) && asked === 3, String(asked))
      pass(clock, 2 * HOUR)
      await big()
      same('after that it does', asked, 4)
      await s.dispose()
    }

    // ───── what other parts keep ─────
    {
      const drive = path.join(root, 'kept')
      const { s } = engine(path.join(drive, 'data'), [{ root: drive, size: 100 * MB }], start())
      const now = Date.now()
      const items: Kept[] = [
        { key: 'old', at: put(drive, 'jobs/old', 8 * MB), bytes: 8 * MB, used: 1, again: 'costly' }, { key: 'new', at: put(drive, 'jobs/new', 8 * MB), bytes: 8 * MB, used: 2, again: 'costly' },
        { key: 'only', at: put(drive, 'jobs/only', 4 * MB), bytes: 4 * MB, used: 0, again: 'no', until: now + DAY }, { key: 'busy', at: put(drive, 'jobs/busy', 2 * MB), bytes: 2 * MB, used: 0, again: 'yes' },
      ]
      const mine = s.keeper({
        id: 'jobs', what: 'output of commands', list: async () => items.filter((x) => fs.existsSync(x.at)),
        drop: async (key) => key !== 'busy' && (fs.rmSync(items.find((x) => x.key === key)!.at), true),
      })
      const r = await mine.ask(8 * MB, { again: 'costly' })
      same('over the shared budget the oldest that can be made again goes, and only that', [r.ok, ...items.map((x) => fs.existsSync(x.at))], [true, false, true, true, true])
      if (r.ok) r.done()
      const no = await mine.ask(60 * MB, { again: 'yes' })
      check('more than the budget holds is refused in one sentence, and what is nowhere else is still there', !no.ok && /so output of commands are not kept for now\.$/.test(no.why) && fs.existsSync(items[2].at), JSON.stringify(no))
      check('what is nowhere else may go over the budget while the drive has room', (await mine.ask(40 * MB, { again: 'no' })).ok)
      await s.dispose()
    }

    // ───── saves on a full drive ─────
    {
      const dir = path.join(root, 'reserve')
      fs.mkdirSync(dir)
      const r = new Reserve(dir, 256 * 1024)
      await r.make()
      const f = path.join(dir, 'chat.json')
      const [write, err, io] = [fs.writeSync, console.error, { ...saveIo }]
      const full = (): boolean => fs.existsSync(r.file)
      const no = (): never => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }) }
      const sync = fs.writeFileSync
      console.error = () => undefined
      try {
        saveIo.full = () => r.give()
        Object.assign(fs, { writeSync: (...a: Parameters<typeof write>) => (full() ? no() : write(...a)), writeFileSync: (...a: Parameters<typeof sync>) => (full() ? no() : sync(...a)) })
        same('a save on a full drive uses the reserve, and is whole', [writeJson(f, { said: 'hello' }), readJson(f, null), r.whole()], [true, { said: 'hello' }, false])
        Object.assign(fs, { writeSync: write, writeFileSync: sync })
        await r.make()
        saveIo.syncData = async (fh) => (full() ? no() : io.syncData(fh))
        const g = path.join(dir, 'long.json')
        const saver = new Saver(g, () => ({ rows: 3 }), 60_000)
        let landed = false
        saver.afterSave(() => { landed = true })
        saver.now()
        await c.until('the chat to be saved from the reserve', () => landed, 5000)
        same('so does a chat that is saved in the background, at once', readJson(g, null), { rows: 3 })
      } finally {
        Object.assign(fs, { writeSync: write, writeFileSync: sync })
        Object.assign(saveIo, io)
        console.error = err
      }
    }
  } finally {
    clear(root)
  }
}

export async function attack(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = yard('attack')
  try {
    const bundle = path.join(root, 'child.mjs')
    execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/storage10-child.ts'), '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--external', 'electron', '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
    const child = (name: string, order: object): Promise<string> => {
      const file = put(root, `orders/${name}.json`, JSON.stringify(order))
      return new Promise((done) => {
        let out = ''
        const k = spawn(process.execPath, [bundle, file], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        k.stdout.on('data', (d) => (out += d))
        k.stderr.on('data', (d) => (/Experimental|trace-warn/.test(String(d)) ? undefined : (out += d)))
        k.on('close', () => done(out.trim()))
      })
    }
    // ───── ended in the middle of a clean ─────
    for (const step of ['aside', 'deleting']) {
      const outside = path.join(root, `outside-${step}`)
      put(outside, 'keep.txt', 'mine')
      const t = await tight(root, `kill-${step}`, { bytes: 20 * MB, more: (d) => { link(outside, path.join(d, 'node_modules')); put(d, 'a/b/c.txt', 'x') } })
      put(t.drive, 'others/film.bin', 70 * MB)
      const was = picture(t.dir)
      await t.s.dispose()
      same(`the app ended while a folder was "${step}"`, await child(`clean-${step}`, { dataDir: t.data, drives: t.drives, clock: t.clock, act: 'clean', step, at: t.drive, bytes: 20 * MB }), 'killed')
      if (step === 'deleting') {
        // As if it had been ended a moment later: a part of it is gone already.
        const gone = path.join(t.data, 'work', fs.readdirSync(path.join(t.data, 'work')).find((x) => x.endsWith('.gone'))!)
        fs.rmSync(path.join(gone, 'poster-render', 'frames'), { recursive: true })
      }
      const again = engine(t.data, t.drives, t.clock)
      await again.s.recover()
      const left = fs.readdirSync(path.join(t.data, 'work')).filter((x) => x !== 'README.txt')
      if (step === 'aside') check('only moved: the next start puts it back, whole, and its hours start again', picture(t.dir) === was && left.length === 1 && !again.s.view().desk[0].step && !again.s.view().desk[0].aged, JSON.stringify([left, again.s.view().desk]))
      else check('being deleted: the next start finishes it, and nothing half deleted is left', !left.length && !again.s.view().desk.length, JSON.stringify([left, again.s.view().desk]))
      same('what a link in it led to is untouched', picture(outside), `keep.txt ${Buffer.from('mine').toString('base64')} 4`)
      await again.s.dispose()
    }
    // ───── ended in the middle of a move ─────
    await Promise.all(['copying', 'copied', 'placed', 'aside', 'removing'].map(async (step) => {
      const at = path.join(root, `move-${step}`)
      const drives: Fake[] = [{ root: path.join(at, 'one'), size: 100 * MB }, { root: path.join(at, 'two'), size: 100 * MB }]
      const from = path.join(at, 'one', 'Film')
      const to = path.join(at, 'two', 'Film')
      const outside = path.join(at, 'outside')
      put(outside, 'x', 'mine')
      fs.mkdirSync(path.join(at, 'two'), { recursive: true })
      for (let i = 0; i < 30; i++) put(from, `d${i % 4}/f${i}.bin`, 1000 * i)
      fs.mkdirSync(path.join(from, 'empty'))
      link(outside, path.join(from, 'led'))
      const was = picture(from)
      const clock = start()
      const dataDir = path.join(at, 'one', 'data')
      const said = await child(`move-${step}`, { dataDir, drives, clock, act: 'move', step, at: from, from, to })
      const { s } = engine(dataDir, drives, clock)
      await s.recover()
      const names = [...fs.readdirSync(path.join(at, 'one')), ...fs.readdirSync(path.join(at, 'two'))].filter((x) => x !== 'data').join()
      const whole = fs.existsSync(from) ? picture(from) === was : picture(to) === was
      check(`a move ended at "${step}": it is ${step === 'removing' ? 'at its new place' : 'where it was'}, whole, once, and nothing else is left`, said === 'killed' && whole && names === 'Film' && fs.existsSync(step === 'removing' ? to : from) && !s.view().moves.length && fs.existsSync(path.join(outside, 'x')), JSON.stringify([said, names, whole, s.view().moves]))
      await s.dispose()
    }))
    // ───── a move that must not happen ─────
    {
      const at = path.join(root, 'moves')
      const drives: Fake[] = [{ root: path.join(at, 'one'), size: 100 * MB }, { root: path.join(at, 'two'), size: 10 * MB }]
      const { s } = engine(path.join(at, 'one', 'data'), drives, start())
      const make = (name: string, bytes = 1000): { from: string; to: string } => {
        put(path.join(at, 'one', name), 'a.bin', bytes)
        fs.mkdirSync(path.join(at, 'two'), { recursive: true })
        return { from: path.join(at, 'one', name), to: path.join(at, 'two', name) }
      }
      const stays = async (what: string, m: { from: string; to: string }, why: RegExp, seen = true): Promise<void> => {
        const was = picture(m.from)
        const r = await s.move(m.from, m.to)
        const left = fs.readdirSync(path.join(at, 'two')).filter((x) => x.startsWith('.'))
        check(`a move ${what}: it stays, and it is said why`, !r.ok && why.test(r.why) && (!seen || picture(m.from) === was) && !left.length && !s.view().moves.length, JSON.stringify([r, left, s.view().moves]))
      }
      await stays('to a drive without room', make('large', 20 * MB), /not enough room/)
      const there = make('there')
      put(there.to, 'theirs.txt', 'x')
      await stays('onto something that is there', there, /something at the new place/)
      same('and that is untouched', fs.readdirSync(there.to), ['theirs.txt'])
      const repo = make('repo')
      put(repo.from, '.git/HEAD', 'x')
      await stays('of a repository', repo, /its own history/)
      const self = make('self')
      link(path.join(self.from), path.join(self.from, 'loop'))
      await stays('of a folder with a link to itself', self, /leads to another place in it/)
      const inside = make('inside')
      await stays('into itself', { from: inside.from, to: path.join(inside.from, 'x') }, /inside the old one/)
      for (const step of ['copied', 'placed', 'aside']) {
        const m = make(`late-${step}`)
        s.between = (x, place) => { if (x === step) put(step === 'aside' ? place : m.from, 'late.txt', 'written meanwhile') }
        await stays(`of a folder that is written to (${step})`, m, /changed meanwhile/, false)
        check('with what was written', fs.readFileSync(path.join(m.from, 'late.txt'), 'utf8') === 'written meanwhile' && !fs.existsSync(m.to))
      }
      const bad = make('bad')
      s.between = (x, place) => { if (x === 'copied') fs.writeFileSync(path.join(place, 'a.bin'), Buffer.alloc(1000, 8)) }
      await stays('whose copy came out different, with the same size', bad, /was not the same \(a\.bin\)/)
      s.between = undefined
      const [cp, copy] = [make('full'), fs.promises.copyFile]
      Object.assign(fs.promises, { copyFile: async () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }) } })
      await stays('that meets a full drive after all', cp, /not enough room/).finally(() => Object.assign(fs.promises, { copyFile: copy }))
      const ro = make('readonly')
      if (process.platform === 'win32') fs.writeFileSync(path.join(ro.from, 'a.bin:note'), 'hidden')
      fs.chmodSync(path.join(ro.from, 'a.bin'), 0o444)
      const r = await s.move(ro.from, ro.to)
      check('a read-only file with a hidden note goes with both', r.ok && !(fs.statSync(path.join(ro.to, 'a.bin')).mode & 0o200) && (process.platform !== 'win32' || fs.readFileSync(path.join(ro.to, 'a.bin:note'), 'utf8') === 'hidden') && !fs.existsSync(ro.from), JSON.stringify(r))
      if (process.platform === 'win32') {
        const m = make('open')
        const fd = fs.openSync(path.join(m.from, 'a.bin'), 'r')
        await stays('of a folder a program has open', m, /program has something in it open/).finally(() => fs.closeSync(fd))
      }
      await s.dispose()
    }
    // ───── a clean that must not happen ─────
    const asks = (t: { s: { room: (a: { at: string; bytes: number; what: string }) => Promise<{ ok: boolean }> }; drive: string }) => t.s.room({ at: t.drive, bytes: 30 * MB, what: 'the render' })
    const keeps = async (what: string, name: string, act: (t: Awaited<ReturnType<typeof tight>>) => void | Promise<void>, why?: RegExp): Promise<Awaited<ReturnType<typeof tight>>> => {
      const t = await tight(root, name)
      put(t.drive, 'others/film.bin', 50 * MB)
      await act(t)
      const r = await asks(t)
      const e = t.s.view().desk[0]
      check(`${what}: it stays`, !r.ok && fs.existsSync(path.join(t.dir, 'frames/one.bin')) && !e?.step && (!why || why.test(e?.why || '')), JSON.stringify([r, e]))
      return t
    }
    const list = [
      await keeps('changed after the last look', 'changed', (t) => void put(t.dir, 'new.txt', 'x'), /changed/),
      await keeps('changed in the very step it was moved', 'changed2', (t) => { t.s.between = (s, at) => { if (s === 'aside') put(path.join(at, 'poster-render'), 'new.txt', 'x') } }, /changed just now/),
      await keeps('something of somebody beside it', 'beside', (t) => void put(path.dirname(t.dir), 'mine.txt', 'x'), /something else beside it/),
      await keeps('a note that names another Ensemble', 'other', (t) => {
        const at = path.join(path.dirname(t.dir), 'about.json')
        fs.writeFileSync(at, JSON.stringify({ ...JSON.parse(fs.readFileSync(at, 'utf8')), owner: 'somebody' }))
      }, /does not say/),
      await keeps('the clock set a year ahead', 'ahead', (t) => { t.clock.up -= QUIET - 60_000; t.clock.wall += 365 * DAY }),
      await keeps('the clock set back', 'behind', (t) => { t.clock.up -= QUIET - 60_000; t.clock.wall -= 365 * DAY }),
    ]
    if (process.platform === 'win32') {
      let fd = -1
      const t = await keeps('a file in it held open', 'locked', (x) => { fd = fs.openSync(path.join(x.dir, 'frames/one.bin'), 'r') }, /open/)
      fs.closeSync(fd)
      check('and it goes once it is let go', (await asks(t)).ok && !fs.existsSync(t.dir))
      list.push(t)
    }
    for (const t of list) await t.s.dispose()
    {
      const user = path.join(root, 'borrows', 'app')
      fs.mkdirSync(user, { recursive: true })
      const t = await tight(root, 'needed', { over: { folders: () => [user] }, more: (d) => void put(d, 'node_modules/x/index.js', 'x') })
      link(path.join(t.dir, 'node_modules'), path.join(user, 'node_modules'))
      put(t.drive, 'others/film.bin', 50 * MB)
      const r = await asks(t)
      check('a project that borrows its packages keeps it', !r.ok && fs.existsSync(path.join(user, 'node_modules/x/index.js')) && /uses files in it/.test(t.s.view().desk[0].why || ''), JSON.stringify([r, t.s.view().desk]))
      await t.s.dispose()
    }
    {
      // A list that names somebody else's folder, in every form it could take.
      const drive = path.join(root, 'lies')
      const theirs = path.join(drive, 'theirs', '0123456789', 'photos')
      put(theirs, 'a.jpg', 40 * MB)
      const linked = path.join(drive, 'data', 'work', 'aaaaaaaaaa')
      fs.mkdirSync(path.dirname(linked), { recursive: true })
      link(path.dirname(theirs), linked)
      const clock = start()
      const e = (id: string, dir: string, step?: string) => ({ id, dir, name: path.basename(dir), kind: 'temporary', at: 1, days: 1, aged: 99 * DAY, mark: 'x', step })
      put(drive, 'data/storage.json', JSON.stringify({ v: 1, desk: [e('0123456789', theirs), e('0123456789', theirs, 'deleting'), e('aaaaaaaaaa', path.join(linked, 'photos')), e('x', drive), e('y', path.join(drive, 'data', 'work', '..', '..', 'theirs', '0123456789', 'photos'), 'aside')], moves: [{ step: 'copying', key: '../../x', from: theirs, to: theirs }], areas: [] }))
      put(drive, 'others/film.bin', 50 * MB)
      const { s } = engine(path.join(drive, 'data'), [{ root: drive, size: 100 * MB }], clock)
      await s.recover()
      const r = await s.room({ at: drive, bytes: 30 * MB, what: 'x' })
      check('a list or a journal that names any other folder is not believed, through a link or not', !r.ok && fs.statSync(path.join(theirs, 'a.jpg')).size === 40 * MB, JSON.stringify([r, s.view().desk]))
      await s.dispose()
    }
    {
      const t = await tight(root, 'lost')
      await t.s.dispose()
      for (const f of fs.readdirSync(t.data)) if (f.startsWith('storage.json')) fs.rmSync(path.join(t.data, f))
      const { s } = engine(t.data, t.drives, t.clock)
      await s.recover()
      same('with its list lost the app finds its folder again, and its days start from now', s.view().desk.map((x) => [x.dir, x.aged]), [[t.dir, 0]])
      const p = await s.place({ kind: 'temporary', name: 'x' })
      if (p.ok) fs.rmSync(path.dirname(p.dir), { recursive: true })
      await s.dispose()
      const s2 = engine(t.data, t.drives, t.clock).s
      await s2.recover()
      same('and forgets one that is not there any more', s2.view().desk.map((x) => x.dir), [t.dir])
      await s2.dispose()
    }
    {
      // The days on the desk, without a tight drive.
      const t = await tight(root, 'days', { quiet: DAY, size: 1000 * MB })
      await t.s.tick()
      const one = fs.existsSync(t.dir)
      pass(t.clock, 2 * DAY)
      await t.s.tick()
      check('with room it goes after its three days, not before', one && !fs.existsSync(t.dir))
      await t.s.dispose()
    }
    {
      // The system's temp folder: only what the app itself writes there, as it writes it.
      const drive = path.join(root, 'temps')
      const temp = path.join(drive, 'temp')
      const mine = [put(temp, 'ensemble-index-aB3dE6/index', 1000), put(temp, 'ensemble-start-aB3dE6/start.json', '{}')]
      const not = [put(temp, 'ensemble-index-aB3dE7/index.txt', 'x'), put(temp, 'ensemble-index-mine/index', 'x'), put(temp, 'ensemble-index-aB3dE8/index', 'x'), put(temp, 'ensemble-indexes/index', 'x'), put(temp, 'ensemble-start-aB3dE9/start.json', '{}')]
      put(temp, 'ensemble-index-aB3dE8/notes.txt', 'x')
      link(path.join(root, 'outside-aside'), path.join(temp, 'ensemble-start-aB3dE9/data'))
      const clock = start()
      const { s } = engine(path.join(drive, 'data'), [{ root: drive, size: 1000 * MB }], clock, { temp })
      await s.tick()
      pass(clock, DAY / 2)
      await s.tick()
      const half = mine.every((x) => fs.existsSync(x))
      pass(clock, DAY)
      await s.tick()
      check('the app’s own leftovers in the temp folder go after a day of use, and nothing that only looks like them', half && !mine.some((x) => fs.existsSync(x)) && not.every((x) => fs.existsSync(x)), JSON.stringify([half, mine.map((x) => fs.existsSync(x)), not.map((x) => fs.existsSync(x))]))
      await s.dispose()
    }
  } finally {
    clear(root)
  }
}

/** The same in the app itself: a task is handed out on a drive without room, by the scripted team. */
export async function inApp(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = yard('app')
  const { hub, dataDir } = await c.freshHub('storage10')
  try {
    const H = hub as unknown as { storageOf?: unknown; sessions: Map<string, { items: { kind: string; text: string }[] }>; assign(chat: unknown, from: unknown, a: object): string; tasksOf(id: string): { id: string; status: string; result?: string; worktree?: { path: string; state: string } }[] }
    const near = path.join(root, 'near')
    const far = path.join(root, 'far')
    fs.mkdirSync(far)
    const shop = path.join(near, 'shop')
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(?!CEILING)/.test(k)))
    const sh = (...a: string[]): string => execFileSync('git', ['-c', 'user.name=Check', '-c', 'user.email=check@localhost', ...a], { cwd: shop, windowsHide: true, encoding: 'utf8', stdio: 'pipe', env })
    put(shop, 'README.md', '# Shop\n')
    put(shop, 'media/film.bin', 20 * MB)
    sh('init', '-q', '-b', 'main')
    sh('config', 'core.autocrlf', 'false')
    sh('add', '-A')
    sh('commit', '-q', '-m', 'start')
    // The small drive: the project's, and the one the app keeps its desk on.
    let size = 0
    const nearUsed = (): number => used(near) + used(path.join(dataDir, 'work'))
    let farSize = 0
    await hub.storage.dispose()
    H.storageOf = undefined
    hub.storageWith = {
      reserveBytes: 1024,
      io: {
        space: async (at) => (path.resolve(at).startsWith(far) ? { free: Math.max(0, farSize - used(far)), size: farSize, id: 'far' } : { free: Math.max(0, size - nearUsed()), size, id: 'near' }),
        drives: async () => (farSize ? [{ root: far, ssd: true }] : []),
      },
    }
    const clock = start()
    size = nearUsed() + 500 * MB
    hub.storage.now = () => clock.wall
    hub.storage.up = () => clock.up
    const old = await hub.storage.place({ kind: 'temporary', name: 'old build', chatId: 'a chat that is gone' })
    if (!old.ok) throw new Error(old.why)
    put(old.dir, 'out.bin', 40 * MB)
    await hub.storage.tick()
    pass(clock, QUIET)
    size = nearUsed() + 12 * MB

    const lead = hub.accounts.accounts.find((a) => a.enabled && !a.spawned)!
    const member = hub.accounts.accounts.find((a) => a.id !== lead.id && a.enabled && !a.spawned)!
    const chat = hub.createChat({ cwd: shop })
    const task = (id: string) => H.tasksOf(chat.id).find((t) => t.id === id)!
    const notices = (): string[] => (H.sessions.get(`${chat.id}:${lead.id}`)?.items ?? []).flatMap((i) => (i.kind === 'notice' ? [i.text] : [])).filter((t) => /room|full|free/.test(t))
    const hand = async (title: string): Promise<string> => {
      const id = /Task (t\d+) is with/.exec(H.assign(chat, lead, { to: member.name, title, brief: `${title}, with three tiers.`, worktree: true }))![1]
      await c.until(`${id} to be finished`, () => ['done', 'failed'].includes(task(id).status), 60_000)
      return id
    }
    const t1 = task(await hand('Build the pricing page'))
    check('the task gets its own copy on a drive that had 12 MB for its 20, and is done', t1.status === 'done' && path.dirname(t1.worktree!.path) === near && fs.statSync(path.join(t1.worktree!.path, 'media/film.bin')).size === 20 * MB, JSON.stringify(t1.worktree))
    check('because the app’s own old folder went first', !fs.existsSync(old.dir))
    same('and the chat has one sentence about it', notices(), [`${driveName(near)} was getting full, so Ensemble cleaned up 1 finished temporary folder of its own and freed 40 MB.`])

    size = nearUsed() + 12 * MB
    farSize = 2000 * MB
    const t2 = task(await hand('Build the checkout page'))
    check('with nothing left to clean the next copy is on the other drive, and is done', t2.status === 'done' && t2.worktree!.path.startsWith(path.join(far, 'Ensemble', 'copies')) && /is nearly full, so the work copy of “Build the checkout page” is on /.test(notices()[1] || ''), JSON.stringify([t2.worktree, notices()]))
    size = nearUsed() + 500 * MB
    const merged = await hub.worktreeMerge(chat.id, t2.id)
    check('its work comes back into the project, and the copy goes', merged.ok && !fs.existsSync(t2.worktree!.path), JSON.stringify(merged))

    size = nearUsed() + 12 * MB
    farSize = 0
    const t3 = task(await hand('Build the contact page'))
    check('with no room anywhere the task is done in the project folder, and it is said why', t3.status === 'done' && !t3.worktree && /works in the project folder: Only \d+ MB is free on .* needs about 26 MB, so it was not made\.$/.test(notices()[2] || ''), JSON.stringify([t3.status, t3.worktree, notices()]))
  } finally {
    await hub.dispose()
    // The picture after the last task may still be looking through the project: git has the folder open for a moment.
    await c.until('the project folder is let go', () => { try { clear(root) } catch { /* not yet */ } return !fs.existsSync(root) }, 10_000)
  }
}
