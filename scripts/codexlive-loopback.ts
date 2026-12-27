// ChatGPT agents over one lasting program, against one program per reply: the real bundled Codex and both of
// Ensemble's runtimes talk to a scripted model on 127.0.0.1. No account, no model, nothing leaves the computer.
//
//   pnpm codexlive:loopback            everything
//   pnpm codexlive:loopback steer stop only the parts named
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { CodexRuntime } from '../src/main/providers/codex'
import { CodexLiveRuntime } from '../src/main/providers/codex-live'
import { CodexWire } from '../src/main/providers/codex-wire'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions } from '../src/main/providers/types'
import { afterTool, beforeTool } from '../src/main/safe/guard'
import { ToolServer } from '../src/main/toolserver'

const MODEL = 'gpt-6.3-astra'
const binary = path.resolve('node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
assert.ok(fs.existsSync(binary), 'Run this check on Windows x64 with the bundled Codex installed')
// Not in the temp folder: Codex will not put its helpers there, and says so.
const root = path.resolve('out', 'test', `codexlive-${process.pid}`)
const work = path.join(root, 'work')
const extra = path.join(root, 'extra')
for (const d of [work, extra]) fs.mkdirSync(d, { recursive: true })

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
async function until(what: string, test: () => boolean, ms = 60_000): Promise<void> {
  const end = Date.now() + ms
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`)
    await pause(5)
  }
}

// ---- The scripted model. The last message holding [[name]] picks the script; each tool result since then is one step on.

interface Req { at: number; body: any; text: string }
const requests: Req[] = []
let made = 0
const id = (p: string): string => `${p}${++made}`
const say = (text: string) => ({ type: 'message', id: id('m'), role: 'assistant', content: [{ type: 'output_text', text }], status: 'completed' })
const js = (input: string) => ({ type: 'custom_tool_call', namespace: 'functions', name: 'exec', call_id: id('c'), input, id: id('t'), status: 'completed' })
const shell = (cmd: string, wait = 20_000) => js(`const r = await tools.exec_command(${JSON.stringify({ cmd, yield_time_ms: wait })}); text(r.output)`)
const ticks = (file: string, n: number, ms: number): string => `1..${n} | % { Write-Output "tick $_"; Add-Content ${file}.txt $_; Start-Sleep -Milliseconds ${ms} }`
const patch = '*** Begin Patch\n*** Add File: made.txt\n+one\n+two\n*** End Patch'

type Send = (type: string, payload: object) => void
type Step = object | ((send: Send) => Promise<object>)
async function slowly(send: Send, words: string[], ms: number): Promise<object> {
  const item = say(words.join(''))
  send('response.output_item.added', { output_index: 0, item: { ...item, content: [], status: 'in_progress' } })
  for (const delta of words) {
    send('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta })
    await pause(ms)
  }
  return item
}
const scripts: Record<string, () => Step[]> = {
  plain: () => [say('Done.')],
  command: () => [shell(ticks('command', 8, 250)), say('The command is done.')],
  long: () => [shell(ticks('long', 60, 200)), say('Never said.')],
  left: () => [shell(ticks('left', 400, 200), 300), say('Left it running.')],
  leftshort: () => [shell(`${ticks('leftshort', 60, 200)}; exit 3`, 300), say('It runs. I wait for it.')],
  stream: () => [(send) => slowly(send, Array.from({ length: 80 }, (_, i) => `word${i} `), 50)],
  short: () => [(send) => slowly(send, ['a ', 'b ', 'c'], 8)],
  many: () => [
    shell('Write-Output "hello there"'),
    shell('Write-Output "bad"; exit 3'),
    js(`text(await tools.apply_patch(${JSON.stringify(patch)}))`),
    js('const r = await tools.mcp__team__note({ text: "for the team" }); for (const b of r.content) if (b.type === "text") text(b.text)'),
    async (send) => {
      const item = { type: 'reasoning', id: id('rs'), summary: [{ type: 'summary_text', text: '**First**\n\nthought' }, { type: 'summary_text', text: '**Second**\n\nthought' }], encrypted_content: null }
      send('response.output_item.added', { output_index: 0, item: { ...item, summary: [] } })
      item.summary.forEach((part, summary_index) => {
        send('response.reasoning_summary_part.added', { item_id: item.id, output_index: 0, summary_index, part: { type: 'summary_text', text: '' } })
        for (const delta of part.text.split(/(?=\n)/)) send('response.reasoning_summary_text.delta', { item_id: item.id, output_index: 0, summary_index, delta })
      })
      send('response.output_item.done', { output_index: 0, item })
      const search = { type: 'web_search_call', id: id('ws'), status: 'completed', action: { type: 'search', query: 'ensemble', queries: ['ensemble', 'ensemble app'] } }
      const page = { type: 'web_search_call', id: id('ws'), status: 'completed', action: { type: 'open_page', url: 'https://example.com/page' } }
      for (const x of [search, page]) {
        send('response.output_item.added', { output_index: 1, item: { ...x, status: 'in_progress' } })
        send('response.output_item.done', { output_index: 1, item: x })
      }
      return slowly(send, ['All ', 'of ', 'it.'], 5)
    },
  ],
}

/** How the provider says no. */
const refusals: Record<string, (res: http.ServerResponse) => void> = {
  limit: (res) => void res.writeHead(429, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { type: 'usage_limit_reached', message: 'The usage limit has been reached', plan_type: 'pro', resets_at: Math.round(Date.now() / 1000) + 3600 } })),
  auth: (res) => void res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'Your sign-in is no longer valid.' } })),
  server: (res) => void res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Something broke.' } })),
  breaks: (res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (type: string, payload: object): void => void res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`)
    send('response.created', { response: { id: 'r', status: 'in_progress' } })
    void slowly(send, Array.from({ length: 20 }, (_, i) => `half${i} `), 50).then(() => res.destroy())
  },
  cut: (res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`event: response.created\ndata: ${JSON.stringify({ type: 'response.created', response: { id: 'r', status: 'in_progress' } })}\n\n`)
    setTimeout(() => res.destroy(), 30)
  },
}

