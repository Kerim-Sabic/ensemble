// Accounts stay signed in (9.7): the end of a sign-in is known and said in time, renewing it never costs the one that
// works, and when one does end, its work goes to somebody else or waits and then goes on by itself.
// A stand-in program answers for Claude Code. No real sign-in, account, address or name.
import fs from 'node:fs'
import path from 'node:path'
import { AccountManager } from '../../src/main/accounts'
import type { AgentSession } from '../../src/main/session'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import { codexLoginStatus } from '../../src/main/providers/codex'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import { byDay, ENDS_EARLY_MS, endOf, endWords, NOTICE_MS, signInNews } from '../../src/shared/signin'
import type { Account, Chat, HubEvent, Item, LoginProgress, Task } from '../../src/shared/types'
import { taskLabel } from '../../src/renderer/src/components/ultra/activity'
import type { Ctx } from './ctx'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const DAY = 86_400_000
/** What Claude Code 2.1.318 and later says when a sign-in is over, word for word. */
export const TIME_LIMIT = 'Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs'

/** Waits for something, and says whether it came. */
export async function soon(c: Ctx, test: () => boolean, ms = 4000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await c.pause(15)) if (test()) return true
  return test()
}

/** One part that breaks does not hide what the others say. */
export async function part(c: Ctx, name: string, run: () => Promise<void> | void): Promise<void> {
  try {
    await run()
  } catch (e) {
    c.check(`${name}: ran to its end`, false, (e as Error).stack?.split('\n').slice(0, 3).join(' | '))
  }
}

// ───── what the person hears, and when ─────

function news(c: Ctx): void {
  const { check, same } = c
  const now = Date.parse('2027-02-01T12:00:00Z')
  const account = (id: string, enabled = true) => ({ id, enabled })
  const ready = (id: string, endsAt?: number | null) => ({ accountId: id, state: 'ready' as const, checkedAt: now, endsAt })
  const at = (days: number): number => now + days * DAY
  const kinds = (statuses: Any, seen?: Record<string, number>, when = now, team = ['a', 'b', 'c'].map((x) => account(x))): string[] => signInNews(team, statuses, seen, when).map((n) => `${n.id}:${n.kind}`)

  same('end date: read, and anything else is no date', [endOf('2027-03-01T10:00:00.000Z'), endOf(null), endOf(undefined), endOf(''), endOf('soon'), endOf('2027-99-99T10:00:00Z'), endOf(1_900_000_000)], [Date.parse('2027-03-01T10:00:00Z'), null, null, null, null, null, null])
  const end = now + ENDS_EARLY_MS + NOTICE_MS
  same('notice: not a moment before ten days ahead of the earlier date, and from then on', [kinds({ a: ready('a', end + 1) }), kinds({ a: ready('a', end) }), kinds({ a: ready('a', at(2)) })], [[], ['a:ends'], ['a:ends']])
  same('notice: none without a date that can be read', kinds({ a: ready('a', null), b: ready('b') }), [])
  same('notice: "Later" holds for that date, and a new date is news again', [kinds({ a: ready('a', at(5)) }, { a: at(5) }), kinds({ a: ready('a', at(6)) }, { a: at(5) })], [[], ['a:ends']])
  same('notice: gone once the sign-in is renewed', kinds({ a: ready('a', at(90)) }), [])
  same('notice: one list, what ended first and then by date', kinds({ a: ready('a', at(9)), b: ready('b', at(4)), c: { accountId: 'c', state: 'signed-out', endedAt: now, checkedAt: now } }), ['c:ended', 'b:ends', 'a:ends'])
  same('notice: nothing for an account signed out by hand or switched off', kinds({ a: { accountId: 'a', state: 'signed-out', checkedAt: now }, b: ready('b', at(1)) }, undefined, now, [account('a'), account('b', false)]), [])
  const words = [endWords(at(30), now), endWords(at(2), now), endWords(at(-1), now)]
  check('words: both dates, then any day now, then past', /between .+ and .+\./.test(words[0]) && /any day now, by /.test(words[1]) && /planned to end/.test(words[2]) && byDay(at(2), now) === 'any day now', words.join(' | '))
  check('words: Claude sets the date, and nothing is promised', words.every((w) => /^Claude /.test(w) && !/never|always/i.test(w)))
}

// ───── the account itself, with a stand-in for its program ─────

