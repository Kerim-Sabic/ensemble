// What a Claude agent is really sent: the real bundled Claude Code and Ensemble's own runtime talk to a scripted model on
// 127.0.0.1. No account, no model, nothing leaves the computer: every other address is closed to the program.
//
//   pnpm claude:loopback                  everything
//   pnpm claude:loopback briefing light   only the parts named
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { ClaudeRuntime } from '../src/main/providers/claude'
import type { AfterCall } from '../src/main/after-step'
import type { RuntimeEvent, RuntimeOptions, TeamTool } from '../src/main/providers/types'

const binary = process.env.ENSEMBLE_CLAUDE || path.resolve('node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe')
assert.ok(fs.existsSync(binary), 'Run this check on Windows x64 with the bundled Claude Code installed')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-loopback-'))
const work = path.join(root, 'work')
fs.mkdirSync(work)
let config = ''

interface Req { path: string; body: any; text: string }
const requests: Req[] = []
/** What the scripted model does next: words, or one tool call and then words. */
let plan: { tool?: string; input?: object }[] = []

const server = http.createServer((req, res) => {
  const parts: Buffer[] = []
  req.on('data', (d: Buffer) => parts.push(d))
  req.on('end', () => {
    const raw = Buffer.concat(parts).toString('utf8')
    if (!/\/v1\/messages(?:\?|$)/.test(req.url || '')) { res.writeHead(404, { 'content-type': 'application/json' }).end('{}'); return }
    const body = JSON.parse(raw)
    // Its own small questions (a title, a warm-up) are answered and not counted.
    const main = Array.isArray(body.tools) && body.tools.length > 0
    if (main) requests.push({ path: req.url!, body, text: raw })
    const step = main ? plan.shift() : undefined
    const id = `msg_${Date.now()}_${requests.length}`
    const block = step?.tool ? { type: 'tool_use', id: `toolu_${id}`, name: step.tool, input: {} } : { type: 'text', text: '' }
    const events: [string, object][] = [
      ['message_start', { type: 'message_start', message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: block }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: step?.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(step.input || {}) } : { type: 'text_delta', text: 'Done.' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: step?.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }],
      ['message_stop', { type: 'message_stop' }],
    ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    res.end()
  })
})
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const port = (server.address() as { port: number }).port
/** An account of its own for each part: a program that is still ending writes its settings file once more. */
function account(name: string): void {
  plan = []
  config = path.join(root, `config-${name}`)
  fs.mkdirSync(config)
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ env: {
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-ant-loopback', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1',
    DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  } }))
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, customApiKeyResponses: { approved: ['ant-loopback'], rejected: [] } }))
}

class Agent {
  events: RuntimeEvent[] = []
  runtime: ClaudeRuntime
  session?: string
  constructor(o: Partial<RuntimeOptions>) {
    this.runtime = new ClaudeRuntime({
      account: { id: 'a', name: 'A', provider: 'claude' } as RuntimeOptions['account'], configDir: config, cwd: work, permission: 'full', briefing: '', tools: [], executable: binary, model: 'claude-opus-5-6',
      host: { emit: (e: RuntimeEvent) => { this.events.push(e); if (e.type === 'session') this.session = e.sessionId }, askPermission: async () => ({ decision: 'allow' }), askQuestion: async () => null } as unknown as RuntimeOptions['host'],
      ...o,
    })
  }
  async say(text: string): Promise<Req[]> {
    const from = requests.length
    const seen = this.events.length
    this.runtime.send({ text, origin: { kind: 'human' } } as Parameters<ClaudeRuntime['send']>[0])
    const end = Date.now() + 90_000
    while (!this.events.slice(seen).some((e) => e.type === 'turn-end')) {
      if (Date.now() > end) throw new Error(`No answer: ${JSON.stringify(this.events.slice(-4)).slice(0, 800)}`)
      await new Promise((r) => setTimeout(r, 15))
    }
    return requests.slice(from)
  }
}
const system = (r: Req): string => (Array.isArray(r.body.system) ? r.body.system.map((b: { text?: string }) => b.text || '').join('\n') : String(r.body.system || ''))
const note = (name: string): TeamTool => ({ name, description: `The ${name} tool`, schema: { text: z.string().optional() }, run: async () => `${name} ran` })

