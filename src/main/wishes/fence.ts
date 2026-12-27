// Asked before every step of an agent that works on a wish: does it stay inside the copy (src/shared/wish-fence.ts)?
// Nobody is asked and nothing waits for an OK: what does not stay inside is not done, and the agent hears why.
import fs from 'node:fs'
import path from 'node:path'
import { reachOf } from '@shared/reach'
import { changedBy } from '@shared/safe'
import { beyond, fenceWords } from '@shared/wish-fence'
import { onlyLooks } from '@shared/outbox'
import type { BeforeCall } from '../providers/types'
import { realPath } from '../guard'
import { here, holds, lies, tempFolders } from '../safe/lies'

const isCommand = /^(?:Bash|PowerShell|Shell|exec_command|shell|local_shell|run_shell_command|run_terminal_cmd|run_terminal_command)$/i
/** Commands that only look: they may look anywhere, also at the project itself. */
const LOOKS = /^(?:cat|bat|type|get-content|gc|ls|dir|get-childitem|gci|head|tail|less|more|rg|grep|egrep|fgrep|select-string|sls|diff|fc|cmp|stat|file|wc|test|\[|test-path|resolve-path|realpath|basename|dirname|du|tree|find|fd|echo|printf|write-output|measure-object|sort|uniq|cut|jq)$/

/** The name of another computer in front of a path ("//name/share/"); empty for a place on this one. Not even looked at: that alone would show it who is signed in here. */
const away = (p: string): string => { const root = path.parse(path.resolve(p)).root.toLowerCase(); return /^[\\/]{2}/.test(root) ? root : '' }

export interface Fence { copy: string; /** The project's own folder. */ project?: string; temp?: string[] }

/** Words: the step is not done, and the agent hears them. Null: it stays inside. */
export function fenced(call: BeforeCall, f: Fence): string | null {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(call.tool)
  if (mcp) return mcp[1] === 'team' || onlyLooks(mcp[1], mcp[2]) ? null : fenceWords(`change something at a service (${mcp[1]})`)
  const input = (call.input && typeof call.input === 'object' ? call.input : {}) as Record<string, unknown>
  // The app made the copy as a folder. A link in its place leads somewhere else, and that is not the copy.
  try { if (fs.lstatSync(f.copy).isSymbolicLink()) return fenceWords('work in another folder that was put in the place of its copy') } catch { /* it is gone: the step fails by itself */ }
  const homes = [f.copy, ...(f.temp ?? tempFolders())].flatMap((d) => lies(d))
  const near = (file: string): boolean => { const at = away(file); return !at || [f.copy, ...(f.project ? [f.project] : [])].some((d) => away(d) === at) }
  const inside = (file: string): boolean => near(file) && homes.some((h) => holds(h, realPath(file)))
  const cwd = path.resolve(f.copy, call.cwd || '.')
  const edits = changedBy(call.tool, input)
  for (const file of edits) if (!inside(path.resolve(cwd, file))) return fenceWords(`write to ${path.resolve(cwd, file)}, outside its own copy`)
  const line = Array.isArray(input.command) ? input.command.join(' ') : input.command
  if (edits.length || !isCommand.test(call.tool) || typeof line !== 'string') return null
  let found: string | null = null
  let read = 0
  const note = (does: string | null): void => { found ??= does }
  let linked = false
  try { linked = fs.lstatSync(path.join(f.copy, 'node_modules')).isSymbolicLink() } catch { /* nothing is installed */ }
  const theirs = f.project ? lies(f.project) : []
  const far = reachOf(line, {
    ...here(), cwd, own: [f.copy], temp: f.temp ?? tempFolders(), real: (p) => (near(p) ? realPath(p) : p), lies: (d) => lies(d), back: true,
    read: (file) => { if (!near(file)) return null; try { const s = fs.statSync(file); return s.isFile() && s.size < 256 * 1024 ? fs.readFileSync(file, 'utf8') : null } catch { return null } },
    env: (name) => process.env[name],
    touches: (file) => { if (!file.includes('\u0001') && !/[*?]/.test(file) && !inside(file)) note(`change ${file}, outside its own copy`) },
    each: (words, at) => {
      read++
      note(beyond(words, linked))
      if (LOOKS.test(words[0])) return
      // Started from the project itself, or given a place in it: what it does there cannot be told.
      const places = [...(at ? [at] : []), ...words.slice(1).map((w) => w.replace(/^-{1,2}[\w-]+=/, '')).filter((w) => /[\\/]/.test(w) && !/^[a-z][a-z0-9+.-]+:\/\//i.test(w)).map((w) => path.resolve(at || cwd, w))]
      if (theirs.length && places.some((p) => near(p) && theirs.some((t) => holds(t, realPath(p))) && !inside(p))) note('work in the project itself instead of its own copy')
    },
  }, call.shell || (/^bash$/i.test(call.tool) || process.platform !== 'win32' ? 'sh' : 'ps'))
  if (far.length) note(far[0].does)
  if (!read && line.trim()) note('run a command that could not be read')
  return found ? fenceWords(found) : null
}