const STAND_IN = `const fs = require('fs'), path = require('path')
const who = path.basename(process.env.CLAUDE_CONFIG_DIR || 'none'), file = path.join(__dirname, who + '.json')
const s = JSON.parse(fs.readFileSync(file, 'utf8')), said = process.argv.slice(2).join(' ')
fs.appendFileSync(path.join(__dirname, 'calls.txt'), who + ' ' + said + '\\n')
if (said.startsWith('status')) { console.log(s.garbled ? 'Something else entirely' : JSON.stringify(s.status)); process.exit(s.garbled || s.status.loggedIn ? 0 : 1) }
else if (said === 'logout') { s.status = { loggedIn: false, authMethod: 'none' }; fs.writeFileSync(file, JSON.stringify(s)) }
else if (said === 'login') {
  console.log('Opening the browser: https://example.com/sign-in')
  if (s.login === 'hang') setInterval(() => {}, 1000)
  else if (s.login === 'fail') { console.error('The sign-in was turned down'); process.exitCode = 1 }
  else { s.status = s.next; s.garbled = false; fs.writeFileSync(file, JSON.stringify(s)) }
}
`

async function accounts(c: Ctx): Promise<void> {
  const { check, same } = c
  const here = process.cwd()
  const asNode = process.env.ELECTRON_RUN_AS_NODE
  const dir = path.join(c.work, 'signin97-standin')
  const open: AccountManager[] = []
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}')
  fs.writeFileSync(path.join(dir, 'auth.js'), STAND_IN)
  fs.writeFileSync(path.join(dir, 'login.js'), `console.log(require('fs').readFileSync(require('path').join(__dirname, 'chatgpt.txt'), 'utf8'))\n`)
  const status = (days: number | null | undefined, email = 'ada@example.com'): Any => ({ loggedIn: true, authMethod: 'claude.ai', email, subscriptionType: 'max', ...(days === undefined ? {} : { loginExpiresAt: days === null ? null : new Date(Date.now() + days * DAY).toISOString() }) })
  const set = (name: string, s: Any): void => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(s))
  const calls = (name: string, what: string): number => (fs.existsSync(path.join(dir, 'calls.txt')) ? fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8') : '').split('\n').filter((l) => l.startsWith(`${name} ${what}`)).length
  const make = (name: string, first: Any) => {
    if (first) set(name, first)
    const data = path.join(dir, `data-${name}`)
    fs.mkdirSync(data, { recursive: true })
    const account: Account = { id: `acc-${name}`, provider: 'claude', name: 'Ada', role: '', accent: 'blue', configDir: path.join(dir, name), enabled: true, createdAt: 1 } as unknown as Account
    fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify([account]))
    const told: LoginProgress[] = []
    const probe = async (): Promise<Any> => ({ models: [], commands: [], usage: null })
    const m = new (AccountManager as Any)({ dataDir: data, claudePath: () => process.execPath, emit: (e: HubEvent) => { if (e.type === 'login') told.push(e.progress) } }, undefined, undefined, probe) as AccountManager
    open.push(m)
    const id = account.id
    return { m, id, data, told, s: () => m.statuses.get(id), look: (words?: string): Promise<boolean> => (m as Any).lookAgain(id, words), last: () => told.at(-1)?.state, news: () => signInNews(m.accounts, Object.fromEntries(m.statuses), undefined, Date.now()).map((n) => n.kind) }
  }
  try {
    process.env.ELECTRON_RUN_AS_NODE = '1'
    process.chdir(dir)

    await Promise.all([
      part(c, 'end date', async () => {
        const said = new Date(Date.now() + 40 * DAY).toISOString()
        const known = make('known', { status: { ...status(0), loginExpiresAt: said } })
        const others = [make('missing', { status: status(undefined) }), make('nulled', { status: status(null) }), make('odd', { status: { ...status(0), loginExpiresAt: 'next spring' } }), make('past', { status: status(-2) }), make('key', { status: { ...status(3), authMethod: 'api_key' } })]
        await Promise.all([known, ...others].map((x) => x.m.refresh(x.id)))
        same('end date: kept on the account, to the moment', known.s()?.endsAt, Date.parse(said))
        same('end date: missing, empty, unreadable, past, or another kind of sign-in: still signed in', others.map((x) => x.s()?.state), Array(5).fill('ready'))
        same('end date: nothing is made up where there is none', [others[0], others[1], others[2], others[4]].map((x) => x.s()?.endsAt), [undefined, null, null, undefined])
        same('end date: only the past one is news', others.map((x) => x.news().join()), ['', '', '', 'ends', ''])
      }),

      part(c, 'renewal cancelled or failed', async () => {
        const five = status(5)
        const a = make('cancel', { status: five, login: 'hang' })
        await a.m.refresh(a.id)
        const before = { ...a.s(), checkedAt: 0 }
        a.m.login(a.id)
        await soon(c, () => a.last() === 'waiting')
        same('renewal: while it waits, the account goes on working', a.s()?.state, 'ready')
        a.m.cancelLogin(a.id)
        await a.m.refresh(a.id)
        same('cancelled renewal: the account is exactly as it was', { ...a.s(), checkedAt: 0 }, before)
        same('cancelled renewal: said as that, and nobody was signed out for it', [a.last(), calls('cancel', 'logout'), a.news()], ['cancelled', 0, ['ends']])
        set('cancel', { status: five, login: 'fail' })
        a.m.login(a.id)
        await soon(c, () => a.last() === 'failed' || a.last() === 'success')
        check('failed renewal: not called a success, and it says the old one still works', a.last() === 'failed' && /still works/.test(a.told.at(-1)?.message || ''), JSON.stringify(a.told.at(-1)))
        same('failed renewal: still signed in', [a.s()?.state, a.s()?.email], ['ready', 'ada@example.com'])
      }),

      part(c, 'renewal', async () => {
        const a = make('renew', { status: status(5), next: status(60) })
        await a.m.refresh(a.id)
        same('renewal: the notice is there before', a.news(), ['ends'])
        a.m.login(a.id)
        await soon(c, () => a.last() === 'success')
        check('renewal: the new date is there and the notice is gone', (a.s()?.endsAt || 0) > Date.now() + 50 * DAY && !a.news().length, JSON.stringify(a.s()))
        same('renewal: the same address is not remarked on', [a.last(), (a.told.at(-1) as Any)?.other], ['success', undefined])
        set('renew', { status: status(5), next: status(60, 'grace@example.com') })
        a.m.login(a.id)
        await soon(c, () => a.told.filter((t) => t.state === 'success').length > 1)
        same('another address: said plainly, both of them', (a.told.at(-1) as Any)?.other, { was: 'ada@example.com', now: 'grace@example.com' })
      }),

      part(c, 'a refused reply', async () => {
        const a = make('refused', { status: status(40) })
        await a.m.refresh(a.id)
        const asked = calls('refused', 'status')
        same('refused: Claude Code still says signed in, so the words alone change nothing', [await Promise.all([a.look(TIME_LIMIT), a.look(TIME_LIMIT)]), a.s()?.state], [[false, false], 'ready'])
        same('refused: two replies refused together ask once', calls('refused', 'status') - asked, 1)
        set('refused', { status: status(40), garbled: true })
        same('refused: an answer that cannot be read changes nothing', [await a.look(TIME_LIMIT), a.s()?.state], [false, 'ready'])
        await a.m.refresh(a.id)
        same('refused: nor does it in the usual check', a.s()?.state, 'ready')
        set('refused', { status: { loggedIn: false, authMethod: 'none' }, next: status(50) })
        same('refused: signed out by its own program\'s answer', [await a.look('Not logged in'), a.s()?.state, a.news()], [true, 'signed-out', ['ended']])
        const file = path.join(a.data, 'sign-ins.json')
        same('what is kept about it: the address and dates, nothing else', Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))[a.id]).filter((k) => !['email', 'endsAt', 'endedAt', 'refused'].includes(k)), [])
        const at = a.s()?.endedAt
        await a.m.refresh(a.id)
        same('refused: later checks do not make it news again', a.s()?.endedAt, at)
        a.m.login(a.id)
        await soon(c, () => a.last() === 'success')
        same('signed in again: back, and nothing left to say', [a.s()?.state, a.news()], ['ready', []])
      }),

      part(c, 'refused though the program still calls it signed in', async () => {
        const a = make('days', { status: status(2) })
        await a.m.refresh(a.id)
        same('the last three days: words that do not name the time limit change nothing', [await a.look('Failed to authenticate'), a.s()?.state], [false, 'ready'])
        same('the last three days: the time limit does', [await a.look(TIME_LIMIT), a.s()?.state], [true, 'signed-out'])
        await a.m.refresh(a.id)
        same('and it does not flip back at the next check', a.s()?.state, 'signed-out')
        set('days', { status: status(2), next: status(30) })
        a.m.login(a.id)
        await soon(c, () => a.last() === 'success')
        same('until it is signed in again', a.s()?.state, 'ready')
        const b = make('over', { status: status(-1) })
        await b.m.refresh(b.id)
        same('past its date, any refusal of the sign-in counts', [b.s()?.state, await b.look('Failed to authenticate'), b.s()?.state], ['ready', true, 'signed-out'])
      }),

      part(c, 'ended while the app was closed, and signed out by hand', async () => {
        const a = make('closed', { status: status(1) })
        await a.m.refresh(a.id)
        a.m.dispose()
        const again = make('closed', { status: { loggedIn: false, authMethod: 'none' } })
        await again.m.refresh(again.id)
        same('ended while the app was closed: it is told at the next start', [again.s()?.state, again.news()], ['signed-out', ['ended']])
        const h = make('byhand', { status: status(40) })
        await h.m.refresh(h.id)
        await h.m.logout(h.id)
        same('signed out by hand: nothing to tell', [h.s()?.state, h.news()], ['signed-out', []])
        h.m.dispose()
        const next = make('byhand', null)
        await next.m.refresh(next.id)
        same('nor at the next start', [next.s()?.state, next.news()], ['signed-out', []])
      }),

      part(c, 'ChatGPT', async () => {
        const said = async (text: string): Promise<Any> => { fs.writeFileSync(path.join(dir, 'chatgpt.txt'), text); return codexLoginStatus(process.execPath, path.join(dir, 'chatgpt')) }
        same('ChatGPT: signed in, signed out, and an answer that says neither', [await said('Logged in using ChatGPT'), await said('Not logged in'), await said('error: could not read the settings')], [{ signedIn: true, method: 'ChatGPT' }, { signedIn: false }, { signedIn: false, unread: true }])
      }),
    ])
  } finally {
    for (const m of open) m.dispose()
    process.chdir(here)
    if (asNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE
    else process.env.ELECTRON_RUN_AS_NODE = asNode
  }
}

