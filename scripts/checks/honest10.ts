// Honest about use and time (10.0): what is done and left, what a chat waits for and what ends that, and who has room
// before a big job starts. One record that every screen shows, and no time of arrival anywhere. Made-up work only.
import fs from 'node:fs'
import path from 'node:path'
import { RemoteServer } from '../../src/main/remote'
import type { AgentSession } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import { wants } from '../../src/renderer/src/lib/travel'
import { farOf, farShort, farWords, roomLine, waitShort, waitWords, whenWords, type Seat, type WaitFacts } from '../../src/shared/standing'
import type { AccountUsage, PermissionDecision } from '../../src/shared/types'
import type { Ctx } from './ctx'

const HOUR = 3_600_000
const NOW = new Date(2026, 0, 14, 11, 0).getTime()

export default async function honest10(c: Ctx): Promise<void> {
  doneAndLeft(c)
  waits(c)
  room(c)
  onThePhone(c)
  nowhere(c)
  await inTheApp(c)
}

function doneAndLeft({ same }: Ctx): void {
  const step = (text: string, status: 'pending' | 'in_progress' | 'completed', active?: string) => ({ text, status, active })
  const plan = [step('Read the brief', 'completed'), step('Write the footer', 'in_progress', 'Writing the footer'), step('Opening hours', 'pending'), step('Map.', 'pending'), step('Prices', 'pending'), step('Check it on the phone', 'pending')]
  const far = farOf(plan, [])!
  same('honest10: done and left, in the words of the plan', farWords(far), '1 of 6 steps done. Now: Writing the footer. Still to come: Opening hours, Map, Prices and 1 more.')
  same('honest10: and short', farShort(far), '1 of 6 steps')
  const task = (title: string, status: string) => ({ title, status }) as never
  const parts = farOf([], [task('Texts', 'done'), task('Pictures', 'running'), task('Old', 'cancelled'), task('Tests', 'queued')])!
  same('honest10: without a plan, the parts that were handed out', farWords(parts), '1 of 3 parts done. Now: Pictures. Still to come: Tests.')
  same('honest10: a plan of one step and one part say nothing', [farOf([step('All', 'in_progress')], [task('One', 'running')]), farOf([], [])], [undefined, undefined])
  same('honest10: steps side by side are counted', farWords(farOf([step('A', 'in_progress'), step('B', 'in_progress'), step('C', 'pending')], [])!), '0 of 3 steps done. Now: A and 1 more. Still to come: C.')
  same('honest10: all done names nothing that is left', farWords(farOf([step('A', 'completed'), step('B', 'completed')], [])!), '2 of 2 steps done.')
}

function waits({ same, check }: Ctx): void {
  const at = NOW + 3 * HOUR
  const t = whenWords(at, NOW)
  const w = (f: WaitFacts): string => waitWords(f, NOW)
  same('honest10: every wait says the reason and what ends it', [
    w({ on: 'person', ask: 'question' }), w({ on: 'person', ask: 'ok' }), w({ on: 'person', ask: 'signin' }),
    w({ on: 'refill', who: 'Claude', until: at }), w({ on: 'agent', who: 'Hello' }), w({ on: 'command', what: 'npm test' }), w({ on: 'outage', who: 'Claude', until: at }), w({ on: 'room' }),
  ], [
    'Waits for your answer, then goes on.', 'Waits for your OK, then goes on.', 'Waits for you to sign in, then goes on.',
    `Claude is out of allowance. Goes on by itself at ${t}.`, 'Waits for an answer from Hello, then goes on.', 'Waits for npm test, and goes on when that ends.', `Claude does not answer. Tried again by itself at ${t}.`,
    'Waits for room on this computer, and goes on when other work ends.',
  ])
  same('honest10: a refill nobody knows the time of is said to be unknown', w({ on: 'refill', who: 'Gemini' }), 'Gemini is out of allowance. When it refills is not known; it is tried again by itself.')
  same('honest10: and in a list', [waitShort({ on: 'refill', says: '', until: at }, NOW), waitShort({ on: 'agent', says: '' }, NOW)], [`Waits until ${t}`, 'Waiting'])
  const need = (standing?: object) => wants({ order: ['c'], agents: { 'c:l': { chatId: 'c', accountId: 'l', phase: 'error' } }, inbox: null, unread: new Set(['c']), leads: { c: 'l' }, chats: [{ id: 'c', updatedAt: NOW, standing }] as never, now: NOW }).map((x) => x.kind === 'chat' && x.why)
  same('honest10: work that waits for allowance and goes on by itself has not failed', [need({ wait: { on: 'refill', says: '' } }), need()], [[], ['failed']])
  check('honest10: a time that has passed is not named', !w({ on: 'refill', until: NOW - 1 }).includes(whenWords(NOW - 1, NOW)))
  check('honest10: a time on another day comes with its day', whenWords(NOW + 50 * HOUR, NOW).length > whenWords(NOW + HOUR, NOW).length)
}

