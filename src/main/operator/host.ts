// Where the engine process runs.
//
//  - 'utility-process': an Electron utility process (what Ensemble does for real). It runs on
//    the Node that ships inside Electron, so no separate Node install exists.
//  - 'child-process': Electron's own binary started as plain Node (ELECTRON_RUN_AS_NODE).
//    Same Node, same entry file. Ensemble's checks use this because they run outside the app.
import { fork } from 'node:child_process'

export interface EngineHost {
  readonly kind: 'utility-process' | 'child-process'
  readonly pid?: number
  postMessage(message: unknown): void
  /** Hard stop (TerminateProcess on Windows). */
  kill(): void
  onMessage(listener: (message: unknown) => void): void
  onExit(listener: (code: number | null) => void): void
  onOutput(listener: (stream: 'stdout' | 'stderr', text: string) => void): void
}

export interface HostOptions {
  entry: string
  cwd: string
  env: Record<string, string>
  /** 'auto' picks a utility process inside Electron's main process, a child process elsewhere. */
  mode?: 'auto' | 'utility-process' | 'child-process'
  /** Path of Electron's binary, for the child-process host. */
  electronBinary?: string
  serviceName?: string
}

interface ElectronUtility {
  fork(entry: string, args: string[], options: Record<string, unknown>): {
    pid?: number
    postMessage(message: unknown): void
    kill(): boolean
    on(event: string, listener: (...args: any[]) => void): void
    stdout?: NodeJS.ReadableStream | null
    stderr?: NodeJS.ReadableStream | null
  }
}

async function electronUtility(): Promise<ElectronUtility | undefined> {
  if (!process.versions.electron) return undefined
  const electron = (await import('electron')) as unknown as { utilityProcess?: ElectronUtility; default?: { utilityProcess?: ElectronUtility } }
  return electron.utilityProcess ?? electron.default?.utilityProcess
}

export async function startHost(options: HostOptions): Promise<EngineHost> {
  const utility = options.mode === 'child-process' ? undefined : await electronUtility()
  if (options.mode === 'utility-process' && !utility) throw new Error('A utility process needs Electron’s main process.')
  const output: Array<(stream: 'stdout' | 'stderr', text: string) => void> = []
  const emit = (stream: 'stdout' | 'stderr', chunk: Buffer | string) => {
    const text = chunk.toString()
    for (const listener of output) listener(stream, text)
  }

  if (utility) {
    const child = utility.fork(options.entry, [], { cwd: options.cwd, env: options.env, stdio: 'pipe', serviceName: options.serviceName ?? 'Operator engine' })
    child.stdout?.on('data', (chunk) => emit('stdout', chunk))
    child.stderr?.on('data', (chunk) => emit('stderr', chunk))
    // The process id exists only once the process has spawned.
    if (child.pid === undefined) await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 10_000)
      child.on('spawn', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    return {
      kind: 'utility-process',
      get pid() {
        return child.pid
      },
      postMessage: (message) => child.postMessage(message),
      kill: () => void child.kill(),
      onMessage: (listener) => child.on('message', listener),
      onExit: (listener) => child.on('exit', (code: number | null) => listener(code)),
      onOutput: (listener) => void output.push(listener),
    }
  }

  const binary = options.electronBinary
  if (!binary) throw new Error('No Electron binary to run the engine with.')
  const child = fork(options.entry, [], {
    cwd: options.cwd,
    execPath: binary,
    env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  })
  child.stdout?.on('data', (chunk) => emit('stdout', chunk))
  child.stderr?.on('data', (chunk) => emit('stderr', chunk))
  return {
    kind: 'child-process',
    get pid() {
      return child.pid
    },
    postMessage: (message) => {
      if (child.connected) child.send(message as never)
    },
    kill: () => void child.kill(),
    onMessage: (listener) => child.on('message', listener),
    onExit: (listener) => child.on('exit', (code) => listener(code)),
    onOutput: (listener) => void output.push(listener),
  }
}
