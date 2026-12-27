// Ways to make the app lose a file of the person's: the storage page and the one line of time (10.0). Each case says what
// should be true. Throwaway folders only; no real cache, no real bin.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CACHES, type RunProgram } from '../../src/main/storage/caches'
import { DiskMap, type MapHost } from '../../src/main/storage/map'
import type { Root } from '../../src/main/storage/walk'
import { Engine } from '../../src/main/undo/engine'
import { outsideOf } from '../../src/main/undo/outside'
import type { Work } from '../../src/main/undo/record'
import { sha } from '../../src/main/undo/store'
import type { Ctx } from './ctx'
import { DAY, engine, HOUR, link, MB, pass, put, type Clocked } from './storage10-kit'

const win = process.platform === 'win32'
const rest = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const made: string[] = []
const folder = (name: string): string => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `ens-attack-${name}-`)))
  made.push(dir)
  return dir
}
const sweepUp = (): void => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })
}

// ───────────── the storage page ─────────────

interface Page { root: string; home: string; d: string; map: DiskMap; bin: string; end(): Promise<void> }
/** The page on a computer of two folders. `also`: what the app looks through besides, as the folders of its chats. */
async function page(name: string, fill: (y: { home: string; d: string }) => string[] | void, over: Partial<MapHost> = {}): Promise<Page> {
  const root = folder(name)
  const [c, d, bin] = ['c', 'd', 'bin'].map((x) => path.join(root, x))
  const [home, data] = [path.join(c, 'home'), path.join(c, 'data')]
  for (const x of [home, data, d, bin]) fs.mkdirSync(x, { recursive: true })
  const also = fill({ home, d }) || []
  const clock: Clocked = { wall: Date.now(), up: 40 * DAY }
  const { s } = engine(data, [{ root: c, size: 900 * MB }, { root: d, size: 900 * MB }], clock, { home })
  const roots: Root[] = [...[home, d, ...also].map((dir): Root => ({ id: 'home', dir, how: 'sort' }))]
  const map = new DiskMap({
    dataDir: data, demo: false, storage: s, home, env: { PATH: '' }, folders: () => also, uses: () => [], busy: () => false, changed: () => undefined, toast: () => undefined, roots, caches: [], sizes: { big: MB, least: 16 * 1024 }, writer: async () => null,
    trash: async (at) => fs.renameSync(at, path.join(bin, path.basename(at))), ...over,
  })
  await map.look()
  return { root, home, d, map, bin, end: async () => {
    await map.dispose()
    await s.dispose()
  } }
}
const old = (at: string, days: number): string => {
  const t = new Date(Date.now() - days * DAY)
  fs.utimesSync(at, t, t)
  return at
}
const pieces = async (p: Page, pile: string) => (await p.map.view()).piles.find((x) => x.id === pile)?.pieces || []