const use = (session: number | null, weekly: number | null, more: Partial<AccountUsage> = {}): AccountUsage => ({
  accountId: 'x', updatedAt: NOW - 60_000,
  ...(session === null ? {} : { session: { utilization: session, resetsAt: NOW + 3 * HOUR } }),
  ...(weekly === null ? {} : { weekly: { utilization: weekly, resetsAt: NOW + 70 * HOUR } }), ...more,
})

function room({ same, check }: Ctx): void {
  const t = whenWords(NOW + 3 * HOUR, NOW)
  const seat = (name: string, usage?: AccountUsage, more: Partial<Seat> = {}): Seat => ({ name, usage, can: true, ...more })
  const line = (s: Seat[], over = true): string | null => roomLine(s, over, NOW)
  same('honest10: who has room, and what happens when it runs out', line([seat('Claude', use(0.1, 0.2), { lead: true }), seat('Hello', use(0.2, 0.3))]),
    `Claude and Hello have plenty. If one runs out, another goes on; if all do, it waits until ${t} and goes on by itself.`)
  same('honest10: with one account there is nobody else to go on', line([seat('Claude', use(0.6, 0.3), { lead: true })]), `Claude has some allowance left. If Claude runs out, it waits until ${t} and goes on by itself.`)
  check('honest10: with takeovers off, only the lead counts', !/another goes on|Hello/.test(line([seat('Claude', use(0.1, 0.1), { lead: true }), seat('Hello', use(0.1, 0.1))], false)!))
  same('honest10: everyone out: until when', line([seat('Claude', use(1, 0.3), { lead: true }), seat('Hello', use(1, 0.3))]), `Everyone is out of allowance. It waits until ${t} and goes on by itself.`)
  const blind = line([seat('Gemini', undefined, { lead: true })])!
  check('honest10: no reading: it says so and names no time', blind.startsWith('How much Gemini has left is not known.') && !/\d/.test(blind), blind)
  check('honest10: a reading from yesterday is no reading', line([seat('Claude', use(0.1, 0.1, { updatedAt: NOW - 24 * HOUR }), { lead: true })])!.startsWith('How much Claude has left is not known.'))
  const little = line([seat('Claude', use(0.1, 0.96), { lead: true })])!
  check('honest10: the week decides when the week is what runs out', little.startsWith('Claude has little allowance left.') && little.includes(whenWords(NOW + 70 * HOUR, NOW)), little)
  check('honest10: an account that may not take over is not promised', !line([seat('Claude', use(0.1, 0.1), { lead: true }), seat('Gemini', use(0.1, 0.1), { can: false })])!.includes('Gemini'))
  const month = { accountId: 'x', updatedAt: NOW, scoped: [{ label: 'Month', utilization: 0.95, resetsAt: NOW + 200 * HOUR }] }
  const grok = line([seat('Grok', month, { lead: true })])!
  check('honest10: a plan that counts by the month refills with the month', grok.startsWith('Grok has little allowance left.') && grok.includes(whenWords(NOW + 200 * HOUR, NOW)), grok)
  same('honest10: nobody, no line', line([]), null)
  check('honest10: many names stay one line', line(['A', 'B', 'C', 'D', 'E'].map((n) => seat(n, use(0.1, 0.1), { lead: n === 'A' })))!.startsWith('A, B and 3 more have plenty.'))
}