/** A tool server of one tool, with a manual. */
const OUTSIDE = `import readline from 'node:readline'
const name = process.argv[2]
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l)
  if (m.method === 'initialize') say(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version: '1' }, instructions: 'MANUAL-' + name })
  else if (m.method === 'tools/list') say(m.id, { tools: [{ name: 'look', description: 'Looks', inputSchema: { type: 'object', properties: {} } }] })
  else if (m.id !== undefined) say(m.id, {})
})
`
const parts: Record<string, () => Promise<void>> = {
  /** `run` is a command: the program asks for it as for one, and the other team tools need no asking. */
  async run() {
    const seen: string[] = []
    const one = async (permission: RuntimeOptions['permission'], decision: 'allow' | 'deny' | 'always') => {
      const asked: { toolName: string; input: unknown; canRemember: boolean }[] = []
      let ran = 0
      const tool: TeamTool = { name: 'run', description: 'Runs a command', schema: { command: z.string(), what: z.string() }, run: async () => { ran++; return 'ran' } }
      const agent = new Agent({ briefing: 'B', permission, tools: [tool, note('note')] })
      ;(agent.runtime as unknown as { o: RuntimeOptions }).o.host.askPermission = async (a) => { asked.push({ toolName: a.toolName, input: a.input, canRemember: a.canRemember }); return { decision } }
      const call = { tool: 'mcp__team__run', input: { command: 'npm test', what: 'Runs the tests' } }
      plan = [{ tool: 'mcp__team__note' }, call, call, {}]
      await agent.say('Test it')
      agent.runtime.dispose()
      seen.push(`${permission} ${decision}: asked ${asked.length}, ran ${ran}`)
      return { asked, ran }
    }
    const ask = await one('ask', 'always')
    assert.deepEqual(ask.asked[0], { toolName: 'Bash', input: { command: 'npm test', description: 'Runs the tests' }, canRemember: false }, 'it is shown as the command it is')
    assert.deepEqual([ask.asked.length, ask.ran], [2, 2], 'a yes is for one command only, and the note needed none')
    const no = await one('edits', 'deny')
    assert.deepEqual([no.asked.length, no.ran], [2, 0], 'may edit is not may run')
    const full = await one('full', 'deny')
    assert.deepEqual([full.asked.length, full.ran], [0, 2], 'Full access asks nothing')
    console.log('     ' + seen.join(' · '))
  },
  /** "Go on without waiting" and "Stop" on a command that holds its agent up, in the program itself. */
  async aside() {
    const agent = new Agent({ briefing: 'B' })
    const slow = { tool: 'Bash', input: { command: 'echo begun; sleep 300; echo never', description: 'Waits five minutes', timeout: 600000 } }
    const held = async (n: number): Promise<string> => {
      const end = Date.now() + 60_000
      for (;;) {
        const all = agent.events.filter((e) => e.type === 'tool-start') as { id: string }[]
        if (all.length === n) { await new Promise((r) => setTimeout(r, 6000)); return all[n - 1]!.id }
        assert.ok(Date.now() < end, 'the command never began')
        await new Promise((r) => setTimeout(r, 20))
      }
    }
    plan = [slow, {}]
    const first = agent.say('Run it')
    const step = await held(1)
    assert.ok(!agent.events.some((e) => e.type === 'tool-end'), 'it is held up')
    const at = Date.now()
    assert.equal(await agent.runtime.setAside(step), true)
    const after = await first
    const ms = Date.now() - at
    const jobs = (): { id: string; by?: string }[] => (agent.events.findLast((e) => e.type === 'background') as { jobs?: { id: string; by?: string }[] } | undefined)?.jobs || []
    assert.deepEqual([after.length, jobs().length, jobs()[0]?.by === step, ms < 10_000], [2, 1, true, true], `it goes on, and the command runs behind it (${ms} ms)`)
    console.log(`     a 5-minute command set aside: the agent had the word and ended its reply after ${ms} ms, the command ran on`)
    assert.equal(await agent.runtime.endJob(jobs()[0]!.id), true)
    for (let i = 0; i < 200 && jobs().length; i++) await new Promise((r) => setTimeout(r, 20))
    assert.equal(jobs().length, 0, 'and it is ended on request')
    await new Promise((r) => setTimeout(r, 1500))
    plan = [slow, {}]
    const second = agent.say('Run it again')
    const again = await held(agent.events.filter((e) => e.type === 'tool-start').length + 1)
    const t = Date.now()
    assert.equal(await agent.runtime.endJob(again), true)
    await second
    for (let i = 0; i < 200 && jobs().length; i++) await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual([jobs().length, Date.now() - t < 10_000], [0, true])
    console.log(`     one that held its agent up was ended after ${Date.now() - t} ms`)
    agent.runtime.dispose()
  },
  /** Every step is put to the app first, at Full access too; a no holds it, and after a change the agent hears of the tests. */
  async before() {
    const asked: string[] = []
    const heard: AfterCall[] = []
    const agent: Agent = new Agent({ briefing: 'B', permission: 'full', host: {
      emit: (e: RuntimeEvent) => { agent.events.push(e) }, askPermission: async () => ({ decision: 'allow' }), askQuestion: async () => null,
      before: async (c: { tool: string; input: unknown }) => { asked.push(c.tool); return JSON.stringify(c.input).includes('held') ? { no: 'It waits in the tray.' } : { tell: 'Ana is at price.ts too.' } },
      after: async (calls: AfterCall[]) => { heard.push(...calls); return calls.some((c) => JSON.stringify(c.input).includes('price.ts')) ? 'Tests that cover price.ts: price.test.ts.' : calls.some((c) => c.failed) ? 'It failed: known.' : '' },
    } as unknown as RuntimeOptions['host'] })
    const [good, bad] = ['price.ts', 'held.ts'].map((n) => path.join(work, n))
    plan = [{ tool: 'Write', input: { file_path: good, content: 'one' } }, { tool: 'Write', input: { file_path: bad, content: 'two' } }, { tool: 'Bash', input: { command: 'echo held > held.ts', description: 'x' } }, { tool: 'Bash', input: { command: 'echo out; echo wrong >&2; exit 3', description: 'x' } }, { tool: 'Read', input: { file_path: good } }, {}]
    const all = await agent.say('Write them')
    agent.runtime.dispose()
    assert.deepEqual(asked, ['Write', 'Write', 'Bash', 'Bash'], 'each step is put to the app')
    assert.deepEqual([fs.readFileSync(good!, 'utf8'), fs.existsSync(bad!)], ['one', false], 'what the app holds is not done')
    assert.ok(all[1]!.text.includes('Tests that cover price.ts: price.test.ts.'), 'the agent hears which tests cover it')
    assert.ok(all[1]!.text.includes('Ana is at price.ts too.'), 'words beside a step reach it, and the step was taken')
    assert.ok(all[2]!.text.includes('It waits in the tray.'), 'and why a step was held')
    assert.deepEqual(heard.map((c) => [c.tool, c.failed]), [['Write', false], ['Bash', true]], 'every edit and command that ran is put to it afterwards too, and nothing else')
    assert.ok(/out[\s\S]*wrong/.test(heard.at(-1)!.output!), 'with what it said')
    assert.ok(all[4]!.text.includes('It failed: known.'), 'words after a failed command reach it')
  },
  /** Two folders, one system prompt: a new chat elsewhere reads what the last one wrote. The folder comes with the first message. */
  async folders() {
    const [a, b] = await Promise.all(['north', 'south'].map(async (n) => {
      const cwd = path.join(root, n)
      fs.mkdirSync(cwd)
      const agent = new Agent({ briefing: 'You are a teammate.', tools: [note('note')], cwd })
      const [first] = (await agent.say(`Hello from ${n}`)).filter((r) => r.text.includes(`Hello from ${n}`))
      agent.runtime.dispose()
      return { n, first: first! }
    }))
    for (const { n, first } of [a!, b!]) assert.ok(!system(first).includes(n) && JSON.stringify(first.body.messages).includes(n), `${n}: the folder is with the first message, not in the system prompt`)
    assert.equal(system(a!.first).replace(/cc_version=\S+/, ''), system(b!.first).replace(/cc_version=\S+/, ''), 'the system prompt is the same')
    assert.equal(JSON.stringify(a!.first.body.tools), JSON.stringify(b!.first.body.tools), 'and so are the tools')
    console.log(`     ${system(a!.first).length} characters of system prompt alike in two folders`)
  },
  /** A changed briefing reaches an agent whose conversation goes on: once, in words, and as its instructions after a compaction. */
  async briefing() {
    const one = new Agent({ briefing: 'ROLE-ONE: you are a teammate.', tools: [note('note')] })
    const [first] = await one.say('Hello')
    assert.ok(system(first!).includes('ROLE-ONE'), 'the first briefing is in the first request')
    one.runtime.dispose()
    const two = new Agent({ briefing: 'ROLE-TWO: you lead this chat now.', briefed: false, tools: [note('note'), note('lead_only')], resumeId: one.session })
    const [next] = await two.say('And now?')
    console.log('     Claude Code keeps the first system prompt:', system(next!).includes('ROLE-ONE') && !system(next!).includes('ROLE-TWO'))
    assert.ok(next!.text.includes('ROLE-TWO'), 'the new briefing reaches the running conversation')
    assert.ok(JSON.stringify(next!.body.tools).includes('lead_only'), 'the tools of the new role are there')
    const [later] = await two.say('And later?')
    assert.equal(later!.text.split('ROLE-TWO').length, next!.text.split('ROLE-TWO').length, 'it is said once')
    two.runtime.dispose()
    const quick = new Agent({ briefing: 'QUICK: answer in one line.', passing: true, resumeId: one.session })
    const [short] = await quick.say('hi')
    quick.runtime.dispose()
    assert.match(short!.text, /For this reply only[^"]*QUICK/, 'a quick answer has its own words for one reply')
  },
  /** Services and skills: closed ones are nowhere in the request, one opened while it works is there at its next step. */
  async services() {
    const outside = path.join(root, 'outside.mjs')
    fs.writeFileSync(outside, OUTSIDE)
    const spec = (name: string) => ({ type: 'stdio', command: process.execPath, args: [outside, name] })
    const own = JSON.parse(fs.readFileSync(path.join(config, '.claude.json'), 'utf8'))
    fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ ...own, mcpServers: { mine: spec('mine') } }))
    const skill = path.join(config, 'skills', 'long-one')
    fs.mkdirSync(skill, { recursive: true })
    fs.writeFileSync(path.join(skill, 'SKILL.md'), `---\nname: long-one\ndescription: Reads ledgers. ${'More about it. '.repeat(60)}\n---\nTHE-WHOLE-SKILL\n`)
    let agent: Agent
    const open: TeamTool = { name: 'open_service', description: 'Opens one', schema: {}, run: async () => (await agent.runtime.openServices({ ledger: spec('ledger') })) || 'open' }
    agent = new Agent({ briefing: 'B', tools: [open], shelved: { deny: ['mine'], cloud: true } })
    await agent.say('Hello')
    plan = [{ tool: 'mcp__team__open_service' }, {}]
    const [before, after] = await agent.say('Look at my own server')
    assert.ok(!/MANUAL-/.test(before!.text) && !/mcp__(?:mine|ledger)__/.test(before!.text), 'closed services are not in the request')
    assert.ok(before!.text.includes('long-one') && before!.text.includes('Reads ledgers.') && before!.text.split('More about it.').length < 20, 'a skill keeps its name and what it is for, not all of its text')
    assert.ok(/MANUAL-ledger/.test(after!.text) && /mcp__ledger__look/.test(after!.text), 'the opened one is there at the next step')
    assert.ok(JSON.stringify(after!.body.tools).includes('mcp__team__open_service') && system(before!) === system(after!), 'the team tools stay, and what was read before is not read again')
    plan = [{ tool: 'Skill', input: { skill: 'long-one' } }, {}]
    const [, used] = await agent.say('Use the skill')
    assert.ok(used!.text.includes('THE-WHOLE-SKILL'), 'a skill still opens in full')
    const id = agent.session
    agent.runtime.dispose()
    const again = new Agent({ briefing: 'B', briefed: true, tools: [open], resumeId: id, shelved: { deny: [], cloud: true } })
    await again.say('And now with my own server')
    // It connects beside the first replies, as a server in the person's own settings always has.
    let later: Req | undefined
    for (let i = 0; i < 20 && !/mcp__mine__look/.test(later?.text || ''); i++) {
      await new Promise((r) => setTimeout(r, 200))
      later = (await again.say('Is it there?'))[0]
    }
    again.runtime.dispose()
    assert.ok(/MANUAL-mine/.test(later!.text) && /mcp__mine__look/.test(later!.text), "the account's own server is there after a restart that opens it")
  },
  /** One system of helpers: Claude Code's own is gone, and the reader of web pages runs on the model the person chose. */
  async helpers() {
    const agents = path.join(config, 'agents')
    fs.mkdirSync(agents, { recursive: true })
    // Stands in for the page reader, which this program only has on accounts without WebFetch: it names a model of its own.
    fs.writeFileSync(path.join(agents, 'web-fetch.md'), '---\nname: web-fetch\ndescription: Reads a page\nmodel: haiku\ntools: Read\n---\nREADER\n')
    const agent = new Agent({ briefing: 'B', tools: [note('spawn_agent')], model: 'claude-sonnet-5-6', account: { id: 'a', name: 'A', provider: 'claude', model: 'claude-sonnet-5-6' } as RuntimeOptions['account'] })
    plan = [{ tool: 'Agent', input: { subagent_type: 'web-fetch', description: 'Read', prompt: 'Read it', model: 'haiku' } }, {}, {}]
    const all = await agent.say('Read that page')
    agent.runtime.dispose()
    const names = (all[0]!.body.tools as { name: string }[]).map((t) => t.name)
    for (const n of ['Workflow', 'ListAgents', 'ScheduleWakeup', 'ReportFindings', 'AskUserQuestion']) assert.ok(!names.includes(n), `${n} is gone`)
    assert.ok(!/\n(?:SendMessage|CronCreate)\b|- (?:Explore|general-purpose|Plan|claude): /.test(JSON.parse(JSON.stringify(all[0]!.text)).replace(/\\n/g, '\n')), 'its other helpers are gone')
    assert.ok(names.includes('Agent') && names.includes('mcp__team__spawn_agent'), 'the page reader and our own helpers stay')
    const reader = all.find((r) => system(r).includes('READER'))
    assert.equal(reader?.body.model, 'claude-sonnet-5-6', 'the reader runs on the chosen model')
  },
  /** A seldom used team tool is a name until the agent looks it up; the others are there from the first request. */
  async rare() {
    const agent = new Agent({ briefing: 'B', tools: [note('often'), { ...note('seldom'), rare: true }] })
    plan = [{ tool: 'ToolSearch', input: { query: 'select:mcp__team__seldom' } }, { tool: 'mcp__team__seldom', input: { text: 'x' } }, {}]
    const all = await agent.say('Hello')
    agent.runtime.dispose()
    assert.ok(all[0]!.text.includes('mcp__team__seldom') && !all[0]!.text.includes('The seldom tool'), 'only its name at first')
    assert.ok((all[0]!.body.tools as { name: string; defer_loading?: boolean }[]).some((t) => t.name === 'mcp__team__often'), 'the usual ones at once')
    assert.ok(all[1]!.text.includes('The seldom tool'), 'all of it once looked up')
    assert.ok(all[2]!.text.includes('seldom ran'), 'and it runs')
  },
}

