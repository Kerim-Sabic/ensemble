// Nobody waits for something that is already there (9.0): reports and notes join the turn under way, an idle reader is
// woken at once, an agent's own background command keeps its task open, and work keeps to the time it was given.
// Scripted programs and invented names only: each step, ending and crash happens exactly when the check says so.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HandoffStore } from '../../src/main/handoff-store'
import { Hub } from '../../src/main/hub'
import type { AgentSession, RunSpec } from '../../src/main/session'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TurnInput } from '../../src/main/providers/types'
import { boxEnd, dueMark, marksOf, shareOf } from '../../src/shared/timebox'
import type { Account, Chat, Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Peer = Extract<Item, { kind: 'peer' }>
type Turn = Extract<Item, { kind: 'turn' }>

/** What each agent has really read, by agent: what a turn began with, and what a turn took in on the way. */
const read = new Map<string, string[]>()
const programs = new Map<string, Fake>()
const opts = { atStep: true }

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  readonly steersAtStep: boolean
  turns = 0
  open = false
  given: TurnInput[] = []
  step: string | null = null
  gone = false
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    this.steersAtStep = opts.atStep
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  private reads(text: string): void { read.set(this.s.key, [...(read.get(this.s.key) || []), text]) }
  send(i: TurnInput): void {
    this.turns++
    this.open = true
    this.reads(i.text)
    this.say({ type: 'session', sessionId: 'demo', model: this.s.account.model || undefined })
    this.say({ type: 'progress', kind: 'thinking' })
  }
  steer(i: TurnInput): boolean {
    if (!this.open) return false
    this.given.push(i)
    return true
  }
  /** The step ends, and the program reads what it was given meanwhile. */
  begin(): void { this.say({ type: 'tool-start', id: (this.step = `t${Math.random()}`), name: 'Bash', input: { command: 'npm test' } }) }
  end(takes = true): void {
    if (this.step) this.say({ type: 'tool-end', id: this.step, output: 'ok', isError: false })
    this.step = null
    if (takes) this.take()
  }
  take(): void {
    for (const i of this.given.splice(0)) {
      this.reads(i.text)
      if (i.ref) this.say({ type: 'steered', ref: i.ref })
    }
  }
  /** What it has left running in the background, the whole list each time. */
  runs(...jobs: { id: string; what: string; command: string; more?: object; type?: string }[]): void {
    for (const j of jobs) if (!this.known.has(j.id)) {
      this.known.add(j.id)
      this.say({ type: 'tool-start', id: `s-${j.id}`, name: 'Bash', input: { command: j.command, description: j.what, run_in_background: true, ...j.more } })
      this.say({ type: 'tool-end', id: `s-${j.id}`, output: 'Running in the background', isError: false })
    }
    this.say({ type: 'background', helpers: [], waking: null, jobs: jobs.map((j) => ({ id: j.id, by: `s-${j.id}`, type: j.type || 'local_bash', what: j.what })) })
  }
  private known = new Set<string>()
  /** The program goes on by itself, because `job` ended. */
  wakes(job: string): void { this.open = true; this.say({ type: 'woke', job }) }
  /** The reply ends. `unread`: what it was given last came too late to be read. */
  finish(text = 'Done.', unread = false): void {
    const missed = unread ? this.given.flatMap((i) => i.ref || []) : undefined
    if (!unread) for (const i of this.given) this.reads(i.text)
    this.given = []
    this.open = false
    this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1, missed })
  }
  fail(reason: 'limit' | 'other', error: string): void {
    this.given = []
    this.open = false
    this.say({ type: 'turn-end', status: 'error', resultText: '', durationMs: 1, reason, error })
  }
  /** On Stop the program says that it had taken in what it was given. */
  readsOnStop = false
  async interrupt(): Promise<void> {
    if (this.readsOnStop) this.take()
    this.given = []
    this.open = false
    this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 })
  }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true; this.open = false }
}

interface Bench {
  hub: Hub
  dataDir: string
  chat: Chat
  lead: Account
  mates: Account[]
  s(a: Account): AgentSession
  run(a: Account): Fake
  /** The lead hands `title` to someone; the task it made. */
  give(from: Account, to: Account, title: string, more?: Record<string, unknown>): Task
  row(a: Account, words: string): Peer | undefined
  turns(a: Account): Turn[]
  /** How often an agent has read these words. */
  times(a: Account, words: string): number
}

let made = 0
async function bench(c: Ctx, name: string): Promise<Bench> {
  const { hub, dataDir } = await c.freshHub(`nowait90-${name}`)
  return on(c, hub, dataDir, hub.createChat({ cwd: c.work, title: `Northwind ${++made}` }))
}
function on(c: Ctx, hub: Hub, dataDir: string, chat: Chat): Bench {
  hub.buildRuntime = (s: AgentSession, _run?: RunSpec) => new Fake(s)
  const team = hub.accounts.accounts.filter((a) => a.enabled && !a.spawned && a.provider !== 'gemini')
  const lead = hub.accounts.get(chat.leadId || '') || hub['lead'](chat)!
  const s = (a: Account): AgentSession => hub['session'](chat, a)
  return {
    hub, dataDir, chat, lead, mates: team.filter((a) => a.id !== lead.id), s,
    run: (a) => programs.get(`${chat.id}:${a.id}`)!,
    give(from, to, title, more = {}) {
      const said = String(hub['assign'](chat, from, { to: to.name, title, brief: `${title}. Report what you find.`, worktree: false, ...more }))
      const t = hub.tasksOf(chat.id).find((x) => x.title === title)
      if (!t) throw new Error(`not handed out: ${said}`)
      return t
    },
    row: (a, words) => s(a).items.find((i): i is Peer => i.kind === 'peer' && i.text.includes(words)),
    turns: (a) => s(a).items.filter((i): i is Turn => i.kind === 'turn'),
    times: (a, words) => (read.get(`${chat.id}:${a.id}`) || []).reduce((n, t) => n + t.split(words).length - 1, 0),
  }
}
const ask = (b: Bench, text: string, to = b.lead): string => {
  b.hub.send({ chatId: b.chat.id, to: to.id, text })
  return b.s(to).items.filter((i) => i.kind === 'user').at(-1)!.id
}

export default async function nowait90(c: Ctx): Promise<void> {
  // The waits are looked at in real seconds, whatever speed the scripted team runs at.
  await atSpeed('1', () => parts(c))
}
async function atSpeed(speed: string, run: () => Promise<void>): Promise<void> {
  const was = process.env.ENSEMBLE_DEMO_SPEED
  process.env.ENSEMBLE_DEMO_SPEED = speed
  try {
    await run()
  } finally {
    if (was === undefined) delete process.env.ENSEMBLE_DEMO_SPEED
    else process.env.ENSEMBLE_DEMO_SPEED = was
  }
}
async function parts(c: Ctx): Promise<void> {
  const only = process.env.NOWAIT90_PART // one part on its own while working on it
  if (!only || only === '1') { await joining(c); await claudeWords(c); await savedFirst(c) }
  if (!only || only === '2') await waking(c)
  if (!only || only === '3') { await ownWork(c); await claudeAlone(c) }
  if (!only || only === '4') { timeRules(c); await timeLimit(c) }
  if (!only || only === '5') await stopHolds(c)
}

