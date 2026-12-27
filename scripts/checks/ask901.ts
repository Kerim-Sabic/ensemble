// A question between teammates (9.0.1): someone in the middle of an hour's work answers it through a copy of their
// conversation, the asker never stands still for more than two minutes, and a late answer is a note, once.
// Scripted programs and invented names only.
import fs from 'node:fs'
import path from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { Hub } from '../../src/main/hub'
import type { AgentSession } from '../../src/main/session'
import { sideOnly } from '../../src/main/providers/claude'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import type { Account, Chat, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
type Card = Extract<Item, { kind: 'ask' }>
type Peer = Extract<Item, { kind: 'peer' }>

/** An agent's own program: it does what the check says, when it says so. */
class Work implements AgentRuntime {
  static of = new Map<string, Work>()
  readonly host: RuntimeHost
  readonly steersAtStep = true
  read: string[] = []
  steered: string[] = []
  open = false
  gone = false
  stops = 0
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    Work.of.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: TurnInput): void {
    this.open = true
    this.read.push(i.text)
    this.say({ type: 'session', sessionId: `talk-${this.s.account.id}`, model: 'claude-opus-5-6' })
    this.say({ type: 'progress', kind: 'thinking' })
  }
  steer(i: TurnInput): boolean { this.steered.push(i.text); return this.open }
  step(id: string, command: string): void { this.say({ type: 'tool-start', id, name: 'Bash', input: { command } }) }
  finish(text = 'Done.'): void { this.open = false; this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.stops++; this.open = false; this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true; this.open = false }
}

/** The program of a copy. */
class Copy implements AgentRuntime {
  static all: Copy[] = []
  given: TurnInput[] = []
  stopped = false
  gone = false
  constructor(readonly o: RuntimeOptions) { Copy.all.push(this) }
  static get last(): Copy | undefined { return Copy.all.at(-1) }
  say(ev: RuntimeEvent): void { if (!this.gone) this.o.host.emit(ev) }
  send(i: TurnInput): void { this.given.push(i); this.say({ type: 'session', sessionId: 'copy', model: 'claude-opus-5-6' }) }
  done(text: string): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 5, usage: { input: 10, cacheWrite: 0, cacheRead: 700, output: 5 } }) }
  fail(reason: 'limit' | 'other'): void { this.say({ type: 'turn-end', status: 'error', resultText: '', durationMs: 1, reason, error: 'no' }) }
  async interrupt(): Promise<void> { this.stopped = true }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

/** Two minutes of the app are this long here. */
const TWO = 300
const LATE = TWO * 1.7

