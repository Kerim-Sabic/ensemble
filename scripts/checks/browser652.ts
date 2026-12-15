import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Hub } from '../../src/main/hub'
import { createDemoBrave } from '../../src/main/hands/brave/demo'
import { geminiServers } from '../../src/main/providers/gemini'
import { codexServers } from '../../src/main/providers/codex'
import type { Ctx } from './ctx'

export default async function ({ check, same, work }: Ctx) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser652-'))
  const browser = createDemoBrave({ dataDir })
  const geminiRelay = path.resolve('resources/team-stdio.cjs')
  const hub = new Hub({ dataDir, demo: true, mica: false, version: 'test', hands: { brave: browser }, geminiRelay,
    isFocused: () => false, emit: () => {}, notify: () => {} })
  await hub.start()
  try {
    for (const found of await hub.accounts.discover()) if (found.signedIn)
      hub.accounts.add({ name: found.suggestedName, provider: found.provider, configDir: found.configDir })
    const google = hub.accounts.add({ name: 'Google', provider: 'gemini' })
    hub.accounts.login(google.id)
    await hub.accounts.refresh()
    const accounts = hub.accounts.accounts.filter(a => a.provider !== 'operator')
    const chat = hub.createChat({ title: 'One profile', cwd: work })
    const members = accounts.map(a => hub['session'](chat, a))
    const offered = () => members.map(s => hub['toolsFor'](s).some(t => t.name === 'your_browser'))
    same('three model providers in the same chat', [...new Set(accounts.map(a => a.provider))].sort(), ['chatgpt', 'claude', 'gemini'])
    check('one pairing offers the tool on every account', offered().every(Boolean))
    browser.setConnected(false)
    check('disconnect withdraws it for every account', !offered().some(Boolean))
    browser.setConnected(true)
    check('reconnect restores access for all without a per-account setup', offered().every(Boolean))
    await hub.updateSettings({ yourBrowser: 'off' })
    check('off applies to every provider', !offered().some(Boolean))
    await hub.updateSettings({ yourBrowser: 'on' }) // demo tabs, no external calls or approvals
    const server = hub['toolServer']
    for (const [i, a] of accounts.entries()) {
      const tools = hub['toolsFor'](members[i]).filter(t => t.name === 'your_browser')
      if (a.provider === 'claude') {
        check('Claude can list the paired demo tabs in process', String(await tools[0].run({ action: 'tabs' })).includes('3 tabs are open'))
        continue
      }
      const key = 'browser-test-' + i
      const toolsUrl = server.register(key, tools)!
      const client = new Client({ name: 'browser-connection-test', version: '1' })
      try {
        if (a.provider === 'gemini') {
          const relay = geminiServers({ toolsUrl, geminiRelay }, { http: false })[0]
          if (!relay || !('command' in relay)) throw Error('Missing stdio transport')
          check('the agent URL is never an argument', !relay.args.join(' ').includes(toolsUrl))
          const env = Object.fromEntries(relay.env.map(pair => [pair.name, pair.value]))
          await client.connect(new StdioClientTransport({ command: relay.command, args: relay.args, env }))
          const native = geminiServers({ toolsUrl, geminiRelay }, { http: true })
          check('native Gemini HTTP takes precedence without duplicates', native.length === 1 && 'url' in native[0] && native[0].url === toolsUrl)
          same('no stdio tool for a JSON-only session', geminiServers({ toolsUrl, geminiRelay, jsonOnly: true }, {}), [])
        } else {
          const team = codexServers({ toolsUrl }).team as { url: string }
          await client.connect(new StreamableHTTPClientTransport(new URL(team.url)))
        }
        same(a.provider + ' sees exactly the shared browser tool', (await client.listTools()).tools.map(t => t.name), ['your_browser'])
        const reply = await client.callTool({ name: 'your_browser', arguments: { action: 'tabs' } })
        check(a.provider + ' can list paired tabs through its transport', JSON.stringify(reply.content).includes('3 tabs are open'), JSON.stringify(reply.content).slice(0, 120))
        server.unregister(key)
        check(a.provider + ' cannot keep using a revoked route', await client.listTools().then(() => false, () => true))
      } finally {
        server.unregister(key)
        await client.close()
      }
    }
  } finally {
    await hub.dispose()
  }
}