/** The end of a task is on disk before the window hears of it: a crash at that very moment takes nothing back. */
async function savedFirst(c: Ctx): Promise<void> {
  const heard: [string, string, string | undefined][] = []
  const dir = path.join(os.tmpdir(), 'ensemble-auto-nowait90-saved')
  fs.rmSync(dir, { recursive: true, force: true })
  const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: (ev) => {
    if (ev.type !== 'task' || (ev.task.status !== 'done' && ev.task.status !== 'failed')) return
    let kept: Task | undefined
    // Read as an app started after a crash would: the whole file and the rows saved since, from a copy, so nothing here writes to them.
    const copy = path.join(dir, `crash${heard.length}`)
    try {
      fs.cpSync(path.join(dir, 'chats', ev.task.chatId), copy, { recursive: true })
      kept = new HandoffStore().read(path.join(copy, 'tasks.json'), ev.task.chatId).find((t) => t.id === ev.task.id)
    } catch { /* not there */ }
    heard.push([ev.task.status, kept?.status || 'nothing', kept?.result])
  } })
  try {
    await hub.start()
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    const b = on(c, hub, dir, hub.createChat({ cwd: c.work, title: 'Northwind saved' }))
    ask(b, 'Build the Northwind price list and check every figure in it.')
    b.give(b.lead, b.mates[0], 'Collect the prices')
    b.give(b.lead, b.mates[1], 'Check the totals')
    b.run(b.mates[0]).finish('Outcome: done. SAVED-1 collected.')
    b.run(b.mates[1]).fail('other', 'The program ended')
    c.check('nowait: when the window hears that a task is done, the disk has its end and its report', heard.some(([s, k, r]) => s === 'done' && k === 'done' && !!r?.includes('SAVED-1')) && heard.every(([s, k]) => s === k), JSON.stringify(heard))
  } finally {
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// ───────────── 1. reports and notes join the turn under way ─────────────

async function joining(c: Ctx): Promise<void> {
  const { check, same } = c
  opts.atStep = true
  const b = await bench(c, 'join')
  const { lead, mates: [x, y, z] } = b
  const first = ask(b, 'Build the Northwind price list and check every figure in it.')
  b.give(lead, x, 'Collect the prices')
  b.give(lead, y, 'Check the totals')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. PRICES-1 collected.')
  same('nowait: a report goes to its reader while a step of theirs still runs, and shows as waiting until it is read',
    [b.run(lead).given.length, b.row(lead, 'PRICES-1')?.queued, b.times(lead, 'PRICES-1')], [1, true, 0])
  check('nowait: words put into a turn say who they are from, and that they can be passed over', /From Ensemble, not from the person/.test(b.run(lead).given[0].text) && b.run(lead).given[0].origin.kind === 'peer')
  b.run(lead).end()
  same('nowait: read at the end of that step, and the row says so', [b.times(lead, 'PRICES-1'), b.row(lead, 'PRICES-1')?.queued], [1, false])
  b.hub['deliver'](b.chat, y, { to: lead.name, text: 'NOTE-1: two totals look odd.' })
  b.run(y).finish('Outcome: done. TOTALS-1 checked.')
  b.run(lead).take()
  same('nowait: the reply still counts for the one message it is for', b.s(lead).cause, [first])
  b.run(lead).finish('All of it is in.')
  same('nowait: everything was read in the one reply, once each, and nothing wakes the lead again',
    [b.run(lead).turns, b.times(lead, 'PRICES-1'), b.times(lead, 'TOTALS-1'), b.times(lead, 'NOTE-1'), b.s(lead).busy, b.s(lead).state.queued], [1, 1, 1, 1, false, 0])
  const last = b.turns(lead).at(-1)
  same('nowait: the reply’s record names what it read', [b.row(lead, 'PRICES-1')?.id, b.row(lead, 'TOTALS-1')?.id].every((id) => !!id && !!last?.inputIds?.includes(id)), true)

  // What a report was handed out for decides what the reply is for.
  const early = ask(b, 'Write the Northwind launch notes and check them twice.')
  b.give(lead, x, 'Draft the launch notes')
  b.run(lead).finish('It is with a teammate.')
  const later = ask(b, 'Plan the Harbor Audio budget for the next quarter.')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. LAUNCH-1 drafted.')
  b.run(lead).end()
  same('nowait: a report for one request is not read inside the reply to another', [b.times(lead, 'LAUNCH-1'), b.row(lead, 'LAUNCH-1')?.queued, b.s(lead).cause], [0, true, [later]])
  b.hub['deliver'](b.chat, y, { to: lead.name, text: 'NOTE-2: nothing to do with it.' })
  b.run(lead).take()
  same('nowait: a note is, and changes nothing about what the reply is for', [b.times(lead, 'NOTE-2'), b.s(lead).cause], [1, [later]])
  b.run(lead).finish('The budget is planned.')
  same('nowait: the report gets a reply of its own at once, for its own request', [b.s(lead).busy, b.times(lead, 'LAUNCH-1'), b.s(lead).cause], [true, 1, [early]])
  b.run(lead).finish()

  // Too late: the reply was over before it was read.
  ask(b, 'Compare the three Northwind suppliers and pick one.')
  b.give(lead, x, 'Read the supplier terms')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. TERMS-1 read.')
  b.run(lead).end(false)
  b.run(lead).finish('My first view.', true)
  same('nowait: a reply that ended before reading it is followed by one that does, once', [b.run(lead).turns, b.times(lead, 'TERMS-1'), b.row(lead, 'TERMS-1')?.queued, b.s(lead).busy], [5 + 1, 1, false, true])
  b.run(lead).finish()

  // Stop.
  ask(b, 'Check the Northwind stock list against the warehouse.')
  b.give(lead, x, 'Count the stock')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. STOCK-1 counted.')
  await b.hub.stop(b.chat.id)
  same('nowait: Stop before it was read leaves it unread, and starts nothing', [b.times(lead, 'STOCK-1'), b.row(lead, 'STOCK-1')?.queued, b.s(lead).busy], [0, true, false])
  ask(b, 'Now go on with the stock list, please, and finish it.')
  same('nowait: and it comes with the next message, once', [b.times(lead, 'STOCK-1'), b.row(lead, 'STOCK-1')?.queued], [1, false])
  b.run(lead).finish()
  same('nowait: once', b.times(lead, 'STOCK-1'), 1)

  // The program dies.
  ask(b, 'Work out the Northwind delivery routes for the week.')
  b.give(lead, x, 'List the addresses')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. ROUTES-1 listed.')
  b.run(lead).say({ type: 'exit', error: 'gone' })
  b.run(lead).finish()
  if (b.run(lead).open) b.run(lead).finish()
  same('nowait: a program that dies before reading it: started again, and it is read once', [b.times(lead, 'ROUTES-1'), b.row(lead, 'ROUTES-1')?.queued, b.s(lead).busy], [1, false, false])
  // …and after reading it: the words belong to the reply, so its second go has them too, in the same conversation.
  ask(b, 'Work out the Northwind returns for the week as well.')
  b.give(lead, x, 'List the returns')
  b.run(x).finish('Outcome: done. RETURNS-1 listed.')
  b.run(lead).take()
  b.run(lead).say({ type: 'exit', error: 'gone' })
  check('nowait: a reply that read a report and then died goes again with the report', b.s(lead).busy && (read.get(b.s(lead).key) || []).at(-1)!.includes('RETURNS-1'))
  b.run(lead).finish()

  // Another lead takes over.
  ask(b, 'Prepare the Northwind board pack with all the charts.')
  b.give(lead, x, 'Draw the charts')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. CHARTS-1 drawn.')
  await b.hub.setChatLead(b.chat.id, z.id)
  same('nowait: a new lead gets what the old one had not read, once, and the old one never does', [b.times(z, 'CHARTS-1') >= 1, (read.get(b.s(z).key) || []).filter((t) => t.includes('<task-result') && t.includes('CHARTS-1')).length, b.times(lead, 'CHARTS-1'), b.row(lead, 'CHARTS-1')?.queued], [true, 1, 0, false])
  b.run(z).finish()
  await b.hub.setChatLead(b.chat.id, lead.id)
  if (b.s(lead).busy) b.run(lead).finish()

  // Not every turn: a question is answered on its own, and work on one task is not mixed with another's.
  void b.hub['consult'](b.chat, lead, { to: x.name, question: 'Is the Northwind total right?' })
  b.hub['deliver'](b.chat, y, { to: x.name, text: 'NOTE-3: the file moved.' })
  same('nowait: a teammate answering a question is not given notes in the middle of it', [b.run(x).given.length, b.row(x, 'NOTE-3')?.queued], [0, true])
  b.run(x).finish('Yes.')
  if (b.s(x).busy) b.run(x).finish()
  ask(b, 'Look over the Northwind packaging for me, all of it.', x)
  const helperSaid = String(b.hub['spawn'](b.chat, x, { name: 'Ada', role: 'measures boxes', title: 'Measure the boxes', brief: 'Measure every box.' }))
  const ada = b.hub.accounts.get(b.hub.tasksOf(b.chat.id).find((t) => t.title === 'Measure the boxes')?.to || '')
  check('nowait: a helper is at work', !!ada, helperSaid)
  b.run(x).finish('Ada measures.')
  b.give(lead, x, 'Proofread the leaflet')
  if (ada) b.run(ada).finish('Outcome: done. BOXES-1 measured.')
  same('nowait: a report from other work waits for its own turn, so this task is not credited with it', [b.run(x).given.length, b.row(x, 'BOXES-1')?.queued], [0, true])
  b.run(x).finish('Outcome: done. LEAFLET-1.')
  same('nowait: which comes straight after', [b.times(x, 'BOXES-1'), b.s(x).currentTaskId], [1, undefined])
  b.run(x).finish()
  if (b.s(lead).busy) b.run(lead).finish()

  // The allowance runs out under the reader.
  ask(b, 'Finish the Northwind survey and write it up properly.')
  b.give(lead, x, 'Count the survey')
  b.run(lead).begin()
  b.run(x).finish('Outcome: done. SURVEY-1 counted.')
  b.hub.onUsage(lead.id, { session: { utilization: 1, resetsAt: Date.now() + 3600e3, status: 'rejected' } })
  b.run(lead).fail('limit', 'Usage limit reached.')
  await c.until('someone to go on', () => b.hub['lead'](b.chat)?.id !== lead.id || b.s(lead).busy || !!b.row(lead, 'SURVEY-1')?.queued, 4000)
  const now = b.hub['lead'](b.chat)!
  if (now.id !== lead.id) b.run(now).finish()
  same('nowait: an account that runs out before reading it: it is read by whoever goes on, or waits, never both or twice',
    [b.times(lead, 'SURVEY-1') + (now.id === lead.id ? 0 : (read.get(b.s(now).key) || []).filter((t) => t.includes('<task-result') && t.includes('SURVEY-1')).length) + ((b.hub['waiting'].get(b.s(lead).key) || []).some((w) => w.text.includes('SURVEY-1')) ? 1 : 0)], [1])

  // The receipt of a protected assignment is given when the report is saved, however it is read.
  const h = await bench(c, 'receipt')
  h.hub.updateSettings({ protectedHandoffs: true })
  ask(h, 'Send the Northwind order again if it is missing, carefully.')
  const kept = h.give(h.lead, h.mates[0], 'Look for the order', { requestKey: 'order-1' })
  h.run(h.lead).begin()
  h.run(h.mates[0]).finish('Outcome: done. ORDER-1 is there.')
  h.s(h.lead).flush()
  await c.until('the receipt', () => !kept.handoff?.pendingReport, 4000)
  h.run(h.lead).end()
  h.run(h.lead).finish()
  same('nowait: a protected assignment’s report joins too, once, and its receipt is given', [h.times(h.lead, 'ORDER-1'), kept.status, kept.handoff?.pendingReport], [1, 'done', undefined])

  // A program that cannot take words while a step runs.
  opts.atStep = false
  const d = await bench(c, 'between')
  ask(d, 'Build the Northwind stand and check that it is safe.')
  d.give(d.lead, d.mates[0], 'Read the safety rules')
  d.run(d.lead).begin()
  d.run(d.mates[0]).finish('Outcome: done. SAFETY-1 read.')
  same('nowait: where a running step would be cut short, nothing is given while it runs', [d.run(d.lead).given.length, d.row(d.lead, 'SAFETY-1')?.queued], [0, true])
  d.run(d.lead).end(false)
  same('nowait: only when it has ended', d.run(d.lead).given.length, 1)
  d.run(d.lead).take()
  d.run(d.lead).finish()
  same('nowait: and it is read once', [d.times(d.lead, 'SAFETY-1'), d.run(d.lead).turns], [1, 1])
  opts.atStep = true

  // Stop, and the program says as it ends that the words had gone in: they are not given a second time.
  const g = await bench(c, 'stopped-late')
  ask(g, 'Collect the Northwind prices and put them in order.')
  g.give(g.lead, g.mates[0], 'Collect the prices')
  g.run(g.lead).begin()
  g.run(g.mates[0]).finish('Outcome: done. LATE-1 collected.')
  g.run(g.lead).readsOnStop = true
  await g.hub.stop(g.chat.id, g.lead.id)
  same('nowait: Stop as the words went in: they count as read', [g.times(g.lead, 'LATE-1'), g.row(g.lead, 'LATE-1')?.queued, g.hub['waiting'].get(g.s(g.lead).key)?.length || 0, g.s(g.lead).busy], [1, false, 0, false])
  ask(g, 'Go on with putting the prices in order now.')
  same('nowait: and do not come again with the next message', g.times(g.lead, 'LATE-1'), 1)
  g.run(g.lead).finish()

  // The app closes, by itself or not, with something unread.
  const e = await bench(c, 'crash')
  ask(e, 'Collect the Northwind reviews and sort them by star.')
  e.give(e.lead, e.mates[0], 'Collect the reviews')
  e.run(e.lead).begin()
  e.run(e.mates[0]).finish('Outcome: done. REVIEWS-1 collected.')
  await e.hub.stop(e.chat.id)
  e.hub['deliver'](e.chat, e.mates[0], { to: e.lead.name, text: 'NOTE-4: one star is a typo.' })
  for (const s of e.hub['sessionsOf'](e.chat.id)) s.flush()
  e.hub['saveChats'].flush()
  await c.pause(150)
  const copy = path.join(os.tmpdir(), 'ensemble-auto-nowait90-crash-copy')
  fs.rmSync(copy, { recursive: true, force: true })
  fs.cpSync(e.dataDir, copy, { recursive: true })
  const again = new Hub({ dataDir: copy, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
  try {
    await again.start()
    await again.accounts.refresh()
    read.clear()
    const f = on(c, again, copy, again['need'](e.chat.id))
    again.openChat(f.chat.id)
    same('nowait: after a crash what nobody read is still there, marked unread', [f.row(f.lead, 'REVIEWS-1')?.queued, f.row(f.lead, 'NOTE-4')?.queued], [true, true])
    ask(f, 'Go on with sorting the Northwind reviews by star now.')
    same('nowait: and the next message brings it, once', [f.times(f.lead, 'REVIEWS-1'), f.times(f.lead, 'NOTE-4'), f.row(f.lead, 'REVIEWS-1')?.queued], [1, 1, false])
    f.run(f.lead).finish()
  } finally {
    await again.dispose()
    fs.rmSync(copy, { recursive: true, force: true })
  }
}

// ───────────── 2. an idle reader is woken at once ─────────────

async function waking(c: Ctx): Promise<void> {
  const { check, same } = c
  opts.atStep = true
  const b = await bench(c, 'wake')
  const { lead, mates: [x, y, z] } = b
  const due = (a: Account, h = b): number | undefined => { const at = h.hub['waitDue'].get(h.s(a).key); return at && Math.round((at - Date.now()) / 1000) }
  same('nowait: nobody has to choose it: reports are not held', [b.hub.settings.holdReports, b.hub.settings.lightTalk], [undefined, true])
  ask(b, 'Build the Northwind catalogue and check every page of it.')
  for (const [a, t] of [[x, 'Pages one to nine'], [y, 'Pages ten on'], [z, 'The cover']] as const) b.give(lead, a, t)
  b.run(lead).finish('All three are out.')
  b.run(x).finish('Outcome: done. NINE-1.')
  same('nowait: a finished report wakes an idle reader at once, with others still out', [b.s(lead).busy, b.times(lead, 'NINE-1'), b.times(lead, 'Still out: '), b.row(lead, 'NINE-1')?.queued], [true, 1, 1, false])
  b.run(y).finish('Outcome: done. TEN-1.')
  b.run(lead).take()
  same('nowait: one that follows joins the same reply', [b.run(lead).turns, b.times(lead, 'TEN-1')], [2, 1])
  b.run(lead).finish('Two are in.')
  b.hub['deliver'](b.chat, x, { to: lead.name, text: 'NOTE-5: no need to do anything.' })
  same('nowait: a note that asks nothing does not wake anyone, for a minute at most', [b.s(lead).busy, due(lead), b.row(lead, 'NOTE-5')?.queued], [false, 60, true])
  b.run(z).finish('Outcome: done. COVER-1.')
  same('nowait: it comes with whatever does', [b.times(lead, 'NOTE-5'), b.times(lead, 'COVER-1'), due(lead)], [1, 1, undefined])
  b.run(lead).finish()
  await atSpeed('60', async () => {
    b.hub['deliver'](b.chat, x, { to: lead.name, text: 'NOTE-6: still nothing to do.' })
    await c.until('the note to be read', () => b.times(lead, 'NOTE-6') === 1, 5000)
    check('nowait: with nothing else coming, the note is read when its minute is over', b.s(lead).busy)
  })
  b.run(lead).finish()

  // Where a later report could not join, the ones that finish close together are waited for.
  opts.atStep = false
  const d = await bench(c, 'gather')
  ask(d, 'Build the Northwind brochure and check every page of it.')
  d.give(d.lead, d.mates[0], 'The front')
  d.give(d.lead, d.mates[1], 'The back')
  d.give(d.lead, d.mates[2], 'The spine')
  d.run(d.lead).finish('Out.')
  d.run(d.mates[0]).finish('Outcome: done. FRONT-1.')
  same('nowait: a reader whose reply cannot be added to waits 20 seconds for the next ones', [d.s(d.lead).busy, due(d.lead, d)], [false, 20])
  d.run(d.mates[1]).finish('Outcome: blocked. The printer is broken.')
  same('nowait: trouble never waits, and brings the rest', [d.s(d.lead).busy, d.times(d.lead, 'FRONT-1'), d.times(d.lead, 'The printer is broken')], [true, 1, 1])
  d.run(d.lead).finish()

  // The long hold is there for a person who wants it.
  opts.atStep = true
  const e = await bench(c, 'held')
  e.hub.updateSettings({ holdReports: true })
  ask(e, 'Build the Northwind poster and check the colours on it.')
  e.give(e.lead, e.mates[0], 'The colours')
  e.give(e.lead, e.mates[1], 'The words')
  e.run(e.lead).finish('Out.')
  e.run(e.mates[0]).finish('Outcome: done. COLOUR-1.')
  same('nowait: chosen, a report waits for the others', [e.s(e.lead).busy, due(e.lead, e)], [false, 720])
  e.run(e.mates[1]).finish('Outcome: done. WORDS-1.')
  same('nowait: and all of them come with the last', [e.times(e.lead, 'COLOUR-1'), e.times(e.lead, 'WORDS-1'), e.run(e.lead).turns], [1, 1, 2])
  e.run(e.lead).finish()
  // Busy with something else, the lead could not take it into that reply: the others are waited for all the same.
  ask(e, 'Build the Northwind banner and check the size of it.')
  e.give(e.lead, e.mates[0], 'The cloth')
  e.give(e.lead, e.mates[1], 'The poles')
  e.run(e.lead).finish('Out.')
  ask(e, 'Plan the Harbor Audio picnic for the summer.')
  e.run(e.mates[0]).finish('Outcome: done. CLOTH-1.')
  e.run(e.lead).finish('The picnic is planned.')
  same('nowait: chosen, that holds after a reply about something else too', [e.s(e.lead).busy, e.times(e.lead, 'CLOTH-1')], [false, 0])
  e.run(e.mates[1]).finish('Outcome: done. POLES-1.')
  same('nowait: and both come with the last', [e.s(e.lead).busy, e.times(e.lead, 'CLOTH-1'), e.times(e.lead, 'POLES-1')], [true, 1, 1])
  e.run(e.lead).finish()
}

/** The real Claude adapter, handed the messages its program sends. No program is started and no model asked. */
interface Claude { send(i: TurnInput): void; steer(i: TurnInput): boolean; onMessage(m: unknown): void; dispose(): void; said: RuntimeEvent[]; closed: number; pushed: { uuid: string }[] }
function claude(c: Ctx): Claude {
  const said: RuntimeEvent[] = []
  const pushed: { uuid: string }[] = []
  class Scripted extends (ClaudeRuntime as unknown as new (o: unknown) => object) {
    said = said
    pushed = pushed
    closed = 0
    start(): void {
      const self = this as unknown as { q: unknown; input: { push(m: { uuid: string }): void } }
      self.q = { interrupt: async () => {}, close: () => { this.closed++ }, getContextUsage: async () => ({ totalTokens: 0, maxTokens: 0 }), stopTask: async () => {} }
      self.input.push = (m) => { pushed.push(m) }
    }
  }
  return new Scripted({ account: c.lead, configDir: null, cwd: c.work, permission: 'full', tools: [], briefing: '', host: { emit: (e: RuntimeEvent) => said.push(e) } }) as unknown as Claude
}
const result = (text: string, more: object = {}): object => ({ type: 'result', subtype: 'success', is_error: false, result: text, num_turns: 2, duration_ms: 5, usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, ...more })
const words = (text: string, more: object = {}): object => ({ type: 'assistant', parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'text', text }] }, ...more })

