// Checks for the intelligence fixes from the 2026-12-06 cost audit (the team's research notes,
// "Ensemble intelligence and cost audit"):
//   L0 usage and cost per turn, totalled per task and chat;
//   L1 a briefing that stays byte-identical while the chat changes (what changes rides with the turns);
//   L2 a fresh conversation, with a handover, when a task asks for another model;
//   L3 the loop guard and the per-task limits.
import { createHash } from 'node:crypto'
import type { Ctx } from './ctx'
import type { AgentSession } from '../../src/main/session'
import type { Chat, Item, Task } from '../../src/shared/types'
import { addUsage, costDelta, nextBase, usageLine, emptyTotal } from '../../src/shared/usage'
import { costOf } from '../../src/shared/prices'
import { taskUsageLine } from '../../src/shared/usage-report'
import { usedLine } from '../../src/shared/billing'
import { claudeUsage } from '../../src/main/providers/claude'
import { LoopWatch, callWords, limitsOf, overLimits, TASK_LIMITS } from '../../src/shared/runaway'
import { codexUsage } from '../../src/main/providers/codex'

const hash = (s: string): string => createHash('sha256').update(s).digest('hex')

export default async function intel(c: Ctx): Promise<void> {
  const { hub, check, same } = c
  const h = hub as unknown as Record<string, unknown>

  // ───────────── L0: usage and cost ─────────────
  {
    same('usage: a running cost total becomes each turn\'s share', [costDelta(0.3, 0), costDelta(0.75, 0.3), costDelta(0.75, undefined), costDelta(0.1, 0.3)], [0.3, 0.45, undefined, undefined])
    same('usage: the base only moves up, and zeros from a failed start are ignored', [nextBase(0.75, 0.3), nextBase(0, 0.3), nextBase(0.1, 0.3), nextBase(0.2, undefined)], [0.75, 0.3, 0.3, 0.2])
    const again = { chat: { sessions: { x: { costBase: 1 } } }, account: { id: 'x', provider: 'claude' }, state: { model: 'claude-opus-5-6' } } as unknown as AgentSession
    const used = { input: 1000, cacheWrite: 0, cacheRead: 10_000, output: 500 }
    const priced = [0.2, 0].map((costTotal) => hub.meter(again, { type: 'turn-end', costTotal, usage: used } as never)?.usd)
    same('usage: a total that started over leaves no turn without a figure, it is worked out from the tokens', priced, [costOf(used, 'claude-opus-5-6'), costOf(used, 'claude-opus-5-6')])
    const t = addUsage(addUsage(undefined, { input: 100, cacheWrite: 2000, cacheRead: 30000, output: 500, usd: 0.05 }), { input: 50, cacheWrite: 0, cacheRead: 32000, output: 300 })
    same('usage: totals add by kind, and a turn without a cost counts as unpriced', [t.turns, t.input, t.cacheWrite, t.cacheRead, t.output, t.usd, t.unpriced], [2, 150, 2000, 62000, 800, 0.05, 1])
    // The person's line and the lead's: both with the tokens, the cost, and the turn that had none.
    check('usage: one readable line with the cached share and the cost', [taskUsageLine(t), usedLine(t)].every((l) => /2 turns/.test(l) && /% cached/.test(l) && /\$0\.05/.test(l) && /1 turn without a dollar figure/.test(l)), taskUsageLine(t) + ' | ' + usedLine(t))
    same('usage: nothing used reads as nothing', [usageLine(undefined), usageLine(emptyTotal()), taskUsageLine(emptyTotal()), usedLine(undefined)], ['', '', '', ''])
    same(
      'usage: Claude\'s per-turn usage is read by kind',
      claudeUsage({ input_tokens: 12, cache_creation_input_tokens: 3400, cache_read_input_tokens: 41000, output_tokens: 820 }),
      { input: 12, cacheWrite: 3400, cacheRead: 41000, output: 820 },
    )
    same('usage: an empty Claude usage is no usage', claudeUsage({ input_tokens: 0, output_tokens: 0 }), undefined)
    // OpenAI counts cached input inside input_tokens.
    same('usage: Codex\'s cached input is taken out of its input, and steered runs add up', codexUsage({ input_tokens: 5000, cached_input_tokens: 4000, cache_write_input_tokens: 0, output_tokens: 300 }, { input: 10, cacheWrite: 0, cacheRead: 0, output: 5 }), { input: 1010, cacheWrite: 0, cacheRead: 4000, output: 305 })

    // The scripted team reports usage like the real programs: a turn fills in its row, its chat and its task.
    const chat = hub.createChat({ cwd: c.work, title: 'Usage check' })
    hub.send({ chatId: chat.id, to: c.leadId, text: 'Write a short tagline for a bakery.' })
    await c.until('the lead to answer', () => c.idle(chat), 60_000)
    const turns = c.rows(chat).filter((i): i is Extract<Item, { kind: 'turn' }> => i.kind === 'turn')
    const last = turns[turns.length - 1]
    check('usage: the reply\'s row carries tokens by kind', !!last?.usage && last.usage.cacheRead >= 0 && last.usage.output > 0 && last.usage.input > 0, JSON.stringify(last?.usage))
    const lead = hub.accounts.get(c.leadId)
    if (lead?.provider === 'claude') check('usage: a Claude turn carries its cost, worked out from the running total', typeof last?.usage?.usd === 'number' && last.usage.usd > 0, JSON.stringify(last?.usage))
    const live = (h.chats as Map<string, Chat>).get(chat.id)
    check('usage: the chat adds its turns up', !!live?.usage && live.usage.turns >= 1 && live.usage.output > 0, JSON.stringify(live?.usage))
    // A task's turns are added to the task, and the lead is told what it used with the report.
    const mate = hub.accounts.accounts.find((a) => a.id !== c.leadId && a.enabled && !a.spawned)
    if (mate && lead) {
      const reply = (h.assign as (chat: Chat, from: unknown, args: { to: string; title: string; brief: string }) => string).call(hub, live!, lead, { to: mate.name, title: 'Tagline variants', brief: 'Write three tagline variants for the bakery and report them.' })
      const id = /\b(t\d+)\b/.exec(reply)?.[1]
      await c.until('the task to finish', () => hub.tasksOf(chat.id).some((t) => t.id === id && t.status !== 'running' && t.status !== 'queued'), 60_000)
      const task = hub.tasksOf(chat.id).find((t) => t.id === id) as Task | undefined
      check('usage: a task adds up what its turns used', !!task?.usage && task.usage.turns >= 1 && task.usage.output > 0, `${reply} / ${JSON.stringify(task?.usage)}`)
      await c.until('the lead to read the report', () => c.idle(chat), 60_000)
      const told = c.rows(chat).some((i) => i.kind === 'peer' && (i as { taskId?: string }).taskId === id)
      check('usage: the report reaches the lead', told)

      // ───────────── L2: a new task on another model starts a fresh conversation ─────────────
      const session = (h.session as (chat: Chat, a: unknown) => AgentSession).call(hub, live!, mate)
      const leadSession = (h.session as (chat: Chat, a: unknown) => AgentSession).call(hub, live!, lead)
      const conv = h.convModel as Map<string, string>
      const tasksOf = h.convTask as Map<string, string>
      const fresh = (p: Record<string, unknown>): string | undefined => hub.freshStart(session, { origin: { kind: 'peer', name: lead.name }, itemIds: [], text: 'x', ...p } as never)
      const reset = (model: string, task: string): void => {
        live!.sessions[mate.id] = { providerSessionId: 'conv-1', costBase: 0 }
        conv.set(session.key, model)
        tasksOf.set(session.key, task)
      }
      reset('model-a', 'tPrev')
      same('fresh: the same model carries the conversation on', fresh({ kind: 'task', taskId: 'tNew1', run: { model: 'model-a' } }), undefined)
      reset('model-a', 'tPrev')
      same('fresh: a step down within a task carries it on', fresh({ kind: 'task', taskId: 'tNew2', run: { model: 'model-b' }, stepped: true }), undefined)
      reset('model-a', 'tSame')
      same('fresh: the same task again (an escalation) carries it on', fresh({ kind: 'task', taskId: 'tSame', run: { model: 'model-b' } }), undefined)
      reset('model-a', 'tPrev')
      same('fresh: a note or a question is never a fresh start', fresh({ kind: 'team', run: { model: 'model-b' } }), undefined)
      live!.sessions[lead.id] = { providerSessionId: 'lead-conv', costBase: 0 }
      conv.set(leadSession.key, 'model-a')
      same('fresh: the lead keeps its conversation with the person', hub.freshStart(leadSession, { kind: 'task', taskId: 'tLead', run: { model: 'model-b' }, origin: { kind: 'human' }, itemIds: [], text: 'x' } as never), undefined)
      reset('model-a', 'tPrev')
      const handover = fresh({ kind: 'task', taskId: 'tNew3', run: { model: 'model-b' } })
      check('fresh: a new task on another model starts fresh, with its earlier tasks handed over', typeof handover === 'string' && /<handover>/.test(handover) && /Tagline variants/.test(handover), String(handover))
      check('fresh: the old conversation is let go, so the new one is not resumed', !live!.sessions[mate.id])

      // End to end: a task on another model runs and reports on the scripted team.
      const models = ((h.choices as (a: unknown) => { value: string }[]).call(hub, mate) || []).map((m) => m.value).filter(Boolean)
      if (models.length >= 2) {
        const r2 = (h.assign as (chat: Chat, from: unknown, args: { to: string; title: string; brief: string; model?: string }) => string).call(hub, live!, lead, { to: mate.name, title: 'Slogan in German', brief: 'Translate the best tagline into German and report it.', model: models[models.length - 1] })
        const id2 = /\b(t\d+)\b/.exec(r2)?.[1]
        await c.until('the task on another model to finish', () => hub.tasksOf(chat.id).some((t) => t.id === id2 && t.status !== 'running' && t.status !== 'queued'), 60_000)
        same('fresh: a task on another model finishes and reports', hub.tasksOf(chat.id).find((t) => t.id === id2)?.status, 'done')
        await c.until('the lead to settle', () => c.idle(chat), 60_000)
      }
    }
  }

  // ───────────── L1: a briefing that does not change while the chat does ─────────────
  {
    const chat = hub.createChat({ cwd: c.work, title: 'Pricing page for the bakery' })
    const lead = hub.accounts.get(c.leadId)!
    const mate = hub.accounts.accounts.find((a) => a.id !== c.leadId && a.enabled && !a.spawned)
    const before = hub.briefingText(chat.id, c.leadId)
    const mateBefore = mate ? hub.briefingText(chat.id, mate.id) : ''

    // Someone becomes unavailable, a note is saved that fits the chat, an agent is started.
    const was = mate ? hub.accounts.statuses.get(mate.id) : undefined
    if (mate && was) hub.accounts.statuses.set(mate.id, { ...was, state: 'error' })
    const note = hub.memory.save({ title: 'Bakery prices', body: 'Prices on the bakery pricing page are shown with VAT included.', kind: 'fact', trust: 'user', scope: null, source: { by: 'you', at: Date.now() } }, 'you')
    ;(h.spawn as (chat: Chat, by: unknown, args: { name: string; role: string }) => string).call(hub, chat, lead, { name: 'Pricing helper', role: 'checks the numbers' })
    const after = hub.briefingText(chat.id, c.leadId)
    const mateAfter = mate ? hub.briefingText(chat.id, mate.id) : ''
    same('briefing: the lead\'s briefing is byte-identical after availability, memory and the team changed', hash(after), hash(before))
    if (mate) same('briefing: so is a teammate\'s', hash(mateAfter), hash(mateBefore))
    const told = hub.briefingFor(chat.id, c.leadId)
    check('briefing: what changed is told with the turn instead', /<team-now>/.test(told) && /Pricing helper/.test(told) && /<memory>/.test(told) && /VAT included/.test(told) && (!mate || new RegExp(`Not available right now: [^\\n]*${mate.name}`).test(told)), told.slice(-900))
    check('briefing: none of it is in the briefing itself', !/Pricing helper/.test(after) && !/VAT included/.test(after) && !/not available right now\)/.test(after))

    // Delivered with a turn only when it changed since the conversation was last told.
    const session = (h.session as (chat: Chat, a: unknown) => AgentSession).call(hub, chat, lead)
    hub.contextInDemo = true
    const first = hub.turnContext(session)
    const again = hub.turnContext(session)
    hub.memory.save({ title: 'Bakery hours', body: 'The bakery pricing page also lists opening hours.', kind: 'fact', trust: 'user', scope: null, source: { by: 'you', at: Date.now() } }, 'you')
    const changed = hub.turnContext(session)
    hub.contextInDemo = false
    check('briefing: the first turn carries what changed', !!first && /<memory>/.test(first))
    same('briefing: the next turn carries nothing when nothing changed', again, undefined)
    check('briefing: a change is carried again, once', !!changed && /opening hours/.test(changed))

    // The spawn tool's description no longer carries the room, so Ultra does not change the tool list.
    const describe = (): string => {
      const tools = (h.toolsFor as (s: AgentSession) => { name: string; description: string }[]).call(hub, session)
      return tools.find((t) => t.name === 'spawn_agent')?.description || ''
    }
    const plain = describe()
    hub.setUltra(chat.id, true)
    const ultra = describe()
    hub.setUltra(chat.id, false)
    check('briefing: spawn_agent reads the same with Ultra on and off', !!plain && plain === ultra, `${plain.length} vs ${ultra.length}`)

    if (mate && was) hub.accounts.statuses.set(mate.id, was)
    hub.forgetMemory(note.id)
  }

  // ───────────── L3: the loop guard and the task limits ─────────────
  {
    const w = new LoopWatch({ repeats: 3, failuresInRow: 5 })
    same('loop: the same failing call twice is not a loop yet', [w.record('Bash', { command: 'npm test' }, true), w.record('Bash', { command: 'npm test' }, true)], [null, null])
    check('loop: the third time it is, and says why', /the same command failed 3 times with the same input/.test(w.record('Bash', { command: 'npm test' }, true) || ''))
    w.reset()
    same('loop: different inputs, or a success, are not a loop', [w.record('Bash', { command: 'a' }, true), w.record('Bash', { command: 'b' }, true), w.record('Read', { file_path: 'x' }, false), w.record('Read', { file_path: 'x' }, false), w.record('Read', { file_path: 'x' }, false)], [null, null, null, null, null])
    w.reset()
    w.record('Edit', { file_path: 'a.ts', old_string: '1', new_string: '2' }, false)
    w.record('Edit', { new_string: '2', file_path: 'a.ts', old_string: '1' }, false)
    check('loop: the same edit three times is a loop even when it succeeds, whatever the key order', /a\.ts was given the same edit 3 times/.test(w.record('Edit', { old_string: '1', new_string: '2', file_path: 'a.ts' }, false) || ''))
    w.reset()
    const fails = [1, 2, 3, 4, 5].map((i) => w.record('Bash', { command: `try ${i}` }, true))
    check('loop: a long run of different failures stops too', fails.slice(0, 4).every((x) => x === null) && /5 steps in a row failed/.test(fails[4] || ''), JSON.stringify(fails))
    // ChatGPT reports a file change as a path and a kind, never the change: three edits to one file in a turn are ordinary work.
    w.reset()
    const chg = (after?: Record<string, string>) => ({ summary: 'Pricing.tsx', changes: [{ path: 'C:/proj/src/Pricing.tsx', kind: 'update' }], ...(after ? { after } : {}) })
    const spread = [chg({ 'C:/proj/src/Pricing.tsx': 'aaa' }), chg({ 'C:/proj/src/Pricing.tsx': 'bbb' }), chg({ 'C:/proj/src/Pricing.tsx': 'ccc' }), chg({ 'C:/proj/src/Pricing.tsx': 'ddd' })].map((i) => w.record('FileChange', i, false))
    same('loop: four different edits to the same file by ChatGPT are not a loop', spread, [null, null, null, null])
    w.reset()
    same('loop: file changes whose contents were not read back are never judged a repeat', [1, 2, 3, 4, 5, 6].map(() => w.record('FileChange', chg(), false)), [null, null, null, null, null, null])
    w.reset()
    const back = [chg({ 'C:/proj/src/Pricing.tsx': 'aaa' }), chg({ 'C:/proj/src/Pricing.tsx': 'aaa' }), chg({ 'C:/proj/src/Pricing.tsx': 'aaa' })].map((i) => w.record('FileChange', i, false))
    check('loop: the same contents three times is a loop, in plain words and with the file name, no tool name', back[0] === null && back[1] === null && back[2] === 'Pricing.tsx was left with the same contents 3 times, so the edits were not getting anywhere', String(back[2]))
    w.reset()
    const failedChg = [1, 2, 3].map(() => w.record('FileChange', chg(), true))
    check('loop: a file change that fails three times the same way is a loop, in words a person reads', failedChg[2] === 'the same file edit to Pricing.tsx failed 3 times with the same input', String(failedChg[2]))
    same('loop: tool names are put in plain words', [callWords('Bash'), callWords('Shell'), callWords('Edit', { file_path: 'C:/a/b.ts' }), callWords('FileChange', { changes: [{ path: 'a.ts' }, { path: 'b.ts' }, { path: 'c.ts' }] }), callWords('mcp__team__vault_read')], ['command', 'command', 'file edit to b.ts', 'file edit to a.ts, b.ts and 1 more', 'vault_read call'])
    const L = limitsOf({ steps: 10, minutes: 30, usd: 2 })
    same('limits: under every limit is fine', overLimits({ steps: 9, workedMs: 60_000, usd: 1.9 }, L), null)
    check('limits: steps, minutes and cost each stop a task, with the numbers', /10 tool steps/.test(overLimits({ steps: 10, usd: 0 }, L) || '') && /31 minutes/.test(overLimits({ steps: 0, workedMs: 31 * 60_000, usd: 0 }, L) || '') && /\$2\.50/.test(overLimits({ steps: 0, usd: 2.5 }, L) || ''))
    same('limits: nonsense in settings falls back to the defaults; a cost of 0 means no cost limit', [limitsOf({ steps: -3, repeats: 1 as number }).steps === TASK_LIMITS.steps, limitsOf({ repeats: 1 }).repeats, overLimits({ steps: 0, usd: 999 }, limitsOf({ usd: 0 }))], [true, TASK_LIMITS.repeats, null])

    // On the scripted team: a task whose turn the app stops ends as failed, and the lead is told why.
    const chat = hub.createChat({ cwd: c.work, title: 'Guard check' })
    const lead = hub.accounts.get(c.leadId)!
    const mate = hub.accounts.accounts.find((a) => a.id !== c.leadId && a.enabled && !a.spawned)
    if (mate) {
      const reply = (h.assign as (chat: Chat, from: unknown, args: { to: string; title: string; brief: string }) => string).call(hub, chat, lead, { to: mate.name, title: 'Long research', brief: 'Research bakery pricing in three cities and report.' })
      const id = /\b(t\d+)\b/.exec(reply)?.[1]
      await c.until('the task to start', () => hub.tasksOf(chat.id).some((t) => t.id === id && t.status === 'running'), 30_000)
      const session = (h.session as (chat: Chat, a: unknown) => AgentSession).call(hub, chat, mate)
      // The limit check sees a task that went past its steps.
      const task = hub.tasksOf(chat.id).find((t) => t.id === id)!
      const saved = task.steps, told = task.nearLimit
      task.steps = 10_000
      // One that was told of its limit is stopped past it. One never told is told first (checks/keep82).
      task.nearLimit = { to: session.account.id, at: Date.now(), what: 'tool steps', steps: 0 }
      check('limits: the hub sees a running task past its step limit', /tool steps/.test(hub.overLimit(session, { kind: 'task', taskId: id, origin: { kind: 'peer', name: lead.name }, itemIds: [], text: '' } as never) || ''))
      task.steps = saved
      task.nearLimit = told
      await session.halt('the same Bash call failed 3 times with the same input')
      await c.until('the stopped task to settle', () => hub.tasksOf(chat.id).some((t) => t.id === id && t.status !== 'running' && t.status !== 'queued'), 30_000)
      const after = hub.tasksOf(chat.id).find((t) => t.id === id)
      check('loop: the stopped task ends as failed, saying why and what to do', after?.status === 'failed' && /The app stopped this task because the same Bash call failed 3 times/.test(after.result || '') && /narrower brief/.test(after.result || ''), `${after?.status}: ${after?.result}`)
      await c.until('the lead to read it', () => c.idle(chat), 60_000)
      check('loop: the lead is told', c.rows(chat).some((i) => i.kind === 'peer' && (i as { taskId?: string }).taskId === id))
      check('loop: the stopped reply says so in its transcript', c.rows(chat, mate.id).some((i) => i.kind === 'notice' && /The app stopped this reply because/.test((i as { text?: string }).text || '')))
    }
  }
}
