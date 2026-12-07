// The demo team's Operator: a stand-in engine that plays one scripted errand (booking two train
// tickets on a made-up site), with steps, one approval and pictures of its browser. No engine,
// no model, no network: every Operator screen can be shown and checked with nothing installed.
//
// It speaks the same OperatorClient contract as the real engine (src/shared/operator-api.ts), so
// the teammate runtime, the inbox and the screens run unchanged against it.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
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
  type OperatorTrustView,
  type OperatorTurn,
} from '../../shared/operator-api'
import type { OperatorEngine } from './engine'
import { demoTime } from '../util'

export type DemoOperatorMode = 'ready' | 'no-model' | 'failed'

export interface DemoOperatorOptions {
  /** Folder with frame-1.jpg … frame-5.jpg. Default: resources/operator-demo next to the app. */
  framesDir?: string
  /** Milliseconds between scripted steps before the demo speed is applied. Default 1100. */
  stepMs?: number
}

export interface DemoOperatorEngine extends OperatorEngine {
  /** Puts the stand-in in a state: a model connected, none, or an engine that fails to start. */
  setMode(mode: DemoOperatorMode): void
  mode(): DemoOperatorMode
}

const SITE = 'linija.example'
const STEPS: { label: string; url: string; frame: number }[] = [
  { label: 'Opened linija.example', url: 'https://linija.example/', frame: 1 },
  { label: 'Searched Ljubljana → Zagreb, Thu 10 Dec', url: 'https://linija.example/search?from=LJU&to=ZAG&date=2026-12-10', frame: 1 },
  { label: 'Read 6 departures, kept two under €40', url: 'https://linija.example/search/results', frame: 2 },
  { label: 'Picked 08:12, direct, €18.80 each', url: 'https://linija.example/checkout/choose', frame: 2 },
  { label: 'Filled the passenger names', url: 'https://linija.example/checkout/passengers', frame: 3 },
  { label: 'Pay €37.60 by card', url: 'https://linija.example/checkout/payment', frame: 4 },
  { label: 'Save the e-tickets', url: 'https://linija.example/checkout/done', frame: 5 },
  { label: 'Tell you the booking reference', url: 'https://linija.example/checkout/done', frame: 5 },
]
/** The step that waits for the person's OK. */
const PAY = 5

function defaultFramesDir(): string {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [path.join(process.cwd(), 'resources', 'operator-demo'), ...(resources ? [path.join(resources, 'operator-demo')] : [])]
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'frame-1.jpg'))) || candidates[0]
}