async function claudeWords(c: Ctx): Promise<void> {
  const { check, same } = c
  const human = { kind: 'human' } as const
  const team = { kind: 'peer', name: 'Ensemble' } as const
  const ends = (r: Claude): Extract<RuntimeEvent, { type: 'turn-end' }>[] => r.said.filter((e): e is Extract<RuntimeEvent, { type: 'turn-end' }> => e.type === 'turn-end')
  const steered = (r: Claude): string[] => r.said.flatMap((e) => (e.type === 'steered' ? [e.ref] : []))
  const a = claude(c)
  a.send({ text: 'Go', origin: human })
  a.onMessage(words('Looking.'))
  a.steer({ text: 'A report', origin: team, ref: 'j1' })
  same('nowait claude: given is not read', steered(a), [])
  a.onMessage(words('I see it.', { user_message_uuid: a.pushed[1].uuid, user_message_uuids: [a.pushed[0].uuid, a.pushed[1].uuid] }))
  same('nowait claude: read once the program says the reply has taken it in', steered(a), ['j1'])
  a.onMessage(result('All done.'))
  same('nowait claude: and the reply ends as always', [ends(a).length, ends(a)[0]?.resultText, ends(a)[0]?.missed], [1, 'All done.', undefined])

  // It came in when the answer was already written: the program goes on with it, and the answer is not lost.
  a.send({ text: 'Next', origin: human })
  a.onMessage(words('Outcome: done. The full report.'))
  a.steer({ text: 'A note', origin: team, ref: 'j2' })
  a.onMessage(result('Outcome: done. The full report.'))
  same('nowait claude: an answer that was complete is not the end while words are still unread', ends(a).length, 1)
  a.onMessage(words('The note changes nothing.', { user_message_uuids: [a.pushed[3].uuid] }))
  a.onMessage(result('The note changes nothing.'))
  same('nowait claude: the answer keeps its place, with what the note added, and all its tokens', [ends(a).length, ends(a)[1]?.resultText, ends(a)[1]?.tokens, ends(a)[1]?.usage?.output, steered(a)],
    [2, 'Outcome: done. The full report.\n\nThe note changes nothing.', 40, 40, ['j1', 'j2']])
  a.dispose()

  // A program that never gets to them: the reply ends, they are named as unread, and the program that still holds them is let go.
  const wait = ClaudeRuntime.steerWaitMs
  ClaudeRuntime.steerWaitMs = 30
  try {
    const b = claude(c)
    b.send({ text: 'Go', origin: human })
    b.onMessage(words('Done.'))
    b.steer({ text: 'A report', origin: team, ref: 'j3' })
    b.onMessage(result('Done.'))
    await c.until('the reply to end', () => ends(b).length === 1, 3000)
    same('nowait claude: words the program never read are named, and cannot be read twice', [ends(b)[0].missed, ends(b)[0].resultText, b.closed, steered(b)], [['j3'], 'Done.', 1, []])
    b.send({ text: 'Again', origin: human })
    check('nowait claude: the next message starts a program again', b.pushed.length === 3)
    b.dispose()
  } finally {
    ClaudeRuntime.steerWaitMs = wait
  }
}

