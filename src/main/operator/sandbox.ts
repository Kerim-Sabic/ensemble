// The Operator's own computer: a private WSL 2 guest with a Docker of its own, running the
// Operator's workspace container and its Chromium container. Adapted from the upstream engine's
// desktop/runtime/windows.mjs and index.mjs (finishRuntime), Apache-2.0, with one difference
// that matters: upstream downloads a ready-made guest image from its own release server. Ensemble
// hosts no such image, so the computer is built on this PC: a small official Ubuntu base (30 MB),
// Docker's static build and its build plugin (each pinned by SHA-256), then the two images are
// built inside the guest from the engine's own Dockerfiles.
//
// Rules this file keeps:
//  - It only ever touches the WSL system whose name it made itself (ensemble-operator-<12 hex>).
//    It never runs `wsl --shutdown`, and never names another system (Ubuntu, docker-desktop).
//  - The guest sees nothing of Windows (no drives, no Windows programs), and its containers reach
//    the internet only: not this PC, not the home network (sandbox-guest.ts GUEST_FIREWALL).
//  - A setup that is cancelled leaves nothing half-made. One that fails keeps what was done, and
//    Try again carries on from there.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { COMPUTER_ERRORS, OPERATOR_COMPUTER_NEEDED_BYTES, STEP_WORDS, gb, type OperatorComputerErrorCode, type OperatorComputerStatus, type OperatorComputerStep } from '../../shared/operator-computer'
import { BROWSER_PROBE, GUEST_DOWNLOADS, GUEST_FIREWALL, GUEST_PATHS, GUEST_PROGRAM, GUEST_PROVISION, IMAGE_CONTEXT, containerArgs } from './sandbox-guest'

// The Operator's computer exists on Windows only (WSL 2). Its own locations (the install folder, wsl.exe, the
// disk, the downloads) are Windows paths whatever system this code is read or checked on, so they are
// joined and compared by Windows rules. Plain `path` is used only where this machine's files are walked.
const win = path.win32

export interface OperatorSandbox {
  /** True once the guest and both containers are up. */
  ready(): boolean
  /** The environment the engine needs once ready (PATH, NOD_WSL_DISTRIBUTION, DOCKER_CONFIG, ...). */
  environment(): Record<string, string>
  /** What the engine needs from its first moment, ready or not: the names of its two containers. */
  launchEnvironment?(): Record<string, string>
  /** Where the guest's disk lives. D: when it exists (C: is often the fuller drive), otherwise the Operator's data folder. */
  installRoot(dataDir: string): string
  /** Sets the computer up if it is not, and starts it. One at a time; a second call joins the first. */
  ensure?(progress?: (message: string) => void, signal?: AbortSignal): Promise<void>
  status?(): OperatorComputerStatus
  onStatus?(listener: (status: OperatorComputerStatus) => void): () => void
  /** Looks at this PC again (is it there, how much space is free). */
  refresh?(): Promise<OperatorComputerStatus>
  /** Stops a setup under way. */
  cancel?(): void
  /** Stops the containers and the guest. Nothing is deleted. */
  stop?(): Promise<void>
  /** Takes the guest, its disk and its downloads off this PC. */
  remove?(): Promise<void>
}

export function defaultInstallRoot(dataDir: string, driveExists: (letter: string) => boolean): string {
  return driveExists('D') ? 'D:/Ensemble/operator-computer' : win.join(dataDir, 'computer')
}

function safeExists(target: string): boolean {
  try {
    return fs.existsSync(target)
  } catch {
    return false
  }
}

const realInstallRoot = (dataDir: string): string => defaultInstallRoot(dataDir, (letter) => (process.platform === 'win32' ? safeExists(`${letter}:/`) : false))

export const noSandbox: OperatorSandbox = {
  ready: () => false,
  environment: () => ({}),
  installRoot: realInstallRoot,
}

// ───────────── names ─────────────

export const GUEST_NAME = /^ensemble-operator-[a-f0-9]{12}$/

/** The guest's name: one per install folder, so a second profile on this PC shares the computer instead of making another. */
export function guestName(installRoot: string): string {
  return `ensemble-operator-${createHash('sha256').update(win.resolve(installRoot).toLowerCase()).digest('hex').slice(0, 12)}`
}

/** The engine's two containers. The engine accepts only names of this shape (its own wire names, kept). */
export function containerNames(identity: string): { workspace: string; browser: string } {
  return { workspace: `nod-workspace-${identity}`, browser: `nod-browser-${identity}` }
}

// ───────────── the build context ─────────────

/** A tar archive (ustar) of `entries` under `root`, files only, in name order: what `docker build -` reads. */
export function tarOf(root: string, entries: string[]): Buffer {
  const files: string[] = []
  const walk = (rel: string): void => {
    const full = path.join(root, rel)
    const st = fs.statSync(full)
    if (st.isDirectory()) for (const name of fs.readdirSync(full).sort()) walk(`${rel}/${name}`)
    else if (st.isFile()) files.push(rel)
  }
  for (const e of entries) if (fs.existsSync(path.join(root, e))) walk(e)
  const blocks: Buffer[] = []
  for (const rel of files) {
    const data = fs.readFileSync(path.join(root, rel))
    let name = rel
    let prefix = ''
    if (Buffer.byteLength(name) > 100) {
      const cut = name.lastIndexOf('/', 155)
      prefix = name.slice(0, cut)
      name = name.slice(cut + 1)
      if (cut < 0 || Buffer.byteLength(name) > 100 || Buffer.byteLength(prefix) > 155) throw new Error(`A file name is too long for the build: ${rel}`)
    }
    const h = Buffer.alloc(512)
    h.write(name, 0, 100)
    h.write(/\.(sh|py)$/.test(rel) ? '0000755\0' : '0000644\0', 100)
    h.write('0000000\0', 108)
    h.write('0000000\0', 116)
    h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124)
    h.write('00000000000\0', 136)
    h.write('        ', 148)
    h.write('0', 156)
    h.write('ustar\0', 257)
    h.write('00', 263)
    h.write(prefix, 345, 155)
    let sum = 0
    for (const b of h) sum += b
    h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

// ───────────── this PC, behind an interface the checks can fake ─────────────

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
}

