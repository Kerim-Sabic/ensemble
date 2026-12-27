import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Account, Chat, PermissionLevel } from '@shared/types'

// `run` gives an agent nothing its own shell would not. Each program guards its shell in a way of its own:
//
//   Claude    its own check decides about `run` as about any step (claude.ts leaves it out of what is allowed beforehand),
//             so a card, Auto's second model and Full access work as they do for Bash. Its own rules for the shell name
//             Bash and would not see `run`: where there are any, the command stays in its shell.
//   ChatGPT   below Full access its commands run in a sandbox only Codex can make. `run` has none, so it is for Full only.
//             Codex's own `command/exec` is no way round it (0.177.3, tried on Windows): without its sandbox set up it
//             takes a read-only policy and writes anywhere all the same, and its commands end with its program.
//   others    the person is asked for each command, as they are for its shell.

const LEVELS: readonly PermissionLevel[] = ['ask', 'edits', 'auto', 'full']
const OWN = 'Run this in your own shell'

/** How a command of this agent is let through, or a sentence: not with `run`. `level`: what the job may do now. */
export function mayUseShell(account: Account, chat: Chat, level: PermissionLevel): { ask: boolean; personOnly?: boolean } | string {
  // The job began with fewer rights than the chat has now, and the program only knows the chat's.
  const lower = LEVELS.indexOf(level) < LEVELS.indexOf(chat.permission)
  if (account.provider === 'claude') {
    if (shellRules([account.configDir || path.join(os.homedir(), '.claude')], chat.cwd)) return `${OWN}: this project or account has rules of its own for shell commands.`
    return { ask: lower, personOnly: lower }
  }
  if (account.provider === 'chatgpt') return level === 'full' ? { ask: false } : `${OWN}: it keeps the command in its sandbox, which this tool cannot.`
  return level === 'full' ? { ask: false } : { ask: true, personOnly: lower }
}

interface Settings { permissions?: { deny?: unknown; ask?: unknown }; hooks?: Partial<Record<'PreToolUse' | 'PostToolUse', { matcher?: unknown }[]>> }

/** Whether Claude's settings say anything about its shell that a team tool would slip past. */
export const shellRules = (accounts: string[], cwd: string): boolean => rulesFor(accounts, cwd, ['Bash', 'PowerShell'], 'mcp__team__run')
/** The same for its edits, with what is to run after one (a formatter). */
export const editRules = (accounts: string[], cwd: string): boolean => rulesFor(accounts, cwd, ['Edit', 'Write', 'MultiEdit'], 'mcp__team__change_files')

function rulesFor(accounts: string[], cwd: string, tools: string[], ours: string): boolean {
  const names = new RegExp(`^(?:${tools.join('|')})\\b`)
  const files = [
    ...accounts.filter((d) => path.isAbsolute(d)).map((d) => path.join(d, 'settings.json')),
    ...['settings.json', 'settings.local.json'].map((f) => path.join(cwd, '.claude', f)),
    process.platform === 'win32' ? 'C:\\Program Files\\ClaudeCode\\managed-settings.json' : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json' : '/etc/claude-code/managed-settings.json',
  ]
  return files.some((file) => {
    let text: string
    try { text = fs.readFileSync(file, 'utf8') } catch { return false }
    try {
      const s = JSON.parse(text) as Settings
      const named = [s.permissions?.deny, s.permissions?.ask].flatMap((x) => (Array.isArray(x) ? x : [])).some((r) => names.test(String(r)))
      return named || [...(s.hooks?.PreToolUse || []), ...(tools.includes('Edit') ? s.hooks?.PostToolUse || [] : [])].some((h) => {
        const m = String(h?.matcher ?? '')
        if (!m || m === '*') return false // Sees `run` as well.
        const hits = (name: string): boolean => { try { return new RegExp(`^(?:${m})$`).test(name) } catch { return true } }
        return tools.some(hits) && !hits(ours)
      })
    } catch {
      // Cannot be read, so nothing is known about its rules.
      return true
    }
  })
}
