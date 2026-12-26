// The Gemini allowance: how Google's answer to "/usage" is read, that the command is sent only when its CLI lists it and
// never becomes a message to the model, and that a turn without token figures is still counted. Everything runs against a
// stand-in for the CLI in memory: no Google account, no request, no allowance.
import fs from 'node:fs'
import path from 'node:path'
import { AgentApp, ClientApp, PROTOCOL_VERSION, RequestError } from '@agentclientprotocol/sdk'
import { askGeminiUsage } from '../../src/main/providers/gemini-acp'
import { AccountManager } from '../../src/main/accounts'
import { geminiWork, readGeminiUsage, resetTime } from '../../src/shared/gemini-usage'
import { spendReport } from '../../src/shared/spend'
import type { HubEvent } from '../../src/shared/types'
import type { Checks } from './ctx'

type Reply = 'answers' | 'thinks' | 'silent'
function cli(o: { commands?: string[]; says?: string; reply?: Reply; signedIn?: boolean; lists?: boolean } = {}) {
  const log = { prompts: [] as string[], cancels: 0, servers: [] as number[], connects: 0, closed: 0 }
  const connect = (_exe: string, _cwd: string, app: ClientApp) => {
    log.connects++
    const agent = new AgentApp()
      .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: { sessionCapabilities: { close: {} } }, authMethods: [{ id: 'oauth-personal', name: 'Google' }] }))
      .onRequest('session/new', async ({ params, client }) => {
        if (o.signedIn === false) throw new RequestError(-32000, 'sign in first')
        log.servers.push(params.mcpServers?.length || 0)
        if (o.lists !== false) setTimeout(() => void client.notify('session/update', { sessionId: 's', update: { sessionUpdate: 'available_commands_update', availableCommands: (o.commands || ['help', 'usage']).map((name) => ({ name, description: name })) } }), 5)
        return { sessionId: 's' }
      })
      .onRequest('session/close', () => { log.closed++; return {} })
      .onNotification('session/cancel', () => { log.cancels++ })
      .onRequest('session/prompt', async ({ params, client }) => {
        log.prompts.push(params.prompt.map((b) => (b.type === 'text' ? b.text : '')).join(''))
        const say = (text: string) => client.notify('session/update', { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } })
        if (o.reply === 'thinks') {
          await client.notify('session/update', { sessionId: 's', update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'What does the person mean?' } } })
          await new Promise((r) => setTimeout(r, 1500))
          return { stopReason: 'cancelled' as const }
        }
        if (o.reply === 'silent') return new Promise(() => {})
        const text = o.says || ''
        await say(text.slice(0, 20))
        await say(text.slice(20))
        return { stopReason: 'end_turn' as const }
      })
    return app.connect(agent)
  }
  return { log, connect }
}

/** The list as Google's program prints it. The date is written out, so it has to lie ahead of the clock it is read with. */
const list = (weekly: string): string => `Models & Quota
Gemini models
  Weekly limit      71% remaining   Resets ${weekly}
  Five-hour limit   88% remaining   Resets in 2h 40m
Claude and GPT models
  Weekly limit      12% remaining   Resets in 3 days
  Five-hour limit   5% remaining    Resets in 1h`
const LIST = list('Dec 26, 9:15 PM')

/** The same with a day that is still to come, for the parts that run on today's clock. */
const LIVE = LIST.replace('Dec 26', new Date(Date.now() + 4 * 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))