// ───── the words of a refused reply ─────

function refusals(c: Ctx): void {
  const why = (text: string, is_error = true): string => {
    const events: RuntimeEvent[] = []
    const proto = ClaudeRuntime.prototype as unknown as { start(): void }
    const start = proto.start
    let rt: Any
    try {
      proto.start = () => {}
      rt = new ClaudeRuntime({ permission: 'auto', tools: [], host: { emit: (e: RuntimeEvent) => events.push(e) } } as unknown as RuntimeOptions)
    } finally {
      proto.start = start
    }
    rt.q = { interrupt: async () => {}, close: () => {} }
    rt.input = { push: () => {}, close: () => {} }
    rt.send({ text: 'Go on', origin: { kind: 'human' } })
    rt.onMessage({ type: 'system', subtype: 'init', session_id: 's1', model: 'claude-opus-5-6' })
    rt.onMessage({ type: 'result', subtype: 'success', is_error, result: text, duration_ms: 1, usage: {}, modelUsage: {} })
    rt.dispose()
    const end = events.find((e) => e.type === 'turn-end') as Extract<RuntimeEvent, { type: 'turn-end' }> | undefined
    return `${end?.status}${end?.reason ? ` ${end.reason}` : ''}`
  }
  c.same('the time limit, word for word, is about the sign-in', why(TIME_LIMIT), 'error auth')
  const known = ['Login expired · Please run /login', 'Login expired · Sign in again to continue', 'Login reached its time limit · Please run /login', 'Login reached its time limit', 'Login expired', 'Failed to authenticate: OAuth session expired and could not be refreshed', 'Not logged in · Please run /login']
  c.same('and so is every other wording it has', known.filter((t) => why(t) !== 'error auth'), [])
  c.same('other failures are not', [why('socket hang up'), why("You've hit your usage limit · resets 5pm")], ['error other', 'error limit'])
  c.same('and an answer that only talks about it is an answer', why('The page says "Login expired": the cookie is gone.', false), 'done')
}