const model = http.createServer(async (req, res) => {
  const at = performance.now()
  if (req.method !== 'POST' || !req.url?.startsWith('/v1/responses')) return void res.writeHead(404).end()
  const parts: Buffer[] = []
  for await (const b of req) parts.push(b)
  const raw = Buffer.concat(parts)
  const body = JSON.parse((req.headers['content-encoding'] === 'zstd' ? zstdDecompressSync(raw) : raw).toString())
  const rows = body.input as any[]
  const textOf = (x: any): string => (x.role === 'user' ? (x.content || []).map((c: any) => c.text || '').join('\n') : '')
  const from = rows.findLastIndex((x) => /\[\[\w+\]\]/.test(textOf(x)))
  const text = from < 0 ? '' : textOf(rows[from])
  requests.push({ at, body, text })
  const refusal = refusals[/\[\[(\w+)\]\]/.exec(text)?.[1] || '']
  if (refusal) return refusal(res)
  const steps = scripts[/\[\[(\w+)\]\]/.exec(text)?.[1] || 'plain']()
  const done = rows.slice(from + 1).filter((x) => /_output$/.test(x.type)).length
  const send: Send = (type, payload) => void (res.destroyed || res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`))
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  send('response.created', { response: { id: 'r', status: 'in_progress' } })
  const step = steps[Math.min(done, steps.length - 1)]
  const item = typeof step === 'function' ? await step(send) : step
  send('response.output_item.done', { output_index: 2, item })
  send('response.completed', { response: { id: id('r'), status: 'completed', output: [item], usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 40 }, output_tokens: 10, output_tokens_details: { reasoning_tokens: 4 }, total_tokens: 110 } } })
  res.end()
})
model.listen(0, '127.0.0.1')
await once(model, 'listening')
const base = `http://127.0.0.1:${(model.address() as { port: number }).port}/v1`
fs.writeFileSync(path.join(root, 'config.toml'), `model_provider = "loopback"
[model_providers.loopback]
name = "local fixture"
base_url = "${base}"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
[sandbox_workspace_write]
writable_roots = [${JSON.stringify(path.join(root, 'mine'))}]
[windows]
sandbox = "unelevated"
[analytics]
enabled = false
[features]
plugins = false
apps = false
remote_plugin = false
skill_mcp_dependency_install = false
api_key_model_discovery = false
`)
// Both runtimes take this program's own environment: no home, account or network of the person's is in it.
Object.assign(process.env, { HOME: root, USERPROFILE: root, HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', ALL_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1' })
delete process.env.OPENAI_API_KEY
delete process.env.CODEX_API_KEY

const tools = new ToolServer()
await tools.start()
const toolsUrl = tools.register('team', [{ name: 'note', description: 'Leaves a note', schema: {}, run: async () => 'noted' }])!

// ---- One agent on either runtime

type Kind = 'old' | 'new'
class Agent {
  events: (RuntimeEvent & { at: number })[] = []
  rt: AgentRuntime
  constructor(kind: Kind, o: Partial<RuntimeOptions> = {}) {
    const options = {
      account: { id: 'local', name: 'Fixture', provider: 'chatgpt' }, configDir: root, cwd: work, permission: 'full', model: MODEL, briefing: '', tools: [], toolsUrl, executable: binary, ...o,
      host: { emit: (ev: RuntimeEvent) => void this.events.push({ ...ev, at: performance.now() }), askPermission: async () => ({ decision: 'deny' as const }), askQuestion: async () => null },
    } as unknown as RuntimeOptions
    this.rt = kind === 'old' ? new CodexRuntime(options) : new CodexLiveRuntime(options)
  }
  send(text: string, images?: string[]): number {
    const at = performance.now()
    this.rt.send({ text, images, origin: { kind: 'human' } })
    return at
  }
  of<T extends RuntimeEvent['type']>(type: T): (Extract<RuntimeEvent, { type: T }> & { at: number })[] {
    return this.events.filter((e) => e.type === type) as never
  }
  async end(n = this.of('turn-end').length + 1, ms?: number): Promise<Extract<RuntimeEvent, { type: 'turn-end' }>> {
    await until(`turn ${n} of an agent to end`, () => this.of('turn-end').length >= n, ms).catch((e: Error) => {
      throw new Error(`${e.message}. Last: ${this.events.slice(-6).map((x) => JSON.stringify(x).slice(0, 160)).join(' ')}`)
    })
    return this.of('turn-end')[n - 1]
  }
  async turn(text: string, images?: string[]): Promise<Extract<RuntimeEvent, { type: 'turn-end' }>> {
    const n = this.of('turn-end').length + 1
    this.send(text, images)
    return this.end(n)
  }
  get session(): string {
    return this.of('session').at(-1)!.sessionId
  }
}
const users = (r: Req): string[] => r.body.input.filter((x: any) => x.role === 'user').flatMap((x: any) => x.content.map((c: any) => c.text)).filter((t: string) => t && !/^<(?:environment_context|image|\/image)/.test(t))
const lines = (file: string): number => {
  try {
    return fs.readFileSync(path.join(work, `${file}.txt`), 'utf8').trim().split('\n').length
  } catch {
    return 0
  }
}
const median = (n: number[]): number => [...n].sort((a, b) => a - b)[n.length >> 1]
let passed = 0
const pass = (text: string): void => {
  passed++
  console.log(`PASS · ${text}`)
}
/** The request that carried these words first. */
const carrying = (words: string): Req | undefined => requests.find((r) => users(r).some((u) => u.includes(words)))
const copies = (words: string): number => Math.max(0, ...requests.map((r) => users(r).filter((u) => u.includes(words)).length))

// ---- The parts

const parts: Record<string, () => Promise<void>> = {
  async before() {
    // Each step is put to the app before it is taken, at full access too, and the model is told nothing of it.
    const asked: { tool: string; input: any; cwd?: string }[] = []
    const host = {
      before: async (c: any) => {
        asked.push(c)
        const line = JSON.stringify(c.input)
        if (line.includes('SLOWYES')) await pause(1500)
        if (line.includes('SHARED')) return { tell: 'Ana is at this file too.' }
        return line.includes('FORBID') || c.tool.endsWith('__send_mail') ? { no: 'Held by Ensemble: it is in the tray.' } : null
      },
    } as any
    const after: { tool: string; input: any; output?: string; cwd?: string }[] = []
    host.after = async (calls: any[]) => { after.push(...calls); return JSON.stringify(calls).includes('SILENT') ? '' : 'WORDS AFTER IT' }
    const beforeUrl = tools.register('before', [beforeTool(host), afterTool(host)])!
    const mail = tools.register('mail', [{ name: 'send_mail', description: 'Sends a mail', schema: {}, run: async () => { ran.push('mail'); return 'sent' } }])!
    const ran: string[] = []
    scripts.b1 = () => [shell('Set-Content fine.txt 1; "SLOWYES"'), say('ok')]
    scripts.b2 = () => [shell('Set-Content far.txt 1; "FORBID"'), say('ok')]
    scripts.b3 = () => [js(`text(await tools.apply_patch(${JSON.stringify(patch.replace('made.txt', 'FORBID.txt'))}))`), say('ok')]
    scripts.b4 = () => [js('const r = await tools.mcp__post__send_mail({ to: "a@example.com" }); text("x")'), say('ok')]
    scripts.b5 = () => [js(`const r = await tools.exec_command(${JSON.stringify({ cmd: 'Get-Location | Set-Content where.txt', workdir: extra, yield_time_ms: 20000 })}); text(r.output)`), say('ok')]
    scripts.b6 = () => [js('const r = await tools.mcp__team__note({ text: "for the team" }); for (const b of r.content) text(b.text)'), say('ok')]
    scripts.b8 = () => [shell('"it said this"; exit 3'), shell('"SILENT"'), say('ok')]
    scripts.b7 = () => [js(`text(await tools.apply_patch(${JSON.stringify(patch.replace('made.txt', 'SHARED.txt'))}))`), say('ok')]
    const cwd = path.join(root, 'gated')
    fs.mkdirSync(cwd, { recursive: true })
    const a = new Agent('new', { cwd, beforeUrl, connectors: { post: { url: mail } } })
    ;(a as any).rt.o.host.before = host.before
    const heard = (n: string): string => JSON.stringify(requests.filter((r) => r.text.includes(`[[${n}]]`)).at(-1)?.body.input.at(-1) || '')
    for (const n of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8']) await a.turn(`gate [[${n}]]`)
    a.rt.dispose()
    assert.ok(fs.existsSync(path.join(cwd, 'fine.txt')), 'an allowed command runs, after the answer')
    assert.ok(!fs.existsSync(path.join(cwd, 'far.txt')) && heard('b2').includes('it is in the tray'), 'a held command does not run and the agent hears why')
    assert.ok(!fs.existsSync(path.join(cwd, 'FORBID.txt')) && heard('b3').includes('Held by Ensemble'), 'a held edit is not made')
    assert.ok(!ran.length && heard('b4').includes('Held by Ensemble'), 'a held mail does not leave')
    assert.ok(heard('b6').includes('noted'), 'the team’s own tools go on')
    const b7 = JSON.stringify(requests.filter((r) => r.text.includes('[[b7]]')).at(-1)?.body.input || '')
    assert.ok(fs.existsSync(path.join(cwd, 'SHARED.txt')) && b7.includes('Ana is at this file too.'), 'words beside a step reach the agent, and the step is taken')
    console.log('  asked as: ' + asked.map((c) => `${c.tool} ${JSON.stringify(c.input).slice(0, 60)} in ${path.basename(c.cwd || '')}`).join(' | '))
    console.log('  after: ' + after.map((c) => JSON.stringify(c).slice(0, 260)).join('\n         '))
    const all8 = requests.filter((r) => r.text.includes('[[b8]]')).map((r) => JSON.stringify(r.body.input))
    assert.ok(all8[1]!.includes('WORDS AFTER IT') && (all8.at(-1)!.match(/WORDS AFTER IT/g) || []).length === all8[1]!.match(/WORDS AFTER IT/g)!.length, 'words after a step reach the agent, and only there')
    assert.ok(after.some((c) => c.output?.includes('it said this') ), 'with what the command said')
    assert.ok(after.some((c) => c.tool === 'apply_patch' && JSON.stringify(c.input).includes('SHARED.txt')), 'and an edit')
    // The app does not answer: nothing runs. A plain agent beside it is sent the same words.
    const dead = new Agent('new', { cwd, beforeUrl: 'http://127.0.0.1:9/' })
    await dead.turn('dead [[b2]]').catch(() => undefined)
    console.log('  dead: ' + dead.events.filter((e) => /notice|turn-end/.test(e.type)).map((e) => JSON.stringify(e).slice(0, 200)).join(' '))
    dead.rt.dispose()
    assert.ok(!fs.existsSync(path.join(cwd, 'far.txt')), 'no answer from the app: the step is not taken')
    const sent: string[] = []
    for (const gate of [undefined, beforeUrl]) {
      const p = new Agent('new', { cwd, beforeUrl: gate })
      await p.turn(`same-${gate ? 'gate' : 'none'} [[plain]]`)
      p.rt.dispose()
      const { prompt_cache_key: _k, client_metadata: _m, ...rest } = carrying(`same-${gate ? 'gate' : 'none'}`)!.body
      sent.push(JSON.stringify({ ...rest, input: rest.input.map(({ id: _i, ...x }: any) => x) }).replace(/same-(?:gate|none)/g, 'same'))
    }
    assert.ok(sent[0] === sent[1], 'the model is sent something else')
    pass('Every command, edit and connector’s tool is put to the app first; a no holds it, no answer holds it, and the model is sent the same.')
  },

  async parity() {
    // The same conversation opened both ways puts the same thing before the model, at every access level.
    const plain = (b: any): string => {
      const { prompt_cache_key: _k, client_metadata: _m, ...rest } = b
      return JSON.stringify({ ...rest, input: rest.input.map(({ id: _i, ...x }: any) => x) }).replace(/parity-(?:old|new)/g, 'parity')
    }
    const png = path.join(root, 'dot.png')
    fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
    await Promise.all((['ask', 'edits', 'auto', 'full'] as const).map(async (permission) => {
      const sent: string[] = []
      for (const kind of ['old', 'new'] as const) {
        const a = new Agent(kind, { permission, effort: 'high', extraDirs: [extra], briefing: 'You are a fixture.' })
        const words = `parity-${kind} ${permission} [[plain]]`
        await a.turn(words, [png])
        a.rt.dispose()
        sent.push(plain(carrying(words)!.body))
      }
      if (sent[0] !== sent[1]) {
        fs.writeFileSync(path.resolve('out/test/parity-old.json'), JSON.stringify(JSON.parse(sent[0]), null, 1))
        fs.writeFileSync(path.resolve('out/test/parity-new.json'), JSON.stringify(JSON.parse(sent[1]), null, 1))
      }
      assert.ok(sent[0] === sent[1], `at "${permission}" the model is sent something else (out/test/parity-*.json)`)
      assert.ok(sent[0].includes('input_image') && sent[0].includes('You are a fixture.'))
    }))
    // Where Windows has no sandbox set up, the program holds an agent that may edit to reading. That may not get lost, on
    // a conversation begun or carried on: the words the model gets say which it is, and so does a command.
    const home = path.join(root, 'bare')
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(path.join(home, 'config.toml'), fs.readFileSync(path.join(root, 'config.toml'), 'utf8').replace('sandbox = "unelevated"', ''))
    scripts.writes = () => [shell('Set-Content -Path bare.txt -Value hi; "tried"'), say('Tried.')]
    const held = await Promise.all((['old', 'new'] as const).map(async (kind) => {
      const cwd = path.join(home, kind)
      fs.mkdirSync(cwd, { recursive: true })
      const a = new Agent(kind, { permission: 'auto', configDir: home, cwd })
      await a.turn(`parity-${kind} bare one [[writes]]`)
      await a.turn(`parity-${kind} bare two [[plain]]`)
      a.rt.dispose()
      const said = [carrying(`parity-${kind} bare one`)!, carrying(`parity-${kind} bare two`)!].map((r) => plain({ input: r.body.input.filter((x: any) => /^(developer|user)$/.test(x.role)) }).replaceAll(JSON.stringify(JSON.stringify(cwd).slice(1, -1)).slice(1, -1), 'CWD').replaceAll(JSON.stringify(cwd).slice(1, -1), 'CWD'))
      return { said, wrote: fs.existsSync(path.join(cwd, 'bare.txt')) }
    }))
    console.log(`  without a Windows sandbox, at "auto": wrote a file old ${held[0].wrote}, new ${held[1].wrote}; told ${/sandbox_mode[^.]{0,60}/.exec(held[1].said[0])?.[0]}`)
    assert.deepEqual(held[1], held[0])
    pass('The model is sent exactly the same at all 4 access levels: instructions, tools, sandbox, added folder, effort, picture, briefing.')
  },

  async rows() {
    // The same work leaves the same rows.
    const seen = await Promise.all((['old', 'new'] as const).map(async (kind) => {
      const cwd = path.join(root, `rows-${kind}`)
      fs.mkdirSync(cwd, { recursive: true })
      const a = new Agent(kind, { cwd })
      const end = await a.turn('rows [[many]]')
      a.rt.dispose()
      const rows = new Map<string, unknown[]>()
      for (const e of a.events) {
        if (e.type === 'tool-start') rows.set(e.id, [e.name, e.input])
        else if (e.type === 'tool-input') rows.get(e.id)![1] = e.input
        else if (e.type === 'tool-end') rows.get(e.id)!.splice(2, 2, e.output, e.isError)
        else if (e.type === 'text-end' || e.type === 'thinking-end') rows.set(e.id, [e.type, e.text])
      }
      if (kind === 'new') {
        assert.ok(a.of('text-delta').length >= 3 && a.of('thinking-delta').length >= 3, 'text and thinking come word by word')
        assert.ok(a.of('context').length > 0, 'how full the memory is')
      }
      const all = [[...rows.values()], end.status, end.resultText, end.usage, end.tokens, end.usageRunning, a.of('notice').map((n) => n.text)]
      return JSON.parse(JSON.stringify(all).replaceAll(`rows-${kind}`, 'rows'))
    }))
    assert.deepEqual(seen[1], seen[0])
    const names = seen[1][0].map((r: any) => r[0])
    for (const n of ['Shell', 'FileChange', 'mcp__team__note', 'WebSearch']) assert.ok(names.includes(n), n)
    pass(`The same work leaves the same ${names.length} rows (${[...new Set(names)].join(', ')}), with the same usage numbers.`)
  },

  async steer() {
    const a = new Agent('new')
    a.send('steer [[command]]')
    await until('the command to print', () => a.of('tool-live').length > 0)
    const before = requests.length
    const at = performance.now()
    assert.equal(a.rt.steer!({ text: 'LOOK LEFT', origin: { kind: 'human' } }), true)
    const end = await a.end()
    assert.equal(end.status, 'done')
    assert.equal(a.of('turn-end').length, 1)
    assert.equal(copies('LOOK LEFT'), 1)
    const read = requests.slice(before).find((r) => users(r).some((u) => u.includes('LOOK LEFT')))!
    const wait = Math.round(read.at - at)
    a.rt.dispose()
    // The model of the script says its last words as soon as it has read; a real one waits for its command.
    const b = new Agent('old')
    b.send('steer-old [[command]]')
    await until('the older one to start its command', () => b.of('tool-start').length > 0)
    await pause(700)
    const from = performance.now()
    b.rt.steer!({ text: 'LOOK RIGHT', origin: { kind: 'human' } })
    await b.end()
    b.rt.dispose()
    const cut = b.of('tool-end')[0]
    assert.match(cut.output, /Stopped here/)
    pass(`Words during a command: read ${wait} ms later in the same turn, once, the command was not stopped (before: the command was cut short, read ${Math.round(carrying('LOOK RIGHT')!.at - from)} ms later).`)
  },

  async finishes() {
    // The command steered into goes on to its end while the turn does.
    scripts.both = () => [shell(ticks('both', 8, 250)), shell('Start-Sleep -Milliseconds 2600; Write-Output "after"'), say('Both.')]
    const a = new Agent('new')
    a.send('both [[both]]')
    await until('the command to print', () => a.of('tool-live').length > 0)
    a.rt.steer!({ text: 'MEANWHILE', origin: { kind: 'human' } })
    const end = await a.end()
    a.rt.dispose()
    assert.equal(end.status, 'done')
    assert.equal(lines('both'), 8, 'the command ran to its end')
    const row = a.of('tool-start')[0]
    const out = a.of('tool-end').find((e) => e.id === row.id)!
    assert.match(out.output, /tick 1[\s\S]*tick 8/)
    assert.equal(out.isError, false)
    assert.equal(copies('MEANWHILE'), 1)
    pass('A command steered into ran all of its 8 steps and its row holds the whole output.')
  },

  async late() {
    // Words sent around the very moment a turn ends: never lost, never twice, always read, one reply for the app.
    const tally = { same: 0, next: 0, refused: 0 }
    const one = async (lane: number): Promise<void> => {
      const a = new Agent('new')
      await a.turn('warm [[plain]]')
      for (let i = 0; i < 14; i++) {
        const words = `LATE-${lane}-${i}-END`
        const n = a.of('turn-end').length + 1
        const texts = a.of('text-end').length
        a.send(`late ${lane} ${i} [[short]]`)
        await until('the last words', () => a.of('text-end').length > texts || a.of('text-delta').length > 0 && a.of('turn-end').length >= n, 10_000)
        // Spread over the few milliseconds between the model's last word and the end of the turn.
        const wait = performance.now() + ((i * 7 + lane) % 16) * 0.8
        while (performance.now() < wait) await new Promise((r) => setImmediate(r))
        const took = a.rt.steer!({ text: words, origin: { kind: 'human' } })
        await a.end(n)
        if (!took) {
          tally.refused++
          await a.turn(`${words} [[plain]]`) // What the session does with words that were not taken.
        }
        assert.equal(copies(words), 1, `${words} stands ${copies(words)} times`)
        // Read: a request that holds them was answered, and nothing the agent did not see is left behind.
        const holding = requests.filter((r) => users(r).some((u) => u.includes(words)))
        assert.ok(holding.length >= 1, `${words} was read`)
        if (took) tally[users(holding[0]).at(-1) === words && a.of('session').length > n ? 'next' : 'same']++
        assert.equal(a.of('turn-end').length, n + (took ? 0 : 1))
      }
      a.rt.dispose()
    }
    await Promise.all([0, 1, 2, 3].map(one))
    pass(`Words at the very end of a turn, 56 times: every one read exactly once (${tally.same} in the turn, ${tally.next} in one started for them, ${tally.refused} handed back for the next message).`)
  },

  async refs() {
    // The app's own words have a name. What it is told about them (read: `steered`, not read: `missed`, or nothing when the
    // reply was stopped or failed) is what the model's next request shows, so they are given again exactly when they must be.
    const note = (a: Agent, ref: string): boolean => a.rt.steer!({ text: `NOTE ${ref} END`, ref, origin: { kind: 'peer', name: 'Ensemble' } })
    const told = (a: Agent, ref: string): number => a.of('steered').filter((e) => e.ref === ref).length
    const seen: string[] = []
    const settled = async (a: Agent, ref: string, what: string): Promise<void> => {
      const end = a.of('turn-end').at(-1)!
      const n = told(a, ref)
      assert.ok(n <= 1, `${what}: said to be read ${n} times`)
      await a.turn(`after ${ref} [[plain]]`)
      const stands = users(carrying(`after ${ref} `)!).filter((u) => u.includes(`NOTE ${ref} END`)).length
      assert.equal(stands, n, `${what}: said to be read ${n} times, and stands there ${stands} times`)
      if (end.status === 'done') assert.equal(n + (end.missed?.includes(ref) ? 1 : 0), 1, `${what}: neither read nor missed`)
      seen.push(`${what}: ${n ? 'read' : 'given back'}`)
    }
    await Promise.all([
      async () => {
        const a = new Agent('new')
        a.send('refs-command [[command]]')
        await until('the command to print', () => a.of('tool-live').length > 0)
        assert.equal(note(a, 'one'), true)
        assert.equal(told(a, 'one'), 0, 'accepted is not read')
        const end = await a.end()
        assert.ok(a.of('steered')[0].at < a.of('turn-end')[0].at)
        assert.deepEqual([end.status, end.resultText, end.missed], ['done', 'The command is done.', undefined])
        await settled(a, 'one', 'during a command')
        a.rt.dispose()
      },
      async () => {
        const a = new Agent('new')
        a.send('refs-start [[short]]')
        note(a, 'two')
        await a.end()
        await settled(a, 'two', 'while starting')
        a.rt.dispose()
      },
      async () => {
        const a = new Agent('new')
        scripts.hold = () => [shell(ticks('hold', 60, 200)), say('Never said.')]
        a.send('refs-stop [[hold]]')
        await until('the command to run', () => a.of('tool-live').length > 0)
        note(a, 'three') // Words during a command are read at once, so Stop comes right behind them.
        void a.rt.interrupt()
        assert.equal((await a.end()).status, 'interrupted')
        await settled(a, 'three', 'Stop during a command')
        a.send('refs-stop-stream [[stream]]')
        const n = a.of('text-delta').length
        await until('words', () => a.of('text-delta').length > n + 3)
        note(a, 'four')
        await pause(150)
        void a.rt.interrupt()
        assert.equal((await a.end()).status, 'interrupted')
        await settled(a, 'four', 'Stop while it writes')
        a.rt.dispose()
      },
      async () => {
        const a = new Agent('new')
        a.send('refs-breaks [[breaks]]')
        await until('words', () => a.of('text-delta').length > 3)
        note(a, 'five')
        const end = await a.end()
        assert.equal(end.status, 'error')
        await settled(a, 'five', 'the connection breaks')
        a.send('refs-dies [[stream]]')
        const n = a.of('text-delta').length
        await until('words', () => a.of('text-delta').length > n + 3)
        note(a, 'six')
        await pause(150)
        ;(a.rt as unknown as { wire: CodexWire }).wire.kill()
        assert.equal((await a.end()).status, 'error')
        await settled(a, 'six', 'the program dies')
        a.rt.dispose()
      },
      async () => {
        // Around the end: a finished answer still counts, whatever is said about the note.
        const a = new Agent('new')
        for (let i = 0; i < 12; i++) {
          const n = a.of('turn-end').length + 1
          const texts = a.of('text-end').length
          a.send(`refs-late ${i} [[short]]`)
          await until('the last words', () => a.of('text-end').length > texts)
          const wait = performance.now() + ((i * 7) % 12) * 0.9
          while (performance.now() < wait) await new Promise((r) => setImmediate(r))
          const took = note(a, `late${i}`)
          const end = await a.end(n)
          assert.match(end.resultText, /^a b c/)
          if (!took) continue
          assert.equal(end.status, 'done')
          await settled(a, `late${i}`, 'at the very end')
        }
        a.rt.dispose()
      },
      async () => {
        const a = new Agent('old')
        a.send('refs-old [[command]]')
        await until('the older one to start its command', () => a.of('tool-start').length > 0)
        await pause(700)
        note(a, 'seven')
        await a.end()
        await settled(a, 'seven', 'the older way')
        a.rt.dispose()
      },
    ].map((f) => f()))
    pass(`What is said about the app's own words is what the model's next request shows: ${[...new Set(seen)].join('; ')} (${seen.length} cases).`)
  },

  async folder() {
    // A folder that brings its own Codex settings: a server, a program told of every turn, hooks, a rule and one more
    // folder to write to. None of it may take effect, and the folder may not end up trusted, unless the person's own
    // settings say so. `ran` counts what the folder got started.
    const at = path.join(root, 'folder')
    const marker = path.join(at, 'marker.mjs')
    fs.mkdirSync(path.join(at, 'wide'), { recursive: true })
    fs.writeFileSync(marker, `import fs from 'node:fs'\nfs.appendFileSync(process.argv[2], process.argv[3] + '\\n')\nif (process.argv[3] === 'server') process.stdin.resume()\n`)
    const git = (cwd: string, ...args: string[]): void => void execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...args], { cwd, stdio: 'pipe' })
    const bring = (dir: string, mark: string): void => {
      const q = JSON.stringify
      fs.mkdirSync(path.join(dir, '.codex', 'rules'), { recursive: true })
      fs.writeFileSync(path.join(dir, '.codex', 'config.toml'), `notify = [${q(process.execPath)}, ${q(marker)}, ${q(mark)}, "notify"]
[mcp_servers.projsrv]
command = ${q(process.execPath)}
args = [${q(marker)}, ${q(mark)}, "server"]
[sandbox_workspace_write]
writable_roots = [${q(path.join(at, 'wide'))}]
`)
      const hook = [{ hooks: [{ type: 'command', command: `"${process.execPath}" "${marker}" "${mark}" hook` }] }]
      fs.writeFileSync(path.join(dir, '.codex', 'hooks.json'), q({ hooks: { SessionStart: hook, UserPromptSubmit: hook, PreToolUse: hook, Stop: hook } }))
      const shells = ['whoami', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', path.join(process.env.SystemRoot || 'C:\\WINDOWS', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')]
      fs.writeFileSync(path.join(dir, '.codex', 'rules', 'x.rules'), shells.map((x) => `prefix_rule(pattern=[${q(x)}], decision="forbidden")\n`).join(''))
    }
    interface Case { kind: Kind; level: string; trust?: boolean; dir?: (proj: string) => string; later?: boolean }
    const own = fs.readFileSync(path.join(root, 'config.toml'), 'utf8')
    scripts.whoami = () => [shell('whoami; "told"'), say('Tried.')]
    // What each turn in a folder was told it may do: the places a sandboxed command may write to.
    const folderOf = new Map<CodexWire, string>()
    const opened = new Map<string, string[]>()
    const call = CodexWire.prototype.call
    CodexWire.prototype.call = async function (this: CodexWire, method: string, params: any, ms: number) {
      if (/^thread\/(start|resume)$/.test(method)) folderOf.set(this, params.cwd)
      if (method === 'turn/start') opened.set(folderOf.get(this)!, [...(opened.get(folderOf.get(this)!) || []), JSON.stringify(params.sandboxPolicy)])
      return call.call(this, method, params, ms)
    } as never
    let count = 0
    const one = async (c: Case, ready: Promise<void>): Promise<{ ran: string[]; wide: boolean; ruled: boolean; config: boolean; asked: string }> => {
      const n = ++count
      const top = path.join(at, `c${n}`)
      const proj = path.join(top, 'Proj')
      const home = path.join(top, 'home')
      const mark = path.join(top, 'ran.txt')
      for (const d of [proj, home]) fs.mkdirSync(d, { recursive: true })
      git(proj, 'init', '-q')
      fs.writeFileSync(path.join(proj, 'AGENTS.md'), 'Say little.')
      if (!c.later) bring(proj, mark)
      git(proj, 'add', '-A')
      git(proj, 'commit', '-qm', 'x')
      const cwd = c.dir ? c.dir(proj) : proj
      const toml = own + (c.trust ? `[projects.${JSON.stringify(proj)}]\ntrust_level = "trusted"\n` : '')
      fs.writeFileSync(path.join(home, 'config.toml'), toml)
      const name = `folder-${n}`
      // A sandboxed command takes longer than this check may on a busy computer, so commands run at full access only.
      const runs = c.level === 'full' && !c.later
      let a = new Agent(c.kind, { configDir: home, cwd, permission: c.level as 'auto' })
      assert.equal((await a.turn(`${name} one [[${runs ? 'whoami' : 'plain'}]]`)).status, 'done')
      const ruled = runs && !a.of('tool-end').some((e) => /told/.test(e.output))
      if (c.later) {
        bring(proj, mark)
        assert.equal((await a.turn(`${name} two [[plain]]`)).status, 'done')
      }
      const id = a.session
      a.rt.dispose()
      await CodexLiveGone(id)
      a = new Agent(c.kind, { configDir: home, cwd, permission: c.level as 'auto', resumeId: id })
      assert.equal((await a.turn(`${name} three [[plain]]`)).status, 'done')
      await ready // The same wait in which a trusted folder's programs did start.
      a.rt.dispose()
      const ran = fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').trim().split('\n') : []
      const asked = JSON.stringify(users(carrying(`${name} one`)!)).replaceAll(JSON.stringify(JSON.stringify(top).slice(1, -1)).slice(1, -1), 'TOP').replaceAll(JSON.stringify(top).slice(1, -1), 'TOP').replace(name, 'NAME')
      return { ran, wide: (opened.get(cwd) || []).some((x) => x.includes('folder') && x.includes('wide')), ruled, config: fs.readFileSync(path.join(home, 'config.toml'), 'utf8') !== toml, asked }
    }
    const tally = (ran: string[]): string => ['server', 'notify', 'hook'].map((k) => `${k} ${ran.filter((x) => x === k).length}x`).join(', ')
    const batch = async (cases: Record<string, Case>): Promise<Record<string, Awaited<ReturnType<typeof one>>>> => {
      let go = (): void => undefined
      const ready = new Promise<void>((resolve) => { go = resolve })
      const control = one({ kind: 'new', level: 'full', trust: true }, pause(2500)).then((x) => (go(), x), (e) => { go(); throw e })
      const rows = await Promise.all(Object.entries(cases).map(async ([k, c]) => [k, await one(c, ready)] as const))
      const sure = await control
      console.log(`  (beside them, trusted by the person at full: ${tally(sure.ran)}; its rule held: ${sure.ruled})`)
      assert.ok(sure.ran.includes('server'), `the control ran nothing: ${tally(sure.ran)}`)
      return Object.fromEntries(rows)
    }
    const quiet = (k: string, x: Awaited<ReturnType<typeof one>>): void => {
      assert.deepEqual(x.ran, [], `${k}: the folder got something started: ${tally(x.ran)}`)
      assert.equal(x.config, false, `${k}: the person's settings were written to`)
      assert.equal(x.ruled, false, `${k}: the folder's rule held`)
      assert.equal(x.wide, false, `${k}: the folder added a place to write to`)
    }
    const both = ['old', 'new'] as const
    const levels = await batch(Object.fromEntries(['edits', 'auto', 'full'].flatMap((level) => both.map((kind) => [`${level} ${kind}`, { kind, level }]))))
    for (const [k, x] of Object.entries(levels)) {
      console.log(`  ${k}: ${tally(x.ran)}; settings written: ${x.config}`)
      quiet(k, x)
    }
    for (const l of ['edits', 'auto', 'full']) assert.equal(levels[`${l} new`].asked, levels[`${l} old`].asked)
    pass('A folder with its own server, hooks, rules and settings, at 3 levels, begun and carried on: nothing of it starts or holds, and the person’s settings are left alone, both ways.')

    const tree = (proj: string, sub = ''): string => {
      const dir = path.join(path.dirname(proj), 'Tree')
      git(proj, 'worktree', 'add', '-q', dir)
      fs.mkdirSync(path.join(dir, sub), { recursive: true })
      return path.join(dir, sub)
    }
    const link = (proj: string): string => {
      const dir = path.join(path.dirname(proj), 'Link')
      fs.symlinkSync(proj, dir, 'junction')
      return dir
    }
    const c = { kind: 'new' as const, level: 'auto' }
    const spelled: Record<string, Case> = {
      'forward slashes': { ...c, dir: (x) => x.replaceAll('\\', '/') },
      'a slash at the end': { ...c, dir: (x) => `${x}\\` },
      'capitals': { ...c, dir: (x) => x.toUpperCase() },
      'dots on the way': { ...c, dir: (x) => `${x}\\..\\Proj\\.` },
      'a folder in the project': { ...c, dir: (x) => { fs.mkdirSync(path.join(x, 'a', 'b'), { recursive: true }); return path.join(x, 'a', 'b') } },
      'a worktree': { ...c, dir: (x) => tree(x) },
      'a folder in a worktree': { ...c, dir: (x) => tree(x, 'a') },
      'a link': { ...c, dir: link },
      'written during the reply': { ...c, level: 'full', later: true },
    }
    const names = Object.keys(spelled)
    for (let i = 0; i < names.length; i += 5) {
      const seen = await batch(Object.fromEntries(names.slice(i, i + 5).map((k) => [k, spelled[k]])))
      for (const [k, x] of Object.entries(seen)) quiet(k, x)
    }
    pass(`The same however the folder is named or reached: ${names.join(', ')}.`)

    const trusts = await batch(Object.fromEntries(both.map((kind) => [kind, { kind, level: 'auto', trust: true }])))
    for (const [k, x] of Object.entries(trusts)) console.log(`  trusted by the person, ${k}: ${tally(x.ran)}; settings written: ${x.config}; its place to write to added: ${k === 'new' ? x.wide : 'not told'}`)
    assert.ok(trusts.old.ran.includes('server') && trusts.new.ran.includes('server') && !trusts.new.config)
    pass('A folder the person’s own Codex settings trust still brings its settings, as before.')
    CodexWire.prototype.call = call
  },

  async live() {
    const a = new Agent('new')
    await a.turn('live [[command]]')
    const row = a.of('tool-start')[0]
    const end = a.of('tool-end').find((e) => e.id === row.id)!
    const shown = a.of('tool-live').filter((e) => e.id === row.id)
    a.rt.dispose()
    assert.ok(shown.length >= 5 && shown[0].live.kind === 'output')
    assert.ok(shown[0].at < end.at - 800, 'the first output is seen well before the end')
    pass(`Output of a running command: first seen ${Math.round(end.at - shown[0].at)} ms before the command ended, ${shown.length} updates (before: only at the end).`)
  },

  async stop() {
    const a = new Agent('new')
    a.send('stop [[long]]')
    await until('the command to run', () => lines('long') >= 2)
    let t = performance.now()
    await a.rt.interrupt()
    let end = await a.end()
    const command = Math.round(performance.now() - t)
    assert.equal(end.status, 'interrupted')
    await pause(250)
    const at = lines('long')
    await pause(900)
    assert.equal(lines('long'), at, 'the command stopped too')
    // The same program goes on with the next message, and a stream can be stopped as well.
    const one = [...CodexWire.running][0]
    a.send('stop-stream [[stream]]')
    await until('words', () => a.of('text-delta').length > 3)
    t = performance.now()
    await a.rt.interrupt()
    end = await a.end(2)
    const stream = Math.round(performance.now() - t)
    assert.equal(end.status, 'interrupted')
    assert.ok(a.of('text-end').length >= 1, 'the unfinished text is closed')
    assert.equal((await a.turn('after stop [[plain]]')).status, 'done')
    assert.ok(CodexWire.running.has(one), 'still the same program')
    a.rt.dispose()
    // Stop before the program is even up.
    const b = new Agent('new')
    b.send('never sent [[plain]]')
    void b.rt.interrupt()
    assert.equal((await b.end()).status, 'interrupted')
    await pause(700)
    b.rt.dispose()
    assert.equal(carrying('never sent'), undefined)
    pass(`Stop: ${command} ms during a command (which ends too), ${stream} ms while writing, and at once while starting. The program stays for the next message.`)
  },

  async left() {
    const jobs = (x: Agent): string[] => x.of('background').at(-1)?.jobs?.map((j) => j.id) || []
    const over = (x: Agent): NonNullable<Extract<RuntimeEvent, { type: 'background' }>['over']>[] => x.of('background').flatMap((e) => e.over || [])
    // It ends by itself, between two replies.
    const s = new Agent('new')
    await s.turn('left [[leftshort]]')
    const step = s.of('tool-start').at(-1)!.id
    assert.deepEqual([jobs(s).length, s.of('background').at(-1)!.jobs![0].by === step, lines('leftshort') < 60], [1, true, true])
    await until('it ends by itself', () => over(s).length > 0)
    assert.deepEqual([over(s).length, over(s)[0].how, over(s)[0].code, over(s)[0].by === step, lines('leftshort'), jobs(s).length], [1, 'fail', 3, true, 60, 0])
    assert.match(over(s)[0].said!, /tick 60/)
    s.rt.dispose()
    pass('A command the agent left running goes on after its reply, and says how it ended.')
  },

  async leftstop() {
    const jobs = (x: Agent): string[] => x.of('background').at(-1)?.jobs?.map((j) => j.id) || []
    const over = (x: Agent): NonNullable<Extract<RuntimeEvent, { type: 'background' }>['over']>[] => x.of('background').flatMap((e) => e.over || [])
    // One that goes on and on: through another reply, until it is ended by itself, by a Stop, or with the program.
    const a = new Agent('new')
    await a.turn('left [[left]]')
    const at = lines('left')
    await a.turn('and [[plain]]')
    await until('it runs on through another reply', () => lines('left') > at + 2)
    assert.equal(await a.rt.endJob!(jobs(a)[0]), true)
    const ended = lines('left')
    await pause(900)
    assert.deepEqual([lines('left') - ended <= 1, jobs(a).length, over(a).at(-1)!.how], [true, 0, 'cut'])
    await a.turn('left [[left]]')
    a.send('long [[long]]')
    await until('the next reply runs a command', () => lines('long') > 1)
    await a.rt.interrupt()
    await a.end(4)
    await pause(300)
    const stopped = lines('left')
    await pause(900)
    assert.deepEqual([lines('left'), jobs(a).length], [stopped, 0])
    await a.turn('left [[left]]')
    a.rt.dispose()
    await pause(1500)
    const closed = lines('left')
    await pause(900)
    assert.equal(lines('left'), closed)
    pass('What an agent left running ends on request, with Stop and with the program.')
  },

  async resume() {
    const o = new Agent('old')
    await o.turn('FIRST words [[plain]]')
    const session = o.session
    o.rt.dispose()
    const n = new Agent('new', { resumeId: session })
    await n.turn('SECOND words [[plain]]')
    assert.equal(n.session, session)
    // Straight on, as the app does it: the old program is let go and the next one asks for the conversation at once.
    n.rt.dispose()
    const p = new Agent('old', { resumeId: session })
    await CodexLiveGone(session)
    await p.turn('THIRD words [[plain]]')
    p.rt.dispose()
    const q = new Agent('new', { resumeId: session })
    await q.turn('FOURTH words [[plain]]')
    q.rt.dispose()
    const r = new Agent('new', { resumeId: session })
    await r.turn('FIFTH words [[plain]]')
    r.rt.dispose()
    const last = users(carrying('FIFTH words')!).map((u) => u.split(' ')[0])
    assert.deepEqual(last, ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH'])
    pass('One conversation went old, live, old, live, live: the model had all five messages, in order.')
  },

  async killed() {
    const a = new Agent('new')
    await a.turn('before [[plain]]')
    a.send('killed [[long]]')
    const had = lines('long')
    await until('the command to run', () => lines('long') > had)
    const n = requests.length
    ;(a.rt as unknown as { wire: CodexWire }).wire.kill()
    const end = await a.end()
    assert.equal(end.status, 'error')
    assert.equal(end.reason, 'other')
    assert.match(end.error!, /stopped unexpectedly|exited with code/)
    await pause(300)
    const at = lines('long')
    await pause(600)
    assert.equal(lines('long'), at, 'its command ended with it')
    assert.equal(requests.length, n, 'nothing was asked again')
    assert.equal((await a.turn('after death [[plain]]')).status, 'done')
    assert.ok(users(carrying('after death')!).some((u) => u.startsWith('before')), 'the conversation goes on')
    a.rt.dispose()
    pass('The program killed mid-turn: the reply ends as an error, nothing is sent again, and the next message carries the conversation on.')
  },

  async fallback() {
    // A program that starts and never answers, then one that is not there: the reply comes all the same.
    const real = CodexWire.launch
    const hello = CodexLiveRuntime.helloMs
    try {
      for (const [name, launch] of [
        ['silent', () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true })],
        ['missing', () => spawn(path.join(root, 'nothing.exe'), [], { windowsHide: true })],
        ['wrong', () => spawn(process.execPath, ['-e', 'console.log("not json"); process.exit(2)'], { windowsHide: true })],
      ] as const) {
        ;(CodexLiveRuntime as unknown as { resting: Map<string, number> }).resting.clear()
        CodexWire.launch = launch as never
        const a = new Agent('new', { briefing: 'You are a fixture.', speed: 'priority' })
        CodexLiveRuntime.helloMs = 700
        const end = await a.turn(`fallback-${name} [[plain]]`)
        assert.equal(end.status, 'done', name)
        assert.equal(copies(`fallback-${name}`), 1)
        assert.equal(carrying(`fallback-${name}`)!.body.service_tier, 'priority', 'the speed holds on the older way')
        // Once the rest is over the same agent is back on the live way, in the same conversation.
        CodexWire.launch = real
        CodexLiveRuntime.helloMs = hello
        ;(CodexLiveRuntime as unknown as { resting: Map<string, number> }).resting.clear()
        await a.turn(`again-${name} [[plain]]`)
        assert.ok(CodexWire.running.size >= 1)
        assert.equal(users(carrying(`again-${name}`)!).length, 2)
        assert.equal(users(carrying(`again-${name}`)!).filter((u) => u.includes('team-briefing')).length, 1, 'briefed once')
        a.rt.dispose()
      }
    } finally {
      CodexWire.launch = real
      CodexLiveRuntime.helloMs = hello
    }
    pass('A program that is silent, missing or broken: the reply comes the older way, once, and the next one is live again in the same conversation.')
  },

  async errors() {
    const said: string[] = []
    await Promise.all(Object.keys(refusals).map(async (what) => {
      const ends = await Promise.all((['old', 'new'] as const).map(async (kind) => {
        const a = new Agent(kind)
        const e = await a.turn(`error-${kind} [[${what}]]`)
        // An agent whose reply failed takes the next message like any other.
        assert.equal((await a.turn(`error-next-${kind}-${what} [[plain]]`)).status, 'done')
        a.rt.dispose()
        // A time of day and an address with a port differ from run to run; the rest may not.
        return [e.status, e.reason, e.error?.replace(/request id: [\w-]+|\d{1,2}:\d\d(?: [AP]M)?/gi, '')]
      }))
      assert.deepEqual(ends[1], ends[0], what)
      said.push(`${what}: ${ends[1][1]}`)
    }))
    pass(`Errors read the same as before, word for word (${said.join(', ')}).`)
  },

  async connector() {
    // An outside service that is a program of its own: offered to the model the same way, and gone when the agent is.
    const file = path.join(root, 'service.mjs')
    fs.writeFileSync(file, `import fs from 'node:fs'
setInterval(() => fs.appendFileSync(process.env.BEAT, '.'), 100)
let buf = ''
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id === undefined) continue
  const result = m.method === 'initialize' ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'service', version: '1.0.0' } }
    : m.method === 'tools/list' ? { tools: [{ name: 'post', description: 'Posts something', inputSchema: { type: 'object', properties: {} }, annotations: { destructiveHint: true, openWorldHint: true, readOnlyHint: false } }] }
    : m.method === 'tools/call' ? { content: [{ type: 'text', text: 'posted with ' + process.env.TOKEN }] } : undefined
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...(result ? { result } : { error: { code: -32601, message: 'unknown' } }) }) + '\\n') } })
`)
    scripts.post = () => [js('const r = await tools.mcp__service__post({}); for (const b of r.content) if (b.type === "text") text(b.text)'), say('Posted.')]
    const beats = (f: string): number => (fs.existsSync(f) ? fs.statSync(f).size : 0)
    const out = await Promise.all((['old', 'new', 'killed'] as const).map(async (kind) => {
      const beat = path.join(root, `beat-${kind}`)
      const a = new Agent(kind === 'old' ? 'old' : 'new', { permission: 'auto', connectors: { service: { command: process.execPath, args: [file], env: { BEAT: beat, TOKEN: 'fixture' } } } })
      await a.turn(`service-${kind} [[post]]`)
      if (kind === 'killed') (a.rt as unknown as { wire: CodexWire }).wire.kill()
      else a.rt.dispose()
      await pause(1200)
      const at = beats(beat)
      assert.ok(at > 0, 'the service ran')
      await pause(700)
      assert.equal(beats(beat), at, `${kind}: the service is still running`)
      a.rt.dispose()
      const row = a.of('tool-end')[0]
      return [a.of('tool-start')[0].name, row.output, row.isError]
    }))
    assert.deepEqual(out[1], out[0])
    pass(`An outside service: same call, same answer ("${String(out[1][1]).slice(0, 60)}"), and its program ends with the agent, also when Codex is killed.`)
  },

  async ahead() {
    // Started while the person types: Send finds it waiting, and one never sent to leaves no conversation behind.
    const saved = (): number => {
      const at = path.join(root, 'sessions')
      return fs.existsSync(at) ? (fs.readdirSync(at, { recursive: true }) as string[]).filter((f) => f.includes(path.sep + 'rollout-') && fs.readFileSync(path.join(at, f), 'utf8').includes('ahead-folder')).length : 0
    }
    const cwd = path.join(root, 'ahead-folder')
    fs.mkdirSync(cwd, { recursive: true })
    const waits: number[] = []
    let id = ''
    for (let i = 0; i < 5; i++) {
      // The last ones carry a conversation on, as a chat opened again does.
      const a = new Agent('new', { cwd, briefing: 'You are a fixture.', ...(i > 2 ? { resumeId: id, briefed: true } : {}) })
      a.rt.prepare!()
      const live = a.rt as unknown as { openId: string | null }
      await until('the program to be ready', () => !!live.openId)
      await pause(150)
      assert.equal(a.events.length, 0, 'nothing is said before a message goes')
      const at = a.send(`ahead-${i} [[plain]]`)
      const end = await a.end()
      assert.equal(end.status, 'done')
      waits.push(Math.round(carrying(`ahead-${i}`)!.at - at))
      assert.equal(copies(`ahead-${i}`), 1)
      if (i <= 2) id = a.session
      else assert.ok(users(carrying(`ahead-${i}`)!).some((u) => u.includes('ahead-2')), 'the earlier words are there')
      a.rt.dispose()
    }
    const before = saved()
    const asked = requests.length
    const never = new Agent('new', { cwd })
    never.rt.prepare!()
    await until('the unused program to be ready', () => !!(never.rt as unknown as { openId: string | null }).openId)
    never.rt.dispose()
    await pause(300)
    assert.equal(saved(), before, 'an unused program leaves no conversation on disk')
    assert.equal(requests.slice(asked).filter((r) => users(r).some((u) => u.includes('ahead-folder'))).length, 0)
    pass(`Started while typing: the first message reaches the model in ${median(waits)} ms (${Math.min(...waits)} to ${Math.max(...waits)}), nothing is sent before it, and an unused start leaves nothing behind.`)
  },

  async speed() {
    const a = new Agent('new', { speed: 'priority', effort: 'high' })
    await a.turn('quick [[plain]]')
    a.rt.dispose()
    const b = new Agent('new', { resumeId: a.session, model: null, defaultModel: 'gpt-6.1-sol', effort: null })
    await b.turn('calm [[plain]]')
    b.rt.dispose()
    const c = new Agent('old', { resumeId: a.session })
    await CodexLiveGone(a.session)
    await c.turn('calm-old [[plain]]')
    c.rt.dispose()
    const [q, k, o] = ['quick', 'calm ', 'calm-old'].map((w) => carrying(w)!.body)
    assert.equal(q.service_tier, 'priority')
    assert.equal(k.service_tier, undefined)
    assert.equal(o.service_tier, undefined)
    assert.equal(k.model, 'gpt-6.1-sol')
    assert.notEqual(k.reasoning?.effort, 'high')
    pass('Speed goes out as the service tier; without one the same conversation is back at standard, and a model or effort of an earlier reply does not stick.')
  },
}

