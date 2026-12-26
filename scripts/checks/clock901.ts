// 9.0.1: the time limit of a task counts the work, not the waiting. A task that waited for the person, for another agent,
// for one long command or for a computer asleep is not told to wrap up, let alone stopped; what was really worked is kept
// through a restart and a move to another account; and work that goes on without end is still told, then stopped.
// The agents are silent ones that this file speaks for, and hours pass by setting the clock ahead. Invented names, temp folders.
import fs from 'node:fs'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { TASK_LIMITS } from '../../src/shared/runaway'
import type { Account, Chat, Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Inside = { session(c: Chat, a: Account): AgentSession; assign(c: Chat, from: Account, t: { to: string; title: string; brief: string }): Promise<unknown> }
const inside = (h: Hub): Inside => h as unknown as Inside
const MIN = 60_000
const HOUR = 60 * MIN

export default async function clock901(c: Ctx): Promise<void> {
  const { check, same } = c
  const real = Date.now
  let ahead = 0
  Date.now = () => real() + ahead
  const hubs: Hub[] = []
  try {
    const words: { who: string; text: string }[] = []
    const quiet = (hub: Hub): Hub => {
      hubs.push(hub)
      hub.settings.taskLimits = { ...hub.settings.taskLimits, minutes: 120 }
      hub.buildRuntime = (s): AgentRuntime => ({
        send: (i: TurnInput) => void words.push({ who: s.key, text: i.text }),
        steer: (i: TurnInput) => { words.push({ who: s.key, text: i.text }); return true },
        steersAtStep: true,
        interrupt: async () => s.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 }),
        setPermission: async () => {},
        dispose: () => {},
      })
      return hub
    }
    const { hub, dataDir } = await c.freshHub('clock901')
    quiet(hub)
    const [lead, mate] = hub.accounts.accounts.filter((a) => a.provider === 'claude')

    /** An agent at work on a task, and what it does. */
    const at = (h: Hub, chat: Chat, who: Account) => {
      const s = inside(h).session(chat, who)
      const emit = (ev: RuntimeEvent): void => s.emit(ev)
      let n = 0
      const id = (): string => `s-${chat.id}-${real()}-${++n}`
      const me = {
        s, emit, id,
        task: (): Task => h.tasksOf(chat.id)[0],
        open: (): boolean => me.task().status === 'running',
        /** The model at work, heard of twice a minute. */
        think: (min: number): void => { for (let i = 0; i < min * 2; i++) { emit({ type: 'progress', kind: 'thinking' }); ahead += MIN / 2 } emit({ type: 'progress', kind: 'thinking' }) },
        step: (ms = 1000, name = 'Read', input: unknown = { file_path: `C:/x/${++n}.md` }): void => {
          const t = id()
          emit({ type: 'tool-start', id: t, name, input })
          ahead += ms
          emit({ type: 'tool-end', id: t, isError: false, output: 'ok' })
        },
        told: (): string[] => words.filter((w) => w.who === s.key && /From Ensemble, not from the person/.test(w.text)).map((w) => w.text),
        fine: (): boolean => me.open() && !me.task().nearLimit && !me.told().length,
        state: (): string => JSON.stringify({ status: me.task().status, near: me.task().nearLimit?.what, worked: Math.round((me.task().workedMs || 0) / MIN), result: me.task().result?.slice(0, 160) }),
      }
      return me
    }
    const give = async (): Promise<ReturnType<typeof at> & { chat: Chat }> => {
      const chat = hub.createChat({ cwd: c.work })
      if (hub.lead(chat)?.id !== lead.id) await hub.setChatLead(chat.id, lead.id)
      void inside(hub).assign(chat, lead, { to: mate.name, title: 'Tidy the garden plan', brief: 'Look at every bed of the plan and tidy it.' })
      await c.until('the task to run', () => hub.tasksOf(chat.id)[0]?.status === 'running' && inside(hub).session(chat, mate).busy, 10_000)
      const a = at(hub, chat, mate)
      a.think(1)
      a.step()
      return { ...a, chat }
    }
    const minutes = (t: Task): number => Math.round((t.workedMs || 0) / MIN)

    // Waiting is not work.
    {
      const a = await give()
      const answer = a.s.askPermission({ toolName: 'Bash', title: 'Run a command', input: { command: 'npm run deploy' }, canRemember: false, signal: new AbortController().signal })
      const ask = (): Extract<Item, { kind: 'permission' }> | undefined => a.s.items.find((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission' && i.status === 'pending')
      await c.until('the request', () => !!ask(), 10_000)
      ahead += 5 * HOUR
      a.emit({ type: 'progress', kind: 'thinking' })
      hub.respondPermission(ask()!.requestId, 'allow')
      await answer
      a.step()
      check('five hours until the person answers are not counted', a.fine() && minutes(a.task()) <= 3, a.state())
      await hub.stop(a.chat.id)
    }
    {
      const a = await give()
      a.step(3 * HOUR, 'mcp__team__ask', { to: 'Juno', question: 'Which bed first?' })
      a.step()
      // The same, written out by the model first and sent then.
      const t = a.id()
      a.emit({ type: 'tool-start', id: t, name: 'mcp__team__ask' })
      a.emit({ type: 'progress', kind: 'tool' })
      a.emit({ type: 'tool-input', id: t, input: { to: 'Juno', question: 'And then?' } })
      ahead += 3 * HOUR
      a.emit({ type: 'tool-end', id: t, isError: false, output: 'The roses.' })
      a.step()
      check('six hours until another agent answers are not counted', a.fine() && minutes(a.task()) <= 3, a.state())
      await hub.stop(a.chat.id)
    }
    {
      const a = await give()
      const t = a.id()
      a.emit({ type: 'tool-start', id: t, name: 'Bash', input: { command: 'npm run build' } })
      for (let i = 0; i < 180; i++) { ahead += MIN; a.emit({ type: 'tool-heartbeat', id: t }) }
      a.emit({ type: 'tool-end', id: t, isError: false, output: 'built' })
      a.step()
      check('one command of three hours counts for two minutes', a.fine() && minutes(a.task()) <= 5, a.state())
      await hub.stop(a.chat.id)
    }
    {
      const a = await give()
      a.think(2)
      ahead += 9 * HOUR
      a.think(2)
      a.step()
      check('a computer asleep for nine hours in the middle of a thought adds nothing much', a.fine() && minutes(a.task()) <= 9, a.state())
      for (let i = 0; i < 180; i++) { a.emit({ type: 'status', text: `Connection hiccup, retrying (${i}/200)`, waiting: true } as RuntimeEvent); ahead += MIN }
      a.step()
      check('three hours of trying a lost connection again add nothing either', a.fine() && minutes(a.task()) <= 9, a.state())
      await hub.stop(a.chat.id)
    }

    // Work is: told at 80 %, with room to save and report; stopped at the limit when it goes on.
    {
      const a = await give()
      let toldAt = 0
      for (let i = 0; i < 30 && !toldAt; i++) {
        a.think(3)
        a.step(MIN)
        ahead += i % 5 ? 0 : HOUR
        a.step()
        if (a.task().nearLimit) toldAt = minutes(a.task())
      }
      check('told once at 80 % of the time worked, whatever was waited between', toldAt >= 96 && toldAt <= 103 && a.told().length === 1 && /\d+ of 120 minutes of work used/.test(a.told()[0]) && a.open(), `${toldAt} ${a.state()}`)
      a.step()
      a.emit({ type: 'text-start', id: 'last' })
      a.emit({ type: 'text-end', id: 'last', text: 'Outcome: partial. Nine of twelve beds are tidy.' })
      a.emit({ type: 'turn-end', status: 'done', resultText: 'Outcome: partial. Nine of twelve beds are tidy.', durationMs: 1 })
      await c.until('the report', () => !a.open(), 10_000)
      check('and one that was told can still save and report, and is not stopped by the app', !a.task().stopped && /^Outcome: partial/.test(a.task().result || ''), a.state())
    }
    for (const [what, turn] of [
      ['thinks and reads', (a: ReturnType<typeof at>) => { a.think(1); a.step(MIN) }],
      ['has a helper that does', (a: ReturnType<typeof at>) => { const t = a.id(); a.emit({ type: 'tool-start', id: t, name: 'Read', input: { file_path: `C:/y/${t}.md` }, parentId: 'helper' }); ahead += MIN; a.emit({ type: 'tool-end', id: t, isError: false, output: 'ok' }); ahead += MIN }],
    ] as [string, (a: ReturnType<typeof at>) => void][]) {
      const a = await give()
      if (what.includes('helper')) a.emit({ type: 'tool-start', id: 'helper', name: 'Agent', input: { description: 'sweep the beds' } })
      const halted = (): boolean => !!(a.s as unknown as { haltWhy?: string | null }).haltWhy || !a.open()
      let turns = 0
      while (turns < 200 && !halted()) { turns++; turn(a) }
      await c.until('the app to stop it', () => !a.open(), 10_000)
      check(`work without end is stopped at the limit: one that ${what}`, a.task().stopped === 'limit' && turns >= 55 && turns <= 75 && /it worked for 1[23]\d minutes \(the limit is 120 minutes of work\)/.test(a.task().result || ''), `${turns} turns ${a.state()}`)
    }

    // What was worked goes with the task to another account.
    {
      const a = await give()
      a.think(100)
      a.step()
      check('told before it moves', !!a.task().nearLimit && a.open(), a.state())
      const before = minutes(a.task())
      a.emit({ type: 'turn-end', status: 'error', reason: 'limit', resultText: '', durationMs: 1, error: 'Out of allowance.' })
      await c.until('the task to move', () => a.task().to !== mate.id && a.open(), 10_000)
      const b = at(hub, a.chat, hub.accounts.get(a.task().to)!)
      ahead += 4 * HOUR
      b.step()
      check('moved to another account it keeps the time worked, not the hours between', before >= 100 && minutes(b.task()) >= before && minutes(b.task()) <= before + 4 && b.open(), `${before} ${b.state()}`)
      check('and its new owner is told how little is left', b.told().length === 1 && /1\d\d of 120 minutes of work used/.test(b.told()[0]), b.told().join('\n'))
      await hub.stop(a.chat.id)
    }

    // What was worked is written now and then. That is no news: a disk that is full just then pauses nobody.
    {
      const a = await give()
      a.task().handoff = { attempt: 1 } as unknown as Task['handoff']
      const writes = hub as unknown as { handoffStore: { save(): boolean; snapshot(): boolean } }
      const { save, snapshot } = writes.handoffStore
      Object.assign(writes.handoffStore, { save: () => false, snapshot: () => false })
      try {
        for (let i = 0; i < 12; i++) { a.think(1); a.step() }
        check('a full disk while the time worked is written pauses no protected task', a.fine() && minutes(a.task()) >= 12, a.state())
      } finally {
        Object.assign(writes.handoffStore, { save, snapshot })
        delete a.task().handoff
      }
      await hub.stop(a.chat.id)
    }

    // And through a restart, also when the app is closed in the middle of a reply.
    const a = await give()
    a.think(60)
    a.step()
    a.think(20)
    const old = await give()
    old.step()
    const cut = await give()
    await hub.dispose()
    // Cut off under 9.0.0 already, and not picked up again before the update.
    const cutFile = path.join(dataDir, 'chats', cut.chat.id, 'tasks.json')
    const cutList = JSON.parse(fs.readFileSync(cutFile, 'utf8')) as Task[]
    delete cutList[0].workedMs
    Object.assign(cutList[0], { status: 'interrupted', nearLimit: { to: mate.id, at: Date.now(), what: '97 of 120 minutes used', steps: 3 } })
    fs.writeFileSync(cutFile, JSON.stringify(cutList))
    const file = path.join(dataDir, 'chats', old.chat.id, 'tasks.json')
    const list = JSON.parse(fs.readFileSync(file, 'utf8')) as Task[]
    // As 9.0.0 left one behind: no time worked, and told by the clock on the wall.
    delete list[0].workedMs
    Object.assign(list[0], { status: 'running', finishedAt: undefined, startedAt: Date.now() - 10 * HOUR, nearLimit: { to: mate.id, at: Date.now(), what: '119 of 120 minutes used', steps: 3 } })
    fs.writeFileSync(file, JSON.stringify(list))
    ahead += 12 * HOUR
    const h2 = quiet(new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} }))
    await h2.start()
    await h2.accounts.refresh()
    const again = async (chatId: string): Promise<ReturnType<typeof at>> => {
      await h2.resumeChat(chatId)
      await c.until('the task to go on', () => h2.tasksOf(chatId)[0].status === 'running', 10_000)
      return at(h2, h2.chats.get(chatId)!, h2.accounts.get(mate.id)!)
    }
    const kept = minutes(h2.tasksOf(a.chat.id)[0])
    check('the time worked is on disk after a restart, the reply it was closed in with it', kept >= 80 && kept <= 84, String(kept))
    words.length = 0
    const b = await again(a.chat.id)
    b.step()
    check('twelve hours of the app being closed are not counted', b.fine() && minutes(b.task()) <= kept + 3, b.state())
    b.think(17)
    b.step()
    check('and the clock goes on from there: told at 80 % of both together', /\d+ of 120 minutes of work used/.test(b.task().nearLimit?.what || '') && b.open(), b.state())
    const o = await again(old.chat.id)
    o.step()
    check('a task saved by 9.0.0 loads, starts its clock anew and is neither stopped nor taken for told', o.fine() && minutes(o.task()) <= 3, o.state())
    same('one that 9.0.0 had told and cut off is told anew as well', h2.tasksOf(cut.chat.id)[0].nearLimit, undefined)
    same('240 minutes of work are the usual limit', TASK_LIMITS.minutes, 240)
  } finally {
    for (const h of hubs) await h.dispose()
    Date.now = real
  }
}
