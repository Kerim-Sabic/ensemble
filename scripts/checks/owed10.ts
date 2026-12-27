// A part of a job counts as done when its report was read in a reply that ended well (10.0, Task.unsaid). On its way to the
// lead a report can be lost at every step: the app closes, the lead runs out of allowance and another takes over, or both.
// Each of these is what one night of night10 found, on its own and in the same order every time.
// The team is scripted: every program does what the check says, and what was read is taken from what programs were given.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { pace } from '../../src/main/engine/resume'
import { readJson, writeJson } from '../../src/main/util'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import type { Account, Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

const FAST = 600
let root = ''
let made = 0
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (what: () => boolean, ms = 8000): Promise<boolean> => {
  for (const end = Date.now() + ms; !what(); await sleep(4)) if (Date.now() > end) return false
  return true
}

/** What a program was given, and how it can answer. Nothing answers by itself. */
interface Turn {
  who: string
  text: string
  task?: string
  say(words: string): void
  /** Its allowance is used up for so long. */
  dry(ms: number): void
}

class Desk {
  hub!: Hub
  chat!: Chat
  life = 0
  turns: Turn[] = []
  /** Who is at a reply now. */
  open = new Map<string, Turn>()
  dir = path.join(root, `d${++made}-0`)
  folder = path.join(root, `shop${made}`)

  async start(): Promise<void> {
    const life = ++this.life
    const hub = (this.hub = new Hub({ dataDir: this.dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine: true }))
    hub.buildRuntime = (s: AgentSession) => new Program(s, this, life)
    await hub.start()
    if (this.chat) this.chat = hub.chats.get(this.chat.id)!
  }

  async begin(): Promise<Account> {
    for (const d of [this.dir, this.folder]) fs.mkdirSync(d, { recursive: true })
    await this.start()
    const { hub } = this
    for (const a of (await hub.accounts.discover()).filter((x) => x.signedIn && !['operator', 'gemini', 'grok'].includes(x.provider)).slice(0, 3))
      hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    this.chat = hub.createChat({ cwd: this.folder, title: 'Northwind shop' })
    hub.updateChat(this.chat.id, { permission: 'auto' })
    const lead = this.lead()
    hub.send({ chatId: this.chat.id, to: lead.id, text: 'Build the Northwind shop.' })
    await this.at(lead.id)
    return lead
  }

  /** The app is gone in this instant. `change`: what the disk looked like, where that is the point. `saved`: all of it had been written. */
  async crash(saved = true, change?: (dir: string) => void): Promise<void> {
    const old = this.hub
    if (saved) old.flushBeforeUpdate()
    const next = this.dir.replace(/\d+$/, String(this.life))
    fs.cpSync(this.dir, next, { recursive: true, filter: (f) => !/cortex|\.sqlite/.test(f) })
    this.life++
    this.dir = next
    this.open.clear()
    void old.dispose().catch(() => undefined)
    change?.(next)
    await this.start()
  }

  lead(): Account { return this.hub['lead'](this.chat)! }
  job(): string { return this.hub.engine.jobs.lastOf(this.chat.id)?.state || '' }
  task(title: string): Task | undefined { return this.hub.tasksOf(this.chat.id).find((t) => t.title === title) }
  file(name: string): string { return path.join(this.dir, 'chats', this.chat.id, name) }
  give(title: string, to: string, more: object = {}): string {
    return this.hub['assign'](this.chat, this.lead(), { to: this.hub.accounts.get(to)!.name, title, brief: `${title} for the shop.`, worktree: false, ...more })
  }
  /** Its allowance is used up, for longer than this takes. */
  empty(who: string): void {
    this.hub.accounts.usage.set(who, { session: { utilization: 1, resetsAt: Date.now() + 60_000, status: 'rejected' } } as never)
    this.hub.accounts.recheck(who)
  }
  others(): Account[] { return this.hub.accounts.accounts.filter((a) => a.enabled && a.id !== this.lead().id) }
  /** Waits until somebody is at a reply, and says what it was given. */
  async at(who: string): Promise<Turn> {
    await until(() => this.open.has(who))
    return this.open.get(who) ?? { who, text: '(nothing)', say: () => undefined, dry: () => undefined }
  }
  /** How many replies that were given this report belong to `who`, since the turn `from`. */
  got(title: string, from = 0): string[] {
    return this.turns.slice(from).filter((t) => t.text.replace(/<handoff[\s\S]*?<\/handoff>/g, '').includes(`REPORT-${title}`)).map((t) => t.who)
  }
}

class Program implements AgentRuntime {
  readonly host: RuntimeHost
  gone = false
  constructor(readonly s: AgentSession, readonly d: Desk, readonly life: number) { this.host = s.runtimeHost() }
  private emit(ev: RuntimeEvent): void { if (!this.gone && this.life === this.d.life) this.host.emit(ev) }
  send(i: { text: string }): void {
    if (this.gone || this.life !== this.d.life) return
    const who = this.s.account.id
    this.emit({ type: 'session', sessionId: 'demo' })
    const over = (ev: object): void => { this.d.open.delete(who); this.emit({ type: 'turn-end', durationMs: 1, resultText: '', ...ev } as RuntimeEvent) }
    const turn: Turn = {
      who, text: i.text, task: this.s.currentTaskId,
      say: (words) => over({ status: 'done', resultText: words }),
      dry: (ms) => {
        this.emit({ type: 'usage', usage: { session: { utilization: 1, resetsAt: Date.now() + ms, status: 'rejected' } } } as never)
        over({ status: 'error', reason: 'limit', error: 'Usage limit reached.' })
      },
    }
    this.d.turns.push(turn)
    this.d.open.set(who, turn)
  }
  async interrupt(): Promise<void> {
    this.d.open.delete(this.s.account.id)
    this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 })
  }
  async setPermission(): Promise<void> { /* not what is checked here */ }
  dispose(): void { this.gone = true }
}

