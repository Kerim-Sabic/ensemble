// Windows transport regression. The real bundled client and Ensemble adapter talk only to
// loopback fixtures. No account, file upload, ffmpeg, paid request or model inference.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs'
import { clipIdentity } from '../src/main/providers/video-timeline'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { crc32, deflateSync, zstdDecompressSync } from 'node:zlib'
import { Codex } from '@openai/codex-sdk'
import { z } from 'zod'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CodexRuntime } from '../src/main/providers/codex'
import type { RuntimeEvent } from '../src/main/providers/types'
import { ToolServer } from '../src/main/toolserver'

const model = 'gpt-6.3-astra'
const packed = process.argv.includes('--packed')
const labelled = process.argv.includes('--labelled')
const binary = path.resolve(packed ? 'dist/win-unpacked/resources/app.asar.unpacked' : '.',
  'node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
assert.ok(fs.existsSync(binary), 'Run this check on Windows x64 with the bundled Codex installed')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-av-'))
const file = path.join(root, 'synthetic.mp4') // An identifier only. The test tools generate all media.
fs.writeFileSync(file, 'Local mock for the loopback transport')
const ref = 'fixture-private-source'
const count = 6
const size = 12

// The first page fits in a normal event. Consecutive large pages reproduce the real client's
// abridged activity log. Every picture is distinct so a repeated or out-of-order page fails.
function picture(seed: number, side: number) {
  function chunk(name: string, data: Buffer) {
    const bytes = Buffer.alloc(data.length + 12)
    bytes.writeUInt32BE(data.length)
    bytes.write(name, 4)
    data.copy(bytes, 8)
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
    return bytes
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(side)
  header.writeUInt32BE(side, 4)
  header[8] = 8
  header[9] = 2
  const rgb = Buffer.alloc((3 * side + 1) * side)
  for (let i = 0; i < rgb.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    if (i % (side * 3 + 1)) rgb[i] = seed >>> 24
  }
  const bytes = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rgb)), chunk('IEND', Buffer.alloc(0))])
  return { mime: 'image/png', data: bytes.toString('base64') }
}

// 400 ms of mono PCM per 12 frames at 30 fps. Each page has a different tone.
function sound(page: number) {
  const rate = 16000
  const n = rate * size / 30
  const wave = Buffer.alloc(44 + n * 2)
  wave.write('RIFF')
  wave.writeUInt32LE(wave.length - 8, 4)
  wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16)
  wave.writeUInt16LE(1, 20)
  wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(rate, 24)
  wave.writeUInt32LE(rate * 2, 28)
  wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34)
  wave.write('data', 36)
  wave.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wave.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * (220 + page * 55) * i / rate)), 44 + i * 2)
  return { mime: 'audio/wav', data: wave.toString('base64') }
}

const pages = Array.from({ length: count }, (_, i) => ({
  images: Array.from({ length: size }, (_, j) => picture(1 + i * size + j, i ? 160 : 32)),
  audio: [sound(i)],
}))
const poster = picture(1234, 64)
// One test-only video source with time labels immediately preceding the
// corresponding data. Input cursor deliberately absent on every request.
// This tests the client's real truncation and the app's progression check.
let sampleSent = 0
const labelledSource = http.createServer(async (req,res) => {
  if (req.url !== '/times' || req.method !== 'POST') return res.writeHead(405).end()
  const mcp = new McpServer({ name:'fixture',version:'1.0.0' })
  const label=(text:string)=>({type:'text' as const,text})
  mcp.registerTool('get_metadata', {inputSchema:{path:z.literal(file)}},
    async()=>({content:[label(JSON.stringify({source_ref:ref}))]}))
  mcp.registerTool('video_view', {inputSchema:{source_ref:z.literal(ref),start:z.literal(0),end:z.number(),
    fps:z.literal(30),modalities:z.array(z.string())}}, async()=>{
    const i=sampleSent++
    if (i>=pages.length) return {isError:true,content:[label('No pages left')]}
    const report = label(JSON.stringify({window_seconds:[0,2.4],frame_count:size,next_cursor:i+1<count?'private-page-'+(i+1):null}))
    const samples=pages[i].images.flatMap((f,j)=>[
      label('Frame at '+((i*size+j)/30).toFixed(6)+' seconds.'),
      {type:'image' as const,mimeType:f.mime,data:f.data},
    ])
    return {content:[report,...samples,label('Audio ['+i*size/30+'s, '+(i+1)*size/30+'s]'),
      {type:'audio' as const,mimeType:pages[i].audio[0].mime,data:pages[i].audio[0].data}]}
  })
  const transport = new StreamableHTTPServerTransport({sessionIdGenerator:undefined})
  res.once('close',()=>{void transport.close();void mcp.close()})
  try {
    await mcp.connect(transport)
    await transport.handleRequest(req,res)
  } catch {
    if(!res.headersSent)res.writeHead(500)
    res.end()
  }
})
let labelsUrl:string|undefined
if(labelled){
  labelledSource.listen(0,'127.0.0.1')
  await once(labelledSource,'listening')
  const address=labelledSource.address()
  assert.ok(address&&typeof address!=='string')
  labelsUrl='http://127.0.0.1:'+address.port+'/times'
  CodexRuntime.clipTiming=async()=>({duration:2.4,frames:72,fps:30,hasAudio:true,videoEnd:2.4,audioEnd:2.4})
}
const server = new ToolServer()
await server.start()
const video = server.register('video', [
  { name: 'get_metadata', description: 'Identify the fixture', schema: { path: z.literal(file) }, run: async () => JSON.stringify({ source_ref: ref }) },
  { name: 'video_view', description: 'A page of the fixture',
    schema: { source_ref: z.literal(ref), start: z.number(), end: z.number(), fps: z.number(), modalities: z.array(z.string()), cursor: z.string().optional() },
    run: async ({ cursor }) => {
      const i = cursor ? Number(String(cursor).split('-').pop()) : 0
      return { text: JSON.stringify({ window_seconds: [0, 2.4], frame_count: size, next_cursor: i + 1 < count ? 'private-page-' + (i + 1) : null }), ...pages[i] }
    } },
])
const team = server.register('team', [
  { name: 'watch_video', description: 'Synthetic player image', schema: {}, run: async () => ({ text: 'Picture only', images: [poster] }) },
])

