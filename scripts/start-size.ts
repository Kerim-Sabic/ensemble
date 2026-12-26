// How much an agent reads before its task, per role: the briefing and the team tools from Ensemble's own code, and with
// `real` a whole first request of the bundled Claude Code (scripts/claude-loopback.ts `size`). Calls no model.
//   pnpm start-size out.json
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { Hub } from '../src/main/hub'
import type { TeamTool } from '../src/main/providers/types'

const mine = fs.mkdtempSync(path.join(os.tmpdir(), 'start-size-'))
os.tmpdir = () => mine
const h: any = new Hub({ dataDir: path.join(mine, 'd'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} } as never)
h.contextInDemo = true
await h.start()
for (const c of await h.accounts.discover()) if (c.signedIn) h.accounts.add({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })
await h.accounts.refresh()
const work = path.join(mine, 'w')
fs.mkdirSync(work)
const tools = (s: any) => (h.givenTo ? h.givenTo(s, h.toolsFor(s)) : h.toolsFor(s)).map((t: TeamTool) => ({ name: `mcp__team__${t.name}`, description: t.description, input_schema: z.toJSONSchema(z.object(t.schema)), rare: (t as { rare?: boolean }).rare }))
const out: Record<string, unknown> = {}
const put = (k: string, c: unknown, a: unknown, coding = false): void => {
  const s = h.session(c, a)
  out[k] = { brief: h.brief(c, a, true, coding), turn: h.turnContext(s) || '', tools: tools(s) }
}
const chat = h.createChat({ cwd: work, title: 'M' })
const lead = h.lead(chat)
put('claude lead', chat, lead)
put('claude lead, coding', chat, lead, true)
for (const p of ['claude', 'chatgpt', 'gemini', 'grok']) {
  let a = h.accounts.accounts.find((x: any) => x.provider === p && x.id !== lead.id)
  if (!a && p === 'grok') { a = h.accounts.add({ provider: 'grok', name: 'Grok', create: true }) }
  if (!a) continue
  put(`${p} teammate`, chat, a)
  const own = h.createChat({ cwd: work, title: p })
  own.leadId = a.id
  if (p !== 'claude') put(`${p} lead`, own, h.lead(own))
}
await h.toolsFor(h.session(chat, lead)).find((t: TeamTool) => t.name === 'spawn_agent').run({ role: 'tester', name: 'Kid' })
if (chat.agents?.[0]) put('started agent', chat, chat.agents[0])
fs.writeFileSync(process.argv[2]!, JSON.stringify(out))
process.exit(0)
