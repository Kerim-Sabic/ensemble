import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { SAVE_NOW_KINDS } from '../../src/main/session'
import { Saver, readJson, saveIo } from '../../src/main/util'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

// The first rows of a goal, and an abrupt close. A message that sets a goal adds two rows in one call:
// the person's words and the goal's "set" row, both of kinds saved at once. The transcript saver began
// writing at the first, so the goal's row waited for that whole write (sync, checksum, swap) and then a
// second one: on a slow disk (a Windows CI runner) past the quarter second load.ts allows. Here the
// disk is made slow on purpose (saveIo.syncData waits DISK_MS) and every committed write is recorded,
// so what is checked is which write carried which row, and how many syncs it took: no wall-clock
// deadline, no sleeps. Demo hub, invented text, a temp folder.

const DISK_MS = 120

type Commit = { file: string; text: string; syncs: number }
/**
 * The disk as the savers of this check see it: slow syncs, and a record of every write that was swapped in. The chats
 * of the checks before this one still save through the same `saveIo` (the main hub is open all the time): theirs pass
 * by. Counted as well, one of them stood for the first save here, and a goal's row was missed that was not lost.
 */
function disk(root: string): { commits: Commit[]; syncs: () => number; hold: (yes: boolean) => void; held: () => boolean; release: () => void; restore: () => void } {
  const realSync = saveIo.syncData
  const realSwap = saveIo.renameAsync
  const commits: Commit[] = []
  let syncs = 0
  let holding = false
  let waiting: (() => void) | null = null
  const ours = async (fh: fs.promises.FileHandle): Promise<boolean> => {
    const { ino } = await fh.stat()
    return (fs.readdirSync(root, { recursive: true }) as string[]).some((f) => { try { return fs.statSync(path.join(root, f)).ino === ino } catch { return false } })
  }
  saveIo.syncData = async (fh) => {
    if (!(await ours(fh))) return realSync(fh)
    await new Promise((r) => setTimeout(r, DISK_MS))
    await realSync(fh)
    syncs++
  }
  saveIo.renameAsync = async (from, to, current) => {
    if (!to.startsWith(root + path.sep)) return realSwap(from, to, current)
    if (holding) await new Promise<void>((r) => (waiting = r))
    if (!current()) return realSwap(from, to, current)
    const text = fs.readFileSync(from, 'utf8')
    await realSwap(from, to, current)
    commits.push({ file: to, text, syncs })
  }
  return {
    commits,
    syncs: () => syncs,
    hold: (yes) => (holding = yes),
    held: () => waiting !== null,
    release: () => {
      holding = false
      const w = waiting
      waiting = null
      w?.()
    },
    restore: () => {
      saveIo.syncData = realSync
      saveIo.renameAsync = realSwap
    },
  }
}
/** The saver's own state, read for the checks only. */
const idle = (s: Saver): boolean => {
  const x = s as unknown as { writing: boolean; dirty: boolean; queued?: boolean; timer: unknown }
  return !x.writing && !x.dirty && !x.queued && !x.timer
}
const rowsIn = (text: string): { kind: string; of?: string; text?: string }[] => JSON.parse(text) as { kind: string; of?: string; text?: string }[]

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const tmp = path.join(c.dataDir || os.tmpdir(), 'recovery63')
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.mkdirSync(tmp, { recursive: true })
  check('the person\'s row and a goal\'s row are both kinds saved at once', SAVE_NOW_KINDS.has('user') && SAVE_NOW_KINDS.has('auto'))
  // Another chat with a goal, which saves all the time meanwhile.
  const other = new Saver(path.join(c.dataDir || os.tmpdir(), 'recovery63-other', 'lead.json'), () => [{ id: 'u9', kind: 'user', text: 'Something else' }, { id: 'o9', kind: 'auto', of: 'goal', event: 'set', title: `Goal set ${Date.now()}` }], 10)
  const busy = setInterval(() => other.now(), 15)

  // ── two rows added in one call reach the disk in one write ──
  {
    const d = disk(tmp)
    try {
      const file = path.join(tmp, 'one-step', 'lead.json')
      const items: object[] = [{ id: 'a0', kind: 'notice', text: 'Chat started' }]
      const s = new Saver(file, () => items, 10_000)
      s.now()
      await c.until('the first save', () => d.commits.length === 1, 5000)
      const from = d.commits.length
      const syncsBefore = d.syncs()
      // As hub.send does for a message that sets a goal: the person's row, then the goal's row, in one call.
      items.push({ id: 'u1', kind: 'user', text: 'Add a pricing page' })
      s.now()
      items.push({ id: 'o1', kind: 'auto', of: 'goal', event: 'set', title: 'Goal set' })
      s.now()
      await c.until('the next save', () => d.commits.length > from, 5000)
      const first = rowsIn(d.commits[from].text)
      check("the first write after the message holds the person's row and the goal's row together", first.some((r) => r.kind === 'user') && first.some((r) => r.kind === 'auto' && r.of === 'goal'), JSON.stringify(first.map((r) => r.kind)))
      same('and reached the disk after one sync, not two', d.commits[from].syncs - syncsBefore, 1)
      // An abrupt close now: the folder as it is.
      const copy = path.join(tmp, 'one-step-crash')
      fs.cpSync(path.dirname(file), copy, { recursive: true })
      const found = readJson<{ kind: string; of?: string }[]>(path.join(copy, 'lead.json'), [])
      check('a close at that instant keeps the goal\'s first row', found.some((r) => r.kind === 'auto' && r.of === 'goal'))
      await c.until('the saver to settle', () => idle(s), 5000)
      same('nothing else was written for those two rows (one write, not two)', d.commits.length - from, 1)
      s.flushSync()
    } finally {
      d.restore()
    }
  }

  // ── a close between the checksum and the swap: the goal's row is already safe ──
  {
    const d = disk(tmp)
    try {
      const file = path.join(tmp, 'mid-swap', 'lead.json')
      const items: object[] = [{ id: 'a0', kind: 'notice', text: 'Chat started' }]
      const s = new Saver(file, () => items, 10_000)
      s.now()
      await c.until('the first save', () => d.commits.length === 1, 5000)
      d.hold(true)
      items.push({ id: 'u1', kind: 'user', text: 'Add a pricing page' })
      s.now()
      items.push({ id: 'o1', kind: 'auto', of: 'goal', event: 'set', title: 'Goal set' })
      s.now()
      await c.until('the save to reach its swap', d.held, 5000)
      const copy = path.join(tmp, 'mid-swap-crash')
      fs.cpSync(path.dirname(file), copy, { recursive: true })
      const found = readJson<{ kind: string; of?: string }[]>(path.join(copy, 'lead.json'), [])
      check('written and checksummed but not yet swapped in: a close then still finds the goal\'s row', found.some((r) => r.kind === 'auto' && r.of === 'goal'), JSON.stringify(found.map((r) => r.kind)))
      d.release()
      await c.until('the saver to settle', () => idle(s), 5000)
      s.flushSync()
    } finally {
      d.release()
      d.restore()
    }
  }

  // ── what does not change: a write on its way, streaming, and closing ──
  {
    const d = disk(tmp)
    try {
      const file = path.join(tmp, 'steady', 'lead.json')
      let items: object[] = [{ id: 'a0', kind: 'notice' }]
      const s = new Saver(file, () => items, 10_000)
      // A write on its way: the two rows follow it in one more write, as before.
      s.now()
      await c.until('a save to be on its way', () => (s as unknown as { writing: boolean }).writing, 2000)
      const from = d.commits.length
      items = [...items, { id: 'u1', kind: 'user' }]
      s.now()
      items = [...items, { id: 'o1', kind: 'auto', of: 'goal' }]
      s.now()
      await c.until('the saver to settle', () => idle(s), 5000)
      same('with a save already on its way, the two rows follow it in one write', d.commits.length - from, 2)
      check('and the last write holds both', rowsIn(d.commits[d.commits.length - 1].text).filter((r) => r.kind === 'user' || r.kind === 'auto').length === 2)
      // Fifty rows that must not wait, in fifty separate steps while the disk is slow: still a few writes, not fifty.
      const burst = d.commits.length
      for (let i = 0; i < 50; i++) {
        items = [...items, { id: `n${i}`, kind: 'notice' }]
        s.now()
        await new Promise((r) => setImmediate(r))
      }
      await c.until('the saver to settle', () => idle(s), 10_000)
      check('fifty urgent rows in fifty steps on a slow disk are at most a few writes, the last one holding all', d.commits.length - burst <= 3 && rowsIn(d.commits[d.commits.length - 1].text).length === items.length, `${d.commits.length - burst} writes`)
      // Streaming: a thousand changes in one step start no write, in that step or the next.
      const streamed = d.commits.length
      for (let i = 0; i < 1000; i++) {
        items = [...items, { id: `t${i}`, kind: 'text' }]
        s.touch()
      }
      await Promise.resolve()
      check('a thousand streamed changes start no write at once (they wait for the gap)', !(s as unknown as { writing: boolean }).writing && d.commits.length === streamed)
      // Closing in the same step as a save asked for now: the closing save is the only one.
      items = [...items, { id: 'u2', kind: 'user' }]
      s.now()
      s.flushSync()
      await new Promise((r) => setImmediate(r))
      await c.until('the saver to settle', () => idle(s), 5000)
      check('a save asked for now and the closing save in the same step: one write, the closing one, with everything', d.commits.length === streamed && rowsIn(fs.readFileSync(file, 'utf8')).length === items.length)
    } finally {
      d.restore()
    }
  }

  clearInterval(busy)
  other.flushSync()

  // ── the same through the app: a goal sent to the demo team, on a slow disk ──
  {
    const dir = path.join(tmp, 'hub')
    const open = async (at: string): Promise<Hub> => {
      const h = new Hub({ dataDir: at, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
      await h.start()
      for (const a of await h.accounts.discover()) if (a.signedIn && !h.accounts.accounts.some((x) => x.provider === a.provider && x.configDir === a.configDir)) h.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
      await h.accounts.refresh()
      return h
    }
    const A = await open(dir)
    let B: Hub | null = null
    const d = disk(tmp)
    try {
      const lead = A.lead()!
      const chat = A.createChat({ cwd: c.work })
      const chats = path.join(dir, 'chats.json')
      await c.until('the chat to be on disk', () => fs.existsSync(chats) && fs.readFileSync(chats, 'utf8').includes(chat.id), 5000)
      const transcript = (x: Commit): boolean => x.file.includes(chat.id) && x.file.includes(lead.id)
      const from = d.commits.length
      A.send({ chatId: chat.id, to: lead.id, text: 'Add a pricing page', goal: { doneWhen: 'the tests pass' } })
      const saved = JSON.parse(fs.readFileSync(chats, 'utf8')).find((x: { id: string }) => x.id === chat.id)
      check('the active goal is on disk before send returns', saved?.goal?.status === 'active' && saved.goal.id === chat.goal?.id)
      await c.until("the lead's transcript to be written", () => d.commits.slice(from).some(transcript), 5000)
      const first = rowsIn(d.commits.slice(from).find(transcript)!.text)
      check("through the app: the first write of the lead's transcript after a goal is sent holds the goal's row", first.some((r) => r.kind === 'user' && r.text === 'Add a pricing page') && first.some((r) => r.kind === 'auto' && r.of === 'goal'), JSON.stringify(first.map((r) => `${r.kind}${r.of ? ':' + r.of : ''}`)))
      // An abrupt close at that instant, opened by a hub that never saw the first one.
      const copy = path.join(tmp, 'hub-crash')
      for (let k = 0; ; k++) {
        try {
          fs.rmSync(copy, { recursive: true, force: true })
          fs.cpSync(dir, copy, { recursive: true })
          break
        } catch (e) {
          if (k >= 4) throw e
        }
      }
      d.restore()
      B = await open(copy)
      const recovered = B.chats.get(chat.id)?.goal
      check('a reopened chat retains the goal and its completion criteria', recovered?.id === chat.goal?.id && recovered?.doneWhen === 'the tests pass')
      const rows: Item[] = B.openChat(chat.id).items[lead.id] || []
      check("and a close at that instant keeps the person's message and the goal's first row", rows.some((i) => i.kind === 'user') && rows.some((i) => i.kind === 'auto' && (i as { of?: string }).of === 'goal'))
    } finally {
      d.restore()
      await B?.dispose()
      await A.dispose()
    }
  }
}
