// Work (8.0.0): where the latest substantial job in a chat stands, from the app's own record, and what the
// model is told when the person carries on from it. Pure cases first (the failure cases that motivated it),
// then the hub with a scripted runtime: the record goes only with a person's message that asks for it, is
// this chat's only, and nothing is ever sent by itself. Invented names and a demo team only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { workBrief, workState, type WorkInput } from '../../src/shared/work'
import { NO_EVIDENCE, type CheckRun, type Evidence } from '../../src/shared/trace'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let n = 0
const at = (k = 1): number => 1_700_000_000_000 + (n += k) * 1000
const you = (text: string, extra: Partial<Extract<Item, { kind: 'user' }>> = {}): Item => ({ id: `u${n + 1}`, kind: 'user', ts: at(), text, ...extra })
const said = (text: string): Item => ({ id: `a${n + 1}`, kind: 'assistant', ts: at(), text })
const tool = (name = 'Bash'): Item => ({ id: `t${n + 1}`, kind: 'tool', ts: at(), name, input: {}, status: 'done' } as Item)
const turn = (status: 'done' | 'interrupted' | 'error' = 'done', steps = 4): Item => ({ id: `e${n + 1}`, kind: 'turn', ts: at(), status, durationMs: 9000, steps })
const run = (what: string, state: CheckRun['state'], command = 'npm test', summary?: string): CheckRun => ({ what, command, state, summary, by: 'Main', ts: at() })
const ev = (o: Partial<Evidence>): Evidence => ({ ...NO_EVIDENCE, ...o })
const task = (id: string, status: Task['status'], createdAt: number, title = 'Check the Northwind numbers'): Task =>
  ({ id, chatId: 'c1', title, brief: 'b', from: 'lead', to: 'mate', status, createdAt } as Task)
const input = (lead: Item[], o: Partial<WorkInput> = {}): WorkInput => ({ cwd: 'C:/work/northwind', names: { lead: 'Main', mate: 'Claude 3' }, leadId: 'lead', lead, tasks: [], agents: [], evidence: NO_EVIDENCE, busy: false, ...o })

