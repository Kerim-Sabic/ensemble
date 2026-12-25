import { createHash, randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { cleanEnv } from '../util'
import { exeName, here, macToolDirs, pathDirs, type Plat } from '../platform'

// The places xAI's own install script reads. The script itself is never run and the
// user's PATH is never changed: only the button that says so fetches a copy of the program.
const SOURCES = ['https://x.ai/cli/unified/', 'https://storage.googleapis.com/grok-build-public-artifacts/cli/unified/']
const MAX_DOWNLOAD = 768 * 1024 * 1024

export const GROK_CLI = 'Grok Build'

const arch = (p: Pick<Plat, 'arch'>): string | null => (p.arch === 'x64' ? 'x86_64' : p.arch === 'arm64' ? 'aarch64' : null)
const system = (p: Pick<Plat, 'platform'>): string | null => (p.platform === 'win32' ? 'windows' : p.platform === 'darwin' ? 'macos' : p.platform === 'linux' ? 'linux' : null)
export const canDownloadGrok = (p: Pick<Plat, 'platform' | 'arch'> = here()): boolean => !!arch(p) && !!system(p)
export const grokDir = (data: string): string => path.join(data, 'providers', 'xai')

export function findGrok(data: string, p: Plat = here()): string | null {
  const win = p.platform === 'win32'
  const paths = win ? path.win32 : path.posix
  const exe = exeName('grok', p.platform)
  const dirs = [
    paths.join(data, 'providers', 'xai'),
    paths.join(p.home, '.grok', 'bin'),
    paths.join(p.home, '.local', 'bin'),
    ...pathDirs(p),
    ...(p.platform === 'darwin' ? macToolDirs(p.home) : []),
  ]
  for (const dir of dirs) {
    if (!paths.isAbsolute(dir) || (win && !/^[a-z]:[\\/]/i.test(dir))) continue
    const file = paths.join(dir, exe)
    try {
      if (fs.statSync(file).isFile()) return file
    } catch { /* not here */ }
  }
  return null
}

/**
 * One folder per account (`GROK_HOME`), so several Grok accounts stay apart. Grok's own sign-in is used, never a key
 * inherited from the terminal that started Ensemble. Grok also reads what is set up for Claude, Cursor and Codex on this
 * computer: hooks, tool servers, skills, rules, agents, past chats. All of that is switched off here (its compat.rs names
 * the switches), because each account is given its own connections by the app and asks by the chat's own access level.
 */
export function grokEnv(configDir: string | null): Record<string, string> {
  const env = cleanEnv()
  for (const k of Object.keys(env)) {
    if (/^(?:XAI_|GROK_|GEMINI_|GOOGLE_|GCLOUD_|CLOUDSDK_|ANTHROPIC_|OPENAI_|CODEX_|CLAUDE_CONFIG_DIR$)/i.test(k)) delete env[k]
  }
  if (configDir) env.GROK_HOME = configDir
  env.GROK_DISABLE_AUTOUPDATER = '1'
  env.GROK_TELEMETRY_ENABLED = 'false'
  env.GROK_TELEMETRY_TRACE_UPLOAD = 'false'
  for (const other of ['CLAUDE', 'CURSOR', 'CODEX'])
    for (const what of ['HOOKS', 'MCPS', 'SKILLS', 'RULES', 'AGENTS', 'SESSIONS']) env[`GROK_${other}_${what}_ENABLED`] = 'false'
  // The same as the mark that `keepApart` writes, for its permission rules, also when config.toml cannot be read.
  env._GROK_CLAUDE_MARKER_OVERRIDE = '1'
  return env
}

/**
 * The mark in Grok's config.toml after which it leaves Claude's settings alone. Without it Grok takes over the permission
 * rules and the "never ask" mode of ~/.claude/settings.json, whatever a session is told (its permission-rules/resolution.rs).
 * Null: the file says something about it that cannot be put right here.
 */
export function markApart(text: string): string | null {
  const lines = text.split(/\r?\n/)
  const heads = lines.flatMap((l, i) => (/^\s*\[\s*claude_compat\s*\]\s*(?:#.*)?$/.test(l) ? [i] : []))
  const elsewhere = lines.some((l) => /^\s*(?:\[\s*)?["']?claude_compat["']?\s*[.=\]]/.test(l) && !/^\s*\[\s*claude_compat\s*[.\]]/.test(l))
  if (heads.length > 1 || elsewhere) return null
  if (!heads.length) return text.replace(/\s*$/, text.trim() ? '\n\n' : '') + '[claude_compat]\nimported = true\n'
  const next = lines.findIndex((l, i) => i > heads[0] && /^\s*\[/.test(l))
  const at = lines.findIndex((l, i) => i > heads[0] && (next < 0 || i < next) && /^\s*["']?imported["']?\s*=/.test(l))
  if (at >= 0 && /^\s*imported\s*=\s*true\s*(?:#.*)?$/.test(lines[at])) return text
  if (at >= 0) lines[at] = 'imported = true'
  else lines.splice(heads[0] + 1, 0, 'imported = true')
  return lines.join('\n')
}

/** Before every start for a chat. No mark, no start: the person would not be asked before a command runs. */
export function keepApart(configDir: string | null): void {
  // ~/.grok belongs to the Grok the person uses in a terminal: nothing is written there, so nothing is started on it.
  if (!configDir) throw new Error('Grok needs a folder of its own here. Remove this account and add it again.')
  const file = path.join(configDir, 'config.toml')
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw apartFailed() }
  const marked = markApart(text)
  if (marked === null) throw apartFailed()
  if (marked === text) return
  const next = `${file}.${randomUUID()}.tmp`
  try {
    fs.mkdirSync(configDir, { recursive: true })
    fs.writeFileSync(next, marked, { mode: 0o600 })
    fs.renameSync(next, file)
  } catch {
    fs.rmSync(next, { force: true })
    throw apartFailed()
  }
}
const apartFailed = (): Error => new Error('Grok was not started: its settings file (config.toml) could not be changed so that it asks you first. Remove this account and add it again.')

/** An empty directory for account operations. Don't load a project's settings or hooks. */
export function grokCheckDir(data: string): string {
  const cwd = path.join(grokDir(data), 'check')
  fs.mkdirSync(cwd, { recursive: true })
  return cwd
}

const FAILED = 'Could not download Grok Build. Check your connection and try again.'

/** The first source that answers. A later one is only asked when the one before it did not. */
async function fromSource(name: string, signal: AbortSignal, request: typeof fetch): Promise<Response> {
  for (const base of SOURCES) {
    try {
      const res = await request(base + name, { redirect: 'error', signal })
      if (res.ok) return res
    } catch {
      signal.throwIfAborted()
    }
  }
  throw new Error(FAILED)
}

export async function downloadGrok(data: string, signal: AbortSignal, progress: (pct?: number) => void, p = here(), request = fetch): Promise<string> {
  if (!canDownloadGrok(p)) throw new Error('Install Grok Build, then try signing in again.')
  const win = p.platform === 'win32'
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15 * 60 * 1000)])
  const short = (): AbortSignal => AbortSignal.any([deadline, AbortSignal.timeout(20000)])
  const dir = grokDir(data)
  const file = path.join(dir, exeName('grok', p.platform))
  const part = path.join(dir, randomUUID() + '.part')
  try {
    progress()
    const version = (await (await fromSource(win ? 'latest-windows' : 'latest', short(), request)).text()).trim()
    if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(version)) throw new Error('xAI did not return a valid download for this computer. Please try again later.')
    const name = `agent-host-${version}-${system(p)}-${arch(p)}${win ? '.exe' : ''}`
    const sum = /^([a-f0-9]{64})\b/i.exec((await (await fromSource(name + '.sha256', short(), request)).text()).trim())?.[1]
    if (!sum) throw new Error('xAI did not return a valid download for this computer. Please try again later.')
    const res = await fromSource(name, deadline, request)
    const size = Number(res.headers.get('content-length')) || 0
    if (!res.body || size > MAX_DOWNLOAD) throw new Error(FAILED)
    await fs.promises.mkdir(dir, { recursive: true })
    const hash = createHash('sha256')
    let got = 0, shown = -1
    await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream<Uint8Array>), async function* (chunks) {
      for await (const chunk of chunks) {
        got += chunk.length
        if (got > MAX_DOWNLOAD) throw new Error(FAILED)
        hash.update(chunk)
        if (size) {
          const pct = Math.min(99, Math.floor(got * 100 / size))
          if (pct !== shown) progress(shown = pct)
        }
        yield chunk
      }
    }, fs.createWriteStream(part, { flags: 'wx', mode: 0o700 }), { signal: deadline })
    if (!got || hash.digest('hex') !== sum.toLowerCase()) throw new Error('The download did not match xAI’s checksum. Nothing was installed. Please try again.')
    deadline.throwIfAborted()
    await fs.promises.rename(part, file)
    progress(100)
    return file
  } catch (e) {
    signal.throwIfAborted()
    if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new Error('Free some disk space and try again. Grok Build needs about 400 MB.')
    if (e instanceof Error && /^(xAI did not|The download did not)/.test(e.message)) throw e
    throw new Error(FAILED)
  } finally {
    await fs.promises.unlink(part).catch(() => {})
  }
}

/** What the sign-in command says on the way: the page to open and the code to confirm there. Nothing else it prints is kept. */
export function readGrokCode(text: string): { url?: string; code?: string } {
  const plain = text.replace(/\u001b\[[0-9;]*m/g, '')
  const url = /https:\/\/[^\s"'<>]+/.exec(plain)?.[0]
  const code = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(plain.replace(/https:\/\/\S+/g, ''))?.[1]
  return { ...(url && /^https:\/\/(?:[\w-]+\.)*(?:x\.ai|grok\.com)\//.test(url) ? { url } : {}), ...(code ? { code } : {}) }
}

/** xAI's documented sign-in with a code. It opens the browser and ends when the sign-in is over. */
export function grokLogin(exe: string, configDir: string | null, cwd: string, signal: AbortSignal, onCode: (said: { url?: string; code?: string }) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancelled = (): Error => new Error('Grok sign-in was cancelled or timed out. Try again.')
    if (signal.aborted) return reject(cancelled())
    const child = spawn(exe, ['--no-auto-update', 'login', '--device-auth'], { cwd, env: grokEnv(configDir), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const stop = (): void => { child.kill() }
    signal.addEventListener('abort', stop, { once: true })
    let said = '', told = ''
    const read = (d: Buffer): void => {
      said = (said + d.toString()).slice(-4000)
      const now = readGrokCode(said)
      const key = JSON.stringify(now)
      if (key !== told && (now.url || now.code)) onCode(now)
      told = key
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.once('error', () => {
      signal.removeEventListener('abort', stop)
      reject(signal.aborted ? cancelled() : new Error('Grok Build could not start its sign-in. Check your installation and try again.'))
    })
    child.once('close', () => {
      signal.removeEventListener('abort', stop)
      // How it ended says nothing certain: the caller asks the program itself afterwards.
      if (signal.aborted) reject(cancelled())
      else resolve()
    })
  })
}

export function grokLogout(exe: string, configDir: string | null, cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(exe, ['--no-auto-update', 'logout'], { cwd, env: grokEnv(configDir), windowsHide: true, timeout: 20000 }, (error) =>
      error ? reject(new Error('Grok Build could not sign out. Check its sign-in and try again.')) : resolve())
  })
}
