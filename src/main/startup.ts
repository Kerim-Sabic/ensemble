// What Claude Code takes from a folder as it starts. Project settings (hooks) and MCP servers there run
// commands before any message, so a program is started ahead of Send only where there are none, or
// where the person has already sent a message with this account and they have not changed since.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readJson, writeJson } from './util'

/** Files that can run something as the program starts. */
const RUNS = ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json']
/** Files it reads once, as it starts. */
const READS = ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', ...RUNS]
const UNREADABLE = 'unreadable'

const same = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** The folder and those above it; a git worktree's main checkout too, whose settings it may share. */
function folders(cwd: string, stop?: string): string[] {
  const out: string[] = []
  const add = (from: string): void => {
    for (let at = path.resolve(from); ; at = path.dirname(at)) {
      if (stop && out.length && same(at, stop)) break
      if (!out.some((x) => same(x, at))) out.push(at)
      if (path.dirname(at) === at) break
    }
  }
  add(cwd)
  for (const dir of [...out]) {
    let link = ''
    try { link = fs.readFileSync(path.join(dir, '.git'), 'utf8') } catch { continue } // a folder, or none
    const main = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m.exec(link)?.[1]
    if (main) add(path.resolve(dir, main))
  }
  return out
}

function entry(file: string): string | null {
  try {
    const data = fs.readFileSync(file)
    return `${file}\n${data.length}\n${createHash('sha1').update(data).digest('hex')}`
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : `${file}\n${UNREADABLE}`
  }
}

const mark = (entries: (string | null)[]): string => {
  const found = entries.filter((x): x is string => !!x)
  if (!found.length) return ''
  if (found.some((x) => x.endsWith(UNREADABLE))) return UNREADABLE
  return createHash('sha1').update(found.join('\n')).digest('hex')
}

/** '' for a plain folder; otherwise a mark of each file there, or above it below the home folder, that can run something at start. */
export function startupMark(cwd: string, home = os.homedir()): string {
  const stop = path.resolve(home)
  // In the home folder itself, .claude/settings*.json are the person's own settings, not a folder's.
  return mark(folders(cwd, stop).flatMap((dir) => RUNS.filter((name) => !same(dir, stop) || name === '.mcp.json').map((name) => entry(path.join(dir, name)))))
}

/** Changes whenever anything a program read as it started does: the folders' files, and the sign-in folder's own. */
export function readMark(cwd: string, configDir: string | null | undefined, home = os.homedir()): string {
  const own = configDir || path.join(home, '.claude')
  return mark([
    ...folders(cwd).flatMap((dir) => READS.map((name) => entry(path.join(dir, name)))),
    ...['CLAUDE.md', 'settings.json', 'settings.local.json'].map((name) => entry(path.join(own, name))),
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
  sent(accountId: string, cwd: string): void {
    const now = startupMark(cwd)
    const key = this.key(accountId, cwd)
    if ((this.seen[key] || '') === now) return
    if (now && now !== UNREADABLE) this.seen[key] = now
    else delete this.seen[key]
    writeJson(this.file, this.seen)
  }

  /** May a program be started here before the message is sent? */
  early(accountId: string, cwd: string): boolean {
    const now = startupMark(cwd)
    return !now || (now !== UNREADABLE && this.seen[this.key(accountId, cwd)] === now)
  }
}
