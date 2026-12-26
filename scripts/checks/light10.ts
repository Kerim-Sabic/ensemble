// 10.0 "every agent starts light and has the current instructions": what an agent is told, when, and how much of it.
import type { Checks, Ctx } from './ctx'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import type { RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import fs from 'node:fs'
import path from 'node:path'
import { accountServices, asked, named, shelved, type Service } from '../../src/main/shelf'
import type { TeamTool } from '../../src/main/providers/types'
import { describeTool } from '../../src/shared/tools'

type Opts = Partial<RuntimeOptions>

/** What the Claude runtime hands its program, without starting one. */
function claudeSends(o: Opts, turns: string[]): string[] {
  const proto = ClaudeRuntime.prototype as unknown as { start(): void }
  const start = proto.start
  const sent: string[] = []
  proto.start = () => {}
  try {
    const rt = new ClaudeRuntime({ permission: 'auto', tools: [], host: { emit: (_: RuntimeEvent) => {} }, ...o } as unknown as RuntimeOptions)
    const inner = rt as unknown as { q: unknown; input: unknown }
    inner.q = { applyFlagSettings: async () => {}, interrupt: async () => {}, close: () => {} }
    inner.input = { push: (m: { message: { content: unknown } }) => void sent.push(String(m.message.content)), close: () => {} }
    for (const text of turns) rt.send({ text, origin: { kind: 'human' } } as TurnInput)
  } finally { proto.start = start }
  return sent
}

/** 1. A conversation that goes on is told its new briefing (the real program: pnpm claude:loopback briefing). */
async function briefings(c: Ctx): Promise<void> {
  const changed = claudeSends({ resumeId: 's', briefing: 'NEW ROLE', briefed: false }, ['/compact', 'one', 'two'])
  c.check('Claude: a changed briefing goes with the next words, once, and never in front of a typed command',
    changed[0] === '/compact' && /^<team-briefing>\nYour role or the team has changed[\s\S]*NEW ROLE[\s\S]*<\/team-briefing>\n\none$/.test(changed[1]!) && changed[2] === 'two')
  c.same('Claude: a conversation that knows its briefing is not told it again', claudeSends({ resumeId: 's', briefing: 'SAME', briefed: true }, ['one']), ['one'])
  c.same('Claude: a new conversation has it as its instructions', claudeSends({ briefing: 'FIRST' }, ['one']), ['one'])
  c.check('Claude: a quick answer has its short briefing for that reply only', /^<team-briefing>\nFor this reply only\./.test(claudeSends({ resumeId: 's', briefing: 'QUICK', passing: true }, ['hi'])[0]!))

  const { hub } = await c.freshHub('light10-brief')
  try {
    const h = hub as unknown as { session(chat: unknown, a: unknown): AgentSession & { briefReply?: unknown }; lead(chat: unknown): { id: string; provider: string } }
    const chat = hub.createChat({ cwd: c.work })
    const mate = hub.accounts.accounts.find((a) => a.provider === 'claude' && a.id !== h.lead(chat).id)!
    const built = (s: AgentSession): Opts => (hub.buildRuntime(s) as unknown as { o: Opts }).o
    const s = h.session(chat, mate)
    built(s)
    hub.onSessionId(s, 'conversation-1')
    c.check('The same role: nothing to tell again', built(s).briefed === true)
    chat.leadId = mate.id
    const led = built(s)
    c.check('A teammate who becomes the lead in its own conversation is told so', led.briefed === false && /the lead in Ensemble/.test(led.briefing || ''))
    c.check('And that once', built(s).briefed === true)
    Object.defineProperty(s, 'briefReply', { value: true, configurable: true })
    c.check('A quick answer in between is for one reply', built(s).passing === true)
    delete s.briefReply
    const after = built(s)
    c.check('And does not count as a new role afterwards', after.briefed === true && !after.passing)
  } finally { await hub.dispose() }
}

/** 2. Outside services: listed by name, open when somebody names one or the agent asks; nobody loses one. */
async function services(c: Ctx): Promise<void> {
  const dir = path.join(c.work, 'light10-account')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ mcpServers: { render: { command: 'x' }, posts: { url: 'https://mcp.buffer.com/mcp' } }, claudeAiMcpEverConnected: ['claude.ai PubMed', 'claude.ai Claude Docs'] }))
  const own = accountServices({ provider: 'claude', configDir: dir })
  c.same('An account is asked what it has: its own servers and its claude.ai services, social ones apart', own.map((s) => [s.id, s.name, s.from]), [['render', 'render', 'own'], ['claude.ai PubMed', 'PubMed', 'cloud'], ['claude.ai Claude Docs', 'Claude Docs', 'cloud']])
  c.same('Another provider has none of these', accountServices({ provider: 'chatgpt', configDir: dir }), [])
  const list: Service[] = [...own, { id: 'github', name: 'GitHub', from: 'team' }, { id: 'cloudflare-docs', name: 'Cloudflare docs', from: 'team' }]
  c.same('A service is open when the message names it, also inside an address', [named('Look at https://github.com/a/b/pull/3', list, true), named('Papers in PubMed, please', list, true), named('Which Cloudflare setting is it?', list, true)], [['github'], ['claude.ai PubMed'], ['cloudflare-docs']])
  c.same('Common words open nothing', named('Claude, write docs for the project, with nothing extra in githubby', list, true), [])
  c.same('One connected on claude.ai since is found by its name', [named('Put it in Figma', list, true), named('Put it in Figma', list, false), asked('gmail', list, true)?.id, asked('gmail', list, false)], [['claude.ai Figma'], [], 'claude.ai Gmail', null])
  c.same('Asked for by name, slug or tool name', ['PubMed', 'claude.ai PubMed', 'GITHUB', 'mcp__github__get_me', 'nope', ''].map((n) => asked(n, list, true)?.id ?? null), ['claude.ai PubMed', 'claude.ai PubMed', 'github', 'github', null, null])
  c.same('Closed: everything of the account; open: only the one asked for', [shelved(own, new Set()), shelved(own, new Set(['claude.ai PubMed'])), shelved(own, new Set(['render']))], [{ cloud: true, deny: ['render'] }, { cloud: false, deny: ['render', 'claude.ai Claude Docs'] }, { cloud: true, deny: [] }])

  const { hub } = await c.freshHub('light10-shelf')
  try {
    hub.connectorSave({ name: 'Ledger', slug: 'ledger', blurb: 'Bookings', spec: { kind: 'http', url: 'https://ledger.example/mcp' }, accounts: 'all', enabled: true } as never)
    const h = hub as unknown as { session(chat: unknown, a: unknown): AgentSession; lead(chat: unknown): { id: string }; host: { demo?: boolean }; assign(...a: unknown[]): unknown; toolsFor(s: AgentSession): TeamTool[]; services(a: unknown): Service[]; openIn(...a: unknown[]): Set<string> | null }
    const chat = hub.createChat({ cwd: c.work })
    const gpt = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    const s = h.session(chat, gpt)
    const tool = (): TeamTool | undefined => h.toolsFor(s).find((t) => t.name === 'open_service')
    c.check('Every connector is in the list, none is open at first', h.services(gpt).some((x) => x.id === 'ledger') && h.openIn(chat, gpt, true)?.size === 0 && !!tool())
    const brief = (hub as unknown as { brief(...a: unknown[]): string }).brief(chat, gpt, true)
    c.check('The briefing says what it is for and how to get it', brief.includes('- Ledger: Bookings') && brief.includes('`open_service`'))
    c.check('An agent without team tools, and an old conversation, keep them all', h.openIn(chat, gpt, false) === null)
    chat.sessions[gpt.id] = { providerSessionId: 'before-10' }
    c.check('A conversation from before keeps every service it had', h.openIn(chat, gpt, true) === null && !tool())
    delete chat.sessions[gpt.id]

    // A task that turns out to need one: the agent opens it, its program starts again, and the task has one report.
    const build = hub.buildRuntime.bind(hub)
    const turns: string[] = []
    let starts = 0
    hub.buildRuntime = ((session: AgentSession, run: never) => {
      if (session.account.id !== gpt.id) return build(session, run)
      starts++
      const emit = (e: unknown): void => (session as unknown as { emit(e: unknown): void }).emit(e)
      return {
        send(i: { text: string }) {
          turns.push(i.text)
          setTimeout(async () => {
            emit({ type: 'session', sessionId: 'task-conversation' })
            const said = turns.length === 1 ? String(await tool()!.run({ name: 'Ledger' })) : 'Outcome: done\nBooked.'
            emit({ type: 'turn-end', status: 'done', resultText: said, durationMs: 1 })
          }, 5)
        },
        interrupt: async () => {}, setPermission: async () => {}, dispose() {},
      } as never
    }) as typeof hub.buildRuntime
    const lead = h.lead(chat)
    h.assign(chat, lead, { to: gpt.name, title: 'Totals', brief: 'Add up the totals.', worktree: false })
    const task = () => hub.tasksOf(chat.id).find((t) => t.to === gpt.id)
    const end = Date.now() + 15000
    while (task()?.status !== 'done' && task()?.status !== 'failed' && Date.now() < end) await new Promise((r) => setTimeout(r, 20))
    c.check('A service opened in the middle of a task does not end it', task()?.status === 'done' && /^Outcome: done\nBooked/.test(task()?.result || ''), JSON.stringify([task()?.status, task()?.result]))
    c.same('It goes on in a program that has the service', [turns.length, starts, /<service-open>\nLedger is open now/.test(turns[1] || ''), chat.sessions[gpt.id]?.services], [2, 2, true, ['ledger']])
    c.check('Named in the message, it is open before the agent reads it', hub.openNamed(h.session(hub.createChat({ cwd: c.work }), gpt), { kind: 'user', text: 'Book it in Ledger', itemIds: [], origin: { kind: 'human' } }) === true)
  } finally { await hub.dispose() }
}