export function createDemoOperatorEngine(options: DemoOperatorOptions = {}): DemoOperatorEngine {
  const listeners = new Set<(status: OperatorEngineStatus) => void>()
  let status: OperatorEngineStatus = { state: 'stopped', restarts: 0 }
  let mode: DemoOperatorMode = 'ready'
  const framesDir = options.framesDir || defaultFramesDir()
  const frames = new Map<number, Uint8Array>()
  const frame = (n: number): Uint8Array | null => {
    if (!frames.has(n)) {
      try {
        frames.set(n, new Uint8Array(fs.readFileSync(path.join(framesDir, `frame-${n}.jpg`))))
      } catch {
        return null
      }
    }
    return frames.get(n) || null
  }
  const set = (next: Partial<OperatorEngineStatus>) => {
    status = { ...status, ...next }
    for (const l of listeners) l({ ...status })
  }

  // ---------------------------------------------------------------- the scripted world
  const threadId = randomUUID()
  let messages: OperatorMessage[] = []
  let turns: OperatorTurn[] = []
  let tasks: OperatorTask[] = []
  let events: Record<string, OperatorTaskEvent[]> = {}
  let entries: OperatorTrustEntry[] = []
  const subscribers = new Set<(event: OperatorEvent) => void>()
  let timers: ReturnType<typeof setTimeout>[] = []
  let current: { task: OperatorTask; turn: OperatorTurn; step: number; frame: number; approvalId?: string; paused: boolean } | null = null
  let monthlyLimit: number | null = 20
  const stepMs = () => demoTime(options.stepMs ?? 1100, true)

  const now = () => new Date().toISOString()
  const emit = (event: OperatorEvent) => {
    for (const s of subscribers) s(event)
  }
  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      timers = timers.filter((x) => x !== t)
      fn()
    }, ms)
    timers.push(t)
  }
  const clear = () => {
    for (const t of timers) clearTimeout(t)
    timers = []
  }
  const say = (text: string, turnId: string, extra: Partial<OperatorMessage> = {}): OperatorMessage => {
    const m: OperatorMessage = { id: randomUUID(), role: 'assistant', text, turnId, createdAt: now(), ...extra }
    messages.push(m)
    return m
  }
  const stream = (text: string, turnId: string, then: () => void) => {
    const words = text.split(/(?<=\s)/)
    const streamId = randomUUID()
    let i = 0
    const tick = () => {
      if (i >= words.length) {
        emit({ type: 'delta', threadId, turnId, text: '', streamId, done: true })
        then()
        return
      }
      const chunk = words.slice(i, i + 3).join('')
      i += 3
      emit({ type: 'delta', threadId, turnId, text: chunk, streamId, done: false })
      later(demoTime(60, true), tick)
    }
    tick()
  }
  const taskEvent = (taskId: string, summary: string, type = 'step') => {
    ;(events[taskId] ||= []).push({ id: randomUUID(), type, summary, site: SITE, createdAt: now() })
  }
  const activity = () => {
    if (!current) return emit({ type: 'activity', items: [] })
    const s = STEPS[current.step]
    emit({
      type: 'activity',
      items: [{ turnId: current.turn.id, taskId: current.task.id, title: current.task.title, step: s?.label ?? null, site: SITE, since: now(), doing: 'tool', tool: 'browser' }],
    })
  }
  const touch = (task: OperatorTask, patch: Partial<OperatorTask>) => {
    Object.assign(task, patch, { updatedAt: now() })
  }

  /** One scripted step: the browser moves on, the task says what it does now. */
  const advance = () => {
    if (!current || current.paused) return
    const c = current
    const s = STEPS[c.step]
    c.frame = s.frame
    if (c.step === PAY) {
      // The one action that needs the person: paying. The errand stops here until they answer.
      const approvalId = randomUUID()
      c.approvalId = approvalId
      c.paused = true
      touch(c.task, { status: 'needs_you', now: 'Waiting for your OK to pay €37.60', stepIndex: c.step })
      c.turn.status = 'waiting'
      say('I am ready to pay for the tickets. I need your OK first.', c.turn.id, {
        approval: {
          id: approvalId,
          state: 'pending',
          title: 'Pay €37.60 for 2 train tickets',
          app: 'Linija',
          slug: SITE,
          decline: 'Nothing is bought and the seats are not held.',
          fields: [
            { label: 'What', value: '2 × Adult, 2nd class, Ljubljana → Zagreb, Thu 10 Dec, 08:12 (direct)' },
            { label: 'Action', value: 'click “Pay now · €37.60”' },
            { label: 'Card', value: '·· 4242 (company)' },
            { label: 'Refunds', value: 'refundable until 6 h before departure' },
          ],
        },
      })
      taskEvent(c.task.id, 'Asked to pay €37.60 by card', 'approval')
      activity()
      emit({ type: 'refresh' })
      return
    }
    taskEvent(c.task.id, s.label)
    touch(c.task, { now: s.label, stepIndex: c.step, status: 'working' })
    activity()
    emit({ type: 'refresh' })
    if (c.step === STEPS.length - 1) {
      later(stepMs(), () => finish(true))
      return
    }
    c.step++
    later(stepMs(), advance)
  }

  const finish = (paid: boolean) => {
    const c = current
    if (!c) return
    const result = paid
      ? 'Booked 2 train seats, Ljubljana to Zagreb on Thu 10 Dec at 08:12 (direct, arrives 10:32), €37.60 in total. Booking reference LJ7-K4QX. The e-tickets went to tickets@company.example.'
      : 'I stopped before paying, as you asked. Nothing was bought and the seats are not held. The cheapest direct train under €40 for two is the 08:12 at €37.60 if you want it later.'
    stream(result, c.turn.id, () => {
      say(result, c.turn.id)
      touch(c.task, { status: paid ? 'done' : 'cancelled', result, now: paid ? 'Done' : 'Stopped before paying', closedAt: now(), browserHandoff: false })
      c.turn.status = paid ? 'succeeded' : 'cancelled'
      c.turn.finishedAt = now()
      entries.unshift({
        id: randomUUID(),
        messageId: null,
        at: now(),
        title: c.task.title,
        source: 'task',
        error: null,
        costUsd: paid ? 0.42 : 0.31,
        models: [{ provider: 'openai', model: 'demo', billing: 'api' }],
        actions: [
          { label: 'Opened', target: SITE, read: true },
          { label: 'Filled passenger names', target: SITE },
          ...(paid ? [{ label: 'Paid €37.60 by card', target: SITE }] : []),
        ],
      })
      current = null
      activity()
      emit({ type: 'refresh' })
    })
  }

  const client: OperatorClient = {
    async health() {
      return { ok: true }
    },
    async state(): Promise<OperatorState> {
      return {
        threadId,
        messages: messages.map((m) => ({ ...m, approval: m.approval && { ...m.approval } })),
        turns: turns.map((t) => ({ ...t })),
        tasks: tasks.map((t) => ({ ...t })),
        activity: [],
        configuration: { provider: mode === 'ready' ? 'openai' : 'unconfigured', model: mode === 'ready' ? 'Scripted demo' : 'Unconfigured', llmReady: mode === 'ready', modelReconnect: false, integrationsReady: false },
      }
    },
    async send(input) {
      if (mode !== 'ready') throw new OperatorApiError('no_model', 'No model is connected.', 503)
      const turn: OperatorTurn = { id: randomUUID(), status: 'running', source: 'user', createdAt: now() }
      turns.push(turn)
      const user: OperatorMessage = { id: input.clientMessageId || randomUUID(), role: 'user', text: input.text, turnId: turn.id, createdAt: now() }
      messages.push(user)
      if (current) {
        // One errand at a time, as the real engine: a second brief waits behind the first.
        turn.status = 'queued'
        emit({ type: 'refresh' })
        return { threadId, turnId: turn.id, messageId: user.id }
      }
      const task: OperatorTask = {
        id: randomUUID(),
        title: 'Book the Zagreb train',
        doneWhen: 'Two seats are booked and the booking reference is known',
        now: 'Planning',
        result: '',
        status: 'working',
        question: null,
        browserHandoff: false,
        createdAt: now(),
        updatedAt: now(),
        closedAt: null,
        messageId: user.id,
        steps: STEPS.map((s) => s.label),
        stepIndex: 0,
      }
      tasks.push(task)
      events[task.id] = []
      current = { task, turn, step: 0, frame: 1, paused: false }
      later(demoTime(400, true), () => {
        say('On it: I will find two seats under €40 and ask you before paying.', turn.id, { work: { kind: 'task', id: task.id, title: task.title, turnId: turn.id } })
        emit({ type: 'refresh' })
        later(stepMs(), advance)
      })
      emit({ type: 'refresh' })
      return { threadId, turnId: turn.id, messageId: user.id }
    },
    async answerApproval(approvalId, approved) {
      const c = current
      const message = messages.find((m) => m.approval?.id === approvalId)
      if (!c || !message?.approval || message.approval.state !== 'pending') throw new OperatorApiError('conflict', 'This confirmation is expired, already handled, or its turn changed.', 409)
      message.approval.state = approved ? 'done' : 'declined'
      const turn: OperatorTurn = { id: randomUUID(), status: 'running', source: 'resume', createdAt: now() }
      c.turn.status = 'succeeded'
      c.turn.finishedAt = now()
      turns.push(turn)
      c.turn = turn
      c.paused = false
      touch(c.task, { status: 'working', browserHandoff: false, now: approved ? 'Paying' : 'Stopping before paying' })
      taskEvent(c.task.id, approved ? 'Paid €37.60 by card (you approved)' : 'Did not pay (you declined)', 'approval')
      emit({ type: 'refresh' })
      if (approved) {
        c.step = PAY + 1
        later(stepMs(), advance)
      } else later(stepMs(), () => finish(false))
      return { threadId, turnId: turn.id, messageId: randomUUID() }
    },
    async stopAll() {
      clear()
      for (const t of turns) if (t.status === 'running' || t.status === 'waiting' || t.status === 'queued') t.status = 'cancelled'
      for (const m of messages) if (m.approval?.state === 'pending') m.approval.state = 'expired'
      if (current) touch(current.task, { status: 'cancelled', now: 'Stopped', closedAt: now(), browserHandoff: false })
      current = null
      activity()
      emit({ type: 'refresh' })
    },
    async tasks() {
      return tasks.map((t) => ({ ...t }))
    },
    async task(id) {
      const task = tasks.find((t) => t.id === id)
      if (!task) throw new OperatorApiError('not_found', 'No such task.', 404)
      return { task: { ...task }, events: [...(events[id] || [])] }
    },
    async stopTask(id) {
      if (current?.task.id === id) await client.stopAll()
    },
    async memory() {
      return { saving: true, sensitive: false, notes: [], archive: [], skills: [] }
    },
    async trust(): Promise<OperatorTrustView> {
      const extra = entries.reduce((sum, e) => sum + (e.costUsd || 0), 0)
      const spent = 3.18 + extra
      return {
        entries: entries.slice(0, 20),
        next: null,
        week: { things: 4 + entries.length, actions: 19, spentUsd: 1.12 + extra, planUsd: 0 },
        month: { start: '2026-12-01', days: 31, elapsedDays: 7, spentUsd: spent, forecastUsd: Math.round((spent / 7) * 31 * 100) / 100, planUsd: 0, daily: [0.21, 0.64, 0, 0.88, 0.37, 0.52, 0.56 + extra], unpriced: false },
        limit: monthlyLimit === null ? null : { monthlyUsd: monthlyLimit, reached: spent >= monthlyLimit },
        taskUsd: 2,
      }
    },
    async trustEntries() {
      return { entries: [...entries], next: null }
    },
    async setLimits(limits) {
      if (typeof limits.monthlyUsd === 'number') monthlyLimit = limits.monthlyUsd
      emit({ type: 'refresh' })
    },
    subscribe(onEvent) {
      subscribers.add(onEvent)
      return () => subscribers.delete(onEvent)
    },
    async browser() {
      if (!current) return null
      return { browserId: 'demo', title: 'Linija · ' + (STEPS[current.step]?.label || ''), status: 'open', lastActivityAt: now() }
    },
    async browserFrames(turnId, onFrame, opts) {
      // The demo browser is always on show while an errand runs; the real one only while it is handed over.
      if (!current) throw new OperatorApiError('conflict', 'No browser is open.', 409)
      await new Promise<void>((resolve) => {
        let last = -1
        const tick = () => {
          if (opts?.signal?.aborted || !current) return resolve()
          if (current.frame !== last) {
            const bytes = frame(current.frame)
            last = current.frame
            if (bytes) onFrame({ image: bytes })
          }
          setTimeout(tick, 250)
        }
        opts?.signal?.addEventListener('abort', () => resolve())
        tick()
      })
      void turnId
    },
    async frameAck() {},
    async browserInput() {
      if (!current?.task.browserHandoff) throw new OperatorApiError('locked', 'The browser is not handed over.', 423)
      return {}
    },
    async browserNavigate() {
      if (!current?.task.browserHandoff) throw new OperatorApiError('locked', 'The browser is not handed over.', 423)
    },
    async browserDone() {
      if (current) touch(current.task, { browserHandoff: current.paused })
      emit({ type: 'refresh' })
      return {}
    },
    async traces() {
      return []
    },
    async turnTrace() {
      return null
    },
    async request<T>(method: string, route: string, body?: unknown): Promise<T> {
      // The few model routes Settings › Operator uses, answered by script.
      if (route === '/api/models' && method === 'GET') return demoModels(mode) as T
      if (route === '/api/models/keys' && method === 'POST') {
        mode = 'ready'
        void body
        emit({ type: 'refresh' })
        return demoModels(mode) as T
      }
      if (route === '/api/models/oauth' && method === 'POST') return { url: 'about:blank', attempt: 'demo'.padEnd(32, '0') } as T
      if (route.startsWith('/api/models/oauth/status/')) {
        mode = 'ready'
        return { status: 'connected' } as T
      }
      if (route === '/api/models/selection' && method === 'PUT') return demoModels(mode) as T
      throw new OperatorApiError('not_found', 'Not in the demo.', 404)
    },
  }

  const engine: DemoOperatorEngine = {
    async start() {
      if (status.state === 'ready') return { ...status }
      set({ state: 'starting', error: undefined })
      await new Promise((resolve) => setTimeout(resolve, demoTime(600, true)))
      if (mode === 'failed') {
        set({ state: 'failed', error: 'The Operator’s database did not start: the data folder is in use by another program. Close it and turn the Operator on again.' })
        throw new OperatorApiError('server', status.error!)
      }
      set({ state: 'ready', readyMs: 2140, host: 'child-process' })
      return { ...status }
    },
    async stop() {
      clear()
      current = null
      set({ state: 'stopped', error: undefined, readyMs: undefined })
    },
    status: () => ({ ...status }),
    onStatus(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    client() {
      if (status.state !== 'ready') throw new OperatorApiError('not_ready', 'The Operator is not running.')
      return client
    },
    computerReady() {},
    computerFailed() {},
    setMode(next) {
      mode = next
      if (next === 'failed' && status.state === 'ready') set({ state: 'failed', error: 'The Operator’s database did not start: the data folder is in use by another program. Close it and turn the Operator on again.' })
      else if (next !== 'failed' && status.state === 'failed') set({ state: 'stopped', error: undefined })
      emit({ type: 'refresh' })
    },
    mode: () => mode,
  }
  // A fresh world for each start, so checks and screenshots begin the same way.
  const start = engine.start
  engine.start = async () => {
    if (status.state !== 'ready') {
      messages = []
      turns = []
      tasks = []
      events = {}
      entries = []
    }
    return start()
  }
  return engine
}

function demoModels(mode: DemoOperatorMode) {
  const connected = mode === 'ready'
  return {
    connections: connected ? [{ id: '00000000-0000-4000-8000-000000000001', provider: 'openai', method: 'api_key', label: 'OpenAI', status: 'connected', managed: false, keyEnding: 'x7Qa', models: [{ id: 'gpt-demo', name: 'Scripted demo model', efforts: ['medium'], images: true, contextWindow: 200000 }] }] : [],
    selection: connected ? { connectionId: '00000000-0000-4000-8000-000000000001', modelId: 'gpt-demo', effort: 'medium' } : null,
    routes: {},
    backups: [],
    light: null,
  }
}
