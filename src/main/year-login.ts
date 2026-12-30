// A Claude sign-in that lasts a year. The ordinary one ends on a fixed date however much it is used, and `claude setup-token`
// makes another that holds for a year (https://code.claude.com/docs/en/authentication, "Generate a long-lived token"). Claude
// shows it once, in a terminal, and keeps it nowhere. Here it is kept sealed, and only Claude's own programs are given it.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Sealer } from './connectors'
import { exists, readJson, writeJson } from './util'

const YEAR = 365 * 86_400_000

interface Kept {
  sealed: string
  since: number
  endsAt: number
  /** Whose it is, as the account said while it had its ordinary sign-in: with this one alone, Claude Code does not say. */
  email?: string
  plan?: string
  organization?: string
  /** Claude turned it down. It is tried once more before the account counts as signed out. */
  refused?: number
}

export interface YearLogin extends Omit<Kept, 'sealed'> {
  token: string
}

export class YearLogins {
  private all: Record<string, Kept>
  private open = new Map<string, string>()

  constructor(private file: string, private box?: Sealer) {
    const all = box ? readJson<Record<string, Kept>>(file, {}) : {}
    this.all = all && typeof all === 'object' && !Array.isArray(all) ? all : {}
  }

  /** False where this computer cannot seal it for this person alone: then none is kept. */
  get able(): boolean {
    return !!this.box
  }

  get(id: string): YearLogin | null {
    const k = this.all[id]
    if (!k || typeof k.sealed !== 'string' || !(k.endsAt > Date.now())) return null
    let token = this.open.get(id)
    if (!token) {
      try {
        token = readToken(this.box!.open(k.sealed)) || undefined
      } catch {
        // Sealed for somebody else, or on another computer.
      }
      if (!token) return null
      this.open.set(id, token)
    }
    const { sealed: _, ...rest } = k
    return { ...rest, token }
  }

  /** The account that has this very one. */
  whose(token: string): string | undefined {
    return Object.keys(this.all).find((id) => this.get(id)?.token === token)
  }

  /** False when it could not be written down: then it is not kept at all. */
  set(id: string, token: string, about: Pick<Kept, 'email' | 'plan' | 'organization'>): boolean {
    const was = this.all[id]
    this.all[id] = { sealed: this.box!.seal(token), since: Date.now(), endsAt: Date.now() + YEAR, ...about }
    if (!writeJson(this.file, this.all)) {
      if (was) this.all[id] = was
      else delete this.all[id]
      return false
    }
    this.open.set(id, token)
    return true
  }

  refuse(id: string, at: number | undefined): void {
    if (!this.all[id] || this.all[id].refused === at) return
    this.all[id] = { ...this.all[id], refused: at }
    writeJson(this.file, this.all)
  }

  drop(id: string): void {
    this.open.delete(id)
    if (!this.all[id]) return
    delete this.all[id]
    writeJson(this.file, this.all)
  }
}

/**
 * The sign-in in what was copied: the line alone, or everything around it. A narrow terminal breaks it over two lines, and
 * then the next line holds nothing but the rest of it.
 */
export function readToken(text: string): string | null {
  const m = /sk-ant-oat\d\d-[\w-]*(?:[ \t]*\r?\n[ \t]*[\w-]+(?=[ \t]*(?:\r?\n|$)))*/.exec(String(text || '').slice(0, 20_000))
  const token = m?.[0].replace(/\s+/g, '') || ''
  return token.length >= 60 && token.length <= 500 ? token : null
}

/** The folder is the only thing Claude's own window needs to know. In quotes for a shell, whatever is in it. */
const quoted = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

/** What the window runs on a Mac or Linux. It stays open: what Claude shows there is shown once. */
export const windowScript = (exe: string, configDir: string | null): string =>
  ['#!/bin/sh', 'rm -f -- "$0"', 'unset CLAUDE_CODE_OAUTH_TOKEN', configDir ? `export CLAUDE_CONFIG_DIR=${quoted(configDir)}` : 'unset CLAUDE_CONFIG_DIR', `${quoted(exe)} setup-token`, `printf '\\nPress Return to close this window. '`, 'read -r _', ''].join('\n')

/**
 * The line for Windows. The program's path is only named, and put in by the window's own shell, so that nothing in it is read
 * as a command: the caret keeps the first shell from doing that. `inside`: in the same window and closed after it, for checks.
 */
export const windowLine = (inside = false): string => `/d /c start "Claude" ${inside ? '/b /wait ' : ''}cmd.exe /d /s ${inside ? '/c' : '/k'} ""%^ENSEMBLE_CLAUDE%" setup-token"`

/** The terminals of a Linux desktop, and how each is told what to run. */
const TERMINALS: [string, ...string[]][] = [['x-terminal-emulator', '-e'], ['gnome-terminal', '--'], ['kgx', '--'], ['konsole', '-e'], ['xfce4-terminal', '-x'], ['alacritty', '-e'], ['kitty'], ['foot'], ['xterm', '-e']]

/** Opens Claude's own window, where it makes a sign-in for a year and shows it. Rejects when no window can be opened. */
export async function openYearWindow(exe: string, configDir: string | null, env: Record<string, string>): Promise<void> {
  let file = process.env.ComSpec || 'cmd.exe'
  let args = [windowLine()]
  let vars: Record<string, string> = { ...env, ENSEMBLE_CLAUDE: exe }
  if (process.platform !== 'win32') {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ensemble-claude-'))
    const script = path.join(dir, 'Claude sign-in.command')
    await fs.promises.writeFile(script, windowScript(exe, configDir), { mode: 0o700 })
    vars = env
    if (process.platform === 'darwin') [file, args] = ['/usr/bin/open', ['-a', 'Terminal', script]]
    else {
      const found = TERMINALS.find(([name]) => (env.PATH || '').split(':').some((d) => d && exists(path.join(d, name))))
      if (!found) throw new Error('No terminal was found on this computer.')
      ;[file, args] = [found[0], [...found.slice(1), '/bin/sh', script]]
    }
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, { env: vars, cwd: os.homedir(), windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore', detached: process.platform === 'linux' })
    child.once('error', reject)
    child.once('spawn', resolve)
    child.unref()
  })
}
