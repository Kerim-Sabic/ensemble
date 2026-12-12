// Paired clients, with the actual first-turn Hub prompt captured from an isolated demo team.
// No tools or access to the live app. The scoring program never reaches a model.
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Hub } from '../../../src/main/hub'
import { taskProfile, taskRoute } from '../../../src/shared/taskfit'
import { subscriptionClients } from '../clients'

const [mode, dir, subset] = process.argv.slice(2)
if (subset && subset !== '--auto-only') throw new Error('Expected --auto-only or no filter')
if (!dir || !['--inspect', '--use-allowance'].includes(mode)) throw new Error('Choose --inspect or --use-allowance and a fresh output directory')
const out = resolve(dir)
const brief = readFileSync('scripts/replay/fulfillment/brief.txt', 'utf8').trim()
const files = ['payments.sql', 'revenue.sql', 'inventory.sql', 'dispatch.sql']
const profile = taskProfile(brief)
console.log({ profile, team: taskRoute(profile, { hands: true }) })
mkdirSync(out, { recursive: true })

async function capture(provider: 'claude' | 'chatgpt') {
  const dataDir = mkdtempSync(join(tmpdir(), 'northwind-hub-'))
  const hub = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
  await hub.start()
  try {
    const lead = hub.accounts.add({ name: 'Ada', provider, configDir: null })
    await hub.accounts.refresh()
    hub.settings.maxAgents = 0
    hub.contextInDemo = true
    const build = hub.buildRuntime.bind(hub)
    const sent: { text: string; system: string }[] = []
    hub.buildRuntime = (session, run) => {
      const runtime = build(session, run)
      const { o } = runtime as unknown as { o: { briefing: string } }
      runtime.send = input => {
        const system = provider === 'claude' ? o.briefing : ''
        const prefix = provider === 'chatgpt' && o.briefing ? '<team-briefing>\n' + o.briefing + '\n</team-briefing>\n\n' : ''
        sent.push({ system, text: prefix + input.text })
        session.emit({ type: 'turn-end', status: 'done', resultText: '{}', durationMs: 1 })
      }
      return runtime
    }
    const chat = hub.createChat({ cwd: dataDir, title: 'Northwind' })
    hub.send({ chatId: chat.id, to: lead.id, text: brief })
    if (sent.length !== 1 || !sent[0].text.includes(brief)) throw new Error('Expected one intact human request')
    const clean = (s: string) => s.replaceAll(dataDir, '/work/northwind')
    const result = { system: clean(sent[0].system), text: clean(sent[0].text) }
    if (/[a-z]:[\\/]|\/Users\/|\/home\/|<recalled |@\w+\./i.test(result.system + result.text)) throw new Error('Unexpected local context')
    return result
  } finally { await hub.dispose() }
}

const prompts = { chatgpt: await capture('chatgpt'), claude: await capture('claude') }
writeFileSync(join(out, 'prompts.json'), JSON.stringify(prompts, null, 2), { flag: 'wx' })
if (mode === '--inspect') process.exit(0)
const query = subscriptionClients()
for (const provider of ['chatgpt', 'claude'] as const) {
  for (const auto of subset ? [true] : provider === 'claude' ? [true, false] : [false, true]) {
    const name = (auto ? 'auto-' : 'native-') + (provider === 'chatgpt' ? 'codex' : 'claude')
    const folder = join(out, name)
    mkdirSync(folder)
    const { system, text } = auto ? prompts[provider] : { system: '', text: brief }
    const { answer, ...usage } = query(provider, true, system, text)
    writeFileSync(join(folder, 'usage.json'), JSON.stringify(usage))
    writeFileSync(join(folder, 'answer.txt'), answer)
    try {
      const body = JSON.parse(answer)
      if (Object.keys(body).length !== files.length || !files.every(file => typeof body[file] === 'string')) throw new Error('Wrong files')
      for (const file of files) writeFileSync(join(folder, file), body[file])
      console.log(name, usage)
    } catch {
      console.error(name, 'Invalid submission, score as failed')
      process.exitCode = 1
    }
  }
}
process.exit(process.exitCode || 0)