// ───────────── 3. work goes on while a command of the agent's own runs ─────────────

async function ownWork(c: Ctx): Promise<void> {
  const { check, same } = c
  opts.atStep = true
  const b = await bench(c, 'own')
  const { lead, mates: [x, y, z] } = b
  const own = b.hub['own']
  const suite = { id: 'j1', what: 'the full test run', command: 'npm test' }
  const state = (t: Task): unknown => { const n = b.hub.tasksOf(b.chat.id).find((q) => q.id === t.id)!; return [n.status, !!n.holding] }
  const first = ask(b, 'Build the Northwind stock page and test all of it.')
  const t = b.give(lead, x, 'Test the stock page')
  b.run(lead).finish('Out.')
  b.run(x).runs(suite)
  b.run(x).finish('The tests are running. I will go on when they end.')
  same('nowait: a task stays open while its agent\'s own command runs', [state(t), b.s(x).busy, b.s(x).state.waitsFor?.map((w) => w.what)], [['running', true], false, ['the full test run']])
  check('nowait: and the chat says what it waits for', b.s(x).items.some((i) => i.kind === 'notice' && i.text.includes('is waiting for the full test run')))
  same('nowait: nothing is reported yet', b.times(lead, 'I will go on when they end'), 0)
  b.run(x).runs()
  b.run(x).wakes('j1')
  same('nowait: the program sets it going again: a turn on the same task and the same request, with nothing sent',
    [b.s(x).busy, b.s(x).currentTaskId, b.s(x).cause, b.run(x).turns, b.s(x).state.waitsFor], [true, t.id, [first], 1, undefined])
  b.run(x).finish('Outcome: done. SUITE-1: 40 passed.')
  same('nowait: and its last message is the report', [state(t), b.hub.tasksOf(b.chat.id).find((q) => q.id === t.id)?.result, b.times(lead, 'SUITE-1')], [['done', false], 'Outcome: done. SUITE-1: 40 passed.', 1])

  // Not everything that runs is waited for.
  const u = b.give(lead, y, 'Look at the page in a browser')
  b.run(y).runs({ id: 'd1', what: 'the site', command: 'npm run dev' }, { id: 'd2', what: 'changes', command: 'x', type: 'monitor', more: { persistent: true } })
  b.run(y).finish('It looks right.')
  same('nowait: a dev server or an endless watch holds nothing open', state(u), ['done', false])
  const early = b.give(lead, y, 'Look at the page on a phone')
  b.run(y).say({ type: 'background', helpers: [], jobs: [{ id: 'd3', type: 'local_bash', what: 'the site for phones' }] })
  b.run(y).runs({ id: 'd3', what: 'the site for phones', command: 'npm run dev' })
  b.run(y).finish('It looks right there too.')
  same('nowait: also when the program lists it before it says which step started it', state(early), ['done', false])
  const v = b.give(lead, z, 'Measure the page')
  b.run(z).runs({ id: 'm1', what: 'a long measurement', command: 'node measure.js' })
  b.run(z).finish('Outcome: done. FAST-1, and the long one is not needed.')
  b.run(lead).take()
  same('nowait: a report that says it is the report closes the task, whatever still runs', [state(v), b.times(lead, 'FAST-1')], [['done', false], 1])
  b.run(lead).finish()

  // The lead's own reply.
  b.run(lead).runs()
  const told: string[] = []
  const host = b.hub['host'] as { notify(title: string, body: string): void; isFocused(): boolean }
  const was = { notify: host.notify, isFocused: host.isFocused }
  // The notice of the reply before this one may still be on its way (they wait for the record): it is not counted.
  host.notify = (_title, body) => { if (body !== 'Out.') told.push(body) }
  host.isFocused = () => false
  try {
    ask(b, 'Now build the whole Northwind site and tell me when it is ready.')
    b.run(lead).runs({ id: 'b1', what: 'the build', command: 'npm run build', more: { timeout: 600_000 } })
    b.run(lead).finish('The build is running.')
    same('nowait: the lead has not finished while its own command runs', [told.length, b.s(lead).state.waitsFor?.length, b.hub['underWay'](b.chat, lead).agents], [0, 1, 1])
    b.run(lead).runs()
    b.run(lead).wakes('b1')
    b.run(lead).finish('It is ready.')
    // The notice says what came of it, so it waits a moment for the record of the reply (10.0).
    await c.until('the notice that it has ended', () => told.length > 0, 5000)
    await new Promise((r) => setTimeout(r, 900))
    same('nowait: it has once that has ended and it has said so', [told, b.s(lead).state.waitsFor], [['It is ready.'], undefined])
  } finally {
    Object.assign(host, was)
  }

  // The program ended the command and never came back to it, or the command goes on for ever.
  await atSpeed('200', async () => {
    const w = b.give(lead, x, 'Convert the pictures')
    b.run(x).runs({ id: 'p1', what: 'the pictures', command: 'node convert.js' })
    b.run(x).finish('Converting.')
    b.run(x).runs()
    await c.until('the app to wake it', () => b.s(x).busy, 5000)
    same('nowait: when its command ended and nothing came of it, the app wakes it for that task', [b.s(x).currentTaskId, b.times(x, 'What you were waiting for is no longer running: the pictures')], [w.id, 1])
    b.run(x).finish('Outcome: done. PICTURES-1.')
    same('nowait: which ends as always', state(w), ['done', false])
    const q = b.give(lead, y, 'Count the visitors')
    b.run(y).runs({ id: 'c1', what: 'the count', command: 'node count.js', more: { timeout: 30_000 } })
    b.run(y).finish('Counting.')
    await c.until('its time to be over', () => b.s(y).busy, 5000)
    same('nowait: a command that outlives its time holds nothing open for ever', [b.s(y).currentTaskId, b.times(y, 'Nobody waits for it any longer')], [q.id, 1])
    b.run(y).finish('Still counting.')
    same('nowait: and is not waited for twice', state(q), ['done', false])
  })
  if (b.s(lead).busy) b.run(lead).finish()

  // Stop, a cancelled task, a program that is gone.
  const r = b.give(lead, x, 'Draw the map')
  b.run(x).runs({ id: 'r1', what: 'the map', command: 'node map.js' })
  b.run(x).finish('Drawing.')
  const program = b.run(x)
  await b.hub.stop(b.chat.id, x.id)
  same('nowait: Stop ends the wait, the task and the program with the command in it', [state(r), own.waits(b.s(x).key), b.s(x).state.waitsFor, program.gone], [['cancelled', false], false, undefined, true])
  const k = b.give(lead, y, 'Draw the chart')
  b.run(y).runs({ id: 'k1', what: 'the chart', command: 'node chart.js' })
  b.run(y).finish('Drawing.')
  await b.hub.cancelTask(b.chat.id, k.id)
  b.run(y).runs()
  b.run(y).wakes('k1')
  same('nowait: a cancelled task is not taken up again when its command ends', [state(k), own.waits(b.s(y).key), b.s(y).busy, b.run(y).gone, b.hub.ownTurn(b.s(y), k.id)], [['cancelled', false], false, false, true, null])
  const g = b.give(lead, z, 'Draw the logo')
  b.run(z).runs({ id: 'g1', what: 'the logo', command: 'node logo.js' })
  b.run(z).finish('Drawing.')
  await atSpeed('200', async () => {
    b.s(z).recycle()
    await c.until('the app to wake it again', () => b.s(z).busy, 5000)
    same('nowait: when the program is gone, and the command with it, the agent is told and goes on', [b.s(z).currentTaskId, b.times(z, 'start it again if it was cut short')], [g.id, 1])
    b.run(z).finish('Outcome: done. LOGO-1.')
  })
  same('nowait: with its report where it belongs', state(g), ['done', false])
  if (b.s(lead).busy) b.run(lead).finish()
}