// ───── the work of an account that is out ─────

/** An agent's own program: it does what the check says, when it says so. */
export class Work implements AgentRuntime {
  static all: Work[] = []
  readonly host: RuntimeHost
  read: string[] = []
  open = false
  gone = false
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    Work.all.push(this)
  }
  private say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: TurnInput): void { this.open = true; this.read.push(i.text); this.say({ type: 'session', sessionId: `talk-${this.s.account.id}`, model: 'claude-opus-5-6' }) }
  steer(): boolean { return false }
  finish(text = 'Outcome: done\nFinished.'): void { this.open = false; this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  refuse(extra: Any = {}): void { this.open = false; this.say({ type: 'turn-end', status: 'error', reason: 'auth', error: TIME_LIMIT, resultText: '', durationMs: 1, ...extra }) }
  async interrupt(): Promise<void> { this.open = false; this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true; this.open = false }
}

export async function work(c: Ctx, name: string, handover: boolean, run: (t: Awaited<ReturnType<typeof bench>>) => Promise<void>): Promise<void> {
  const t = await bench(c, name, handover)
  try {
    await part(c, name, () => run(t))
  } finally {
    await t.hub.dispose()
  }
}

async function bench(c: Ctx, name: string, handover: boolean) {
  const { hub } = await c.freshHub(`signin97-${name.replace(/\W+/g, '-')}`)
  const h = hub as Any
  hub.buildRuntime = (s: AgentSession) => new Work(s)
  h.updateSettings({ handover })
  const manager = h.accounts as Any
  /** Accounts that really are out, by their own program's answer. */
  const out = new Set<string>()
  const looks: string[] = []
  let hold: Promise<void> | null = null
  manager.lookAgain = async (id: string): Promise<boolean> => {
    const base = manager.baseId(id)
    looks.push(base)
    await hold
    if (out.has(base)) manager.setOut(base)
    return manager.signedOut(base)
  }
  const chat: Chat = hub.createChat({ cwd: c.work, title: 'Northwind' })
  const lead = h.lead(chat) as Account
  const claude = hub.accounts.accounts.filter((a) => a.provider === 'claude' && a.enabled && a.id !== lead.id)
  const s = (a: Account): AgentSession => h.session(chat, a)
  const runs = (a: Account): Work[] => Work.all.filter((w) => w.s === s(a))
  const now = (a: Account): Work | undefined => runs(a).findLast((w) => w.open && !w.gone)
  const all = (): Item[] => hub.accounts.accounts.flatMap((a) => (h.sessions.get(`${chat.id}:${a.id}`)?.items || []) as Item[])
  return {
    hub, h, chat, lead, claude, s, now, out, looks,
    holdLook: (p: Promise<void> | null): void => { hold = p },
    signIn: (a: Account): void => { out.delete(a.id); manager.setStatus({ accountId: a.id, state: 'ready', checkedAt: Date.now() }) },
    only: (...keep: Account[]): void => { for (const a of hub.accounts.accounts) if (!keep.some((k) => k.id === a.id)) hub.updateAccount(a.id, { enabled: false }) },
    give: (to: Account, title: string): Task => { h.assign(chat, lead, { to: to.name, title, brief: `${title}, all of it.`, worktree: false }); return hub.tasksOf(chat.id).at(-1)! },
    say: (text: string): void => { hub.send({ chatId: chat.id, to: lead.id, text }) },
    /** How often these words reached somebody. */
    heard: (words: string, a?: Account): number => Work.all.filter((w) => w.s.chat === chat && (!a || w.s === s(a))).flatMap((w) => w.read).filter((t) => t.includes(words)).length,
    notices: (words: RegExp): string[] => all().flatMap((i) => (i.kind === 'notice' && words.test(i.text) ? [i.text] : [])),
  }
}

