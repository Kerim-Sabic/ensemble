// The installer and the updater in 10.0: a restart that waits until the team is done, room that is asked for before a new
// version is made ready, and what the person reads about it. The installer itself runs in scripts/check-windows-*.mjs.
import fs from 'node:fs'
import { QUIET, QuietRestart, waitsFor, type UnderWay } from '../../src/main/update-quiet'
import { withRoom, type RoomKeeper } from '../../src/main/update-room'
import type { UpdateRoom } from '../../src/main/updates'
import type { UpdateStatus, UpdateWait } from '../../src/shared/types'
import { ACTION_LABEL, updateView } from '../../src/renderer/src/components/updateView'
import type { AgentRuntime, RuntimeHost, TurnInput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import type { Checks } from './ctx'

/** An agent that works until the check says it is done. */
class Slow implements AgentRuntime {
  static last?: Slow
  private host: RuntimeHost
  constructor(s: AgentSession) { this.host = s.runtimeHost(); Slow.last = this }
  send(_: TurnInput): void { this.host.emit({ type: 'progress', kind: 'thinking' }) }
  done(): void { this.host.emit({ type: 'turn-end', status: 'done', resultText: 'Hello', durationMs: 5 }) }
  async interrupt(): Promise<void> { this.done() }
  async setPermission(): Promise<void> { /* the same */ }
  dispose(): void { /* nothing runs */ }
}

const calm: UnderWay = { agents: 0, asks: 0, errand: false, idle: 60_000 }

const checks: Checks = async (c) => {
  const { check, same } = c

  // ───────────── when the team is done ─────────────
  const clock = (first: UnderWay) => {
    const s = { now: first, ready: true, restarts: 0, said: [] as (UpdateWait | null)[], next: undefined as (() => void) | undefined, fails: false }
    const q = new QuietRestart({
      now: () => { if (s.fails) throw new Error('not now'); return s.now }, ready: () => s.ready, restart: () => { s.restarts++ }, show: (w) => { s.said.push(w) },
      schedule: (fn) => { s.next = fn; return () => { s.next = undefined } },
    })
    const go = (n = 1): void => { for (let i = 0; i < n; i++) { const f = s.next; s.next = undefined; f?.() } }
    return { s, q, go }
  }
  const enough = Math.ceil(QUIET.calm / QUIET.every) + 1
  {
    const { s, q, go } = clock({ ...calm, agents: 2 })
    q.ask()
    go(50)
    same('quiet: while agents work it only waits, and says for how many', [s.restarts, s.said], [0, [{ for: 'agents', agents: 2 }]])
    s.now = { ...calm, agents: 1, asks: 1 }
    go()
    same('quiet: an open question is not cut off, and it is said that it is the person’s turn', [s.restarts, s.said.at(-1)], [0, { for: 'you', agents: 1 }])
    s.now = calm
    go(2)
    s.now = { ...calm, agents: 1 }
    go()
    s.now = calm
    go(enough - 2)
    same('quiet: the moment between two agents does not count, the calm starts again', s.restarts, 0)
    go(3)
    same('quiet: after a while without anybody at work it restarts, once', [s.restarts, q.on, s.next, s.said.at(-1)], [1, false, undefined, null])
  }
  {
    const { s, q, go } = clock({ ...calm, idle: 0 })
    q.ask()
    go(100)
    same('quiet: not under the hands of somebody who types', [s.restarts, s.said.at(-1)], [0, { for: 'moment' }])
    s.now = calm
    go()
    same('quiet: then at the first pause', s.restarts, 1)
  }
  {
    const { s, q, go } = clock({ ...calm, agents: 1 })
    q.ask()
    q.forget()
    s.now = calm
    go(enough + 3)
    same('quiet: taken back, it does not come', [s.restarts, s.said.at(-1), s.next], [0, null, undefined])
  }
  {
    const { s, q, go } = clock(calm)
    s.ready = false
    q.ask()
    go(enough + 3)
    const before = s.restarts
    s.ready = true
    go(enough)
    same('quiet: with a newer version still on its way it waits for that one', [before, s.restarts], [0, 1])
  }
  {
    const { s, q, go } = clock(calm)
    s.fails = true
    q.ask()
    go(enough + 3)
    same('quiet: what cannot be known is not taken for quiet', [s.restarts, q.on], [0, true])
    q.forget()
  }
  same('quiet: what it waits for, the person first', [waitsFor({ agents: 3, asks: 1, errand: true, idle: 0 }), waitsFor({ agents: 3, asks: 0, errand: true, idle: 0 }), waitsFor({ ...calm, errand: true }), waitsFor(calm)], [{ for: 'you', agents: 1 }, { for: 'agents', agents: 3 }, { for: 'errand' }, null])

  // ───────────── with the real team ─────────────
  {
    const { hub } = await c.freshHub('setup100')
    hub.buildRuntime = (s: AgentSession) => new Slow(s)
    try {
      same('team: nobody at work is nothing under way', hub.underWayNow(), { agents: 0, asks: 0, errand: false })
      const chat = hub.createChat({ cwd: c.work, title: 'Busy for the update' })
      const lead = (hub as unknown as { lead(chat: unknown): { id: string } }).lead(chat)
      hub.send({ chatId: chat.id, to: lead.id, text: 'Say hello' })
      await c.until('somebody is at work', () => !!Slow.last && hub.underWayNow().agents > 0, 10_000)
      same('team: a reply under way counts', hub.underWayNow(), { agents: 1, asks: 0, errand: false })
      Slow.last!.done()
      await c.until('they are done', () => hub.underWayNow().agents === 0, 10_000)
      same('team: and not any more once it is done', hub.underWayNow().agents, 0)
    } finally {
      await hub.dispose()
    }
  }

  // ───────────── room ─────────────
  {
    const lack = (drive: string): UpdateRoom => ({ drive, free: 1, needed: 2_000_000_000 })
    let given = 0
    const run = async (lacks: (UpdateRoom | null)[], storage?: RoomKeeper['room']) => {
      let asked = 0
      let free = (): void => {}
      const list = [...lacks]
      const keeper = storage && { room: (o: Parameters<RoomKeeper['room']>[0]) => { asked++; return storage(o) } }
      const room = await withRoom(keeper, async () => (list.length > 1 ? list.shift()! : list[0]), 'x', (f) => { free = f })
      const early = given
      free()
      free()
      return { room, asked, early }
    }
    const gives = async () => ({ ok: true, done: () => { given++ } })
    same('room: with enough of it nothing is asked for or cleared away', [await run([null], gives), given], [{ room: true, asked: 0, early: 0 }, 0])
    const made = await run([lack('C:\\'), null], gives)
    same('room: short of it, storage makes some, and gets the promise back once, afterwards', [made.room, made.asked, made.early, given], [true, 1, 0, 1])
    same('room: a promise is not room, the drive has the last word', (await run([lack('C:\\')], gives)).room, false)
    same('room: storage that has none left ends it at once', [(await run([lack('C:\\')], async () => ({ ok: false }))).asked, (await run([lack('C:\\')], async () => { throw new Error('gone') })).room], [1, false])
    same('room: without that part of the app it is as in 9.0', [(await run([lack('C:\\')])).room, (await run([null])).room], [false, true])
  }

  // ───────────── words ─────────────
  const ready: UpdateStatus = { state: 'ready', version: '10.1.0', quick: true }
  const busy = updateView(ready, { working: 2 })
  same('words: with agents at work the first choice is to wait for them', [busy.actions, ACTION_LABEL[busy.actions[0]]], [['quiet', 'restart', 'later', 'releases'], 'When the team is done'])
  same('words: with nobody at work nothing changes', updateView(ready, { working: 0 }).actions, ['restart', 'later', 'releases'])
  check('words: seconds are promised only when it is ready beside', /few seconds/.test(busy.detail) && !/seconds/.test(updateView({ ...ready, quick: undefined }, { working: 1 }).detail))
  const waiting = (wait: UpdateWait) => updateView({ ...ready, wait }, { working: 1, later: '10.1.0' })
  same('words: once asked for, it says what it waits for, and can be taken back', [waiting({ for: 'agents', agents: 1 }).detail, waiting({ for: 'agents', agents: 3 }).detail, waiting({ for: 'you', agents: 1 }).detail, waiting({ for: 'errand' }).detail, waiting({ for: 'agents', agents: 1 }).actions, waiting({ for: 'agents', agents: 1 }).card], [
    'Restarts when the agent at work is done.', 'Restarts when the 3 agents at work are done.', 'Restarts once you have answered the agent that is waiting for you.', 'Restarts when the Operator’s errand is done.', ['restart', 'stay'], true])

  // ───────────── what the installer carries ─────────────
  const pack = fs.readFileSync('electron-builder.yml', 'utf8')
  check('installer: type declarations, a third of its files, stay out of it', ['d.ts', 'd.mts', 'd.cts'].every((x) => pack.includes(`- "!**/*.${x}"`)))
}
export default checks