export interface RunOptions {
  /** Written to the program's input: text, bytes, or the contents of a file. */
  input?: string | Buffer | { file: string }
  signal?: AbortSignal
  timeoutMs?: number
  onLine?(line: string): void
}

export interface SandboxHost {
  platform: string
  arch: string
  /** The Windows folder (C:\Windows). */
  systemRoot: string
  /** Runs a program to its end. A non-zero exit is an answer, not an exception. */
  run(file: string, args: string[], options?: RunOptions): Promise<RunResult>
  /** Starts a program that is kept running (what keeps the guest awake). `onExit` is told when it ends without being stopped. */
  hold(file: string, args: string[], onExit?: () => void): { stop(): void }
  /** Fetches a file, carrying on from a part already there, and checks its size and SHA-256. */
  download(item: { url: string; bytes: number; sha256: string }, target: string, options: { signal?: AbortSignal; onProgress?(fraction: number): void }): Promise<void>
  /** Free bytes on the drive a folder is (or will be) on; null when it cannot be read. */
  freeBytes(dir: string): Promise<number | null>
  exists(p: string): boolean
  size(p: string): number
  mkdir(p: string): void
  /** Deletes one file. Never a folder: the sandbox deletes only files it names. */
  removeFile(p: string): void
  /** Removes a folder if it is empty; leaves it otherwise. */
  removeEmptyDir(p: string): void
  /** This process, and whether another one is still running (for the in-use mark). */
  pid: number
  alive(pid: number): boolean
  read(p: string): string | null
  write(p: string, text: string): void
  /** The build context of one image: a tar of these entries of the engine's folder. */
  context(vendorRoot: string, entries: string[]): Buffer
}

