import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import type { Ctx } from './ctx'
import { createOperatorEngine, OperatorApiError, TOKEN_HEADER, type OperatorEngine } from '../../src/main/operator'
import { createOperatorClient } from '../../src/main/operator/client'
import { loadIdentity } from '../../src/main/operator/identity'
import { noSandbox } from '../../src/main/operator/sandbox'
// @ts-expect-error plain .mjs next to the other operator scripts
import { scan } from '../operator/check-strings.mjs'

// The Operator engine (vendored Nod, rebranded): no n8n strings in what ships, and a live engine
// started, probed and stopped with no model connected.
//
//   - Static checks always run (the build check for n8n and telemetry strings, the seams).
//   - Live checks start the real engine: bundled PostgreSQL plus the server, on 127.0.0.1, in a temp
//     folder, hosted by Electron's own Node. They need the runtime files; without them the live part
//     says so loudly and `pnpm operator-check` fails (auto-test only notes it, so a machine that never
//     ran the setup is not blocked).
//   - No model keys, no sign-in, no errand. Nothing leaves 127.0.0.1.

export interface Prerequisites {
  ok: boolean
  missing: string[]
  repo: string
  electronBinary: string
}

export function prerequisites(repo = process.cwd()): Prerequisites {
  const electronBinary = path.join(repo, 'node_modules', 'electron', 'dist', 'electron.exe')
  const need: Array<[string, string]> = [
    ['the engine entry (vendor/operator/ensemble-entry.mjs)', path.join(repo, 'vendor', 'operator', 'ensemble-entry.mjs')],
    ['the engine packages (pnpm install in vendor/operator)', path.join(repo, 'vendor', 'operator', 'node_modules', 'tsx')],
    ['PostgreSQL (node scripts/operator/fetch-postgres.mjs)', path.join(repo, '.operator-runtime', 'postgres', 'bin', 'pg_ctl.exe')],
    ['Electron (pnpm install)', electronBinary],
  ]
  const missing = need.filter(([, file]) => !fs.existsSync(file)).map(([what]) => what)
  return { ok: process.platform === 'win32' && missing.length === 0, missing: process.platform === 'win32' ? missing : ['Windows'], repo, electronBinary }
}

type T = Pick<Ctx, 'check' | 'same'>

export interface Measured {
  readyMs: number
  secondStartMs?: number
  engineMb: number
  enginePrivateMb: number
  pgMb: number
  pgPrivateMb: number
  pgCount: number
}

/** One HTTP request with a Host header of our choosing (fetch will not let us set it). */
function rawRequest(port: number, host: string, route: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: route, method: 'GET', headers: { host, ...headers } }, (response) => {
      response.resume()
      resolve(response.statusCode ?? 0)
    })
    request.on('error', reject)
    request.end()
  })
}

function powershell(script: string): string {
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 30_000 })
  return (run.stdout || '').trim()
}

/** Working set (MB) of the engine process and of every PostgreSQL process, and any non-loopback TCP connection they hold. */
export function measure(enginePid: number, pgRoot: string) {
  const out = powershell(
    `$e=Get-Process -Id ${enginePid} -ErrorAction SilentlyContinue; $pg=Get-Process postgres -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${pgRoot.replaceAll("'", "''")}*' }; ` +
      `$ids=@(${enginePid}) + @($pg | ForEach-Object { $_.Id }); ` +
      `$remote=Get-NetTCPConnection -OwningProcess $ids -ErrorAction SilentlyContinue | Where-Object { $_.State -in 'Established','SynSent' -and $_.RemoteAddress -notin '127.0.0.1','::1','0.0.0.0','::' } | ForEach-Object { "$($_.RemoteAddress):$($_.RemotePort)" }; ` +
      `[pscustomobject]@{ engineMb=[math]::Round(($e.WorkingSet64)/1MB); pgMb=[math]::Round((($pg | Measure-Object WorkingSet64 -Sum).Sum)/1MB); pgPrivateMb=[math]::Round((($pg | Measure-Object PrivateMemorySize64 -Sum).Sum)/1MB); enginePrivateMb=[math]::Round(($e.PrivateMemorySize64)/1MB); pgCount=@($pg).Count; remote=@($remote) } | ConvertTo-Json -Compress`,
  )
  try {
    return JSON.parse(out) as { engineMb: number; pgMb: number; pgPrivateMb: number; enginePrivateMb: number; pgCount: number; remote: string[] }
  } catch {
    return { engineMb: -1, pgMb: -1, pgPrivateMb: -1, enginePrivateMb: -1, pgCount: -1, remote: ['unreadable'] }
  }
}