export async function storage(c: Ctx): Promise<void> {
  const { check, same } = c
  try {
    {
      // Two microphones of one recording: exported at the same length, each silent while the other one speaks.
      const voice = (at: number): Buffer => {
        const b = Buffer.alloc(6 * MB)
        b.write('RIFF')
        for (let i = 0; i < MB; i++) b[at + i] = 1 + (i % 200)
        return b
      }
      const y = await page('twins', ({ home }) => {
        fs.mkdirSync(path.join(home, 'Podcast'))
        old((fs.writeFileSync(path.join(home, 'Podcast', 'ana.wav'), voice(MB)), path.join(home, 'Podcast', 'ana.wav')), 40)
        old((fs.writeFileSync(path.join(home, 'Podcast', 'ben.wav'), voice(4 * MB)), path.join(home, 'Podcast', 'ben.wav')), 39)
      })
      same('twins: two recordings that differ are not called the same', (await pieces(y, 'big')).filter((x) => x.twin).map((x) => `${x.name} = ${path.basename(x.twin!)}`), [])
      await y.end()
    }
    {
      // Projects lie on D: and the home folder leads there; the chat was opened by the short way.
      const y = await page('one-file', ({ home, d }) => {
        old(put(d, 'Projects/wedding/film.mov', 3 * MB), 90)
        link(path.join(d, 'Projects'), path.join(home, 'Projects'))
        return [path.join(home, 'Projects', 'wedding')]
      })
      const list = await pieces(y, 'big')
      same('one file, two ways to it: it is listed once and is not its own twin', [list.length, list.filter((x) => x.twin).length], [1, 0])
      const real = list.find((x) => x.at.startsWith(y.d))
      if (list.length > 1 && real) {
        // What a person does who reads "looks the same as": one of them goes.
        const said = await y.map.trash(real.id)
        check('one file, two ways to it: after one of “the two” went, the other is there', list.some((x) => fs.existsSync(x.at)), said.words)
      }
      await y.end()
    }
    {
      const y = await page('gone-twin', ({ home }) => {
        old(put(home, 'Videos/film.mov', 3 * MB), 90)
        old(put(home, 'Downloads/film (1).mov', 3 * MB), 80)
      })
      // Tidied by hand in the Explorer; the page still has its look of today.
      fs.rmSync(path.join(y.home, 'Videos', 'film.mov'))
      const two = (await pieces(y, 'big')).find((x) => x.twin)
      const r = two && (await y.map.trash(two.id))
      check('the twin is gone by now: the last one is not taken as one of two', !r?.ok, `shown: looks the same as ${two?.twin}; then: ${r?.words}`)
      await y.end()
    }
    {
      const y = await page('installers', ({ home }) => {
        old(put(home, 'Pictures/home studio setup 2019.zip', 3 * MB), 400)
        old(put(home, 'Documents/Installation Biennale Fotos.zip', 3 * MB), 400)
        old(put(home, 'Downloads/paint-setup.exe', 3 * MB), 400)
      })
      same('installers: only programs are said to come from their maker again', (await pieces(y, 'installers')).map((x) => x.name), ['paint-setup.exe'])
      await y.end()
    }
    {
      // `uv cache clean` deletes the folder UV_CACHE_DIR names, with everything in it; so does Yarn 1 with YARN_CACHE_FOLDER.
      const root = folder('uv')
      const dir = path.join(root, 'cache')
      put(dir, 'archive-v0/x/wheel.bin', 2 * MB)
      const mine = put(dir, 'offline maps/alps.txt', 'mine\n')
      const run: RunProgram = async (command) => {
        if (command[0] === 'uv') fs.rmSync(dir, { recursive: true, force: true })
        return { ok: true, out: '' }
      }
      const y = await page('uv-page', () => undefined, { run, caches: CACHES.filter((x) => x.id === 'uv'), env: { PATH: '', UV_CACHE_DIR: dir } })
      const r = await y.map.clean('uv')
      check('a cache folder that holds something else as well is not given to a command that empties it', fs.existsSync(mine), r.words)
      await y.end()
    }
    {
      const root = folder('desk')
      const clock: Clocked = { wall: Date.now(), up: 40 * DAY }
      const { s } = engine(path.join(root, 'c', 'data'), [{ root: path.join(root, 'c'), size: 100 * MB }], clock, {})
      // As the tool new_folder does it; the agent is told "deleted by itself about 3 days after this work is over".
      const p = await s.place({ kind: 'big', name: 'wedding render', chatId: 'c1', taskId: 't1' })
      if (!p.ok) throw new Error(p.why)
      const film = put(p.dir, 'wedding.mp4', 60 * MB)
      await s.tick()
      put(path.join(root, 'c'), 'something else', 30 * MB)
      for (let h = 0; h < 5; h++) {
        pass(clock, HOUR / 2)
        await s.tick()
      }
      check(`a finished render stays the ${p.days} days its folder was promised for, also on a tight drive`, fs.existsSync(film), 'gone 2.5 hours after the task ended')
      await s.dispose()
    }
  } finally {
    sweepUp()
  }
}

// ───────────── the line of time ─────────────