// Drive a fixed conversation with the same forwarding calls the chat asks the model to make.
// No code comes from the client. Only the constants below are sent as tool calls.
const calls = pages.map((_, i) => {
  const input = { source_ref: ref, start: 0, end: 2.4, fps: 30, modalities: ['frames', 'audio'], cursor: i && !labelled ? 'private-page-' + i : undefined }
  const setup = i ? '' : 'await tools.mcp__video_understanding__get_metadata(' + JSON.stringify({ path: file }) + ');'
  return setup + 'const r=await tools.mcp__video_understanding__video_view(' + JSON.stringify(input) + ');' +
    'for(const b of r.content){if(b.type==="image")image(b);else if(b.type==="audio")audio(b);else text(b.text)}'
})
calls.push('const r=await tools.mcp__team__watch_video({});for(const b of r.content)if(b.type==="image")image(b)')
let requests = 0
let delivered = false
const endpoint = http.createServer(async (req, res) => {
  if (!req.url?.startsWith('/v1/responses') || req.method !== 'POST') return res.writeHead(404).end()
  try {
    const parts: Buffer[] = []
    for await (const b of req) parts.push(b)
    const raw = Buffer.concat(parts)
    const json = JSON.parse((req.headers['content-encoding'] === 'zstd' ? zstdDecompressSync(raw) : raw).toString())
    const n = requests++
    if (n === calls.length) {
      const input = JSON.stringify(json.input)
      assert.equal((input.match(/"type":"input_image"/g) || []).length, size * count + 1)
      assert.equal((input.match(/"type":"input_audio"/g) || []).length, count)
      let at = 0
      for (const part of [...pages.flatMap(p => [...p.images, ...p.audio]), poster]) {
        const offset = input.indexOf(part.data, at)
        assert.ok(offset >= at, 'media missing, changed, or out of order')
        at = offset + part.data.length
      }
      delivered = true
    }
    const item = n < calls.length
      ? { type: 'custom_tool_call', namespace: 'functions', name: 'exec', call_id: 'c' + n, input: calls[n], id: 'call' + n, status: 'completed' }
      : { type: 'message', id: 'final', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }], status: 'completed' }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    function event(type: string, payload: object) {
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...payload }) + '\n\n')
    }
    event('response.created', { response: { id: 'r' + n, status: 'in_progress' } })
    event('response.output_item.done', { output_index: 0, item })
    event('response.completed', { response: { id: 'r' + n, status: 'completed', output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } })
    res.end()
  } catch (error) {
    console.error((error as Error).message.slice(0, 160))
    res.writeHead(500).end()
  }
})

