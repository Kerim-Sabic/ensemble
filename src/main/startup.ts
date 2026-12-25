// What Claude Code and the ChatGPT program take from a folder as they start. Project settings (hooks) and MCP
// servers there run commands before any message, so a program is started ahead of Send only where there are none,
// or where the person has already sent a message with this account and they have not changed since.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Provider } from '@shared/types'
import { readJson, writeJson } from './util'

/** Files that can run something as the program starts. */
const RUNS = ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json']
/** The same for the ChatGPT program: a project's own settings can name MCP servers and hooks. */
const CODEX_RUNS = ['.codex/config.toml', '.codex/hooks.json']
const UNREADABLE = 'unreadable'

const same = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** Where a folder really is, when a link or junction leads to it: Claude Code walks up from there. */
function real(dir: string): string {
  try {
    return fs.realpathSync.native(dir)
  } catch {
    return path.resolve(dir)
  }
}

/**
 * The folder and those above it, by the path given and by where it really is; a git worktree's main
 * checkout too, whose settings it may share. The walk up ends at `stops`; where it starts always counts.
 */
function folders(cwd: string, stops: string[] = []): string[] {
  const out: string[] = []
  const add = (from: string): void => {
    const start = path.resolve(from)
    for (let at = start; ; at = path.dirname(at)) {
      if (at !== start && stops.some((s) => same(at, s))) break
      if (!out.some((x) => same(x, at))) out.push(at)
      if (path.dirname(at) === at) break
    }
  }
  add(cwd)
  add(real(cwd))
  for (const dir of [...out]) {
    let link = ''
    try { link = fs.readFileSync(path.join(dir, '.git'), 'utf8') } catch { continue } // a folder, or none
    const main = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m.exec(link)?.[1]
    if (main) add(path.resolve(dir, main))
  }
  return out
}

const absent = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code || '')

/** A settings file holding nothing but permission rules runs nothing as a program starts. */
function onlyRules(data: Buffer): boolean {
  try {
    const held: unknown = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
    return !!held && typeof held === 'object' && !Array.isArray(held) && Object.keys(held).every((key) => key === 'permissions')
  } catch {
    return false
  }
}

/** `skipRules`: leave out a settings file that only holds permission rules. */
function entry(file: string, skipRules = false): string | null {
  try {
    const data = fs.readFileSync(file)
    if (skipRules && onlyRules(data)) return null
    return `${file}\n${data.length}\n${createHash('sha1').update(data).digest('hex')}`
  } catch (error) {
    return absent(error) ? null : `${file}\n${UNREADABLE}`
  }
}

/** A plugin kept among a folder's skills brings its own hooks and MCP servers once the folder is trusted. */
function plugins(dir: string): (string | null)[] {
  const skills = path.join(dir, '.claude', 'skills')
  let names: string[]
  try {
    names = fs.readdirSync(skills).sort()
  } catch (error) {
    return absent(error) ? [] : [`${skills}\n${UNREADABLE}`]
  }
  return names.flatMap((name) => {
    const at = (file: string): string | null => entry(path.join(skills, name, file))
    const manifest = at('.claude-plugin/plugin.json')
    return manifest ? [manifest, at('hooks/hooks.json'), at('.mcp.json')] : []
  })
}

const mark = (entries: (string | null)[]): string => {
  const found = entries.filter((x): x is string => !!x)
  if (!found.length) return ''
  if (found.some((x) => x.endsWith(UNREADABLE))) return UNREADABLE
  return createHash('sha1').update(found.join('\n')).digest('hex')
}

/** '' for a plain folder; otherwise a mark of each file there, or above it below the home folder, that can run something at start. */
export function startupMark(cwd: string, home = os.homedir(), provider: Provider = 'claude'): string {
  // The home folder by both its names, or a home reached through a link would count the person's own settings.
  const homes = [path.resolve(home), real(home)]
  return mark(folders(cwd, homes).flatMap((dir) => {
    // The .codex folder at home is the person's own too: every program they start reads it.
    if (provider === 'chatgpt') return homes.some((h) => same(dir, h)) ? [] : CODEX_RUNS.map((name) => entry(path.join(dir, name)))
    // In the home folder itself, .claude/ is the person's own, not a folder's.
    if (homes.some((h) => same(dir, h))) return [entry(path.join(dir, '.mcp.json'))]
    return [...RUNS.map((name) => entry(path.join(dir, name), name !== '.mcp.json')), ...plugins(dir)]
  }))
}