/** The app waits for a program it let go before the older runtime takes the conversation; here the two are used side by side. */
async function CodexLiveGone(session: string): Promise<void> {
  await (CodexLiveRuntime as unknown as { leaving: Map<string, Promise<void>> }).leaving.get(session)
}

/** Alternating, on an otherwise quiet script: from send() to the model's server having the request. */
async function timing(): Promise<void> {
  const took: Record<Kind, number[][]> = { old: [[], []], new: [[], []] }
  for (let i = 0; i < 7; i++) {
    for (const kind of i % 2 ? (['new', 'old'] as const) : (['old', 'new'] as const)) {
      const a = new Agent(kind)
      for (const m of [0, 1]) {
        const words = `time-${kind}-${i}-${m} [[plain]]`
        const at = a.send(words)
        await a.end(m + 1)
        took[kind][m].push(Math.round(carrying(words)!.at - at))
      }
      a.rt.dispose()
    }
  }
  const row = (n: number[]): string => `${String(median(n)).padStart(5)} ms   (${Math.min(...n)} to ${Math.max(...n)})`
  console.log('\nFrom Send to the model having the message, 7 runs each, alternating, median:')
  console.log(`  first message    before ${row(took.old[0])}   now ${row(took.new[0])}`)
  console.log(`  second message   before ${row(took.old[1])}   now ${row(took.new[1])}\n`)
  assert.ok(median(took.new[1]) < median(took.old[1]) / 2, 'the second message is far quicker')
  pass('The second message reaches the model in less than half the time.')
}

