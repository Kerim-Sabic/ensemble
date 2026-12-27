// The saver's part of a ChatGPT agent, with the real program and a scripted model on 127.0.0.1: no account, no network.
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { CodexLiveRuntime } from '../../src/main/providers/codex-live'
import { CodexWire } from '../../src/main/providers/codex-wire'
import type { RuntimeEvent, RuntimeOptions } from '../../src/main/providers/types'
import { HAND_BACK_WORDS, SUMMARY_AT, summaryPoint } from '../../src/main/saver/codex'
import type { Ctx } from './ctx'

const NOTES = 'What the person said that still holds, word for word, latest first:\n- "Never touch the harbour prices."'

export default async function codexsave100({ check, same, until, work }: Ctx): Promise<void> {
  const top = fs.mkdtempSync(path.join(work, 'codexsave-'))
  const home = (own: string): string => {
    const dir = fs.mkdtempSync(path.join(top, 'home-'))
    fs.writeFileSync(path.join(dir, 'config.toml'), own)
    return dir
  }
  same('an earlier summary is asked for', summaryPoint(home('model = "x"\n')), { model_auto_compact_token_limit: SUMMARY_AT })
  same('the person’s own point stands', summaryPoint(home('model = "x"\nmodel_auto_compact_token_limit = 300000\n')), {})
  same('without any settings too', summaryPoint(path.join(top, 'nowhere')), { model_auto_compact_token_limit: SUMMARY_AT })

  const binary = path.resolve('node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
  if (process.platform !== 'win32' || !fs.existsSync(binary)) return
  /** What the program asked the model, and what the model says it has read by then. */
  let asked: string[] = []
  let size = 0
  const model = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      if (req.method !== 'POST') return void res.writeHead(404).end()
      asked.push(body)
      // First a step that leaves the conversation at `size`; then, if asked, a summary; then the answer.
      const first = asked.length === 1
      const item = first
        ? { type: 'function_call', id: 'f1', call_id: 'c1', name: 'update_plan', arguments: JSON.stringify({ plan: [{ step: 'Weigh the boats', status: 'in_progress' }] }), status: 'completed' }
        : { type: 'message', id: `m${asked.length}`, role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }], status: 'completed' }
      const n = first ? size : 9000
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const [type, more] of [['response.created', { response: { id: 'r', status: 'in_progress' } }], ['response.output_item.done', { output_index: 0, item }], ['response.completed', { response: { id: 'r', status: 'completed', output: [item], usage: { input_tokens: n, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: n + 1 } } }]] as const) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`)
      res.end()
    })
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  const env: Record<string, string | undefined> = { HOME: top, USERPROFILE: top, HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', ALL_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1', OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined }
  const was = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]))
  const put = (all: Record<string, string | undefined>): void => { for (const [k, v] of Object.entries(all)) if (v === undefined) delete process.env[k]; else process.env[k] = v }
  put(env)
  const one = async (tokens: number, saver: boolean): Promise<{ events: RuntimeEvent[]; asked: string[] }> => {
    asked = []
    size = tokens
    const dir = home(`model_provider = "loopback"\n[model_providers.loopback]\nname = "fixture"\nbase_url = "http://127.0.0.1:${(model.address() as AddressInfo).port}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\nrequest_max_retries = 0\nstream_max_retries = 0\n[windows]\nsandbox = "unelevated"\n[analytics]\nenabled = false\n[features]\nplugins = false\napps = false\nremote_plugin = false\n`)
    const cwd = fs.mkdtempSync(path.join(top, 'proj-'))
    const events: RuntimeEvent[] = []
    const rt = new CodexLiveRuntime({
      account: { id: 'gpt', name: 'Fixture', provider: 'chatgpt' }, configDir: dir, cwd, permission: 'auto', model: 'gpt-6.3-astra', briefing: '', tools: [], executable: binary,
      ...(saver ? { saver: { folder: top, keep: () => null, handBack: () => NOTES } } : {}),
      host: { emit: (e: RuntimeEvent) => events.push(e), askPermission: async () => ({ decision: 'deny' }), askQuestion: async () => null },
    } as unknown as RuntimeOptions)
    try {
      rt.send({ text: 'Weigh the boats.', origin: { kind: 'human' } })
      await until('the reply', () => events.some((e) => e.type === 'turn-end'), 40_000)
    } finally {
      rt.dispose()
    }
    return { events, asked }
  }
  try {
    const long = await one(190_000, true)
    const told = long.events.find((e) => e.type === 'summarised')
    same('the real program summarises past 180,000 tokens, and the app writes it down', told && { trigger: told.trigger, pre: told.pre }, { trigger: 'auto', pre: 190_001 })
    const last = long.asked[long.asked.length - 1] || ''
    check('what the person said is in front of the model right after', long.asked.length >= 3 && last.includes('Never touch the harbour prices') && last.includes(HAND_BACK_WORDS.slice(0, 40)), `${long.asked.length} requests`)
    same('the reply ends as it should, once', long.events.filter((e) => e.type === 'turn-end').map((e) => (e.type === 'turn-end' ? e.status : '')), ['done'])
    const short = await one(170_000, true)
    same('below that the conversation stays whole', [short.asked.length, short.events.some((e) => e.type === 'summarised')], [2, false])
    const side = await one(190_000, false)
    same('a question on the side keeps the program’s own point', [side.asked.length, side.events.some((e) => e.type === 'summarised')], [2, false])
    // Shortened just as a reply ends: the program takes nothing in any more, so the record goes with the next message, once.
    const calls: { method: string; text: string }[] = []
    const late = new CodexLiveRuntime({ account: { id: 'gpt', name: 'Fixture', provider: 'chatgpt' }, configDir: top, cwd: top, permission: 'auto', briefing: '', tools: [], executable: binary, saver: { folder: top, keep: () => null, handBack: () => NOTES }, host: { emit: () => undefined } } as unknown as RuntimeOptions)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inside = late as any
    inside.wire = { call: async (method: string, p: unknown) => { calls.push({ method, text: JSON.stringify(p) }); if (method === 'turn/steer') throw new Error('no reply is running'); return { turn: { id: 'n' } } }, close: async () => undefined }
    inside.openId = 't'
    inside.shortened({ turnId: 'old' })
    await new Promise((r) => setTimeout(r, 20))
    for (const text of ['Go on.', 'And then?']) { void inside.turn({ text }, { steers: [] }, () => undefined).catch(() => undefined); await new Promise((r) => setTimeout(r, 20)) }
    const begun = calls.filter((c) => c.method === 'turn/start').map((c) => c.text)
    same('what the program did not take in time goes with the next message, and only once', [begun.length, begun[0]?.includes('Never touch the harbour prices'), begun[0]?.includes('Go on.'), begun[1]?.includes('harbour prices')], [2, true, true, false])
    inside.wire = null
  } finally {
    put(was)
    model.closeAllConnections()
    model.close()
    await until('the real programs to end', () => CodexWire.running.size === 0, 5000).catch(() => undefined)
    await fs.promises.rm(top, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => undefined)
  }
}