/** The phone gets the same words, also from a chat at rest that goes on by itself. */
function onThePhone({ same }: Ctx): void {
  const summary = (standing: object | undefined, phase: string) => {
    const server = Object.create(RemoteServer.prototype) as unknown as { summary(chat: object): { line: string; waits: boolean }; hub: object; open: Map<string, unknown>; stateOf(): Map<string, object> }
    server.hub = { lead: () => ({ id: 'l', name: 'Claude' }) }
    server.open = new Map()
    server.stateOf = () => new Map([['l', { accountId: 'l', phase, activity: 'Writing' }]])
    const r = server.summary({ id: 'c', title: 'Ferry report', updatedAt: NOW, cwd: 'C:/ferry', standing })
    return [r.line, r.waits]
  }
  same('honest10: the phone says the same: how far, or what it waits for', [summary({ far: { done: 2, total: 6, of: 'steps' } }, 'tool'), summary({ wait: { on: 'refill', says: 'Claude is out of allowance.' } }, 'idle'), summary(undefined, 'idle')],
    [['2 of 6 steps · Claude: Writing', false], ['Claude is out of allowance.', true], ['', false]])
}

/** No screen names an end that cannot be known. */
function nowhere({ same }: Ctx): void {
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(tsx?|html)$/.test(e.name) && /a minute or two left|Usually \$\{|usePaceLeft|PaceLeft|estimateLine|Estimated \$\{/.test(fs.readFileSync(p, 'utf8'))) found.push(e.name)
    }
  }
  for (const d of ['src/renderer/src', 'src/shared', 'src/main', 'resources/remote']) walk(path.resolve(d))
  same('honest10: nothing says when work will be done, or how long it still takes', found, [])
}

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  constructor(s: AgentSession) { this.host = s.runtimeHost() }
  say(ev: RuntimeEvent): void { this.host.emit(ev) }
  send(): void { this.say({ type: 'session', sessionId: 'demo' }); this.say({ type: 'progress', kind: 'thinking' }) }
  finish(): void { this.say({ type: 'turn-end', status: 'done', resultText: 'Done.', durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void {}
}

async function inTheApp(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub } = await c.freshHub('honest10')
  try {
    const programs = new Map<string, Fake>()
    hub.buildRuntime = (s: AgentSession) => {
      const f = new Fake(s)
      programs.set(s.key, f)
      return f
    }
    const chat = hub.createChat({ cwd: c.work, title: 'Harbor Audio', permission: 'ask' })
    const lead = hub['lead'](chat)!
    const now = () => hub.chats.get(chat.id)?.standing
    hub.send({ chatId: chat.id, to: lead.id, text: 'Build the price list for Harbor Audio and check every figure in it.' })
    const run = programs.get(`${chat.id}:${lead.id}`)!
    same('honest10: without a plan there is nothing to say yet', now(), undefined)
    const todos = (done: number) => ['Read the figures', 'Write the list', 'Check it'].map((content, i) => ({ content, status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending' }))
    run.say({ type: 'tool-start', id: 'p1', name: 'TodoWrite', input: { todos: todos(1) } })
    run.say({ type: 'tool-end', id: 'p1', output: 'ok', isError: false })
    await c.until('the plan to be on the chat', () => now()?.far?.total === 3, 4000)
    same('honest10: the plan is on the chat, for every screen', [now()?.far && farShort(now()!.far!), now()?.far?.now, now()?.far?.next, now()?.wait], ['1 of 3 steps', 'Write the list', ['Check it'], undefined])

    const stop = new AbortController()
    const asked = run.host.askPermission({ toolName: 'Bash', title: 'Run a command', input: { command: 'npm publish' }, signal: stop.signal } as never)
    await c.until('the wait to be on the chat', () => !!now()?.wait, 4000)
    same('honest10: while it waits for an OK, it says so and keeps how far it is', [now()?.wait?.says, now()?.far?.done], ['Waits for your OK, then goes on.', 1])
    const row = c.rows ? hub.openChat(chat.id).items[lead.id].find((i) => i.kind === 'permission') : undefined
    if (row?.kind === 'permission') hub.respondPermission(row.requestId, 'allow' as PermissionDecision)
    await asked
    run.say({ type: 'progress', kind: 'thinking' })
    await c.until('the wait to be over', () => !!now() && !now()?.wait, 4000)
    check('honest10: answered, the wait is gone', !now()?.wait && now()?.far)

    run.finish()
    await c.until('the record to go with the work', () => !now(), 4000)
    check('honest10: once it is over the chat says nothing any more', !now())
    const line = hub.roomFor(chat.id)
    check('honest10: the app has the line about room for its own accounts', line && /allowance|plenty|not known/.test(line), String(line))
    same('honest10: and none for a lead there is not, without a chat of its own', typeof hub.roomFor(null, 'nobody'), 'string')
  } finally {
    await hub.dispose()
  }
}