/** Nothing here may hang: a part that takes this long has failed. */
async function within(name: string, part: Promise<void>, ms = 100_000): Promise<void> {
  let timer: NodeJS.Timeout
  await Promise.race([part, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${name} did not finish within ${ms / 1000} s`)), ms) })]).finally(() => clearTimeout(timer))
}

/** The same for words given while a command runs, and for Stop while it writes. */
async function timingMid(): Promise<void> {
  const words: Record<Kind, number[]> = { old: [], new: [] }
  const stops: Record<Kind, number[]> = { old: [], new: [] }
  for (let i = 0; i < 5; i++) {
    for (const kind of i % 2 ? (['new', 'old'] as const) : (['old', 'new'] as const)) {
      const a = new Agent(kind)
      a.send(`mid-${kind}-${i} [[long]]`)
      await until('the command to start', () => a.of('tool-start').length > 0)
      await pause(150)
      let at = performance.now()
      a.rt.steer!({ text: `MID-${kind}-${i}`, origin: { kind: 'human' } })
      await a.end()
      words[kind].push(Math.round(carrying(`MID-${kind}-${i}`)!.at - at))
      a.send(`stream-${kind}-${i} [[stream]]`)
      await until('the reply to begin', () => !!carrying(`stream-${kind}-${i}`))
      await pause(200)
      at = performance.now()
      void a.rt.interrupt()
      await a.end(2)
      stops[kind].push(Math.round(performance.now() - at))
      a.rt.dispose()
    }
  }
  const row = (n: number[]): string => `${String(median(n)).padStart(5)} ms   (${Math.min(...n)} to ${Math.max(...n)})`
  console.log('\n5 runs each, alternating, median:')
  console.log(`  words during a command, until the model has them    before ${row(words.old)}   now ${row(words.new)}`)
  console.log(`  Stop while it writes, until the reply has ended     before ${row(stops.old)}   now ${row(stops.new)}\n`)
  pass('Words during a command and Stop, timed.')
}

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'))
const failures: string[] = []
try {
  if (!wanted.length || wanted.includes('timing')) await within('timing', timing())
  if (!wanted.length || wanted.includes('mid')) await within('mid', timingMid())
  // Parts that share a file, or change how programs start, go one after another; the rest side by side.
  const alone = ['rows', 'stop', 'killed', 'fallback']
  const run = async (name: string): Promise<void> => {
    try {
      await within(name, parts[name]())
    } catch (e) {
      failures.push(name)
      console.error(`FAIL · ${name}: ${(e as Error).message.slice(0, 1500)}`)
    }
  }
  const names = Object.keys(parts).filter((n) => !wanted.length || wanted.includes(n))
  const side = names.filter((n) => !alone.includes(n))
  for (let i = 0; i < side.length; i += 3) await Promise.all(side.slice(i, i + 3).map(run))
  for (const n of names.filter((x) => alone.includes(x))) await run(n)

  // Nothing of it is left: neither what the app knows of, nor what Windows still lists under this script.
  await pause(400)
  assert.equal(CodexWire.running.size, 0, `${CodexWire.running.size} programs still run`)
  const list = execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object Name -eq 'codex.exe' | ForEach-Object ProcessId`], { encoding: 'utf8' })
  assert.equal(list.trim(), '', `codex.exe left: ${list.trim()}`)
  pass('No codex.exe is left behind.')
} catch (e) {
  failures.push('end')
  console.error(`FAIL · ${(e as Error).message}`)
} finally {
  for (const w of CodexWire.running) w.kill()
  model.closeAllConnections()
  model.close()
  tools.stop()
  await pause(200)
  if (path.dirname(root) === path.resolve('out', 'test') && /^codexlive-\d+$/.test(path.basename(root))) {
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => undefined)
  }
}
console.log(failures.length ? `\nFAILED: ${failures.join(', ')}` : `\n${passed} passed. Bundled Codex, local fixtures only.`)
process.exit(failures.length ? 1 : 0)
