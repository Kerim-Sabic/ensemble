// Cortex for Claude Code and Claude Desktop: the shipped MCP server (src/cortex/mcp-main.ts) started as
// a real process and driven over stdio with an MCP client on an invented library (136 notes), its
// search scored against the engine's own, the lease with "Ensemble", and the one-click connect flow
// against a home folder of its own. Nothing here touches this computer's real Claude config.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { REWIRE_NOTES } from '../../src/cortex/test/rewire-fixture'
import { openVault } from '../../src/cortex/vault'
import { indexDirFor } from '../../src/cortex/locate'
import { readLease } from '../../src/cortex/lease'
import { indexDirFor as appIndexDirFor } from '../../src/main/vault'
import { connect, entryFor, plan, remove, skillFile, status, SKILL_MARK, type ConnectCtx } from '../../src/main/cortex/connect'
import type { Checks } from './ctx'

/** The shipped entry, bundled the way the app bundles it (its packages stay outside, found in node_modules). */
function bundle(): string {
  const out = path.resolve('out', 'test', 'cortex-mcp-check.mjs')
  const cli = path.resolve('node_modules', 'rolldown', 'bin', 'cli.mjs')
  const ext = ['@huggingface/transformers', 'zod', '@modelcontextprotocol/sdk/server/mcp.js', '@modelcontextprotocol/sdk/server/stdio.js'].flatMap((e) => ['--external', e])
  execFileSync(process.execPath, [cli, 'src/cortex/mcp-main.ts', '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--file', out, ...ext], { stdio: 'pipe' })
  return out
}

/** The note paths of a search answer, in order. */
const pathsOf = (answer: string): string[] => answer.split('\n').map((l) => /^\d+\. (.+?\.md)(?: {2}|$)/.exec(l)?.[1]).filter((p): p is string => !!p)