let short = 0
try {
  endpoint.listen(0, '127.0.0.1')
  await once(endpoint, 'listening')
  const address = endpoint.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port + '/v1'
  // Only pass OS variables. Supplying env replaces the SDK's normal inherited environment.
  const env: Record<string, string> = {
    CODEX_HOME: root, HOME: root, USERPROFILE: root, APPDATA: root, LOCALAPPDATA: root,
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1',
    GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL', GIT_ALLOW_PROTOCOL: 'file',
  }
  for (const key of ['PATH', 'SystemRoot', 'ComSpec', 'WINDIR', 'TMP', 'TEMP', 'PATHEXT', 'ProgramFiles']) {
    if (process.env[key]) env[key] = process.env[key]!
  }
  const codex = new Codex({ codexPathOverride: binary, baseUrl: base, env, config: {
    model_provider: 'loopback', model_providers: { loopback: { name: 'local fixture', base_url: base, wire_api: 'responses', requires_openai_auth: false, request_max_retries: 0, stream_max_retries: 0 } },
    features: { sleep_tool: false, multi_agent: false, plugins: false, apps: false, remote_plugin: false,
      skill_mcp_dependency_install: false, api_key_model_discovery: false }, agents: { enabled: false },
    apps: { connector_openai_video_tool: { enabled: false } }, analytics: { enabled: false },
    mcp_servers: { video_understanding: { url: labelsUrl || video!, default_tools_approval_mode: 'approve' }, team: { url: team!, default_tools_approval_mode: 'approve' } },
  } })
  const trace: RuntimeEvent[] = []
  // Retain Ensemble's runtime, receipt parser, cancellation, MCP server, SDK and executable.
  // Replace the thread factory so even a reconnect can only select the local endpoint.
  const Base = CodexRuntime as unknown as new (o: unknown) => Pick<CodexRuntime, 'send' | 'dispose'>
  class LocalRuntime extends Base {
    makeThread() {
      return codex.startThread({ workingDirectory: root, skipGitRepoCheck: true, model, approvalPolicy: 'never',
        sandboxMode: 'read-only', networkAccessEnabled: false, webSearchMode: 'disabled' })
    }
  }
  let finish!: () => void
  let timer: NodeJS.Timeout
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve
    timer = setTimeout(() => reject(new Error('Timed out waiting for the local Codex client')), 45_000)
  })
  const runtime = new LocalRuntime({ account: { id: 'local', name: 'Fixture', provider: 'chatgpt', model }, model,
    permission: 'ask', configDir: root, cwd: root, executable: binary, host: { reviewCheckpoints:()=>labelled, emit(e: RuntimeEvent) {
      trace.push(e)
      if (e.type === 'turn-end') finish()
    } } })
  try {
    runtime.send({ origin: { kind: 'human' }, nativeVideoFor: 'local', nativeTimeline: [file], nativeSources: [{ path: file, id: clipIdentity(file)! }], text: 'Local transport check' })
    await done
  } finally {
    clearTimeout(timer!)
    runtime.dispose()
  }
  const last = trace.at(-1)
  const notices = trace.flatMap(e => e.type === 'notice' ? [e.text] : [])
  const receipts = trace.flatMap(e => e.type === 'tool-end' ? [e.output] : [])
  short = receipts.filter(s => s.includes('shortened record')).length
  assert.ok(last?.type === 'turn-end' && last.status === 'done', 'the local turn did not finish')
  assert.ok(delivered, 'no final media request reached the loopback endpoint')
  assert.ok(short >= 3, 'expected at least 3 shortened pages, check the client truncation boundary')
  if (labelled) {
    const review=trace.flatMap(e=>e.type==='notice'&&e.review?[e.review]:[])
    assert.equal(review.length,1)
    const c=review[0].clips[0]
    console.log('client labels',JSON.stringify({picture:c.picture,sound:c.sound,state:c.state}))
    assert.equal(sampleSent,count)
    assert.ok(c.edgeLabels&&c.shortened&&c.state!=='clear')
    assert.equal(c.sound.covered,2.4)
    assert.equal(c.picture.through,2.367)
    assert.ok(c.picture.covered!>.4&&c.picture.covered!<2.4&&c.picture.after?.length)
  }
  assert.ok(notices.some(s => /72 frames · at least 6 audio blocks/.test(s)), 'receipt lost returned media')
  assert.ok(!notices.some(s => /paused|no new video/i.test(s)))
  const saved = JSON.stringify(trace)
  assert.ok(!saved.includes(ref) && !/private-page-|chars truncated/.test(saved), 'private handle or raw record in activity')
  for (const part of [...pages.flatMap(p => [...p.images, ...p.audio]), poster]) {
    assert.ok(!saved.includes(part.data.slice(0, 80)), 'media bytes in activity')
  }
} finally {
  if(labelled) {
    labelledSource.closeAllConnections()
    labelledSource.close()
  }
  endpoint.closeAllConnections()
  endpoint.close()
  server.stop()
  if (path.dirname(root) === path.resolve(os.tmpdir()) && /^ensemble-av-[\w-]+$/.test(path.basename(root))) {
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
  }
}
console.log('PASS · ' + (packed ? 'Packaged' : 'Bundled') + ' Windows Codex delivered 72 PNGs and 6 WAVs in order plus one player image.')
console.log('PASS · ' + short + ' shortened activity records. No false pause or raw media in activity. Local fixtures only.')