async function hubWork(c: Ctx): Promise<void> {
  const { check, same } = c
  await Promise.all([
    work(c, 'a task moves', true, async (t) => {
      const one = t.claude[0]
      const task = t.give(one, 'Add up the invoices')
      const second = t.give(one, 'Sort the receipts')
      await soon(c, () => !!t.now(one))
      t.out.add(one.id)
      t.now(one)?.refuse()
      await soon(c, () => task.to !== one.id && second.to !== one.id)
      check('out: its task goes to somebody signed in, once', task.to !== one.id && task.moves === 1 && t.hub.accounts.isReady(task.to), `${task.status} ${task.to} ${task.moves}`)
      check('out: what was lined up behind it goes too', second.to !== one.id && second.moves === 1, `${second.status} ${second.to} ${second.moves}`)
      const other = t.hub.accounts.get(task.to)!
      await soon(c, () => !!t.now(other))
      same('out: the new owner is given it once, the old one no second time', [t.heard('Add up the invoices, all of it', other), t.heard('Add up the invoices, all of it', one)], [1, 1])
      same('out: the account was looked at once', t.looks, [one.id])
      same('out: one line says who picked it up', t.notices(/is signed out, so .* picked up "Add up the invoices"/).length, 1)
      const third = t.give(one, 'Write the summary')
      await soon(c, () => third.to !== one.id)
      check('out: new work given to it by name does not start there', third.to !== one.id && t.heard('Write the summary, all of it', one) === 0, `${third.status} ${third.to}`)
    }),

    work(c, 'words alone', true, async (t) => {
      const one = t.claude[0]
      const task = t.give(one, 'Add up the invoices')
      await soon(c, () => !!t.now(one))
      t.now(one)?.refuse()
      await soon(c, () => task.status === 'failed')
      same('not confirmed: the account stays, and the task does not move', [t.hub.accounts.statuses.get(one.id)?.state, task.to, task.status, t.looks.length], ['ready', one.id, 'failed', 1])
      check('not confirmed: said as it is', /could not be confirmed as signed out/.test(task.result || ''), task.result)
    }),

    work(c, 'delivery uncertain', true, async (t) => {
      const one = t.claude[0]
      const task = t.give(one, 'Send the letters')
      await soon(c, () => !!t.now(one))
      t.out.add(one.id)
      t.now(one)?.refuse({ noReplay: true })
      await soon(c, () => task.status === 'failed')
      same('a reply that may have done something is not repeated by anybody', [task.status, task.to, t.heard('Send the letters, all of it')], ['failed', one.id, 1])
    }),

    work(c, 'nobody else', true, async (t) => {
      const one = t.claude[0]
      t.only(t.lead, one)
      const task = t.give(one, 'Add up the invoices')
      await soon(c, () => !!t.now(one))
      t.out.add(one.id)
      t.now(one)?.refuse()
      await soon(c, () => task.status === 'queued')
      same('nobody else: the task waits for the sign-in', [task.status, task.to, (task as Any).signIn], ['queued', one.id, one.id])
      same('nobody else: the task says what it waits for', taskLabel(task), 'Waiting for a sign-in')
      for (let i = 0; i < 3; i++) t.h.goOnSignedIn?.()
      await c.pause(60)
      same('nobody else: looked at again and again, it says so once and starts nothing', [t.notices(/so "Add up the invoices" waits/).length, t.heard('Add up the invoices, all of it')], [1, 1])
      t.signIn(one)
      await soon(c, () => task.status === 'running' && !!t.now(one))
      same('signed in again: the task goes on by itself, once', [task.status, t.heard('Add up the invoices, all of it')], ['running', 2])
      t.now(one)?.finish()
      await soon(c, () => task.status === 'done')
      same('and is finished', [task.status, (task as Any).signIn], ['done', undefined])
    }),

    work(c, 'the lead, with handover', true, async (t) => {
      t.say('Go on with the Northwind report')
      await soon(c, () => !!t.now(t.lead))
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.h.lead(t.chat)?.id !== t.lead.id)
      const next = t.h.lead(t.chat) as Account
      await soon(c, () => t.heard('Go on with the Northwind report', next) > 0)
      check('the lead is out: somebody signed in leads', next.id !== t.lead.id && t.hub.accounts.isReady(next.id) && t.chat.cover?.why === ('signed-out' as Any), JSON.stringify(t.chat.cover))
      same('and is given the message once', [t.heard('Go on with the Northwind report', next), t.heard('Go on with the Northwind report', t.lead)], [1, 1])
      same('looked at once', t.looks.length, 1)
    }),

    work(c, 'the lead, without handover', false, async (t) => {
      t.say('Go on with the Northwind report')
      await soon(c, () => !!t.now(t.lead))
      t.say('And add the second quarter')
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.hub.accounts.statuses.get(t.lead.id)?.state === 'signed-out' && !t.s(t.lead).busy)
      await c.pause(80)
      same('handover off: nobody else takes it, and nothing more is tried on it', [t.h.lead(t.chat)?.id, t.heard('Northwind report'), t.heard('second quarter')], [t.lead.id, 1, 0])
      t.signIn(t.lead)
      await soon(c, () => !!t.now(t.lead))
      same('signed in again: the message that was refused goes first', [t.heard('Northwind report'), t.heard('second quarter')], [2, 0])
      t.now(t.lead)?.finish('Here is the report.')
      await soon(c, () => t.heard('second quarter') === 1)
      t.now(t.lead)?.finish('Added.')
      await c.pause(60)
      same('then what was written after it, each once', [t.heard('Northwind report'), t.heard('second quarter')], [2, 1])
    }),

    work(c, 'the person switches the lead, as offered', false, async (t) => {
      const next = t.claude[0]
      t.say('Send the Northwind letters')
      await soon(c, () => !!t.now(t.lead))
      t.say('And file the receipts')
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.hub.accounts.signedOut(t.lead.id) && !t.s(t.lead).busy)
      await t.hub.setChatLead(t.chat.id, next.id, true)
      await soon(c, () => !!t.now(next))
      same('switched: the new lead has the first message, once', [t.heard('Send the Northwind letters', next), t.heard('And file the receipts', next)], [1, 0])
      t.now(next)?.finish('The letters are sent.')
      await soon(c, () => t.heard('And file the receipts', next) === 1)
      t.now(next)?.finish('Filed.')
      same('switched: both are in its part of the chat, and nothing waits at the old one', [t.s(next).items.flatMap((i) => (i.kind === 'user' ? [i.text] : [])), t.s(t.lead).state.queued], [['Send the Northwind letters', 'And file the receipts'], 0])
      t.signIn(t.lead)
      await c.pause(120)
      same('the old one signed in again: neither is done a second time', [t.heard('Send the Northwind letters', t.lead), t.heard('And file the receipts', t.lead), t.s(t.lead).busy], [1, 0, false])
    }),

    work(c, 'nobody could take over, then the person picks a lead', true, async (t) => {
      const next = t.claude[0]
      t.only(t.lead)
      t.say('Send the Northwind letters')
      await soon(c, () => !!t.now(t.lead))
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.notices(/nobody else can take over/).length > 0)
      t.hub.updateAccount(next.id, { enabled: true })
      // A question to the old lead and a loop's run are its own: they do not move with the lead.
      const ends: string[] = []
      const own = (kind: 'ask' | 'auto', text: string, more: Any = {}): void => t.s(t.lead).enqueue({ kind, text, origin: { kind: 'human' }, itemIds: [], onDone: (ev: Any) => ends.push(ev.status), ...more })
      own('ask', 'Which folder was it?')
      own('auto', 'Look at the mail', { auto: { of: 'loop', ref: 'none' } })
      await t.hub.setChatLead(t.chat.id, next.id, false)
      await soon(c, () => !!t.now(next))
      same('picked by hand: the waiting message goes with the lead', [t.heard('Send the Northwind letters', next), t.notices(/Passed on what was waiting for .*: 1 message or report\./).length], [1, 1])
      same('what was meant for the old one stays with it', [t.heard('Which folder was it?', next), t.heard('Look at the mail', next), t.s(t.lead).state.queued, ends], [0, 0, 2, []])
      t.signIn(t.lead)
      await soon(c, () => !!t.now(t.lead))
      same('and goes on there after the sign-in, without the message', [t.heard('Which folder was it?', t.lead), t.heard('Send the Northwind letters', t.lead)], [1, 1])
    }),

    work(c, 'another usual lead in Settings', false, async (t) => {
      const next = t.claude[0]
      t.say('Send the Northwind letters')
      await soon(c, () => !!t.now(t.lead))
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.hub.accounts.signedOut(t.lead.id) && !t.s(t.lead).busy)
      t.h.updateSettings({ leadId: next.id })
      await soon(c, () => !!t.now(next))
      t.signIn(t.lead)
      await c.pause(120)
      same('usual lead changed: the waiting message is done once, by the new one', [t.h.lead(t.chat)?.id, t.heard('Send the Northwind letters', next), t.heard('Send the Northwind letters', t.lead)], [next.id, 1, 1])
    }),

    work(c, 'the lead is switched off while signed out', false, async (t) => {
      const next = t.claude[0]
      t.only(t.lead, next)
      t.say('Send the Northwind letters')
      await soon(c, () => !!t.now(t.lead))
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.hub.accounts.signedOut(t.lead.id) && !t.s(t.lead).busy)
      t.hub.updateAccount(t.lead.id, { enabled: false })
      await soon(c, () => !!t.now(next))
      same('switched off: whoever leads now gets the waiting message', [t.h.lead(t.chat)?.id, t.heard('Send the Northwind letters', next)], [next.id, 1])
      same('and is told that the old lead is signed out, not out of allowance', [t.heard('led it until now and is signed out', next), t.heard('run out of usage allowance', next)], [1, 0])
      t.signIn(t.lead)
      await c.pause(120)
      same('signed in again: the one that is off does nothing', t.heard('Send the Northwind letters', t.lead), 1)
    }),

    work(c, 'the lead is removed while signed out', false, async (t) => {
      const next = t.claude[0]
      t.only(t.lead, next)
      t.say('Send the Northwind letters')
      await soon(c, () => !!t.now(t.lead))
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.hub.accounts.signedOut(t.lead.id) && !t.s(t.lead).busy)
      await t.hub.removeAccount(t.lead.id)
      await soon(c, () => !!t.now(next))
      same('removed: whoever leads now gets the waiting message, and it is in the chat', [t.h.lead(t.chat)?.id, t.heard('Send the Northwind letters', next), t.s(next).items.some((i) => i.kind === 'user' && i.text === 'Send the Northwind letters')], [next.id, 1, true])
    }),

    work(c, 'a goal that waited, after a restart', true, async (t) => {
      const goal = (waiting: string): Any => ({ id: `g-${waiting}`, text: 'Finish the report', status: 'paused', waiting, note: 'The goal carries on by itself after that.', round: 1, maxRounds: 5, createdAt: 1 })
      const said = ['sign-in', 'allowance'].map((waiting) => {
        t.chat.goal = goal(waiting)
        t.h.auto.dispose()
        t.h.auto.start()
        return [t.chat.goal?.status, t.chat.goal?.waiting, /by itself/.test(t.chat.goal?.note || ''), /Resume to carry on/.test(t.chat.goal?.note || '')]
      })
      same('a goal that waited when the app closed says that it wants Resume', said, [['paused', null, false, true], ['paused', null, false, true]])
      t.chat.goal = undefined
    }),

    work(c, 'a new sign-in while signed in', true, async (t) => {
      const [one, two] = t.claude
      const login = (a: Account, more: Any = {}): void => { for (const state of ['starting', 'success']) t.h.accounts.host.emit({ type: 'login', progress: { accountId: a.id, state, ...(state === 'success' ? more : {}) } }) }
      const programs = (a: Account): Work[] => Work.all.filter((w) => w.s === t.s(a))
      const round = async (title: string): Promise<void> => {
        const task = t.give(one, title)
        await soon(c, () => !!t.now(one))
        t.now(one)?.finish()
        await soon(c, () => task.status === 'done' && !t.s(one).busy)
      }
      await round('Add up the invoices')
      const other = t.give(two, 'Sort the receipts')
      await soon(c, () => !!t.now(two))
      login(one)
      same('renewed: its resting program is closed, nobody else is touched', [programs(one).map((w) => w.gone), programs(two).map((w) => w.gone)], [[true], [false]])

      const task = t.give(one, 'Write the summary')
      await soon(c, () => !!t.now(one))
      login(one)
      same('renewed in the middle of a reply: the reply goes on', [programs(one).map((w) => w.gone), task.status], [[true, false], 'running'])
      t.now(one)?.finish()
      await soon(c, () => task.status === 'done' && !t.s(one).busy)
      same('and is given once, by the program that began it', [task.status, t.heard('Write the summary, all of it')], ['done', 1])
      await round('Check the summary')
      same('what comes next starts with the new sign-in', programs(one).map((w) => w.gone), [true, true, false])

      // The reply leaves a command running, started before the renewal.
      const left = t.give(one, 'Serve the summary')
      await soon(c, () => !!t.now(one))
      const jobs = (list: Any[]): void => programs(one).at(-1)!.host.emit({ type: 'background', helpers: [], jobs: list } as Any)
      jobs([{ id: 'j1', kind: 'command' }])
      login(one)
      t.now(one)?.finish()
      await soon(c, () => !t.s(one).busy)
      same('renewed while a reply is written: a command it leaves running is not cut off', [programs(one).at(-1)?.gone, t.s(one).busy], [false, false])
      const before = programs(one).length
      jobs([])
      await soon(c, () => left.status === 'done' || !!t.now(one), 300)
      await round('Check it once more')
      await round('And again')
      same('once that has ended, the next reply is the last with the old sign-in', programs(one).length, before + 1)

      const waits = t.hub.waits
      t.hub.waits = (s: AgentSession): boolean => s === t.s(one) || waits.call(t.hub, s)
      login(one)
      same('renewed while something it started still runs: that is not cut off', programs(one).at(-1)?.gone, false)
      login(one, { other: { was: 'a@example.com', now: 'b@example.com' } })
      same('signed in as somebody else: closed all the same', programs(one).at(-1)?.gone, true)
      t.hub.waits = waits

      // Coming back from signed out starts the waiting work by itself. The end of that same sign-in must not count against it.
      t.now(two)?.finish()
      await soon(c, () => other.status === 'done')
      t.only(t.lead, one)
      const held = t.give(one, 'Send the summary')
      await soon(c, () => !!t.now(one))
      t.out.add(one.id)
      t.now(one)?.refuse()
      await soon(c, () => held.status === 'queued')
      t.h.accounts.host.emit({ type: 'login', progress: { accountId: one.id, state: 'starting' } })
      t.signIn(one)
      await soon(c, () => held.status === 'running' && !!t.now(one))
      t.h.accounts.host.emit({ type: 'login', progress: { accountId: one.id, state: 'success' } })
      t.now(one)?.finish()
      await soon(c, () => held.status === 'done' && !t.s(one).busy)
      same('signed out, then in again: the program that went on stays open', [held.status, programs(one).at(-1)?.gone], ['done', false])
    }),

    work(c, 'Stop during the look', true, async (t) => {
      t.say('Go on with the Northwind report')
      await soon(c, () => !!t.now(t.lead))
      let go = (): void => {}
      t.holdLook(new Promise<void>((r) => { go = r }))
      t.out.add(t.lead.id)
      t.now(t.lead)?.refuse()
      await soon(c, () => t.looks.length > 0)
      same('while it is looked at, the reply is still open', t.s(t.lead).busy, true)
      await t.hub.stop(t.chat.id, t.lead.id)
      await soon(c, () => !t.s(t.lead).busy)
      same('Stop ends it there', t.s(t.lead).busy, false)
      go()
      await c.pause(80)
      same('and nobody carries it on', t.heard('Go on with the Northwind report'), 1)
    }),
  ])
}

export default async function signin97(c: Ctx): Promise<void> {
  await part(c, 'news', () => news(c))
  await part(c, 'refusals', () => refusals(c))
  await accounts(c)
  await hubWork(c)
}