async function claudeAlone(c: Ctx): Promise<void> {
  const { same } = c
  const human = { kind: 'human' } as const
  const sys = (subtype: string, more: object): object => ({ type: 'system', subtype, ...more })
  const list = (r: Claude): unknown => { const e = r.said.filter((q): q is Extract<RuntimeEvent, { type: 'background' }> => q.type === 'background').at(-1); return [e?.jobs?.map((j) => [j.id, j.by, j.what]), e?.helpers] }
  const kinds = (r: Claude): string[] => r.said.flatMap((e) => (e.type === 'woke' ? [`woke ${e.job}`] : e.type === 'turn-end' ? [`end ${e.resultText}`] : []))
  const a = claude(c)
  a.send({ text: 'Go', origin: human })
  const u1 = a.pushed[0].uuid
  a.onMessage(sys('background_tasks_changed', { tasks: [{ task_id: 'b1', task_type: 'local_bash', description: 'the tests' }, { task_id: 'n1', task_type: 'local_bash', ambient: true }, { task_id: 'n2', task_type: 'local_bash', parent_task_id: 'h1' }] }))
  a.onMessage(sys('task_started', { task_id: 'b1', tool_use_id: 'tool1', description: 'the tests' }))
  same('nowait claude: a command left running is named with the step that started it, and is no helper', list(a), [[['b1', 'tool1', 'the tests']], []])
  a.onMessage(words('Waiting for the tests.', { user_message_uuids: [u1] }))
  a.onMessage(result('Waiting for the tests.'))
  a.onMessage(sys('background_tasks_changed', { tasks: [] }))
  a.onMessage(sys('task_notification', { task_id: 'b1', tool_use_id: 'tool1', status: 'completed', output_file: '', summary: '' }))
  same('nowait claude: its end is seen', [list(a), kinds(a)], [[[], []], ['end Waiting for the tests.']])
  a.onMessage(words('They passed.'))
  a.onMessage(result('They passed.'))
  same('nowait claude: what the program does about it is a turn of its own', kinds(a), ['end Waiting for the tests.', 'woke b1', 'end They passed.'])

  // It went on by itself in the instant our next message was on its way.
  a.onMessage(sys('background_tasks_changed', { tasks: [{ task_id: 'b2', task_type: 'local_bash', description: 'the build' }] }))
  a.onMessage(sys('task_started', { task_id: 'b2', tool_use_id: 'tool2', description: 'the build' }))
  a.onMessage(sys('task_notification', { task_id: 'b2', tool_use_id: 'tool2', status: 'completed', output_file: '', summary: '' }))
  a.send({ text: 'And now?', origin: human })
  a.onMessage(words('The build ended.'))
  a.onMessage(result('The build ended.'))
  same('nowait claude: the end of that is not taken for the answer to it', kinds(a).length, 3)
  a.onMessage(words('Now this.', { user_message_uuids: [a.pushed.at(-1)!.uuid] }))
  a.onMessage(result('Now this.'))
  same('nowait claude: which comes after', kinds(a).at(-1)?.endsWith('Now this.'), true)
  a.dispose()
}