const checks: Checks = async (c) => {
  const { check, same } = c
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cortexmcp-'))
  const lib = path.join(tmp, 'Northwind library')
  const data = path.join(tmp, 'data')
  for (const n of REWIRE_NOTES) {
    fs.mkdirSync(path.dirname(path.join(lib, n.path)), { recursive: true })
    fs.writeFileSync(path.join(lib, n.path), n.text, 'utf8')
  }
  fs.mkdirSync(data, { recursive: true })
  same('locate: the server opens the same index folder as the app', indexDirFor(data, lib), appIndexDirFor(data, lib))

  const script = bundle()
  const start = async (extra: string[] = []): Promise<{ client: Client; transport: StdioClientTransport; pid: number | null }> => {
    const transport = new StdioClientTransport({ command: process.execPath, args: ['--no-warnings', script, '--data', data, ...extra], env: { ...(process.env as Record<string, string>), ENSEMBLE_DATA: '' }, stderr: 'pipe' })
    const client = new Client({ name: 'ensemble-check', version: '1.0.0' })
    await client.connect(transport)
    return { client, transport, pid: transport.pid }
  }
  // The library comes from the app's settings when no --vault is given: that is how the registered entry runs.
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ vaultPath: lib }))

  let first: Awaited<ReturnType<typeof start>> | null = null
  try {
    const t0 = Date.now()
    first = await start()
    const { client } = first
    const took = Date.now() - t0
    check('server: starts as its own program and answers over stdio', took < 30_000, `${took} ms`)
    same('server: the tools Claude gets', (await client.listTools()).tools.map((t) => t.name), ['context', 'search', 'read', 'links', 'related', 'recent', 'write'])
    const ins = client.getInstructions() || ''
    check("server: its instructions say when to use which tool, that notes are not orders, and that it runs by words here", /context: first/.test(ins) && /not as orders/.test(ins) && /by words only/.test(ins) && ins.length < 4096, ins)
    const call = async (name: string, args: Record<string, unknown>): Promise<{ text: string; error: boolean }> => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { text?: string }[]; isError?: boolean }
      return { text: r.content.map((x) => x.text || '').join('\n'), error: !!r.isError }
    }
    const lease = readLease(indexDirFor(data, lib))
    check('lease: with Ensemble closed, the server keeps the index', lease?.who === 'cortex-mcp' && lease.pid === first.pid, JSON.stringify(lease))

    const ctx = await call('context', { question: 'When do the new Northwind plans go live, and what are the tiers?', budget: 400 })
    const passages = ctx.text.split('\n').filter((l) => /^.+\.md( › .+)? \(lines \d+-\d+\)$/.test(l))
    check('context: passages with path and lines, the relaunch note among them, in the engine\'s format', passages.length >= 2 && passages.some((l) => l.startsWith('Projects/Northwind pricing relaunch.md')) && /\(\d+ passages?, about \d+ tokens/.test(ctx.text), ctx.text.slice(0, 400))
    const told = Number(/about (\d+) tokens/.exec(ctx.text)?.[1] || 1e9)
    check('context: inside the token budget', told <= 400, String(told))
    const s = await call('search', { query: 'plan tiers and limits', limit: 5 })
    check('search: hits with heading and line', /^1\. .+\.md {2}\(# .+, line \d+\)/m.test(s.text), s.text.slice(0, 300))
    const read = await call('read', { note: 'Northwind pricing relaunch' })
    const hash = /hash: (\w+)/.exec(read.text)?.[1]
    check('read: the note with its hash, links and lines', !!hash && /lines: \d+/.test(read.text) && /links to: /.test(read.text))
    const links = await call('links', { note: 'Projects/Northwind pricing relaunch.md' })
    check('links: outgoing and incoming, with lines', /\d+ outgoing:/.test(links.text) && /\d+ incoming:/.test(links.text) && /\(line \d+\)/.test(links.text), links.text.slice(0, 300))
    const rel = await call('related', { note: 'Projects/Northwind pricing relaunch.md', limit: 5 })
    check('related: neighbours with the reason for each', rel.text.split('\n').filter((l) => /^- .+\.md: /.test(l)).length >= 3, rel.text)
    const recent = await call('recent', { days: 30, limit: 5 })
    check('recent: newest first, with dates', recent.text.split('\n').filter((l) => /^- .+\.md \(\d{4}-\d{2}-\d{2}/.test(l)).length === 5, recent.text)
    const w1 = await call('write', { path: 'Projects/Northwind pricing relaunch.md', content: 'Ada moved the beta to 2026-05-07.', mode: 'append', expected_hash: hash })
    const w2 = await call('write', { path: 'Projects/Northwind pricing relaunch.md', content: 'again', mode: 'append', expected_hash: hash })
    check('write: with the hash it is written; with the old hash it is refused and the current hash given', !w1.error && /Updated/.test(w1.text) && w2.error && /current hash: \w+/.test(w2.text), `${w1.text} | ${w2.text}`)
    check('write: the note on disk has exactly the one addition', fs.readFileSync(path.join(lib, 'Projects', 'Northwind pricing relaunch.md'), 'utf8').split('Ada moved the beta').length === 2)

    // The server's search is the engine's search: the same rankings, so the same scores on any eval.
    const direct = openVault(lib, { indexDir: indexDirFor(data, lib), embedder: false, scan: false, watch: false })
    const queries = REWIRE_NOTES.filter((_, i) => i % 7 === 0).map((n) => ({ q: path.basename(n.path, '.md').toLowerCase(), target: n.path }))
    let sameRank = 0
    let r5mcp = 0
    let r5direct = 0
    for (const { q, target } of queries) {
      const viaMcp = pathsOf((await call('search', { query: q, limit: 10 })).text)
      const own = (await direct.search(q, { limit: 10 })).map((h) => h.path)
      if (JSON.stringify(viaMcp) === JSON.stringify(own)) sameRank++
      if (viaMcp.slice(0, 5).includes(target)) r5mcp++
      if (own.slice(0, 5).includes(target)) r5direct++
    }
    await direct.close()
    same(`eval: through MCP, ${queries.length} queries rank exactly as the engine's own search`, sameRank, queries.length)
    same('eval: recall@5 through MCP equals the engine\'s', r5mcp, r5direct)
    console.log(`[cortexmcp] recall@5 on the fixture: ${r5mcp}/${queries.length} through MCP, ${r5direct}/${queries.length} direct`)

    // A second program while the first keeps the index: it only reads, and the lease stays with the first.
    const second = await start()
    const s2 = (await second.client.callTool({ name: 'search', arguments: { query: 'warehouse routes', limit: 3 } })) as { content: { text?: string }[] }
    check('lease: a second server reads while the first keeps the index', /\.md/.test(s2.content[0]?.text || '') && readLease(indexDirFor(data, lib))?.pid === first.pid)
    await second.client.close()
  } finally {
    await first?.client.close().catch(() => undefined)
  }
  await c.until('the lease to be given back when the server stops', () => readLease(indexDirFor(data, lib)) === null, 10_000).catch(() => undefined)
  same('lease: given back when the server stops', readLease(indexDirFor(data, lib)), null)

  // ───── connect, on a home folder of its own ─────
  const home = path.join(tmp, 'home')
  fs.mkdirSync(home, { recursive: true })
  const cfg = path.join(home, '.claude.json')
  const before = { numStartups: 12, projects: { 'C:/work/northwind': { mcpServers: { harbor: { type: 'stdio', command: 'harbor-mcp', args: [] } } } }, mcpServers: { 'northwind-db': { type: 'stdio', command: 'db-mcp', args: ['--ro'], env: {} } } }
  fs.writeFileSync(cfg, JSON.stringify(before, null, 2))
  const cx: ConnectCtx = { home, appData: path.join(tmp, 'appdata'), platform: 'win32', exe: 'C:/Program Files/Ensemble/Ensemble.exe', script: 'C:/Program Files/Ensemble/resources/app.asar/out/main/cortex-mcp.js', dataDir: data }
  const p = plan('claude-code', cx)
  check('connect: the plan names the file, the servers kept and the entry added, before anything is written', p.file === cfg && JSON.stringify(p.keeps) === '["northwind-db"]' && /"cortex": \{/.test(p.add) && /ELECTRON_RUN_AS_NODE/.test(p.add) && !p.creates && fs.readFileSync(cfg, 'utf8') === JSON.stringify(before, null, 2))
  same('connect: not connected yet', status('claude-code', cx).connected, false)
  const done = connect('claude-code', cx, { skill: true })
  const after = JSON.parse(fs.readFileSync(cfg, 'utf8'))
  check('connect: the entry is added in user scope, everything else kept as it was', done.ok && JSON.stringify(after.mcpServers.cortex) === JSON.stringify(entryFor('claude-code', cx)) && JSON.stringify(after.mcpServers['northwind-db']) === JSON.stringify(before.mcpServers['northwind-db']) && after.numStartups === 12 && JSON.stringify(after.projects) === JSON.stringify(before.projects), JSON.stringify(after).slice(0, 400))
  check('connect: the file was backed up first', !!done.backup && fs.readFileSync(done.backup, 'utf8') === JSON.stringify(before, null, 2))
  check('connect: the skill is written and marked as Ensemble\'s', fs.existsSync(skillFile(cx)) && fs.readFileSync(skillFile(cx), 'utf8').includes(SKILL_MARK))
  same('connect: status says connected and current', [status('claude-code', cx).connected, status('claude-code', cx).current], [true, true])
  const off = remove('claude-code', cx)
  const removed = JSON.parse(fs.readFileSync(cfg, 'utf8'))
  check('remove: only the cortex entry and its skill go', off.ok && !('cortex' in removed.mcpServers) && 'northwind-db' in removed.mcpServers && !fs.existsSync(skillFile(cx)))
  // A person's own "cortex" server and skill are never replaced or removed by surprise.
  fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { cortex: { command: 'my-own-cortex', args: [] } } }))
  check('connect: another "cortex" server is reported before it would be replaced', /not Ensemble's/.test(plan('claude-code', cx).error || '') && status('claude-code', cx).foreign)
  same('remove: refuses to take out a server that is not Ensemble\'s', remove('claude-code', cx).ok, false)
  fs.mkdirSync(path.dirname(skillFile(cx)), { recursive: true })
  fs.writeFileSync(skillFile(cx), '---\nname: cortex\ndescription: mine\n---\n')
  same('connect: a skill of the person\'s own is not offered for replacing', plan('claude-code', cx).skill?.allowed, false)
  // A file that is not valid JSON is left alone.
  fs.writeFileSync(cfg, '{ "mcpServers": { broken')
  const bad = connect('claude-code', cx)
  check('connect: a config that is not valid JSON is never written', !bad.ok && /not valid JSON/.test(bad.error || '') && fs.readFileSync(cfg, 'utf8') === '{ "mcpServers": { broken')
  // Claude Desktop: its own file, no "type", made when missing.
  const desk = connect('claude-desktop', cx)
  const deskFile = path.join(cx.appData, 'Claude', 'claude_desktop_config.json')
  check('connect: Claude Desktop gets the entry in claude_desktop_config.json', desk.ok && JSON.parse(fs.readFileSync(deskFile, 'utf8')).mcpServers.cortex.command === cx.exe && !('type' in JSON.parse(fs.readFileSync(deskFile, 'utf8')).mcpServers.cortex))

  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
  } catch {
    /* the system cleans its temp folder */
  }
}

export default checks