/** The instruction files in a rules folder and the folders in it. */
function rules(dir: string, depth = 0): string[] {
  let found: fs.Dirent[]
  try {
    found = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  return found.sort((a, b) => a.name.localeCompare(b.name)).flatMap((x) => {
    const at = path.join(dir, x.name)
    if (x.name.endsWith('.md') && !x.isDirectory()) return [at]
    return depth < 4 && (x.isDirectory() || x.isSymbolicLink()) ? rules(at, depth + 1) : []
  })
}

/**
 * These instruction files and what they pull in with @path, and so on, as Claude Code reads them at start.
 * A path that is not there is left out until it is; one inside quoted code is counted too, which only
 * means a program is thrown away more often than it has to be.
 */
function withImports(files: string[], home: string): string[] {
  const seen = new Set<string>()
  const add = (file: string, depth: number): void => {
    if (seen.has(file) || seen.size >= 200) return
    let text: string
    try {
      if (!fs.statSync(file).isFile()) return
      seen.add(file)
      text = fs.readFileSync(file, 'utf8')
    } catch {
      return
    }
    if (depth >= 5) return
    for (const m of text.matchAll(/(?<![\p{L}\p{N}.])@([^\s`'"<>()[\]]+)/gu)) {
      const name = m[1].replace(/[.,;:!?]+$/, '')
      add(path.resolve(/^~[\\/]/.test(name) ? path.join(home, name.slice(2)) : path.resolve(path.dirname(file), name)), depth + 1)
    }
  }
  for (const file of files) add(file, 0)
  return [...seen]
}

/** Changes whenever anything a program read as it started does: the folders' files, and the sign-in folder's own. */
export function readMark(cwd: string, configDir: string | null | undefined, home = os.homedir()): string {
  const own = configDir || path.join(home, '.claude')
  const around = folders(cwd)
  const told = withImports([
    ...around.flatMap((dir) => ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md'].map((name) => path.join(dir, name))),
    ...around.flatMap((dir) => rules(path.join(dir, '.claude', 'rules'))),
    path.join(own, 'CLAUDE.md'),
    ...rules(path.join(own, 'rules')),
  ], home)
  return mark([
    ...told.map((file) => entry(file)),
    ...around.flatMap((dir) => RUNS.map((name) => entry(path.join(dir, name)))),
    ...['settings.json', 'settings.local.json'].map((name) => entry(path.join(own, name))),
  ])
}

/** Who Claude Code is signed in as in this sign-in folder, by its own file: a sign-in made in a terminal shows there first. */
export function signedInAs(configDir: string | null | undefined, home = os.homedir()): string {
  const file = path.join(configDir || home, '.claude.json')
  try {
    // It can run to megabytes: read again only when it has changed.
    const { mtimeMs, size } = fs.statSync(file)
    const last = signIns.get(file)
    if (last && last.mtimeMs === mtimeMs && last.size === size) return last.who
    const account = (JSON.parse(fs.readFileSync(file, 'utf8')) as { oauthAccount?: { accountUuid?: string; organizationUuid?: string } }).oauthAccount
    const who = account ? `${account.accountUuid}:${account.organizationUuid}` : ''
    signIns.set(file, { mtimeMs, size, who })
    return who
  } catch {
    return ''
  }
}
const signIns = new Map<string, { mtimeMs: number; size: number; who: string }>()

/** The start-up files the person has already sent a message with, by account and folder. */
export class StartupSeen {
  private readonly seen: Record<string, string>

  constructor(private readonly file: string) {
    this.seen = readJson<Record<string, string>>(file, {})
  }

  private key(accountId: string, cwd: string): string {
    const folder = path.resolve(cwd)
    return `${accountId}|${process.platform === 'win32' ? folder.toLowerCase() : folder}`
  }

  /** A message was sent: whatever this folder runs at start, it runs for that message. */
  sent(accountId: string, cwd: string, provider: Provider = 'claude'): void {
    const now = startupMark(cwd, undefined, provider)
    const key = this.key(accountId, cwd)
    if ((this.seen[key] || '') === now) return
    if (now && now !== UNREADABLE) this.seen[key] = now
    else delete this.seen[key]
    writeJson(this.file, this.seen)
  }

  /** May a program be started here before the message is sent? */
  early(accountId: string, cwd: string, provider: Provider = 'claude'): boolean {
    const now = startupMark(cwd, undefined, provider)
    return !now || (now !== UNREADABLE && this.seen[this.key(accountId, cwd)] === now)
  }
}