function windowsEnvironment(systemRoot: string): Record<string, string> {
  const env: Record<string, string> = { SYSTEMROOT: systemRoot, PATH: path.join(systemRoot, 'System32'), WSL_UTF8: '1' }
  for (const key of ['USERPROFILE', 'LOCALAPPDATA', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key] as string
  return env
}

export function realHost(): SandboxHost {
  const systemRoot = process.env.SYSTEMROOT || process.env.SystemRoot || 'C:\\Windows'
  const env = windowsEnvironment(systemRoot)
  return {
    platform: process.platform,
    arch: process.arch,
    systemRoot,
    run(file, args, options = {}) {
      return new Promise((resolve) => {
        if (options.signal?.aborted) return resolve({ code: null, stdout: '', stderr: 'stopped' })
        const child = spawn(file, args, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        let stdout = ''
        let stderr = ''
        let pending = ''
        const lines = (text: string): void => {
          if (!options.onLine) return
          pending += text
          const parts = pending.split(/\r?\n|\r/)
          pending = parts.pop() || ''
          for (const l of parts) if (l.trim()) options.onLine(l)
        }
        child.stdout.on('data', (b: Buffer) => {
          const t = b.toString('utf8')
          stdout = (stdout + t).slice(-200_000)
          lines(t)
        })
        child.stderr.on('data', (b: Buffer) => {
          const t = b.toString('utf8')
          stderr = (stderr + t).slice(-200_000)
          lines(t)
        })
        const timer = options.timeoutMs ? setTimeout(() => child.kill(), options.timeoutMs) : null
        const abort = (): void => void child.kill()
        options.signal?.addEventListener('abort', abort, { once: true })
        let settled = false
        const done = (code: number | null, extra = ''): void => {
          if (settled) return
          settled = true
          if (timer) clearTimeout(timer)
          options.signal?.removeEventListener('abort', abort)
          resolve({ code, stdout, stderr: stderr + extra })
        }
        child.on('error', (e) => done(null, e.message))
        child.on('close', (code) => done(code))
        // wsl.exe may hand its pipes to a helper that outlives it: once it has exited, the answer is not waited for long.
        child.on('exit', (code) => setTimeout(() => done(code), 3000).unref())
        child.stdin.on('error', () => {})
        const input = options.input
        if (input && typeof input === 'object' && !Buffer.isBuffer(input)) fs.createReadStream(input.file).on('error', () => child.stdin.end()).pipe(child.stdin)
        else child.stdin.end(input ?? '')
      })
    },
    hold(file, args, onExit) {
      const child = spawn(file, args, { env, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
      let stopped = false
      child.on('error', () => {})
      child.on('exit', () => !stopped && onExit?.())
      child.stdin?.on('error', () => {})
      child.unref()
      return {
        stop() {
          stopped = true
          child.stdin?.end()
          child.kill()
        },
      }
    },
    async download(item, target, options) {
      const hashOf = async (file: string): Promise<string> => {
        const hash = createHash('sha256')
        for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer)
        return hash.digest('hex')
      }
      if (fs.existsSync(target) && fs.statSync(target).size === item.bytes && (await hashOf(target)) === item.sha256) return void options.onProgress?.(1)
      const part = `${target}.part`
      let have = fs.existsSync(part) ? fs.statSync(part).size : 0
      if (have >= item.bytes) {
        fs.rmSync(part, { force: true })
        have = 0
      }
      const response = await fetch(item.url, { headers: have ? { range: `bytes=${have}-` } : {}, signal: options.signal, redirect: 'follow' })
      if (!response.ok || !response.body) throw new Error(`the server answered ${response.status}`)
      if (have && response.status !== 206) have = 0
      const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' })
      // A write that fails (the drive is gone, the file is locked) ends the download with its reason instead of waiting for ever.
      let broken: Error | null = null
      let wake: (() => void) | null = null
      out.on('error', (e) => {
        broken = e
        wake?.()
      })
      out.on('drain', () => wake?.())
      let got = have
      try {
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          if (broken) throw broken
          got += chunk.length
          if (got > item.bytes) throw new Error('it is larger than expected')
          if (!out.write(chunk)) await new Promise<void>((r) => (wake = r))
          wake = null
          if (broken) throw broken
          options.onProgress?.(got / item.bytes)
        }
      } finally {
        await new Promise<void>((r) => (broken ? r() : out.end(() => r())))
        out.destroy()
      }
      if (broken) throw broken
      if (got !== item.bytes || (await hashOf(part)) !== item.sha256) {
        fs.rmSync(part, { force: true })
        throw new Error('it failed its integrity check')
      }
      fs.renameSync(part, target)
    },
    async freeBytes(dir) {
      try {
        let at = path.resolve(dir)
        while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at)
        const st = await fs.promises.statfs(at)
        return Number(st.bavail) * Number(st.bsize)
      } catch {
        return null
      }
    },
    exists: safeExists,
    size: (p) => {
      try {
        return fs.statSync(p).size
      } catch {
        return 0
      }
    },
    mkdir: (p) => void fs.mkdirSync(p, { recursive: true }),
    removeFile: (p) => {
      try {
        if (fs.statSync(p).isFile()) fs.rmSync(p, { force: true, maxRetries: 5, retryDelay: 400 })
      } catch {
        /* not there */
      }
    },
    removeEmptyDir: (p) => {
      try {
        fs.rmdirSync(p)
      } catch {
        /* not empty, or not there: left as it is */
      }
    },
    pid: process.pid,
    alive: (pid) => {
      try {
        process.kill(pid, 0)
        return true
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'EPERM'
      }
    },

    read: (p) => {
      try {
        return fs.readFileSync(p, 'utf8')
      } catch {
        return null
      }
    },
    write: (p, text) => {
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(`${p}.tmp`, text)
      fs.renameSync(`${p}.tmp`, p)
    },
    context: (vendorRoot, entries) => tarOf(vendorRoot, entries),
  }
}

// ───────────── the computer ─────────────

export interface OperatorSandboxOptions {
  /** The Operator's data folder (its docker settings and temp files go here). */
  dataDir: string
  /** Where the guest lives. Default: D:\Ensemble\operator-computer, or <dataDir>/computer without a D: drive. */
  installRoot?: string
  /** The folder holding the engine (vendor/operator): its Dockerfiles and source are what the images are built from. */
  vendorRoot(): string
  /** The folder holding the docker bridge (docker.exe, native/operator-docker.cs). */
  bridgeDir(): string
  host?: SandboxHost
  log?(line: string): void
}

interface SavedState {
  version: 1
  name: string
  /** The system is imported and set up (Docker installed, closed off from Windows). */
  provisioned?: boolean
  /** The whole setup finished once. */
  complete?: boolean
  /** The build context each image was built from. */
  images?: { workspace?: string; browser?: string }
}

class SandboxError extends Error {
  constructor(
    public code: OperatorComputerErrorCode,
    message: string,
  ) {
    super(message)
  }
}

/** How far through the whole setup each step starts and ends. */
const SPAN: Record<OperatorComputerStep, [number, number]> = {
  check: [0, 0.02],
  download: [0.02, 0.1],
  import: [0.1, 0.14],
  system: [0.14, 0.24],
  docker: [0.24, 0.27],
  workspace: [0.27, 0.74],
  browser: [0.74, 0.95],
  containers: [0.95, 1],
}

const lastLine = (r: RunResult): string =>
  `${r.stderr}\n${r.stdout}`
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .pop()
    ?.slice(0, 300) || `exit code ${r.code}`

/** The only folder names the computer may live in: everything this file deletes is inside that folder, by name. */
const ROOT_NAMES = new Set(['operator-computer', 'computer'])

export function createOperatorSandbox(options: OperatorSandboxOptions): Required<OperatorSandbox> {
  const host = options.host ?? realHost()
  const log = options.log ?? (() => {})
  const root = win.resolve(options.installRoot || realInstallRoot(options.dataDir))
  if (!ROOT_NAMES.has(win.basename(root).toLowerCase())) throw new Error(`The Operator’s computer needs a folder of its own named “operator-computer”, not ${root}.`)
  const name = guestName(root)
  const identity = name.slice(-12)
  const names = containerNames(identity)
  const wsl = win.join(host.systemRoot, 'System32', 'wsl.exe')
  const disk = win.join(root, 'disk')
  const vhdx = win.join(disk, 'ext4.vhdx')
  const downloads = win.join(root, 'downloads')
  const stateFile = win.join(root, 'state.json')
  const lockFile = win.join(root, 'in-use.json')
  const listeners = new Set<(s: OperatorComputerStatus) => void>()
  let holder: { stop(): void } | null = null
  let running: Promise<void> | null = null
  let removal: Promise<void> | null = null
  let abort: AbortController | null = null
  /** A stop (not a cancel) is ending the setup under way: keep what is built. */
  let pausing = false
  let status: OperatorComputerStatus = { phase: 'not-installed', installRoot: root.replaceAll('\\', '/'), name, neededBytes: OPERATOR_COMPUTER_NEEDED_BYTES, freeBytes: null, installed: false }

  const set = (next: Partial<OperatorComputerStatus>): void => {
    status = { ...status, ...next }
    if (next.phase && next.phase !== 'failed' && next.phase !== 'unsupported' && !('error' in next)) delete status.error
    if (next.phase && next.phase !== 'installing' && next.phase !== 'starting') {
      delete status.step
      delete status.progress
      if (!('message' in next)) delete status.message
    }
    for (const l of listeners) {
      try {
        l({ ...status })
      } catch {
        /* a listener must not break the computer */
      }
    }
  }

  const readState = (): SavedState | null => {
    try {
      const s = JSON.parse(host.read(stateFile) || 'null') as SavedState | null
      return s && s.version === 1 && s.name === name ? s : null
    } catch {
      return null
    }
  }
  const saveState = (s: SavedState): void => host.write(stateFile, JSON.stringify(s, null, 2))

  // One copy of Ensemble uses the computer at a time (the installed app and a development build share it).
  const lockPid = (): number | null => {
    try {
      const pid = (JSON.parse(host.read(lockFile) || 'null') as { pid?: unknown } | null)?.pid
      return typeof pid === 'number' ? pid : null
    } catch {
      return null
    }
  }
  const other = (): boolean => {
    const pid = lockPid()
    return pid !== null && pid !== host.pid && host.alive(pid)
  }
  const claim = (): void => host.write(lockFile, JSON.stringify({ pid: host.pid }))
  const release = (): void => {
    if (lockPid() === host.pid) host.removeFile(lockFile)
  }

  // What Ensemble put in the folder, by name. Nothing else in it is ever deleted.
  const downloadsThere = (): boolean => Object.values(GUEST_DOWNLOADS).some((d) => host.exists(win.join(downloads, d.name)) || host.exists(win.join(downloads, `${d.name}.part`)))
  const forgetDownloads = (): void => {
    for (const d of Object.values(GUEST_DOWNLOADS)) {
      host.removeFile(win.join(downloads, d.name))
      host.removeFile(win.join(downloads, `${d.name}.part`))
    }
    host.removeEmptyDir(downloads)
  }
  const forgetState = (): void => {
    host.removeFile(stateFile)
    host.removeFile(`${stateFile}.tmp`)
  }

  const supported = (): boolean => host.platform === 'win32' && host.arch === 'x64'

  /** wsl.exe, for this guest only. */
  const guestArgs = ['--distribution', name, '--user', 'root', '--exec']
  const guest = (command: string[], o: RunOptions = {}): Promise<RunResult> => host.run(wsl, [...guestArgs, ...command], o)
  const docker = (args: string[], o: RunOptions = {}): Promise<RunResult> => guest(['/usr/local/bin/docker', ...args], o)
  const must = async (what: string, r: Promise<RunResult>, signal?: AbortSignal): Promise<RunResult> => {
    const result = await r
    signal?.throwIfAborted()
    if (result.code !== 0) throw wslError(result) ?? new SandboxError('failed', `${what} did not work: ${lastLine(result)}`)
    return result
  }

  /** Older WSL prints UTF-16 whatever it is asked: the zero bytes between the letters are dropped. */
  const plain = (text: string): string => text.replace(/\0/g, '')

  /** Errors of WSL itself, in plain words. Null when the output is not one of them. */
  const wslError = (r: RunResult): SandboxError | null => {
    const text = plain(`${r.stderr}\n${r.stdout}`)
    if (/HCS_E_HYPERV_NOT_INSTALLED|0x80370102|0x80370114|virtual machine platform|virtuali[sz]ation/i.test(text)) return new SandboxError('virtualisation-off', COMPUTER_ERRORS.virtualisationOff)
    if (r.code === null && /ENOENT/.test(text)) return new SandboxError('wsl-missing', COMPUTER_ERRORS.wslMissing)
    if (/WSL_E_WSL_OPTIONAL_COMPONENT_REQUIRED|Windows Subsystem for Linux (?:is not|has not been) (?:installed|enabled)|optional component is not enabled/i.test(text))
      return new SandboxError('wsl-missing', COMPUTER_ERRORS.wslMissing)
    if (/ERROR_DISK_FULL|not enough space|0x80070070/i.test(text)) return new SandboxError('no-space', `The drive ran out of space while setting the computer up. Free some space on ${root.slice(0, 2)}, then try again.`)
    return null
  }

  const listed = async (extra: string[], signal?: AbortSignal): Promise<{ ok: boolean; names: string[]; result: RunResult }> => {
    const result = await host.run(wsl, ['--list', '--quiet', ...extra], { signal, timeoutMs: 30_000 })
    const names = plain(result.stdout)
      .split(/\r?\n/)
      .map((l) => l.trim())
    // "No installed distributions" is an answer too; any other failure is not knowing.
    const ok = result.code === 0 || /no installed distributions|no running distributions|WSL_E_DEFAULT_DISTRO_NOT_FOUND/i.test(plain(`${result.stdout}\n${result.stderr}`))
    return { ok, names, result }
  }
  /** Is the guest among this PC's WSL systems. Throws when Windows does not say: "not there" is never guessed. */
  const registered = async (signal?: AbortSignal): Promise<boolean> => {
    const l = await listed(['--all'], signal)
    signal?.throwIfAborted()
    if (l.names.includes(name)) return true
    if (!l.ok) throw wslError(l.result) ?? new SandboxError('failed', `Windows did not say which Linux systems are on this PC (${lastLine(l.result)}). Try again.`)
    return false
  }
  const awake = async (): Promise<boolean> => (await listed(['--running'])).names.includes(name)

  const refresh = async (): Promise<OperatorComputerStatus> => {
    if (running || removal) return { ...status }
    if (!supported()) {
      set({ phase: 'unsupported', error: { code: 'unsupported', message: COMPUTER_ERRORS.unsupported }, installed: false })
      return { ...status }
    }
    const saved = readState()
    // WSL is only asked when something of ours was ever started here: a PC that never set the computer up starts no program at all.
    // Not getting an answer counts as "it may be there", so nothing is offered that would write over it.
    const there = host.exists(vhdx) || (!!saved && (await registered().catch(() => true)))
    const freeBytes = await host.freeBytes(root)
    const diskBytes = there ? host.size(vhdx) || undefined : undefined
    const installed = there || downloadsThere()
    if (status.phase === 'ready' && there) {
      set({ installed, freeBytes, diskBytes })
      return { ...status }
    }
    const phase = there ? (saved?.complete ? 'stopped' : 'failed') : 'not-installed'
    // A reason a person was just given stays until they act on it.
    const kept = status.phase === 'failed' && phase !== 'stopped' ? status.error : undefined
    set({ phase: kept ? 'failed' : phase, installed, freeBytes, diskBytes, ...(kept ? { error: kept } : phase === 'failed' ? { error: { code: 'failed' as const, message: COMPUTER_ERRORS.interrupted } } : {}) })
    return { ...status }
  }

  /** Takes the guest away: only ever the one this file named. Throws if Windows keeps it. */
  const unregister = async (): Promise<void> => {
    if (!GUEST_NAME.test(name)) return
    holder?.stop()
    holder = null
    if (await registered()) {
      const r = await host.run(wsl, ['--unregister', name], { timeoutMs: 300_000 })
      if (r.code !== 0 && (await registered().catch(() => true))) throw new SandboxError('failed', `Windows could not remove the computer (${lastLine(r)}). Close what uses it, then remove it again.`)
    }
    host.removeFile(vhdx)
    host.removeEmptyDir(disk)
  }

  /** The guest ended without being asked to (WSL was shut down, or updated): the computer is no longer ready. */
  const lost = (): void => {
    if (!holder) return
    holder = null
    if (status.phase !== 'ready') return
    log('computer: it stopped on its own')
    release()
    set({ phase: 'stopped' })
  }

  async function setUp(progress: ((message: string) => void) | undefined, signal: AbortSignal): Promise<void> {
    let phase: 'installing' | 'starting' = 'installing'
    const at = (step: OperatorComputerStep, fraction = 0, message?: string): void => {
      const [a, b] = SPAN[step]
      const text = message || `${STEP_WORDS[step]}…`
      set({ phase, step, message: text, progress: phase === 'installing' ? Math.round((a + (b - a) * Math.min(1, Math.max(0, fraction))) * 1000) / 1000 : undefined })
      progress?.(text)
    }

    // 1. This PC.
    if (!supported()) throw new SandboxError('unsupported', COMPUTER_ERRORS.unsupported)
    if (!host.exists(wsl)) throw new SandboxError('wsl-missing', COMPUTER_ERRORS.wslMissing)
    const probe = await host.run(wsl, ['--status'], { signal, timeoutMs: 30_000 })
    signal.throwIfAborted()
    if (probe.code !== 0) throw wslError(probe) ?? new SandboxError('wsl-missing', COMPUTER_ERRORS.wslMissing)
    const bridge = win.join(options.bridgeDir(), 'docker.exe')
    if (!host.exists(bridge)) throw new SandboxError('bridge-missing', 'A part of this Ensemble build is missing (the Operator’s docker bridge). Reinstall Ensemble.')
    const vendor = options.vendorRoot()
    if (!host.exists(win.join(vendor, 'Dockerfile.workspace')) || !host.exists(win.join(vendor, 'Dockerfile.browser'))) throw new SandboxError('engine-files-missing', 'A part of this Ensemble build is missing (the Operator’s computer recipes). Reinstall Ensemble.')
    if (other()) throw new SandboxError('in-use', COMPUTER_ERRORS.inUse)
    const there = await registered(signal)
    let saved = readState()
    if (there && saved?.provisioned === undefined) {
      // A guest of this name that Ensemble has no notes on (they were lost, or it is not ours). One that carries the
      // Operator's own program is taken back as set up; anything else is left exactly as it is.
      const ours = await guest(['/bin/sh', '-c', `test -x ${GUEST_PATHS.docker} && test -f /etc/docker/daemon.json && test -f ${GUEST_PATHS.program}`], { signal, timeoutMs: 120_000 })
      signal.throwIfAborted()
      if (ours.code !== 0) throw new SandboxError('exists', COMPUTER_ERRORS.exists)
      saved = { version: 1, name, provisioned: true, complete: true }
      saveState(saved)
    }
    saved ??= { version: 1, name }
    // Begun anew only when nothing is there, or when a setup this file began was never finished. Never on a guess.
    const fresh = !there || saved.provisioned === false
    phase = saved.complete && there ? 'starting' : 'installing'
    at('check')
    claim()

    if (fresh) {
      // 2. Room, then the three downloads.
      const free = await host.freeBytes(root)
      set({ freeBytes: free })
      if (free !== null && free < OPERATOR_COMPUTER_NEEDED_BYTES) throw new SandboxError('no-space', COMPUTER_ERRORS.noSpace(root.slice(0, 2), free))
      // A leftover of an earlier try (imported, never finished) is taken away first.
      if (there) await unregister()
      host.mkdir(downloads)
      const items = [GUEST_DOWNLOADS.rootfs, GUEST_DOWNLOADS.docker, GUEST_DOWNLOADS.buildx]
      const total = items.reduce((n, i) => n + i.bytes, 0)
      let done = 0
      for (const item of items) {
        try {
          await host.download(item, win.join(downloads, item.name), { signal, onProgress: (f) => at('download', (done + f * item.bytes) / total, `Downloading the system… ${gb(done + f * item.bytes).replace(' GB', '')} of ${gb(total)}`) })
        } catch (e) {
          signal.throwIfAborted()
          throw new SandboxError('download', `A download did not finish (${item.name}: ${(e as Error).message}). Check the internet connection and try again; what was downloaded is kept.`)
        }
        done += item.bytes
      }

      // 3. The system itself.
      at('import')
      host.mkdir(disk)
      saved.provisioned = false
      saved.complete = false
      saved.images = {}
      saveState(saved)
      await must('Creating the computer', host.run(wsl, ['--import', name, disk, win.join(downloads, GUEST_DOWNLOADS.rootfs.name), '--version', '2'], { signal, timeoutMs: 1_200_000 }), signal)
      set({ installed: true })

      // 4. Docker and the guest's own program go in, then it is closed off from Windows.
      at('system', 0.05)
      await must('Copying Docker in', guest(['/bin/sh', '-c', 'cat > /tmp/docker.tgz'], { input: { file: win.join(downloads, GUEST_DOWNLOADS.docker.name) }, signal, timeoutMs: 600_000 }), signal)
      await must('Copying the build tool in', guest(['/bin/sh', '-c', 'cat > /tmp/docker-buildx'], { input: { file: win.join(downloads, GUEST_DOWNLOADS.buildx.name) }, signal, timeoutMs: 600_000 }), signal)
      await must('Copying the guest program in', guest(['/bin/sh', '-c', 'cat > /tmp/guest.py'], { input: GUEST_PROGRAM, signal, timeoutMs: 60_000 }), signal)
      let seen = 0
      await must(
        'Setting the system up',
        guest(['/bin/bash', '-s'], { input: GUEST_PROVISION, signal, timeoutMs: 1_800_000, onLine: () => at('system', Math.min(0.95, 0.05 + ++seen / 400)) }),
        signal,
      )
      // wsl.conf (no Windows drives, no Windows programs) takes effect when the guest next starts.
      await must('Restarting the computer', host.run(wsl, ['--terminate', name], { signal, timeoutMs: 90_000 }), signal)
      // The disk is not made sparse: WSL asks for --allow-unsafe because sparse disks have corrupted data, and it
      // refuses anyway while any other Linux system on the PC is running. Space freed inside is not given back to
      // the drive; Remove and set up again does that.
      signal.throwIfAborted()
      saved.provisioned = true
      saveState(saved)
    }

    // 5. Closed off, its firewall, then its Docker: the rules are there before any container can start.
    // (Closed off: no Windows drive is mounted, and no Windows program can be started from inside.)
    at('docker')
    const open = await guest(['/bin/sh', '-c', '! grep -q aname=drvfs /proc/mounts && ! command -v cmd.exe >/dev/null 2>&1'], { signal, timeoutMs: 120_000 })
    signal.throwIfAborted()
    if (open.code !== 0) {
      await host.run(wsl, ['--terminate', name], { timeoutMs: 90_000 })
      throw wslError(open) ?? new SandboxError('failed', COMPUTER_ERRORS.notClosedOff)
    }
    await must('Closing its network off', guest(['/bin/bash', '-s'], { input: GUEST_FIREWALL, signal, timeoutMs: 120_000 }), signal)
    const started = await guest(['/usr/bin/python3', GUEST_PATHS.program, 'start'], { input: JSON.stringify({ identity }), signal, timeoutMs: 900_000 })
    signal.throwIfAborted()
    if (started.code !== 0) {
      if (/another Operator/.test(started.stderr)) throw new SandboxError('identity', 'This computer was set up for another Operator. Remove it, then set it up again.')
      throw wslError(started) ?? new SandboxError('failed', `The computer’s Docker did not start: ${lastLine(started)}`)
    }
    holder ??= host.hold(wsl, [...guestArgs, '/bin/cat'], lost)

    // 6. The two images, built from the engine's own recipes. Each is kept until those recipes change.
    saved.images ??= {}
    const images = { workspace: '', browser: '' }
    for (const role of ['workspace', 'browser'] as const) {
      // Each image's own recipe and what both are built from; a change to one recipe rebuilds only that image.
      const context = host.context(
        vendor,
        IMAGE_CONTEXT.filter((entry) => !entry.startsWith('Dockerfile.') || entry === `Dockerfile.${role}`),
      )
      const image = (images[role] = `ensemble-operator/${role}:${createHash('sha256').update(context).digest('hex').slice(0, 16)}`)
      const have = await docker(['image', 'inspect', '--format', '{{.Id}}', image], { signal, timeoutMs: 60_000 })
      signal.throwIfAborted()
      if (have.code === 0 && have.stdout.trim()) continue
      phase = 'installing'
      at(role, 0, `${STEP_WORDS[role]}… this is the long part`)
      // A recipe has several stages that build side by side: progress counts the steps begun over all of them.
      let top = 0
      const stages = new Map<string, number>()
      const begun = new Set<string>()
      await must(
        STEP_WORDS[role],
        docker(['build', '--network', 'host', '--progress', 'plain', '--file', `Dockerfile.${role}`, '--tag', image, '-'], {
          input: context,
          signal,
          timeoutMs: 3 * 3_600_000,
          onLine: (line) => {
            const m = /^#\d+ \[([\w-]*)\s*(\d+)\/(\d+)\]/.exec(line)
            let total = 0
            if (m) {
              stages.set(m[1], Number(m[3]))
              begun.add(`${m[1]} ${m[2]}`)
              for (const n of stages.values()) total += n
              top = Math.max(top, begun.size / (total + 1))
            }
            // The log gets each step once and what went wrong, not every line of every download.
            if (/^#\d+ (?:\[|ERROR|DONE|CACHED)/.test(line) || /^(?:ERROR|ERR_|\S*Error)\b/.test(line.replace(/^#\d+ [\d.]+ +/, ''))) log(`build ${role}: ${line.slice(0, 200)}`)
            if (m) at(role, top, `${STEP_WORDS[role]}… step ${begun.size} of ${total}`)
          },
        }),
        signal,
      )
      saved.images[role] = image.split(':')[1]
      // `complete` stays as it was: a computer that was set up once is never taken for a half-made one while an image is rebuilt.
      saveState(saved)
    }
    await docker(['builder', 'prune', '--all', '--force'], { signal, timeoutMs: 600_000 })
    signal.throwIfAborted()

    // 7. Networks, the firewall around them once more (now that Docker's own rules exist), storage, and the two containers.
    at('containers', 0.1)
    for (const [role, subnet] of [
      ['workspace', '172.31.81.0/24'],
      ['browser', '172.31.82.0/24'],
    ] as const) {
      const net = `nod-${role}-${identity}`
      const seenNet = await docker(['network', 'inspect', net], { signal, timeoutMs: 60_000 })
      if (seenNet.code !== 0)
        await must('Creating its network', docker(['network', 'create', '--driver', 'bridge', '--subnet', subnet, '--opt', `com.docker.network.bridge.name=nod-${role}`, '--opt', 'com.docker.network.bridge.enable_icc=false', net], { signal, timeoutMs: 120_000 }), signal)
    }
    await must('Closing its network off', guest(['/bin/bash', '-s'], { input: GUEST_FIREWALL, signal, timeoutMs: 120_000 }), signal)
    for (const volume of [`nod-workspace-${identity}`, `nod-tools-${identity}`, `nod-browser-${identity}`]) await must('Creating its storage', docker(['volume', 'create', volume], { signal, timeoutMs: 60_000 }), signal)
    for (const role of ['workspace', 'browser'] as const) {
      const image = images[role]
      const container = names[role]
      const now = await docker(['container', 'inspect', '--format', '{{.Config.Image}} {{.State.Running}}', container], { signal, timeoutMs: 60_000 })
      signal.throwIfAborted()
      if (now.code === 0 && now.stdout.trim() === `${image} true`) continue
      if (now.code === 0 && now.stdout.trim() === `${image} false`) {
        await must(`Starting the ${role}`, docker(['start', container], { signal, timeoutMs: 120_000 }), signal)
        continue
      }
      if (now.code === 0) await docker(['rm', '--force', container], { signal, timeoutMs: 120_000 })
      const run = containerArgs(role, identity)
      await must(`Starting the ${role}`, docker(['run', '-d', '--name', container, '--label', 'app.ensemble.operator=true', ...run.args, image, ...run.command], { signal, timeoutMs: 300_000 }), signal)
    }
    at('containers', 0.6, 'Waiting for the browser…')
    let answered = false
    for (let i = 0; i < 240 && !answered; i++) {
      signal.throwIfAborted()
      for (const role of ['workspace', 'browser'] as const) {
        const up = await docker(['inspect', '--format', '{{.State.Running}}', names[role]], { signal, timeoutMs: 60_000 })
        if (up.stdout.trim() !== 'true' && i > 20) throw new SandboxError('failed', `The Operator’s ${role} stopped while starting. Try again.`)
      }
      answered = (await docker(['exec', names.browser, 'node', '-e', BROWSER_PROBE], { signal, timeoutMs: 30_000 })).code === 0
      if (!answered) await new Promise((r) => setTimeout(r, 500))
    }
    signal.throwIfAborted()
    if (!answered) throw new SandboxError('failed', 'The Operator’s browser did not answer. Try again.')
    // Images of an earlier recipe are no longer used by anything: their space comes back.
    const kept = new Set(Object.values(images))
    const all = await docker(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}'], { signal, timeoutMs: 60_000 })
    const old = all.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^ensemble-operator\/(?:workspace|browser):[a-f0-9]{16}$/.test(l) && !kept.has(l))
    if (old.length) await docker(['image', 'rm', ...old], { signal, timeoutMs: 300_000 })
    signal.throwIfAborted()
    saved.complete = true
    saveState(saved)
    host.mkdir(win.join(options.dataDir, 'computer-temp'))
    host.mkdir(win.join(options.dataDir, 'docker-config'))
    set({ phase: 'ready', installed: true, diskBytes: host.size(vhdx) || undefined, freeBytes: await host.freeBytes(root) })
    progress?.('The Operator’s computer is ready.')
  }

  const stopGuest = async (): Promise<void> => {
    holder?.stop()
    holder = null
    // A guest that is not running is left asleep, and one another copy of Ensemble is using is left to it.
    if (other()) return
    if (await awake()) {
      await docker(['stop', '--time', '20', names.workspace, names.browser], { timeoutMs: 90_000 })
      await host.run(wsl, ['--terminate', name], { timeoutMs: 90_000 })
    }
    release()
  }

  const ensure = (progress?: (message: string) => void, signal?: AbortSignal): Promise<void> => {
    if (removal) return Promise.reject(new Error(COMPUTER_ERRORS.removing))
    if (running) return running
    if (status.phase === 'ready') return Promise.resolve()
    const mine = new AbortController()
    abort = mine
    signal?.addEventListener('abort', () => mine.abort(), { once: true })
    const wasComplete = !!readState()?.complete
    set({ phase: wasComplete ? 'starting' : 'installing', step: 'check', message: `${STEP_WORDS.check}…`, progress: wasComplete ? undefined : 0 })
    running = setUp(progress, mine.signal)
      .catch(async (e: unknown) => {
        const cancelled = mine.signal.aborted
        log(`computer: ${cancelled ? (pausing ? 'interrupted' : 'cancelled') : `failed: ${(e as Error).message}`}`)
        const complete = !!readState()?.complete
        if (cancelled && (pausing || complete)) {
          // Ensemble is closing, the Operator was switched off, or the computer was already set up once:
          // what is there is kept and stopped, and the next start carries on.
          await stopGuest().catch(() => {})
          set({ phase: complete ? 'stopped' : 'failed', ...(complete ? {} : { error: { code: 'failed' as const, message: COMPUTER_ERRORS.interrupted } }) })
          throw new Error(pausing ? 'Setting up the Operator’s computer was interrupted.' : 'Setting up the Operator’s computer was cancelled.')
        }
        if (cancelled) {
          // A first setup that was cancelled is taken back whole, and that is checked: what Windows keeps is said, not hidden.
          const gone = await unregister().then(
            () => !host.exists(vhdx),
            () => false,
          )
          if (gone) {
            forgetState()
            release()
            set({ phase: 'not-installed', installed: downloadsThere(), diskBytes: undefined, freeBytes: await host.freeBytes(root) })
          } else set({ phase: 'failed', installed: true, error: { code: 'failed', message: COMPUTER_ERRORS.leftover } })
          throw new Error('Setting up the Operator’s computer was cancelled.')
        }
        const error = e instanceof SandboxError ? { code: e.code, message: e.message } : { code: 'failed' as const, message: `Setting the computer up failed: ${(e as Error).message}` }
        // Nothing of the guest is running under this copy of Ensemble: another copy is free to use it.
        if (!holder) release()
        set({ phase: error.code === 'unsupported' ? 'unsupported' : 'failed', error, installed: host.exists(vhdx) || downloadsThere() })

        throw new Error(error.message)
      })
      .finally(() => {
        running = null
        abort = null
      })
    return running
  }

  return {
    ready: () => status.phase === 'ready',
    environment: () => ({
      PATH: `${options.bridgeDir()};${win.join(host.systemRoot, 'System32')}`,
      NOD_WSL_DISTRIBUTION: name,
      TEMP: win.join(options.dataDir, 'computer-temp'),
      TMP: win.join(options.dataDir, 'computer-temp'),
      DOCKER_CONFIG: win.join(options.dataDir, 'docker-config'),
      DOCKER_HOST: '',
      DOCKER_CONTEXT: '',
    }),
    launchEnvironment: () => ({ WORKSPACE_CONTAINER: names.workspace, BROWSER_CONTAINER: names.browser }),
    installRoot: () => root,
    ensure,
    status: () => ({ ...status }),
    onStatus(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh,
    cancel: () => abort?.abort(),
    async stop() {
      if (removal) return void (await removal.catch(() => {}))
      if (running) {
        // A setup under way is ended, keeping what it built. One that finished in that very moment is stopped below.
        pausing = true
        abort?.abort()
        await running.catch(() => {})
        pausing = false
        if (status.phase !== 'ready') return
      }
      if (status.phase === 'not-installed' || status.phase === 'unsupported') return
      await stopGuest()
      if (status.phase === 'ready' || status.phase === 'starting') set({ phase: 'stopped' })
    },
    remove() {
      if (removal) return removal
      removal = (async () => {
        if (running) {
          abort?.abort()
          await running.catch(() => {})
        }
        if (other()) throw new Error(COMPUTER_ERRORS.inUse)
        set({ phase: 'removing' })
        try {
          await unregister()
          forgetState()
          forgetDownloads()
          host.removeFile(lockFile)
          host.removeEmptyDir(root)
          set({ phase: 'not-installed', installed: false, diskBytes: undefined, freeBytes: await host.freeBytes(root) })
        } catch (e) {
          set({ phase: 'failed', installed: true, error: { code: 'failed', message: e instanceof SandboxError ? e.message : `The computer could not be removed: ${(e as Error).message}. Close what uses it and try again.` } })
          throw e
        }
      })().finally(() => {
        removal = null
      })
      return removal
    },
  }
}
