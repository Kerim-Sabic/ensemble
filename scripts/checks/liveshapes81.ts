import type { Ctx } from './ctx'
import type { Hub } from '../../src/main/hub'
import type { AgentSession } from '../../src/main/session'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import { CodexRuntime, openedPage } from '../../src/main/providers/codex'
import { GeminiRuntime } from '../../src/main/providers/gemini'
import { Hands } from '../../src/main/hands/hands'
import { blindSpots, eventText, phaseAt, studyLine, summary, type LiveStudy } from '../../src/shared/live-study'

// What the real programs were recorded to send (Claude Code, Codex and Gemini's CLI, December 2026, names and pages
// invented), through the real adapters, sessions and hub. No program is started, no model asked, no page opened.
type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const body = '# M\n\n## Steps\n\n1. Do the first thing [1].\n2. Do the second thing [1].\n\n## Checklist\n\n- [ ] first [1]\n'
const skill = (name: string, about: string): object => ({ name, description: `How to ${about}. Use it when testing.`, body, sources: ['Docs A, https://docs.example.com/a, 2026-01-01'] })

export async function shapes(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub } = await c.freshHub('liveshapes81')
  const inner = hub as unknown as Any
  const events: Any[] = []
  class Claude extends (ClaudeRuntime as Any) {
    start(): void { (this as Any).q = { interrupt: async () => {}, close() {} } }
    restart(): void { (this as Any).start() }
    on(m: unknown): void { (this as Any).onMessage(m) }
  }
  class Codex extends (CodexRuntime as Any) {
    makeThread(): unknown {
      return { runStreamed: async (_: unknown, o: { signal: AbortSignal }) => ({ events: (async function* () {
        while (!o.signal.aborted) {
          if (!events.length) { await c.pause(5); continue }
          const e = events.shift()
          yield e
          if (e.type === 'turn.completed') return
        }
      })() }) }
    }
  }
  class Gemini extends (GeminiRuntime as Any) {
    send(): void {}
    async interrupt(): Promise<void> { (this as Any).emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  }
  const runtimes = new Map<string, Any>()
  const accounts = inner.accounts
  if (!accounts.accounts.some((a: Any) => a.provider === 'gemini')) {
    accounts.accounts.push({ ...accounts.accounts[0], id: 'gem1', name: 'Gemini', provider: 'gemini', configDir: null })
    accounts.statuses.set('gem1', { id: 'gem1', state: 'ready' })
  }
  inner.buildRuntime = (s: AgentSession) => {
    const o = { account: s.account, configDir: null, cwd: c.work, permission: 'full', tools: inner.toolsFor(s, undefined), host: s.runtimeHost(), executable: 'none', briefing: '' }
    const r: Any = s.account.provider === 'claude' ? new (Claude as Any)(o) : s.account.provider === 'chatgpt' ? new (Codex as Any)(o) : new (Gemini as Any)(o)
    r.team = Object.fromEntries(o.tools.map((t: Any) => [t.name, t]))
    runtimes.set(s.key, r)
    return r
  }
  const learn = async (provider: string, topic: string, set: object = {}): Promise<{ chat: string; key: string; to: string; rt: Any; s: () => LiveStudy }> => {
    const a = accounts.accounts.find((x: Any) => x.provider === provider)
    const chat = hub.createChat({ cwd: c.work })
    Object.assign(hub.chats.get(chat.id)!, set, { leadId: a.id })
    hub.send({ chatId: chat.id, to: a.id, text: '/learn ' + topic })
    const key = `${chat.id}:${a.id}`
    await c.until('its program', () => runtimes.has(key))
    await c.pause(30)
    const id = hub.studies.list().find((x) => x.chatId === chat.id)!.id
    return { chat: chat.id, key, to: a.id, rt: runtimes.get(key), s: () => hub.studies.get(id)! }
  }

  // ───────────── Claude Code ─────────────
  let n = 0
  const as = (block: object, parent: string | null = null): object => ({ type: 'assistant', parent_tool_use_id: parent, message: { id: 'm' + ++n, role: 'assistant', content: [block] } })
  const back = (id: string, content: unknown, parent: string | null = null, is_error?: boolean): object => ({ type: 'user', parent_tool_use_id: parent, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } })
  const read = (rt: Any, url: string, out: string, parent: string | null = null): void => {
    const id = 'r' + ++n
    rt.on(as({ type: 'tool_use', id, name: 'WebFetch', input: { url, prompt: 'read' } }, parent))
    rt.on(back(id, out, parent))
  }
  const sys = (o: object): object => ({ type: 'system', session_id: 's', ...o })
  const task = { task_id: 'a642', task_type: 'local_agent', subagent_type: 'general-purpose', description: 'read pages' }
  const result = { type: 'result', subtype: 'success', is_error: false, num_turns: 3, result: 'Done.', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, total_cost_usd: 0 }
  /** The order recorded from the real program: the helper starts, the reply ends, and only then the helper reads. */
  const helper = (rt: Any): void => {
    rt.on(as({ type: 'tool_use', id: 't_2', name: 'Agent', input: { description: 'read pages', prompt: 'x', run_in_background: true } }))
    rt.on(sys({ subtype: 'background_tasks_changed', tasks: [task] }))
    rt.on(sys({ subtype: 'task_started', tool_use_id: 't_2', is_backgrounded: true, spawn_depth: 1, ...task }))
    rt.on(back('t_2', [{ type: 'text', text: 'Async agent launched successfully.' }]))
    rt.on(as({ type: 'text', text: 'Done.' }))
    rt.on(result)
  }
  const reports = (rt: Any): void => {
    rt.on(sys({ subtype: 'task_updated', task_id: task.task_id, patch: { status: 'completed' } }))
    rt.on(sys({ subtype: 'task_notification', task_id: task.task_id, tool_use_id: 't_2', status: 'completed', output_file: 'x', summary: 'Sub done.' }))
    rt.on(sys({ subtype: 'background_tasks_changed', tasks: [] }))
  }
  const one = await learn('claude', 'how to test webhooks')
  helper(one.rt)
  await c.pause(60)
  same('live study shapes: a helper left in the background keeps the study going after the reply', [one.s().state, one.s().why], ['running', undefined])
  read(one.rt, 'https://docs.example.com/a', 'Words of the page', 't_2')
  reports(one.rt)
  await c.pause(60)
  same('live study shapes: what it reads then is recorded', [one.s().state, one.s().sources.map((x) => [x.url, !!x.opened])], ['running', [['https://docs.example.com/a', true]]])
  await one.rt.team.skill_propose.run(skill('test-webhooks', 'test webhooks'))
  one.rt.on(as({ type: 'text', text: 'Done.' }))
  one.rt.on(result)
  await c.until('the study to end', () => one.s().state !== 'running', 8000)
  same('live study shapes: and the skill proposed once it reported back finishes the study', [one.s().state, phaseAt(one.s()), one.s().drafts.length], ['finished', 'learned', 1])

  const two = await learn('claude', 'how to test refunds')
  helper(two.rt)
  await c.pause(40)
  inner.sessions.get(two.key).recycle()
  await c.pause(40)
  same('live study shapes: a helper that can never come back ends it, and the reason says so', [two.s().state, /never reported back/.test(two.s().why || '')], ['failed', true])

  const three = await learn('claude', 'how to test invoices')
  helper(three.rt)
  await c.pause(40)
  await hub.stop(three.chat)
  read(three.rt, 'https://docs.example.com/late', 'Words', 't_2')
  await c.pause(60)
  same('live study shapes: Stop ends it with its helper, and nothing late is added', [three.s().state, three.s().sources.length], ['stopped', 0])

  const four = await learn('claude', 'how to test forms')
  for (const [u, out] of [['not', 'Not fetched: this is the link of an invitation'], ['off', 'Web fetch is not available here.'], ['http', 'The server returned HTTP 403 Forbidden.'], ['good', 'Error handling guide: use try and catch.']]) read(four.rt, `https://${u}.example.com/x`, out)
  same('live study shapes: a refusal in ordinary words is no page, and a page about errors is one', four.s().sources.map((x) => x.url), ['https://good.example.com/x'])

  // Words of the person's that join the reply under way, and a second study behind it.
  same('live study shapes: words can join this reply', hub.steer({ chatId: four.chat, to: four.to, text: 'Before that, what is the weather in Lisbon?' }), 'steered')
  read(four.rt, 'https://weather.example.com/lisbon', 'Sunny')
  same('live study shapes: a question asked in between is not part of the study', four.s().sources.length, 1)
  hub.send({ chatId: four.chat, to: four.to, text: '/learn how to bind books' })
  read(four.rt, 'https://docs.example.com/forms', 'Words')
  four.rt.steered.clear()
  four.rt.on(result)
  await c.pause(80)
  read(four.rt, 'https://books.example.com/a', 'Words')
  const both = hub.studies.list().filter((x) => x.chatId === four.chat).map((x) => [x.topic, hub.studies.get(x.id)!.sources.map((s) => s.url)])
  same('live study shapes: two studies in one chat each keep their own pages', both, [['how to bind books', ['https://books.example.com/a']], ['how to test forms', ['https://good.example.com/x', 'https://docs.example.com/forms']]])

  // ───────────── the check, answered late ─────────────
  const skills = inner.skills
  const judge = skills.judge.bind(skills)
  let answer: (v: unknown) => void = () => {}
  skills.judge = () => new Promise((r) => { answer = r })
  const slow = await learn('claude', 'how to test coupons')
  void slow.rt.team.skill_propose.run(skill('test-coupons', 'test coupons'))
  await c.pause(40)
  slow.rt.on(result)
  await c.pause(60)
  same('live study shapes: a check still at work when the reply ends is waited for', [slow.s().state, phaseAt(slow.s())], ['running', 'checking'])
  answer({ ok: true, said: 'Fine.', fix: [], by: 'Independent check' })
  await c.until('it to end', () => slow.s().state !== 'running', 8000)
  same('live study shapes: then it is learned, with no word of failing', [slow.s().state, slow.s().why, slow.s().events.some((e) => /never/.test(eventText(slow.s(), e)))], ['finished', undefined, false])
  const halted = await learn('claude', 'how to test gift cards')
  void halted.rt.team.skill_propose.run(skill('test-gift-cards', 'test gift cards'))
  await c.pause(40)
  await hub.stop(halted.chat)
  await c.pause(40)
  answer({ ok: true, said: 'Fine.', fix: [], by: 'Independent check' })
  await c.pause(400)
  same('live study shapes: passed after Stop, state, reason and line agree, and nothing is saved unasked', [halted.s().state, phaseAt(halted.s()), studyLine(summary(halted.s())).lead, halted.s().notes.length, summary(halted.s()).offer, /then passed/.test(halted.s().why || '')], ['finished', 'learned', 'Learned how to test gift cards', 0, 'save', true])
  skills.judge = judge

  // ───────────── a shared chat ─────────────
  const shared = await learn('claude', 'how to test parcels', { shared: { id: 'r1', role: 'host' } })
  await shared.rt.team.skill_propose.run(skill('test-parcels', 'test parcels'))
  await c.until('the offer', () => summary(shared.s()).offer, 8000)
  same('live study shapes: in a shared project the note waits for a yes', [phaseAt(shared.s()), shared.s().notes.length, summary(shared.s()).offer], ['learned', 0, 'save'])
  await hub.stop(shared.chat)

  // ───────────── Codex ─────────────
  const codex = await learn('chatgpt', 'how to test payments')
  const web = (id: string, action: object, query = ''): object[] => [{ type: 'item.started', item: { id, type: 'web_search', query: '', action: { type: 'other' } } }, { type: 'item.completed', item: { id, type: 'web_search', query, action } }]
  events.push(...web('i1', { type: 'search', query: 'checkout tests', queries: ['checkout tests', 'webhook retries'] }, 'checkout tests'), ...web('i2', { type: 'open_page', url: 'https://docs.example.com/a?access_token=abc123' }, 'https://docs.example.com/a?access_token=abc123'),
    ...web('i3', { type: 'open_page', url: 'https://down.example.com/gone' }), ...web('i4', { type: 'open_page' }), ...web('i5', { type: 'find_in_page', url: 'https://docs.example.com/b', pattern: 'x' }))
  await c.until('all of it', () => codex.s().sources.length === 3 && codex.s().people[0].unnamed, 5000)
  same('live study shapes: pages ChatGPT only says it opened are requested, not opened', [summary(codex.s()).opened, summary(codex.s()).requested, studyLine(summary(codex.s())).rest], [0, 3, '3 pages requested'])
  same('live study shapes: every search of one step is kept, and a page without an address stays unnamed', [codex.s().events.filter((e) => e.kind === 'search').map((e) => e.text), codex.s().people[0].unnamed], [['checkout tests', 'webhook retries'], 1])
  check('live study shapes: it says in words what requested means', blindSpots(codex.s()).some((x) => /not whether the page loaded/.test(x)))
  check('live study shapes: no key in the record', !/abc123/.test(JSON.stringify(codex.s())))
  same('live study shapes: Codex names a page only when it went to one', [
    openedPage({ query: 'x', action: { type: 'open_page', url: 'https://example.com/a' } }), openedPage({ query: 'https://example.com/a', action: { type: 'search', query: 'x' } }),
    openedPage({ query: 'https://example.com/a' }), openedPage({ action: { type: 'open_page' } }), openedPage({ action: { type: 'open_page', url: 'file:///etc/passwd' } }),
  ], [{ reading: true, opened: 'https://example.com/a' }, {}, {}, { reading: true }, { reading: true }])
  await hub.stop(codex.chat)

  // ───────────── Gemini ─────────────
  const gemini = await learn('gemini', 'how to test receipts')
  const act = (title: string, kind: string, rawInput: unknown, out: string, status = 'completed'): void => {
    const toolCallId = 'g' + ++n
    gemini.rt.update({ sessionUpdate: 'tool_call', toolCallId, title, kind, status: 'in_progress', rawInput })
    gemini.rt.update({ sessionUpdate: 'tool_call_update', toolCallId, status, content: [{ type: 'content', content: { type: 'text', text: out } }] })
  }
  act('Searching the web for "receipt tests"', 'search', undefined, 'results')
  act('Searching the web', 'fetch', { query: 'receipt layout' }, 'results')
  act('Search "receipt" in src', 'search', { pattern: 'receipt' }, 'src/a.ts')
  act('Fetching', 'fetch', { prompt: 'Compare https://one.example.com/a and https://two.example.com/b' }, 'Both pages')
  act('Fetching https://three.example.com/x', 'fetch', undefined, 'page')
  act('Fetching', 'fetch', {}, 'page')
  same('live study shapes: Gemini’s searches of the web are searches, and one through files is not', gemini.s().events.filter((e) => e.kind === 'search').map((e) => e.text), ['receipt tests', 'receipt layout'])
  same('live study shapes: each address of one step counts, and a page without a name stays without one', [gemini.s().sources.map((x) => x.url), gemini.s().people[0].unnamed], [['https://one.example.com/a', 'https://two.example.com/b', 'https://three.example.com/x'], 1])
  await hub.stop(gemini.chat)

  // ───────────── the video tool ─────────────
  const said = await (Hands.prototype as Any).watchVideo.call({ drivers: { video: {} }, canWatch: true, host: {} }, { chat: {} }, { url: 'https://www.youtube.com/@channel' })
  check('live study shapes: a refused video link is an error, not an answer', said?.isError === true && /one YouTube video/.test(said.text))
  await hub.dispose()
}
