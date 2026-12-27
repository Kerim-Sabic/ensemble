// Handing a job over and coming back to it (10.0, engine/resume.ts, engine/leave-check.ts): what is looked at before the
// person goes, what is decided while they are away and what never is, a company that refuses, and their answers in the
// morning. Scripted programs, invented names and throwaway folders only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { leaveCheck, type LeaveFacts } from '../../src/main/engine/leave-check'
import { pace } from '../../src/main/engine/resume'
import { defaultFor } from '../../src/shared/decide'
import type { AgentRuntime, PermissionAsk, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { handsOver, jobView, type Job } from '../../src/shared/job'
import { leftBy } from '../../src/renderer/src/components/away/words'
import { waitsFor } from '../../src/renderer/src/components/job/waits'
import type { Account, Chat } from '../../src/shared/types'
import type { Ctx } from './ctx'

const root = path.join(os.tmpdir(), `ensemble-auto-away10-${process.pid}`)
const FAST = 3000
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[]
  level: string
  gone = false
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    this.level = s.level
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void { this.heard.push(i.text); this.say({ type: 'session', sessionId: 'demo' }) }
  finish(text: string): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  fail(error: string): void { this.say({ type: 'turn-end', status: 'error', resultText: '', durationMs: 1, reason: 'other', error }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(level: string): Promise<void> { this.level = level }
  dispose(): void { this.gone = true }
}

async function open(dir: string): Promise<Hub> {
  const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine: true })
  hub.buildRuntime = (s: AgentSession) => new Fake(s)
  await hub.start()
  return hub
}

export default async function away10(c: Ctx): Promise<void> {
  words(c)
  const was = { wait: pace.wait, error: console.error }
  pace.wait = (ms) => ms / FAST
  console.error = () => undefined
  try {
    const dir = path.join(root, 'data')
    fs.mkdirSync(dir, { recursive: true })
    const hub = await open(dir)
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    await living(c, hub)
    await deciding(c, hub)
    await refusing(c, hub)
    await idling(c, hub)
    await back(c, hub, dir)
  } finally {
    pace.wait = was.wait
    console.error = was.error
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* a folder still held says nothing about what was checked */ }
  }
}

/** A goal of somebody who is away has nothing under way any more, whatever the reason: it goes on while work gets done. */
async function idling(c: Ctx, hub: Hub): Promise<void> {
  const r = room(hub, 'Nothing under way')
  said(hub, r, 'Build the shop.')
  await c.until('at work', () => !!r.program(r.lead)?.heard.length)
  await hub.engine.api.jobHandOver(r.chat.id)
  await c.until('it has a goal', () => r.chat.goal?.status === 'active')
  const goal = r.chat.goal!
  const auto = hub['auto'] as unknown as { due: Map<string, unknown>; adrift: Map<string, number>; check(): Promise<void>; tick(): void }
  // Its reply ends and the look at it gets lost.
  auto.check = async () => undefined
  const heard = (): number => r.program(r.lead).heard.length
  const quiet = async (): Promise<void> => {
    r.program(r.lead).finish('That is how far it is.')
    await c.until('nobody works', () => !hub['session'](r.chat, r.lead).busy)
    auto.due.delete(goal.id)
    auto.adrift.set(goal.id, 1)
    auto.tick()
    await wait(30)
  }
  const work = async (k: number): Promise<void> => {
    hub['assign'](r.chat, r.lead, { to: r.mate.name, title: `Part ${k}`, brief: 'Build this part.', worktree: false })
    const n = r.program(r.mate)?.heard.length || 0
    await c.until('the mate has it', () => (r.program(r.mate)?.heard.length || 0) > n || hub.tasksOf(r.chat.id).some((x) => x.title === `Part ${k}` && x.status === 'running'))
    r.program(r.lead).finish('It is being built.')
    await c.until('the lead is free', () => !hub['session'](r.chat, r.lead).busy)
    auto.tick()
    const before = heard()
    r.program(r.mate).finish('Outcome: done. It stands.')
    await c.until('the lead has the report', () => heard() > before)
  }
  const went: boolean[] = []
  for (let k = 0; k < 3; k++) {
    if (k) await work(k)
    const n = heard()
    await quiet()
    went.push(heard() > n && goal.status === 'active' && goal.round === 0)
  }
  c.same('away: a goal that falls idle goes on by itself, and again in the same round once the team has worked', went, [true, true, true])
  const n = heard()
  await quiet()
  c.same('away: with nothing done in between it is paused and says so', [heard() - n, goal.status, r.job()?.waiting?.on], [0, 'paused', 'person'])
  delete (auto as { check?: unknown }).check
  hub.stop(r.chat.id)
}