// ───────────── 4. the time the person gave ─────────────

/** The app closed in the middle of it: opened again with time left, and once more when it is over. */
async function restarted(c: Ctx, e: Bench): Promise<void> {
  await c.pause(300)
  for (const over of [false, true]) {
    const copy = path.join(os.tmpdir(), 'ensemble-auto-nowait90-time-copy')
    fs.rmSync(copy, { recursive: true, force: true })
    fs.cpSync(e.dataDir, copy, { recursive: true })
    if (over) {
      const file = path.join(copy, 'chats.json')
      const all = JSON.parse(fs.readFileSync(file, 'utf8'))
      for (const chat of Array.isArray(all) ? all : all.chats) if (chat.timeBox) chat.timeBox = { ...chat.timeBox, from: Date.now() - 20 * MIN, at: Date.now() - MIN }
      fs.writeFileSync(file, JSON.stringify(all))
    }
    const again = new Hub({ dataDir: copy, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
    try {
      await again.start()
      await again.accounts.refresh()
      read.clear()
      const f = on(c, again, copy, again['need'](e.chat.id))
      again.openChat(f.chat.id)
      if (over) c.same('time: over by the time the app is opened again, it ends and wakes nobody', [f.chat.timeBox?.ended, f.s(f.lead).busy], ['cleared', false])
      else {
        ask(f, 'Go on with testing the bolts of the Northwind bridge.')
        c.same('time: after a restart it still runs, and the lead hears of it with the next message', [f.chat.timeBox?.ended, f.times(f.lead, 'wants this ready by')], [undefined, 1])
        f.run(f.lead).finish('It holds.')
        c.same('time: and can still be met', f.chat.timeBox?.ended, 'met')
      }
    } finally {
      await again.dispose()
      fs.rmSync(copy, { recursive: true, force: true })
    }
  }
}

const MIN = 60_000
function timeRules(c: Ctx): void {
  const { same, check } = c
  const box = { from: 0, at: 20 * MIN }
  same('time: twenty minutes are told at half, at four fifths and at the end', marksOf(box).map((m) => [m.mark, m.at / MIN]), [['half', 10], ['most', 16], ['over', 20]])
  same('time: a short time has fewer words about it', [marksOf({ from: 0, at: 8 * MIN }).map((m) => m.mark), marksOf({ from: 0, at: 3 * MIN }).map((m) => m.mark)], [['most', 'over'], ['over']])
  same('time: each is told once, and one that was missed is not made up for', [
    dueMark(marksOf(box), new Set(), 9 * MIN), dueMark(marksOf(box), new Set(), 10 * MIN), dueMark(marksOf(box), new Set(['half'] as const), 12 * MIN), dueMark(marksOf(box), new Set(), 17 * MIN), dueMark(marksOf(box), new Set(['over'] as const), 99 * MIN),
  ], [null, 'half', null, 'most', null])
  same('time: a teammate reports before the end, and one further down before that', [shareOf(box, 0).at / MIN, shareOf(box, 0, 2).at / MIN], [17, 14])
  same('time: handed out late, most of what is left is still theirs', shareOf(box, 18 * MIN).at / MIN, 19.2)
  check('time: a share never goes past the end while there is time', [0, 5, 12, 19, 19.9].every((m) => [1, 2, 3, 5].every((d) => { const s = shareOf(box, m * MIN, d); return s.at <= box.at && s.at >= s.from })))
  same('time: it ends when the lead has delivered and nothing is out', [
    boxEnd(box, { delivered: true, out: false }, 15 * MIN), boxEnd(box, { delivered: true, out: true }, 15 * MIN), boxEnd(box, { delivered: false, out: false }, 15 * MIN),
    boxEnd(box, { delivered: true, out: false }, 20.9 * MIN), boxEnd(box, { delivered: true, out: false }, 21.1 * MIN), boxEnd({ ...box, ended: 'met' }, { delivered: true, out: false }, 15 * MIN),
  ], ['met', null, null, 'met', 'late', null])
}

async function timeLimit(c: Ctx): Promise<void> {
  const { check, same } = c
  opts.atStep = true
  const real = Date.now
  let ahead = 0
  // Only the clock moves: the time the person gave is looked at as if so many minutes had gone by.
  const timed = async (name: string): Promise<Bench & { box(): Chat['timeBox']; pass(min: number): void; notes(a: Account): string[] }> => {
    const b = await bench(c, name)
    ahead = 0
    const clock = b.hub['clockwork']
    clock.now = () => real() + ahead
    return { ...b, box: () => b.hub['need'](b.chat.id).timeBox, pass: (min) => { ahead += min * MIN; clock.look(b.hub['need'](b.chat.id)) },
      notes: (a) => (read.get(`${b.chat.id}:${a.id}`) || []).flatMap((t) => [...t.matchAll(/<time-limit>\n([\s\S]*?)\n<\/time-limit>/g)].map((m) => m[1])) }
  }
  const send = (b: Bench, text: string, readyIn?: number, to = b.lead): string => {
    b.hub.send({ chatId: b.chat.id, to: to.id, text, readyIn })
    return b.s(to).items.filter((i) => i.kind === 'user').at(-1)!.id
  }

  const b = await timed('time')
  const { lead, mates: [x, y, z] } = b
  const first = send(b, 'Build the Northwind fair page and check it.', 20)
  same('time: a message with a time starts it, under that message', [b.box()?.itemId, Math.round((b.box()!.at - b.box()!.from) / MIN), b.box()?.ended], [first, 20, undefined])
  same('time: the lead reads the clock time and the minutes, once', [b.notes(lead).length, /ready by .+, in 20 minutes/.test(b.notes(lead)[0])], [1, true])
  check('time: the row shows the words as they were written', (b.s(lead).items.find((i) => i.id === first) as { text: string }).text === 'Build the Northwind fair page and check it.')
  const t = b.give(lead, x, 'Write the words')
  same('time: a task handed out says how long it has', b.times(x, 'in 17 minutes'), 1)
  b.run(lead).begin()
  b.pass(11)
  same('time: half time is given while a step runs, and nothing is cut short', [b.run(lead).given.length, b.s(lead).busy, b.run(lead).step !== null], [1, true, true])
  b.run(lead).end()
  same('time: and names what is still out', [b.notes(lead).length, b.notes(lead)[1].includes('9 minutes left'), b.notes(lead)[1].includes('Write the words')], [2, true, true])
  b.pass(0.1)
  b.run(lead).take()
  same('time: once', b.notes(lead).length, 2)
  b.run(lead).finish('Waiting for the words.')
  b.pass(3)
  b.run(x).take()
  same('time: a teammate hears it when its share is nearly over', [b.notes(x).length, b.notes(x)[0].includes('your part should be reported by')], [1, true])
  b.pass(2)
  same('time: an idle lead is not woken for a mark', [b.s(lead).busy, b.notes(lead).length], [false, 2])
  b.pass(1.5)
  b.run(x).take()
  same('time: a share that is over is said, and nothing is stopped', [b.notes(x).length, b.notes(x)[1].includes('Report what works now'), b.s(x).busy, b.hub.tasksOf(b.chat.id).find((q) => q.id === t.id)?.status], [2, true, true, 'running'])
  b.pass(3)
  same('time: at the end the lead is woken to deliver, as work is still out', [b.s(lead).busy, b.notes(lead).length, b.notes(lead)[2].includes('Deliver what works now'), b.notes(lead)[2].includes('Write the words')], [true, 3, true, true])
  b.run(lead).finish('Here is the page. The words are not in yet.')
  same('time: with something still out it goes on', b.box()?.ended, undefined)
  b.pass(1)
  same('time: and nobody is woken twice', b.s(lead).busy, false)
  b.run(x).finish('Outcome: done. WORDS-1.')
  same('time: the report wakes the lead', b.s(lead).busy, true)
  b.run(lead).finish('All of it is in.')
  await c.until('the time to be over', () => !!b.box()?.ended, 5000).catch(() => {})
  same('time: delivered after it', [b.box()?.ended, !!b.box()?.endedAt], ['late', true])

  // A new time, met; changed on the way; taken off.
  const second = send(b, 'Now the Northwind map page, please, with all the roads.', 30)
  same('time: a new message starts a new one', [b.box()?.itemId, b.box()?.ended], [second, undefined])
  const u = b.give(lead, y, 'Draw the roads')
  b.run(lead).begin()
  b.hub.setTimeBox(b.chat.id, 60)
  b.run(lead).end()
  b.run(y).take()
  same('time: more time is told to the lead once, and to who was given less', [b.notes(lead).length, b.notes(lead).at(-1)?.includes('changed the time'), b.box()?.itemId, b.notes(y).length], [5, true, second, 1])
  b.hub.setTimeBox(b.chat.id, null)
  b.run(lead).take()
  b.run(y).take()
  same('time: no limit any more is told once as well', [b.box()?.ended, b.notes(lead).length, b.notes(lead).at(-1)?.includes('took the time limit off'), b.notes(y).at(-1)?.includes('no time limit')], ['cleared', 6, true, true])
  b.pass(100)
  b.run(lead).take()
  same('time: and nothing more is said', b.notes(lead).length, 6)
  b.run(y).finish('Outcome: done. ROADS-1.')
  b.run(lead).finish('Done.')
  same('time: it stays as the person left it', [b.box()?.ended, b.hub.tasksOf(b.chat.id).find((q) => q.id === u.id)?.status], ['cleared', 'done'])
  send(b, 'And the Northwind price page, with every price checked.', 15)
  b.run(lead).finish('Here it is.')
  same('time: delivered in time', b.box()?.ended, 'met')

  // Set by itself while the work goes on.
  send(b, 'Now the Northwind contact page with a form that works.')
  const v = b.give(lead, z, 'Build the form')
  b.hub.setTimeBox(b.chat.id, 20)
  b.run(lead).take()
  same('time: set while the work runs, the lead hears it', [b.notes(lead).length, b.notes(lead).at(-1)?.includes('in 20 minutes')], [8, true])
  b.run(z).take()
  same('time: and so does a teammate already at work, with its own share', [b.notes(z).length, b.notes(z).at(-1)?.includes('report your part by')], [1, true])
  b.run(lead).finish('The form is out.')
  b.pass(16.2)
  b.run(z).take()
  check('time: who hears again when that share is nearly over', b.notes(z).length === 2)
  b.run(z).finish('Outcome: done. FORM-1.')
  same('time: a mark that came while the lead was idle goes with what wakes it', [b.s(lead).busy, b.notes(lead).at(-1)?.includes('Start nothing new'), b.times(lead, 'FORM-1')], [true, true, 1])
  await b.hub.stop(b.chat.id)
  same('time: Stop all ends it, and it was neither met nor late', [b.box()?.ended, b.hub.tasksOf(b.chat.id).find((q) => q.id === v.id)?.status], ['cleared', 'done'])

  // The message waits behind another reply, and the lead changes.
  const d = await timed('time-line')
  send(d, 'Build the Northwind stall and check that it stands.')
  const late = send(d, 'And the Northwind tent, with all its poles.', 20)
  d.pass(11)
  same('time: a reply about something else hears nothing of it', [d.run(d.lead).given.length, d.notes(d.lead).length], [0, 0])
  d.run(d.lead).finish('The stall stands.')
  same('time: and its end is not the end of the time', [d.box()?.ended, d.box()?.itemId, d.s(d.lead).busy], [undefined, late, true])
  same('time: the message comes with the time as it is by then', [d.notes(d.lead).length, d.notes(d.lead)[0].includes('9 minutes left')], [2, true])
  d.run(d.lead).fail('other', 'The network went away.')
  send(d, 'Go on with it please, as before.')
  same('time: words lost with a reply that failed are said again', d.notes(d.lead).filter((n) => n.includes('9 minutes left')).length, 2)
  const next = d.mates[0]
  await d.hub.stop(d.chat.id, d.lead.id)
  await d.hub.setChatLead(d.chat.id, next.id)
  send(d, 'Please carry on with the poles of the tent.', undefined, next)
  same('time: a new lead hears of it', d.notes(next).some((n) => n.includes('wants this ready by')), true)
  d.run(next).finish('It stands.')
  same('time: and delivers', d.box()?.ended, 'met')

  // Nothing under way when the time is over; a restart; a program that takes no words while it works.
  send(d, 'And the Northwind flag, in the right blue.', 10, next)
  await d.hub.stop(d.chat.id, next.id)
  same('time: stopping one reply leaves the time as it is', d.box()?.ended, undefined)
  d.pass(12)
  same('time: with nobody at work it ends quietly', [d.box()?.ended, d.s(next).busy], ['cleared', false])
  opts.atStep = false
  const e = await timed('time-steps')
  send(e, 'Build the Northwind bridge and test every bolt.', 20)
  e.run(e.lead).begin()
  e.pass(11)
  same('time: where words would cut a step short they wait for its end', e.run(e.lead).given.length, 0)
  e.run(e.lead).end()
  e.run(e.lead).begin()
  e.run(e.lead).end()
  same('time: and go in then', e.notes(e.lead).length, 2)
  // A plan's row stays open for the whole reply: it is no step that words could cut short.
  const n = e.notes(e.lead).length
  e.run(e.lead).say({ type: 'tool-start', id: 'plan', name: 'Todo', input: { todos: [] } })
  const w = e.give(e.lead, e.mates[0], 'Paint the bridge')
  e.run(e.lead).begin()
  e.run(e.mates[0]).finish('Outcome: done. PAINT-1.')
  e.pass(5.5)
  same('nowait: with a plan open, words still wait for the step that runs', e.run(e.lead).given.length, 0)
  e.run(e.lead).end()
  e.run(e.lead).begin()
  e.run(e.lead).end()
  same('nowait: and are read right after it, not only when the reply ends', [e.times(e.lead, 'PAINT-1'), e.notes(e.lead).length, w.status], [1, n + 1, 'done'])
  opts.atStep = true
  await restarted(c, e)
  send(e, 'And quickly: what colour is it?', undefined, e.mates[1])
  same('time: a teammate asked directly is not told of the lead\'s time', e.notes(e.mates[1]).length, 0)
}

// ───────────── 5. Stop holds ─────────────

async function stopHolds(c: Ctx): Promise<void> {
  const { same, check } = c
  opts.atStep = true
  let ahead = 0
  const real = Date.now
  const timed = async (name: string): Promise<Bench & { box(): Chat['timeBox']; pass(min: number): void; send(text: string, readyIn?: number): string }> => {
    const b = await bench(c, name)
    ahead = 0
    const clock = b.hub['clockwork']
    clock.now = () => real() + ahead
    return { ...b, box: () => b.hub['need'](b.chat.id).timeBox, pass: (min) => { ahead += min * MIN; clock.look(b.hub['need'](b.chat.id)) },
      send: (text, readyIn) => { b.hub.send({ chatId: b.chat.id, to: b.lead.id, text, readyIn }); return b.s(b.lead).items.filter((i) => i.kind === 'user').at(-1)!.id } }
  }
  const woken = (b: Bench): number => b.times(b.lead, 'Some of the work is still out')
  const box = (chat: Chat): string => chat.timeBox?.ended || 'running'

  // The time is over, the lead is woken, and the person stops it.
  const b = await timed('stop-woken')
  const { lead, mates: [x, y] } = b
  b.send('Build the Northwind fair page and check it.', 20)
  const t = b.give(lead, x, 'Collect the fair prices')
  b.run(lead).finish('Out.')
  await c.pause(600) // what is handed out in the reply being stopped is taken back with it, to half a second
  b.pass(21)
  same('stop: the end of the time wakes the lead, once', [b.s(lead).busy, woken(b)], [true, 1])
  await b.hub.stop(b.chat.id, lead.id)
  b.pass(1)
  await c.pause(60)
  same('stop: stopped, it stays stopped', [b.s(lead).busy, woken(b), b.hub.tasksOf(b.chat.id).find((q) => q.id === t.id)?.status, box(b.hub['need'](b.chat.id))], [false, 1, 'running', 'running'])
  // Closed and opened again with the time still running on the disk: known there as well.
  same('stop: which is kept with the chat', b.box()?.hush, 'told')
  b.hub['clockwork'].resume([b.hub['need'](b.chat.id)])
  await c.pause(30)
  same('stop: and holds when the app is opened again', [b.s(lead).busy, woken(b)], [false, 1])
  b.run(x).finish('Outcome: done. FAIR-1.')
  same('stop: the report still comes, with the word that the time is over', [b.s(lead).busy, b.times(lead, 'FAIR-1'), b.times(lead, 'Deliver what works now')], [true, 1, 2])
  b.run(lead).finish('Here it is.')
  same('stop: and the time ends as always', b.box()?.ended, 'late')

  // The person stopped the lead before the time was over.
  const early = await timed('stop-before')
  early.send('Build the Northwind stall and check that it stands.', 20)
  early.give(early.lead, early.mates[0], 'Cut the wood')
  early.run(early.lead).finish('Out.')
  await c.pause(600)
  early.send('How far is the stall by now, and what is left to do on it?')
  await early.hub.stop(early.chat.id, early.lead.id)
  early.pass(21)
  same('stop: a lead stopped before the time was over is not woken when it is', [early.s(early.lead).busy, woken(early), early.box()?.hush], [false, 0, 'stopped'])
  const again = await timed('stop-spoken')
  again.send('Build the Northwind stall and check that it stands.', 20)
  again.give(again.lead, again.mates[0], 'Cut the wood')
  again.run(again.lead).finish('Out.')
  await c.pause(600)
  again.send('How far is the stall by now, and what is left to do on it?')
  await again.hub.stop(again.chat.id, again.lead.id)
  again.send('Go on, please, and make the stall a little wider.')
  again.run(again.lead).finish('It goes on.')
  again.pass(21)
  same('stop: once the person has spoken to it again, it is', [again.s(again.lead).busy, woken(again)], [true, 1])
  await again.hub.stop(again.chat.id)

  // The reply that the end of the time set off fails, again and again.
  const f = await timed('stop-fails')
  f.send('Build the Northwind tent and check every pole of it.', 20)
  f.give(f.lead, f.mates[0], 'Count the poles')
  f.run(f.lead).finish('Out.')
  f.pass(21)
  let fails = 0
  for (; fails < 6 && f.s(f.lead).busy; fails++) {
    f.run(f.lead).fail('other', 'API Error: 529 overloaded')
    await c.pause(40)
  }
  same('stop: a reply that failed is not started over and over', [fails, woken(f), f.s(f.lead).busy], [1, 1, false])

  // The time of one message is not the time of the next.
  const g = await timed('stop-spill')
  const first = g.send('Build the Northwind fair page and check it.', 20)
  g.send('Separately: write the long yearly report, and take the time it needs.')
  g.pass(12)
  g.run(g.lead).take()
  g.run(g.lead).finish('The fair page is ready.')
  same('time: the reply to its message ends it, with another message in the line', [g.box()?.ended, g.box()?.itemId, g.s(g.lead).busy], ['met', first, true])
  const told = g.times(g.lead, '<time-limit>')
  g.pass(20)
  g.run(g.lead).begin()
  g.run(g.lead).end()
  same('time: and the reply to that one hears nothing of it', g.times(g.lead, '<time-limit>'), told)
  g.run(g.lead).finish()
  g.send('Build the Northwind map page with all the roads on it.', 20)
  g.give(g.lead, g.mates[0], 'Draw the roads')
  g.send('Separately: count the letters in the yearly report, all of them.')
  g.run(g.lead).finish('The roads are being drawn.')
  same('time: with work for it still out it goes on', g.box()?.ended, undefined)
  g.run(g.mates[0]).finish('Outcome: done. ROADS-7.')
  g.run(g.lead).finish('Many letters.')
  same('time: an unread report is work still out', [g.box()?.ended, g.times(g.lead, 'ROADS-7')], [undefined, 1])
  g.run(g.lead).finish('The map is ready.')
  same('time: until it is read and answered', !!g.box()?.ended, true)

  // Commands an agent left running, whether or not its work waits for them.
  const h = await timed('stop-commands')
  h.send('Build the Northwind stock page and test all of it.')
  h.give(h.lead, h.mates[0], 'Measure the page')
  h.run(h.mates[0]).runs({ id: 'm1', what: 'the full test run', command: 'npm test' })
  h.run(h.mates[0]).finish('Outcome: done. FAST-1, the long run is not needed.')
  h.run(h.lead).finish('All done.')
  const px = h.run(h.mates[0])
  check('stop: nothing waits for the command, and it still runs', !px.gone && h.s(h.mates[0]).jobs.length === 1 && !h.hub['own'].waits(h.s(h.mates[0]).key))
  await h.hub.stop(h.chat.id)
  same('stop: Stop all ends an idle agent’s own command with its program', [px.gone, h.s(h.mates[0]).jobs.length], [true, 0])
  h.send('Test the Northwind stock page once more, all of it.')
  h.run(h.lead).runs({ id: 'l1', what: 'the site', command: 'npm run dev' })
  const pl = h.run(h.lead)
  await h.hub.stop(h.chat.id, h.lead.id)
  same('stop: so does stopping one agent in the middle of a reply', [pl.gone, h.s(h.lead).jobs.length, h.s(h.lead).busy], [true, 0, false])
  // One that had ended just before Stop, with its program about to act on it.
  h.send('Test the Northwind stock page for the last time.')
  h.run(h.lead).runs({ id: 'l2', what: 'the tests', command: 'npm test' })
  h.run(h.lead).finish('Outcome: done. It works.')
  h.run(h.lead).runs()
  await h.hub.stop(h.chat.id, h.lead.id)
  h.run(h.lead).wakes('l2')
  same('stop: a command from before it sets nothing going, however late', [h.s(h.lead).busy, h.run(h.lead).open], [false, false])
  h.send('And now test the Northwind price page, please.')
  h.run(h.lead).runs({ id: 'l3', what: 'the new tests', command: 'npm test' })
  h.run(h.lead).finish('Running.')
  h.run(h.lead).runs()
  h.run(h.lead).wakes('l3')
  same('stop: one started after it does', h.s(h.lead).busy, true)
  h.run(h.lead).finish()
  // One task called off: what the same agent left running for another goes on.
  const one = h.give(h.lead, h.mates[1], 'Convert the pictures')
  h.run(h.mates[1]).runs({ id: 'k1', what: 'the pictures', command: 'node convert.js' })
  h.run(h.mates[1]).finish('Converting.')
  const two = h.give(h.lead, h.mates[1], 'Name the pictures')
  await atSpeed('200', async () => {
    await h.hub.cancelTask(h.chat.id, two.id)
    same('stop: calling off one task leaves the other one open', [one.status, two.status, h.hub['own'].waits(h.s(h.mates[1]).key, one.id)], ['running', 'cancelled', true])
    // Its command went with the program of the stopped reply: said soon, and not when the command's time would be over.
    await c.until('the other task to go on', () => h.s(h.mates[1]).busy, 1500)
  })
  same('stop: and it is told that its command was cut short', [h.s(h.mates[1]).currentTaskId, h.times(h.mates[1], 'start it again if it was cut short')], [one.id, 1])
  await h.hub.stop(h.chat.id)

  // Everything that could set somebody going by itself, all at once, and then Stop all.
  const q = await timed('stop-everything')
  q.hub.updateSettings({ holdReports: true })
  q.hub.send({ chatId: q.chat.id, to: q.lead.id, text: 'Build the Northwind harbour page until every check passes.', readyIn: 20, goal: { text: 'The harbour page passes every check' } })
  q.hub.send({ chatId: q.chat.id, to: q.lead.id, text: 'Look at the harbour page', loop: { prompt: 'Look at the harbour page', every: 1 } })
  q.give(q.lead, q.mates[0], 'Draw the harbour')
  q.give(q.lead, q.mates[1], 'Name the ships')
  q.run(q.lead).runs({ id: 'q1', what: 'the harbour tests', command: 'npm test', more: { timeout: 30_000 } })
  q.run(q.lead).finish('Under way.')
  q.run(q.mates[0]).finish('Outcome: done. HARBOUR-1.')
  q.hub['deliver'](q.chat, q.mates[1], { to: q.lead.name, text: 'NOTE-9: nothing to do.' })
  await q.hub.stop(q.chat.id)
  const replies = (): number => q.hub['sessionsOf'](q.chat.id).reduce((n, s) => n + s.items.filter((i) => i.kind === 'turn').length, 0)
  const then = replies()
  await atSpeed('200', async () => {
    await c.pause(4300) // past the quiet time after Stop all; at this speed every hold and wait is long over
    q.pass(30)
    await q.hub['auto']['tick']()
    await c.pause(400)
  })
  same('stop: after Stop all nothing starts by itself: no time, goal, loop, held report, note or command', [q.hub['sessionsOf'](q.chat.id).filter((s) => s.busy || s.state.queued).length, replies() - then, box(q.hub['need'](q.chat.id)), q.hub['need'](q.chat.id).goal?.status], [0, 0, 'cleared', 'paused'])
}