const checks: Checks = async (c) => {
  const now = new Date(2026, 11, 22, 15, 0).getTime()
  const H = 3_600_000
  const short = (text: string) => {
    const r = readGeminiUsage(text, now)
    const w = (x?: { utilization: number; resetsAt: number | null }) => (x ? [x.utilization, x.resetsAt ? (x.resetsAt - now) / H : null] : null)
    return [w(r.session), w(r.weekly)]
  }
  c.same('A plain list: what is left becomes what is used, with its reset time', short(LIST), [[0.12, 2 + 40 / 60], [0.29, 102.25]])
  c.same('Limits of other models in the same list are not this account’s', short(LIST.replace(/^ {2}.*remaining +Resets (?:Dec|in 2h).*$/gm, '')), [null, null])
  c.same('A table with its words in the heading', short('| Group | Limit | Remaining | Resets |\n|---|---|---|---|\n| Gemini Flash and Pro | 5-hour | **40%** | in 55m |\n| Gemini Flash and Pro | Weekly | 97.5% | 2026-12-27T08:00:00Z |\n| Claude and GPT | Weekly | 3% | in 1d |')[0], [0.6, 55 / 60])
  c.same('"Used" is not turned around', short('Gemini\nWeekly: 30% used, resets in 1 day 2 hours'), [null, [0.3, 26]])
  c.same('Bars, colours and a clock time are read through', short('\u001b[1mGemini models\u001b[0m\n5h limit [████████░░] 80% left · resets at 17:30'), [[0.2, 2.5], null])
  c.same('A number with no direction is not taken', short('Gemini\nWeekly limit 71%'), [null, null])
  c.same('Nor one that belongs to no limit, nor the context of the session', short('Gemini 3 Pro\nContext: 12% used (120k of 1M)\nTokens: 0 in, 0 out\nSession 4% used'), [null, null])
  c.same('A count instead of a share stays Google’s words', short('Gemini\nWeekly limit: 240 requests remaining'), [null, null])
  c.same('A reset that cannot be right is left out, the share stays', short('Gemini\n5-hour limit 50% left, resets in 9 days'), [[0.5, null], null])
  c.same('Around New Year the next one is meant', new Date(resetTime('Jan 2, 8:00 AM', new Date(2026, 11, 30).getTime()) as number).getFullYear(), 2027)
  c.same('Nonsense gives nothing', [short(''), short('%%% week 5h'), readGeminiUsage('Gemini weekly 400% left', now)], [[null, null], [null, null], {}])

  c.same('The end of a longer number, a range or a minus is not a share', ['1000% left', '1,000% left', '1 000% left', '-5% left', '5-71% left', '400% used'].map((x) => short(`Gemini\nWeekly limit ${x}`)), Array(6).fill([null, null]))
  const ranges = ['35 - 65% remaining', '35 – 65% remaining', '35-65% remaining', '35 to 65% remaining', '35% to 65% remaining', '65% - 70 remaining', '65%-70% remaining', '- 15% remaining', '− 15% remaining', '– 15% remaining', '+ 15% remaining', '± 15% remaining', '~ 65% remaining', '> 65% remaining', 'up to 65% remaining', 'less than 5% remaining', 'about 65% remaining', '35 65% remaining', '35 | 65% remaining', '**-** 15% remaining']
  c.same('Ranges, signs and "about", with spaces or without, stay Google’s words', ranges.flatMap((x) => [`Weekly limit: ${x}`, `Weekly limit ${x}`]).filter((x) => short(`Gemini\n${x}`).some(Boolean)), [])
  c.same('A bound or an estimate is not one plain figure', ['65% or less remaining', '65%+ remaining', '>65% remaining', '> 65% remaining', '< 65% left', 'at most: 65% left', '65% remaining or more', '65% left (approx.)', '65% remaining at least', 'up to 65% left', '65% still not used'].map((x) => short(`Gemini\nWeekly limit ${x}`)), Array(11).fill([null, null]))
  c.same('Nor at the start of a line', ['>65% remaining this week', '> 65% remaining this week', '65% or less remaining this week'].map((x) => short(`Gemini\n${x}`)), Array(3).fill([null, null]))
  c.same('A weekday or another time zone is not turned into a time here', ['resets Mon 9:00 AM', 'resets Thursday at 9:00', 'resets 9:15 PM UTC', 'resets at 9:15 PM PT', 'resets Dec 26, 9:15 PM UTC', 'resets 21:15 (CET)'].map((x) => short(`Gemini\nWeekly limit 65% remaining, ${x}`)[1]), Array(6).fill([0.35, null]))
  c.same('A date with its weekday, and a time to go, are', ['resets Sat, Dec 26, 9:00 PM', 'next reset Dec 26, 9:00 PM', 'until Dec 26, 9:00 PM', 'will reset in 102 hours', 'resets in 102 hours (9:00 PM UTC)'].map((x) => short(`Gemini\nWeekly limit · 65% remaining, ${x}`)[1]), Array(5).fill([0.35, 102]))
  c.same('Another period or meaning is not this week’s', ['Last week: 65% used', 'Weekly limit not yet used: 65%', 'Monthly and weekly: 65% used'].map((x) => short(`Gemini\n${x}`)), Array(3).fill([null, null]))
  c.same('Words below the figures give them no direction', short('Gemini\nWeekly limit 65%\nExtra credits are available'), [null, null])
  const table = '| Group | Limit | Remaining | Resets |\n|---|---|---|---|\n| Gemini | Weekly | 65% | in 2 days |\n| Gemini | 5-hour | 90% | in 2h |'
  c.same('The session’s own numbers above a table do not turn it around', ['Tokens used: 45,000\nContext: 12%', 'Context: 12% used', 'Session\nTokens used: 45,000\nContext: 12% used (120k of 1M)'].map((x) => short(`${x}\n${table}`)), Array(3).fill([[0.1, 2], [0.35, 48]]))
  c.same('Nor give a direction to figures without a heading', short('Tokens used: 45,000\nGemini\nWeekly limit 65%'), [null, null])
  c.same('A heading with both directions gives none', short('| Limit | Used | Remaining |\n| Gemini weekly | 65% | |'), [null, null])
  c.same('Nor does a heading of the session', short('Context window used\n12%\nModels & Quota\nGemini models\nWeekly limit 65%'), [null, null])
  c.same('The day before the month', ['resets 26 Dec 21:15', 'resets on 26th December, 9:15 PM'].map((x) => short(`Gemini\nWeekly limit 65% remaining, ${x}`)[1]), Array(2).fill([0.35, 102.25]))
  c.same('More ways to write a time', ['resets Dec 26, 9:15 p.m.', 'resets Dec 26 at 9 PM', 'resets tomorrow at 17:30', 'resets 9:15 PM (Pacific)', 'resets 9:15 PM pst', 'resets at 9 pm'].map((x) => short(`Gemini\nWeekly limit 65% remaining, ${x}`)[1]), [[0.35, 102.25], [0.35, 102], [0.35, null], [0.35, null], [0.35, null], [0.35, 6]])
  c.same('Two different groups of Gemini are not one figure', short('Gemini Flash\nWeekly limit 90% left\nGemini Pro\nWeekly limit 0% left\n5h limit 20% left'), [[0.8, null], null])
  c.same('Third-party models are not Gemini', short('Gemini models\nNo limit shown\nThird-party models\nWeekly limit 10% left'), [null, null])
  c.same('A quoted answer is still read', short('> Gemini\n> Weekly limit: 65% remaining'), [null, [0.35, null]])
  c.same('A line with a dash before the figure is not guessed either', short('Gemini\nWeekly limit - 65% remaining'), [null, null])
  c.same('One line about both limits is not given to one of them', short('Gemini\nWeekly limit 65% remaining, five-hour limit not used'), [null, null])
  c.same('The plain ways to write it are read', ['Weekly limit: 65% remaining', 'Weekly limit (65% left)', 'Weekly = 65% left', 'Remaining this week: 65%', 'Weekly limit [██████░░░░] 65% remaining', 'Weekly 65% remaining - resets in 2 days', '65% of weekly limit remaining', '> Weekly limit: 65% remaining'].map((x) => short(`Gemini\n${x}`)[1]?.[0]), Array(8).fill(0.35))
  c.same('Two shares in one line: which is which is not guessed', ['35% used, 65% remaining', '65% remaining (35% used)', '71% left, five-hour 88% left'].map((x) => short(`Gemini\nWeekly limit ${x}`)), Array(3).fill([null, null]))
  c.same('Nothing left, and all of it left, are read', short('Gemini\nWeekly 0% left, resets in 2 days\n5h limit 100% left'), [[0, null], [1, 48]])

  const ask = (g: ReturnType<typeof cli>, wait = 300, limit = 4000) => askGeminiUsage('stand-in', c.work, AbortSignal.timeout(limit), g.connect, wait)
  const good = cli({ says: LIST })
  c.same('Asked once, with the command alone, in an empty session without tools', [await ask(good), good.log.prompts, good.log.servers, good.log.closed], [{ state: 'answered', text: LIST }, ['/usage'], [0], 1])
  const old = cli({ commands: ['help', 'compact'] })
  c.same('A CLI that does not list the command is never sent it', [await ask(old), old.log.prompts], [{ state: 'not-offered' }, []])
  const mute = cli({ lists: false })
  c.same('Nor one that lists nothing', [await ask(mute, 60), mute.log.prompts], [{ state: 'not-offered' }, []])
  const model = cli({ reply: 'thinks' })
  const t = Date.now()
  c.same('When the model gets it after all it is stopped at once', [await ask(model), Date.now() - t < 1200], [{ state: 'not-offered' }, true])
  await c.until('the cancel arrived', () => model.log.cancels === 1)
  c.same('Signed out', (await ask(cli({ signedIn: false }))).state, 'signed-out')
  const hung = await ask(cli({ reply: 'silent' }), 300, 400).then(() => 'answered', (e: Error) => e.message)
  c.check('One that never answers ends by itself', /in time|abort/i.test(hung), hung)

  // Through the account manager: once a minute at most, into the place every other allowance is shown, gone after a sign-out.
  // The account manager reads with the real clock: four days from today, whatever day that is.
  const LIVE = list(new Date(Date.now() + 4 * 24 * H).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))
  const { hub, dataDir } = await c.freshHub('gemini-allowance')
  const events: HubEvent[] = []
  let asked = 0
  let text = LIVE
  let broken = false
  let away = false
  const m = new AccountManager({ demo: false, dataDir, claudePath: () => null, emit: (e: HubEvent) => events.push(e) } as unknown as ConstructorParameters<typeof AccountManager>[0], {
    find: () => 'stand-in', probe: async () => [{ value: 'gemini-pro-example', label: 'Gemini Pro', isDefault: true }], account: async () => true,
    download: async () => 'stand-in', usage: async () => { asked++; if (broken) throw new Error('no answer'); if (away) return { state: 'signed-out' as const }; return { state: 'answered' as const, text } },
  })
  try {
    const a = m.accounts.find((x) => x.provider === 'gemini') || m.add({ name: 'Gemini', provider: 'gemini' })
    await c.until('Gemini ready', () => m.statuses.get(a.id)?.state === 'ready')
    const [one, two] = await Promise.all([m.geminiAllowance(a.id), m.geminiAllowance(a.id)])
    c.same('Two looks at once ask once', [asked, one.state, two === one, m.usage.get(a.id)?.weekly?.utilization, m.usage.get(a.id)?.session?.utilization], [1, 'read', true, 0.29, 0.12])
    c.check('Google’s text is not written to disk', !JSON.stringify([...m.usage.values()]).includes('Models & Quota') && !JSON.stringify(events).includes('Models & Quota'))
    await m.geminiAllowance(a.id)
    await m.geminiAllowance(a.id, true)
    c.same('Nor does pressing Refresh twice in a row', asked, 1)
    m.googleExpired(a.id)
    c.same('After a sign-out nothing of it stays', [m.usage.get(a.id), (await m.geminiAllowance(a.id)).state, asked], [undefined, 'signed-out', 1])
    await m.refresh(a.id)
    text = 'Signed in as somebody. No account quota summary is available.'
    const words = await m.geminiAllowance(a.id, true)
    c.same('Words without numbers are passed on as words', [words.state, words.text, m.usage.get(a.id)?.weekly], ['words', text, undefined])
    // Each answer replaces the last one. Asked again at once here: the rest between two questions is checked above.
    const next = async (said: string | null) => {
      ;(m as unknown as { googleSaid?: unknown }).googleSaid = undefined
      if (said === null) broken = true
      else [text, broken] = [said, false]
      const r = await m.geminiAllowance(a.id, true)
      const left = (w?: { utilization: number }) => (w ? w.utilization : null)
      return [r.state, left(r.session), left(r.weekly), left(m.usage.get(a.id)?.session), left(m.usage.get(a.id)?.weekly)]
    }
    c.same('Both limits, then only one, then none: nothing of an older answer is left', [
      await next(LIVE),
      await next('Gemini models\n  Five-hour limit   50% remaining   Resets in 4h'),
      await next('Signed in as somebody. No account quota summary is available.'),
    ], [['read', 0.12, 0.29, 0.12, 0.29], ['read', 0.5, null, 0.5, null], ['words', null, null, null, null]])
    c.same('A limit without its refill time is shown with its answer and kept nowhere', [
      await next('Gemini models\n  Weekly limit   80% remaining'),
      await next('No account quota summary is available.'),
      await next('Gemini models\n  Five-hour limit   50% remaining   Resets in 4h'),
    ], [['read', null, 0.2, null, null], ['words', null, null, null, null], ['read', 0.5, null, 0.5, null]])
    // After a reply: asked again once the figure is ten minutes old, never by a program that does not tell.
    const was = asked
    const later = Date.now() + 11 * 60_000
    m.geminiAfterReply(a.id)
    const soon = asked
    ;(m as unknown as { googleSaid?: unknown }).googleSaid = undefined
    ;[text, broken] = ['Gemini models\n  Five-hour limit   30% remaining   Resets in 3h', false]
    m.geminiAfterReply(a.id, later)
    await c.until('the figure after a reply', () => Math.abs((m.usage.get(a.id)?.session?.utilization ?? 0) - 0.7) < 0.001)
    c.same('After a reply the figure is asked again when it is ten minutes old, not before', [soon - was, asked - was], [0, 1])
    text = 'No account quota summary is available.'
    ;(m as unknown as { googleSaid?: unknown }).googleSaid = undefined
    m.geminiAfterReply(a.id, later)
    await c.until('an answer without figures', () => !!(m as unknown as { googleMute?: unknown }).googleMute)
    ;(m as unknown as { googleSaid?: unknown }).googleSaid = undefined
    m.geminiAfterReply(a.id, later + 11 * 60_000)
    c.same('Where Google tells nothing it is not asked again after every reply', asked - was, 2)
    ;(m as unknown as { googleMute?: unknown }).googleMute = undefined
    await next('Gemini models\n  Five-hour limit   50% remaining   Resets in 4h')
    const before = m.usage.get(a.id)?.updatedAt
    c.same('No answer leaves the last one, with its own time', [await next(null), m.usage.get(a.id)?.updatedAt === before], [['failed', null, null, 0.5, null], true])
    // Signed out in Google's own program, while the account still counts as ready here.
    away = true
    c.same('A signed-out answer leaves no old figure anywhere', [await next(LIVE), events.filter((e) => e.type === 'account-usage').at(-1)], [['signed-out', null, null, null, null], { type: 'account-usage', usage: { accountId: a.id, updatedAt: (events.filter((e) => e.type === 'account-usage').at(-1) as { usage: { updatedAt: number } }).usage.updatedAt } }])
    away = false
    await next('Gemini models\n  Five-hour limit   50% remaining   Resets in 4h')
    const disk = JSON.parse(fs.readFileSync(path.join(dataDir, 'usage.json'), 'utf8')) as { accountId: string; weekly?: unknown }[]
    c.same('On disk too', disk.filter((u) => u.accountId === a.id).map((u) => u.weekly ?? null), [null])
  } finally {
    hub.dispose()
  }

  // What Ensemble counts itself.
  const row = (ago: number, ms: number, over = {}) => ({ ts: now - ago, chatId: 'c', chat: 'Harbor Audio', accountId: 'gem', account: 'Gemini', provider: 'gemini', usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }, ms, ...over })
  const rows = [row(8 * 24 * H, 60_000), row(30 * H, 600_000), row(H, 90_000), row(H, 90_000, { accountId: 'gem~2', base: 'gem' }), row(H, 60_000, { accountId: 'ada', provider: 'claude' })]
  c.same('Replies of the last hours and days, helpers on the account included', [geminiWork(rows, 'gem', now - 5 * H), geminiWork(rows, 'gem', now - 7 * 24 * H)], [{ replies: 2, minutes: 3 }, { replies: 3, minutes: 13 }])
  const spend = spendReport({ ledger: rows, history: [], accounts: [{ id: 'gem', name: 'Gemini', provider: 'gemini' }], planPrices: {} } as unknown as Parameters<typeof spendReport>[0], { now, days: 30 })
  const g = spend.accounts.find((x) => x.id === 'gem')
  c.same('The spend page counts its replies and claims no dollars', [g?.provider, g?.turns, g?.usd, g?.tokenCount], ['gemini', 4, 0, 0])
}
export default checks