function words({ same }: Ctx): void {
  same('away: what is asked when nobody is here: the recommended answer, else the first; its own choice when there are none', [
    defaultFor({ question: 'Which colour should the buttons have?', options: [{ label: 'Blue' }, { label: 'Green (recommended)' }] }),
    defaultFor({ question: 'Which font?', options: [{ label: 'Inter' }, { label: 'Georgia' }] }),
    typeof defaultFor({ question: 'What should the page be called?', options: [] }),
  ], ['Green (recommended)', 'Inter', 'string'])
  const never = ['Delete the old pictures?', 'Should I publish the page now?', 'Send the mail to all customers?', 'Buy the bigger plan?', 'Push to the main branch?', 'Which password should it use?', 'Soll ich die alten Dateien löschen?', 'Jetzt veröffentlichen?', 'Da obrišem stare slike?', 'Pay $20 for the font?', 'Overwrite your file?']
  same('away: what cannot be taken back, costs money, goes out or opens something is never decided for them', never.filter((question) => defaultFor({ question, options: [{ label: 'Yes (recommended)' }, { label: 'No' }] }) !== null), [])
  same('away: also when only an answer says so', defaultFor({ question: 'What next?', options: [{ label: 'Tidy up', description: 'Removes the old folder' }, { label: 'Wait' }] }), null)

  const all: LeaveFacts = { accounts: [{ id: 'a', name: 'Main', signedIn: true, lead: true }], disk: { free: 80e9, need: 5e9 }, permission: 'auto', asks: { questions: 0, permissions: 0, signins: 0 }, battery: false, startsItself: true, stays: true, clock: () => '07:00' }
  const open = (f: Partial<LeaveFacts>): string[] => leaveCheck({ ...all, ...f }).filter((x) => !x.ok).map((x) => x.id)
  same('away: with everything in order nothing is asked', open({}), [])
  same('away: each thing that could stop it is found, and only that', [
    open({ accounts: [{ id: 'a', name: 'Main', signedIn: false, lead: true }] }), open({ disk: { free: 1e9, need: 5e9 } }), open({ permission: 'ask' }), open({ permission: 'edits' }), open({ asks: { questions: 1, permissions: 0, signins: 0 } }), open({ battery: true }), open({ startsItself: false }), open({ stays: false }), open({ update: true }),
  ], [['accounts'], ['disk'], ['access'], ['access'], ['asks'], ['power'], ['start'], ['stays'], []])
  same('away: an empty account stops nothing, and it says when it goes on', leaveCheck({ ...all, accounts: [{ id: 'a', name: 'Main', signedIn: true, lead: true, out: 1 }] }).filter((x) => x.id === 'allowance').map((x) => [x.ok, /07:00/.test(x.says)]), [[true, true]])

  const yes = ['Finish this overnight.', 'Please keep going until I am back', 'get this done by tomorrow morning', 'Mach das bitte über Nacht fertig', 'završi ovo preko noći']
  const no = ['Finish the header.', "Don't finish this overnight", 'What happens overnight?', 'The shop is open overnight, change the text', 'I am going to bed']
  same('away: "finish this overnight" is a hand-over in three languages, and nothing like it is', [yes.filter((t) => !handsOver(t)), no.filter(handsOver)], [[], []])
}