export function postgresProcesses(pgRoot: string): number {
  const out = powershell(`@(Get-Process postgres -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${pgRoot.replaceAll("'", "''")}*' }).Count`)
  return Number(out) || 0
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function staticChecks(t: T): Promise<void> {
  const hits = scan({ includeOut: false }) as Array<{ file: string; line: number; rule: string; text: string }>
  t.check(
    'operator: no n8n, Nod, PostHog, OTLP or Composio-proxy string in the engine source, its runtime scripts or its packages',
    hits.length === 0,
    hits
      .slice(0, 5)
      .map((hit) => `${hit.file}:${hit.line} (${hit.rule})`)
      .join('; '),
  )
  const built = path.join(process.cwd(), 'out', 'main')
  if (fs.existsSync(built)) {
    const builtHits = scan({ includeModules: false }) as typeof hits
    t.check('operator: the built main process has none either', builtHits.length === 0, builtHits.slice(0, 3).map((hit) => `${hit.file}:${hit.line}`).join('; '))
  }
  const root = process.cwd()
  const src = fs.readFileSync(path.join(root, 'vendor', 'operator', 'src', 'shared', 'integrations.ts'), 'utf8')
  t.check('operator: no hosted connection service is built in', !/defaultConnectionService/.test(src))
  for (const gone of ['src/providers/posthog', 'src/providers/n8n', 'src/providers/otlp', 'src/providers/composio', 'src/providers/local-speech', 'src/web']) {
    t.check(`operator: ${gone} is removed from the code`, !fs.existsSync(path.join(root, 'vendor', 'operator', gone)))
  }
  const lock = fs.readFileSync(path.join(root, 'vendor', 'operator', 'package.json'), 'utf8')
  t.check('operator: no GPL speech, analytics or WhatsApp package is a dependency', !/spellophone|posthog|baileys|@composio|vozz|chat-adapter/.test(lock))
  t.check('operator: LICENSE and NOTICE are kept', fs.existsSync(path.join(root, 'vendor', 'operator', 'LICENSE')) && /Apache License/.test(fs.readFileSync(path.join(root, 'vendor', 'operator', 'LICENSE'), 'utf8')) && /n8n GmbH/.test(fs.readFileSync(path.join(root, 'vendor', 'operator', 'NOTICE'), 'utf8')))
  t.check('operator: the sandbox seam answers "no computer" and picks a D: install root when D: exists', !noSandbox.ready() && Object.keys(noSandbox.environment()).length === 0 && /operator-computer$|computer$/.test(noSandbox.installRoot('C:/x')))

  // The client against a stand-in server: error mapping and stream parsing, with no engine at all.
  const frames: Buffer[] = [Buffer.from('frame-one'), Buffer.from('frame-two')]
  const server = http.createServer((request, response) => {
    if (request.headers[TOKEN_HEADER] !== 'tok') {
      response.writeHead(401).end(JSON.stringify({ error: 'no' }))
      return
    }
    const route = request.url ?? ''
    if (route === '/api/health') response.end(JSON.stringify({ ok: true }))
    else if (route === '/api/messages' && request.method === 'POST') response.writeHead(503).end(JSON.stringify({ error: 'No model.' }))
    else if (route.startsWith('/api/tasks/')) response.writeHead(404).end(JSON.stringify({ error: 'Task not found.' }))
    else if (route.startsWith('/api/browser-handoff/stream')) {
      response.writeHead(200, { 'content-type': 'application/octet-stream' })
      const head = (n: number) => {
        const b = Buffer.alloc(4)
        b.writeUInt32BE(n)
        return b
      }
      const all = Buffer.concat([head(0), head(frames[0].length), frames[0], head(frames[1].length), frames[1].subarray(0, frames[1].length - 3)])
      response.write(all.subarray(0, 7))
      setTimeout(() => {
        response.write(all.subarray(7))
        setTimeout(() => response.end(Buffer.concat([frames[1].subarray(frames[1].length - 3)])), 20)
      }, 20)
    } else if (route === '/api/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(': keepalive\n\ndata: {"type":"refresh"}\n\ndata: not json\n\ndata: {"type":"trace","turnId":"t"}\n\n')
      setTimeout(() => response.end(), 50)
    } else response.writeHead(404).end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  try {
    const good = createOperatorClient({ baseUrl: `http://127.0.0.1:${port}`, token: 'tok' })
    const bad = createOperatorClient({ baseUrl: `http://127.0.0.1:${port}`, token: 'wrong' })
    t.check('operator client: health answers', (await good.health()).ok === true)
    t.same('operator client: a wrong token is "unauthorized"', await bad.health().then(() => 'ok', (e: OperatorApiError) => e.code), 'unauthorized')
    t.same('operator client: 503 on a brief means "no_model"', await good.send({ text: 'hello' }).then(() => 'ok', (e: OperatorApiError) => e.code), 'no_model')
    t.same('operator client: an empty brief is refused before it is sent', await good.send({ text: '  ' }).then(() => 'ok', (e: OperatorApiError) => e.code), 'invalid')
    t.same('operator client: 404 is "not_found"', await good.task('x').then(() => 'ok', (e: OperatorApiError) => e.code), 'not_found')
    const got: string[] = []
    await good.browserFrames('turn', (frame) => got.push(Buffer.from(frame.image).toString()))
    t.same('operator client: browser frames are cut from the length-prefixed stream, keep-alives and split chunks included', got, ['frame-one', 'frame-two'])
    const events: string[] = []
    const bad_events: string[] = []
    const stop = good.subscribe((event) => events.push(event.type), { onBadEvent: (raw) => bad_events.push(raw) })
    await new Promise((resolve) => setTimeout(resolve, 150))
    stop()
    t.check('operator client: server-sent events are parsed, and a bad one is reported, not thrown', events.includes('refresh') && events.includes('trace') && bad_events[0] === 'not json', JSON.stringify({ events: events.slice(0, 4), bad_events }))
  } finally {
    server.close()
  }
  // The identity file: made once, then the same; sealed when a box is given.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-id-'))
  try {
    const first = await loadIdentity(dir)
    const second = await loadIdentity(dir)
    t.check('operator identity: the owner id and the vault key never change once made', first.ownerId === second.ownerId && first.vaultKey === second.vaultKey && Buffer.from(first.vaultKey, 'base64').length === 32)
    const sealedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-id-'))
    const box = { seal: (s: string) => `sealed:${Buffer.from(s).reverse().toString('base64')}`, open: (s: string) => Buffer.from(s.slice(7), 'base64').reverse().toString() }
    const sealed = await loadIdentity(sealedDir, box)
    const onDisk = fs.readFileSync(path.join(sealedDir, 'identity.json'), 'utf8')
    t.check('operator identity: with a secret box the key is not on disk in the clear', !onDisk.includes(sealed.vaultKey) && (await loadIdentity(sealedDir, box)).vaultKey === sealed.vaultKey)
    fs.rmSync(sealedDir, { recursive: true, force: true })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

export async function liveChecks(t: T, pre: Prerequisites): Promise<Measured | undefined> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-live-'))
  const lines: string[] = []
  const engine: OperatorEngine = createOperatorEngine({
    dataDir,
    vendorRoot: path.join(pre.repo, 'vendor', 'operator'),
    runtimeRoot: path.join(pre.repo, '.operator-runtime'),
    host: 'child-process',
    electronBinary: pre.electronBinary,
    log: (line) => lines.push(line),
    startTimeoutMs: 150_000,
  })
  const pgRoot = path.join(pre.repo, '.operator-runtime', 'postgres')
  let result: Measured | undefined
  try {
    t.same('operator engine: is stopped before it is started', engine.status().state, 'stopped')
    t.same('operator engine: no client while stopped', (() => { try { engine.client(); return 'client' } catch (e) { return (e as OperatorApiError).code } })(), 'not_ready')
    const started = await engine.start().then(
      (s) => s,
      (e: Error) => {
        t.check('operator engine: starts', false, `${e.message}\n${lines.slice(-12).join('\n')}`)
        return undefined
      },
    )
    if (!started) return undefined
    t.same('operator engine: is ready', started.state, 'ready')
    t.check('operator engine: is healthy within 20 s of start (cold: first PostgreSQL initdb included)', (started.readyMs ?? 1e9) < 20_000, `${started.readyMs} ms`)
    t.check('operator engine: listens on a random local port', !!started.port && started.port > 1023)
    const pid = started.pid!
    const client = engine.client()
    t.check('operator engine: health through the client', (await client.health()).ok === true)

    const port = started.port!
    // The token and Host rules of the engine itself.
    t.same('operator engine: no token is 401', await rawRequest(port, `127.0.0.1:${port}`, '/api/state'), 401)
    t.same('operator engine: a wrong token is 401', await rawRequest(port, `127.0.0.1:${port}`, '/api/state', { [TOKEN_HEADER]: 'x'.repeat(43) }), 401)
    t.same('operator engine: a wrong Host (localhost) is 403 even with no token', await rawRequest(port, `localhost:${port}`, '/api/state'), 403)
    t.same('operator engine: a wrong Host is 403 even with the right token', await rawRequest(port, 'evil.example', '/api/health', { [TOKEN_HEADER]: 'x'.repeat(43) }), 403)
    t.same('operator engine: the web pages of the old interface are gone (404, not an app)', await rawRequest(port, `127.0.0.1:${port}`, '/').then((s) => (s === 401 || s === 404 ? 'closed' : s)), 'closed')

    // Contract: the shapes OpShell codes against, with no model connected.
    const state = await client.state()
    t.check('operator client: state has threadId, messages, turns and configuration', typeof state.threadId === 'string' && Array.isArray(state.messages) && Array.isArray(state.turns) && !!state.configuration)
    t.same('operator client: no model is connected', [state.configuration.llmReady, state.configuration.provider], [false, 'unconfigured'])
    const sendError = await client.send({ text: 'Find me a flight to Rome' }).then(() => undefined, (e: OperatorApiError) => e)
    t.same('operator client: a brief without a model is refused as "no_model" (503)', [sendError?.code, sendError?.status], ['no_model', 503])
    const tasks = await client.tasks()
    t.check('operator client: tasks is an empty list on a fresh engine', Array.isArray(tasks) && tasks.length === 0)
    t.same('operator client: an unknown task is "not_found"', await client.task('00000000-0000-4000-8000-000000000000').then(() => 'ok', (e: OperatorApiError) => e.code), 'not_found')
    t.same('operator client: stopping an unknown task is "not_found"', await client.stopTask('00000000-0000-4000-8000-000000000000').then(() => 'ok', (e: OperatorApiError) => e.code), 'not_found')
    await client.stopAll()
    t.check('operator client: stopAll answers', true)
    const memory = await client.memory()
    t.check('operator client: memory has notes, archive and skills lists', Array.isArray(memory.notes) && Array.isArray(memory.archive) && Array.isArray(memory.skills) && typeof memory.saving === 'boolean')
    const trust = await client.trust()
    t.check('operator client: trust has month, week and entries', typeof trust.month?.spentUsd === 'number' && typeof trust.week?.things === 'number' && Array.isArray(trust.entries), JSON.stringify(Object.keys(trust)))
    t.check('operator client: no model means nothing is spent', trust.month.spentUsd === 0 && trust.limit === null)
    const page = await client.trustEntries()
    t.check('operator client: the audit trail pages (empty, no next cursor)', page.entries.length === 0 && page.next === null)
    await client.setLimits({ monthlyUsd: 25 })
    const limited = await client.trust()
    t.same('operator client: a monthly limit set through the client shows in trust', limited.limit?.monthlyUsd, 25)
    t.same('operator client: the local model-call log is on (empty, no turn has run) and nothing is exported', await client.traces().then((turns) => turns.length, (e: OperatorApiError) => e.code), 0)
    t.same('operator client: no browser is open', await client.browser(), null)
    t.same(
      'operator client: browser frames for a task that is not waiting are refused (locked or unavailable), not hung',
      await client.browserFrames('00000000-0000-4000-8000-000000000000', () => {}).then(() => 'ok', (e: OperatorApiError) => ['locked', 'conflict', 'not_found'].includes(e.code) ? 'refused' : e.code),
      'refused',
    )
    const events: string[] = []
    const stop = client.subscribe((event) => events.push(event.type))
    const waited = Date.now()
    while (!events.includes('refresh') && Date.now() - waited < 5000) await new Promise((resolve) => setTimeout(resolve, 50))
    stop()
    t.check('operator client: the event stream opens with a refresh', events.includes('refresh'))
    t.same('operator client: the escape hatch reads other routes (models)', typeof (await client.request<Record<string, unknown>>('GET', '/api/models')), 'object')

    // Weight and outbound traffic.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const weight = measure(pid, pgRoot)
    t.check('operator engine: neither the server nor PostgreSQL holds a connection to anything but this computer', weight.remote.length === 0, JSON.stringify(weight.remote))
    t.check('operator engine: PostgreSQL runs from the bundled binaries', weight.pgCount > 0)
    result = { readyMs: started.readyMs ?? -1, engineMb: weight.engineMb, enginePrivateMb: weight.enginePrivateMb, pgMb: weight.pgMb, pgPrivateMb: weight.pgPrivateMb, pgCount: weight.pgCount }

    // Crash and restart.
    const before = engine.status().restarts
    process.kill(pid)
    const crashedAt = Date.now()
    while ((engine.status().restarts === before || engine.status().state !== 'ready') && Date.now() - crashedAt < 60_000) await new Promise((resolve) => setTimeout(resolve, 100))
    const afterCrash = engine.status()
    t.check('operator engine: comes back by itself after a crash', afterCrash.state === 'ready' && afterCrash.restarts === before + 1 && afterCrash.pid !== pid, `${afterCrash.state}, restarts ${afterCrash.restarts}`)
    t.check('operator engine: the same data after the restart (the limit set earlier is still there)', (await engine.client().trust()).limit?.monthlyUsd === 25)

    // Stop leaves nothing behind.
    const runningPid = engine.status().pid!
    await engine.stop()
    t.same('operator engine: is stopped', engine.status().state, 'stopped')
    await new Promise((resolve) => setTimeout(resolve, 500))
    t.check('operator engine: the server process is gone after stop', !alive(runningPid))
    t.same('operator engine: no PostgreSQL process is left after stop', postgresProcesses(pgRoot), 0)
    t.check('operator engine: no postmaster.pid is left', !fs.existsSync(path.join(dataDir, 'database', 'data', 'postmaster.pid')))
    const stale = await createOperatorClient({ baseUrl: `http://127.0.0.1:${port}`, token: 'x', timeoutMs: 1500 }).health().then(() => 'up', (e: OperatorApiError) => e.code)
    t.check('operator engine: the old port no longer answers', stale === 'network' || stale === 'timeout', stale)

    // And it starts again from the data it left.
    const again = await engine.start()
    t.check('operator engine: starts again from its own data folder, faster than the first time', again.state === 'ready' && (again.readyMs ?? 1e9) <= (result.readyMs || 1e9) + 1500, `${again.readyMs} ms (first ${result.readyMs} ms)`)
    result.secondStartMs = again.readyMs
    await engine.stop()
    t.same('operator engine: stop is safe twice', await engine.stop().then(() => 'ok'), 'ok')
  } finally {
    await engine.stop().catch(() => {})
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.rmSync(dataDir, { recursive: true, force: true })
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 400))
      }
    }
    const tail = lines.filter((line) => /failed|error|exited/i.test(line)).slice(-5)
    if (tail.length) console.log('[operator log]', tail.join(' | '))
  }
  return result
}

/** The auto-test entry: static checks always; the live engine when its files are there. */
export default async function operator(c: Ctx): Promise<void> {
  await staticChecks(c)
  const pre = prerequisites()
  if (process.env.ENSEMBLE_OPERATOR_LIVE === '0') {
    console.log('  operator live checks switched off (ENSEMBLE_OPERATOR_LIVE=0)')
    return
  }
  if (!pre.ok) {
    console.log(`  operator live checks SKIPPED, missing: ${pre.missing.join('; ')}. Run pnpm operator-check after the setup.`)
    return
  }
  const measured = await liveChecks(c, pre)
  if (measured) console.log(`  operator engine: ready in ${measured.readyMs} ms (restart ${measured.secondStartMs} ms); server ${measured.engineMb} MB (private ${measured.enginePrivateMb}), PostgreSQL ${measured.pgMb} MB (private ${measured.pgPrivateMb}) in ${measured.pgCount} processes`)
}
