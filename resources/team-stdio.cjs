// ACP clients without HTTP support can still start local MCP servers on stdio.
// One process connects one agent to its existing, revocable loopback route.
// No network discovery, redirects, shell commands or credentials on argv.
'use strict'
const http = require('node:http')
const endpoint = process.env.ENSEMBLE_TEAM_URL || ''
delete process.env.ENSEMBLE_TEAM_URL
if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/mcp\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(endpoint)) process.exit(2)
const route = new URL(endpoint)
const limit = 2 * 1024 * 1024
const requests = new Set()
const fail = id => process.stdout.write(JSON.stringify({
  jsonrpc: '2.0', id, error: { code: -32000, message: 'The Ensemble tool is unavailable. Reconnect and try again.' },
}) + '\n')
function send(line) {
  let msg
  try { msg = JSON.parse(line) } catch { return fail(null) }
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(null)
  const wantsReply = Object.hasOwn(msg, 'id')
  const reject = () => { if (wantsReply) fail(msg.id) }
  if (requests.size >= 8) return reject()
  const req = http.request({
    host: '127.0.0.1', port: route.port, path: route.pathname, method: 'POST', agent: false,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(line),
      accept: 'application/json, text/event-stream', 'x-ensemble-transport': 'stdio' },
  })
  requests.add(req)
  function finish(value) {
    if (!requests.delete(req) || !wantsReply) return
    if (value?.jsonrpc === '2.0' && value.id === msg.id) process.stdout.write(JSON.stringify(value) + '\n')
    else reject()
  }
  req.setTimeout(31 * 60_000, () => req.destroy())
  req.on('error', () => finish())
  req.on('response', res => {
    let body = ''
    res.setEncoding('utf8')
    res.on('data', chunk => {
      body += chunk
      if (body.length > 24 * 1024 * 1024) res.destroy()
    })
    res.on('end', () => {
      try { finish(res.statusCode === 200 ? JSON.parse(body) : undefined) } catch { finish() }
    })
    res.on('close', () => finish())
    res.on('error', () => finish())
  })
  req.on('close', () => finish())
  req.end(line)
}

let pending = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => {
  const lines = (pending + chunk).split('\n')
  pending = lines.pop()
  if (pending.length > limit) process.exit(2)
  for (const line of lines) {
    if (Buffer.byteLength(line) > limit) fail(null)
    else if (line.trim()) send(line)
  }
})
function stop() {
  for (const req of requests) req.destroy()
  process.exit(0)
}
process.stdin.on('end', stop)
process.stdout.on('error', stop)