interface Room { chat: Chat; lead: Account; mate: Account; program(a: Account): Fake; job(): Job | null; last(): Job | null }
function room(hub: Hub, title: string, permission: 'auto' | 'edits' = 'auto'): Room {
  const chat = hub.createChat({ cwd: fs.mkdtempSync(path.join(root, 'shop-')), title })
  hub.updateChat(chat.id, { permission })
  const lead = hub['lead'](chat)!
  const mate = hub.accounts.accounts.find((a) => a.enabled && a.provider !== lead.provider && !['operator', 'gemini', 'grok'].includes(a.provider))!
  return { chat, lead, mate, program: (a) => programs.get(`${chat.id}:${a.id}`)!, job: () => hub.engine.jobOf(chat.id), last: () => hub.engine.jobs.lastOf(chat.id) }
}
/** Ends its replies until the job is finished: who hands over gets a goal, and that is looked at once more than once. */
async function over(c: Ctx, r: Room, text: string): Promise<void> {
  const p = (): Fake => r.program(r.lead)
  for (let k = 0; k < 4 && r.job()?.state !== 'ready'; k++) {
    const n = p().heard.length
    p().finish(text)
    await c.until('the next word or the end', () => r.job()?.state === 'ready' || p().heard.length > n)
  }
}
const said = (hub: Hub, r: Room, text: string): unknown => hub.send({ chatId: r.chat.id, to: r.lead.id, text })

async function living(c: Ctx, hub: Hub): Promise<void> {
  const { check, same } = c
  const r = room(hub, 'A question')
  said(hub, r, 'What is a shop?')
  await c.until('asked', () => !!r.program(r.lead)?.heard.length)
  same('away: while an ordinary request is worked on there is no job', r.last(), null)
  r.program(r.lead).finish('A place that sells things.')
  await wait(60)
  same('away: and none when it is over', [r.last(), hub.engine.awake], [null, false])

  said(hub, r, 'Build the whole shop and finish this overnight.')
  await c.until('handed over', () => !!r.job()?.away)
  same('away: "finish this overnight" hands it over, with a goal, and the computer stays awake', [r.chat.goal?.status, r.job()!.state, hub.engine.awake], ['active', 'working', true])
  same('away: and that is said to the agent once', r.program(r.lead).heard.join('\n').split('<away>').length - 1, 1)
  const goals = r.program(r.lead).heard.length
  await hub.engine.api.jobHandOver(r.job()!.id)
  await wait(40)
  same('away: pressed again, nothing is told twice', [r.program(r.lead).heard.length, r.job()!.state], [goals, 'working'])
  check('away: what was looked at when they went is kept', (r.job()!.away?.checked.length || 0) > 3)
  hub.stop(r.chat.id)
  await c.until('stopped', () => r.last()?.state === 'stopped')
  same('away: after Stop the computer may sleep', hub.engine.awake, false)
}

const publish = (): PermissionAsk => ({ toolName: 'Bash', title: 'Run npm publish', input: { command: 'npm publish' }, canRemember: false, signal: new AbortController().signal })

