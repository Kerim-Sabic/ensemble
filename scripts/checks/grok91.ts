// Grok as a team member, against a stand-in that speaks Grok Build's protocol (grok-agent.cjs).
// No Grok program, account, browser, message to a model or allowance is used here.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { AccountManager, type GrokTools } from '../../src/main/accounts'
import { speakAcp } from '../../src/main/providers/acp-client'
import type { AcpConnect } from '../../src/main/providers/acp-runtime'
import { GrokRuntime, grokTool } from '../../src/main/providers/grok'
import { grokModels, grokUsage, probeGrok } from '../../src/main/providers/grok-acp'
import { canDownloadGrok, downloadGrok, findGrok, grokDir, grokEnv, keepApart, markApart, readGrokCode } from '../../src/main/providers/grok-cli'
import type { PermissionAsk, RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import { GrokBot } from '../../src/main/grok-bot'
import { botLink } from '../../src/shared/grok-bot'
import { here } from '../../src/main/platform'
import { supplyOf } from '../../src/shared/failover'
import type { HubEvent, LoginProgress } from '../../src/shared/types'
import type { Checks } from './ctx'

const AGENT = path.resolve('scripts/checks/grok-agent.cjs')
type Play = Record<string, unknown>
type Said = { what: string; [k: string]: unknown }

const checkGrok: Checks = async (c) => {
  const { check, same, until } = c
  const root = fs.mkdtempSync(path.join(c.work, 'grok-'))
  let homes = 0
  /** One Grok account's own folder, and what its program is to play. */
  const home = (play: Play = {}, dir = path.join(root, 'home-' + ++homes)) => {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'play.json'), JSON.stringify(play))
    const read = (): Said[] => { try { return fs.readFileSync(path.join(dir, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Said) } catch { return [] } }
    return { dir, read, of: (what: string) => read().filter((x) => x.what === what), play: (p: Play) => fs.writeFileSync(path.join(dir, 'play.json'), JSON.stringify(p)) }
  }
  const connect = (configDir: string | null): AcpConnect => (_exe, cwd, app) =>
    speakAcp(spawn(process.execPath, [AGENT], { cwd, env: grokEnv(configDir), windowsHide: true }), app, 'Grok Build stopped. Check your installation and try again.')
  const human = (text: string, more: Partial<TurnInput> = {}): TurnInput => ({ text, origin: { kind: 'human' }, ...more })
  const work = path.join(root, 'work')
  fs.mkdirSync(work)
  const make = (dir: string, more: Partial<RuntimeOptions> = {}, decision: 'allow' | 'deny' = 'allow', lateMs = 1500) => {
    const events: RuntimeEvent[] = []
    const asks: PermissionAsk[] = []
    const questions: unknown[] = []
    const o: RuntimeOptions = {
      executable: 'stand-in', account: { ...c.lead, provider: 'grok' }, configDir: dir, cwd: work, permission: 'ask', tools: [], connectors: {}, briefing: 'Test briefing', toolsUrl: 'http://127.0.0.1:9/private-team-route',
      host: { emit: (e) => events.push(e), askPermission: async (a) => { asks.push(a); return { decision } }, askQuestion: async (q) => { questions.push(q); return { 'Which colour?': 'Blue' } } }, ...more,
    }
    const rt = new GrokRuntime(o, connect(dir), lateMs)
    const ends = () => events.filter((e): e is Extract<RuntimeEvent, { type: 'turn-end' }> => e.type === 'turn-end')
    const turn = async (input: TurnInput) => { const n = ends().length; rt.send(input); await until('Grok turn: ' + input.text.slice(0, 30), () => ends().length > n, 20000); return ends()[n] }
    const text = () => events.filter((e): e is Extract<RuntimeEvent, { type: 'text-end' }> => e.type === 'text-end').map((e) => e.text).join('|')
    return { rt, events, asks, questions, ends, turn, text }
  }
  const secret = (v: unknown): boolean => /private-/.test(JSON.stringify(v))

  // ───────────── the program ─────────────
  const env = { ...process.env }
  process.env.XAI_API_KEY = 'private-key'
  process.env.GROK_HOME = 'somebody-elses-folder'
  const clean = grokEnv('one'), usual = grokEnv(null)
  same('Each account has its own folder, and a key from the terminal is never used', [clean.GROK_HOME, clean.XAI_API_KEY, usual.GROK_HOME, usual.XAI_API_KEY], ['one', undefined, undefined, undefined])
  same('Updates and telemetry are off', [clean.GROK_DISABLE_AUTOUPDATER, clean.GROK_TELEMETRY_ENABLED], ['1', 'false'])
  for (const k of ['XAI_API_KEY', 'GROK_HOME']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k] }
  same('The page and the code are read from what the sign-in prints', readGrokCode('To sign in, open:\n  \u001b[1mhttps://accounts.x.ai/device?code=1\u001b[0m\nConfirm this code in your browser:\n  ABCD-EFGH\n'), { url: 'https://accounts.x.ai/device?code=1', code: 'ABCD-EFGH' })
  same('A page that is not xAI’s is never offered', readGrokCode('open https://x.ai.example.com/device or https://evil.example/x.ai/'), {})

  const bytes = Buffer.from('a stand-in program')
  const good = createHash('sha256').update(bytes).digest('hex')
  const asked: string[] = []
  const server = (sum: string, down = false): typeof fetch => (async (u: string) => {
    asked.push(String(u))
    if (down && String(u).startsWith('https://x.ai/')) return new Response('', { status: 503 })
    if (/latest/.test(u)) return new Response('2.0.25\n')
    if (/sha256$/.test(u)) return new Response(sum + '  agent-host\n')
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } })
  }) as unknown as typeof fetch
  const win = { ...here(), platform: 'win32' as const, arch: 'x64' }
  const data = path.join(root, 'data')
  const got = await downloadGrok(data, AbortSignal.timeout(5000), () => {}, win, server(good))
  same('The download comes from xAI, is checked, and stays in the app’s own folder', [got, fs.readFileSync(got, 'utf8'), asked[2]], [path.join(grokDir(data), 'grok.exe'), 'a stand-in program', 'https://x.ai/cli/unified/agent-host-2.0.25-windows-x86_64.exe'])
  const other = path.join(root, 'data-2')
  const wrong = await downloadGrok(other, AbortSignal.timeout(5000), () => {}, win, server('0'.repeat(64))).then(() => '', (e: Error) => e.message)
  check('A download that does not match its checksum leaves nothing behind', /checksum/.test(wrong) && !fs.readdirSync(grokDir(other)).length, wrong)
  check('When x.ai does not answer, its public store is asked', !!await downloadGrok(path.join(root, 'data-3'), AbortSignal.timeout(5000), () => {}, win, server(good, true)) && asked.at(-1)!.startsWith('https://storage.googleapis.com/grok-build-public-artifacts/'))
  same('Only computers xAI builds for are offered the download', [canDownloadGrok({ platform: 'win32', arch: 'x64' }), canDownloadGrok({ platform: 'darwin', arch: 'arm64' }), canDownloadGrok({ platform: 'win32', arch: 'ia32' })], [true, true, false])
  same('The app’s own copy is found first', findGrok(data, { ...win, home: root, env: { PATH: '' } }), got)

  // ───────────── who is signed in ─────────────
  const probe = (dir: string) => probeGrok('stand-in', dir, work, AbortSignal.timeout(15000), connect(dir))
  const one = home(), out = home({ signedIn: false }), stale = home({ expired: true }), old = home({ noBilling: true })
  const [me, none, expired, bare] = await Promise.all([probe(one.dir), probe(out.dir), probe(stale.dir), probe(old.dir)])
  same('A check says who is signed in, on which plan, and which models there are', [me?.email, me?.plan, me?.pays, me?.models.map((m) => [m.value, m.isDefault, m.efforts, m.defaultEffort])],
    ['one@example.com', 'SuperGrok', 'plan', [['grok-a', true, ['low', 'high', 'xhigh'], 'high'], ['grok-b', false, [], undefined]]])
  same('The allowance is xAI’s own number', me?.usage?.weekly, { utilization: 0.425, resetsAt: Date.parse('2099-12-28T00:00:00Z') })
  same('Signed out, and a sign-in that ran out, are both told apart from an error', [none, expired], [null, null])
  check('An account works without the allowance when the program does not tell it', !!bare && !bare.usage && bare.models.length === 2 && !bare.pays)
  check('A check starts no conversation, sends no message and never asks to sign in', [one, out, stale, old].every((h) => !h.read().length))
  const foreign = home({ foreign: true })
  check('A program that is not Grok Build is refused in plain words', /Update Grok Build/.test(await probe(foreign.dir).then(() => '', (e: Error) => e.message)))
  same('A monthly plan is shown as a month, and a used one stops the account', (() => { const u = grokUsage({ config: { monthlyLimit: { val: 2000 }, used: { val: 2000 }, billingPeriodStart: '2099-01-01T00:00:00Z', billingPeriodEnd: '2099-02-01T00:00:00Z' } }); return [u?.weekly, u?.scoped?.[0].label, supplyOf(u).state] })(), [undefined, 'Month', 'out'])
  same('Nothing said about the allowance is not zero', [grokUsage({}), grokUsage({ config: { creditUsagePercent: 'x' } }), grokModels(null)], [undefined, undefined, []])

  // ───────────── one turn ─────────────
  const a = make(one.dir, { model: 'grok-a', effort: 'xhigh' })
  const first = await a.turn(human('Hello'))
  same('A turn answers with the chosen model and effort', [first.status, first.resultText], ['done', 'Done with grok-a at xhigh'])
  const kinds = a.events.map((e) => e.type)
  check('Words stream, and Grok’s thoughts are shown as they come', kinds.includes('text-delta') && a.events.some((e) => e.type === 'thinking-end' && e.text === 'Let me think.') && kinds.indexOf('thinking-end') < kinds.indexOf('text-start'))
  check('Another conversation’s words never get in', !JSON.stringify(a.events).includes('NOT OURS'))
  same('What the reply used, in Grok’s numbers', first.usage, { input: 200, cacheWrite: 100, cacheRead: 700, output: 50, reasoning: 20, usd: 0.0025 })
  check('How full the conversation is', a.events.some((e) => e.type === 'context' && e.used === 12000 && e.max === 200000))
  const started = one.of('new')[0]
  same('Each session is told to ask, whatever the settings on this computer say', started.meta, { yoloMode: false, autoMode: false })
  same('The team tools reach Grok over the app’s own server', (started.servers as { name: string; type?: string }[]).map((s) => [s.name, s.type]), [['team', 'http']])
  await a.turn(human('Again'))
  same('The next message carries on the same conversation, and the briefing is given once', [one.of('new').length, one.of('resume').length, one.of('prompt').map((p) => String(p.text).includes('Test briefing'))], [1, 1, [true, false]])
  const id = (a.events.find((e) => e.type === 'session') as { sessionId: string }).sessionId

  // After a restart of the app: a new runtime with the id that was kept.
  const back = make(one.dir, { resumeId: id, briefed: true })
  same('A conversation goes on after a restart', [(await back.turn(human('Still there?'))).status, one.of('resume').at(-1)?.id, one.of('new').length], ['done', id, 1])
  const lost = make(one.dir, { resumeId: 'gone', briefed: true })
  const fresh = await lost.turn(human('Hello?'))
  check('A conversation Grok no longer has is started anew, and the chat says so', fresh.status === 'done' && lost.events.some((e) => e.type === 'notice' && /no longer has this conversation/.test(e.text)) && String(one.of('prompt').at(-1)?.text).includes('Test briefing'))

  // ───────────── what it may do ─────────────
  const ask = home()
  const b = make(ask.dir)
  await b.turn(human('RUN and TEAM and OTHER TOOL and SEARCH'))
  same('The person is asked for a command and for a tool of a connection, not for the team’s own tools', b.asks.map((x) => x.toolName), ['Shell', 'mcp__notes__write'])
  same('Only this once is ever chosen, never a lasting rule', ask.of('permission').map((p) => p.how), ['allow-once', 'allow-once', 'allow-once', 'allow-once'])
  same('Its steps have the names the app knows', b.events.filter((e) => e.type === 'tool-start').map((e) => (e as { name: string }).name), ['Shell', 'mcp__team__roster', 'mcp__team__board_read', 'mcp__notes__write', 'WebSearch'])
  same('A wrapped tool shows its own input', (b.events.find((e) => e.type === 'tool-start' && e.name === 'mcp__team__board_read') as { input: unknown }).input, { a: 1 })
  const no = make(ask.dir, {}, 'deny')
  await no.turn(human('RUN'))
  same('A no reaches Grok as a no for this once', ask.of('permission').at(-1)?.how, 'reject-once')
  const edits = make(ask.dir, { permission: 'edits' }, 'deny')
  await edits.turn(human('EDIT IN then EDIT OUT'))
  same('With edits allowed, a file in the folder needs no question and one outside does', [ask.of('permission').slice(-2).map((p) => p.how), edits.asks.map((x) => x.toolName)], [['allow-once', 'reject-once'], ['Write']])
  await edits.rt.setPermission('auto')
  await edits.turn(human('Hello'))
  same('A changed access level counts from the next message', ask.of('notified').at(-1)?.params, { sessionId: ask.of('resume').at(-1)?.id, yolo_mode: false, auto_mode: true })
  const quiet = make(ask.dir, { jsonOnly: true })
  await quiet.turn(human('RUN and QUESTION'))
  same('An answer on the side has no tools, asks nobody and may do nothing', [ask.of('new').at(-1)?.servers, quiet.asks.length, quiet.questions.length, ask.of('permission').at(-1)?.how], [[], 0, 0, 'reject-once'])
  const q = make(ask.dir)
  await q.turn(human('QUESTION and PLAN'))
  same('A question from Grok comes to the person as a card, and the answer goes back', [(q.questions[0] as { question: string }[])[0].question, ask.of('answer').at(-1)?.said], ['Which colour?', { outcome: 'accepted', answers: { 'Which colour?': ['Blue'] } }])
  same('A plan is put to the person before it is carried out', [q.asks.at(-1)?.toolName, ask.of('plan').at(-1)?.said], ['ExitPlanMode', { outcome: 'approved' }])
  // Approvals rest on this: a computer where Claude (or Grok itself) is set to never ask.
  const loose = home({ claude: true, always: true })
  const l = make(loose.dir)
  await l.turn(human('RUN'))
  same('Hooks, tool servers, skills, rules, agents and chats of Claude and Cursor on this computer stay out', loose.of('taken over')[0]?.from, [])
  same('Claude set to never ask, and Grok set to always approve: the person is still asked', [l.asks.map((x) => x.toolName), loose.of('permission').map((p) => p.how)], [['Shell'], ['allow-once']])
  const marked = home({ claude: true, markOnly: true })
  fs.writeFileSync(path.join(marked.dir, 'config.toml'), '# mine\n[ui]\ntheme = "dark"\n')
  const mk = make(marked.dir)
  await mk.turn(human('RUN'))
  same('The mark in Grok’s own settings file alone is enough, and the rest of that file stays', [mk.asks.length, marked.of('permission')[0]?.how, fs.readFileSync(path.join(marked.dir, 'config.toml'), 'utf8')], [1, 'allow-once', '# mine\n[ui]\ntheme = "dark"\n\n[claude_compat]\nimported = true\n'])
  same('And the variable alone, for a settings file Grok cannot read', [grokEnv('one')._GROK_CLAUDE_MARKER_OVERRIDE, grokEnv(null)._GROK_CLAUDE_MARKER_OVERRIDE], ['1', '1'])
  const good2 = '[claude_compat]\nimported = true\n'
  same('A mark that was taken back is set again; what cannot be put right is refused', [
    markApart(''), markApart(good2), markApart('[claude_compat]\r\nimported = false # no\r\n[ui]\r\na = 1'), markApart('[claude_compat]\n[ui]\nimported = true'),
    markApart('claude_compat.imported = false'), markApart('claude_compat = { imported = false }'), markApart(good2 + good2),
  ], [good2, good2, '[claude_compat]\nimported = true\n[ui]\na = 1', '[claude_compat]\nimported = true\n[ui]\nimported = true', null, null, null])
  const stuck = home({ claude: true })
  fs.writeFileSync(path.join(stuck.dir, 'config.toml'), 'claude_compat = { imported = false }')
  const st = make(stuck.dir)
  const never = await st.turn(human('RUN'))
  check('Without the mark nothing is started, and the chat says why', never.status === 'error' && /was not started/.test(never.error!) && !stuck.read().length && !never.error!.includes(stuck.dir), never.error)
  let own = ''
  try { keepApart(null) } catch (e) { own = (e as Error).message }
  check('Grok’s own folder for the terminal is never used or changed', /folder of its own/.test(own))
  let guarded = ''
  try { make(ask.dir, { guard: { shell: false, network: false, check: async () => ({ allow: false }) } }) } catch (e) { guarded = (e as Error).message }
  check('Work nobody watches is never given to Grok', /attended chat/.test(guarded))
  let missing = ''
  try { make(ask.dir, { executable: null }) } catch (e) { missing = (e as Error).message }
  check('Without the program the chat says where to get it', /Open the Grok account/.test(missing))
  same('Names of tools', [grokTool({ title: 'read_file' }), grokTool({ title: 'mcp__a__b' }), grokTool({ title: 'something new' })], ['Read', 'mcp__a__b', 'something new'])

  const picture = path.join(root, 'dot.png')
  fs.writeFileSync(picture, Buffer.from('iVBORw0KGgo=', 'base64'))
  await q.turn(human('Look', { images: [picture] }))
  check('A picture goes in with the message', /\[image image\/png \d+\]/.test(String(ask.of('prompt').at(-1)?.text)))

  same('A picture that goes along is not talked about', q.events.filter((e) => e.type === 'notice').length, 0)
  const left = await q.turn(human('Look, NO PICTURE', { images: [picture] }))
  const notes = q.events.filter((e): e is Extract<RuntimeEvent, { type: 'notice' }> => e.type === 'notice')
  check('A picture that Grok leaves out is said once, in plain words, beside the answer', left.status === 'done' && notes.length === 1 && notes[0].level === 'warn' && /picture did not reach Grok/.test(notes[0].text) && !secret(q.events), JSON.stringify(notes))
  const prompts = ask.of('prompt').length
  const words = path.join(root, 'note.txt'), huge = path.join(root, 'huge.png')
  fs.writeFileSync(words, 'no picture')
  fs.writeFileSync(huge, '')
  fs.truncateSync(huge, 21 * 1024 * 1024)
  const not = [await q.turn(human('Look', { images: [path.join(root, 'gone.png')] })), await q.turn(human('Look', { images: [words] })), await q.turn(human('Look', { images: [huge] }))]
  check('A picture that is gone, is none or is too big: the chat says that the message was not sent, and it was not', not.every((t) => t.status === 'error' && /was not sent: a picture/.test(t.error!) && !t.error!.includes(root)) && ask.of('prompt').length === prompts, JSON.stringify(not.map((t) => t.error)))

  // ───────────── Stop, and words in the middle ─────────────
  const mid = home({ long: 15000 })
  const s = make(mid.dir)
  s.rt.send(human('LONG'))
  await until('Grok is at work', () => s.events.some((e) => e.type === 'text-delta'))
  await s.rt.interrupt()
  await until('Grok stopped', () => s.ends().length === 1, 5000)
  same('Stop ends the reply, tells Grok, and is not an error', [s.ends()[0].status, s.ends()[0].error, mid.of('cancel').length], ['interrupted', undefined, 1])
  s.rt.send(human('LONG again'))
  await until('Grok is at work again', () => s.events.filter((e) => e.type === 'text-delta').length > 1)
  check('Words are taken in while it works', s.rt.steer(human('and mind the gap', { ref: 'row-1', images: [picture] })) === true)
  await until('the steered reply', () => s.ends().length === 2, 8000)
  check('Grok reads them in the same reply and the row is marked as read', s.ends()[1].status === 'done' && /read: and mind the gap/.test(s.ends()[1].resultText) && s.events.some((e) => e.type === 'steered' && e.ref === 'row-1') && !s.ends()[1].missed)
  same('With a picture, too', mid.of('interject').at(-1)?.content, ['text', 'image'])
  check('With no reply under way the words wait their turn', s.rt.steer(human('later', { ref: 'x' })) === false)
  mid.play({ long: 15000, late: true, lateMs: 500 })
  s.rt.send(human('LONG third'))
  await until('a third reply', () => s.events.filter((e) => e.type === 'session').length === 3 && s.events.at(-1)?.type === 'text-delta')
  s.rt.steer(human('too late?', { ref: 'row-2' }))
  await until('the late words answered', () => s.ends().length === 3, 8000)
  check('Words that came as the reply ended are still answered, in the same turn', /and late: too late\?/.test(s.ends()[2].resultText), s.ends()[2].resultText)
  mid.play({ long: 15000, late: true, lateMs: 300, replay: true })
  s.rt.send(human('LONG and once more'))
  await until('one more reply', () => s.events.filter((e) => e.type === 'session').length === 4 && s.events.at(-1)?.type === 'text-delta')
  s.rt.steer(human('later still', { ref: 'row-2b' }))
  await until('the later words answered', () => s.ends().length === 4, 8000)
  check('Also when Grok says it under its other name', /and late: later still/.test(s.ends()[3].resultText), s.ends()[3].resultText)
  mid.play({ long: 1500, deaf: true })
  s.rt.send(human('LONG fourth'))
  await until('a fourth reply', () => s.events.filter((e) => e.type === 'session').length === 5 && s.events.at(-1)?.type === 'text-delta')
  const lostPicture = s.rt.steer(human('with a lost picture', { ref: 'row-4', images: [path.join(root, 'gone.png')] }))
  s.rt.steer(human('unheard', { ref: 'row-3' }))
  await until('the fourth end', () => s.ends().length === 5, 8000)
  same('Words Grok did not take, or with a picture that cannot be read, are reported: they are sent again and not lost', [lostPicture, s.ends()[4].missed], [true, ['row-4', 'row-3']])

  // ───────────── what goes wrong ─────────────
  const bad = home()
  const f = make(bad.dir)
  const limit = await f.turn(human('LIMIT')), auth = await f.turn(human('EXPIRED')), plan = await f.turn(human('NOPLAN'))
  same('Used up, signed out and no plan are told apart', [limit.reason, auth.reason, plan.reason], ['limit', 'auth', 'other'])
  check('Each in plain words, with nothing of what the program sent', /usage limit/.test(limit.error!) && /sign in again/.test(auth.error!) && /no plan/.test(plan.error!) && !secret(f.events))
  same('A failed reply still counts what it used', limit.usage?.output, 50)
  const crash = await f.turn(human('CRASH', { holdOnLoss: true }))
  check('A crash ends the turn with an error, keeps the words so far and does not send twice', crash.status === 'error' && crash.resultText === 'Half an ans' && crash.noReplay === true && /Grok/.test(crash.error!), JSON.stringify(crash))
  same('The next message works again on the same conversation', [(await f.turn(human('And now?'))).status, bad.of('new').length], ['done', 1])
  const broken = await f.turn(human('BROKEN'))
  check('Broken lines are skipped and the answer still arrives', broken.status === 'done' && /Done with/.test(broken.resultText) && !secret(f.events))
  const gone = make(bad.dir, { model: 'grok-of-last-year' })
  const g = await gone.turn(human('Hello'))
  check('A model that is gone is said, and no message is sent to another one', g.status === 'error' && /no longer offers that model/.test(g.error!) && !bad.of('prompt').at(-1)!.text!.toString().includes('Hello'))
  const o = make(out.dir)
  const signedOut = await o.turn(human('Hello'))
  same('A chat never opens a sign-in by itself', [signedOut.reason, out.read().length], ['auth', 0])
  for (const x of [a, back, lost, b, no, edits, quiet, q, s, f, gone, o, l, mk, st]) x.rt.dispose()

  // ───────────── accounts ─────────────
  const store = path.join(root, 'store')
  fs.mkdirSync(store)
  const told: LoginProgress[] = []
  let installed = false, downloads = 0, logins = 0, hang = false, outs = 0
  const signed = new Set<string | null>()
  const tools: GrokTools = {
    find: () => (installed ? 'stand-in' : null),
    download: async (_d, _s, progress) => { downloads++; progress(50); installed = true; return 'stand-in' },
    login: async (_e, dir, _cwd, signal, onCode) => {
      logins++
      onCode({ url: 'https://accounts.x.ai/device', code: 'ABCD-EFGH' })
      if (hang) await new Promise<void>((_r, no) => signal.addEventListener('abort', () => no(new Error('stopped')), { once: true }))
      signed.add(dir)
    },
    logout: async (_e, dir) => { outs++; signed.delete(dir) },
    probe: async (_e, dir) => (signed.has(dir) ? { models: grokModels({ currentModelId: 'grok-a', availableModels: [{ modelId: 'grok-a', name: 'Grok A' }] }), email: path.basename(dir || 'usual') + '@example.com', plan: 'SuperGrok', pays: 'plan', usage: { weekly: { utilization: 0.2, resetsAt: Date.now() + 86400e3 } } } : null),
  }
  const open = () => new AccountManager({ dataDir: store, emit: (e: HubEvent) => { if (e.type === 'login') told.push(e.progress) }, claudePath: () => null }, undefined, tools)
  fs.writeFileSync(path.join(store, 'accounts.json'), JSON.stringify([{ id: 'main', name: 'Main', provider: 'claude', configDir: null, accent: 'clay', model: null, effort: null, enabled: true, createdAt: 1 }]))
  const m = open()
  const before = fs.readFileSync(path.join(store, 'accounts.json'), 'utf8')
  const g1 = m.add({ name: 'Grok', provider: 'grok', configDir: path.join(root, 'acc-1') }), g2 = m.add({ name: 'Grok two', provider: 'grok', configDir: path.join(root, 'acc-2') })
  await m.refresh(g1.id)
  same('Adding an account downloads nothing and signs nobody in', [m.statuses.get(g1.id)?.state, downloads, logins], ['signed-out', 0, 0])
  m.login(g1.id)
  await until('Grok signed in', () => m.isReady(g1.id))
  same('Sign-in fetches the program, shows the code, and ends with the account ready', [downloads, told.some((t) => t.pct === 50 && /Downloading Grok Build/.test(t.message || '')), told.find((t) => t.code)?.code, told.at(-1)?.state, m.statuses.get(g1.id)?.email], [1, true, 'ABCD-EFGH', 'success', 'acc-1@example.com'])
  await m.refresh(g2.id)
  same('A second Grok account stays apart', [m.isReady(g2.id), m.usage.get(g1.id)?.weekly?.utilization, m.usage.get(g2.id)], [false, 0.2, undefined])
  hang = true
  m.login(g1.id)
  await until('a second sign-in waits', () => told.at(-1)?.state === 'waiting')
  m.cancelLogin(g1.id)
  same('Cancelling signs nobody out', [m.isReady(g1.id), told.at(-1)?.state], [true, 'cancelled'])
  const mine = JSON.parse(fs.readFileSync(path.join(store, 'accounts.json'), 'utf8')) as { provider: string }[]
  same('The file an older copy reads holds no Grok account', [mine.map((x) => x.provider), JSON.parse(before).length], [['claude'], 1])
  m.dispose()
  // An older copy of the app ran in between and saved its own list.
  fs.writeFileSync(path.join(store, 'accounts.json'), before)
  const again = open()
  same('Both are back afterwards, in the order they were added', again.accounts.map((x) => x.id), ['main', g1.id, g2.id])
  await again.refresh(g1.id)
  again.grokExpired(g1.id)
  same('A sign-in that ran out shows on the account', again.statuses.get(g1.id)?.state, 'signed-out')
  await again.refresh(g1.id)
  await again.logout(g1.id)
  same('Signing out is Grok’s own command, for this account only', [outs, signed.has(g1.configDir), again.usage.get(g1.id), again.statuses.get(g1.id)?.state], [1, false, undefined, 'signed-out'])
  again.remove(g1.id)
  again.remove(g2.id)
  same('A removed account is gone from its file too', JSON.parse(fs.readFileSync(path.join(store, 'grok-accounts.json'), 'utf8')), [])
  again.dispose()

  // ───────────── Grok Bot ─────────────
  const file = path.join(root, 'grok-bot.json')
  const seal = { seal: (s: string) => 'sealed:' + Buffer.from(s).toString('base64'), open: (s: string) => Buffer.from(s.slice(7), 'base64').toString() }
  const calls: { url: string; init: RequestInit }[] = []
  let answer: () => Response = () => new Response('private words with the address', { status: 200 })
  const bot = new GrokBot(file, seal, false, (async (url: string, init: RequestInit) => { calls.push({ url, init }); return answer() }) as unknown as typeof fetch)
  const refused = (fn: () => unknown): string => { try { fn(); return '' } catch (e) { return (e as Error).message } }
  same('Without a routine nothing is sent', [bot.status(), (await bot.send('Hello')).ok, calls.length], [{ ready: false }, false, 0])
  check('Only a real https address and a key are kept', ['http://hooks.example.com/a', 'https://127.0.0.1/a', 'https://localhost/a', 'https://me:pw@example.com/', 'nonsense'].every((url) => /webhook address/.test(refused(() => bot.save({ url, key: 'private-bot-key' })))) && /webhook key/.test(refused(() => bot.save({ url: 'https://hooks.example.com/a', key: 'two words' }))))
  const kept = bot.save({ url: ' https://hooks.example.com/r/private-path ', key: 'Authorization: Bearer private-bot-key' })
  check('The window learns only where it leads, and the file holds nothing readable', kept.ready && kept.host === 'hooks.example.com' && !secret(kept) && !/private|hooks/.test(fs.readFileSync(file, 'utf8')))
  same('Without safe storage the key is not kept at all', [/no safe place/.test(refused(() => new GrokBot(file + '2', undefined).save({ url: 'https://hooks.example.com/a', key: 'private-bot-key' }))), fs.existsSync(file + '2')], [true, false])
  same('One press sends one message, with the key in its header', [(await bot.send(' Check the prices ')).ok, calls.length, calls[0].url, calls[0].init.method, (calls[0].init.headers as Record<string, string>).Authorization, calls[0].init.body, calls[0].init.redirect],
    [true, 1, 'https://hooks.example.com/r/private-path', 'POST', 'Bearer private-bot-key', '{"message":"Check the prices"}', 'error'])
  const how = async (r: () => Response) => { answer = r; return bot.send('Again') }
  const replies = [await how(() => new Response('private', { status: 401 })), await how(() => new Response('private', { status: 404 })), await how(() => new Response('private', { status: 429 })), await how(() => new Response('private', { status: 202 }))]
  check('Any answer but 200 is said as not started, in plain words only', replies.every((r) => !r.ok && !secret(r)) && new Set(replies.map((r) => (r.ok ? '' : r.message))).size === 4)
  const cut = await how(() => { throw new Error('private address') })
  check('No answer at all is said as not known, and nothing is sent twice', !cut.ok && cut.unsure === true && !secret(cut) && calls.length === 6)
  same('Another copy of the app reads it; forgetting removes it', [new GrokBot(file, seal).status().ready, bot.forget(), fs.existsSync(file)], [true, { ready: false }, false])
  same('The link fills in the words and nothing else', botLink('a b & c#d'), 'grokbot://app/v1/prompt?text=a%20b%20%26%20c%23d')

  // ───────────── in the team ─────────────
  const { hub } = await c.freshHub('grok91')
  try {
    const acc = hub.accounts.add({ provider: 'grok', name: 'Grok', create: true })
    hub.accounts.login(acc.id)
    await until('the demo Grok is signed in', () => hub.accounts.isReady(acc.id), 15000)
    const plain = hub.accounts.add({ provider: 'grok', name: 'Grok plain' })
    check('A Grok account always gets a folder of its own, also when none was asked for', !!plain.configDir && plain.configDir !== acc.configDir)
    hub.accounts.remove(plain.id)
    const chat = hub.createChat({ cwd: c.work, title: 'Grok demo' })
    const claude = hub.accounts.accounts.find((x) => x.provider === 'claude')!
    const roster = hub['rosterText'](chat, claude)
    check('Claude sees Grok as a teammate, with its models', /Grok \(Grok agent via xAI Grok Build/.test(roster) && roster.includes('A Grok teammate can run:') && roster.includes('grok-demo'), roster.slice(0, 400))
    same('A model named in a task finds Grok', hub['providerOfModel']('grok-demo'), 'grok')
    hub.accounts.accounts.filter((x) => x.id !== acc.id).forEach((x) => hub.accounts.update(x.id, { enabled: false }))
    check('Grok can lead', hub.lead(chat)?.id === acc.id)
    const session = hub['session'](chat, acc)
    session.enqueue({ kind: 'user', origin: { kind: 'human' }, text: 'Hello!', itemIds: [] })
    await until('the demo Grok answers', () => session.items.some((it) => it.kind === 'turn') && !session.busy, 30000)
    check('A chat with Grok as lead runs', session.items.some((it) => it.kind === 'assistant' && it.text.length > 0))
    const teamTools = hub['toolsFor'](session).map((t) => t.name)
    check('No agent has a tool that reaches Grok Bot', teamTools.length > 0 && !teamTools.some((t) => /grok|bot/i.test(t)))
    check('Grok is never given work nobody watches', ![...hub['watchAccounts'](), ...hub['guardAccounts']()].some((x) => x.id === acc.id))
  } finally { await hub.dispose() }
}
export default checkGrok