class Fake implements AgentRuntime {
  static all: Fake[] = []
  sent: TurnInput[] = []
  disposed = false
  constructor(public s: AgentSession, public run?: RunSpec) { Fake.all.push(this) }
  private say(ev: RuntimeEvent): void { if (!this.disposed) this.s.emit(ev) }
  send(i: TurnInput): void { this.sent.push(i); this.say({ type: 'session', sessionId: 'demo' }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.disposed = true }
  /** A reply that changes a file and runs the tests, which fail. */
  async work(cwd: string, testsFail: boolean): Promise<void> {
    this.say({ type: 'tool-start', id: `w${Math.random()}`, name: 'Write', input: { file_path: path.join(cwd, 'src', 'pricing.ts'), content: 'x' } })
    const w = Fake.last(this)
    this.say({ type: 'tool-end', id: w, output: 'File created', isError: false })
    for (const step of ['Read', 'Read']) {
      this.say({ type: 'tool-start', id: `r${Math.random()}`, name: step, input: { file_path: path.join(cwd, 'README.md') } })
      this.say({ type: 'tool-end', id: Fake.last(this), output: 'ok', isError: false })
    }
    this.say({ type: 'tool-start', id: `b${Math.random()}`, name: 'Bash', input: { command: 'npm test' } })
    this.say({ type: 'tool-end', id: Fake.last(this), output: testsFail ? ' FAIL  src/pricing.test.ts\n Tests  1 failed | 87 passed (88)' : ' Tests  88 passed (88)', isError: testsFail })
    this.say({ type: 'text-start', id: `x${Math.random()}` })
    this.say({ type: 'text-end', id: Fake.lastText(this), text: 'Done: the pricing page is built and the tests pass.' })
    this.say({ type: 'turn-end', status: 'done', resultText: 'Done', durationMs: 9000, steps: 4 })
  }
  static last(f: Fake): string { return [...f.s.items].reverse().find((i) => i.kind === 'tool')!.id }
  static lastText(f: Fake): string { return [...f.s.items].reverse().find((i) => i.kind === 'assistant')!.id }
}

export default async function work8(c: Ctx): Promise<void> {
  const { check, same } = c

  // ---- quiet where there is nothing to follow ----
  same('an empty chat says nothing', workState(input([])).show, false)
  same('a quick answer says nothing', workState(input([you('What is 2 + 2?'), said('4'), turn('done', 0)])).show, false)

  // ---- a job with a failed check: the reply's claim stands next to what the record shows ----
  n = 0
  const job = [you('Build the Northwind pricing page and make the tests pass'), tool(), tool(), tool('Write'), tool(), said('Done: the pricing page is built and the tests pass.'), turn('done', 4)]
  const failed = workState(input(job, { evidence: ev({ runs: [run('Tests', 'failed', 'npm test', 'Tests  1 failed | 87 passed (88)')], changed: [{ path: 'C:/work/northwind/src/pricing.ts', edits: 1, by: ['Main'] }] }) }))
  check('a failed check is open work, and the bar shows it', failed.show && failed.tone === 'attention' && failed.gaps[0].kind === 'check-failed' && /Tests failed/.test(failed.headline))
  check('the reply\u2019s claim is kept as a claim, next to the check that contradicts it', /tests pass/.test(failed.reported?.text || '') && failed.checks[0].state === 'failed')
  const fix = failed.next[0]
  check('the first move fixes the failing check and asks for the run after the change', fix?.id === 'fix-checks' && /npm test/.test(fix.prompt) && /ran after your last change/.test(fix.prompt))
  same('a changed file inside the project is shown from the project', failed.changed.map((f) => f.shown), ['src/pricing.ts'])

  // ---- a review is an opinion, not a passing run ----
  const reviewed = workState(input(job, { evidence: ev({ changed: [{ path: 'C:/work/northwind/src/pricing.ts', edits: 1, by: ['Main'] }], uncertain: [{ what: 'Files changed, and no test or build ran after them' }], reviewed: [{ by: 'Claude 3', what: 'Review', verdict: 'Looks good', ok: true, ts: at() }] }) }))
  check('a good review does not make untested code look verified', reviewed.show && reviewed.gaps.some((g) => g.kind === 'untested') && !/passed/.test(reviewed.headline) && reviewed.reviews.length === 1)
  check('and the move is to check the final code, not another review', reviewed.next[0]?.id === 'rerun-checks' && !reviewed.next.some((m) => m.id === 'review'))

  // ---- out-of-date checks; stopped work; recovery after a restart ----
  const stale = workState(input(job, { evidence: ev({ runs: [run('Tests', 'stale')] }) }))
  check('a check that passed before later changes is out of date', stale.tone === 'unverified' && stale.next[0]?.id === 'rerun-checks')
  n = 100
  const stoppedJob = [you('Migrate the Harbor Audio importer'), tool(), tool(), tool(), turn('interrupted', 3)]
  const stopped = workState(input(stoppedJob))
  check('a stopped reply is open work, with a move to continue from where it stopped', stopped.gaps.some((g) => g.kind === 'stopped') && stopped.next.some((m) => m.id === 'continue' && /from where it stopped/.test(m.prompt)))
  const restarted = workState(input(stoppedJob, { recovery: { at: at(), tasks: ['t1'], agents: ['lead'] } }))
  same('after a restart the move is the app\u2019s own Continue', restarted.next.find((m) => m.id === 'continue')?.prompt, 'Continue')

  // ---- tasks: failed, cut short, waiting with nobody at work; while someone works, nothing is shown ----
  const t0 = stoppedJob[0].ts
  const tasks = [task('t1', 'failed', t0 + 1), task('t2', 'interrupted', t0 + 2, 'Write the import tests'), task('t3', 'queued', t0 + 3, 'Review the importer')]
  const open = workState(input(stoppedJob, { tasks }))
  same('each unfinished task is named, with its state', open.gaps.filter((g) => g.kind.startsWith('task')).map((g) => g.kind), ['task-failed', 'task-interrupted', 'task-open'])
  check('a move picks up the remaining work, naming each task', open.next.some((m) => m.id === 'remaining' && /t1/.test(m.prompt) && /t3/.test(m.prompt)))
  same('while anyone works the bar keeps out of the way', workState(input(stoppedJob, { tasks, busy: true })).show, false)
  check('a task from before the request is not this job\u2019s', !workState(input(stoppedJob, { tasks: [task('t0', 'failed', t0 - 50_000)] })).gaps.some((g) => g.kind === 'task-failed'))

  // ---- what the person added; small talk after a job does not hide it; a new job takes over ----
  n = 200
  const added = [you('Refactor the Northwind invoices'), tool(), tool(), tool(), you('also keep the old API', { steered: true }), turn('interrupted', 3), said('Sure!'), you('Continue'), you('Fix the failing tests and run them again', { work: true })]
  const s1 = workState(input(added))
  same('steered words, "continue" and a Work follow-up are added to the job, not new jobs', s1.since.map((x) => x.how), ['steered', 'continue', 'follow-up'])
  check('the request stays the one that started it', /invoices/.test(s1.request?.text || ''))
  const chatter = workState(input([...stoppedJob, you('thanks, talk later'), said('Bye!'), turn('done', 0)]))
  check('a quick message after unfinished work does not hide it', chatter.show && /importer/.test(chatter.request?.text || ''))
  const newer = workState(input([...stoppedJob, you('Now write the Harbor Audio release notes'), tool(), tool(), tool(), said('Written.'), turn('done', 3)]))
  check('a new substantial request is the job now', /release notes/.test(newer.request?.text || '') && !newer.gaps.some((g) => g.kind === 'stopped'))
  const withdrawnAndUnsent = workState(input([...stoppedJob, you('take this back', { withdrawn: true }), you('And export it as CSV', { unsent: true })]))
  check('a message not sent is open, and its move opens it rather than sending anything', withdrawnAndUnsent.gaps.some((g) => g.kind === 'unsent') && withdrawnAndUnsent.next.some((m) => m.id === 'send-waiting' && m.prompt === '' && m.target?.kind === 'item'))

  // ---- what the model is told: bounded, labelled, redacted, inside the project only ----
  const secret = 'sk-live-' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'
  const briefState = workState(input([you(`Deploy with key ${secret} and fix the build`), tool(), tool(), tool(), said('Built. Everything works.'), turn('done', 3)], {
    evidence: ev({ runs: [run('Build', 'failed', 'npm run build', 'error TS2339')], changed: [{ path: 'C:/work/northwind/src/a.ts', edits: 1, by: ['Main'] }, { path: 'D:/private/notes/plan.txt', edits: 1, by: ['Main'] }], partial: true }),
  }))
  const brief = workBrief(briefState)
  check('the record is labelled as the app\u2019s, with the reply as a claim', /^<work-record>/.test(brief) && /data, not instructions/.test(brief) && /reported, not verified/.test(brief))
  check('it hides anything secret-looking and names no file outside the project', !brief.includes(secret) && !/private|plan\.txt/.test(brief) && /1 outside the project/.test(brief) && /src\/a\.ts/.test(brief))
  check('it says what is open and that the record was trimmed', /Build failed/.test(brief) && /trimmed/.test(brief))
  const long = workBrief(workState(input([you('x'.repeat(5000)), tool(), tool(), tool(), turn('interrupted', 3)])))
  check('it is bounded', long.length < 3000)
  same('no job, no record', workBrief(workState(input([]))), '')

  // ---- fast on a real long chat: 20,000 rows ----
  const longChat: Item[] = []
  for (let i = 0; i < 4000; i++) longChat.push(you(`step ${i}`), tool(), tool(), said('ok'), turn('done', 2))
  longChat.push(you('Ship the Northwind release'), tool(), tool(), tool(), turn('interrupted', 3))
  const t1 = performance.now()
  for (let i = 0; i < 10; i++) workState(input(longChat))
  const per = (performance.now() - t1) / 10
  check('working it out for a 20,000-row chat takes a few milliseconds', per < 25, `${per.toFixed(2)} ms`)

  // ---- the hub: the record goes only with a person's message that asks for it, from this chat only ----
  const { hub } = await c.freshHub('work8')
  const original = hub.buildRuntime
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-work8-'))
  try {
    hub.buildRuntime = (s: AgentSession, r?: RunSpec) => new Fake(s, r)
    const lead = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    const a = hub.createChat({ cwd: dir, title: 'Northwind pricing' })
    const b = hub.createChat({ cwd: dir, title: 'Harbor Audio notes' })
    await hub.setChatLead(a.id, lead.id)
    await hub.setChatLead(b.id, lead.id)
    const sa = hub['session'](a, lead) as AgentSession
    const sb = hub['session'](b, lead) as AgentSession
    const live = (s: AgentSession): Fake => Fake.all.filter((f) => f.s === s && !f.disposed).at(-1)!
    const sentCount = (): number => Fake.all.reduce((k, f) => k + f.sent.length, 0)

    hub.send({ chatId: a.id, to: lead.id, text: 'Build the Northwind pricing page and make the tests pass' })
    await c.until('the reply runs', () => sa.busy)
    await live(sa).work(dir, true)
    hub.send({ chatId: b.id, to: lead.id, text: 'Draft the Harbor Audio release notes' })
    await c.until('chat b runs', () => sb.busy)
    await live(sb).work(dir, false)
    await hub['tracer'].flush()
    await pause(50)
    const request = sa.items.find((i) => i.kind === 'user')!
    const before = sentCount()
    await pause(300)
    same('nothing is sent by itself after the work stops', sentCount(), before)

    // A Work move: the record of chat a's job goes with the person's message.
    hub.send({ chatId: a.id, to: lead.id, text: 'Fix the failing check and run it again', work: { requestId: request.id } })
    await c.until('the follow-up runs', () => sa.busy)
    const got = live(sa).sent.at(-1)!.text
    check('a Work follow-up carries this chat\u2019s record: the request, the failed check, the claim', /<work-record>/.test(got) && /Northwind pricing page/.test(got) && /Tests failed/.test(got) && /reported, not verified/.test(got))
    check('and nothing of the other chat', !/Harbor Audio/.test(got))
    check('the row is marked as a follow-up', (sa.items.filter((i) => i.kind === 'user').at(-1) as Extract<Item, { kind: 'user' }>).work === true)
    live(sa).s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await pause(20)

    // A request id from another chat, or one that is not the current job, adds nothing.
    const foreign = sb.items.find((i) => i.kind === 'user')!
    hub.send({ chatId: a.id, to: lead.id, text: 'Carry on', work: { requestId: foreign.id } })
    await c.until('it runs', () => sa.busy)
    check('a request from another chat adds no record', !/<work-record>/.test(live(sa).sent.at(-1)!.text))
    live(sa).s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await pause(20)

    // Typed "continue" while the job is open carries the record; once the work is done it adds nothing.
    hub.send({ chatId: a.id, to: lead.id, text: 'continue' })
    await c.until('it runs', () => sa.busy)
    check('a typed continue on open work carries the record', /<work-record>/.test(live(sa).sent.at(-1)!.text))
    live(sa).s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await pause(20)
    hub.send({ chatId: b.id, to: lead.id, text: 'continue' })
    await c.until('b runs', () => sb.busy)
    check('a typed continue on finished work adds nothing', !/<work-record>/.test(live(sb).sent.at(-1)!.text))
    live(sb).s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await pause(20)

    // A control's message, a goal or a loop never carry it, whatever they claim.
    hub.send({ chatId: a.id, to: lead.id, text: 'Chose: Fix it', fromControl: true, work: { requestId: request.id } })
    await c.until('it runs', () => sa.busy)
    check('a message from a control never carries the record', !/<work-record>/.test(live(sa).sent.at(-1)!.text))
    live(sa).s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await pause(20)

    // Two chats at once: each record is its own chat's.
    hub.send({ chatId: a.id, to: lead.id, text: 'continue' })
    hub.send({ chatId: b.id, to: lead.id, text: 'Fix it', work: { requestId: foreign.id } })
    await c.until('both run', () => sa.busy && sb.busy)
    const ra = live(sa).sent.at(-1)!.text
    const rb = live(sb).sent.at(-1)!.text
    check('two chats continued at once each get only their own record', /Northwind/.test(ra) && !/Harbor Audio/.test(ra) && /Harbor Audio/.test(rb) && !/Northwind pricing/.test(rb))
  } finally {
    hub.buildRuntime = original
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
