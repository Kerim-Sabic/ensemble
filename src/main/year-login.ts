// A Claude sign-in that lasts a year. The ordinary one ends on a fixed date however much it is used, and `claude setup-token`
// makes another that holds for a year (https://code.claude.com/docs/en/authentication, "Generate a long-lived token"). Claude
// shows it once, in a terminal, and keeps it nowhere. Here it is kept sealed, and only Claude's own programs are given it.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Sealer } from './connectors'
import { exists, nap } from './util'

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

/** Tried a few times: a virus scanner can hold a file for a moment. */
function firmly(run: () => void): void {
  for (let tries = 1; ; tries++) {
    try {
      return run()
    } catch (e) {
      if (tries === 6 || !['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code || '')) throw e
      nap(40)
    }
  }
}

/**
 * One small file for each account, and no second copy of it anywhere: the app's usual way of saving keeps the file before
 * (util.ts, writeJson), and that one would outlive a sign-in the person took away.
 */
export class YearLogins {
  private all = new Map<string, Kept>()
  private open = new Map<string, string>()

  /** `ids`: the accounts there are. What is left of any other goes, and what a save that was cut short left. */
  constructor(private dir: string, private box: Sealer | undefined, ids: string[]) {
    let names: string[] = []
    try {
      names = fs.readdirSync(dir)
    } catch {
      return
    }
    const mine = new Map(ids.map((id) => [this.name(id), id]))
    for (const name of names) {
      const id = mine.get(name)
      if (!id) {
        // No accounts at all: their list could not be read, and that must not cost anybody a year.
        if (!ids.length && !name.endsWith('.tmp')) continue
        try { fs.rmSync(path.join(dir, name), { force: true }) } catch { /* the next start tries again */ }
        continue
      }
      try {
        const k = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Kept
        if (k && typeof k.sealed === 'string' && typeof k.endsAt === 'number') this.all.set(id, k)
      } catch {
        // Damaged: none.
      }
    }
  }

  private name = (id: string): string => `${encodeURIComponent(id)}.json`

  /** False where this computer cannot seal it for this person alone: then none is kept. */
  get able(): boolean {
    return !!this.box
  }

  get(id: string): YearLogin | null {
    const k = this.all.get(id)
    if (!k || !this.box) return null
    if (!(k.endsAt > Date.now())) {
      // Its year is over: there is nothing left to keep.
      try { this.drop(id) } catch { /* the next look tries again */ }
      return null
    }
    let token = this.open.get(id)
    if (!token) {
      try {
        token = readToken(this.box.open(k.sealed)) || undefined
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
    return [...this.all.keys()].find((id) => this.get(id)?.token === token)
  }

  private write(id: string, k: Kept): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const file = path.join(this.dir, this.name(id))
    const next = `${file}.tmp`
    try {
      const fd = fs.openSync(next, 'w', 0o600)
      try {
        fs.writeFileSync(fd, JSON.stringify(k))
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      firmly(() => fs.renameSync(next, file))
    } catch (e) {
      try { fs.rmSync(next, { force: true }) } catch { /* the next start clears it */ }
      throw e
    }
    this.all.set(id, k)
  }

  /** Throws when it cannot be written down: then it is not kept, and the one before stays. */
  set(id: string, token: string, about: Pick<Kept, 'email' | 'plan' | 'organization'>): void {
    this.write(id, { sealed: this.box!.seal(token), since: Date.now(), endsAt: Date.now() + YEAR, ...about })
    this.open.set(id, token)
  }

  refuse(id: string, at: number | undefined): void {
    const k = this.all.get(id)
    if (!k || k.refused === at) return
    const next = { ...k, refused: at }
    this.all.set(id, next)
    // Known until the app closes in any case.
    try { this.write(id, next) } catch { /* the disk is full: it is found out again */ }
  }

  /** Throws when it cannot be taken off the disk. Nothing has changed then. */
  drop(id: string): void {
    const file = path.join(this.dir, this.name(id))
    firmly(() => fs.rmSync(file, { force: true }))
    firmly(() => fs.rmSync(`${file}.tmp`, { force: true }))
    this.open.delete(id)
    this.all.delete(id)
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