export default async function ask901(c: Ctx): Promise<void> {
  const { check, same, until, pause } = c
  const { hub, dataDir } = await c.freshHub('ask901')
  const h = hub as Any
  hub.buildRuntime = (s: AgentSession) => new Work(s)
  const side = h.sideRuntime.bind(hub)
  h.sideRuntime = (...a: Any[]) => new Copy(side(...a).o)
  h.wait = (ms: number) => (ms * TWO) / 120_000

  let n = 0
  /** A chat with the lead at work and one more agent, which has a conversation and is at work on a long step (or free). */
  const bench = async (atWork = true) => {
    const chat: Chat = hub.createChat({ cwd: c.work, title: `Northwind ${++n}` })
    const lead = h.lead(chat) as Account
    const said = String(h.spawn(chat, lead, { name: `Ada${n}`, role: 'keeps the totals', title: 'Add up the invoices', brief: 'Add up every invoice.' }))
    const ada = hub.accounts.get(hub.tasksOf(chat.id)[0]?.to || '') as Account
    if (!ada) throw new Error(`no helper: ${said}`)
    const s = (a: Account): AgentSession => h.session(chat, a)
    const run = (a: Account): Work => Work.of.get(s(a).key)!
    await until('the helper has begun', () => !!run(ada)?.open, 5000)
    if (atWork) run(ada).step('b1', 'npm run everything')
    else run(ada).finish('Outcome: done. Added up.')
    if (!s(lead).busy) hub.send({ chatId: chat.id, to: lead.id, text: 'Go on with the Northwind report, please, all of it.' })
    await until('the lead is at work', () => !!run(lead)?.open, 5000)
    const before = Copy.all.length
    return {
      chat, lead, ada, s, run,
      copies: () => Copy.all.slice(before),
      ask(question: string, to = ada, from = lead) {
        const a = { said: undefined as string | undefined, ms: 0, card: (): Card => s(from).items.findLast((i) => i.kind === 'ask' && i.text === question) as Card }
        const t = Date.now()
        void Promise.resolve(h.consult(chat, from, { to: to.name, question, depth: 'careful' })).then((r: string) => { a.said = r; a.ms = Date.now() - t })
        return a
      },
      /** How often an agent was given these words, as a turn or inside one. */
      times: (a: Account, words: string): number => [...(run(a)?.read || []), ...(run(a)?.steered || [])].filter((t) => t.includes(words)).length,
      notes: (a: Account, words: string): Peer[] => s(a).items.filter((i): i is Peer => i.kind === 'peer' && i.tag === 'message' && i.text.includes(words)),
    }
  }

  // ───── a teammate in a long step ─────
  let b = await bench()
  const rows = JSON.stringify(b.s(b.ada).items)
  let a = b.ask('Is tax in the Northwind total?')
  await pause(30)
  const copy = b.copies()[0]
  same('ask901: someone at work: a copy of their conversation, reading only', copy && [copy.o.resumeId, copy.o.forkSession, copy.o.permission, !!copy.o.side, copy.o.account.id === b.ada.id], [`talk-${b.ada.id}`, true, 'ask', true, true])
  check('ask901: it is told the question, who asks, and what the original is doing', /Is tax in the Northwind total\?/.test(copy?.given[0].text || '') && copy.given[0].text.includes(`<question from="${b.lead.name}">`) && /Add up the invoices/.test(copy.given[0].text) && /npm run everything/.test(copy.given[0].text), copy?.given[0].text)
  copy?.done('Yes, 25 %.')
  await pause(LATE)
  check('ask901: and the answer is there while the step still runs', /Yes, 25 %/.test(a.said || '') && a.ms < TWO && new RegExp(`<answer from="${b.ada.name}">`).test(a.said || ''), `${a.ms} ms: ${a.said}`)
  check('ask901: the asker hears that it comes from a copy', /copy of .+ conversation/.test(a.said || ''), a.said)
  same('ask901: the teammate was not told, stopped or given anything, and has no new row', [b.run(b.ada).read.length, b.run(b.ada).steered.length, b.run(b.ada).stops, b.run(b.ada).open, JSON.stringify(b.s(b.ada).items) === rows], [1, 0, 0, true, true])
  same('ask901: the card has the answer, once, and no note follows', [a.card().status, /25 %/.test(a.card().answer || ''), b.notes(b.lead, '25 %').length], ['answered', true, 0])
  check('ask901: what it used is counted, and its program is let go', copy?.gone && hub.usageLedger(1).some((r) => r.chatId === b.chat.id && r.usage.cacheRead === 700), 'usage')

  // ───── two questions at once ─────
  const [q1, q2] = [b.ask('Which month is first?'), b.ask('Which month is last?')]
  await pause(30)
  for (const x of b.copies().slice(1)) x.done(/first\?/.test(x.given[0].text) ? 'January.' : 'June.')
  await pause(LATE)
  same('ask901: two questions at once get each their own answer', [/January/.test(q1.said || ''), /June/.test(q2.said || ''), q1.card()?.status, q2.card()?.status], [true, true, 'answered', 'answered'])

  // ───── no copy, no answer in time: let go, and the answer comes later ─────
  a = b.ask('What is the grand total?')
  await pause(30)
  b.copies().at(-1)?.fail('other')
  await pause(LATE)
  check('ask901: without an answer the asker goes on after two minutes', a.said !== undefined && a.ms < LATE && /reaches you as a note/.test(a.said), `${a.ms} ms: ${a.said}`)
  same('ask901: and the question waits for the teammate', b.s(b.ada).linedUp((p) => p.kind === 'ask'), true)
  b.run(b.ada).finish('Outcome: done. Added up.')
  await until('the teammate reads it', () => b.times(b.ada, 'What is the grand total?') > 0, 4000)
  b.run(b.ada).finish('It is 4210.')
  await pause(60)
  same('ask901: the late answer reaches the asker as a note, once, and the card has it', [b.notes(b.lead, '4210').length, b.times(b.lead, 'It is 4210.'), a.card().status, a.card().answer], [1, 1, 'answered', 'It is 4210.'])

  // ───── a free one ─────
  b = await bench(false)
  a = b.ask('Did you count the returns?')
  await until('it is read', () => b.times(b.ada, 'Did you count the returns?') > 0, 4000)
  same('ask901: someone free answers in a turn of their own', [b.copies().length, b.run(b.ada).open], [0, true])
  b.run(b.ada).finish('Yes, all nine.')
  await until('the answer', () => a.said !== undefined, 2000)
  same('ask901: and the answer goes straight back', [a.said, a.card().status], [`<answer from="${b.ada.name}">\nYes, all nine.\n</answer>`, 'answered'])

  // ───── stopped ─────
  b = await bench()
  a = b.ask('Is it ready?')
  await pause(30)
  await hub.stop(b.chat.id, b.ada.id)
  await pause(30)
  same('ask901: the teammate is stopped: the asker hears it at once, and the copy ends', [/they were stopped/.test(a.said || ''), a.card().status, !!b.copies()[0]?.gone], [true, 'failed', true])
  b = await bench()
  a = b.ask('Is it ready now?')
  await pause(30)
  await hub.stop(b.chat.id)
  await pause(30)
  same('ask901: everything is stopped: no program and no question is left', [a.said !== undefined, a.card().status, !!b.copies()[0]?.gone, b.s(b.ada).linedUp(() => true)], [true, 'failed', true, false])
  b = await bench()
  a = b.ask('Is it nearly ready?')
  await pause(30)
  b.copies()[0]?.fail('other')
  await pause(LATE)
  await hub.stop(b.chat.id, b.lead.id)
  same('ask901: the asker is stopped after going on: the question is taken back', b.s(b.ada).linedUp((p) => p.kind === 'ask'), false)
  b.run(b.ada).finish('Outcome: done. Added up.')
  await pause(60)
  same('ask901: so nobody answers it any more', b.times(b.ada, 'Is it nearly ready?'), 0)

  // ───── sent home ─────
  b = await bench()
  a = b.ask('Where are the receipts?')
  await pause(30)
  await hub.removeAgent(b.chat.id, b.ada.id)
  await pause(30)
  same('ask901: a teammate who is sent home: the asker hears it at once, and the copy ends', [a.said !== undefined, a.card().status, !!b.copies()[0]?.gone], [true, 'failed', true])

  // ───── without allowance ─────
  b = await bench()
  a = b.ask('How many invoices?')
  await pause(30)
  b.copies()[0]?.fail('limit')
  await pause(30)
  same('ask901: the allowance ends while the copy answers: said at once', [/out of allowance/.test(a.said || ''), a.card()?.status], [true, 'failed'])
  const until0 = hub.accounts.limitedUntil.bind(hub.accounts)
  hub.accounts.limitedUntil = ((id: string) => (id === b.ada.id ? Date.now() + 3_600_000 : until0(id))) as never
  const out = b.ask('Anyone there?')
  await pause(30)
  hub.accounts.limitedUntil = until0 as never
  same('ask901: one with no allowance left is not asked at all', [/no usage allowance left/.test(out.said || ''), b.copies().length], [true, 1])

  // ───── who gets no copy, and what a copy may read ─────
  const may = (chat: Chat, x: Account): boolean => !!h.mayCopy?.(chat, x)
  const unattended = h.guard.unattended.bind(h.guard)
  h.guard.unattended = () => true
  const alone = may(b.chat, b.ada)
  h.guard.unattended = unattended
  same('ask901: a copy for a conversation, none for Gemini, none in a run nobody is watching', [may(b.chat, b.ada), may(b.chat, { ...b.ada, provider: 'gemini' }), alone], [true, false, false])
  const place = path.join(dataDir, 'room')
  fs.mkdirSync(path.join(place, 'in'), { recursive: true })
  fs.mkdirSync(path.join(place, 'out'))
  const options = { cwd: path.join(place, 'in') } as Options
  sideOnly(options, { tools: new Set(), web: false, within: [path.join(place, 'in')] } as never)
  const can = async (tool: string, input: object): Promise<string> => ((await options.canUseTool!(tool, input as never, {} as never)) as { behavior: string }).behavior
  same('ask901: where the agent has to ask the person, its copy reads in the project only', [
    await can('Read', { file_path: 'a.ts' }), await can('Read', { file_path: path.join(place, 'in', 'b.ts') }), await can('Grep', { pattern: 'x|../y' }), await can('Glob', { pattern: '**/*.ts' }),
    await can('Read', { file_path: '../out/key.txt' }), await can('Read', { file_path: path.join(place, 'out', 'key.txt') }), await can('Grep', { pattern: 'x', path: '..' }), await can('Glob', { pattern: '../out/*' }), await can('Glob', { pattern: `${path.join(place, 'out')}/*` }), await can('WebFetch', { url: 'https://example.com' }), await can('Bash', { command: 'ls' }),
  ], ['allow', 'allow', 'allow', 'allow', 'deny', 'deny', 'deny', 'deny', 'deny', 'deny', 'deny'])

  fs.symlinkSync(path.join(place, 'out'), path.join(place, 'in', 'link'), 'junction')
  fs.writeFileSync(path.join(place, 'out', 'key.txt'), 'x')
  same('ask901: nor through the home folder or a link', [
    await can('Read', { file_path: '~/.ssh/id' }), await can('Grep', { pattern: 'x', path: '~' }), await can('Glob', { pattern: '*', path: '~/x' }), await can('Read', { file_path: 'link/key.txt' }), await can('Grep', { pattern: 'x', path: 'link' }), await can('Read', { file_path: '~notes.md'.slice(1) }),
  ], ['deny', 'deny', 'deny', 'deny', 'deny', 'allow'])

  // The project itself reached through a link, as every temp folder on a Mac is: a file that is not there yet is still in it.
  const door = path.join(dataDir, 'door')
  fs.symlinkSync(path.join(place, 'in'), door, 'junction')
  fs.writeFileSync(path.join(place, 'in', 'here.ts'), 'x')
  options.cwd = door
  sideOnly(options, { tools: new Set(), web: false, within: [door] } as never)
  same('ask901: a project opened through a link: its files, also one that is not there; behind a link in it nothing, there or not', [
    await can('Read', { file_path: 'here.ts' }), await can('Read', { file_path: 'new/one.ts' }), await can('Read', { file_path: path.join(place, 'in', 'new.ts') }),
    await can('Read', { file_path: 'link/key.txt' }), await can('Read', { file_path: 'link/none.txt' }), await can('Glob', { pattern: path.join(door, 'link', 'none') + '/*' }), await can('Read', { file_path: path.join(place, 'none.txt') }),
  ], ['allow', 'allow', 'allow', 'deny', 'deny', 'deny', 'deny'])

  // ───── a restart in the middle ─────
  b = await bench()
  a = b.ask('Shall I wait for you?')
  await pause(30)
  const id = b.chat.id
  await hub.dispose()
  same('ask901: closing the app ends the question and its copy', [a.said !== undefined, !!b.copies()[0]?.gone], [true, true])
  const again = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} } as never)
  await again.start()
  const kept = (again.openChat(id).items[b.lead.id] || []).findLast((i) => i.kind === 'ask') as Card
  same('ask901: after the restart the card says why there is no answer', [kept.status, /closed before the answer/.test(kept.answer || '')], ['failed', true])
  await again.dispose()
}