async function deciding(c: Ctx, hub: Hub): Promise<void> {
  const { check, same } = c
  const r = room(hub, 'While away')
  said(hub, r, 'Build the shop.')
  await c.until('at work', () => !!r.program(r.lead)?.heard.length)
  const handed = await hub.engine.api.jobHandOver(r.chat.id)
  check('away: one press makes the job and hands it over', handed.ok && !!r.job()?.away)
  const s = hub['session'](r.chat, r.lead)
  const on = new AbortController().signal
  const safe = s.askQuestion([{ question: 'Which colour should the buttons have?', options: [{ label: 'Blue' }, { label: 'Green (recommended)' }] }] as never, on)
  const lasting = await Promise.all([
    safe,
    s.askQuestion([{ question: 'Should the old pictures be deleted?', options: [{ label: 'Yes (recommended)' }, { label: 'No' }] }] as never, on),
    s.askPermission(publish()),
    s.askSignIn('Example', 'https://example.com', 'to read the orders'),
  ])
  same('away: a question that can be changed later gets the recommended answer', Object.values(lasting[0] || {}), ['Green (recommended)'])
  check('away: one that cannot is set aside, and the agent is told to go on with the rest', /not something to decide for them/.test(Object.values(lasting[1] || {})[0] as string || ''))
  same('away: a permission and a sign-in never get a yes', [(lasting[2] as { decision: string }).decision, lasting[3]], ['deny', false])
  same('away: all four are written down, with how', r.job()!.asides.map((a) => [a.kind, a.how, a.answer || '']).sort(), [['permission', 'set-aside', ''], ['question', 'default', 'Green (recommended)'], ['question', 'set-aside', ''], ['signin', 'set-aside', '']])

  await over(c, r, 'The shop is there.')
  same('away: it is finished, and what waits does not keep it open', r.job()?.state, 'ready')
  const heard = r.program(r.lead).heard.length
  const green = r.job()!.asides.find((a) => a.how === 'default')!
  const reply = await hub.engine.api.jobAnswer(r.job()!.id, green.itemId, 'Blue')
  await c.until('told', () => r.program(r.lead).heard.length > heard)
  const told = r.program(r.lead).heard.at(-1)!
  same('away: their answer in the morning goes to the lead, with what was chosen before, and the job goes on', [reply.ok, /Their answer: Blue/.test(told), /What was chosen then: Green/.test(told), r.job()!.state], [true, true, true, 'working'])
  await hub.engine.api.jobAnswer(r.job()!.id, green.itemId, 'Blue')
  await wait(40)
  same('away: the same answer pressed twice is sent once', r.program(r.lead).heard.length, heard + 1)
  await over(c, r, 'The buttons are blue now.')
  const taken = await hub.engine.api.jobTake(r.job()!.id)
  same('away: one press takes it, and it is over', [taken.ok, r.last()!.state, r.job()], [true, 'taken', null])
  // Taking the work is no answer to what was left for them.
  const left = (): string[] => waitsFor(jobView(r.last()!)).map((a) => a.kind).sort()
  same('away: what still waits for them stays in sight after that, in the chat and on the page for coming back', [left(), leftBy(jobView(r.last()!)), leftBy({ ...jobView(r.last()!), state: 'stopped' })], [['permission', 'question', 'signin'], true, false])
  const asked = r.program(r.lead).heard.length
  const old = r.last()!
  const late = await hub.engine.api.jobAnswer(old.id, old.asides.find((a) => a.kind === 'question' && a.how === 'set-aside')!.itemId, 'No')
  await c.until('the lead hears it', () => r.program(r.lead).heard.length > asked)
  same('away: answered then, it is said to the lead once and is no longer waited for', [late.ok, /Their answer: No/.test(r.program(r.lead).heard.at(-1)!), /taken the finished work since/.test(r.program(r.lead).heard.at(-1)!), waitsFor(jobView(hub.engine.jobs.get(old.id)!)).map((a) => a.kind).sort()], [true, true, true, ['permission', 'signin']])
  await over(c, r, 'They stay.')

  // Here, with "You decide" on.
  const y = room(hub, 'You decide')
  hub.setYouDecide(y.chat.id, true)
  said(hub, y, 'Build the shop.')
  await c.until('at work', () => !!y.program(y.lead)?.heard.length)
  const s2 = hub['session'](y.chat, y.lead)
  const at = Date.now()
  await s2.askQuestion([{ question: 'Which font?', options: [{ label: 'Inter' }, { label: 'Georgia' }] }] as never, on)
  check('away: with "You decide" on it is decided at once, and written down', Date.now() - at < 1000 && y.job()?.asides[0]?.answer === 'Inter')
  let answered = false
  void s2.askPermission(publish()).then(() => { answered = true })
  void s2.askQuestion([{ question: 'Delete the old pictures?', options: [{ label: 'Yes' }, { label: 'No' }] }] as never, on).then(() => { answered = true })
  await wait(200)
  same('away: with "You decide" on not even they are asked: a permission and a lasting answer are set aside at once', [answered, y.job()!.asides.map((a) => a.how)], [true, ['default', 'set-aside', 'set-aside']])

  // Rights.
  const e = room(hub, 'Rights', 'edits')
  said(hub, e, 'Build the shop.')
  await c.until('at work', () => !!e.program(e.lead)?.heard.length)
  await hub.engine.api.jobHandOver(e.chat.id)
  hub.updateChat(e.chat.id, { permission: 'full' })
  await wait(30)
  same('away: access that changed without the person’s press does not reach the job', [hub.engine.level(e.chat), e.program(e.lead).level], ['edits', 'edits'])
  hub.engine.raised(e.chat.id)
  await wait(30)
  same('away: raised by the person it counts at once, for the program at work too, and is in the log', [hub.engine.level(e.chat), e.program(e.lead).level, e.job()!.log!.some((l) => /You changed the access from .Edit freely. to .Full access./.test(l.text))], ['full', 'full', true])
  for (const x of [y, e]) hub.stop(x.chat.id)
}