/** 3. The board: a list first, then the note that is wanted. */
async function board(c: Ctx): Promise<void> {
  const { hub } = await c.freshHub('light10-board')
  try {
    const h = hub as unknown as { session(chat: unknown, a: unknown): AgentSession; lead(chat: unknown): { id: string }; toolsFor(s: AgentSession): TeamTool[]; boardHint(chat: unknown): string; boardOf(id: string): { title: string; ts: number }[] }
    const chat = hub.createChat({ cwd: c.work })
    const tools = h.toolsFor(h.session(chat, h.lead(chat)))
    const call = async (name: string, args: object): Promise<string> => String(await tools.find((t) => t.name === name)!.run(args as Record<string, unknown>))
    c.same('An empty board says so', await call('board_read', {}), 'The team board is empty.')
    const long = `The port is 4117.\n${'A detail nobody else needs. '.repeat(120)}`
    for (let i = 1; i <= 14; i++) await call('board_post', { title: `Note ${i}`, text: long })
    await call('board_post', { title: 'API contract', text: '\n# \nPOST /orders returns 201.\nThe body is JSON.' })
    h.boardOf(chat.id).forEach((n, i) => { n.ts = Date.now() - (20 - i) * 60_000 })
    const list = await call('board_read', {})
    c.check('Without a title: every note in a line, with who, when and its first words, the latest first', list.split('\n').length === 16 && /^- "API contract" \(.+ago\): POST \/orders returns 201\.$/m.test(list) && list.indexOf('API contract') < list.indexOf('Note 14') && !list.includes('The body is JSON') && list.length < 1800, list.slice(0, 400))
    const one = await call('board_read', { title: ' "api Contract" ' })
    c.check('With a title: that note in full and no other', one.includes('The body is JSON.') && !one.includes('4117'))
    c.check('Note 1 is Note 1, not Note 10 to 14', (await call('board_read', { title: 'Note 1' })).split('## ').length === 2)
    const several = await call('board_read', { title: 'note' })
    c.check('A word that fits many gives the latest three and names the rest', several.split('## ').length === 4 && several.includes('Also: "Note 11"'))
    c.check('A title that is not there gives the list', /^Nothing is pinned as "Ports"\.\n\nPinned/.test(await call('board_read', { title: 'Ports' })))
    const hint = h.boardHint(chat)
    c.check('A task points at the titles, the latest twelve', hint.includes('"API contract"') && hint.includes('and 3 older') && !hint.includes('4117') && hint.length < 420, hint)
  } finally { await hub.dispose() }
}

