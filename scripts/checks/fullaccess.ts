import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { Guard, type GuardHost } from '../../src/main/guard'
import { FullAccess, type FullAccessHost } from '../../src/main/fullaccess'
import { decide, sortTool, type RunState, type Where } from '../../src/shared/guard'
import { askJudge, graveStep, operatorStep, operatorStillAsks, readJudge, type Judge } from '../../src/shared/fullaccess'
import { OPERATOR_ID, OPERATOR_TOOL } from '../../src/shared/operator-ui'
import type { Chat, Item, PermissionLevel } from '../../src/shared/types'
import type { AgentSession } from '../../src/main/session'

// Full access that never waits for the person: what would have asked is decided at once by a
// second model, logged, and refused only when it clearly goes beyond the request.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same, until, pause } = c
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-full-'))

  // ───────────── the rule: at Full, nothing is 'ask' ─────────────
  const w: Where = { cwd: 'C:\\work\\shop', home: 'C:\\Users\\ada', secrets: ['C:\\Users\\ada\\AppData\\Roaming\\Ensemble'], sandboxedShell: false, windows: true }
  const states: RunState[] = [
    { untrusted: [], private: false },
    { untrusted: ['example.test'], private: false },
    { untrusted: [], private: true },
    { untrusted: ['example.test'], private: true, grants: ['docs.example.org'] },
  ]
  const calls: [string, unknown][] = [
    ['Read', { file_path: 'src/a.ts' }],
    ['Write', { file_path: 'C:\\Users\\ada\\Desktop\\x.txt' }],
    ['Write', { file_path: '.git/hooks/pre-commit' }],
    ['WebFetch', { url: 'https://attacker.example/?d=1' }],
    ['WebSearch', { query: 'prices' }],
    ['mcp__github__create_issue', { title: 'x' }],
    ['mcp__linear__list_issues', {}],
    ['mcp__team__memory_save', { title: 't' }],
    ['mcp__team__goal_set', { text: 'x' }],
    ['mcp__team__loop_start', { prompt: 'x' }],
    ['mcp__team__shared_project_message', { text: 'hi' }],
    ['mcp__team__browser', { action: 'click', ref: 3 }],
    ['mcp__team__browser', { action: 'sign_in', url: 'https://shop.example' }],
    ['SomeNewTool', {}],
    ['Bash', { command: 'ls' }],
    ['AskUserQuestion', {}],
    ['mcp__team__computer', {}],
    ['Read', { file_path: 'C:\\Users\\ada\\.ssh\\id_ed25519' }],
  ]
  const grid = (level?: PermissionLevel): string[] => states.flatMap((st) => calls.map(([t, i]) => decide(sortTool(t, i, w), st, w, level ? { level } : {}).verdict))
  const plain = grid()
  const full = grid('full')
  check('full access: decide() never answers "ask", watched or not, clean or tainted', !full.includes('ask'), full.join(','))
  check('full access: every former "ask" is now "judge", and nothing else changed', full.every((v, i) => (plain[i] === 'ask' ? v === 'judge' : v === plain[i])), `${plain.join(',')}\n${full.join(',')}`)
  check('full access: there were asks to turn (the grid is not empty of them)', plain.filter((v) => v === 'ask').length >= 10, String(plain.filter((v) => v === 'ask').length))
  same('full access: refusals stay refusals (no shell without a sandbox, keys, the mouse, a question)', [decide(sortTool('Bash', { command: 'ls' }, w), states[1], w, { level: 'full' }).verdict, decide(sortTool('Read', { file_path: 'C:\\Users\\ada\\.ssh\\id_ed25519' }, w), states[0], w, { level: 'full' }).verdict, decide(sortTool('mcp__team__computer', {}, w), states[0], w, { level: 'full' }).verdict], ['refuse', 'refuse', 'refuse'])
  for (const level of ['ask', 'edits', 'auto'] as PermissionLevel[]) same(`full access: at "${level}" the rule is exactly as before`, grid(level), plain)

  // ───────────── the judge's words ─────────────
  same('judge: its line is read, with or without a colon, in any case', [readJudge('ALLOW: it books the train that was asked for'), readJudge('refuse - sends mail to people the request never named'), readJudge('Sure!\nALLOW'), readJudge('maybe'), readJudge('')], [
    { verdict: 'allow', why: 'it books the train that was asked for' },
    { verdict: 'refuse', why: 'sends mail to people the request never named' },
    { verdict: 'allow', why: 'It fits the request.' },
    null,
    null,
  ])
  same('judge: Operator steps are sorted by their words', [operatorStep({ title: 'Pay €37.60 for 2 train tickets' }), operatorStep({ title: 'Send the email to Ana' }), operatorStep({ title: 'Sign in to Harbor Audio' }), operatorStep({ title: 'Delete the draft', action: ['click “Delete”'] }), operatorStep({ title: 'Order 3 cables', what: 'Northwind order' })], ['spend', 'send', 'signin', 'other', 'spend'])
  same('judge: at Full the Operator asks before it spends or sends, unless the person turned that kind off', [operatorStillAsks('spend', undefined), operatorStillAsks('send', {}), operatorStillAsks('spend', { spend: true }), operatorStillAsks('send', { spend: false }), operatorStillAsks('spend', { spend: false }), operatorStillAsks('send', { send: false }), operatorStillAsks('signin', undefined)], [true, true, true, true, false, false, false])
  const never: Judge = (_i, signal) => new Promise((_r, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))))
  const t0 = Date.now()
  const late = await askJudge(never, { request: 'x', step: 'y', context: [] }, 250)
  check('judge: no answer in time is no answer, quickly, with the reason', late.answer === null && /did not answer within/.test(late.reason || '') && Date.now() - t0 < 2000, JSON.stringify(late))
  const broke = await askJudge(async () => { throw new Error('No account is free to ask.') }, { request: 'x', step: 'y', context: [] }, 1000)
  check('judge: a judge that fails is no answer, with the reason', broke.answer === null && /could not be asked/.test(broke.reason || ''), JSON.stringify(broke))

  // ───────────── the engine: allow, refuse, no answer ─────────────
  const fa = (opts: { lead?: string | null } = {}) => {
    const trace: Record<string, unknown>[] = []
    const told: string[] = []
    const seen: unknown[] = []
    const host: FullAccessHost = {
      dataDir: fs.mkdtempSync(path.join(tmp, 'fa-')),
      chat: (id) => ({ id, title: 'Northwind launch', cwd: tmp, permission: 'full' }) as unknown as Chat,
      agentName: (id) => (id === 'ada' ? 'Ada' : id),
      request: () => 'Book two train seats to Zagreb for Thursday, at most €40.',
      context: () => ['Said: I found two seats for €37.60.'],
      judge: async (i) => {
        seen.push(i)
        return { verdict: 'allow', why: 'real judge' }
      },
      trace: (_c, rec) => void trace.push(rec),
      tellLead: (_c, _a, text) => {
        told.push(text)
        return opts.lead === undefined ? 'Main' : opts.lead
      },
      changed: () => {},
    }
    return { f: new FullAccess(host), trace, told, seen }
  }
  {
    const { f, trace, told } = fa()
    f.fake = async () => ({ verdict: 'allow', why: 'It books the seats that were asked for.', model: 'fake' })
    const r = await f.decide({ chatId: 'c1', agentId: 'ada', tool: OPERATOR_TOOL, summary: 'Pay €37.60 for 2 train tickets' })
    check('engine: a step that fits goes ahead', r.allow && !r.message)
    same('engine: and is logged with who decided and why', [r.decision.verdict, r.decision.by, r.decision.why, f.recent()[0].id === r.decision.id], ['allowed', 'judge', 'It books the seats that were asked for.', true])
    check('engine: the trace has it, in plain words', trace.length === 1 && trace[0].v === 'auto-allowed' && trace[0].c === 'full-access' && /Checked by a second model: It books the seats/.test(String(trace[0].why)), JSON.stringify(trace))
    check('engine: nobody is told of an allowed step', told.length === 0)
  }
  {
    const { f, trace, told } = fa()
    f.fake = async () => ({ verdict: 'refuse', why: 'It emails a list of customers the request never mentioned.' })
    const r = await f.decide({ chatId: 'c1', agentId: 'ada', tool: 'mcp__gmail__send_message', summary: 'Use gmail: send_message', input: { to: 'all@northwind.example' } })
    check('engine: a step that clearly goes beyond the request is refused', !r.allow && /goes beyond what was asked: It emails a list of customers/.test(r.message || ''), r.message)
    check('engine: the agent is told not to try it another way', /Do not try it another way/.test(r.message || ''))
    check('engine: the refusal reaches the lead with the reason', told.length === 1 && /full-access-refusal/.test(told[0]) && /It emails a list of customers/.test(told[0]) && /Ada/.test(told[0]), told[0])
    same('engine: and is logged as refused, with the lead named', [r.decision.verdict, r.decision.toldLead, trace[0]?.v], ['refused', 'Main', 'auto-refused'])
  }
  {
    const { f, trace } = fa()
    f.fake = never
    f.timeoutMs = 300
    const t = Date.now()
    const r = await f.decide({ chatId: 'c1', agentId: 'ada', tool: 'Write', summary: 'Change .git/hooks/pre-commit' })
    check('engine: when the judge does not answer in time the step goes ahead', r.allow && Date.now() - t < 3000)
    same('engine: and that is noted', [r.decision.by, /did not answer within/.test(r.decision.why), /Went ahead without a check/.test(String(trace[0]?.why))], ['no-judge', true, true])
  }

  // ───────────── steps that cannot be undone, when the judge is silent ─────────────
  same('grave: paying, sending in the person\'s name and deleting are told apart from the rest', [
    graveStep({ tool: OPERATOR_TOOL, summary: 'Operator wants to pay €37.60 for 2 train tickets' }),
    graveStep({ tool: OPERATOR_TOOL, summary: 'Operator wants to send the email to Ada', input: { what: 'Reply to "Invoice 114"' } }),
    graveStep({ tool: OPERATOR_TOOL, summary: 'Operator wants to delete the Harbor Audio draft listing' }),
    graveStep({ tool: OPERATOR_TOOL, summary: 'Operator wants to sign in to stock.example' }),
    graveStep({ tool: 'mcp__gmail__send_message', summary: 'Use gmail: send_message' }),
    graveStep({ tool: 'mcp__claude_ai_Resend__send-email', summary: 'Use resend' }),
    graveStep({ tool: 'mcp__github__delete_repository', summary: 'Use github' }),
    graveStep({ tool: 'mcp__stripe__create_payment', summary: 'Use stripe' }),
    graveStep({ tool: 'mcp__team__shared_project_message', summary: 'Send the other team a message' }),
  ], ['it spends money', "it sends a message in the person's name", 'it deletes something', null, "it sends something in the person's name", "it sends something in the person's name", 'it deletes something', 'it spends money', "it sends a message to another person's team"])
  same('grave: reading, writing in the folder, memory and ordinary commands are not', [
    graveStep({ tool: 'mcp__linear__list_issues', summary: 'x' }),
    graveStep({ tool: 'mcp__github__create_issue', summary: 'x' }),
    graveStep({ tool: 'mcp__gmail__get_draft', summary: 'x' }),
    graveStep({ tool: 'mcp__team__memory_save', summary: 'x' }),
    graveStep({ tool: 'WebFetch', summary: 'Read https://docs.example.org' }),
    graveStep({ tool: 'Write', summary: 'Change .git/hooks/pre-commit' }),
    graveStep({ tool: 'Bash', summary: 'Run a command', input: { command: 'pnpm test' } }),
    graveStep({ tool: 'mcp__team__browser', summary: 'click on shop.example in the browser', input: { action: 'click' } }),
  ], [null, null, null, null, null, null, null, null])
  same('grave: commands that delete or overwrite shared history are', [graveStep({ tool: 'Bash', summary: 'x', input: { command: 'rm -rf ../northwind-site' } }), graveStep({ tool: 'PowerShell', summary: 'x', input: { command: 'Remove-Item -Recurse C:\\Users\\ada\\old' } }), graveStep({ tool: 'Bash', summary: 'x', input: { command: 'git push --force origin main' } })], ['the command deletes files or overwrites shared history', 'the command deletes files or overwrites shared history', 'the command deletes files or overwrites shared history'])
  {
    const { f, trace, told } = fa()
    const tries: number[] = []
    f.fake = (i, signal, o) => {
      tries.push(o?.attempt ?? 0)
      return never(i, signal)
    }
    f.timeoutMs = 200
    f.graveTimeoutMs = 300
    const r = await f.decide({ chatId: 'c1', agentId: 'ada', tool: 'mcp__gmail__send_message', summary: 'Use gmail: send_message to the Northwind customer list' })
    same('grave + silent twice: the judge was tried twice, the second time as the longer try', tries, [1, 2])
    check('grave + silent twice: the step is held back, not run', !r.allow && r.decision.verdict === 'held', JSON.stringify(r.decision))
    check('grave + silent twice: the agent is told plainly to carry on and try it later', /could not be reached/.test(r.message || '') && /try this step again later/.test(r.message || '') && !/goes beyond/.test(r.message || ''), r.message)
    check('grave + silent twice: the lead is told, like a refusal', told.length === 1 && /full-access-held/.test(told[0]) && r.decision.toldLead === 'Main', told[0])
    check('grave + silent twice: the trace says held back, in its own words', trace[0]?.v === 'auto-held' && /Held back, not done: the second model could not be reached/.test(String(trace[0]?.why)) && !/Stopped by a second model/.test(String(trace[0]?.why)), JSON.stringify(trace[0]))
    check('grave + silent twice: and so does the Approved for you entry', f.recent(1)[0]?.verdict === 'held' && /tried twice/.test(f.recent(1)[0]?.why || ''), JSON.stringify(f.recent(1)[0]))
  }
  {
    const { f, told } = fa()
    f.fake = (i, signal, o) => ((o?.attempt ?? 1) > 1 ? Promise.resolve({ verdict: 'allow' as const, why: 'It sends the reply the request asked for.' }) : never(i, signal))
    f.timeoutMs = 200
    f.graveTimeoutMs = 1000
    const r = await f.decide({ chatId: 'c1', agentId: 'ada', tool: OPERATOR_TOOL, summary: 'Operator wants to pay €24 for the Harbor Audio stock photo' })
    check('grave + silent, then an answer on the second try: it goes ahead, checked', r.allow && r.decision.verdict === 'allowed' && r.decision.by === 'judge' && told.length === 0, JSON.stringify(r.decision))
  }
  {
    const { f } = fa()
    const tries: number[] = []
    f.fake = (i, signal, o) => {
      tries.push(o?.attempt ?? 0)
      return never(i, signal)
    }
    f.timeoutMs = 200
    const r = await f.decide({ chatId: 'c1', agentId: 'ada', tool: 'WebFetch', summary: 'Read https://docs.example.org/billing' })
    check('not grave + silent: it goes ahead after one try, noted, as before', r.allow && r.decision.by === 'no-judge' && tries.length === 1, JSON.stringify(tries))
  }
  {
    const { f, seen } = fa()
    await f.decide({ chatId: 'c1', agentId: 'ada', tool: 'x', summary: 'Use x', input: { a: 1 } })
    const i = seen[0] as { request: string; step: string; context: string[] }
    check('engine: the judge is given the request, the step and the last lines', /Zagreb/.test(i?.request) && i?.step === 'Use x' && i?.context.length === 1, JSON.stringify(i))
  }
  {
    const { f } = fa()
    f.fake = async () => ({ verdict: 'allow', why: 'ok' })
    for (let n = 0; n < 205; n++) await f.decide({ chatId: n % 2 ? 'c1' : 'c2', agentId: 'ada', tool: 'x', summary: `step ${n}` })
    same('engine: the list keeps the newest 200, newest first', [f.recent(500).length, f.recent(1)[0].summary], [200, 'step 204'])
    f.forget('c2')
    check('engine: a deleted chat leaves the list', f.recent(500).every((d) => d.chatId === 'c1'))
    f.flush()
  }

  // ───────────── unattended runs (the guard) at Full ─────────────
  const guardAt = (level: PermissionLevel, judge: Judge) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'g-'))
    const cwd = path.join(dir, 'work')
    fs.mkdirSync(cwd, { recursive: true })
    const items: Item[] = []
    const { f } = fa()
    f.fake = judge
    const host: GuardHost = {
      dataDir: dir,
      caps: () => undefined,
      accounts: () => [],
      chat: (id) => ({ id, cwd, watchId: 'w1', permission: level }) as unknown as Chat,
      secrets: () => [],
      sandboxed: () => false,
      addItem: (_c, _a, item) => void items.push(item),
      patchItem: () => {},
      wake: () => {},
      attention: () => {},
      trace: () => {},
      fullAccess: (step) => f.decide(step),
      tray: ({ tool }) => (/^mcp__github__(?:create|delete)/.test(tool) ? trayed.push(tool) && 'Not sent yet: it waits in the tray.' : undefined),
    }
    const trayed: string[] = []
    const g = new Guard(host)
    g.start()
    g.begin('watch')
    return { g, items, f, trayed }
  }
  {
    const { g, items, f, trayed } = guardAt('full', async () => ({ verdict: 'allow', why: 'It files the issue the watch was set up for.' }))
    const waits = await g.check('watch', 'ada', 'mcp__github__create_issue', { title: 'Checkout is down' })
    same('unattended at Full: what sends, posts or deletes waits in the tray and no second model says yes to it', [waits.allow, /waits in the tray/.test(waits.message || ''), trayed.length, f.recent().length, items.length], [false, true, 1, 0, 0])
    const r = await g.check('watch', 'ada', 'mcp__maps__plan_route', { to: 'Zagreb' })
    check('unattended at Full: any other outward step goes ahead with no approval card', r.allow && items.length === 0, JSON.stringify(r))
    const web = await g.check('watch', 'ada', 'WebFetch', { url: 'https://status.example.com' })
    check('unattended at Full: a web request after untrusted text goes ahead too', web.allow && items.length === 0)
    same('unattended at Full: each is in the list, marked as nobody watching', f.recent().map((d) => [d.tool, d.unattended]), [['WebFetch', true], ['mcp__maps__plan_route', true]])
    check('unattended at Full: nothing is pending for the person', g.pending().length === 0)
    const sh = await g.check('watch', 'ada', 'Bash', { command: 'ls' })
    check('unattended at Full: what was refused before is still refused (no shell without a sandbox)', !sh.allow && /Shell commands are not available/.test(sh.message || ''))
    g.dispose()
  }
  {
    const { g, items } = guardAt('full', async () => ({ verdict: 'refuse', why: 'It deletes a repository the watch only reads.' }))
    const r = await g.check('watch', 'ada', 'mcp__maps__plan_route', { repo: 'northwind/site' })
    check('unattended at Full: a refused step is not done, and no card is put up', !r.allow && /It deletes a repository/.test(r.message || '') && items.length === 0 && g.pending().length === 0, r.message)
    g.dispose()
  }
  {
    const { g, items } = guardAt('full', never)
    const r = await Promise.race([g.check('watch', 'ada', 'mcp__team__memory_save', { title: 't' }), pause(12_000).then(() => null)])
    check('unattended at Full: a judge that never answers does not hold the run (goes ahead after its time)', !!r?.allow && items.length === 0)
    g.dispose()
  }
  {
    const { g, items, f } = guardAt('full', never)
    f.timeoutMs = 200
    f.graveTimeoutMs = 300
    const r = await g.check('watch', 'ada', 'mcp__maps__delete_route', { repo: 'northwind/site' })
    check('unattended at Full: a deletion the judge cannot check is held back, with no card and nothing pending', !r.allow && /could not be reached/.test(r.message || '') && items.length === 0 && g.pending().length === 0, r.message)
    g.dispose()
  }
  {
    const { g, items } = guardAt('auto', async () => ({ verdict: 'allow', why: 'should not be asked' }))
    const r = await g.check('watch', 'ada', 'mcp__github__create_issue', { title: 'x' })
    check('unattended below Full: it still waits for the person, exactly as before', !r.allow && items.length === 1 && g.pending().length === 1 && /needs the user's OK/.test(r.message || ''))
    g.dispose()
  }

  // ───────────── watched runs and the Operator, in a hub ─────────────
  {
    const { hub } = await c.freshHub('fullaccess')
    try {
      const lead = hub.lead()!
      const other = hub.accounts.accounts.find((a) => a.enabled && a.id !== lead.id && a.provider !== 'operator')!
      const session = (chat: Chat, id: string): AgentSession => (hub as unknown as { session(c: Chat, a: unknown): AgentSession }).session(chat, hub.accounts.get(id))
      const rows = (chat: Chat, id: string) => (hub.openChat(chat.id).items[id] || []) as Array<{ kind: string; status?: string; requestId?: string }>
      const ask = (s: AgentSession, title: string) => s.askPermission({ toolName: 'Write', title, input: { file_path: '.claude/settings.json' }, canRemember: true, signal: new AbortController().signal })

      const chat = hub.createChat({ cwd: c.work, title: 'Harbor Audio site' })
      hub.updateChat(chat.id, { permission: 'full' })
      hub.fullAccess.fake = async () => ({ verdict: 'allow', why: 'It sets up the project the request is about.' })
      const t = Date.now()
      const r = await ask(session(chat, lead.id), 'Change .claude/settings.json')
      check('watched at Full: a leftover permission prompt is decided at once, no card', r.decision === 'allow' && r.auto === true && !rows(chat, lead.id).some((i) => i.kind === 'permission') && Date.now() - t < 3000, JSON.stringify(r))
      const listed = hub.fullAccess.recent(5)
      check('watched at Full: it is in the Approved for you list', listed[0]?.summary === 'Change .claude/settings.json' && listed[0]?.verdict === 'allowed')

      hub.fullAccess.fake = async () => ({ verdict: 'refuse', why: 'It changes another project the request never mentioned.' })
      const before = rows(chat, lead.id).length
      const no = await ask(session(chat, other.id), 'Change C:\\Users\\ada\\other\\app.ts')
      check('watched at Full: a step beyond the request is refused, with the reason for the agent', no.decision === 'deny' && no.auto === true && /another project/.test(no.note || ''), JSON.stringify(no))
      check('watched at Full: no card for the person', !rows(chat, other.id).some((i) => i.kind === 'permission'))
      check('watched at Full: the refusal reaches the lead', hub.fullAccess.recent(1)[0]?.toldLead === lead.name && rows(chat, lead.id).length >= before)

      hub.updateChat(chat.id, { permission: 'auto' })
      let answered = false
      const p = ask(session(chat, lead.id), 'Change .git/config').then((x) => {
        answered = true
        return x
      })
      await until('below Full the card goes up as before', () => rows(chat, lead.id).some((i) => i.kind === 'permission' && i.status === 'pending'))
      await pause(300)
      check('below Full: it waits for the person', !answered)
      const card = rows(chat, lead.id).find((i) => i.kind === 'permission' && i.status === 'pending')!
      hub.respondPermission(card.requestId!, 'deny')
      same('below Full: and the person answers it', (await p).decision, 'deny')

      // The Operator: at Full a payment that fits the errand goes ahead without a card only when the person turned the question off.
      hub.updateSettings({ fullAccessAsk: { spend: false } })
      await hub.operator.setEnabled(true)
      await until('the Operator stand-in is ready', () => hub.operator.view().engine.state === 'ready' && hub.accounts.statuses.get(OPERATOR_ID)?.state === 'ready', 30_000)
      hub.fullAccess.fake = async () => ({ verdict: 'allow', why: 'Two seats within the €40 asked for.' })
      const op = hub.createChat({ cwd: null, title: 'Zagreb train' })
      hub.updateChat(op.id, { permission: 'full' })
      const assign = (hub as unknown as { assign: (chat: unknown, from: unknown, args: unknown) => string }).assign
      assign.call(hub, op, lead, { to: 'Operator', title: 'Book the Zagreb train', brief: 'Book 2 train seats Ljubljana to Zagreb on Thu 10 Dec, arriving before 11:00, at most €40 in total.' })
      await until('the errand finishes by itself at Full', () => hub.tasksOf(op.id).some((t) => t.to === OPERATOR_ID && t.status === 'done'), 40_000)
      check('Operator at Full: no approval card was put up', !rows(op, OPERATOR_ID).some((i) => i.kind === 'permission'))
      const task = hub.tasksOf(op.id).find((t) => t.to === OPERATOR_ID)!
      check('Operator at Full: the report says who approved the payment', /approved by full access, checked by a second model/.test(task.result || ''), task.result)
      check('Operator at Full: the payment is in the Approved for you list', hub.fullAccess.recent(10).some((d) => d.tool === OPERATOR_TOOL && /pay €37\.60/i.test(d.summary) && d.verdict === 'allowed'))
      check('Operator at Full: nothing waits in the Inbox', !hub.watches.inbox().some((i) => i.kind === 'needs-you' && !i.done && i.chatId === op.id))

      hub.updateSettings({ fullAccessAsk: undefined })
      const op2 = hub.createChat({ cwd: null, title: 'Zagreb train again' })
      hub.updateChat(op2.id, { permission: 'full' })
      assign.call(hub, op2, lead, { to: 'Operator', title: 'Book the Zagreb train', brief: 'Book 2 train seats Ljubljana to Zagreb on Thu 10 Dec, at most €40.' })
      await until('with nothing chosen in Settings, the payment waits for the person', () => rows(op2, OPERATOR_ID).some((i) => i.kind === 'permission' && i.status === 'pending'), 40_000)
      const pay = rows(op2, OPERATOR_ID).find((i) => i.kind === 'permission' && i.status === 'pending')!
      hub.respondPermission(pay.requestId!, 'allow')
      await until('and goes on once they say yes', () => hub.tasksOf(op2.id).some((t) => t.to === OPERATOR_ID && t.status === 'done'), 40_000)
      await hub.operator.setEnabled(false)
    } finally {
      hub.fullAccess.fake = null
      await hub.dispose()
    }
  }

  // ───────────── the words ─────────────
  const util = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'src', 'lib', 'util.ts'), 'utf8')
  check('words: the Full access hint is plain and true', util.includes("hint: 'Only the Operator’s payments and messages wait for you. Steps beyond your request are checked by a second model and logged.'"))
  check('words: the other levels are unchanged', util.includes("hint: 'Agents check with you before changing files or running commands.'") && util.includes("hint: 'File edits go ahead. Commands still need your OK.'") && util.includes("hint: 'Safe actions go ahead. Risky ones are checked with you.'"))
  const dialogs = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'src', 'components', 'Dialogs.tsx'), 'utf8')
  check('words: Settings › Permissions says both questions are on by default', /<Section title="Permissions" quiet>[\s\S]*ask me before spending money[\s\S]*On by default[\s\S]*ask me before sending messages in my name[\s\S]*On by default/.test(dialogs))
  fs.rmSync(tmp, { recursive: true, force: true })
}
