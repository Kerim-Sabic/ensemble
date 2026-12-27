// What a chat did that no copy of its files can take back: something published, sent, or changed outside the folder.
// Read from the record of its steps. It says only what it is sure of, and never claims there was nothing.
import os from 'node:os'
import path from 'node:path'
import { realPath } from '../guard'
import { holds } from '../safe/lies'
import { takesAway } from './steps'

export interface Step { name: string; input?: unknown; status?: string; ts: number }

const COMMANDS: [RegExp, string][] = [
  [/\bgit\s+(?:-\S+\s+(?:\S+\s+)?)*push\b/, 'what was sent to the project’s server (git push)'],
  [/\bgit\s+(?:-\S+\s+(?:\S+\s+)?)*commit\b/, 'commits in the project’s history'],
  [/\b(?:npm|pnpm|yarn|cargo|gem|twine)\s+(?:publish|upload|push)\b|\bgh\s+release\s+create\b/, 'a published package or release'],
  [/\b(?:vercel|netlify|wrangler|firebase|surge|fly|heroku|railway)\b[^|;&]*(?:deploy|publish|--prod|\bup\b)|\bgh-pages\b/, 'a page or program put on the internet'],
  [/\bgh\s+(?:pr|issue)\s+(?:create|comment|merge|close)\b/, 'pull requests or issues on GitHub'],
  [/\b(?:psql|mysql|sqlite3|supabase|prisma|mongosh)\b[^|;&]*(?:insert|update|delete|drop|alter|migrate|push|reset)\b/i, 'changes in a database'],
]
/** A connected app was told to do something: only names that say so. */
const SENDS = /^mcp__(?!team__).*?(?:^|_|__)(?:send|post|publish|create|update|delete|merge|deploy|upload|reply|share)(?:_|$)/i

export function outsideOf(root: string, steps: Step[], since: number): string[] {
  const said = new Set<string>()
  const away: string[] = []
  // Where it lies counts: a link in the folder may lead out of it, and the folder itself may lie behind one. A long chat
  // names the same files again and again: each is looked up once.
  const lies = realPath(root)
  const temp = realPath(os.tmpdir())
  const known = new Map<string, boolean>()
  const isOut = (file: string): boolean => {
    let is = known.get(file)
    if (is === undefined) known.set(file, (is = !holds(lies, realPath(path.resolve(root, file)))))
    return is
  }
  for (const s of steps) {
    if (s.ts < since || s.status === 'error') continue
    const input = (s.input && typeof s.input === 'object' ? s.input : {}) as Record<string, unknown>
    if (/^(Bash|PowerShell|Shell)$/.test(s.name)) {
      const cmd = String(input.command || '')
      for (const [is, what] of COMMANDS) if (is.test(cmd)) said.add(what)
      for (const { path: at } of takesAway(cmd, root)) if (isOut(at) && !holds(temp, realPath(at)) && !away.includes(path.basename(at))) away.push(path.basename(at))
    } else if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(s.name)) {
      const file = String(input.file_path || input.notebook_path || '')
      if (file && isOut(file) && !away.includes(path.basename(file))) away.push(path.basename(file))
    } else if (SENDS.test(s.name)) said.add('what a connected app sent or changed')
  }
  if (away.length) said.add(`${away.length > 2 ? `${away.length} files` : away.join(' and ')} outside the folder`)
  return [...said]
}
