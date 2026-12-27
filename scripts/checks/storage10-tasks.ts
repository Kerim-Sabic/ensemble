import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HandoffStore } from '../../src/main/handoff-store'
import { logOf } from '../../src/main/row-log'
import { foldLogs, readJson, Saver, saveIo } from '../../src/main/util'
import type { Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

// A chat's task list is written as the rows that changed (task-log.ts). What is checked is that a crash, a full disk or
// the version before finds nothing less than it did when the whole list was written at every change.

const dice = (seed: number) => (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 2 ** 32
}

export default async function tasks(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-tasks10-'))
  const io = { ...saveIo }
  const realOpen = fs.openSync
  const logs = Saver.logs
  let made = 0
  const task = (n: number, extra: Partial<Task> = {}): Task =>
    ({ id: `t${n}`, chatId: 'c1', title: `Task ${n}`, brief: `Count the shapes in picture ${n}. `.repeat(30), status: 'queued', from: 'a', to: 'b', createdAt: n, ...extra }) as unknown as Task
  const place = (): string => {
    const dir = path.join(root, `p${++made}`)
    fs.mkdirSync(dir)
    return path.join(dir, 'tasks.json')
  }
  /** What a start after a crash at this moment finds. The files themselves are left alone. */
  const found = (file: string, chat = 'c1'): { rows: string; blocked: boolean } => {
    const to = path.join(root, `x${++made}`)
    fs.cpSync(path.dirname(file), to, { recursive: true })
    const store = new HandoffStore()
    const at = path.join(to, 'tasks.json')
    const rows = store.read(at, chat)
    const out = { rows: plain(rows), blocked: store.blocked(at) }
    fs.rmSync(to, { recursive: true, force: true })
    return out
  }
  /** The rows without the stamp a protected list carries on its first one. */
  const plain = (rows: Task[]): string => JSON.stringify(rows.map((r) => ({ ...r, savedHandoffs: undefined })))
  try {
    Saver.logs = true
    // ───── a day's work, read back after every save ─────
    {
      const file = place()
      const store = new HandoffStore()
      const rows = Array.from({ length: 300 }, (_, n) => task(n, { status: 'done', result: `Counted ${n} shapes. `.repeat(60) }))
      store.snapshot(file, rows)
      const whole = fs.statSync(file).size
      const next = dice(7)
      const wrong: number[] = []
      let before = 0
      const start = store.disk.wrote.bytes
      for (let i = 0; i < 240; i++) {
        if (next() < 0.3) rows.push(task(rows.length))
        const at = rows.length - 1 - Math.floor(next() * 12)
        rows[at].status = next() < 0.5 ? 'running' : 'done'
        rows[at].result = `Counted again, "${i}"\n${'ž✓'.repeat(Math.floor(next() * 80))}`
        if (!store.snapshot(file, rows)) wrong.push(i)
        before += Buffer.byteLength(JSON.stringify(rows))
        if (i % 6 === 0 && found(file).rows !== plain(rows)) wrong.push(i)
      }
      const now = store.disk.wrote.bytes - start
      same('tasks: read back as a crash would leave it at 40 moments of 240 saves, the list is exactly the one in memory', wrong, [])
      check('tasks: the same work writes less than a fiftieth of what it did', now * 50 < before, `${Math.round(before / 1e6)} MB before, ${(now / 1e6).toFixed(2)} MB now, list of ${Math.round(whole / 1000)} KB`)
      store.disk.whole()
      same('tasks: closing the app leaves one whole file, without a log, that any version reads',
        [fs.existsSync(logOf(file)), plain(JSON.parse(fs.readFileSync(file, 'utf8'))) === plain(rows), JSON.parse(fs.readFileSync(`${file}.sum`, 'utf8')).cur === createHash('sha256').update(fs.readFileSync(file)).digest('hex')],
        [false, true, true])
      rows[0].title = 'After the close'
      store.snapshot(file, rows)
      check('tasks: a save after that is whole again and right', found(file).rows === plain(rows))
    }

    // ───── the log cut all along its length ─────
    {
      const file = place()
      const store = new HandoffStore()
      const rows = [task(0), task(1), task(2)]
      store.snapshot(file, rows)
      const states = [plain(rows)]
      const ends = [0]
      for (let i = 0; i < 4; i++) {
        rows[i % 3].result = `Report ${i} “with marks”`
        if (i === 2) rows.push(task(3))
        store.snapshot(file, rows)
        states.push(plain(rows))
        ends.push(fs.statSync(logOf(file)).size)
      }
      const log = fs.readFileSync(logOf(file))
      const wrong: number[] = []
      const to = path.join(root, 'cut')
      for (let n = 0; n <= log.length; n += 13) {
        fs.cpSync(path.dirname(file), to, { recursive: true })
        fs.writeFileSync(path.join(to, 'tasks.json.log'), log.subarray(0, n))
        // The last sign of a line is only its end: without it the line is complete.
        const want = states[ends.filter((e) => e - 1 <= n).length - 1]
        if (plain(readJson<Task[]>(path.join(to, 'tasks.json'), [])) !== want) wrong.push(n)
        fs.rmSync(to, { recursive: true, force: true })
      }
      same('tasks: a log cut off anywhere gives the state of the last save that was finished, never a mix', wrong, [])
      // Half a line stands there and the app goes on: the next saves are read all the same.
      fs.appendFileSync(logOf(file), log.subarray(ends[3], ends[3] + 40))
      rows[1].result = 'After the half line'
      store.snapshot(file, rows)
      check('tasks: what is saved behind a half line is found', found(file).rows === plain(rows))
    }

    // ───── a crash around a whole write, with rows waiting in the log ─────
    {
      const file = place()
      const store = new HandoffStore()
      const rows = [task(0), task(1), task(2)]
      store.snapshot(file, rows)
      rows[1].status = 'running'
      store.snapshot(file, rows)
      const was = plain(rows)
      rows.splice(0, 1)
      const seen: string[] = []
      saveIo.rename = (from, to) => {
        seen.push(found(file).rows)
        io.rename(from, to)
        seen.push(found(file).rows)
      }
      check('tasks: a row taken out is written as a whole file', store.snapshot(file, rows) && !fs.existsSync(logOf(file)))
      saveIo.rename = io.rename
      check('tasks: a crash just before or after the swap finds one of the two whole states', seen.length === 2 && [was, plain(rows)].includes(seen[0]) && seen[1] === plain(rows), String(seen.map((s) => s.length)))
      rows.reverse()
      store.snapshot(file, rows)
      check('tasks: another order is kept as it is', found(file).rows === plain(rows))
    }

    // ───── protected handoffs: the stamp and the rows in one line ─────
    {
      const file = place()
      const store = new HandoffStore()
      const rows = [task(0, { handoff: { attempt: 1 } } as unknown as Partial<Task>), ...Array.from({ length: 11 }, (_, n) => task(n + 1))]
      store.snapshot(file, rows)
      rows[1].status = 'running'
      check('tasks: a protected change is on disk when it is acknowledged', store.save(file, rows, [rows[1]]) && fs.existsSync(`${file}.handoffs`) && found(file).rows === plain(rows))
      const overlay = fs.readFileSync(`${file}.handoffs`)
      rows[0].status = 'done'
      store.ordinaryEdit(file)
      const lines = store.disk.wrote.lines
      store.snapshot(file, rows)
      check('tasks: the checkpoint is a line, and the record it replaces is gone', store.disk.wrote.lines === lines + 1 && !fs.existsSync(`${file}.handoffs`) && found(file).rows === plain(rows))
      fs.writeFileSync(`${file}.handoffs`, overlay)
      const late = found(file)
      check('tasks: an older record left behind by a crash changes nothing', !late.blocked && late.rows === plain(rows))
      fs.rmSync(`${file}.handoffs`)
      rows[1].status = 'done'
      store.save(file, rows, [rows[1]])
      const log = fs.readFileSync(logOf(file))
      fs.writeFileSync(logOf(file), log.subarray(0, log.length - 60))
      check('tasks: a record whose checkpoint was damaged is held for a person, not replayed', found(file).blocked)
      fs.writeFileSync(logOf(file), log)
      check('tasks: and is read again when it is whole', found(file).rows === plain(rows))
    }

    // ───── what an attack on this found: eight files in odd states, each once ─────
    {
      const many = (n = 12): Task[] => Array.from({ length: n }, (_, i) => task(i))
      const begun = (rows: Task[]): { file: string; store: HandoffStore } => {
        const file = place()
        const store = new HandoffStore()
        store.snapshot(file, rows)
        rows[1].result = 'In the log'
        store.snapshot(file, rows)
        return { file, store }
      }
      {
        const rows = many()
        const { file } = begun(rows)
        fs.writeFileSync(`${file}.sum`, '')
        check('tasks: a checksum file torn by a crash costs none of the rows saved since', found(file).rows === plain(rows))
      }
      {
        const rows = many()
        const { file, store } = begun(rows)
        // Somebody else folds it while another program holds the file: the whole state waits beside it.
        const say = console.error
        console.error = () => undefined
        saveIo.rename = () => { throw Object.assign(new Error('held'), { code: 'EBUSY' }) }
        readJson(file, [])
        saveIo.rename = io.rename
        console.error = say
        const waits = fs.existsSync(`${file}.pending`)
        rows[2].result = 'After that'
        check('tasks: a save after somebody else’s fold that could not be swapped in is found', waits && store.snapshot(file, rows) && found(file).rows === plain(rows))
        rows[2].result = 'And one more'
        store.snapshot(file, rows)
        rows[3].result = 'The log is gone'
        fs.rmSync(logOf(file), { force: true })
        check('tasks: so is one after the log disappeared', store.snapshot(file, rows) && found(file).rows === plain(rows))
      }
      {
        const rows = [task(0, { handoff: { attempt: 1 } } as unknown as Partial<Task>), ...many().slice(1)]
        const { file, store } = begun(rows)
        const before = plain(rows)
        const sync = fs.fsyncSync
        fs.fsyncSync = () => { throw Object.assign(new Error('no room'), { code: 'EIO' }) }
        const say = console.error
        console.error = () => undefined
        rows[1].status = 'running'
        const said = store.snapshot(file, rows)
        fs.fsyncSync = sync
        console.error = say
        same('tasks: a save that was refused is not found after a restart either', [said, found(file).rows === before], [false, true])
        rows[1].status = 'done'
        check('tasks: and the next acknowledgement counts', store.save(file, rows, [rows[1]]) && found(file).rows === plain(rows))
      }
      {
        const rows = [task(0, { handoff: { attempt: 1 } } as unknown as Partial<Task>), ...many().slice(1)]
        const { file } = begun(rows)
        const text = fs.readFileSync(file)
        fs.writeFileSync(file, text.subarray(0, text.length / 2))
        check('tasks: a damaged protected list is held for a person, not put together from two halves', found(file).blocked)
      }
      {
        const rows = many()
        const { file, store } = begun(rows)
        const one = rows.pop()!
        store.snapshot(file, rows)
        rows.push(one)
        rows[1].result = undefined
        store.snapshot(file, rows)
        rows[1].result = 'Then'
        store.snapshot(file, rows)
        // Back to exactly what the first whole file held.
        const first = many()
        const other = new HandoffStore()
        other.snapshot(file, first)
        check('tasks: a list that is again what it once was does not get the old changes on top', found(file).rows === plain(first))
      }
    }

    // ───── a disk that refuses, another writer, the version before ─────
    {
      const file = place()
      const store = new HandoffStore()
      const rows = [task(0), task(1)]
      store.snapshot(file, rows)
      rows[0].result = 'One'
      store.snapshot(file, rows)
      const promised = plain(rows)
      const refuse = (what: (p: string) => boolean): void => {
        fs.openSync = ((p: string, ...rest: [string]) => {
          if (what(String(p))) throw Object.assign(new Error('no room'), { code: 'ENOSPC' })
          return realOpen(p, ...rest)
        }) as typeof fs.openSync
      }
      rows[0].result = 'Two'
      refuse((p) => p.startsWith(path.dirname(file)))
      const said = store.snapshot(file, rows)
      fs.openSync = realOpen
      same('tasks: a full disk is said, and what was promised before is still there', [said, found(file).rows === promised], [false, true])
      check('tasks: with room again the next save has everything', store.snapshot(file, rows) && found(file).rows === plain(rows))
      rows[0].result = 'Three'
      store.snapshot(file, rows)
      rows[0].result = 'Four'
      refuse((p) => p === logOf(file))
      const other = store.snapshot(file, rows)
      fs.openSync = realOpen
      check('tasks: a log that cannot be written makes it a whole file', other && found(file).rows === plain(rows))
      // Something else makes the file whole while the app has it open (the tidying after a start, a search).
      rows[1].result = 'Five'
      store.snapshot(file, rows)
      const dir = path.join(root, 'chats')
      fs.mkdirSync(dir)
      fs.renameSync(path.dirname(file), path.join(dir, 'c1'))
      const moved = path.join(dir, 'c1', 'tasks.json')
      same('tasks: after a hard close the tidying at the next start makes it whole', [await foldLogs(dir, () => false), fs.existsSync(logOf(moved)), plain(JSON.parse(fs.readFileSync(moved, 'utf8'))) === plain(rows)], [1, false, true])
      const again = new HandoffStore()
      const open = again.read(moved, 'c1')
      again.snapshot(moved, open)
      open[0].result = 'Six'
      again.snapshot(moved, open)
      readJson(moved, [])
      open[1].result = 'Seven'
      again.snapshot(moved, open)
      check('tasks: a file made whole by somebody else in between loses nothing', found(moved).rows === plain(open))
      Saver.logs = false
      open[0].result = 'Eight'
      again.snapshot(moved, open)
      check('tasks: while the version before may come back, the one file has everything', !fs.existsSync(logOf(moved)) && plain(JSON.parse(fs.readFileSync(moved, 'utf8'))) === plain(open))
    }
  } finally {
    Saver.logs = logs
    fs.openSync = realOpen
    Object.assign(saveIo, io)
    fs.rmSync(root, { recursive: true, force: true })
  }
}
