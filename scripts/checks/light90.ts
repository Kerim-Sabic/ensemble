import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scrubFiles } from '../../src/main/memory'
import { logOf, oldLogOf } from '../../src/main/row-log'
import { OpenParts } from '../../src/main/open-parts'
import { foldLogs, integrityLog, readAhead, readJson, Saver, saveIo, WHOLE_GAP_MS } from '../../src/main/util'
import { WholeBudget } from '../../src/main/whole-budget'
import type { ChatPart, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

// A light app (9.0): a transcript is saved as the rows that changed, and whole only now and then. What is checked is that
// nobody can tell from what is on disk after a crash, a quit, or a step back to the version before.

interface R { id: string; text: string; n: number }
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex')
/** What 8.7 does with a transcript: the whole file, when its checksum is the committed one. It knows of no log. */
const by87 = (file: string): unknown => {
  const raw = fs.readFileSync(file)
  return JSON.parse(fs.readFileSync(`${file}.sum`, 'utf8')).cur === sha(raw) ? JSON.parse(raw.toString('utf8')) : 'would have to recover'
}
/** Where the numbers for the long mixes begin, to try others by hand. */
const FROM = Number(process.env.LIGHT90_SEED || 1)
/** Numbers that are the same on every run. */
const dice = (seed: number) => (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 2 ** 32
}

export default async function (c: Ctx): Promise<void> {
  const { check, same, until, pause } = c
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-light90-checks-'))
  const io = { ...saveIo }
  const clean: (() => void)[] = []
  // All transcripts of a process share what whole files may write (9.0.1): what other checks wrote holds up none here.
  const shared = Saver as unknown as { wholes: WholeBudget }
  const theirs = shared.wholes
  shared.wholes = new WholeBudget()
  clean.push(() => { shared.wholes = theirs })
  /** One transcript and what a session does with it. */
  const paper = (name: string, rows: R[], gap = 0) => {
    const dir = path.join(root, name)
    fs.mkdirSync(dir, { recursive: true })
    const s = { file: path.join(dir, 'ada.json'), rows, extra: [] as R[], saver: null as unknown as Saver }
    s.saver = new Saver(s.file, () => [...s.rows, ...s.extra], gap, { list: () => s.rows, more: () => s.extra })
    clean.push(() => s.saver.flushSync(true))
    return {
      s, dir,
      add(r: R): void { s.saver.log!.added(r); s.rows.push(r) },
      set(r: R, text: string): void { s.saver.log!.before(r); r.text = text; r.n++ },
      drop(r: R): void { s.saver.log!.removed(r); s.rows = s.rows.filter((x) => x !== r) },
      now: (): string => JSON.stringify([...s.rows, ...s.extra]),
      /** Resolves when everything said so far is on disk. */
      saved: (): Promise<void> => new Promise((r) => { s.saver.afterSave(r); s.saver.now() }),
      /** The folder as a crash at this very moment would leave it. */
      crash(as: string): string {
        const to = path.join(root, as)
        fs.cpSync(dir, to, { recursive: true })
        return path.join(to, 'ada.json')
      },
    }
  }
  const row = (n: number, text = `row ${n} `.repeat(20)): R => ({ id: `r${n}`, text, n: 0 })
  try {
    // ───── only what changed is written ─────
    const p = paper('plain', Array.from({ length: 4000 }, (_, i) => row(i)))
    await p.saved()
    const whole = fs.statSync(p.s.file)
    p.add(row(4000, 'a new row\nwith "two" lines \u2028 and ž'))
    p.set(p.s.rows[7], 'the step is done')
    await p.saved()
    const log = fs.statSync(logOf(p.s.file)).size
    check('a save writes the rows that changed, not the whole transcript', log < 1000 && fs.statSync(p.s.file).mtimeMs === whole.mtimeMs, `${log} bytes beside ${whole.size}`)
    same('a kill right after it: every row is back', readJson(p.crash('killed'), null), p.s.rows)
    same('and the file was made whole again by reading it, for every other reader', [by87(path.join(root, 'killed/ada.json')), fs.existsSync(logOf(path.join(root, 'killed/ada.json')))], [p.s.rows, false])
    p.s.saver.flushSync()
    check('nothing new, nothing written', fs.statSync(logOf(p.s.file)).size === log)

    // ───── a line that was cut off ─────
    const before = JSON.parse(p.now())
    p.set(p.s.rows[3], 'words that only half reached the disk')
    await p.saved()
    let bad = 0
    const cut = p.crash('cut')
    const at = `${logOf(cut)}`
    const full = fs.readFileSync(at)
    const files = ['ada.json', 'ada.json.sum']
    for (let k = 1; k < 12; k++) {
      const dir = path.join(root, `cut${k}`)
      fs.mkdirSync(dir)
      for (const f of files) fs.copyFileSync(path.join(root, 'cut', f), path.join(dir, f))
      const f = path.join(dir, 'ada.json')
      fs.writeFileSync(logOf(f), full.subarray(0, full.length - 1 - k * Math.floor((full.length - log - 4) / 12)))
      if (JSON.stringify(readJson(f, null)) !== JSON.stringify(before)) bad++
    }
    same('a half-written line, cut at 11 places: the state is the one of the save before it', bad, 0)
    fs.writeFileSync(at, Buffer.concat([full.subarray(0, log), Buffer.from('0123456789abcdef {"seq":9,"add":[{"i'), full.subarray(log)]))
    same('a broken line in the middle does not take the good one after it along', readJson(cut, null), p.s.rows)

    // ───── going back to 8.7 ─────
    p.s.saver.flushSync(true)
    same('quitting (and an update) leaves the one whole file 8.7 reads, and no log', [by87(p.s.file), fs.existsSync(logOf(p.s.file))], [p.s.rows, false])
    // 8.7 goes on with it, then 9.0 is back: a log from another time must not be put over its rows.
    const back = path.join(root, 'back/ada.json')
    p.set(p.s.rows[5], 'said in 9.0')
    await p.saved()
    p.crash('back')
    const later = JSON.stringify([...JSON.parse(fs.readFileSync(back, 'utf8')), row(9000, 'said in 8.7')])
    fs.writeFileSync(back, later)
    fs.writeFileSync(`${back}.sum`, JSON.stringify({ v: 1, cur: sha(later) }))
    same('a log written for another whole file is never applied', readJson(back, null), JSON.parse(later))
    Saver.logs = false
    const plain = paper('watched', [row(1)])
    await plain.saved()
    plain.add(row(2))
    await plain.saved()
    same('while an installer may still bring 8.7 back, every save is a whole file', [by87(plain.s.file), fs.existsSync(logOf(plain.s.file))], [plain.s.rows, false])
    Saver.logs = true

    // ───── a kill between the log and the whole file, at every step of replacing it ─────
    const w = paper('whole', Array.from({ length: 3000 }, (_, i) => row(i)))
    await w.saved()
    w.set(w.s.rows[10], 'one')
    await w.saved()
    const moments: string[] = []
    const snap = (what: string): void => { if (moments.length < 9) { w.crash(`moment${moments.length}`); moments.push(what) } }
    saveIo.syncData = async (fh) => { snap('written, not synced'); await io.syncData(fh); snap('synced') }
    saveIo.renameAsync = async (from, to, current) => { snap('checksum and last good copy there'); await io.renameAsync(from, to, current); snap('swapped, the log still there') }
    w.set(w.s.rows[11], 'two')
    w.s.saver.log!.wholeAt = 0
    await w.saved()
    // Changes while the whole file is being made: it holds one moment, and they are in the next line.
    await until('the whole file', () => moments.includes('swapped, the log still there'))
    Object.assign(saveIo, io)
    same('killed at each step of replacing the whole file: nothing is missing', moments.map((_, i) => JSON.stringify(readJson(path.join(root, `moment${i}/ada.json`), null)) === w.now()), moments.map(() => true))
    await until('the log to be put away', () => !fs.existsSync(logOf(w.s.file)))
    w.set(w.s.rows[12], 'three')
    await w.saved()
    const hurt = w.crash('hurt')
    fs.writeFileSync(hurt, fs.readFileSync(hurt).fill(0, 100, 5000))
    const told = integrityLog.length
    const err = console.error
    console.error = () => undefined
    try {
      same('the whole file is damaged: the last good copy with both logs is still everything', [readJson(hurt, null), integrityLog.slice(told).map((x) => x.what)], [w.s.rows, ['recovered']])
    } finally {
      console.error = err
    }

    // ───── anything, in any order, killed anywhere ─────
    let lost = 0
    let kills = 0
    let wholes = 0
    let lines = 0
    for (let seed = FROM; seed < FROM + 5; seed++) {
      const roll = dice(seed)
      const m = paper(`any${seed}`, Array.from({ length: 40 }, (_, i) => row(i)))
      const states = [m.now()]
      let safe = -1
      let next = 1000
      const look = (cutTail = false): void => {
        const f = m.crash(`any${seed}-${kills++}`)
        const got = JSON.stringify(readJson(f, null))
        const i = states.lastIndexOf(got)
        if (i < 0 || (!cutTail && i < safe)) lost++
        fs.rmSync(path.dirname(f), { recursive: true })
      }
      saveIo.syncData = async (fh) => { if (safe >= 0 && roll() < 0.3) look(); await io.syncData(fh) }
      saveIo.renameAsync = async (a, b, cur) => { if (safe >= 0) look(); await io.renameAsync(a, b, cur); wholes++; if (safe >= 0) look() }
      for (let step = 0; step < 120; step++) {
        const k = roll()
        const some = m.s.rows[Math.floor(roll() * m.s.rows.length)]
        if (k < 0.35) m.add(row(next++))
        else if (k < 0.75) m.set(some, `text ${step} `.repeat(1 + Math.floor(roll() * 30)))
        else if (k < 0.8 && m.s.rows.length > 5) m.drop(some)
        else if (k < 0.85) m.s.extra = m.s.extra.length ? [] : [{ ...row(step, 'a checkpoint'), id: `x${step}` }]
        states.push(m.now())
        const here = states.length - 1
        if (roll() < 0.1) m.s.saver.log!.wholeAt = 0
        const how = roll()
        if (how < 0.3) { m.s.saver.afterSave(() => { safe = Math.max(safe, here); lines++ }); m.s.saver.now() }
        else if (how < 0.42) { m.s.saver.afterSave(() => { safe = Math.max(safe, here) }); m.s.saver.flushSync(roll() < 0.2); if (safe < here) lost++; look() }
        if (roll() < 0.35) await pause(roll() < 0.5 ? 0 : 3)
      }
      await m.saved()
      Object.assign(saveIo, io)
      if (JSON.stringify(readJson(m.crash(`any${seed}-end`), null)) !== m.now()) lost++
      m.s.saver.flushSync(true)
      if (JSON.stringify(by87(m.s.file)) !== m.now()) lost++
    }
    same(`five long mixes of new, changed and removed rows, checkpoints and saves that overtake each other, killed ${kills} times: always one true moment, never older than what was confirmed`, lost, 0)
    check('and both kinds of save were tried', wholes > 4 && lines > 60, `${wholes} whole, ${lines} confirmed`)

    // A save on its way when the whole file is replaced: its line may land in the log of the next one.
    const late = paper('late', [row(1), row(2)])
    await late.saved()
    for (let i = 0; i < 5; i++) { late.set(late.s.rows[0], `before ${i}`); await late.saved() }
    const stray = fs.readFileSync(logOf(late.s.file), 'utf8').split('\n').filter(Boolean).at(-1)!
    late.s.saver.flushSync(true)
    late.set(late.s.rows[0], 'after')
    late.s.saver.log!.open(late.s.file)
    fs.appendFileSync(logOf(late.s.file), `\n${stray}\n`)
    await late.saved()
    same('a line that lands in the log of another whole file hides nothing', readJson(late.crash('late-killed'), null), late.s.rows)

    // ───── the disk says no ─────
    const full2 = paper('full', [row(1), row(2)])
    await full2.saved()
    let no = 1
    saveIo.syncData = async (fh) => { if (no-- > 0) throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }); await io.syncData(fh) }
    full2.set(full2.s.rows[0], 'after the disk was full')
    let receipt = false
    console.error = () => undefined
    full2.s.saver.afterSave(() => { receipt = true })
    full2.s.saver.now()
    await until('a refused save to be tried again', () => receipt, 5000).finally(() => { console.error = err })
    Object.assign(saveIo, io)
    same('a line the disk refused: no receipt until it is saved, then as a whole file', by87(full2.s.file), full2.s.rows)

    // ───── words that have to go ─────
    const data = path.join(root, 'data')
    fs.mkdirSync(path.join(data, 'chats'), { recursive: true })
    const f = paper('data/chats/c1', [row(1)])
    await f.saved()
    f.add(row(2, 'the code word is marmalade seven'))
    await f.saved()
    f.set(f.s.rows[1], 'nothing to see')
    f.crash('data/chats/c2')
    f.s.saver.flushSync(true)
    scrubFiles(data, ['the code word is marmalade seven'])
    const left = ['c1', 'c2'].flatMap((d) => fs.readdirSync(path.join(data, 'chats', d)).filter((x) => fs.readFileSync(path.join(data, 'chats', d, x), 'utf8').includes('marmalade')).map((x) => `${d}/${x}`))
    same('a forgotten note leaves the log and the old log as well', left, [])

    // ───── after a hard close, before anybody opens the chat ─────
    const g = paper('start/chats/c3', [row(1)])
    await g.saved()
    g.add(row(2))
    await g.saved()
    const chats = path.join(root, 'start/chats')
    same('a transcript that is open is left alone', await foldLogs(chats, () => true), 0)
    fs.cpSync(path.join(chats, 'c3'), path.join(chats, 'c4'), { recursive: true })
    same('one that is not is made whole, for the search and for an older version', [await foldLogs(chats, (id) => id === 'c3'), by87(path.join(chats, 'c4/ada.json'))], [1, g.s.rows])
    check('the whole file is never more than some minutes behind', WHOLE_GAP_MS <= 120_000)

    // ───── reading and opening a long transcript in slices ─────
    const big = paper('big', Array.from({ length: 3000 }, (_, i) => row(i, `line one\nline two, "quoted", ],[ {ž} ${'x'.repeat(200)}`)))
    await big.saved()
    big.set(big.s.rows[1], 'in the log')
    await big.saved()
    const swift = big.crash('swift')
    await readAhead(swift)
    fs.writeFileSync(path.join(root, 'swift/other.json'), fs.readFileSync(swift, 'utf8').replaceAll(',\n', ','))
    await readAhead(path.join(root, 'swift/other.json'))
    same('read ahead in slices, with its log: the same rows', readJson(swift, null), big.s.rows)
    same('and a file from before, all on one line, is read as ever', (readJson(path.join(root, 'swift/other.json'), []) as R[]).length, 3000)
    await readAhead(swift)
    const other = JSON.stringify([row(1), row(2)])
    fs.writeFileSync(swift, other)
    fs.writeFileSync(`${swift}.sum`, JSON.stringify({ v: 1, cur: sha(other) }))
    same('what was read ahead is not used when the file has changed since', readJson(swift, null), JSON.parse(other))

    const team: Record<string, Item[]> = { ada: [], bob: [], eve: [] }
    for (const [who, n] of [['ada', 60], ['bob', 25], ['eve', 3]] as const) for (let i = 0; i < n; i++) team[who].push({ id: `${who}${i}`, kind: 'tool', ts: i, name: 'Bash', input: { command: 'x' }, output: 'y'.repeat(100_000), status: 'done' } as unknown as Item)
    const phase: Record<string, string> = { ada: 'idle', bob: 'idle', eve: 'idle' }
    const open = new OpenParts(() => ({ agentsIn: () => Object.keys(team), openAgent: async (_c, a) => { phase.bob = 'thinking'; return team[a] }, stateOf: (chatId, accountId) => ({ chatId, accountId, phase: phase[accountId], queued: 0 }) as never }))
    const start = await open.begin({ chat: { id: 'c' } as never, tasks: [] }, 'bob')
    const all: ChatPart[] = [start.part]
    while (!all.at(-1)!.end) {
      all.push(await open.next(start.key))
      if (all.length === 3) team.ada = [] // Rows that go meanwhile do not shift the ones on their way.
    }
    const got: Record<string, string[]> = {}
    for (const x of all) for (const [who, list] of x.rows) (got[who] ??= []).push(...list.map((r) => r.id))
    same('a chat in parts: every row once and in order', [got.ada.length, new Set(got.ada).size, got.ada[59], got.bob.length, got.eve], [60, 60, 'ada59', 25, ['eve0', 'eve1', 'eve2']])
    check('the agent on screen comes first, and no part is much more than a megabyte', all.findIndex((x) => x.done.includes('bob')) < all.findIndex((x) => x.done.includes('ada')) && all.every((x) => JSON.stringify(x.rows).length < 1_600_000), String(all.length))
    same('each agent is said to be complete once, with its state as it is when the part leaves', [all.flatMap((x) => x.done), all.flatMap((x) => x.states).find((x) => x.accountId === 'bob')?.phase], [['bob', 'ada', 'eve'], 'thinking'])
    check('a chat that was handed over is not kept', await open.next(start.key).then(() => false, () => true))

    // ───── a real session ─────
    const { hub, dataDir } = await c.freshHub('light90')
    try {
      const chat = hub.createChat({ cwd: c.work })
      const lead = hub.accounts.accounts[0]
      hub.send({ chatId: chat.id, to: lead.id, text: 'hello' })
      const file = path.join(dataDir, 'chats', chat.id, `${lead.id}.json`)
      const live = (): unknown[] => hub.openChat(chat.id).items[lead.id] || []
      await until('the first reply', () => live().some((i) => (i as { kind: string }).kind === 'turn'), 30_000)
      await until('the reply on disk', () => fs.existsSync(file) && !hub.openChat(chat.id).states.some((s) => s.phase !== 'idle'), 10_000)
      await pause(300)
      hub.send({ chatId: chat.id, to: lead.id, text: 'and again' })
      await until('the second reply', () => live().filter((i) => (i as { kind: string }).kind === 'turn').length > 1, 30_000)
      await pause(300)
      const copy = path.join(root, 'session/x.json')
      fs.mkdirSync(path.dirname(copy))
      // The demo's others report when they are done, and what comes in is saved a moment later: looked at until it is quiet.
      let kept: unknown = null
      let stands: unknown = null
      for (let i = 0; i < 80; i++) {
        for (const x of ['', '.sum', '.log']) {
          fs.rmSync(copy + x, { force: true })
          if (fs.existsSync(file + x)) fs.copyFileSync(file + x, copy + x)
        }
        kept = readJson(copy, null)
        stands = JSON.parse(JSON.stringify(live()))
        if (JSON.stringify(kept) === JSON.stringify(stands)) break
        await pause(100)
      }
      check('a session saves its rows beside the whole file', fs.existsSync(logOf(file)))
      same('and what is on disk after a reply is the chat as it stands', kept, stands)
      await hub.dispose()
      same('after closing the app it is all in the one file', [by87(file), fs.existsSync(logOf(file))], [JSON.parse(JSON.stringify(live())), false])
      check('with the old log kept beside the last good copy only', !fs.existsSync(oldLogOf(file)) || fs.existsSync(`${file}.bak`))
    } finally {
      await hub.dispose()
    }
  } finally {
    Object.assign(saveIo, io)
    Saver.logs = true
    for (const f of clean) f()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
