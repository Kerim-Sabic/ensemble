// "Sometimes when I click Stop all it still shows model working or agent working even though it isn't" (t165, 2026-12-20).
// Stop all on one chat, with agents whose programs misbehave the ways real ones do: a stop call that never returns or
// throws, a program that only exits, one that never says it ended, and one that ends and then keeps talking. Every
// display of "working" (title bar, sidebar, team list, run details, Mission control) is counted from the agent states the
// hub sends, so this counts those, the way the window does. Scripted runtimes and invented names only.
import type { AgentSession, RunSpec } from '../../src/main/session'
import { stoppable } from '../../src/main/hub'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TurnInput } from '../../src/main/providers/types'
import type { Account, AgentState, HubEvent, Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Mode = 'normal' | 'late' | 'hang' | 'throw' | 'exit' | 'silent'
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A program that does as its mode says when told to stop. */
class Fake implements AgentRuntime {
  static all: Fake[] = []
  sent: TurnInput[] = []
  disposed = false
  readonly host: RuntimeHost
  constructor(public s: AgentSession, public mode: Mode) { this.host = s.runtimeHost(); Fake.all.push(this) }
  say(ev: RuntimeEvent): void { if (!this.disposed) this.host.emit(ev) }
  send(input: TurnInput): void {
    this.sent.push(input)
    this.say({ type: 'session', sessionId: 'demo', model: this.s.account.model || undefined })
    this.say({ type: 'progress', kind: 'thinking' })
    this.say({ type: 'tool-start', id: `t-${this.sent.length}-${Math.random()}`, name: 'Bash', input: { command: 'build the Northwind report' } })
  }
  steer(): boolean { return false }
  async interrupt(): Promise<void> {
    const stopped: RuntimeEvent = { type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }
    switch (this.mode) {
      case 'hang': return new Promise<void>(() => {})
      case 'throw': throw new Error('the stop call failed')
      case 'exit': this.say({ type: 'exit', error: 'gone' }); return
      case 'silent': return
      case 'late':
        this.say(stopped)
        // It said it ended, then keeps talking: a tool, words, a status line and a question, some time later.
        setTimeout(() => {
          this.say({ type: 'tool-start', id: 'late-tool', name: 'Bash', input: { command: 'late' } })
          this.say({ type: 'progress', kind: 'writing' })
          this.say({ type: 'text-start', id: 'late-text' })
          this.say({ type: 'status', text: 'Still going' })
          this.say({ type: 'tool-end', id: 'late-tool', output: 'late', isError: false })
          void this.s.askPermission({ toolName: 'Bash', title: 'Run a late command', input: {}, canRemember: false, signal: new AbortController().signal })
        }, 40)
        return
      default: this.say(stopped)
    }
  }
  async setPermission(): Promise<void> {}
  finish(): void { this.say({ type: 'turn-end', status: 'done', resultText: 'ok', durationMs: 1 }) }
  dispose(): void { this.disposed = true }
}

export default async function stopall(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub } = await c.freshHub('stopall')
  const original = hub.buildRuntime
  // What the window holds: the last agent state the hub sent for each chat and agent.
  const ui = new Map<string, AgentState>()
  const emit = hub.emit.bind(hub)
  hub.emit = (ev: HubEvent) => {
    if (ev.type === 'agent') ui.set(`${ev.state.chatId}:${ev.state.accountId}`, ev.state)
    emit(ev)
  }
  const busy = (st?: AgentState): boolean => !!st && st.phase !== 'idle' && st.phase !== 'error'
  const workingIn = (chatId: string): number => [...ui.values()].filter((st) => st.chatId === chatId && busy(st)).length
  const ends = new Map<string, number>()
  const onTurnEnd = hub.onTurnEnd.bind(hub)
  hub.onTurnEnd = (s, p, ev) => {
    ends.set(s.key, (ends.get(s.key) || 0) + 1)
    onTurnEnd(s, p, ev)
  }
  const modes = new Map<string, Mode>()
  try {
    hub.buildRuntime = (s: AgentSession, _run?: RunSpec) => new Fake(s, modes.get(s.key) || 'normal')
    const team = hub.accounts.accounts.filter((a) => a.enabled && !a.spawned)
    check('the demo team has four agents to stop', team.length >= 4, `${team.length}`)
    const [lead, b, d, e] = team as [Account, Account, Account, Account]
    const chat = hub.createChat({ cwd: c.work, title: 'Northwind launch' })
    const other = hub.createChat({ cwd: c.work, title: 'Harbor Audio' })
    await hub.setChatLead(chat.id, lead.id)
    await hub.setChatLead(other.id, lead.id)
    const s = (a: Account, ch = chat) => hub['session'](ch, a) as AgentSession
    modes.set(s(lead).key, 'late')
    modes.set(s(b).key, 'hang')
    modes.set(s(d).key, 'throw')
    modes.set(s(e).key, 'exit')
    for (const a of [lead, b, d, e]) hub.send({ chatId: chat.id, to: a.id, text: `Draft part of the Northwind launch plan (${a.name})` })
    // The same person (account) at work in another chat: Stop all here must leave it alone.
    hub.send({ chatId: other.id, to: lead.id, text: 'Mix the Harbor Audio intro' })
    // A message waiting behind the lead, a task waiting for a teammate, and a note held with a wake-up timer.
    hub.send({ chatId: chat.id, to: lead.id, text: 'Then send me the summary' })
    const queuedTask = hub['assign'](chat, lead, { to: b.name, title: 'Check the Northwind numbers', brief: 'Check the numbers in the plan.' }) as string
    hub['hold'](chat, d, { text: 'A note from the team', itemIds: [] })
    // A helper the lead started, at work on its task.
    const spawned = String(hub['spawn'](chat, lead, { name: 'Ada', role: 'checks the totals', title: 'Add up the Northwind totals', brief: 'Add up the totals in the plan.' }))
    const helperTask = (hub.tasksOf(chat.id) as Task[]).find((t) => t.title === 'Add up the Northwind totals')
    const helper = helperTask ? hub.accounts.get(helperTask.to) : undefined
    await c.until('everyone is at work', () => [lead, b, d, e].every((a) => s(a).busy) && s(lead, other).busy && !!helper && s(helper).busy, 3000)
    same('the window shows five at work here (with the helper) and one elsewhere', [workingIn(chat.id), workingIn(other.id)], [5, 1], spawned)
    // A task shown as running whose agent is on something else (its reply was replaced): nothing would ever end it.
    const orphan = hub['assign'](chat, lead, { to: e.name, title: 'Proofread the Northwind plan', brief: 'Proofread it.' }) as string
    const stray = (hub.tasksOf(chat.id) as Task[]).find((t) => t.title === 'Proofread the Northwind plan')
    if (stray) { s(e).dequeueTask(stray.id); stray.status = 'running'; stray.startedAt = Date.now() }
    // A team tool still waiting when Stop all comes (a question to a teammate, a video being watched).
    let toolSignal: AbortSignal | undefined
    const waitingTool = stoppable(s(lead), { name: 'ask', description: 'demo', schema: {}, run: (_a, sig) => { toolSignal = sig; return new Promise(() => {}) } })
    const pendingTool = waitingTool.run({})
    const oldHost = Fake.all.find(f => f.s === s(lead) && !f.disposed)!.host
    // An in-process provider can still have a callback, even after its HTTP route went away.
    let executions = 0
    const originalTool = stoppable(s(lead), { name: 'message', description: 'demo', schema: {}, run: async () => {
      executions++
      return 'ran'
    } })
    const cancelled = new AbortController()
    cancelled.abort()
    await originalTool.run({}, cancelled.signal)
    same('a cancelled tool call cannot start its work', executions, 0)
    executions = 0
    const turnsBefore = [lead, b, d, e].map((a) => s(a).items.filter((i) => i.kind === 'turn').length)

    // The address the lead's program calls the team's tools on, as a real program is given it.
    const toolUrl = hub['toolServer'].register(s(lead).key, hub['toolsFor'](s(lead))) as string | undefined
    const list = (url: string): Promise<number> => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }).then((r) => r.status, () => -1)
    const before = toolUrl ? await list(toolUrl) : 0
    const t0 = Date.now()
    await Promise.race([hub.stop(chat.id), pause(3000)])
    const took = Date.now() - t0
    check('Stop all returns promptly even when a stop call hangs or throws', took < 1000, `${took} ms`)
    await pause(250)
    same('nothing shows as working here after Stop all, and the other chat still does', [workingIn(chat.id), workingIn(other.id)], [0, 1])
    check('every agent here is settled, the helper too', [lead, b, d, e].every((a) => !s(a).busy) && hub['sessionsOf'](chat.id).every((x: AgentSession) => !x.busy))
    const answer = await Promise.race([pendingTool, pause(100).then(() => null)])
    check('a team tool still waiting is answered at once, and told to stop', !!answer && typeof answer !== 'string' && /Stopped/.test(answer.text) && toolSignal?.aborted === true)
    check('the same account keeps working in the other chat', s(lead, other).busy)
    await originalTool.run({})
    same('a late callback cannot start work after Stop all', executions, 0)
    const newTool = stoppable(s(lead), { name: 'roster', description: 'demo', schema: {}, run: async () => 'fresh' })
    same('a newly issued tool is not bound to the cancelled program', await newTool.run({}), 'fresh')
    executions = 0
    same('each stopped reply ends once', [lead, b, d, e].map((a) => ends.get(s(a).key) || 0), [1, 1, 1, 1])
    same('one closing row each', [lead, b, d, e].map((a, i) => s(a).items.filter((x) => x.kind === 'turn').length - turnsBefore[i]), [1, 1, 1, 1])
    const rows = (a: Account): Item[] => s(a).items
    check('no tool row or text is left spinning', [lead, b, d, e].every((a) => !rows(a).some((i) => (i.kind === 'tool' && i.status === 'running') || ('streaming' in i && i.streaming))))
    check('late words after the end are not shown as a new step', !rows(lead).some((i) => i.id === 'late-tool' || i.id === 'late-text'))
    check('no question or OK is left pending', [lead, b, d, e].every((a) => !rows(a).some((i) => (i.kind === 'permission' || i.kind === 'question') && i.status === 'pending')))
    const tasks = (hub.tasksOf(chat.id) as Task[]).filter((t) => t.status === 'queued' || t.status === 'running')
    same('no task in this chat is left queued or running', tasks.map((t) => t.title), [])
    check('a running task nobody was on is closed too', !!orphan && stray?.status === 'cancelled')
    check('the waiting task was cancelled', typeof queuedTask === 'string' && (hub.tasksOf(chat.id) as Task[]).some((t) => t.title === 'Check the Northwind numbers' && t.status === 'cancelled'))
    const waiting = rows(lead).find((i) => i.kind === 'user' && i.text === 'Then send me the summary') as Extract<Item, { kind: 'user' }>
    check('the waiting message is kept, marked not sent', waiting?.unsent === true && !waiting.queued)
    check('a note held for later does not wake anyone after Stop all', !hub['waitTimers'].has(s(d).key))
    const sentBefore = Fake.all.reduce((n, f) => n + f.sent.length, 0)
    await pause(200)
    same('nothing starts again by itself', Fake.all.reduce((n, f) => n + f.sent.length, 0), sentBefore)
    same('still nothing working here a little later', workingIn(chat.id), 0)

    // A late tool call from a stopped program is refused, and a late question is not put to the person.
    const after = toolUrl ? await list(toolUrl) : 0
    check('a stopped program can no longer call the team’s tools (its address stops answering)', !!toolUrl && before === 200 && after === 404, `${toolUrl ? 'url' : 'no url'} ${before} -> ${after}`)
    const asked = await Promise.race([s(b).askPermission({ toolName: 'Bash', title: 'Late', input: {}, canRemember: false, signal: new AbortController().signal }), pause(500).then(() => null)])
    check('a question from a stopped program is answered no at once', asked?.decision === 'deny' && !busy(ui.get(s(b).key)))

    // Stop all again, twice at once: nothing more happens.
    await Promise.all([hub.stop(chat.id), hub.stop(chat.id)])
    same('stopping again adds no completions', [lead, b, d, e].map((a) => ends.get(s(a).key) || 0), [1, 1, 1, 1])

    // Fresh work right after Stop all: it runs, and nothing from the stopped reply lands on it.
    hub.send({ chatId: chat.id, to: lead.id, text: 'Start over with the Northwind outline' })
    await c.until('the new reply runs', () => s(lead).busy, 2000)
    check('a new message right after Stop all starts at once', s(lead).busy && workingIn(chat.id) === 1)
    check('the quiet time after Stop all does not mute the new reply', !hub['quiet'].has(chat.id))
    const stale = await originalTool.run({})
    check('a retained tool callback cannot run on the next reply', executions === 0 && typeof stale !== 'string' && !!stale.isError)
    // Simulate callbacks already in flight when dispose ran. Do not rely on the provider to swallow them.
    const previousRows = s(lead).items.length
    const late = new AbortController()
    const question = oldHost.askQuestion([], late.signal)
    const permission = oldHost.askPermission({ toolName: 'Bash', title: 'Late request', input: {}, canRemember: false, signal: late.signal })
    late.abort()
    await Promise.all([question, permission])
    same('the old provider cannot ask a question or request permission on the next reply', s(lead).items.length, previousRows)
    oldHost.emit({ type: 'tool-start', id: 'retained-tool', name: 'Read', input: {} })
    check('a stopped provider cannot send late activity through its original host', !rows(lead).some(i => i.id === 'retained-tool'))
    oldHost.emit({ type: 'turn-end', status: 'done', resultText: 'old completion', durationMs: 1 })
    check('the old provider cannot finish a fresh reply', s(lead).busy && workingIn(chat.id) === 1)
    const stoppedRuntime = Fake.all.find((f) => f.s === s(lead) && f.mode === 'late')!
    stoppedRuntime.say({ type: 'tool-start', id: 'ghost-tool', name: 'Bash', input: {} })
    stoppedRuntime.say({ type: 'turn-end', status: 'done', resultText: 'ghost', durationMs: 1 })
    check('the stopped program cannot touch or end the new reply', s(lead).busy && !rows(lead).some((i) => i.id === 'ghost-tool'))
    const fresh = Fake.all.filter((f) => f.s === s(lead) && !f.disposed).at(-1)!
    check('the new reply runs on a fresh program', fresh !== stoppedRuntime && fresh.sent.at(-1)?.text.includes('Start over'))
    const roster2 = (hub['toolsFor'](s(lead)) as { name: string; run: (a: Record<string, unknown>) => Promise<unknown> }[]).find((t) => t.name === 'roster')
    const now = await roster2?.run({})
    check('fresh work in the same chat can use its tools', typeof now === 'string' && !/Stopped/.test(now))
    fresh.finish()
    await pause(20)
    same('it ends normally', workingIn(chat.id), 0)

    // A reply that ended normally, whose program then says more: nothing lights up again.
    hub.send({ chatId: chat.id, to: d.id, text: 'One more line' })
    await c.until('a reply runs', () => s(d).busy, 2000)
    const chatty = Fake.all.filter((f) => f.s === s(d) && !f.disposed).at(-1)!
    chatty.finish()
    chatty.say({ type: 'tool-start', id: 'after-end', name: 'Bash', input: {} })
    chatty.say({ type: 'progress', kind: 'thinking' })
    chatty.say({ type: 'status', text: 'Still here' })
    await pause(1000)
    check('activity after a reply ended does not show it as working', !busy(ui.get(s(d).key)) && !s(d).busy && !rows(d).some((i) => i.id === 'after-end'))

    // Stopping one agent still only stops that one (and keeps its lead's way of cancelling what it handed out).
    hub.send({ chatId: chat.id, to: lead.id, text: 'Outline again' })
    hub.send({ chatId: chat.id, to: b.id, text: 'Numbers again' })
    modes.set(s(b).key, 'silent')
    await c.until('two at work', () => s(lead).busy && s(b).busy, 2000)
    await hub.stop(chat.id, b.id)
    await pause(250)
    check('Stop on one agent (one that never says it ended) leaves the others working', s(lead).busy && !s(b).busy && workingIn(chat.id) === 1)
    await hub.stop(chat.id)
    await hub.stop(other.id)
    await pause(250)
    same('all quiet at the end', [workingIn(chat.id), workingIn(other.id)], [0, 0])
  } finally {
    hub.buildRuntime = original
    await hub.dispose()
  }
}
