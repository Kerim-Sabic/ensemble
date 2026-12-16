// Model orchestration (7.0.3 audit): a model picked by hand is the most an account uses, learning
// moves models under Save most too, a model the lead named gets one more go a step up, ratings are
// never dropped in silence, and every model the app knows has one tier.
import fs from 'node:fs'
import path from 'node:path'
import { familyOf } from '../../src/main/learning'
import { modelForTier, tierOfModel } from '../../src/shared/budget'
import type { Account, Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Run = { model: string; effort?: string; why: string } | null
type Inner = {
  smartRun(chat: Chat, a: Account, task?: Task): Run
  escalate(task: Task, session: unknown): boolean
  session(chat: Chat, a: Account): unknown
  rateWork(chat: Chat, me: Account, args: { id?: string; verdict?: string }): string
  choices(a: Account): { value: string; label: string }[]
}

export default async function orchestration703(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub: h } = await c.freshHub('orchestration703')
  try {
    const inner = h as unknown as Inner
    const lead = h.lead() as Account
    const chat: Chat = h.createChat({ cwd: c.work })
    const mate = h.bootstrap().accounts.find((a) => a.id !== lead.id && a.provider === 'claude' && a.enabled) as Account
    check('the demo team has a Claude teammate', !!mate)
    const has = (tier: string): boolean => inner.choices(mate).some((m) => tierOfModel(m.value) === tier)
    check('the demo teammate offers every Claude tier', ['top', 'strong', 'mid', 'light'].every(has))
    const pick = (tier: string): string => inner.choices(mate).find((m) => tierOfModel(m.value) === tier)?.value as string
    const task = (title: string, extra: Partial<Task> = {}): Task =>
      ({ id: `t${Math.random().toString(36).slice(2, 8)}`, chatId: chat.id, title, brief: 'Update src/api/export.ts and src/api/routes.ts.', from: lead.id, to: mate.id, status: 'queued', createdAt: Date.now(), ...extra }) as Task
    const tierOf = (r: Run, a: Account): string => (r ? tierOfModel(r.model) || 'none' : `pin:${tierOfModel(a.model) || 'none'}`)
    const routine = task('Implement the export endpoint')
    const set = (economy: 'saver' | 'auto' | 'quality'): void => void h.updateSettings({ smartModels: true, economy })

    // ----- a model picked by hand is the most the account uses -----
    set('auto')
    const fable = { ...mate, model: pick('top') }
    const opus = { ...mate, model: pick('strong') }
    same('a teammate picked on the strongest model runs a step below for work handed to it', tierOf(inner.smartRun(chat, fable, routine), fable), 'strong')
    check('and says why in a sentence', /is picked for this account; work handed to it runs a step below/.test(inner.smartRun(chat, fable, routine)?.why || ''), inner.smartRun(chat, fable, routine)?.why)
    same('a teammate picked on Opus keeps Opus with nothing learned yet', tierOf(inner.smartRun(chat, opus, routine), opus), 'pin:strong')
    const asLead = { ...fable, id: lead.id }
    same('the lead always runs the model picked for it', inner.smartRun(chat, asLead, routine), null)
    same('a message with no task keeps the picked model', inner.smartRun(chat, fable), null)
    set('quality')
    same('with Best quality the picked model is used for everything', inner.smartRun(chat, fable, routine), null)
    set('saver')
    same('with Save most a picked model still starts one step below it, not at the mid-sized model', tierOf(inner.smartRun(chat, fable, routine), fable), 'strong')
    set('auto')
    chat.ultra = true
    same('in Ultra nobody is stepped down from the picked model', inner.smartRun(chat, fable, routine), null)
    chat.ultra = false

    // Evidence: clean, independently checked results on the mid-sized model for this kind of work.
    const seed = (model: string, verdict: 'enough' | 'too_weak', n: number): void => {
      for (let i = 0; i < n; i++) {
        const t = { chatId: 'history', id: `h${model}${verdict}${i}`, title: 'Implement the import endpoint', brief: 'Update src/api/export.ts and src/api/routes.ts.' }
        h.learning.outcome(model, verdict === 'enough', t)
        h.learning.vote(model, verdict, undefined, t, true)
      }
    }
    seed(pick('mid'), 'enough', 60)
    same('with sixty clean results on Sonnet, a teammate picked on Opus runs Sonnet for that kind of work', tierOf(inner.smartRun(chat, opus, routine), opus), 'mid')
    set('saver')
    same('and the same under Save most: learning moves models there too', tierOf(inner.smartRun(chat, opus, routine), opus), 'mid')
    set('auto')
    const lighter = { ...mate, model: pick('mid') }
    same('learning never moves a picked account above its pick', tierOf(inner.smartRun(chat, lighter, task('Implement the export endpoint')), lighter), 'pin:mid')
    h.learning.reset()

    // Save most with an account left to the app: evidence that the mid-sized model falls short moves the step up.
    set('saver')
    const free = { ...mate, model: null }
    same('with Save most an account left to the app starts on the mid-sized model', tierOf(inner.smartRun(chat, free, routine), free), 'mid')
    seed(pick('mid'), 'too_weak', 40)
    seed(pick('strong'), 'enough', 40)
    same('and moves up when the mid-sized model keeps falling short on that kind of work', tierOf(inner.smartRun(chat, free, task('Implement the export endpoint')), free), 'strong')
    h.learning.reset()
    set('auto')

    // ----- a failed task gets one more go a step up, never above the account's pick -----
    const spawned = { ...mate, id: `helper-${Date.now()}`, model: null, spawned: { chatId: chat.id, base: mate.id, by: lead.id, depth: 1, at: Date.now() } } as Account
    h.accounts.register(spawned)
    chat.agents = [...(chat.agents || []), spawned]
    const named = task('Count the open issues', { to: spawned.id, model: pick('light'), ranOn: pick('light') })
    h.tasksOf(chat.id).push(named)
    const up = inner.escalate(named, inner.session(chat, spawned))
    same('a model the lead named that failed is tried once more a step up', [up, tierOfModel(named.model), named.escalated], [true, 'mid', true])
    const sonnetMate = { ...mate, model: pick('mid') }
    const capped = task('Refactor the importer', { to: sonnetMate.id, model: pick('light'), ranOn: pick('mid') })
    h.tasksOf(chat.id).push(capped)
    same('a retry never goes above the model picked for the account', [inner.escalate(capped, inner.session(chat, sonnetMate)), tierOfModel(capped.model)], [false, 'light'])
    const src = fs.readFileSync(path.join(process.cwd(), 'src/main/hub.ts'), 'utf8')
    check('the retry is offered for a named model as well as a model the app picked', /ev\.reason === 'other' && \(task\.modelWhy \|\| task\.model\) && !task\.escalated && this\.escalate\(task, session\)/.test(src))

    // ----- ratings -----
    const odd = task('Summarise the log', { status: 'done', ranOn: 'quasar-9-preview' })
    h.tasksOf(chat.id).push(odd)
    const said = inner.rateWork(chat, lead, { id: odd.id, verdict: 'more_than_needed' })
    check('a rating for a model the team keeps no record of says so and is not marked done', /not a model the team keeps a record of/.test(said) && !odd.rated, said)
    const fine = task('Rename the image files', { status: 'done', ranOn: pick('strong') })
    h.tasksOf(chat.id).push(fine)
    const noted = inner.rateWork(chat, lead, { id: fine.id, verdict: 'more_than_needed' })
    check('"more than needed" is recorded for a known model', /was more than needed for/.test(noted) && fine.rated === 'more_than_needed', noted)
    const tools = src.slice(src.indexOf("name: 'rate_work'"), src.indexOf("name: 'rate_work'") + 900)
    check('the rate_work tool asks for "more than needed" when a cheaper model would have done', /Say more_than_needed whenever a cheaper model would plainly have done the same/.test(tools))

    // ----- one tier for every model -----
    const catalog = fs.readFileSync(path.join(process.cwd(), 'src/shared/prices.ts'), 'utf8')
    const ids = [...catalog.matchAll(/(?:claude|openai|google)\('([^']+)'/g)].map((m) => m[1])
    const gemini = ['gemini-3-pro-preview', 'gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash']
    const disagree = [...ids, ...gemini].filter((id) => (familyOf(id)?.tier || null) !== tierOfModel(id))
    check('routing and learning put every model in the same tier', ids.length > 10 && !disagree.length, disagree.join(', '))
    same('ChatGPT tiers: Astra, Sol, Terra, Luna', ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'].map((m) => tierOfModel(m)), ['top', 'strong', 'mid', 'light'])
    const gpt = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'].map((v) => ({ value: v, label: v }))
    same("a ChatGPT account's mid step is Terra, not its lightest model", modelForTier(gpt, 'mid')?.value, 'gpt-6.1-terra')
    same('Gemini ratings are kept', [familyOf('gemini-3-pro-preview')?.name, familyOf('gemini-3-flash-preview')?.name], ['Gemini Pro', 'Gemini Flash'])

    // ----- accounts: where new work goes -----
    type Pick = { exclude: string[]; provider?: Account['provider']; roomy?: boolean; spareLead?: boolean }
    const placer = h as unknown as { pick(chat: Chat, o: Pick): Account | null }
    const ready = h.accounts.accounts.filter((a) => a.enabled && a.provider === 'claude' && !a.spawned && h.accounts.statuses.get(a.id)?.state === 'ready')
    check('the demo team has at least three ready Claude accounts', ready.length >= 3, String(ready.length))
    const fresh: Chat = h.createChat({ cwd: c.work })
    const best = placer.pick(fresh, { exclude: [], provider: 'claude' }) as Account
    // Four agents on the best account's sign-in worked a few minutes ago in another chat.
    const busyChat: Chat = h.createChat({ cwd: c.work })
    busyChat.sessions ||= {}
    for (let i = 0; i < 4; i++) {
      const agent = { ...best, id: `${best.id}-w${i}`, name: `Worker ${i}`, model: null, spawned: { chatId: busyChat.id, base: best.id, by: lead.id, depth: 1, at: Date.now() } } as Account
      h.accounts.register(agent)
      busyChat.agents = [...(busyChat.agents || []), agent]
      ;(busyChat.sessions as Record<string, unknown>)[agent.id] = { providerSessionId: `p${i}` }
      inner.session(busyChat, agent)
    }
    const next = placer.pick(fresh, { exclude: [], provider: 'claude' })
    check('agents working on an account in another chat count when the next chat places work', !!next && next.id !== best.id, `${best.name} -> ${next?.name}`)
    busyChat.agents = (busyChat.agents || []).map((a) => ({ ...a, spawned: { ...a.spawned!, gone: true } }))
    for (const a of busyChat.agents) h.accounts.register(a)

    // The lead's own sign-in is the last place for helpers.
    const leadBase = h.accounts.accounts.find((a) => a.id === lead.id) as Account
    const other = ready.find((a) => a.id !== leadBase.id && a.provider === leadBase.provider)
    if (other) {
      const only = h.accounts.accounts.filter((a) => a.id !== leadBase.id && a.id !== other.id).map((a) => a.id)
      const two: Chat = h.createChat({ cwd: c.work })
      // Agents on the other account until, left alone, the lead's account would be chosen (at most two).
      for (let i = 0; i < 2 && placer.pick(two, { exclude: only })?.id !== leadBase.id; i++) {
        const agent = { ...other, id: `${other.id}-a${i}`, name: `Helper ${i}`, model: null, spawned: { chatId: two.id, base: other.id, by: lead.id, depth: 1, at: Date.now() } } as Account
        h.accounts.register(agent)
        two.agents = [...(two.agents || []), agent]
      }
      same("left alone, the account with fewer of the chat's agents takes the next one, even the lead's", placer.pick(two, { exclude: only })?.id, leadBase.id)
      same("for helpers the lead's own sign-in comes last", placer.pick(two, { exclude: only, spareLead: true })?.id, other.id)
      same('and it is still used when no other account can take the work', placer.pick(two, { exclude: [...only, other.id], spareLead: true })?.id, leadBase.id)
    } else check('the demo lead has a teammate of its own provider', false)

    // ----- the lead's own account is spared: substantial work goes to the teammate with the most left -----
    {
      const leadAcc = h.accounts.get(lead.id) as Account
      const mates = h.teamOf(chat).filter((a) => a.id !== lead.id && !a.spawned && a.enabled && (a.provider === 'claude' || a.provider === 'chatgpt'))
      const soon = Date.now() + 3 * 3600e3
      const week = Date.now() + 4 * 24 * 3600e3
      const use = (id: string, session: number, weekly = 0.2): void => h.accounts.setUsage(id, { session: { utilization: session, resetsAt: soon }, weekly: { utilization: weekly, resetsAt: week } })
      const saved = new Map(mates.concat(leadAcc).map((a) => [a.id, h.accounts.usage.get(a.id)]))
      for (const m of mates) use(m.id, 0.6)
      const roomy = mates[0]
      use(roomy.id, 0.1)
      use(leadAcc.id, 0.7)
      const spare = h.spareFor(chat, leadAcc)
      check('a lead with clearly less allowance left than a teammate is told to hand its work to the one with the most left', spare?.mate === roomy.name && Math.round((spare?.leadLeft || 0) * 100) === 30 && Math.round((spare?.mateLeft || 0) * 100) === 80, JSON.stringify(spare))
      use(leadAcc.id, 0.15)
      same('a lead with as much left as anyone does the work as usual', h.spareFor(chat, leadAcc), null)
      use(leadAcc.id, 0.12, 0.97)
      check('a lead that is running low hands work on whatever its own numbers say', h.spareFor(chat, leadAcc)?.low === true)
      use(leadAcc.id, 0.7)
      // What the lead is really handed, with the turn stopped before it runs.
      const hh = h as unknown as { session(chat: Chat, a: Account): { enqueue(x: { text: string }): void } }
      const handed = (text: string, mode?: 'thorough' | 'quick' | 'direct'): string => {
        const ch = h.createChat({ cwd: c.work, title: 'Northwind checkout' })
        const session = hh.session(ch, leadAcc)
        const sent: string[] = []
        const real = session.enqueue
        session.enqueue = (x) => void sent.push(x.text)
        h.contextInDemo = true
        try {
          h.send({ chatId: ch.id, to: leadAcc.id, text, mode })
        } finally {
          h.contextInDemo = false
          session.enqueue = real
        }
        return sent.join('\n')
      }
      const big = 'Build a dashboard app for Harbor Audio with:\n- a sales chart\n- a returns table\n- CSV export\n- sign-in'
      const note = handed(big)
      check('substantial work for a drained lead comes with the note naming the teammate, ahead of the user\'s words', new RegExp(`<team-balance>[\\s\\S]*assign_task \\(to: "${roomy.name}"\\)[\\s\\S]*</team-balance>`).test(note) && note.indexOf('<team-balance>') < note.indexOf('Build a dashboard app'), note.slice(0, 300))
      check('and with Verified as well', /<team-balance>/.test(handed('Review the release notes', 'thorough')))
      check('a thank-you, a Quick and a Direct message carry no such note', !/team-balance/.test(handed('Thanks!')) && !/team-balance/.test(handed(big, 'quick')) && !/team-balance/.test(handed(big, 'direct')))
      use(leadAcc.id, 0.15)
      check('with the accounts even, the lead is not told to hand it off', !/team-balance/.test(handed(big)))
      for (const [id, u] of saved) if (u) h.accounts.usage.set(id, u)
      const prompts = fs.readFileSync(path.join(process.cwd(), 'src/main/prompts.ts'), 'utf8')
      check("the lead's standing rules say its account is the one to spare", /Your account carries the lead, so spare it/.test(prompts))
    }

    // Allowance read long ago no longer says there is room.
    const stale = ready.find((a) => a.id !== leadBase.id) as Account
    const keep = h.accounts.usage.get(stale.id)
    const rest = h.accounts.accounts.filter((a) => a.id !== stale.id).map((a) => a.id)
    if (keep) {
      h.accounts.usage.set(stale.id, { ...keep, updatedAt: Date.now() - 2 * 3600e3 })
      same('an account whose allowance was last read two hours ago is not counted as having room', placer.pick(fresh, { exclude: rest, roomy: true }), null)
      same('but still takes work when nobody else can', placer.pick(fresh, { exclude: rest })?.id, stale.id)
      h.accounts.usage.set(stale.id, keep)
      same('read again, it has room', placer.pick(fresh, { exclude: rest, roomy: true })?.id, stale.id)
    } else check('the demo account reports its allowance', false)

    // A sign-in check that gives no answer does not sign a working account out.
    const accountsSrc = fs.readFileSync(path.join(process.cwd(), 'src/main/accounts.ts'), 'utf8')
    check('a sign-in check with no readable answer keeps a ready account ready', /resolve\(null\)/.test(accountsSrc) && /if \(!auth\) \{\s*if \(prev\?\.state === 'ready'\) this\.setStatus\(\{ \.\.\.prev, checkedAt: Date\.now\(\) \}\)/.test(accountsSrc))
    check('an account that reports no allowance counts as half left when a new lead is chosen', /Math\.min\(b\.session\?\.left \?\? 0\.5, b\.weekly\?\.left \?\? 0\.5\)/.test(src))
    for (const ch of [fresh, busyChat]) await h.stop(ch.id)
    await h.stop(chat.id)
  } finally {
    await h.dispose()
  }
}
