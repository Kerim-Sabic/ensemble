import { createHash, randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { cleanEnv } from '../util'
import { exeName, here, macToolDirs, pathDirs, type Plat } from '../platform'

// The public manifest used by Google's Windows installer. Never run a downloaded
// setup script or change the user's PATH. Only the sign-in button fetches a copy.
const MANIFEST = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/'
const MAX_DOWNLOAD = 512 * 1024 * 1024

export const canDownloadGemini = (p = here()): boolean => p.platform === 'win32' && (p.arch === 'x64' || p.arch === 'arm64')
export const geminiDir = (data: string): string => path.join(data, 'providers', 'google')

export function findGemini(data: string, p: Plat = here()): string | null {
  const win = p.platform === 'win32'
  const paths = win ? path.win32 : path.posix
  const exe = exeName('agy', p.platform)
  const dirs = [
    paths.join(data, 'providers', 'google'),
    ...(win ? [paths.join(p.env.LOCALAPPDATA || paths.join(p.home, 'AppData', 'Local'), 'agy', 'bin')] : []),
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

/** Use the CLI's own Google sign-in, never an API key or Cloud project inherited
 * from the terminal that started Ensemble. Match keys case-insensitively on Windows. */
export function geminiEnv(): Record<string, string> {
  const env = cleanEnv()
  for (const k of Object.keys(env)) {
    if (/^(?:GEMINI_|GOOGLE_|GCLOUD_|CLOUDSDK_|AGY_|ANTIGRAVITY_|VERTEX_|ANTHROPIC_|OPENAI_|CODEX_|CLAUDE_CONFIG_DIR$)/i.test(k)) delete env[k]
  }
  return env
}

/** An empty directory for account operations. Don't load a project's settings or hooks. */
export function geminiCheckDir(data: string): string {
  const cwd = path.join(geminiDir(data), 'check')
  fs.mkdirSync(cwd, { recursive: true })
  return cwd
}

export async function downloadGemini(data: string, signal: AbortSignal, progress: (pct?: number) => void, p = here(), request = fetch): Promise<string> {
  if (!canDownloadGemini(p)) throw new Error('Install Google Antigravity CLI, then try signing in again.')
  const arm = p.arch === 'arm64'
  const platform = arm ? 'windows_arm64' : 'windows_amd64'
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(10 * 60 * 1000)])
  const dir = geminiDir(data)
  const file = path.join(dir, 'agy.exe')
  const part = path.join(dir, randomUUID() + '.part')
  const failed = 'Could not download Google Antigravity CLI. Check your connection and try again.'
  try {
    progress()
    const meta = await request(MANIFEST + platform + '.json', { redirect: 'error', signal: AbortSignal.any([deadline, AbortSignal.timeout(20000)]) })
    if (!meta.ok) throw new Error(failed)
    const { url, sha512 } = await meta.json() as { url: string; sha512: string }
    const allowed = /^https:\/\/storage\.googleapis\.com\/antigravity-public\/antigravity-cli\/[\d.]+-\d+\/windows-(x64|arm)\/cli_windows_(x64|arm64)\.exe$/.exec(url)
    if (!allowed || allowed[1] !== (arm ? 'arm' : 'x64') || allowed[2] !== p.arch || !/^[a-f0-9]{128}$/i.test(sha512)) {
      throw new Error('Google did not return a valid Windows download for this computer. Please try again later.')
    }
    const res = await request(url, { redirect: 'error', signal: deadline })
    const size = Number(res.headers.get('content-length')) || 0
    if (!res.ok || !res.body || size > MAX_DOWNLOAD) throw new Error(failed)
    await fs.promises.mkdir(dir, { recursive: true })
    const hash = createHash('sha512')
    let got = 0, shown = -1
    await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream<Uint8Array>), async function* (chunks) {
      for await (const chunk of chunks) {
        got += chunk.length
        if (got > MAX_DOWNLOAD) throw new Error(failed)
        hash.update(chunk)
        if (size) {
          const pct = Math.min(99, Math.floor(got * 100 / size))
          if (pct !== shown) progress(shown = pct)
        }
        yield chunk
      }
    }, fs.createWriteStream(part, { flags: 'wx', mode: 0o700 }), { signal: deadline })
    if (!got || (size && size !== got) || hash.digest('hex') !== sha512.toLowerCase()) {
      throw new Error('The download did not match Google’s checksum. Nothing was installed. Please try again.')
    }
    deadline.throwIfAborted()
    try {
      await fs.promises.rename(part, file)
    } catch (e) {
      if (!['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code || '')) throw e
      // On Windows, the old process can briefly hold the executable after EOF.
      await new Promise(resolve => setTimeout(resolve, 1700))
      deadline.throwIfAborted()
      await fs.promises.rename(part, file)
    }
    progress(100)
    return file
  } catch (e) {
    signal.throwIfAborted()
    if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new Error('Free some disk space and try again. Google Antigravity CLI needs about 300 MB.')
    if (e instanceof Error && /^(Google did not|The download did not)/.test(e.message)) throw e
    throw new Error(failed)
  } finally {
    await fs.promises.unlink(part).catch(() => {})
  }
}

/** Google's CLI stores the credentials. We use the exit status, never a token file. */
export function googleAccount(exe: string, cwd: string, action: 'status' | 'logout', signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const args = action === 'status' ? ['login', '--status'] : ['logout']
    execFile(exe, args, { cwd, env: geminiEnv(), windowsHide: true, timeout: 20000, signal }, (error, stdout, stderr) => {
      if (!error) {
        if (action === 'status' && /(?:api[ _-]?key|application default credentials|agent platform|vertex ai)/i.test(stdout + stderr)) {
          reject(new Error('Antigravity CLI is using another sign-in method. Sign in with Google in the CLI and try again.'))
        } else resolve(action === 'status')
      } else if (action === 'status' && error.code === 1) {
        // Google documents the exit status only: 0 when signed in, 1 otherwise. What it
        // prints is not part of that promise, so the words are never read here.
        resolve(false)
      } else reject(new Error(action === 'logout' ? 'Antigravity CLI could not sign out. Check its sign-in and try again.' : 'Could not check Google sign-in. Update Google Antigravity CLI and try again.'))
    })
  })
}

/** Google's documented sign-in command. `agy login` opens the browser and ends when
 * the sign-in is over. Nothing it prints is read or shown, and cancelling ends it.
 * How it ended says nothing certain: ask `login --status` afterwards. */
export function googleLogin(exe: string, cwd: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancelled = (): Error => new Error('Google sign-in was cancelled or timed out. Try again.')
    if (signal.aborted) return reject(cancelled())
    const child = spawn(exe, ['login'], { cwd, env: geminiEnv(), windowsHide: true, stdio: 'ignore' })
    const stop = (): void => { child.kill() }
    signal.addEventListener('abort', stop, { once: true })
    child.once('error', () => {
      signal.removeEventListener('abort', stop)
      reject(signal.aborted ? cancelled() : new Error('Antigravity CLI could not open Google sign-in. Check your installation and try again.'))
    })
    child.once('close', () => {
      signal.removeEventListener('abort', stop)
      if (signal.aborted) reject(cancelled())
      else resolve()
    })
  })
}
