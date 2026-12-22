// 8.2 Keep: nothing a person waited or paid for disappears. A request that was on screen is still
// there after a forced exit at any moment, and can never be answered as if somebody still waited on it;
// work near its limit is told to wrap up and is reported from facts when it is stopped; a cost says
// what kind of cost it is. Demo accounts of all three providers, invented names, temp folders.
//
// A forced exit is simulated the strict way: the data folder is copied inside the very event that puts
// the request on screen (or tells the window it was answered), so what a new hub then finds on the copy
// is exactly what the disk held at that instant.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { AgentSession, Pending } from '../../src/main/session'
import { saveIo } from '../../src/main/util'
import type { TurnInput } from '../../src/main/providers/types'
import { askNote, isAsk, type AskItem } from '../../src/shared/asks'
import { limitsOf, nearLimits } from '../../src/shared/runaway'
import { stoppedReport } from '../../src/shared/limit-report'
import type { Account, Chat, HubEvent, Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Inside = { sessions: Map<string, AgentSession>; host: { emit(ev: HubEvent): void }; asks: Map<string, unknown>; session(c: Chat, a: Account): AgentSession; assign(c: Chat, from: Account, t: { to: string; title: string; brief: string }): Promise<unknown> }
const inside = (h: Hub): Inside => h as unknown as Inside

const root = path.join(os.tmpdir(), 'ensemble-auto-keep82-copies')
let copies = 0
/** What the disk holds right now, for a new hub to start on. */
const crash = (from: string): string => {
  const to = path.join(root, `c${++copies}`)
  fs.cpSync(from, to, { recursive: true })
  return to
}
/** Starts on what a crash left behind, recording everything any agent is then told. */
async function reopen(dataDir: string): Promise<{ hub: Hub; told: { who: string; text: string }[] }> {
  const hub = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
  const told: { who: string; text: string }[] = []
  const build = hub.buildRuntime.bind(hub)
  hub.buildRuntime = (s, run) => {
    const r = build(s, run)
    const send = r.send.bind(r)
    r.send = (i: TurnInput) => { told.push({ who: s.account.id, text: i.text }); send(i) }
    return r
  }
  await hub.start()
  // The demo's Google sign-in lives in memory only: sign in again, as the first hub did.
  for (const a of hub.accounts.accounts) if (a.provider === 'gemini') hub.accounts.login(a.id)
  await hub.accounts.refresh()
  return { hub, told }
}
const asksIn = (items: Item[]): AskItem[] => items.filter(isAsk)
const offerIn = (items: Item[]): Extract<Item, { kind: 'notice' }> | undefined => items.find((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice' && i.action?.kind === 'resume' && !i.action.done)
const ran = (items: Item[], what: string): boolean => items.some((i) => i.kind === 'tool' && JSON.stringify(i.input || '').includes(what))

export default async function keep82(c: Ctx): Promise<void> {
  fs.rmSync(root, { recursive: true, force: true })
  const part = process.env.KEEP82_PART // one part on its own while working on it
  if (!part || part === '1') await requests(c)
  if (!part || part === '2') await limits(c)
  fs.rmSync(root, { recursive: true, force: true })
}

// ───────────── 1. a request on screen survives a forced exit ─────────────

async function requests(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub, dataDir } = await c.freshHub('keep82')
  hub.accounts.login(hub.accounts.add({ name: 'Gemini', provider: 'gemini' }).id)
  await hub.accounts.refresh()
  const live = inside(hub)
  let onEvent: ((ev: HubEvent) => void) | null = null
  live.host.emit = (ev) => onEvent?.(ev)
  const by = (p: Account['provider']): Account => hub.accounts.accounts.find((a) => a.provider === p)!
  const begin = async (who: Account, text: string): Promise<Chat> => {
    const chat = hub.createChat({ cwd: c.work })
    if (hub.lead(chat)?.id !== who.id) await hub.setChatLead(chat.id, who.id)
    hub.send({ chatId: chat.id, to: who.id, text })
    return chat
  }
  /** The disk at the instant `when` first holds for an event the window is sent. */
  const at = async (what: string, when: (ev: HubEvent) => boolean, act: () => void): Promise<string> => {
    let copy = ''
    onEvent = (ev) => { if (!copy && when(ev)) copy = crash(dataDir) }
    act()
    await c.until(what, () => !!copy, 15_000)
    onEvent = null
    return copy
  }
  const shown = (ev: HubEvent): boolean => ev.type === 'item' && isAsk(ev.item) && ev.item.status === 'pending'
  const settled = (ev: HubEvent): boolean => ev.type === 'item-patch' && ['allowed', 'answered', 'denied'].includes(String(ev.patch.status))
  const openAsk = (chat: Chat, who: Account): AskItem | undefined => asksIn(live.session(chat, who).items).find((i) => i.status === 'pending')

  // Every provider's agent, cut in the instant its request appears, on a disk that is slow to sync.
  const realSync = saveIo.syncData
  for (const provider of ['claude', 'chatgpt', 'gemini'] as const) {
    const who = by(provider)
    if (!who) { check(`${provider}: a demo account to test with`, false); continue }
    saveIo.syncData = async (fh) => { await new Promise((r) => setTimeout(r, 150)); await realSync(fh) }
    let chat!: Chat
    const copy = await at(`${provider}: the request`, shown, () => void begin(who, 'Put the pricing page live. Ask me before you deploy.').then((x) => (chat = x)))
    saveIo.syncData = realSync
    const { hub: h2, told } = await reopen(copy)
    const x2 = inside(h2)
    const again = h2.chats.get(chat.id)!
    const items = h2.openChat(chat.id).items[who.id] || []
    const ask = asksIn(items)[0]
    check(`${provider}: a request cut in the instant it appeared is there after the restart, command and all`, ask?.kind === 'permission' && JSON.stringify(ask.input).includes('npm run deploy'), JSON.stringify(items.map((i) => i.kind)))
    check(`${provider}: marked as not answered, with nobody waiting on it`, ask?.status === 'expired' && ask.cut?.when === 'waiting' && x2.asks.size === 0 && x2.sessions.get(`${chat.id}:${who.id}`)?.state.phase === 'idle')
    const offer = offerIn(items)
    check(`${provider}: with one offer to continue that names what was asked`, items.filter((i) => i.kind === 'notice' && i.action?.kind === 'resume').length === 1 && /waiting for you when Ensemble closed/.test(offer?.text || '') && /nothing was approved/.test(offer?.text || '') && offer?.action?.kind === 'resume' && offer.action.asks?.[0]?.detail?.includes('npm run deploy'), offer?.text)
    // An answer to it, from a window or a phone left open, changes nothing.
    h2.respondPermission(ask!.requestId, 'allow')
    h2.respondPermission(ask!.requestId, 'always')
    await c.pause(150)
    check(`${provider}: an old request cannot be approved, and nothing runs by itself`, asksIn(items)[0].status === 'expired' && !told.length && !ran(items, 'npm run deploy'))
    await h2.resumeChat(chat.id)
    await c.until('the agent to be told', () => told.length > 0, 10_000)
    check(`${provider}: on Continue the agent hears what it had asked, that nothing was approved, and to ask again`, /You had asked the person for something when Ensemble closed/.test(told[0].text) && told[0].text.includes('npm run deploy') && /not answered\. Nothing was approved/.test(told[0].text) && /Ask again/.test(told[0].text), told[0].text.slice(0, 400))
    check(`${provider}: and the card and the offer are settled`, asksIn(items)[0].cut?.done === true && !offerIn(items) && !again.recovery)
    await h2.dispose()
    if (!openAsk(chat, who)) await c.until('the live request', () => !!openAsk(chat, who))
    hub.respondPermission(openAsk(chat, who)!.requestId, 'deny')
    await c.until('the demo to finish', () => !live.session(chat, who).busy, 15_000)
    check(`${provider}: its own file is gone once the transcript has the answer`, await gone(c, path.join(dataDir, 'chats', chat.id, 'asks')))
  }

  // Later moments: a little after it appeared, with the answer given and not yet heard, and once it was acted on.
  const main = by('claude')
  for (const ms of [0, 5, 40, 400]) {
    const chat = await begin(main, 'Put it live. Ask me before you deploy.')
    await c.until('the request', () => !!openAsk(chat, main), 15_000)
    await c.pause(ms)
    const { hub: h2 } = await reopen(crash(dataDir))
    const mine = asksIn(h2.openChat(chat.id).items[main.id] || [])
    check(`cut ${ms} ms after it appeared: one request, not lost and not doubled`, mine.length === 1 && mine[0].cut?.when === 'waiting' && !!h2.chats.get(chat.id)?.recovery, JSON.stringify(mine.map((m) => m.status)))
    await h2.dispose()
    // The answer reaches the disk before the agent hears it: cut right there, nobody is told it was not answered.
    const copy = await at('the answer', settled, () => hub.respondPermission(openAsk(chat, main)!.requestId, ms === 5 ? 'deny' : 'allow'))
    const { hub: h3, told } = await reopen(copy)
    const items = h3.openChat(chat.id).items[main.id] || []
    const row = asksIn(items)[0]
    if (ms === 5) check('cut right after a no: it stays a no, and is not offered as unanswered', row.status === 'denied' && !row.cut)
    else {
      check(`cut right after a yes (${ms} ms): said to be answered, with the outcome not known`, row.status === 'allowed' && row.cut?.when === 'answered', JSON.stringify([row.status, row.cut]))
      await c.pause(100)
      check('and that yes does not act by itself', !told.length && !ran(items, 'npm run deploy'))
      await h3.resumeChat(chat.id)
      await c.until('the agent to be told', () => told.length > 0, 10_000)
      check('nor does it cover doing it now', /Whether it ran is not known/.test(told[0].text) && /does not cover doing it now/.test(told[0].text))
    }
    await h3.dispose()
    await c.until('the demo to finish', () => !live.session(chat, main).busy, 15_000)
    if (ms === 400) {
      live.session(chat, main).flush()
      const { hub: h4 } = await reopen(crash(dataDir))
      check('a request that was answered and acted on leaves nothing behind', !asksIn(h4.openChat(chat.id).items[main.id] || []).some((i) => i.cut) && !h4.chats.get(chat.id)?.recovery)
      await h4.dispose()
    }
  }

  // A question: unanswered it comes back to read, answered it reaches the agent when the work goes on.
  {
    const chat = await begin(main, 'Make a voice over')
    await c.until('the question', () => !!openAsk(chat, main), 15_000)
    const q = openAsk(chat, main)!
    const first = await reopen(crash(dataDir))
    const row = asksIn(first.hub.openChat(chat.id).items[main.id])[0]
    first.hub.respondQuestion(q.requestId, { 'Which voice should the video use?': 'Calm' })
    check('a question is back with its choices, and an old card cannot answer it', row.kind === 'question' && row.cut?.when === 'waiting' && row.questions[0].options.length === 3 && !row.answers && row.status === 'expired')
    // Closed a second time before anybody chose: still there, still one offer.
    await first.hub.dispose()
    const twice = await reopen(crash(first.hub.dataDir))
    const rows = twice.hub.openChat(chat.id).items[main.id]
    check('and it is still there after a second restart, with one offer', asksIn(rows).filter((i) => i.cut && !i.cut.done).length === 1 && rows.filter((i) => i.kind === 'notice' && i.action?.kind === 'resume').length === 1)
    twice.hub.dismissRecovery(chat.id)
    check('"Leave it" settles it without telling anyone', asksIn(rows)[0].cut?.done === true && !twice.told.length)
    await twice.hub.dispose()
    const copy = await at('the answer', settled, () => hub.respondQuestion(q.requestId, { 'Which voice should the video use?': 'Calm' }))
    const after = await reopen(copy)
    await after.hub.resumeChat(chat.id)
    await c.until('the agent to be told', () => after.told.length > 0, 10_000)
    check('an answer given just before the exit is not lost: the agent gets it on Continue', /they answered "Calm" just before it closed/.test(after.told[0].text), after.told[0].text.slice(0, 500))
    await after.hub.dispose()
    await c.until('the demo to finish', () => !live.session(chat, main).busy, 15_000)
  }

  // A sign-in, and a request ended by Stop.
  {
    const chat = await begin(main, 'Put it live. Ask me before you deploy.')
    await c.until('the request', () => !!openAsk(chat, main), 15_000)
    const s = live.session(chat, main)
    const copy = await at('the sign-in', (ev) => ev.type === 'item' && ev.item.kind === 'signin', () => void s.askSignIn('example.com', 'https://example.com/login', 'To read the numbers.'))
    const { hub: h2 } = await reopen(copy)
    const two = asksIn(h2.openChat(chat.id).items[main.id])
    same('two requests open at once are both kept, a sign-in too', two.map((i) => [i.kind, i.cut?.when]), [['permission', 'waiting'], ['signin', 'waiting']])
    await h2.dispose()
    await hub.stop(chat.id)
    await c.until('Stop', () => !s.busy, 10_000)
    s.flush()
    const stopped = await reopen(crash(dataDir))
    check('requests ended by Stop are not brought back', !asksIn(stopped.hub.openChat(chat.id).items[main.id]).some((i) => i.cut) && !stopped.hub.chats.get(chat.id)?.recovery)
    await stopped.hub.dispose()
  }

  // A run nobody watches asks through the guard. Nothing waits on that request, so it can still be answered
  // after a restart (a yes starts a new turn for that one call). A yes from before the restart is over.
  {
    const chat = hub.createChat({ cwd: c.work })
    chat.watchId = 'w-keep82'
    hub.saveChats()
    hub.guard.begin(chat.id)
    const call = ['mcp__github__create_issue', { title: 'Checkout is down' }] as const
    const copy = await at('the guard’s request', shown, () => void hub.guard.check(chat.id, main.id, ...call))
    const { hub: h2, told } = await reopen(copy)
    const items = h2.openChat(chat.id).items[main.id] || []
    const row = asksIn(items)[0]
    check('an unattended run’s request is still open after a crash, in the chat and in the guard', row?.status === 'pending' && !row.cut && h2.guard.pending().length === 1 && !h2.chats.get(chat.id)?.recovery, JSON.stringify([row, h2.guard.pending().length]))
    await h2.dispose()
    live.host.emit = (ev) => onEvent?.(ev)
    const id = hub.guard.pending()[0].requestId
    const s = live.session(chat, main)
    s.enqueue = () => undefined // the approved call must not be made here: this is about what a restart does with the yes
    hub.guard.answer(id, 'allow')
    const { hub: h3, told: told3 } = await reopen(crash(dataDir))
    const again = await h3.guard.check(chat.id, main.id, ...call)
    check('a yes given before the restart and not used does not let the call through later: it asks again', !again.allow && h3.guard.pending().length === 1 && h3.guard.pending()[0].requestId !== id && !told.length && !told3.length)
    await h3.dispose()
    hub.guard.halt(chat.id)
  }

  // A teammate on a task asks, and the app is closed the ordinary way with the request still open.
  {
    const mate = by('chatgpt')
    const chat = hub.createChat({ cwd: c.work })
    if (hub.lead(chat)?.id !== main.id) await hub.setChatLead(chat.id, main.id)
    const s = live.session(chat, mate)
    void live.assign(chat, main, { to: mate.name, title: 'Deploy the page', brief: 'Deploy the pricing page.' })
    await c.until('the task to run', () => s.busy, 10_000)
    void s.askPermission({ toolName: 'Bash', title: '', input: { command: 'npm run deploy' }, canRemember: false, signal: new AbortController().signal })
    await hub.dispose()
    const { hub: h2, told } = await reopen(crash(dataDir))
    const snap = h2.openChat(chat.id)
    const offer = offerIn(snap.items[main.id] || [])
    check('closed the ordinary way with a teammate waiting: the lead’s offer lists it, by teammate', offer?.action?.kind === 'resume' && offer.action.asks?.length === 1 && offer.action.asks[0].who === mate.id && offer.text.includes(mate.name), JSON.stringify(offer))
    check('and the teammate’s own transcript has the request', asksIn(snap.items[mate.id])[0]?.cut?.when === 'waiting')
    await h2.resumeChat(chat.id)
    await c.until('the teammate to be told', () => told.some((t) => t.who === mate.id), 10_000)
    const mine = told.filter((t) => t.who === mate.id)
    check('on Continue it gets its task again with what it had asked, once', mine.length === 1 && /You had asked the person/.test(mine[0].text) && mine[0].text.includes('npm run deploy'), mine.map((m) => m.text.slice(-500)).join('\n---\n'))
    await h2.dispose()
  }
  same('nothing asked, nothing said', askNote([]), '')
}

// ───────────── 2. work near its limit is saved, and reported from facts when it is stopped ─────────────

async function limits(c: Ctx): Promise<void> {
  const { check, same } = c

  // The words, for each limit on its own.
  const L = limitsOf({ steps: 100, minutes: 100, usd: 10 })
  const now = Date.now()
  same('with room left nothing is said', nearLimits({ steps: 79, startedAt: now - 79 * 60_000, usd: 7.9 }, L, now), null)
  same('each limit is near from 80 %, with its own numbers', [nearLimits({ steps: 80, usd: 0 }, L, now), nearLimits({ steps: 0, startedAt: now - 80 * 60_000, usd: 0 }, L, now), nearLimits({ steps: 0, usd: 8 }, L, now)],
    ['80 of 100 tool steps used', '80 of 100 minutes used', 'about $8.00 of $10 used, estimated at API prices'])
  check('the closest of several is the one named, and a cost limit of 0 is no limit', /minutes/.test(nearLimits({ steps: 81, startedAt: now - 95 * 60_000, usd: 9 }, L, now) || '') && nearLimits({ steps: 0, usd: 99 }, limitsOf({ usd: 0 }), now) === null)

  const { hub } = await c.freshHub('keep82limits')
  hub.accounts.login(hub.accounts.add({ name: 'Gemini', provider: 'gemini' }).id)
  await hub.accounts.refresh()
  const live = inside(hub)
  const sent: { who: string; text: string }[] = []
  const steered: { who: string; text: string }[] = []
  const build = hub.buildRuntime.bind(hub)
  hub.buildRuntime = (s, run) => {
    const r = build(s, run)
    const send = r.send.bind(r)
    const steer = r.steer?.bind(r)
    r.send = (i: TurnInput) => { sent.push({ who: s.key, text: i.text }); send(i) }
    if (steer) r.steer = (i: TurnInput) => { steered.push({ who: s.key, text: i.text }); return steer(i) }
    return r
  }
  const by = (p: Account['provider']): Account => hub.accounts.accounts.find((a) => a.provider === p)!
  const lead = hub.accounts.accounts.filter((a) => a.provider === 'claude')[0]
  const mates = { claude: hub.accounts.accounts.filter((a) => a.provider === 'claude')[1], chatgpt: by('chatgpt'), gemini: by('gemini') }
  /** Hands a job over many pages to a teammate; the task as it runs. */
  const give = async (to: Account, brief: string, title = 'Fix the headings on every page'): Promise<{ chat: Chat; task: () => Task; s: AgentSession }> => {
    const chat = hub.createChat({ cwd: c.work })
    if (hub.lead(chat)?.id !== lead.id) await hub.setChatLead(chat.id, lead.id)
    void live.assign(chat, lead, { to: to.name, title, brief })
    const task = (): Task => hub.tasksOf(chat.id)[0]
    await c.until('the task to run', () => task()?.status === 'running' && live.session(chat, to).busy, 10_000)
    return { chat, task, s: live.session(chat, to) }
  }
  const over = (t: () => Task) => (): boolean => t().status !== 'running' && t().status !== 'queued'
  const reports = (chat: Chat): Extract<Item, { kind: 'peer' }>[] => live.session(chat, lead).items.filter((i): i is Extract<Item, { kind: 'peer' }> => i.kind === 'peer' && i.tag === 'result')
  const count = (list: { who: string; text: string }[], who: string, re = /\(From Ensemble, not from the person\.\)/): number => list.filter((x) => x.who === who && re.test(x.text)).length

  await Promise.all((['claude', 'chatgpt', 'gemini'] as const).map(async (p) => {
    const mate = mates[p]
    // Told with room left: it saves, reports, and is never stopped.
    hub.settings.taskLimits = { ...hub.settings.taskLimits, steps: 20 }
    const a = await give(mate, 'Give every page a proper second-level heading.')
    await c.until(`${p}: the task to end`, over(a.task), 40_000)
    const t = a.task()
    const noted = a.s.items.filter((i) => i.kind === 'notice' && /Close to its limit/.test(i.text))
    const inTurn = count(steered, a.s.key)
    const withTool = a.s.items.filter((i) => i.kind === 'tool' && /From Ensemble, not from the person/.test(i.output || '')).length
    check(`${p}: told once that a limit is close, ${p === 'gemini' ? 'with a team tool’s answer' : 'in the turn under way'}`, noted.length === 1 && (p === 'gemini' ? inTurn === 0 : inTurn === 1) && inTurn + count(sent, a.s.key) === (p === 'gemini' ? 0 : 1) && t.nearLimit?.to === mate.id && t.nearLimit.steps >= 16 && t.nearLimit.steps < 20, JSON.stringify({ noted: noted.length, inTurn, withTool, near: t.nearLimit }))
    check(`${p}: it saved and reported itself, and was not stopped`, !t.stopped && /^Outcome: partial/.test(t.result || '') && /Not done/.test(t.result || ''), `${t.status}: ${t.result?.slice(0, 200)}`)
    check(`${p}: in the one turn it was given: no extra model call`, sent.filter((x) => x.who === a.s.key).length === 1)

    // It does not listen: stopped at the limit, and the lead still gets a real report.
    const b = await give(mate, 'Give every page a proper second-level heading. Carry on regardless.')
    await c.until(`${p}: the app to stop it`, over(b.task), 40_000)
    const r = b.task().result || ''
    await c.until(`${p}: the lead to have the report`, () => reports(b.chat).length === 1, 10_000)
    check(`${p}: at the limit it is stopped and marked so, never as done`, b.task().status === 'failed' && b.task().stopped === 'limit' && /The app stopped this task because it took 2\d tool steps \(the limit is 20\)\. It is not finished\./.test(r), r.slice(0, 200))
    check(`${p}: the lead’s report has what it last said, the files, the checks with their result, and how to go on`, /The last thing .* said\*\*\n> Going through the pages one by one/.test(r) && /\*\*Files changed \(1\d\)\*\*\n- `src\/pages\/page-1\.tsx`/.test(r) && /\*\*Checks it ran\*\*\n- Tests, `npm test`: passed(, but code changed after it)? \(.*87 passed.*\)/.test(r) && /\*\*To continue\*\*/.test(r) && r.includes(`carry on from ${b.task().id}`), r)
    check(`${p}: and it is the report the lead reads`, reports(b.chat)[0].text === r && reports(b.chat)[0].status === 'failed')
    check(`${p}: nobody was asked to write it`, sent.filter((x) => x.who === b.s.key).length === 1)
  }))

  // Time and cost stop a task too, each with its own reason; cost is known once a turn has ended.
  const mate = mates.claude
  hub.settings.taskLimits = { ...hub.settings.taskLimits, steps: 400 }
  for (const [what, set, near, reason] of [
    ['time', (t: Task, f: number) => { t.startedAt = Date.now() - 120 * 60_000 * f }, /\d+ of 120 minutes used/, /it ran for 12\d minutes \(the limit is 120\)/],
    ['cost', (t: Task, f: number) => { t.usage = { turns: 1, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, unpriced: 0, usd: 25 * f } }, /about \$21\.25 of \$25 used, estimated at API prices/, /it used about \$26\.25 at API prices \(the limit is \$25\)/],
  ] as [string, (t: Task, f: number) => void, RegExp, RegExp][]) {
    const x = await give(mate, 'Give every page a proper second-level heading. Carry on regardless.')
    set(x.task(), 0.85)
    await c.until(`${what}: to be told`, () => !!x.task().nearLimit, 10_000)
    check(`${what}: told at 85 % of the limit`, near.test(x.task().nearLimit!.what), x.task().nearLimit!.what)
    set(x.task(), 1.05)
    await c.until(`${what}: the app to stop it`, over(x.task), 10_000)
    check(`${what}: stopped past it, saying so`, x.task().stopped === 'limit' && reason.test(x.task().result || '') && /\*\*To continue\*\*/.test(x.task().result || ''), x.task().result?.slice(0, 300))
  }

  // A turn that begins past a limit (its last one cost more than was left) may still report.
  {
    const x = await give(mate, 'Only look at every page. Carry on regardless.')
    const t = x.task()
    t.usage = { turns: 1, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, unpriced: 0, usd: 31 }
    t.nearLimit = undefined
    const pending = { kind: 'task', taskId: t.id, text: 'The reports of your own agents.', origin: { kind: 'peer', name: lead.name }, itemIds: [] } as unknown as Pending
    const at = live as unknown as { limitAtStart(s: AgentSession, p: Pending, t: Task): void; overLimit(s: AgentSession, p: Pending): string | null }
    x.s.state.steps = 0
    at.limitAtStart(x.s, pending, t)
    const first = pending.text
    at.limitAtStart(x.s, pending, t)
    check('a turn that starts past the limit starts with being told to report, once', /This task is past its limit: it used about \$31\.00/.test(first) && first.endsWith('The reports of your own agents.') && pending.text === first)
    const allowed = [0, 5, 9, 10].map((n) => { x.s.state.steps = n; return at.overLimit(x.s, pending) === null })
    same('and has ten more steps to do it in', allowed, [true, true, true, false])
    await hub.stop(x.chat.id)
    await c.until('Stop', over(x.task), 10_000)
  }

  // Nothing said, changed or checked: the report says that, and invents nothing.
  {
    hub.settings.taskLimits = { ...hub.settings.taskLimits, steps: 10 }
    const x = await give(mate, 'Only look at every page. Carry on regardless.')
    await c.until('the app to stop it', over(x.task), 20_000)
    const r = x.task().result || ''
    check('with nothing to report the report says exactly that', /\*\*What it left\*\*\nNothing was said, no file was changed with its editing tools and no check was run\./.test(r) && !/Files changed|last thing|Checks it ran/.test(r) && /To continue/.test(r), r)
    // Handed out again, the new task has its own room.
    void live.assign(x.chat, lead, { to: mate.name, title: 'Fix the headings on every page', brief: 'Carry on from the last one.' })
    await c.until('the new task', () => hub.tasksOf(x.chat.id).length === 2 && !!hub.tasksOf(x.chat.id)[1].nearLimit, 20_000)
    check('handed out again it starts from nothing used', (hub.tasksOf(x.chat.id)[1].nearLimit?.steps || 99) <= 10)
    await hub.stop(x.chat.id)
  }

  // Stop is the person's, and stays that.
  {
    hub.settings.taskLimits = { ...hub.settings.taskLimits, steps: 40 }
    const x = await give(mate, 'Give every page a proper second-level heading. Carry on regardless.')
    await c.until('some work', () => (x.s.state.steps || 0) >= 4, 10_000)
    const before = steered.length
    await hub.stop(x.chat.id, mate.id)
    await c.until('Stop', over(x.task), 10_000)
    await c.pause(200)
    check('stopped by the person before a limit: cancelled, not a limit report, and nothing more is said to it', x.task().status === 'cancelled' && !x.task().stopped && /Stopped by the user/.test(x.task().result || '') && steered.length === before, x.task().result)
  }
  await hub.dispose()

  // The report by itself: failed and stale checks, a loop, its own checkout, helpers, secrets.
  const tool = (n: number, name: string, input: unknown, output = '', status: 'done' | 'error' = 'done'): Item => ({ id: `t${n}`, kind: 'tool', ts: n, name, input, output, status })
  const text = stoppedReport({
    name: 'Bo', agent: 'bo', taskId: 't4', why: 'the same command failed 3 times with the same input', limit: false, cwd: 'C:\\shop', copy: { path: 'C:\\copies\\t4', branch: 'task/t4-pay' },
    items: [
      tool(1, 'Bash', { command: 'npm test' }, 'Tests  9 passed (9)'), tool(2, 'Edit', { file_path: 'C:\\copies\\t4\\src\\pay.ts' }), tool(3, 'Bash', { command: 'npm run build' }, 'error TS2304', 'error'),
      { id: 'a', kind: 'assistant', ts: 4, text: 'The build needs API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789.' },
    ],
    out: [{ id: 't9', to: 'Scout', title: 'Look it up', status: 'still under way' }],
  })
  check('a check that passed before the code changed is not called passed, and a failed one is called failed', /`npm test`: passed, but code changed after it/.test(text) && /`npm run build`: failed/.test(text), text)
  check('a loop, its own copy of the project and what it handed out are all said', /going round in circles/.test(text) && text.includes('`src/pay.ts`') && text.includes('`task/t4-pay`') && /Nothing was merged/.test(text) && /t9 to Scout, "Look it up": still under way/.test(text))
  check('and nothing that looks like a key is repeated', !text.includes('abcdefghijklmnop'), text)
}

/** The folder of open requests holds no request any more. */
async function gone(c: Ctx, dir: string): Promise<boolean> {
  try {
    await c.until('the request’s file to go', () => !fs.existsSync(dir) || !fs.readdirSync(dir).some((n) => n.endsWith('.json')), 12_000)
    return true
  } catch {
    return false
  }
}
