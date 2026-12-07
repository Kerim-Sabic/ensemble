// One attempt on one arm, as its own process. ab.ts writes a copy of this file into the arm's
// checkout with __HUB__ and __HARNESS__ filled in, bundles it there (so the arm's own code and
// packages are used) and runs it. The blind checker's instructions come from the harness, so
// both arms are judged by the same words. Real accounts: this spends allowance.
import fs from 'node:fs'
import path from 'node:path'
import { Hub } from '__HUB__'
import { runAttempt } from '__HARNESS__/scripts/replay/attempt'
import { CHECKER, readVerdict } from '__HARNESS__/src/main/autopilot'
import type { ReplaySet } from '__HARNESS__/scripts/replay/types'

const arg = (k: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] || '' : ''
}

const set = JSON.parse(fs.readFileSync(arg('cases'), 'utf8')) as ReplaySet
const c = set.cases.find((x) => x.id === arg('id'))
if (!c) throw new Error(`no case ${arg('id')}`)
const arm = arg('arm')
const dataDir = path.join(arg('work'), `data-${arm.replace(/[^a-zA-Z0-9_-]/g, '_')}`)
const hub = new Hub({ dataDir, version: 'replay', demo: false, mica: false, isFocused: () => true, notify: () => {}, emit: () => {} })
await hub.start()
// --provider claude keeps the team to Claude accounts, whose turns the harness can price (Codex reports no cost).
const provider = arg('provider')
if (!hub.accounts.accounts.length) for (const f of await hub.accounts.discover()) if (f.signedIn && (!provider || f.provider === provider)) hub.accounts.add({ name: f.suggestedName, provider: f.provider, configDir: f.configDir })
await hub.accounts.refresh()
// A model for every Claude account, when the run asks for one (haiku, sonnet): the cost of a run is mostly its model.
const model = arg('model')
if (model) for (const a of hub.accounts.accounts) if (a.provider === 'claude') hub.updateAccount(a.id, { model })
const h = hub as unknown as Record<string, unknown>
const attempt = await runAttempt(hub as never, c, {
  arm,
  trial: Number(arg('trial')),
  order: Number(arg('order')),
  workRoot: path.join(arg('work'), 'trees'),
  minutes: Number(arg('minutes') || 25),
  checker: CHECKER,
  readVerdict,
  judge: (system, prompt) => (h.askLight as (s: string, p: string, o: { model: string; timeoutMs: number }) => Promise<string>).call(hub, system, prompt, { model: 'sonnet', timeoutMs: 120_000 }),
  sessionsOf: (chatId) => ((h.chats as Map<string, { sessions: Record<string, { providerSessionId?: string }> }>).get(chatId)?.sessions || {}),
  log: (...a) => console.log(...a),
})
fs.appendFileSync(arg('out'), `${JSON.stringify(attempt)}\n`)
await hub.dispose()
process.exit(0)
