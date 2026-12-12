import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Only instantiated by the explicit live benchmark commands. Reports and tests stay offline.
export function subscriptionClients() {
  if (Object.keys(process.env).some(k => /^(ANTHROPIC_|OPENAI_|CLAUDE_CODE_USE_|CODEX_API_KEY)/i.test(k))) throw new Error('Use subscription logins only')
  const codex = process.env.BENCH_CODEX || 'codex'
  const claude = process.env.BENCH_CLAUDE || 'claude'
  const cwd = mkdtempSync(join(tmpdir(), 'parity-'))
  const run = (cmd: string, args: string[], input?: string) => {
    const result = spawnSync(cmd, args, { input, cwd, timeout: 90000, windowsHide: true, encoding: 'utf8', maxBuffer: 2_000_000 })
    if (result.error || result.status !== 0) throw new Error('Client failed or timed out: ' + (result.error?.message || result.status) + ' ' + result.stderr.slice(-200))
    return result
  }
  const auth = run(codex, ['login', 'status'])
  const login = JSON.parse(run(claude, ['auth', 'status']).stdout)
  if (!/Logged in using ChatGPT/.test(auth.stdout + auth.stderr) || !login.loggedIn || login.authMethod !== 'claude.ai' || login.apiProvider !== 'firstParty') throw new Error('Expected ChatGPT and Claude subscriptions')
  return (provider: 'chatgpt' | 'claude', strong: boolean, system: string, text: string, effort: 'medium' | 'high' = 'medium') => {
    const model = provider === 'chatgpt' ? (strong ? 'gpt-6.3-astra' : 'gpt-6-luna') : (strong ? 'opus' : 'sonnet')
    const started = Date.now()
    let answer: string, tokens: number, output: number
    if (provider === 'chatgpt') {
      const result = run(codex, ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--json', '-s', 'read-only', '-m', model, '-c', 'model_reasoning_effort="' + effort + '"', '-'], text)
      const events = result.stdout.trim().split(/\r?\n/).map(s => JSON.parse(s))
      const usage = events.find(e => e.type === 'turn.completed')?.usage
      if (!usage || events.some(e => e.type === 'item.completed' && !['agent_message', 'reasoning'].includes(e.item.type))) throw new Error('Incomplete answer or tool use')
      answer = events.filter(e => e.type === 'item.completed' && e.item.type === 'agent_message').map(e => e.item.text).join('\n')
      tokens = usage.input_tokens
      output = usage.output_tokens
    } else {
      const result = run(claude, ['-p', '--output-format', 'json', '--model', model, '--effort', effort, '--setting-sources', '', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--disable-slash-commands', ...(system ? ['--append-system-prompt', system] : [])], text)
      const e = JSON.parse(result.stdout)
      if (e.is_error || e.num_turns !== 1) throw new Error('Incomplete answer or tool use')
      answer = e.result
      tokens = e.usage.input_tokens + (e.usage.cache_read_input_tokens || 0) + (e.usage.cache_creation_input_tokens || 0)
      output = e.usage.output_tokens
    }
    if (!answer || !Number.isFinite(tokens) || !Number.isFinite(output)) throw new Error('Missing answer or token counts')
    return { model, ms: Date.now() - started, answer, tokens, output }
  }
}