async function refusing(c: Ctx, hub: Hub): Promise<void> {
  const { check, same } = c
  const r = room(hub, 'Refused')
  said(hub, r, 'Write the texts.')
  await c.until('at work', () => !!r.program(r.lead)?.heard.length)
  await hub.engine.api.jobHandOver(r.chat.id)
  r.program(r.lead).fail('This request was flagged and violates our usage policies.')
  await c.until('says so', () => r.job()?.waiting?.on === 'person')
  await wait(400)
  const w = r.job()!.waiting!
  const sentTo = (): string[] => hub.accounts.accounts.filter((a) => a.id !== r.lead.id && r.program(a)?.heard.length).map((a) => a.name)
  check('away: a refusal says who and why, and offers one to ask instead', /would not do this: This request was flagged/.test(w.what) && !!w.other && w.other.id !== r.lead.id, JSON.stringify(w))
  same('away: it is not sent again, and to nobody else, by itself', [r.program(r.lead).heard.length, sentTo()], [1, []])
  const other = hub.accounts.accounts.find((a) => a.id === w.other!.id)!
  const ok = await hub.engine.api.jobAskOther(r.job()!.id)
  await c.until('the other has it', () => !!r.program(other)?.heard.length)
  same('away: pressed, exactly that one gets it', [ok.ok, sentTo(), /Write the texts/.test(r.program(other).heard.join('\n'))], [true, [other.name], true])
  hub.stop(r.chat.id)

  // Down is not refused: tried again by itself, and it says since when.
  const d = room(hub, 'Down')
  said(hub, d, 'Draw the sign.')
  await c.until('at work', () => !!d.program(d.lead)?.heard.length)
  await hub.engine.api.jobHandOver(d.chat.id)
  d.program(d.lead).fail('API Error: 529 overloaded_error')
  await c.until('tried again', () => d.program(d.lead).heard.length > 1)
  await wait(100)
  const tries = d.program(d.lead).heard.length
  await over(c, d, 'The sign is drawn.')
  same('away: a provider that is down is tried again by itself, once, and the log says so', [tries, d.job()!.log!.filter((l) => /did not answer from/.test(l.text)).length], [2, 1])
}

