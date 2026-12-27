// The Operator inside Ensemble (OpShell, phases 2 and 3): the teammate runtime against a fake engine
// that speaks the engine's contract, the approvals in the Inbox, errands one at a time, the demo
// stand-in end to end through a hub, the IPC that never hands the window the engine's port or token,
// and no "Nod" or "n8n" anywhere a person can see except About › Licences.
//
// Nothing here starts the real engine, a model or the network (`pnpm operator-check` does the live engine).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import {
  OperatorApiError,
  type OperatorClient,
  type OperatorEngineStatus,
  type OperatorEvent,
  type OperatorMessage,
  type OperatorState,
  type OperatorTask,
  type OperatorTaskEvent,
  type OperatorTrustEntry,
  type OperatorTurn,
} from '../../src/shared/operator-api'
import { OPERATOR_ID, OPERATOR_METHODS, OPERATOR_TOOL, type OperatorHubEvent } from '../../src/shared/operator-ui'
import type { OperatorEngine } from '../../src/main/operator/engine'
import { OperatorService } from '../../src/main/operator/service'
import { operatorHandlers } from '../../src/main/operator/ipc'
import { operatorInboxWords } from '../../src/main/operator/inbox'
import { createDemoOperatorEngine } from '../../src/main/operator/demo'
import { approvalWords, cleanBrief, NO_MODEL_WORDS, OperatorRuntime, UNATTENDED_WORDS } from '../../src/main/providers/operator'
import type { PermissionAsk, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { PermissionDecision } from '../../src/shared/types'
// @ts-expect-error plain .mjs next to the other operator scripts
import { FORBIDDEN_HOSTS, FORBIDDEN_NAMES, scan } from '../operator/check-strings.mjs'

const SECRET_TOKEN = 'tok_9f2c1e7b4a_never_in_the_window'
const SECRET_PORT = 47613

// ------------------------------------------------------------------ a fake engine
// The shapes below are the engine's own (vendor/operator/src/shared/contracts.ts, src/server/tasks.ts),
// trimmed to what src/shared/operator-api.ts pins.

class FakeEngine implements OperatorEngine {
  st: OperatorEngineStatus = { state: 'stopped', restarts: 0 }
  failWith: string | null = null
  llmReady = true
  messages: OperatorMessage[] = []
  turns: OperatorTurn[] = []
  tasks: OperatorTask[] = []
  events: Record<string, OperatorTaskEvent[]> = {}
  entries: OperatorTrustEntry[] = []
  sent: string[] = []
  answers: Array<{ id: string; approved: boolean }> = []
  stops: string[] = []
  rejectSendWith: OperatorApiError | null = null
  private subs = new Set<(e: OperatorEvent) => void>()
  private statusListeners = new Set<(s: OperatorEngineStatus) => void>()
  private n = 0

  id(p: string): string {
    return `${p}-${++this.n}`
  }
  emit(e: OperatorEvent): void {
    for (const s of this.subs) s(e)
  }
  refresh(): void {
    this.emit({ type: 'refresh' })
  }
  private set(next: Partial<OperatorEngineStatus>): void {
    this.st = { ...this.st, ...next }
    for (const l of this.statusListeners) l({ ...this.st })
  }
  async start(): Promise<OperatorEngineStatus> {
    if (this.failWith) {
      this.set({ state: 'failed', error: this.failWith })
      throw new OperatorApiError('server', this.failWith)
    }
    // The real engine has a port and a process; neither may reach the window.
    this.set({ state: 'ready', port: SECRET_PORT, pid: 4242, readyMs: 2300, host: 'child-process' })
    return { ...this.st }
  }
  async stop(): Promise<void> {
    this.set({ state: 'stopped', port: undefined, pid: undefined })
  }
  status(): OperatorEngineStatus {
    return { ...this.st }
  }
  onStatus(l: (s: OperatorEngineStatus) => void): () => void {
    this.statusListeners.add(l)
    return () => this.statusListeners.delete(l)
  }
  computerReady(): void {}
  computerFailed(): void {}
  client(): OperatorClient {
    if (this.st.state !== 'ready') throw new OperatorApiError('not_ready', 'The Operator is not running.')
    const e = this
    return {
      async health() {
        return { ok: true }
      },
      async state(): Promise<OperatorState> {
        return {
          threadId: 'thread-1',
          messages: e.messages.map((m) => ({ ...m, approval: m.approval && { ...m.approval } })),
          turns: e.turns.map((t) => ({ ...t })),
          tasks: e.tasks.map((t) => ({ ...t })),
          configuration: { provider: e.llmReady ? 'openai' : 'unconfigured', model: e.llmReady ? 'gpt-test' : 'Unconfigured', llmReady: e.llmReady, modelReconnect: false, integrationsReady: false },
        }
      },
      async send(input) {
        if (e.rejectSendWith) throw e.rejectSendWith
        if (!e.llmReady) throw new OperatorApiError('no_model', 'No model is connected.', 503)
        e.sent.push(input.text)
        const turn: OperatorTurn = { id: e.id('turn'), status: 'running', source: 'user', createdAt: new Date().toISOString() }
        e.turns.push(turn)
        const m: OperatorMessage = { id: input.clientMessageId || e.id('msg'), role: 'user', text: input.text, turnId: turn.id, createdAt: new Date().toISOString() }
        e.messages.push(m)
        return { threadId: 'thread-1', turnId: turn.id, messageId: m.id }
      },
      async answerApproval(id, approved) {
        e.answers.push({ id, approved })
        return { threadId: 'thread-1', turnId: e.id('turn'), messageId: e.id('msg') }
      },
      async stopAll() {
        e.stops.push('all')
      },
      async tasks() {
        return e.tasks.map((t) => ({ ...t }))
      },
      async task(id) {
        const t = e.tasks.find((x) => x.id === id)
        if (!t) throw new OperatorApiError('not_found', 'Not found', 404)
        return { task: { ...t }, events: e.events[id] || [] }
      },
      async stopTask(id) {
        e.stops.push(id)
      },
      async memory() {
        return { saving: true, sensitive: false, notes: [], archive: [], skills: [] }
      },
      async trust() {
        return {
          entries: e.entries,
          next: null,
          week: { things: 1, actions: 2, spentUsd: 0.5, planUsd: 0 },
          month: { start: '2026-12-01', days: 31, elapsedDays: 7, spentUsd: 3.1, forecastUsd: 13.7, planUsd: 0, daily: [1, 2.1], unpriced: false },
          limit: { monthlyUsd: 20, reached: false },
          taskUsd: null,
        }
      },
      async trustEntries() {
        return { entries: e.entries, next: null }
      },
      async setLimits() {},
      subscribe(onEvent) {
        e.subs.add(onEvent)
        return () => e.subs.delete(onEvent)
      },
      async browser() {
        return null
      },
      async browserFrames() {},
      async frameAck() {},
      async browserInput() {
        return {}
      },
      async browserNavigate() {},
      async browserDone() {
        return {}
      },
      async traces() {
        return []
      },
      async turnTrace() {
        return null
      },
      async request<T>(method: string, route: string): Promise<T> {
        if (route === '/api/models') return { connections: [{ id: 'c1', provider: 'openai', method: 'api_key', label: 'OpenAI', status: 'connected', keyEnding: 'Qa7x', models: [{ id: 'gpt-test', name: 'GPT test' }] }], selection: { connectionId: 'c1', modelId: 'gpt-test' }, token: SECRET_TOKEN } as T
        void method
        return {} as T
      },
    }
  }

  // ---- scripting the engine's side of an errand
  lastTurn(): OperatorTurn {
    return this.turns[this.turns.length - 1]
  }
  say(text: string, extra: Partial<OperatorMessage> = {}): OperatorMessage {
    const m: OperatorMessage = { id: this.id('msg'), role: 'assistant', text, turnId: this.lastTurn()?.id || null, createdAt: new Date().toISOString(), ...extra }
    this.messages.push(m)
    return m
  }
  makeTask(patch: Partial<OperatorTask> = {}): OperatorTask {
    const userMsg = [...this.messages].reverse().find((m) => m.role === 'user')
    const t: OperatorTask = {
      id: this.id('task'),
      title: 'Find a quiet hotel in Zagreb',
      doneWhen: 'Two options under €120 a night are listed',
      now: 'Opening the booking site',
      result: '',
      status: 'working',
      question: null,
      browserHandoff: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      closedAt: null,
      messageId: userMsg?.id || null,
      steps: ['Opened hotels.example', 'Read 12 hotels', 'Pay the deposit'],
      stepIndex: 0,
      ...patch,
    }
    this.tasks.push(t)
    this.events[t.id] = []
    return t
  }
}

class FakeHost implements RuntimeHost {
  events: RuntimeEvent[] = []
  asks: Array<{ ask: PermissionAsk; answer(d: PermissionDecision): void; dropped: boolean }> = []
  emit(ev: RuntimeEvent): void {
    this.events.push(ev)
  }
  askPermission(ask: PermissionAsk): Promise<{ decision: PermissionDecision }> {
    return new Promise((resolve) => {
      const entry = { ask, answer: (d: PermissionDecision) => resolve({ decision: d }), dropped: false }
      ask.signal.addEventListener('abort', () => {
        entry.dropped = true
        resolve({ decision: 'deny' })
      })
      this.asks.push(entry)
    })
  }
  async askQuestion(): Promise<null> {
    return null
  }
  end(): Extract<RuntimeEvent, { type: 'turn-end' }> | undefined {
    return this.events.find((e): e is Extract<RuntimeEvent, { type: 'turn-end' }> => e.type === 'turn-end')
  }
  text(): string {
    return this.events
      .filter((e): e is Extract<RuntimeEvent, { type: 'text-end' }> => e.type === 'text-end')
      .map((e) => e.text)
      .join('\n')
  }
}

function setup(dir: string, enabled = true): { engine: FakeEngine; service: OperatorService; emitted: OperatorHubEvent[]; teammate: Array<{ on: boolean; state: string }> } {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  if (enabled) fs.writeFileSync(path.join(dir, 'operator.json'), JSON.stringify({ enabled: true }))
  const engine = new FakeEngine()
  const emitted: OperatorHubEvent[] = []
  const teammate: Array<{ on: boolean; state: string }> = []
  const service = new OperatorService({ engine, demo: false, dataDir: dir, emit: (e) => emitted.push(e), onTeammate: (on, s) => teammate.push({ on, state: s.state }) })
  return { engine, service, emitted, teammate }
}

const runtime = (service: OperatorService, host: FakeHost, chatId = 'chat-a', unattended = false) => new OperatorRuntime({ service, host, chatId, accountId: OPERATOR_ID, unattended })

export default async function operatorShell(c: Ctx): Promise<void> {
  const { check, same, until, pause } = c
  const tmp = (name: string) => path.join(os.tmpdir(), `ensemble-opshell-${name}`)

  // ---------------------------------------------------------------- brief, words, a task that finishes
  {
    const { engine, service } = setup(tmp('done'))
    service.start()
    await until('the fake engine is ready', () => service.engineStatus().state === 'ready')
    const host = new FakeHost()
    const rt = runtime(service, host)
    rt.send({ text: '<task id="t3" title="Hotel">\nFind a quiet hotel in Zagreb for 10 Dec, under €120 a night.\n</task>', origin: { kind: 'peer', name: 'Main' } })
    await until('the brief reaches the engine', () => engine.sent.length === 1)
    same('the brief goes to the engine without Ensemble’s tags', engine.sent[0], 'Find a quiet hotel in Zagreb for 10 Dec, under €120 a night.')
    same('cleanBrief takes wrapper tags off', cleanBrief('<handoff>\nDo it\n</handoff>'), 'Do it')
    check('the window sees an errand under way', service.view().errand?.status === 'working' || service.view().errand?.status === 'starting')
    const turnId = engine.lastTurn().id
    // Words stream in as deltas.
    engine.emit({ type: 'delta', threadId: 'thread-1', turnId, text: 'Looking ', streamId: 's1', done: false })
    engine.emit({ type: 'delta', threadId: 'thread-1', turnId, text: 'for hotels now.', streamId: 's1', done: false })
    engine.emit({ type: 'delta', threadId: 'thread-1', turnId, text: '', streamId: 's1', done: true })
    check('streamed words reach the transcript as they come', host.events.filter((e) => e.type === 'text-delta').map((e) => (e as { text: string }).text).join('') === 'Looking for hotels now.')
    engine.say('Looking for hotels now.', { work: { kind: 'task', id: 'pending', title: 'Hotel' } })
    const task = engine.makeTask()
    engine.messages[engine.messages.length - 1].work = { kind: 'task', id: task.id, title: task.title, turnId }
    engine.emit({ type: 'activity', items: [{ turnId, taskId: task.id, title: task.title, step: 'Opened hotels.example', site: 'https://hotels.example/zagreb', since: new Date().toISOString(), doing: 'tool', tool: 'browser' }] })
    engine.refresh()
    await until('a step shows in the transcript', () => host.events.some((e) => e.type === 'tool-start' && (e as { name: string }).name === OPERATOR_TOOL))
    check('the step carries its words and site', host.events.some((e) => e.type === 'tool-start' && JSON.stringify((e as { input: unknown }).input).includes('Opened hotels.example')))
    check('the streamed words are not said twice', host.text().split('Looking for hotels now.').length === 2, host.text())
    engine.refresh()
    await pause(400)
    const ends = host.events.filter((e) => e.type === 'tool-end').map((e) => (e as { id: string }).id)
    same('each step ends once, however often the engine refreshes', ends.length, new Set(ends).size)
    engine.events[task.id] = [
      { id: 'e1', type: 'step', summary: 'Opened hotels.example', site: 'hotels.example', createdAt: new Date().toISOString() },
      { id: 'e2', type: 'step', summary: 'Read 12 hotels, kept two under €120', site: 'hotels.example', createdAt: new Date().toISOString() },
    ]
    engine.entries = [{ id: 'l1', messageId: null, at: new Date().toISOString(), title: 'Hotel', source: 'task', error: null, costUsd: 0.27, models: [{ provider: 'openai', model: 'gpt-test', billing: 'api' }], actions: [] }]
    Object.assign(task, { status: 'done', result: 'Two quiet hotels under €120: Hotel Jägerhorn (€104) and Hotel Palmers (€96).', stepIndex: 3 })
    engine.say(task.result)
    engine.refresh()
    await until('the errand ends the turn', () => !!host.end(), 4000)
    const end = host.end()!
    same('a finished errand ends the turn as done', end.status, 'done')
    check('the report starts with the result', end.resultText.startsWith('Two quiet hotels under €120'), end.resultText)
    check('the report carries evidence: what it did', /What it did: Opened hotels\.example; Read 12 hotels/.test(end.resultText), end.resultText)
    check('the report carries evidence: sites', /Sites: hotels\.example/.test(end.resultText), end.resultText)
    check('the report carries evidence: no approvals needed', /Approvals: none were needed/.test(end.resultText), end.resultText)
    check('the report carries evidence: cost', /Cost: \$0\.27/.test(end.resultText), end.resultText)
    same('the errand is over in the window', service.view().errand, null)
    rt.dispose()
    await service.dispose()
  }

  // ---------------------------------------------------------------- an approval, answered yes and no
  for (const yes of [true, false]) {
    const { engine, service } = setup(tmp(`ask-${yes}`))
    service.start()
    await until('ready', () => service.engineStatus().state === 'ready')
    const host = new FakeHost()
    const rt = runtime(service, host)
    rt.send({ text: 'Book the hotel deposit', origin: { kind: 'human' } })
    await until('sent', () => engine.sent.length === 1)
    const task = engine.makeTask({ stepIndex: 2, status: 'needs_you', now: 'Waiting to pay the deposit' })
    engine.say('I need your OK to pay the deposit.', {
      work: { kind: 'task', id: task.id, title: task.title },
      approval: { id: 'ap-1', state: 'pending', title: 'Pay the €40 deposit at Hotel Palmers', app: 'Hotels', slug: 'hotels.example', decline: 'The room is not held.', fields: [{ label: 'What', value: '1 room, 10 Dec, Hotel Palmers' }, { label: 'Action', value: 'click “Pay deposit · €40”' }, { label: 'Card', value: '·· 4242' }] },
    })
    engine.lastTurn().status = 'waiting'
    engine.refresh()
    await until('the approval reaches Ensemble as an approval card', () => host.asks.length === 1)
    const a = host.asks[0].ask
    same('it is an Operator approval', a.toolName, OPERATOR_TOOL)
    same('its title says who wants to do what', a.title, 'Operator wants to pay the €40 deposit at Hotel Palmers')
    check('it says where, and that it stops until you decide', /on hotels\.example\. It stops here until you decide\./.test(a.detail || ''), a.detail)
    check('it never offers "always allow"', a.canRemember === false)
    const input = a.input as { action: string[]; lapses: string }
    check('it carries the exact action', input.action.some((l) => l.includes('click “Pay deposit · €40”')) && input.action.some((l) => l.includes('·· 4242')), JSON.stringify(input))
    check('it says when it lapses', /lapses if the errand is stopped/.test(input.lapses))
    check('the window shows the approval under the page', service.view().errand?.approval?.title === a.title && service.view().errand?.status === 'needs-you')
    // Nothing answers it by itself: not time, not a permissive chat.
    await rt.setPermission('full')
    await pause(600)
    same('nothing is approved without a person', engine.answers.length, 0)
    host.asks[0].answer(yes ? 'allow' : 'deny')
    await until('the answer reaches the engine', () => engine.answers.length === 1)
    same(`the person's ${yes ? 'yes' : 'no'} reaches the engine as given`, engine.answers[0], { id: 'ap-1', approved: yes })
    engine.messages.find((m) => m.approval?.id === 'ap-1')!.approval!.state = yes ? 'done' : 'declined'
    Object.assign(task, yes ? { status: 'done', result: 'Paid the €40 deposit. The room is held for 10 Dec.' } : { status: 'cancelled', result: 'I did not pay. The room is not held.' })
    engine.refresh()
    await until('the errand ends', () => !!host.end())
    const end = host.end()!
    same('the turn ends as done either way', end.status, 'done')
    check(`the report records the ${yes ? 'approval' : 'refusal'} and who gave it`, new RegExp(`Pay the €40 deposit at Hotel Palmers: ${yes ? 'approved' : 'declined'} by you, in Ensemble at \\d\\d:\\d\\d`).test(end.resultText), end.resultText)
    rt.dispose()
    await service.dispose()
  }
  {
    const w = approvalWords({ id: 'x', state: 'pending', title: 'Send the email to Ana', app: 'Gmail', slug: 'mail.example', fields: [{ label: 'What', value: 'Reply to “Invoice 114”' }, { label: 'To', value: 'ana@company.example' }] })
    const inbox = operatorInboxWords({ title: w.title, detail: w.detail, input: { site: w.site, what: w.what, errand: 'Answer the invoice questions', action: w.action, lapses: w.lapses } })
    same('Inbox, line 1: what will happen', inbox.title, 'Operator wants to send the email to Ana')
    same('Inbox, line 2: where, and for which errand', [inbox.operator?.site, inbox.operator?.errand], ['mail.example', 'Answer the invoice questions'])
    same('Inbox: the exact action in lines, what it is first', inbox.operator?.action, ['what · Reply to “Invoice 114”', 'to · ana@company.example'])
    check('Inbox: one quiet line for when it lapses', /It lapses if the errand is stopped/.test(inbox.operator?.lapses || ''), inbox.operator?.lapses)
    same('Inbox: the short fallback for a notification', inbox.body, 'On mail.example for “Answer the invoice questions”.')
    check('Inbox: no engine word leaks into it', !/\bNod\b|n8n/i.test(JSON.stringify(inbox)))
    const messy = operatorInboxWords({ title: 'Operator wants to pay', input: { action: ['  a   line\nwith breaks ', 7, ''], site: 'x'.repeat(300), lapses: 5 } })
    check('Inbox: odd input gives clean lines, never a crash', messy.operator?.action.length === 1 && messy.operator.action[0] === 'a line with breaks' && (messy.operator.site || '').length === 80 && messy.operator.lapses === '')
    // The window and the phone page lay the same parts out.
    const list = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'src', 'components', 'watches', 'AskRow.tsx'), 'utf8')
    const phone = fs.readFileSync(path.join(process.cwd(), 'resources', 'remote', 'index.html'), 'utf8')
    check('the Inbox draws the parts (where, errand, action block, lapse line)', /item\.operator/.test(list) && /op\.errand/.test(list) && /op\.action/.test(list) && /op\.lapses/.test(list))
    check('the phone page draws the same parts', /it\.operator/.test(phone) && /op\.action/.test(phone) && /op\.lapses/.test(phone) && /\.opblock/.test(phone))
  }

  // ---------------------------------------------------------------- stop
  {
    const { engine, service } = setup(tmp('stop'))
    service.start()
    await until('ready', () => service.engineStatus().state === 'ready')
    const host = new FakeHost()
    const rt = runtime(service, host)
    rt.send({ text: 'Compare three flights', origin: { kind: 'human' } })
    await until('sent', () => engine.sent.length === 1)
    const task = engine.makeTask({ title: 'Compare three flights' })
    engine.say('On it.', { work: { kind: 'task', id: task.id, title: task.title } })
    engine.refresh()
    await until('the task is bound', () => (service.view().errand?.steps.length || 0) > 0)
    await rt.interrupt()
    same('stop asks the engine to stop that errand', engine.stops, [task.id])
    same('the turn ends as interrupted', host.end()?.status, 'interrupted')
    same('nothing is left running in the window', service.view().errand, null)
    // Stop from the window (Live, Mission control) reaches the same place.
    const host2 = new FakeHost()
    const rt2 = runtime(service, host2)
    rt2.send({ text: 'Another errand', origin: { kind: 'human' } })
    await until('sent again', () => engine.sent.length === 2)
    await operatorHandlers(() => service).operatorStop()
    same('the window’s stop ends the errand', host2.end()?.status, 'interrupted')
    check('and reaches the engine', engine.stops.includes('all'))
    await service.dispose()
  }

  // ---------------------------------------------------------------- no model, not ready, unattended
  {
    const { engine, service } = setup(tmp('nomodel'))
    engine.llmReady = false
    service.start()
    await until('ready', () => service.engineStatus().state === 'ready')
    await service.refresh()
    same('the window knows no model is connected', service.view().model, { ready: false, checked: true, provider: undefined, name: undefined })
    const host = new FakeHost()
    runtime(service, host).send({ text: 'Buy a train ticket', origin: { kind: 'human' } })
    await until('the turn ends', () => !!host.end())
    same('with no model it says so in plain words', host.text(), NO_MODEL_WORDS)
    check('and points to Settings › Team and usage', /Settings › Team and usage/.test(host.end()!.resultText))
    same('nothing was sent to the engine', engine.sent.length, 0)
    // The model was there when asked, then send() refused (503 no_model): the same plain words.
    engine.llmReady = true
    engine.rejectSendWith = new OperatorApiError('no_model', 'No model is connected.', 503)
    const host2 = new FakeHost()
    runtime(service, host2).send({ text: 'Buy a train ticket', origin: { kind: 'human' } })
    await until('the turn ends', () => !!host2.end())
    same('a 503 from the engine gives the same words', host2.end()!.resultText, NO_MODEL_WORDS)
    await service.dispose()
  }
  {
    const { engine, service } = setup(tmp('off'), false)
    service.start()
    const host = new FakeHost()
    runtime(service, host).send({ text: 'Book it', origin: { kind: 'human' } })
    await until('the turn ends', () => !!host.end())
    check('turned off: it says so and where to turn it on', /turned off\. Turn it on in Settings › Team and usage/.test(host.text()), host.text())
    same('turned off: the engine was never started', engine.st.state, 'stopped')
    await service.dispose()
  }
  {
    const { engine, service, teammate } = setup(tmp('failed'))
    engine.failWith = 'The Operator’s database did not start.'
    service.start()
    await until('failed', () => service.engineStatus().state === 'failed')
    check('failed: the teammate shows as not working', teammate.some((t) => t.on && t.state === 'error'))
    same('failed: the window gets the plain reason', service.view().engine.error, 'The Operator’s database did not start.')
    const host = new FakeHost()
    runtime(service, host).send({ text: 'Book it', origin: { kind: 'human' } })
    await until('the turn ends', () => !!host.end())
    check('failed: the teammate says it could not start, without crashing', /could not start: The Operator’s database did not start\./.test(host.text()), host.text())
    same('failed: the turn is an error, not a crash', host.end()!.status, 'error')
    await service.dispose()
  }
  {
    const { engine, service } = setup(tmp('unattended'))
    service.start()
    await until('ready', () => service.engineStatus().state === 'ready')
    const host = new FakeHost()
    runtime(service, host, 'watch-chat', true).send({ text: 'Check prices every morning', origin: { kind: 'human' } })
    await until('the turn ends', () => !!host.end())
    same('a run nobody watches never gets the Operator', host.text(), UNATTENDED_WORDS)
    same('and nothing reaches the engine', engine.sent.length, 0)
    await service.dispose()
  }

  // ---------------------------------------------------------------- one errand at a time
  {
    const { engine, service } = setup(tmp('queue'))
    service.start()
    await until('ready', () => service.engineStatus().state === 'ready')
    const h1 = new FakeHost()
    const h2 = new FakeHost()
    runtime(service, h1, 'chat-a').send({ text: 'First errand', origin: { kind: 'human' } })
    await until('the first is sent', () => engine.sent.length === 1)
    runtime(service, h2, 'chat-b').send({ text: 'Second errand', origin: { kind: 'human' } })
    await until('the second is lined up', () => service.view().queue.length === 1)
    same('the second waits its turn', engine.sent, ['First errand'])
    check('the person sees it is lined up', h2.events.some((e) => e.type === 'status' && /Waiting its turn/.test((e as { text: string }).text)))
    same('the window lists it as waiting', service.view().queue.map((q) => [q.chatId, q.title]), [['chat-b', 'Second errand']])
    const t = engine.makeTask({ title: 'First errand' })
    engine.say('Done with the first.', { work: { kind: 'task', id: t.id, title: t.title } })
    Object.assign(t, { status: 'done', result: 'Done with the first.' })
    engine.refresh()
    await until('the first ends', () => !!h1.end())
    await until('then the second starts', () => engine.sent.length === 2)
    same('in order', engine.sent, ['First errand', 'Second errand'])
    same('nothing waits any more', service.view().queue.length, 0)
    await service.dispose()
  }

  // ---------------------------------------------------------------- IPC: never the port or the token
  {
    const { service, emitted } = setup(tmp('ipc'))
    service.start()
    await until('ready', () => service.engineStatus().state === 'ready')
    await service.refresh()
    const h = operatorHandlers(() => service)
    same('every Operator call the window has is answered in main', Object.keys(h).sort(), [...OPERATOR_METHODS].sort())
    const answers = JSON.stringify([await h.operatorView(), await h.operatorModels(), await h.operatorLicences(), emitted])
    check('no answer or event carries the engine’s port', !answers.includes(String(SECRET_PORT)))
    check('no answer or event carries the launch token', !answers.includes(SECRET_TOKEN))
    check('no answer carries a process id', !/"pid"|"port"/.test(answers))
    const preload = fs.readFileSync(path.join(process.cwd(), 'src', 'preload', 'index.ts'), 'utf8')
    const ipc = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'operator', 'ipc.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '')
    check('the bridge has no way to ask for the port or token', !/operator\w*(Port|Token)/i.test(preload) && !/\.port\b|token/i.test(ipc))
    const lic = await h.operatorLicences()
    check('About › Licences: the Apache-2.0 text is there', /Apache License\s+Version 2\.0/.test(lic.operator.license))
    check('About › Licences: the NOTICE with its attribution is there', /n8n/.test(lic.operator.notice))
    await service.dispose()
  }

  // ---------------------------------------------------------------- the demo stand-in, end to end in a hub
  {
    const { hub } = await c.freshHub('opshell')
    try {
      check('off by default: no Operator on the team', !hub.accounts.accounts.some((a) => a.id === OPERATOR_ID && a.enabled))
      await hub.operator.setEnabled(true)
      await until('the stand-in is ready', () => hub.operator.view().engine.state === 'ready')
      await until('turning it on adds the teammate', () => hub.accounts.accounts.some((a) => a.id === OPERATOR_ID && a.enabled && a.provider === 'operator'))
      same('it is ready to take errands', hub.accounts.statuses.get(OPERATOR_ID)?.state, 'ready')
      const lead = hub.lead()!
      check('the Operator is never the lead', lead.id !== OPERATOR_ID)
      const chat = hub.createChat({ cwd: null })
      const said = (hub as unknown as { assign: (chat: unknown, from: unknown, args: unknown) => string }).assign(chat, lead, { to: 'Operator', title: 'Book the Zagreb train', brief: 'Book 2 train seats Ljubljana to Zagreb on Thu 10 Dec, arriving before 11:00, at most €40 in total.' })
      check('the lead hands it an errand with assign_task', /is with Operator/.test(said), said)
      const autoSaid = (hub as unknown as { assign: (chat: unknown, from: unknown, args: unknown) => string }).assign(chat, lead, { to: 'auto', title: 'Write tests', brief: 'Write the tests.' })
      check('"auto" never picks the Operator', !/Operator/.test(autoSaid), autoSaid)
      const opRows = () => (hub.openChat(chat.id).items[OPERATOR_ID] || []) as Array<{ kind: string; status?: string; toolName?: string; requestId?: string; title?: string }>
      await until('the stand-in asks to pay', () => opRows().some((r) => r.kind === 'permission' && r.status === 'pending'), 30_000)
      const perm = opRows().find((r) => r.kind === 'permission' && r.status === 'pending')!
      same('the approval card is the Operator’s', perm.toolName, OPERATOR_TOOL)
      const item = hub.watches.inbox().find((i) => i.approval?.requestId === perm.requestId)
      check('it is in the Inbox under "Needs you"', item?.kind === 'needs-you' && !item.done)
      same('the Inbox item says what will happen, with the amount', item?.title, 'Operator wants to pay €37.60 for 2 train tickets')
      same('the Inbox item says where, and for which errand', [item?.operator?.site, item?.operator?.errand], ['linija.example', 'Book the Zagreb train'])
      check('the Inbox item has the exact action, one line each', !!item?.operator && item.operator.action.some((l) => l === 'action · click “Pay now · €37.60”') && item.operator.action.some((l) => l.startsWith('what · 2 × Adult, 2nd class')) && item.operator.action.length >= 4, JSON.stringify(item?.operator))
      check('the Inbox item says when it lapses', /lapses if the errand is stopped/.test(item?.operator?.lapses || ''))
      check('the window shows the approval and the steps', hub.operator.view().errand?.approval?.title === item?.title && (hub.operator.view().errand?.steps.length || 0) >= 6)
      await pause(800)
      check('the stand-in is not approved by Ensemble on its own', opRows().some((r) => r.kind === 'permission' && r.status === 'pending'))
      hub.respondPermission(perm.requestId!, 'allow')
      await until('the Inbox item goes once answered', () => !!hub.watches.inbox().find((i) => i.approval?.requestId === perm.requestId)?.done)
      await until('the errand finishes and reports back', () => hub.tasksOf(chat.id).some((t) => t.to === OPERATOR_ID && t.status === 'done'), 30_000)
      const task = hub.tasksOf(chat.id).find((t) => t.to === OPERATOR_ID)!
      check('the report has the booking reference', /LJ7-K4QX/.test(task.result || ''), task.result)
      check('the report has the evidence', /Evidence[\s\S]*Sites: linija\.example[\s\S]*Pay €37\.60 for 2 train tickets: approved by you[\s\S]*Cost: \$0\.42/.test(task.result || ''), task.result)
      // A second chat's errand waits behind a running one, then runs.
      const chat2 = hub.createChat({ cwd: null })
      hub.send({ chatId: chat.id, to: OPERATOR_ID, text: 'Book the Zagreb train again' })
      await until('the first is under way', () => hub.operator.view().errand?.status === 'working', 10_000)
      hub.send({ chatId: chat2.id, to: OPERATOR_ID, text: 'And a hotel' })
      await until('the second is listed as waiting', () => hub.operator.view().queue.length === 1, 10_000)
      await hub.operator.stop()
      await until('stopping the first lets the second go', () => hub.operator.view().queue.length === 0 && hub.operator.view().errand?.chatId === chat2.id, 10_000)
      await hub.operator.stop()
      // No model: the teammate says so in plain words.
      await hub.operator.demo('no-model')
      hub.send({ chatId: chat.id, to: OPERATOR_ID, text: 'Book it' })
      await until('it answers that no model is connected', () => opRows().some((r) => r.kind === 'assistant' && JSON.stringify(r).includes('no model is connected')), 10_000)
      // Turned off: the teammate leaves the team, the stand-in stops.
      await hub.operator.setEnabled(false)
      check('turning it off takes it off the team', !hub.accounts.accounts.find((a) => a.id === OPERATOR_ID)?.enabled)
      same('and stops its engine', hub.operator.view().engine.state, 'stopped')
    } finally {
      await hub.dispose()
    }
  }
  {
    const demo = createDemoOperatorEngine({ stepMs: 10 })
    await demo.start()
    const client = demo.client()
    const frames: number[] = []
    await client.send({ text: 'Book it' })
    const ctrl = new AbortController()
    const done = client.browserFrames('t', (f) => frames.push(f.image.length), { signal: ctrl.signal })
    await until('the stand-in shows its browser', () => frames.length > 0, 5000)
    ctrl.abort()
    await done
    check('the stand-in’s browser pictures are real images', frames.every((n) => n > 10_000))
    await demo.stop()
  }

  // ---------------------------------------------------------------- no "Nod", no "n8n", no outbound hosts
  {
    const hits = (scan({ includeOut: false, includeModules: false }) as Array<{ area: string; file: string; line: number; rule: string; text: string }>).filter((h) => /src\/(main\/providers\/operator|shared\/operator-ui|renderer\/src\/components\/operator|main\/operator)/.test(h.file))
    same('the strings check covers the Operator’s screens and teammate, with no hit', hits.map((h) => `${h.file}:${h.line} ${h.rule}`), [])
    // Every other file this work added or changed that a person can see.
    const files = [
      'src/renderer/src/components/screen/LiveView.tsx',
      'src/renderer/src/components/NowView.tsx',
      'src/renderer/src/components/Dialogs.tsx',
      'src/renderer/src/components/Sidebar.tsx',
      'src/renderer/src/components/chat/Cards.tsx',
      'src/main/hub.ts',
      'src/main/watches.ts',
      'src/main/remote.ts',
      'src/main/index.ts',
    ]
    const bad: string[] = []
    for (const f of files) {
      const p = path.join(process.cwd(), f)
      if (!fs.existsSync(p)) continue
      fs.readFileSync(p, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const { name, re } of [...FORBIDDEN_HOSTS, ...FORBIDDEN_NAMES] as Array<{ name: string; re: RegExp }>) if (re.test(line)) bad.push(`${f}:${i + 1} ${name}`)
        })
    }
    same('no Nod, n8n, PostHog or Composio string where a person can see it', bad, [])
    const lic = path.join(process.cwd(), 'src', 'renderer', 'src', 'components', 'operator', 'Licences.tsx')
    check('About › Licences names the work it is built on (required attribution)', fs.existsSync(lic) && /Nod/.test(fs.readFileSync(lic, 'utf8')) && /n8n/.test(fs.readFileSync(lic, 'utf8')))
  }
}