export default async function owed10(c: Ctx): Promise<void> {
  const { same } = c
  const was = { wait: pace.wait, speed: process.env.ENSEMBLE_DEMO_SPEED, error: console.error }
  pace.wait = (ms) => ms / FAST
  process.env.ENSEMBLE_DEMO_SPEED = String(FAST)
  console.error = () => undefined
  root = path.join(os.tmpdir(), `ensemble-auto-owed10-${process.pid}`)
  const desks: Desk[] = []
  const desk = async (): Promise<{ d: Desk; main: Account }> => {
    const d = new Desk()
    desks.push(d)
    return { d, main: await d.begin() }
  }
  try {
    await Promise.all(([
      // Night 5045, and night 7 of GitHub's Windows: a job was called ready while the lead had never read that a part was done.
      async () => {
        const { d, main } = await desk()
        const worker = d.others()[0]
        d.give('Page', worker.id)
        ;(await d.at(main.id)).say('The team is on it.')
        ;(await d.at(worker.id)).say('Outcome: done. REPORT-Page is in.')
        const first = await d.at(main.id)
        first.dry(300)
        await until(() => d.lead().id !== main.id && d.open.has(d.lead().id))
        const second = d.lead().id
        // The first one has allowance again by then, and nobody else has.
        await until(() => !d.hub.accounts.limitedUntil(main.id))
        for (const a of d.others()) if (a.id !== main.id) d.empty(a.id)
        ;(await d.at(second)).dry(60_000)
        await until(() => d.lead().id === main.id && d.open.has(main.id))
        same('owed: the report went from lead to lead and back, and nobody has read it to the end', [first.text.includes('REPORT-Page'), second !== main.id, d.lead().id === main.id, d.task('Page')?.unsaid], [true, true, true, true])
        const before = d.turns.length
        await d.crash()
        await until(() => d.job() === 'ready' || d.got('Page', before).length > 0)
        same('owed: the app closes in the middle of that: the lead gets it again, and the job is not ready before', [d.got('Page', before), d.job()], [[main.id], 'working'])
        ;(await d.at(main.id)).say('All of the shop is there.')
        await until(() => d.job() === 'ready')
        same('owed: once it was read the job is ready, and it was given once', [d.job(), d.got('Page', before).length, d.task('Page')?.unsaid], ['ready', 1, undefined])
      },
      // Night 1001: the lead before got the same report once more after a restart, and worked on it a second time.
      async () => {
        const { d, main } = await desk()
        const [one, two] = d.others()
        d.give('Prices', one.id)
        d.give('Texts', two.id)
        ;(await d.at(main.id)).say('The team is on it.')
        await d.at(two.id)
        // Used up between two replies: the report comes to somebody who cannot read it.
        d.empty(main.id)
        ;(await d.at(one.id)).say('Outcome: done. REPORT-Prices is in.')
        await until(() => d.lead().id !== main.id && d.open.has(d.lead().id))
        const next = d.lead().id
        const told = d.open.get(next)?.text || ''
        d.open.get(next)?.say('Prices are in.')
        await sleep(60)
        const before = d.turns.length
        await d.crash()
        // Whoever was at the other part goes on with it: then all that is woken by the restart was woken.
        await until(() => d.turns.slice(before).some((t) => t.task) || d.open.size > 0)
        await sleep(300)
        same('owed: the next lead read it, and after a restart the one before does not get it again', [told.includes('REPORT-Prices'), d.got('Prices', before)], [true, []])
      },
      // The person's own words that went on to the next lead are that one's too.
      async () => {
        const { d, main } = await desk()
        ;(await d.at(main.id)).say('Hello.')
        await sleep(30)
        d.give('Texts', d.others()[0].id)
        d.empty(main.id)
        d.hub.send({ chatId: d.chat.id, to: main.id, text: 'Use BLUE-BUTTONS please.' })
        await until(() => d.lead().id !== main.id && d.open.has(d.lead().id))
        const next = d.lead().id
        const before = d.turns.length
        await d.crash()
        const again = await d.at(next)
        await sleep(300)
        const heard = d.turns.slice(before).filter((t) => !t.task && t.text.includes('BLUE-BUTTONS')).map((t) => t.who)
        same('owed: a message that went on to the next lead is theirs after a restart, and not the one before’s as well', [again.text.includes('BLUE-BUTTONS'), heard], [true, [next]])
      },
      // A lead that said "it is with the team", and the app gone before the part itself was on disk.
      async () => {
        const { d, main } = await desk()
        // The list of tasks is written a moment after it changes. That moment is long here.
        d.hub['taskWrites']['ms'] = 60_000
        d.give('Page', d.others()[0].id)
        ;(await d.at(main.id)).say('ALL-HANDED-OUT.')
        // Its last words are on the disk now, and nothing that was still to be written gets there.
        const whole = (): boolean => fs.readdirSync(path.dirname(d.file('x'))).some((f) => {
          const at = d.file(f)
          return fs.statSync(at).isFile() && /"kind":"turn"/.test(fs.readFileSync(at, 'utf8'))
        })
        await until(whole)
        const onDisk = readJson<Task[]>(d.file('tasks.json'), []).map((t) => t.title)
        same('owed: when the words of a lead that handed out a part are on the disk, the part is too', onDisk, ['Page'])
      },
      // The app closed twice before the list of what was cut short was written.
      async () => {
        const { d, main } = await desk()
        const worker = d.others()[0]
        d.give('Page', worker.id)
        ;(await d.at(main.id)).say('The team is on it.')
        await d.at(worker.id)
        const before = d.turns.length
        await d.crash(true, (dir) => {
          const tasks = path.join(dir, 'chats', d.chat.id, 'tasks.json')
          writeJson(tasks, readJson<Task[]>(tasks, []).map((t) => ({ ...t, status: 'interrupted', finishedAt: Date.now() })))
          writeJson(path.join(dir, 'running.json'), {})
        })
        await until(() => d.job() === 'ready' || d.turns.slice(before).some((t) => t.task))
        same('owed: a part that was cut short goes on, also when the list of those does not name it', [d.job(), d.turns.slice(before).filter((t) => t.task).map((t) => t.who)], ['working', [worker.id]])
      },
      // The account that was at a part is gone after the restart: the part is missing, and the lead was not at work to hear it.
      async () => {
        const { d, main } = await desk()
        const worker = d.others()[0]
        d.give('Page', worker.id)
        ;(await d.at(main.id)).say('The team is on it.')
        await d.at(worker.id)
        await sleep(30)
        const before = d.turns.length
        await d.crash(true, (dir) => {
          const file = path.join(dir, 'chats', d.chat.id, 'tasks.json')
          writeJson(file, readJson<Task[]>(file, []).map((t) => ({ ...t, to: 'somebody-gone' })))
        })
        await until(() => d.job() === 'ready' || d.turns.length > before)
        same('owed: a part whose account is gone after a restart is not quietly left out', [d.job(), d.task('Page')?.status, d.turns[before]?.who, /Could not resume/.test(d.turns[before]?.text || '')], ['working', 'cancelled', main.id, true])
      },
      // A part that cannot come because the one before it failed is news too.
      async () => {
        const { d, main } = await desk()
        const [one, two] = d.others()
        d.give('Page', one.id)
        d.give('Texts', two.id, { after: [d.task('Page')!.id] })
        d.hub['setTask'](d.task('Page')!, 'cancelled', 'Called off.')
        await sleep(20)
        same('owed: a part that was called off with another is owed to the lead until it has read so', [d.task('Texts')?.status, d.task('Texts')?.unsaid], ['cancelled', true])
        ;(await d.at(main.id)).say('One moment.')
        ;(await d.at(main.id)).say('I see that Texts does not come.')
        await until(() => !d.task('Texts')?.unsaid)
        same('owed: and then no more', [d.task('Texts')?.unsaid, d.turns.at(-1)?.text.includes('Not started')], [undefined, true])
      },
      // The person stops somebody while they read: they know what they do, and nothing of it is brought up a second time.
      async () => {
        const { d, main } = await desk()
        const worker = d.others()[0]
        d.give('Page', worker.id)
        ;(await d.at(main.id)).say('The team is on it.')
        ;(await d.at(worker.id)).say('Outcome: done. REPORT-Page is in.')
        await d.at(main.id)
        // One who handed out parts of their own and is not the lead: the job goes on, and they stay stopped.
        const [, other] = d.others()
        d.hub.tasksOf(d.chat.id).push({ ...d.task('Page')!, id: 't9', title: 'Photos', from: other.id, unsaid: true })
        await d.hub.stop(d.chat.id, other.id)
        same('owed: whoever the person stopped is owed nothing more, the others are', [d.task('Photos')?.unsaid, d.task('Page')?.unsaid], [undefined, true])
        await d.hub.stop(d.chat.id, main.id)
        const before = d.turns.length
        d.hub.send({ chatId: d.chat.id, to: main.id, text: 'Make the page green instead.' })
        ;(await d.at(main.id)).say('It is green.')
        await sleep(150)
        same('owed: a reply the person stopped is not made up for: what they say next is all that is worked on', [d.job(), d.got('Page', before), d.turns.length - before], ['stopped', [], 1])
      },
      // A report nobody takes in does not go round for ever.
      async () => {
        const { d, main } = await desk()
        const worker = d.others()[0]
        d.give('Page', worker.id)
        ;(await d.at(main.id)).say('The team is on it.')
        ;(await d.at(worker.id)).say('Outcome: done. REPORT-Page is in.')
        const host = d.hub.engine.host
        const tell = host.tellOwed.bind(host)
        let told = 0
        // It is put in front of them, and every time something other than an error ends that.
        host.tellOwed = (chat) => { told++; tell(chat); const s = d.hub['session'](chat, main); void s.stop() }
        await d.at(main.id)
        await d.hub['session'](d.chat, main).stop()
        const asks = (): string => { const w = d.hub.engine.jobs.lastOf(d.chat.id)?.waiting; return w?.on === 'person' ? w.what : '' }
        await until(() => !!asks())
        same('owed: after three times the person is asked, and the job is not called ready', [told, asks()], [3, 'A part is finished, and its report could not be given to the team. Press Continue in the chat.'])
      },
    ] satisfies (() => Promise<void>)[]).map((one, i) => one().catch((e: Error) => same(`owed: case ${i + 1} ran to its end`, e.message, ''))))
  } finally {
    for (const d of desks) { d.life++; void d.hub?.dispose().catch(() => undefined) }
    pace.wait = was.wait
    if (was.speed === undefined) delete process.env.ENSEMBLE_DEMO_SPEED
    else process.env.ENSEMBLE_DEMO_SPEED = was.speed
    console.error = was.error
    await sleep(200)
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}
