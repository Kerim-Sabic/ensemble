// 8.2 Keep: nothing a person waited or paid for disappears. A request that was on screen is still
// there after a forced exit at any moment, and can never be answered as if somebody still waited on it;
// work near its limit is told to wrap up and is reported from facts when it is stopped; a cost says
// what kind of cost it is. Demo accounts of all three providers, invented names, temp folders.
//
// A forced exit is simulated the strict way: the data folder is copied inside the very event that puts
// the request on screen (or tells the window it was answered), so what a new hub then finds on the copy
// is exactly what the disk held at that instant.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub, incompleteReport, saysDone } from '../../src/main/hub'
import type { AgentSession, Pending } from '../../src/main/session'
import { cleanEnv, programsFromPathOnly, saveIo } from '../../src/main/util'
import type { TurnInput } from '../../src/main/providers/types'
import { askNote, closedNoticeText, isAsk, type AskItem } from '../../src/shared/asks'
import { limitsOf, nearLimits } from '../../src/shared/runaway'
import { stoppedReport } from '../../src/shared/limit-report'
import { claudePays, codexCredits, codexPays, costFigure, costLine, paidBy, paidWords, splitWords, usedLine } from '../../src/shared/billing'
import { addUsage, type Paid, type UsageTotal } from '../../src/shared/usage'
import { taskUsageLine } from '../../src/shared/usage-report'
import { spendReport } from '../../src/shared/spend'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import type { Account, Chat, HubEvent, Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Inside = { sessions: Map<string, AgentSession>; host: { emit(ev: HubEvent): void }; asks: Map<string, unknown>; session(c: Chat, a: Account): AgentSession; assign(c: Chat, from: Account, t: { to: string; title: string; brief: string }): Promise<unknown> }
const inside = (h: Hub): Inside => h as unknown as Inside

const root = path.join(os.tmpdir(), `ensemble-auto-keep82-copies${process.env.KEEP82_PART || ''}`)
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
  if (!part || part === '3') await costs(c)
  if (!part || part === '4') await planted(c)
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
    const before = offerIn(rows)?.text || ''
    twice.hub.dismissRecovery(chat.id)
    check('"Leave it" settles it without telling anyone', asksIn(rows)[0].cut?.done === true && !twice.told.length)
    const card = rows.find((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice' && i.action?.kind === 'resume')
    check('and the closed card says it was left, and no longer says to continue', card?.action?.kind === 'resume' && card.action.done === true && card.action.left === true && /Continue/.test(before) && !/Continue|asked again/.test(closedNoticeText(card.text)) && closedNoticeText(card.text).length > 20, closedNoticeText(card?.text || ''))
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

  // The disk refuses the request's own copy (a file sits where its folder would be).
  {
    const chat = hub.createChat({ cwd: c.work })
    if (hub.lead(chat)?.id !== main.id) await hub.setChatLead(chat.id, main.id)
    fs.mkdirSync(path.join(dataDir, 'chats', chat.id), { recursive: true })
    fs.writeFileSync(path.join(dataDir, 'chats', chat.id, 'asks'), 'not a folder')
    hub.send({ chatId: chat.id, to: main.id, text: 'Put it live. Ask me before you deploy.' })
    await c.until('the request', () => !!openAsk(chat, main), 15_000)
    check('a request the disk would not save says it may not survive a crash', live.session(chat, main).items.filter((i) => i.kind === 'notice' && /may not survive a crash/.test(i.text)).length === 1)
    hub.respondPermission(openAsk(chat, main)!.requestId, 'deny')
    await c.until('the demo to finish', () => !live.session(chat, main).busy, 15_000)
    check('and it is answered as usual', asksIn(live.session(chat, main).items)[0].status === 'denied')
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
    check(`${p}: the lead’s report has what it last said, the files, the checks with their result, and how to go on`, /The last thing .* said\*\*\n> Going through the pages one by one/.test(r) && /\*\*Files changed \(1\d\)\*\*\n`src\/pages\/page-1\.tsx`/.test(r) && /\*\*Checks it ran\*\*\n- Tests, `npm test`: passed(, but code changed after it)? \(.*87 passed.*\)/.test(r) && /\*\*To continue\*\*/.test(r) && r.includes(`carry on from ${b.task().id}`), r)
    check(`${p}: and it is the report the lead reads`, reports(b.chat)[0].text === r && reports(b.chat)[0].status === 'failed')
    check(`${p}: nobody was asked to write it`, sent.filter((x) => x.who === b.s.key).length === 1)
  }))

  // Time and cost stop a task too, each with its own reason; cost is known once a turn has ended.
  const mate = mates.claude
  hub.settings.taskLimits = { ...hub.settings.taskLimits, steps: 400 }
  for (const [what, set, near, reason] of [
    ['time', (t: Task, f: number) => { t.startedAt = Date.now() - 120 * 60_000 * f }, /\d+ of 120 minutes used/, /it ran for 12\d minutes \(the limit is 120\)/],
    ['cost', (t: Task, f: number) => { t.usage = { turns: 1, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, unpriced: 0, usd: 25 * f } }, /about \$21\.25 of \$25 used, estimated at API prices/, /it used about \$26\.25 at API prices, billing not known \(the limit is \$25\)/],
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

  // Past its limit when the person answers, and never told: told now, with the same steps to report.
  {
    const x = await give(mate, 'Put the pricing page live. Ask me before you deploy.', 'Deploy the page')
    const waiting = (): Extract<Item, { kind: 'permission' }> | undefined => x.s.items.find((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission' && i.status === 'pending')
    await c.until('the request', () => !!waiting(), 20_000)
    x.task().startedAt = Date.now() - 125 * 60_000
    const before = steered.length
    hub.respondPermission(waiting()!.requestId, 'allow')
    await c.until('the task to end', over(x.task), 20_000)
    check('a task past its limit when the person answers is told to report, not stopped unwarned', x.task().status === 'failed' && !x.task().stopped && /^Got your message while I was working/.test(x.task().result || '') && /does not begin with "Outcome: done"/.test(x.task().result || '') && x.task().nearLimit?.past === true && steered.slice(before).some((m) => /past its limit: it ran for 12\d minutes/.test(m.text)) && ran(x.s.items, 'npm run deploy'), `${x.task().status} ${x.task().stopped || ''} ${x.task().result?.slice(0, 200)}`)
  }

  // Past its limit while a helper of its own is at work: the helper's steps cannot be told anything, and must not go on without end.
  for (const told of [false, true]) {
    const x = await give(mate, 'Put the pricing page live. Ask me before you deploy.', 'Deploy the page')
    await c.until('the request', () => x.s.items.some((i) => i.kind === 'permission' && i.status === 'pending'), 20_000)
    const emit = (e: unknown): void => x.s.emit(e as Parameters<AgentSession['emit']>[0])
    emit({ type: 'tool-start', id: 'helper', name: 'Agent', input: { description: 'sweep the site' } })
    x.task().startedAt = Date.now() - 125 * 60_000
    if (told) x.task().nearLimit = { to: mate.id, at: Date.now(), what: 'it ran for 125 minutes', steps: x.s.state.steps || 0, past: true }
    let steps = 0
    const halted = (): boolean => !!(x.s as unknown as { haltWhy?: string | null }).haltWhy
    while (steps < 60 && !halted()) {
      steps++
      emit({ type: 'tool-start', id: `in-${steps}`, name: 'Read', input: { file_path: `C:/x/${steps}.md` }, parentId: 'helper' })
      emit({ type: 'tool-end', id: `in-${steps}`, isError: false, output: 'ok' })
    }
    check(`a helper’s steps past the limit are bounded (${told ? 'told before' : 'never told'})`, halted() && steps === (told ? 11 : 12), `${steps} steps, stopped ${halted()}`)
    await c.until('the task to end', over(x.task), 20_000)
    check(`and the task ends with the app’s report (${told ? 'told before' : 'never told'})`, x.task().stopped === 'limit' && /The app stopped this task because it ran for 12\d minutes/.test(x.task().result || ''), `${x.task().status} ${x.task().result?.slice(0, 200)}`)
  }
  same('told it is past its limit, only a report that says done is done', ['Outcome: done', '**Outcome: done.** All live.', 'Outcome: complete', 'Deployed.', 'Outcome: partial', 'I could not finish.', ''].map(saysDone), [true, true, true, false, false, false, false])

  // Unfinished must never read as done, however its first line is dressed.
  same('unfinished work is never read as done', ['Outcome: partial', 'Outcome: partial. Pages 1 to 10 are done, 11 to 14 are not.', 'Outcome: partial - 4 pages left', '**Outcome: partial**', 'Outcome: Partial (ran out of room)', '## Outcome: blocked on a sign-in', '**Outcome:** partially done', 'Outcome: not finished'].map(incompleteReport), Array(8).fill(true))
  same('and finished work is not read as unfinished', ['Outcome: done', 'Outcome: done. Nothing is blocked.', 'All pages are fixed; partial tests were also run.', 'Outcome: complete'].map(incompleteReport), [false, false, false, false])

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

  // Stop all pressed in the same instant as a limit stop: everything stops, the lead too.
  {
    hub.settings.taskLimits = { ...hub.settings.taskLimits, steps: 12 }
    const x = await give(mate, 'Give every page a proper second-level heading. Carry on regardless.')
    const host = hub as unknown as { onHalt(s: AgentSession, p: Pending, why: string, limit?: boolean): void }
    const onHalt = host.onHalt
    let pressed = false
    host.onHalt = (s, p, why, limit) => {
      onHalt.call(hub, s, p, why, limit)
      if (!pressed && s === x.s) { pressed = true; void hub.stop(x.chat.id) }
    }
    await c.until('the limit and the Stop', () => pressed && over(x.task)(), 20_000)
    await c.pause(300)
    host.onHalt = onHalt
    check('Stop all at the same moment as a limit stop does not wake the lead', reports(x.chat).length === 0 && !live.session(x.chat, lead).busy && x.task().stopped === 'limit', `${x.task().status} ${reports(x.chat).length}`)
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

  // What it did besides the checks and what needed a yes: whoever takes over must not deploy twice.
  const yes = (n: number, toolName: string, input: unknown, status: 'allowed' | 'denied' = 'allowed'): Item => ({ id: `p${n}`, kind: 'permission', ts: n, requestId: `r${n}`, toolName, title: '', input, status })
  const key = 'sk-ant-api03-ZZtopSecretValue0123456789abcdefghijklmnop'
  const did = stoppedReport({
    name: 'Bo', agent: 'bo', taskId: 't5', why: 'it ran for 121 minutes (the limit is 120)', limit: true, cwd: 'C:/shop',
    items: [
      yes(1, 'Bash', { command: 'npm run deploy -- --prod' }), tool(2, 'Bash', { command: 'npm run deploy -- --prod' }, 'Deployed'),
      yes(3, 'mcp__host__publish', { site: 'live' }), tool(4, 'mcp__host__publish', { site: 'live' }, 'ok'),
      ...[5, 6, 7, 8, 9, 10, 11, 12].map((n) => tool(n, 'Bash', { command: `node step-${n}.js` })),
      tool(13, 'Bash', { command: `API_KEY=${key} npm test` }, `FAIL auth.test.ts > sends the key ${key}`, 'error'),
      tool(14, 'Bash', { command: `curl -H "Authorization: Bearer ${key}" https://example.com/hook` }, 'ok'),
      yes(15, 'Bash', { command: 'git push --force' }, 'denied'),
      { id: 'cut', kind: 'tool', ts: 16, name: 'Bash', input: { command: 'npm run migrate' }, status: 'error' },
    ],
  })
  check('the report names an approved command that ran, however long ago, and that it succeeded', /- `npm run deploy -- --prod`: succeeded \(the person approved it\)/.test(did), did)
  check('and an approved action that is not a command', /- `mcp__host__publish [^`]*live[^`]*`: succeeded \(the person approved it\)/.test(did), did)
  check('the last few other commands are listed, newest last, older ones counted, a refused one not at all', /earlier ones are not listed/.test(did) && !/step-5\.js/.test(did) && did.indexOf('step-11.js') > 0 && did.indexOf('step-11.js') < did.indexOf('step-12.js') && !/push --force/.test(did), did)
  check('a command cut off by the stop is not called failed or done', /- `npm run migrate`: had not finished when the task was stopped/.test(did), did)
  check('no key from a command line or test output reaches the report', !did.includes('ZZtopSecretValue'), did)
  // A deploy on the end of a check, and on the end of a very long command.
  const chain = 'npm run build && npm run deploy -- --prod'
  const long = `node build.js ${Array.from({ length: 90 }, (_, n) => `--page=p${n}`).join(' ')} && git push origin main`
  const chained = stoppedReport({ name: 'Bo', agent: 'bo', taskId: 't7', why: 'it took 20 tool steps', limit: true, cwd: 'C:/shop', items: [yes(1, 'Bash', { command: chain }), tool(2, 'Bash', { command: chain }, 'Deployed'), yes(3, 'Bash', { command: long }), tool(4, 'Bash', { command: long }, 'ok'), tool(5, 'Bash', { command: 'npm test' }, 'Tests 9 passed (9)')] })
  check('an approved deploy chained after a check is named as approved and run', chained.includes(`- \`${chain}\`: succeeded (the person approved it)`), chained)
  check('a long command keeps its end, where the push is', /- `node build\.js [^`]*…[^`]*&& git push origin main`: succeeded \(the person approved it\)/.test(chained), chained)
  check('and an ordinary check stays in its own list only', chained.split('`npm test`').length === 2, chained)
  // A long output line is cut to its telling part: cut after a key was hidden, never through one.
  const cutKey = stoppedReport({ name: 'Bo', agent: 'bo', taskId: 't6', why: 'it took 20 tool steps', limit: true, cwd: 'C:/shop', items: [tool(1, 'Bash', { command: 'npm test' }, `x ${key} -- expected the header, got 1 failed`, 'error')] })
  check('nor the end of one, where the output line was cut through it', !/mnop|6789abc/.test(cutKey) && /npm test`: failed/.test(cutKey), cutKey)
}

// ───────────── 3. a dollar figure says what kind of figure it is ─────────────

async function costs(c: Ctx): Promise<void> {
  const { check, same } = c
  const spent = (...turns: [usd: number | undefined, paid?: Paid][]): UsageTotal =>
    turns.reduce<UsageTotal | undefined>((t, [usd, paid]) => addUsage(t, { input: 1000, cacheWrite: 0, cacheRead: 0, output: 100, usd, paid }), undefined) as UsageTotal

  // What a sign-in says about who pays, and what it does not say.
  same('Claude: a subscription is a plan; an API key or a cloud provider is charged by use; a company gateway or nothing said is not known',
    [claudePays({ subscriptionType: 'max', apiProvider: 'firstParty' }), claudePays({ subscriptionType: 'max', apiKeySource: 'none' }), claudePays({ apiKeySource: '/login managed key' }), claudePays({ subscriptionType: 'max', apiKeySource: 'ANTHROPIC_API_KEY' }), claudePays({ apiProvider: 'bedrock' }), claudePays({ subscriptionType: 'team', apiProvider: 'gateway' }), claudePays({}), claudePays(null)],
    ['plan', 'plan', 'api', 'api', 'api', undefined, undefined, undefined])
  same('ChatGPT: a ChatGPT sign-in is a plan, an API key is charged by use, anything else is not known', [codexPays('chatgpt'), codexPays('apiKey'), codexPays('amazonBedrock'), codexPays('later'), codexPays(undefined)], ['plan', 'api', 'api', undefined, undefined])

  const turn = { input: 1, cacheWrite: 0, cacheRead: 0, output: 1, usd: 1 }
  const now = Date.UTC(2026, 11, 22)
  const left = (session: number, weekly = 0.3, top = 0.2, resetsAt: number | null = now + 3_600_000) => ({ accountId: 'a', updatedAt: now, session: { utilization: session, resetsAt }, weekly: { utilization: weekly, resetsAt }, scoped: [{ label: 'Opus', utilization: top, resetsAt }] })
  same('a turn on a plan is covered while there is allowance; with none left, credits may have paid, so it is not known',
    [paidBy(turn, 'plan', left(0.5), 'claude-opus-5-5', now), paidBy(turn, 'plan', undefined, undefined, now), paidBy(turn, 'plan', left(1), 'claude-opus-5-5', now), paidBy(turn, 'plan', left(0.5, 0.99), 'claude-opus-5-5', now), paidBy(turn, 'plan', left(0.5, 0.3, 1), 'claude-opus-5-5', now), paidBy(turn, 'plan', left(0.5, 0.3, 1), 'claude-sonnet-5-5', now), paidBy(turn, 'plan', left(1, 1, 1, now - 1), 'claude-opus-5-5', now)],
    ['plan', 'plan', undefined, undefined, undefined, 'plan', 'plan'])
  same('the provider’s own word wins, and an unknown sign-in stays unknown', [paidBy({ ...turn, paid: 'extra' }, 'plan', left(0.5), '', now), paidBy(turn, 'api', left(1), '', now), paidBy(turn, undefined, left(0.1), '', now)], ['extra', 'api', undefined])

  // ChatGPT credits take over without a word, and its allowance was read before the turn.
  const gpt = (session: number, credits?: boolean, weekly = 0.3) => ({ accountId: 'g', updatedAt: now, session: { utilization: session, resetsAt: now + 3_600_000 }, weekly: { utilization: weekly, resetsAt: now + 3_600_000 }, ...(credits === undefined ? {} : { credits }) })
  const by4 = (u: ReturnType<typeof gpt> | undefined) => paidBy(turn, 'plan', u, 'gpt-6', now, 'chatgpt')
  same('ChatGPT near or past its allowance is not called covered while it may hold credits, nor with no reading', [by4(gpt(0.92, true)), by4(gpt(0.92)), by4(gpt(0.3, true, 0.96)), by4(gpt(1, true)), by4(undefined)], [undefined, undefined, undefined, undefined, undefined])
  same('with room left, or read to hold no credits, it is on the plan', [by4(gpt(0.5, true)), by4(gpt(0.5)), by4(gpt(0.92, false))], ['plan', 'plan', 'plan'])
  same('the credits field is read as Codex sends it, and its absence stays unknown', [codexCredits({ hasCredits: true, unlimited: false }), codexCredits({ hasCredits: false, unlimited: true }), codexCredits({ hasCredits: false, unlimited: false }), codexCredits(null), codexCredits(undefined)], [true, true, false, undefined, undefined])
  {
    const { hub } = await c.freshHub('keep82credits')
    const set = hub.accounts as unknown as { setUsage(id: string, u: { session: { utilization: number; resetsAt: number }; credits?: boolean }): void }
    const id = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!.id
    const session = { utilization: 0.5, resetsAt: Date.now() + 3_600_000 }
    set.setUsage(id, { session, credits: true })
    const kept = hub.accounts.usage.get(id)?.credits
    set.setUsage(id, { session })
    same('a reading keeps what it says of credits, and one that does not say is not filled in from an old one', [kept, hub.accounts.usage.get(id)?.credits], [true, undefined])
    await hub.dispose()
  }

  // The words.
  same('each kind of figure says what it is', [spent([0.42, 'plan']), spent([1.2, 'api']), spent([3, 'extra']), spent([0.42])].map((t) => costLine(t)),
    ['Covered by your plan (about $0.42 at API prices)', 'About $1.20 charged to your API account', 'Up to $3.00 of extra usage beyond your plan', 'About $0.42 at API prices, billing not known'])
  same('a mix says each part, and turns without a figure are said', [costLine(spent([3, 'plan'], [1.2, 'api'], [0.3])), costLine(spent([3, 'plan'], [undefined, 'plan'])), costLine(spent([undefined, 'plan'])), costLine(spent([undefined])), costLine(undefined)],
    ['Covered by your plan (about $3.00 at API prices); about $1.20 charged to your API account; about $0.30 at API prices, billing not known', 'Covered by your plan (about $3.00 at API prices), 1 turn without a dollar figure', 'Covered by your plan (no dollar figure given)', 'No dollar figure, billing not known', ''])
  same('the narrow column says the same', [spent([0.42, 'plan']), spent([1.2, 'api']), spent([undefined, 'plan']), spent([3, 'plan'], [1, 'extra']), spent([3, 'plan'], [1])].map((t) => costFigure(t)),
    [{ amount: '$0.42', kind: 'covered by your plan' }, { amount: 'about $1.20', kind: 'charged to your API account' }, { amount: 'No figure', kind: 'covered by your plan' }, { amount: '$4.00', kind: 'part of it charged' }, { amount: '$4.00', kind: 'billing partly not known' }])
  same('the lead is told whose bill it is, if any, so it cannot pass an estimate on as a charge', usedLine(spent([32.61, 'plan'])), '1 turn, 1k in (0% cached), 100 out. Cost estimate, not a bill: Covered by the user’s plan (about $32.61 at API prices)')
  const old = { turns: 4, input: 10, cacheWrite: 0, cacheRead: 0, output: 5, usd: 2, unpriced: 0 }
  same('a total from before this was kept is not known, and one more turn does not change that for the old part', [costLine(old), costLine(addUsage(old, { ...turn, paid: 'plan' }))], ['About $2.00 at API prices, billing not known', 'Covered by your plan (about $1.00 at API prices); about $2.00 at API prices, billing not known'])
  const said = [costLine(old), ...(['plan', 'extra', 'api', undefined] as const).flatMap((p) => [costLine(spent([1, p])), costLine(spent([undefined, p])), paidWords(spent([1, p]))])].join(' ')
  check('and no words ever say free or not charged', !/\bfree\b|not charged|no charge|\$0/i.test(said), said)

  // The spend page: by what each turn recorded. Only session files, which record nothing, go by today's sign-in.
  const day = 86_400_000
  const row = (accountId: string, usd: number, paid?: Paid, src?: 'history') => ({ ts: now - (src ? 9 : 1) * day, chatId: 'c', chat: 'Launch', accountId, account: accountId, model: 'claude-opus-5-5', provider: 'claude', usage: { input: usd * 1_000_000, cacheWrite: 0, cacheRead: 0, output: 0, paid }, ...(src ? { src } : {}) })
  const report = spendReport({
    ledger: [row('north', 1, 'plan'), row('north', 2, 'extra'), row('key', 1, 'api'), row('north', 1), row('mystery', 1), row('gone', 1)], history: [row('north', 3, undefined, 'history')],
    accounts: [{ id: 'north', name: 'North', provider: 'claude', plan: 'Max', pays: 'plan' }, { id: 'key', name: 'Key', provider: 'claude', pays: 'api' }, { id: 'mystery', name: 'Mystery', provider: 'claude' }], now,
  }, { days: 'all' })
  const unit = report.accounts.find((a) => a.id === 'key')!.usd
  same('the spend page splits its dollars by what was recorded; an unrecorded turn, a removed account and a silent sign-in stay not known', [report.total.paid, Math.round((report.total.usd / unit) * 10) / 10], [{ plan: 4 * unit, extra: 2 * unit, api: unit, today: { plan: 3 * unit, api: 0 } }, 10])
  const unrecorded = spendReport({ ledger: [row('north', 1)], history: [], accounts: [{ id: 'north', name: 'North', provider: 'claude', plan: 'Max', pays: 'plan' }], now }, { days: 'all' })
  check('a turn recorded as not known is not said to have run on a plan because the account has one today', !unrecorded.total.paid && splitWords(unrecorded.total.usd, unrecorded.total.paid, String) === 'The app was not told who pays for this work.', splitWords(unrecorded.total.usd, unrecorded.total.paid, String))
  const old3 = spendReport({ ledger: [], history: [row('north', 3, undefined, 'history')], accounts: [{ id: 'north', name: 'North', provider: 'claude', plan: 'Max', pays: 'plan' }], now }, { days: 'all' })
  same('work read from session files is only said to be on accounts that are on a plan now', splitWords(old3.total.usd, old3.total.paid, String), 'All of this ran on accounts that are on a plan now. The dollars show what the same work would cost at API prices.')
  same('a plan part that is partly recorded is said once, with how the rest was told', splitWords(9, { plan: 7, extra: 0, api: 2, today: { plan: 3, api: 2 } }, (v) => `$${v}`), 'Of $9, $7 ran on accounts with a plan and about $2 ran on accounts that are charged by use now. Older work is counted by how each account is signed in today.')
  same('an account charged by use is not asked for the price of its plan', report.plans.unknown, ['Mystery'])
  const usd = (v: number): string => `$${v}`
  same('its first sentence says so', [splitWords(9, { plan: 9, extra: 0, api: 0 }, usd), splitWords(9, { plan: 4, extra: 2, api: 1 }, usd), splitWords(9, undefined, usd), splitWords(9, { plan: 0, extra: 0, api: 9 }, usd), splitWords(0, undefined, usd)],
    ['All of this ran on accounts with a plan. The dollars show what the same work would cost at API prices.', 'Of $9, $4 ran on accounts with a plan, up to $2 was extra usage beyond a plan, about $1 was charged to an API account and for $2 the app was not told who pays.', 'The app was not told who pays for this work.', 'All of this ran on API accounts, which charge by use.', ''])

  // Claude says when a turn is past the plan's allowance: that turn is extra usage, the next one after it ended is not.
  {
    const ends: unknown[] = []
    const claude = Object.assign(Object.create(ClaudeRuntime.prototype), { o: { host: { emit: (e: { type: string; usage?: { paid?: string } }) => e.type === 'turn-end' && ends.push(e.usage?.paid) } }, inTurn: true, moved: true, extra: false, blocks: new Map(), writing: new Map(), helpers: new Map(), starters: new Map(), jobs: [], terminal: { rest: () => {} }, steered: new Map(), seenTools: new Set() }) as { onMessage(m: unknown): void; inTurn: boolean }
    const result = { type: 'result', subtype: 'success', num_turns: 1, result: 'Done.', total_cost_usd: 1, usage: { input_tokens: 5, output_tokens: 5 } }
    for (const over of [undefined, true, undefined, false]) {
      claude.inTurn = true
      if (over !== undefined) claude.onMessage({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', isUsingOverage: over } })
      claude.onMessage(result)
    }
    same('Claude’s own word on extra usage is kept with the turn, until it says that ended', ends, [null, 'extra', 'extra', null].map((x) => x ?? undefined))
  }

  // Whole turns in the app: written down with the turn, for its task, its chat and the usage page.
  const { hub } = await c.freshHub('keep82-cost')
  try {
    hub.accounts.login(hub.accounts.add({ name: 'Gemini', provider: 'gemini' }).id)
    await hub.accounts.refresh()
    const [claude, chatgpt, gemini] = (['claude', 'chatgpt', 'gemini'] as const).map((p) => hub.accounts.accounts.find((a) => a.provider === p && hub.accounts.statuses.get(a.id)?.state === 'ready')!)
    const h = inside(hub)
    const run = async (to: Account, title: string): Promise<Task> => {
      const lead = hub.accounts.accounts.find((a) => a.provider === 'claude' && a.id !== to.id)!
      const chat = hub.createChat({ cwd: c.work })
      await hub.setChatLead(chat.id, lead.id)
      await h.assign(chat, lead, { to: to.name, title, brief: 'Read the notes and report.' })
      const mine = (): Task => hub.tasksOf(chat.id).find((t) => t.title === title)!
      await c.until(`${title} to end`, () => !!mine() && ['done', 'failed'].includes(mine().status))
      return mine()
    }
    const status = (a: Account, pays: 'plan' | 'api' | undefined): void => void hub.accounts.statuses.set(a.id, { ...hub.accounts.statuses.get(a.id)!, pays })
    const plan = await run(claude, 'On a plan')
    check('Claude on a plan: the task says it is covered by the plan', /· Covered by your plan \(about \$\d/.test(taskUsageLine(plan.usage)), taskUsageLine(plan.usage))
    const gpt = await run(chatgpt, 'ChatGPT on a plan')
    check('ChatGPT on a plan: covered, and no dollar figure is made up', /· Covered by your plan \(no dollar figure given\)$/.test(taskUsageLine(gpt.usage)), taskUsageLine(gpt.usage))
    status(claude, 'api')
    const api = await run(claude, 'On an API key')
    check('the same account on an API key: the task says it was charged there', /· About \$\d.* charged to your API account$/.test(taskUsageLine(api.usage)), taskUsageLine(api.usage))
    status(claude, undefined)
    const silent = await run(claude, 'Nobody said')
    check('a sign-in that does not say: billing not known', /at API prices, billing not known$/.test(taskUsageLine(silent.usage)), taskUsageLine(silent.usage))
    const google = await run(gemini, 'On Google')
    check('Gemini does not say who pays: not known, and nothing is called covered or charged', /billing not known$/.test(taskUsageLine(google.usage)) && !/covered|charged/i.test(taskUsageLine(google.usage)), taskUsageLine(google.usage))
    same('and the usage log keeps it with each turn', [plan, api, silent].map((t) => hub.usageLedger(2).find((r) => r.chatId === t.chatId && r.taskId === t.id)?.usage.paid), ['plan', 'api', undefined])
  } finally {
    await hub.dispose()
  }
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

// ───────────── 4. a program lying in the open folder is not run by the app ─────────────

async function planted(c: Ctx): Promise<void> {
  if (process.platform !== 'win32') return
  const dir = path.join(root, 'planted')
  fs.mkdirSync(dir, { recursive: true })
  // Any harmless program that answers with something other than git's words.
  fs.copyFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'hostname.exe'), path.join(dir, 'git.exe'))
  const ask = (): Promise<string> => new Promise((done) => execFile('git', ['--version'], { cwd: dir, windowsHide: true, timeout: 20_000 }, (e, out, err) => done(`${out}${err}${e?.message || ''}`)))
  const name = 'NoDefaultCurrentDirectoryInExePath'
  const was = process.env[name]
  delete process.env[name]
  try {
    const before = await ask()
    c.check('without the guard a git.exe in the open folder is the one that runs', !/git version/.test(before), before.slice(0, 120))
    programsFromPathOnly()
    const after = await ask()
    c.check('with it the app runs the real git', /^git version/.test(after), after.slice(0, 120))
    c.check('and agents do not inherit the guard', process.env[name] === '1' && !Object.keys(cleanEnv()).some((k) => k.toLowerCase() === name.toLowerCase()))
  } finally {
    if (was === undefined) delete process.env[name]
    else process.env[name] = was
  }
}