export async function time(c: Ctx): Promise<void> {
  const { check, same } = c
  let n = 0
  const idOf = (full: string): string | null => { try { return sha(fs.readFileSync(full)) } catch { return null } }
  const engineIn = (name: string, cap?: number): Engine => {
    const data = folder(`data-${name}`)
    return new Engine({ dir: path.join(data, 'undo'), data, ...(cap ? { cap } : {}) })
  }
  /** One request whose only step is the team's own, seen as the app sees it. */
  const request = async (e: Engine, chatId: string, root: string, names: string[], act: () => void, command?: string): Promise<string> => {
    const reqId = `r${++n}`
    rest(70)
    await e.open({ chatId, reqId, root, row: reqId, at: Date.now(), carry: false })
    rest(5)
    const start = Date.now()
    const from = names.map((x) => idOf(path.join(root, x)))
    act()
    const saw = { seen: names.map((x, i) => ({ path: path.join(root, x), from: from[i], to: idOf(path.join(root, x)), sure: true })), gone: [], names: command ? names.map((x) => path.join(root, x)) : [] }
    const step: Work = command ? { agent: 'Ana', kind: 'command', command, start, end: Date.now(), saw } : { agent: 'Ana', kind: 'edit', paths: names, start, end: Date.now(), saw }
    await e.close({ chatId, work: [step], others: [], shared: false, turnIds: [reqId] })
    return reqId
  }
  const noise = (seed: number, bytes: number): Buffer => {
    const b = Buffer.alloc(bytes)
    for (let i = 0, x = seed; i < bytes; i++) b[i] = (x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 16
    return b
  }
  const there = (root: string, x: string): boolean => fs.existsSync(path.join(root, x))
  try {
    {
      // Gone back an hour ago to look at something: the newer work is only in the app's copies now.
      for (const cap of [undefined, 400_000]) {
        const e = engineIn('cap', cap)
        const [a, b] = [folder('cap-a'), folder('cap-b')]
        put(a, 'site.txt', 'first\n')
        put(b, 'other.txt', 'x\n')
        const late = await request(e, 'a', a, ['poster.bin'], () => fs.writeFileSync(path.join(a, 'poster.bin'), noise(1, 150_000)))
        e.go('a', e.line('a').moments[0].id, false)
        const back = !there(a, 'poster.bin')
        await request(e, 'b', b, ['film.bin'], () => fs.writeFileSync(path.join(b, 'film.bin'), noise(2, 350_000)))
        e.sweep()
        const r = e.go('a', late, false)
        same(`another chat’s large files do not cost what was gone back from today (${cap ? 'over' : 'under'} the limit)`, [back, r.ok, there(a, 'poster.bin')], [true, true, true])
      }
    }
    for (const wrong of [0, 30]) {
      const e = engineIn('clock')
      const root = folder('clock')
      put(root, 'site.txt', 'first\n')
      const late = await request(e, 'a', root, ['poster.txt'], () => void put(root, 'poster.txt', 'three days of work\n'))
      e.go('a', e.line('a').moments[0].id, false)
      // The computer starts with a clock that is wrong by a month, as it does until it has asked the network.
      const real = Date.now
      Date.now = () => real() + wrong * DAY
      try { e.sweep() } finally { Date.now = real }
      const r = e.go('a', late, false)
      same(`a clock that was wrong by ${wrong} days for one start does not cost the copies`, [r.ok, there(root, 'poster.txt')], [true, true])
    }
    {
      const e = engineIn('fetched')
      const [root, inbox] = [folder('fetched'), folder('inbox')]
      put(root, 'site.txt', 'first\n')
      put(inbox, 'letter.txt', 'the only one\n')
      const command = `cp "${path.join(inbox, 'letter.txt')}" letter.txt && rm "${path.join(inbox, 'letter.txt')}"`
      await request(e, 'a', root, ['letter.txt'], () => {
        fs.writeFileSync(path.join(root, 'letter.txt'), fs.readFileSync(path.join(inbox, 'letter.txt')))
        fs.rmSync(path.join(inbox, 'letter.txt'))
      }, command)
      const first = e.line('a').moments[0].id
      const words = outsideOf(root, [{ name: 'Bash', input: { command }, ts: Date.now() }], 0)
      const sure = e.plan('a', first).files.some((f) => f.path === 'letter.txt' && f.does === 'remove' && !f.stays)
      e.go('a', first, false)
      check('a file fetched from outside is not taken away without a word: it is nowhere then', there(root, 'letter.txt') || there(inbox, 'letter.txt') || words.length > 0, `surely the team’s: ${sure}; said about outside: ${JSON.stringify(words)}`)
    }
    // The app ends in the middle of going back. At the next start the folder's drive is there, or not there yet (a USB
    // drive, a server that answers a minute later) and comes back afterwards.
    for (const [away, stop] of [[false, 'written 0'], [true, 'written 0'], [true, 'aside 0']] as const) {
      const e = engineIn('pulled')
      const drive = path.join(folder('pulled'), 'drive')
      const root = path.join(drive, 'shop')
      // "aside": the team made a file where a folder stood, so that file has to make room first.
      const room = stop.startsWith('aside')
      const [one, two] = room ? ['page/a.txt', 'page'] : ['a.txt', 'new.txt']
      put(root, one, 'first\n')
      const late = await request(e, 'a', root, [one, two], () => {
        if (room) fs.rmSync(path.join(root, 'page'), { recursive: true })
        else put(root, one, 'the new work\n')
        put(root, two, 'more of it\n')
      })
      const files = (): string => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.~ensemble-')).map((f) => path.relative(root, path.join(f.parentPath, f.name)) + '=' + fs.readFileSync(path.join(f.parentPath, f.name), 'utf8').trim()).sort().join(' | ')
      const was = files()
      e.store.hook = (step) => { if (step === stop) throw new Error('ended') }
      let ended = ''
      try { e.go('a', e.line('a').moments[0].id, false) } catch (x) { ended = (x as Error).message }
      e.store.hook = () => undefined
      if (away) {
        fs.renameSync(drive, `${drive}-pulled`)
        // Nothing can be made in its place, as with a drive that is not there.
        fs.writeFileSync(drive, '')
      }
      e.sweep()
      if (away) {
        fs.rmSync(drive, { recursive: true })
        fs.renameSync(`${drive}-pulled`, drive)
      }
      e.finish()
      const between = files()
      const r = e.go('a', late, false)
      same(`ended at “${stop}” while going back, ${away ? 'and the drive was not there at the next start' : 'the drive stayed'}: the way forward still leads to the new work`, [ended, files()], ['ended', was])
      if (files() !== was) {
        // Every other way there is: each moment of the line, and the request's own undo and redo.
        const tried = e.line('a').moments.map((m) => `${m.id}: ${e.go('a', m.id, true).ok} ${files()}`)
        const redo = e.apply('a', late, null, 'redo')
        check('… and no other way leads there', files() === was || tried.some((t) => t.endsWith(was)), JSON.stringify({ between, forward: r, tried, redo, now: files() }))
      }
    }
    if (win) {
      // A name with a dot at its end can be made by other programs; Windows opens the one without the dot for it.
      const e = engineIn('dot')
      const root = folder('dot')
      put(root, 'site.txt', 'first\n')
      rest(70)
      await e.open({ chatId: 'a', reqId: 'dot', root, row: 'dot', at: Date.now(), carry: false })
      rest(5)
      const start = Date.now()
      put(root, 'mine.txt', 'by hand\n')
      fs.writeFileSync(`\\\\?\\${path.join(root, 'mine.txt')}.`, 'the team\n')
      await e.close({ chatId: 'a', work: [{ agent: 'Ana', kind: 'command', command: 'node make.js', start, end: Date.now() }], others: [], shared: false, turnIds: [] })
      const plan = e.plan('a', e.line('a').moments[0].id).files
      e.go('a', e.line('a').moments[0].id, false)
      check('a name with a dot at its end does not lead to its neighbour', there(root, 'mine.txt'), JSON.stringify(plan))
      fs.rmSync(`\\\\?\\${path.join(root, 'mine.txt')}.`, { force: true })
    }
  } finally {
    sweepUp()
  }
}