/**
 * The whole first request of the real program for each role that scripts/start-size.ts wrote down, for counting:
 *   pnpm start-size out.json && pnpm claude:loopback size out.json requests.json
 */
async function size(from: string, to: string): Promise<void> {
  const roles = JSON.parse(fs.readFileSync(from, 'utf8')) as Record<string, { brief: string; tools: { name: string; description: string; rare?: boolean; input_schema: { properties?: Record<string, unknown> } }[] }>
  const out: Record<string, unknown> = {}
  for (const [role, r] of Object.entries(roles)) {
    if (!/^claude|^started/.test(role)) continue
    // The input forms are counted in start-size.ts; here only their place matters.
    const agent = new Agent({ briefing: r.brief, tools: r.tools.map((t) => ({ ...note(t.name.slice(11)), description: t.description, rare: t.rare })), shelved: { deny: [], cloud: true } })
    const [first] = await agent.say('Hello')
    agent.runtime.dispose()
    out[role] = { system: system(first!), tools: first!.body.tools, messages: first!.body.messages }
  }
  fs.writeFileSync(to, JSON.stringify(out))
}
const [what, from, to] = process.argv.slice(2)
if (what === 'size') { account('size'); await size(from!, to!); process.exit(0) }

const chosen = process.argv.slice(2).filter((a) => parts[a])
let failed = 0
for (const name of chosen.length ? chosen : Object.keys(parts)) {
  account(name)
  try { await parts[name]!(); console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}: ${(e as Error).message}`) }
  await new Promise((r) => setTimeout(r, 1200)) // what the last program still says does not count for the next part
}
server.close()
await new Promise((r) => setTimeout(r, 500))
try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* the program may still hold a file */ }
process.exit(failed ? 1 : 0)