/** 4. and 5. Text where it is used, and fewer tools: every ability is still there, and an old name still answers. */
async function tools(c: Ctx): Promise<void> {
  const { hub } = await c.freshHub('light10-tools')
  try {
    const h = hub as unknown as { session(chat: unknown, a: unknown): AgentSession; lead(chat: unknown): { id: string; provider: string }; toolsFor(s: AgentSession): TeamTool[]; givenTo(s: AgentSession, t: TeamTool[]): TeamTool[]; memberNotes(s: AgentSession, text: string, user: boolean): string; wants(s: AgentSession, t: string): void; brief(...a: unknown[]): string; assign(...a: unknown[]): unknown }
    hub.contextInDemo = true
    const chat = hub.createChat({ cwd: c.work })
    const lead = h.lead(chat)
    const s = h.session(chat, lead)
    const all = h.toolsFor(s)
    const given = h.givenTo(s, all)
    const get = (list: TeamTool[], n: string): TeamTool => list.find((t) => t.name === n)!
    const run = async (n: string, a: Record<string, unknown>, list = given): Promise<string> => { const r = await get(list, n).run(a); return typeof r === 'string' ? r : r.text }
    c.check('A lead reads at least eight tools fewer', given.length <= all.length - 8, `${all.length} -> ${given.length}: ${given.map((t) => t.name).join(' ')}`)
    const kept = new Set(['task_status', 'chat_history_search', 'skill_list', 'goal_set', 'goal_report', 'loop_start', 'loop_update', 'watch_start', 'watch_list', 'watch_stop', 'rate_work'])
    c.same('Nothing else went', all.filter((t) => !given.some((g) => g.name === t.name) && !kept.has(t.name)).map((t) => t.name), [])
    // Every input of every part is still there, by its name (a task's id is `task` now).
    const lost = [['roster', 'task_status'], ['memory_search', 'chat_history_search'], ['skill_read', 'skill_list'], ['goal', 'goal_set', 'goal_report'], ['loop', 'loop_start', 'loop_update'], ['watch', 'watch_start', 'watch_stop']]
      .flatMap(([m, ...of]) => of.flatMap((p) => Object.keys(get(all, p!).schema).filter((k) => !(k in get(given, m!).schema) && !(p === 'task_status' && k === 'id')).map((k) => `${p}.${k}`)))
    c.same('And no input of a part', lost, [])
    c.check('The roster names what is still out', /## Tasks\nNothing is out\./.test(await run('roster', {})))
    const mate = hub.accounts.accounts.find((a) => a.id !== lead.id && hub.accounts.isReady(a.id))!
    h.assign(chat, lead, { to: mate.name, title: 'Totals', brief: 'Add up the totals.', worktree: false })
    const id = hub.tasksOf(chat.id)[0]!.id
    c.check('With a task: that one', (await run('roster', { task: id })).includes('Totals') && /Still out:\n.*Totals/.test(await run('roster', {})))
    hub.cancelTask(chat.id, id)
    c.check('A goal is set and reported with one tool', /The goal is set/.test(await run('goal', { goal: 'Every test passes' })) && !!chat.goal && !/needs/.test(await run('goal', { state: 'working', note: 'Going' })))
    c.check('A form filled in halfway is answered, not run', /Not done: goal needs note/.test(await run('goal', { state: 'met' })))
    c.check('A loop starts, lists and ends with one tool', /^Loop \S+ is going/.test(await run('loop', { prompt: 'Look again', every_minutes: 10 })) && chat.loops?.length === 1 && /Look again/.test(await run('loop', {})))
    await run('loop', { id: chat.loops![0]!.id, stop: true, reason: 'Done' })
    c.check('And it ended', !chat.loops?.some((l) => l.status === 'running'), JSON.stringify(chat.loops))
    c.same('Watches list with nothing given; an unknown one is said', [await run('watch', {}), await run('watch', { id: 'none' })], [await run('watch_list', {}, all), 'No watch has that id.'])
    c.same('Notes and chats are one search', [await run('memory_search', { query: 'zzzz' }), await run('memory_search', { query: 'zzzz', in: 'chats' })], ['Nothing in memory matches that.', 'No earlier chat mentions that.'])
    c.check('Skills: the list, or one', await run('skill_read', {}) === await run('skill_list', {}, all) && /No skill in use is called "x"/.test(await run('skill_read', { name: 'x' })))
    c.same('The app shows a merged tool as what it did', [describeTool('mcp__team__loop', { stop: true }).done, describeTool('mcp__team__goal', { state: 'met' }).done, describeTool('mcp__team__roster', { task: 't1' }).done], ['Ended the loop', 'Reported the goal as met', 'Checked tasks'])

    chat.sessions[lead.id] = { providerSessionId: 'before-10' }
    const old = h.givenTo(s, all)
    c.same('A conversation from before keeps every name it knows', all.filter((t) => !old.some((g) => g.name === t.name)).map((t) => t.name), [])
    c.check('And an old name does what it did', (await run('task_status', { id }, old)).includes('Totals') && /It still works/.test(get(old, 'task_status').description) && !get(old, 'task_status').rare)
    delete chat.sessions[lead.id]

    const gpt = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    const g = h.session(chat, gpt)
    const names = (): string[] => h.givenTo(g, h.toolsFor(g)).map((t) => t.name)
    const before = names().includes('channel_study')
    h.wants(g, 'channel_study')
    c.same('The channel figures come with work on a channel', [before, names().includes('channel_study')], [false, true])

    // Text for a kind of work comes with that work.
    const member = h.brief(chat, gpt, true)
    const claude = hub.accounts.accounts.find((a) => a.provider === 'claude' && a.id !== lead.id)!
    const m = h.session(chat, claude)
    const brief = h.brief(chat, claude, true)
    c.check('A teammate is not given the drawing of charts or tools it does not have', ![member, brief].some((b) => /Charts, forms and small apps in a reply|collaboration\.|rate_work|task_status/.test(b)) && /never a helper of your own program/.test(member))
    const first = h.memberNotes(m, 'Which one is better?', true)
    c.check('It comes when the person writes to it, once', /## Charts, forms and small apps in a reply/.test(first) && h.memberNotes(m, 'And now?', true) === '')
    c.check('And the picture method with work to look at, once', /moodboard/.test(h.memberNotes(m, 'Redesign the landing page', false)) && h.memberNotes(m, 'Redesign the other page', false) === '' && h.memberNotes(s, 'Redesign the page', true) === '')
  } finally { await hub.dispose() }
}

const light10: Checks = async (c) => {
  await briefings(c)
  await services(c)
  await board(c)
  await tools(c)
}
export default light10
