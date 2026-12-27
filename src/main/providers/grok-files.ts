// Where Grok may work, and which of its edits need no question at "Edits freely".
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isSecret, runsLater } from '@shared/guard'
import { realPath } from '../guard'

const windows = process.platform === 'win32'
const same = (p: string): string => (windows ? p.toLowerCase() : p)
/** Whether `file` is `dir` or lies in it. Both as they really are on disk (realPath). */
export function within(file: string, dir: string): boolean {
  const rel = path.relative(same(dir), same(file))
  return !rel || (!/^\.\.(?:[\\/]|$)/.test(rel) && !path.isAbsolute(rel))
}

/**
 * Grok trusts the home folder and a whole drive whatever it is told (its folder_trust.rs), and reads ~/.grok/config.toml
 * there as the project's settings: the person's own "always allow" rules and tool servers would then count here.
 */
export function chooseFolder(cwd: string, home = os.homedir()): void {
  const at = realPath(cwd)
  if (at !== path.parse(at).root && !within(realPath(home), at)) return
  throw new Error('Choose a project folder for Grok. It is not started in your home folder, in a folder above it or on a whole drive, because Grok’s own settings there could let it act without asking you. ' +
    'Click the folder’s name under the message box, pick “Work in a different folder…”, and send your message again.')
}

/** What a shell or another program runs by itself later, and what lies in a folder of keys, beside what `runsLater` and `isSecret` know. */
const STARTS = /(?:^|\/)(?:\.(?:bash_?(?:rc|profile|login|logout|aliases|env)|profile|zshrc|zshenv|zprofile|zlogin|zlogout|kshrc|mkshrc|t?cshrc|login|logout|envrc|gitconfig|gitmodules|mcp\.json|gitlab-ci\.ya?ml|pre-commit-config\.ya?ml)|[^/]*profile\.ps1|config\.fish|autorun\.inf|(?:\.ssh|\.aws|\.gnupg|\.azure|\.kube|\.docker|\.cursor|\.devcontainer|\.circleci|\.idea|fish\/conf\.d)\/.*)$/i

/** The file as it really is on disk. Undefined when that is not certain: a link that leads nowhere, or a name Windows reads as another one. */
function certain(cwd: string, said: string): string | undefined {
  // `~` and `file:` may be understood by the program; a colon names a hidden part of a file, and dots or spaces at an end are dropped by Windows.
  if (/^~|^[a-z][\w+.-]+:|\p{C}/iu.test(said)) return undefined
  if (windows && said.replace(/^[a-z]:/i, '').split(/[\\/]/).some((part) => /[:*?"<>|]/.test(part) || (/[. ]$/.test(part) && !/^\.\.?$/.test(part)))) return undefined
  const file = path.resolve(cwd, said)
  for (let p = file; ; p = path.dirname(p)) {
    try { fs.lstatSync(p) } catch (e) {
      const none = ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code || '')
      if (none && path.dirname(p) !== p) continue
      return undefined
    }
    try { fs.realpathSync.native(p) } catch { return undefined }
    return realPath(file)
  }
}

const NAMES = /(?:^|_|[a-z])(?:path|file|filename|dir|directory|folder|uri|url|cwd)s?$|^(?:target|source|destination|dest|src|from|to)$/i
/** Every path a request names, wherever in its input it stands. */
function named(input: unknown, deep = 0): string[] {
  if (!input || typeof input !== 'object' || deep > 6) return []
  return Object.entries(input).flatMap(([k, v]) => {
    const list = Array.isArray(v) ? v : [v]
    return list.flatMap((x) => (typeof x === 'string' ? (x && NAMES.test(k) ? [x] : []) : named(x, deep + 1)))
  })
}

/**
 * An ordinary edit of a file in one of the chat's folders. Not one: a file that holds keys, that something runs later,
 * or that belongs to an account's own folder. With any doubt about any of its paths, the person is asked.
 */
export function plainEdit(call: { rawInput?: unknown; locations?: { path: string }[] | null; content?: unknown }, cwd: string, extraDirs: string[] = [], accounts: string[] = []): boolean {
  const diffs = (Array.isArray(call.content) ? call.content : []).flatMap((c) => (c?.type === 'diff' && typeof c.path === 'string' ? [c.path as string] : []))
  const said = [...(call.locations || []).map((l) => l.path), ...diffs, ...named(call.rawInput)]
  const dirs = [cwd, ...extraDirs].map(realPath)
  const closed = accounts.map(realPath)
  const home = realPath(os.homedir())
  return said.length > 0 && said.every((s) => {
    const file = certain(cwd, s)
    const dir = file && dirs.find((d) => file !== d && within(file, d))
    if (!file || !dir || closed.some((d) => within(file, d))) return false
    const where = { cwd: dir, home, secrets: [], sandboxedShell: false, windows }
    return !isSecret(file, where) && !runsLater(file, where) && !STARTS.test(file.replace(/\\/g, '/'))
  })
}