/** The app closed and opened again: with a goal, handed over and not. */
async function back(c: Ctx, hub: Hub, dir: string): Promise<void> {
  const { check, same } = c
  const given = room(hub, 'Handed over')
  const kept = room(hub, 'Not handed over')
  const no = room(hub, 'Not now')
  for (const r of [given, kept, no]) {
    hub.send({ chatId: r.chat.id, to: r.lead.id, text: 'The shop is there and every price is right.', goal: { text: 'The shop is there and every price is right.' } } as never)
    await c.until('at work', () => !!r.program(r.lead)?.heard.length)
    await c.until('a goal has a job', () => !!r.job())
  }
  await hub.engine.api.jobHandOver(given.job()!.id)
  await wait(30)
  const before = new Map([given, kept, no].map((r) => [r, r.program(r.lead).heard.length]))
  void hub.dispose().catch(() => undefined)
  const next = path.join(root, 'data-2')
  fs.cpSync(dir, next, { recursive: true, filter: (f) => !/cortex|\.sqlite/.test(f) })
  // The same folder, last touched two days ago: for the end.
  const late = path.join(root, 'data-3')
  fs.cpSync(dir, late, { recursive: true, filter: (f) => !/cortex|\.sqlite/.test(f) })
  // The countdown is a minute; here long enough to look at.
  pace.wait = (ms) => (ms === 60_000 ? 1500 : ms / FAST)
  const hub2 = await open(next)
  const job = (r: Room): Job => hub2.engine.jobs.lastOf(r.chat.id)!
  const more = (r: Room): string[] => r.program(r.lead).heard.slice(before.get(r))
  await c.until('the one that was handed over goes on', () => more(given).length > 0)
  same('away: after a restart a job that was handed over goes on at once, the others say so first', [job(given).state, job(kept).waiting?.on, job(no).waiting?.on, more(kept).length], ['working', 'start', 'start', 0])
  const paused = await hub2.engine.api.jobPause(job(no).id)
  await c.until('the other goes on when its time is over', () => more(kept).length > 0, 8000)
  await wait(500)
  same('away: "Not now" and nothing of it starts', [paused.ok, job(no).state, more(no).length], [true, 'paused', 0])
  same('away: a goal goes on once, not by its own old way as well', [more(given).length, more(kept).length], [1, 1])
  check('away: and it says in one line what happened', job(given).log!.some((l) => /^Ensemble was closed\. The work went on by itself at /.test(l.text)))
  const resumed = await hub2.engine.api.jobResume(job(no).id)
  await c.until('resumed', () => more(no).length > 0)
  await wait(200)
  same('away: Resume, and it goes on once', [resumed.ok, more(no).length], [true, 1])
  // A repair that was under way when the app closed.
  const fixed = hub2.chats.get(kept.chat.id)!
  fixed.goal = null
  kept.program(kept.lead).finish('That is how far it is.')
  await wait(100)
  const seen = kept.program(kept.lead).heard.length
  fixed.repair = { id: 'x1', state: 'paused', how: 'closed', from: 0, cause: [], by: kept.lead.id, row: 'none', round: 1 } as never
  await hub2.engine.host.resume(fixed.id, [], false)
  await c.until('the repair is taken up', () => kept.program(kept.lead).heard.length > seen)
  check('away: a repair cut short by the close is looked at first, once', /does not hold, and it was being repaired/.test(kept.program(kept.lead).heard.at(-1)!) && !fixed.repair?.how)
  for (const r of [given, kept, no]) hub2.stop(r.chat.id)

  // Nothing is left but a report, and its reader is out of allowance: the line over the message box has something to say.
  const h = room(hub2, 'Only a report')
  hub2.updateSettings({ handover: false })
  for (const a of hub2.accounts.accounts) if (a.id !== h.lead.id && a.id !== h.mate.id) a.enabled = false
  said(hub2, h, 'Count the stock.')
  await c.until('at work', () => !!h.program(h.lead)?.heard.length)
  hub2['assign'](h.chat, h.lead, { to: h.mate.name, title: 'Count it', brief: 'Count the stock. Say what you find.', worktree: false })
  await c.until('the mate has it', () => !!h.program(h.mate)?.heard.length)
  h.program(h.lead).say({ type: 'usage', usage: { session: { utilization: 1, resetsAt: Date.now() + 3 * 3600e3, status: 'rejected' } } } as never)
  h.program(h.lead).finish('It is being counted.')
  await wait(50)
  const read = h.program(h.lead).heard.length
  h.program(h.mate).finish('Outcome: done. There are 12.')
  const says = (): string => hub2.chats.get(h.chat.id)?.standing?.wait?.says || ''
  await c.until('it says so', () => h.job()?.waiting?.on === 'refill' && !!says(), 6000)
  check('away: only a report is held back for allowance: the job waits for the refill, and the chat says whose and until when', new RegExp(`^${h.lead.name} is out of allowance\\. Goes on by itself at `).test(says()) && h.program(h.lead).heard.length === read, says())
  hub2.stop(h.chat.id)
  void hub2.dispose().catch(() => undefined)

  // Opened again after two days, to look something up: nothing starts by itself but what was handed over.
  const then = new Date(Date.now() - 2 * 86400e3)
  for (const e of fs.readdirSync(late, { recursive: true, withFileTypes: true })) if (e.name === 'steps.log') fs.utimesSync(path.join(e.parentPath, e.name), then, then)
  const count = new Map([given, kept, no].map((r) => [r, r.program(r.lead).heard.length]))
  pace.wait = (ms) => ms / FAST
  const hub3 = await open(late)
  const now = (r: Room): Job => hub3.engine.jobs.lastOf(r.chat.id)!
  const since = (r: Room): number => r.program(r.lead).heard.length - count.get(r)!
  await c.until('the one that was handed over goes on after two days too', () => since(given) > 0)
  await wait(400)
  same('away: cut off more than a day ago, it waits for a press and says why; what was handed over goes on', [[given, kept, no].map((r) => now(r).state), since(kept), since(no), /more than a day ago, so it waits for you/.test(now(kept).why || '')], [['working', 'paused', 'paused'], 0, 0, true])
  await hub3.engine.api.jobResume(now(kept).id)
  await c.until('resumed after two days', () => since(kept) > 0)
  same('away: one press, and it goes on', [now(kept).state, since(kept)], ['working', 1])
  for (const r of [given, kept, no]) hub3.stop(r.chat.id)
  void hub3.dispose().catch(() => undefined)
}
