// The Operator's own computer (phase 4): the sandbox against a fake PC that keeps a list of WSL
// systems, files and the guest's Docker, so every state is reached without WSL, a download or a
// build. Checked here: the states and their order, what the engine is handed, that a cancelled
// setup leaves nothing half-imported, that only the Operator's own guest is ever named in a call
// (never "Ubuntu", never "docker-desktop", never a shutdown of all of WSL), that Remove deletes
// only that guest, the plain errors, the demo stand-in through the service and the window's calls,
// and that nothing a person reads says "Nod" or "n8n".
//
// The real thing is `pnpm operator:computer setup | engine | tools` (scripts/operator-check-computer.ts).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { COMPUTER_ERRORS, OPERATOR_COMPUTER_NEEDED_BYTES, computerLine, type OperatorComputerStatus } from '../../src/shared/operator-computer'
import { OPERATOR_COMPUTER_NOTE, OPERATOR_METHODS, type OperatorHubEvent } from '../../src/shared/operator-ui'
import { OperatorApiError, type OperatorEngineStatus } from '../../src/shared/operator-api'
import type { OperatorEngine } from '../../src/main/operator/engine'
import { GUEST_NAME, containerNames, createOperatorSandbox, guestName, tarOf, type RunOptions, type RunResult, type SandboxHost } from '../../src/main/operator/sandbox'
import { GUEST_DOWNLOADS, GUEST_FIREWALL, GUEST_PROGRAM, GUEST_PROVISION } from '../../src/main/operator/sandbox-guest'
import { createDemoComputer } from '../../src/main/operator/demo-computer'
import { OperatorService } from '../../src/main/operator/service'
import { operatorHandlers } from '../../src/main/operator/ipc'
// @ts-expect-error plain .mjs next to the other operator scripts
import { FORBIDDEN_NAMES } from '../operator/check-strings.mjs'

const GB = 1024 ** 3
const ROOT = 'D:\\Ensemble\\operator-computer'
const DATA = 'C:\\Users\\someone\\AppData\\Roaming\\Ensemble\\operator'
const APP = 'X:\\app'
const WSL = 'C:\\Windows\\System32\\wsl.exe'
const norm = (p: string): string => p.replaceAll('\\', '/').toLowerCase()

/** A PC that is not there: its WSL systems, its files, and the Docker inside the Operator's guest. */
class FakePc implements SandboxHost {
  platform = 'win32'
  arch = 'x64'
  systemRoot = 'C:\\Windows'
  /** Other people's systems. Nothing may ever name them. */
  guests = new Set(['Ubuntu', 'docker-desktop'])
  files = new Map<string, string>()
  images = new Set<string>()
  containers = new Map<string, { image: string; running: boolean }>()
  networks = new Set<string>()
  volumes = new Set<string>()
  calls: string[][] = []
  inputs: string[] = []
  holds = 0
  released = 0
  free: number | null = 78 * GB
  recipe = { workspace: 'one', browser: 'one' }
  /** What `wsl --status` prints when it fails. */
  statusError = ''
  failBuild: 'workspace' | 'browser' | null = null
  failDownload = false
  /** Stay in this step until the setup is stopped. */
  hang: 'download' | 'import' | 'build' | null = null
  reached: (() => void) | null = null
  /** Guests that are running now. */
  up = new Set<string>()
  pid = 4242
  alivePids = new Set<number>()
  holderExit: (() => void) | null = null
  /** Windows does not answer which systems there are. */
  listFails = false
  /** Old WSL: the list comes back as UTF-16. */
  utf16 = false
  /** The guest of that name does not carry the Operator's program. */
  foreign = false
  openToWindows = false
  /** Windows refuses to unregister. */
  stuck = false
  /** While set, an unregister waits for it. */
  gate: Promise<void> | null = null

  constructor() {
    this.files.set(norm(WSL), '')
    this.files.set(norm(`${APP}\\operator-bin\\docker.exe`), '')
    this.files.set(norm(`${APP}\\operator\\Dockerfile.workspace`), '')
    this.files.set(norm(`${APP}\\operator\\Dockerfile.browser`), '')
  }

  private waitForStop(signal?: AbortSignal): Promise<void> {
    this.reached?.()
    return new Promise((resolve) => (signal?.aborted ? resolve() : signal?.addEventListener('abort', () => resolve(), { once: true })))
  }

  async run(file: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
    this.calls.push([file, ...args])
    if (typeof options.input === 'string') this.inputs.push(options.input)
    const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '' })
    const no = (stderr: string, code: number | null = 1): RunResult => ({ code, stdout: '', stderr })
    if (options.signal?.aborted) return no('stopped', null)
    if (norm(file) !== norm(WSL)) return no('not a program the sandbox may start')
    if (args[0] === '--status') return this.statusError ? no(this.statusError) : ok('Default Version: 2')
    if (args[0] === '--list') {
      if (args.includes('--running')) return ok([...this.up].join('\r\n'))
      if (this.listFails) return no('Wsl/Service/E_UNEXPECTED')
      const text = [...this.guests].join('\r\n')
      return ok(this.utf16 ? `${[...text].join('\0')}\0` : text)
    }
    if (args[0] === '--import') {
      // Half way: registered, its disk on the drive, the import still running.
      this.guests.add(args[1])
      this.files.set(norm(path.win32.join(args[2], 'ext4.vhdx')), 'x'.repeat(64))
      if (this.hang === 'import') {
        await this.waitForStop(options.signal)
        return no('stopped', null)
      }
      return ok()
    }
    if (args[0] === '--unregister') {
      if (this.gate) await this.gate
      if (this.stuck) return no('The process cannot access the file because it is being used by another process.')
      if (!this.guests.delete(args[1])) return no('There is no distribution with the supplied name.')
      this.up.delete(args[1])
      for (const key of [...this.files.keys()]) if (key.endsWith('/ext4.vhdx') && key.startsWith(norm(ROOT))) this.files.delete(key)
      this.images.clear()
      this.containers.clear()
      this.networks.clear()
      this.volumes.clear()
      return ok()
    }
    if (args[0] === '--terminate') {
      this.up.delete(args[1])
      return ok()
    }
    if (args[0] === '--manage') return ok()
    if (args[0] !== '--distribution') return no(`unexpected wsl call: ${args.join(' ')}`)
    if (!this.guests.has(args[1])) return no('There is no distribution with the supplied name.')
    this.up.add(args[1])
    const command = args.slice(5)
    if (command[0] !== '/usr/local/bin/docker') {
      const script = command.join(' ')
      if (this.foreign && script.includes('test -x')) return no('')
      if (this.openToWindows && script.includes('aname=drvfs')) return no('')
      return ok()
    }
    const d = command.slice(1)
    const last = d[d.length - 1]
    if (d[0] === 'image' && d[1] === 'inspect') return this.images.has(last) ? ok('sha256:1') : no('No such image')
    if (d[0] === 'image' && d[1] === 'ls') return ok([...this.images].join('\n'))
    if (d[0] === 'image' && d[1] === 'rm') {
      for (const image of d.slice(2)) this.images.delete(image)
      return ok()
    }
    if (d[0] === 'build') {
      const role = d[d.indexOf('--file') + 1].replace('Dockerfile.', '') as 'workspace' | 'browser'
      for (const line of [`#4 [stage-1 1/3] FROM docker.io/library/debian`, '#4 0.12 downloading a layer', `#5 [stage-1 2/3] RUN apt-get install ${role}`, '#6 [stage-1 3/3] COPY . .']) options.onLine?.(line)
      if (this.hang === 'build') {
        await this.waitForStop(options.signal)
        return no('stopped', null)
      }
      if (this.failBuild === role) return no('ERROR: failed to build: the mirror did not answer')
      this.images.add(d[d.indexOf('--tag') + 1])
      return ok()
    }
    if (d[0] === 'network' && d[1] === 'inspect') return this.networks.has(last) ? ok() : no('No such network')
    if (d[0] === 'network' && d[1] === 'create') {
      this.networks.add(last)
      return ok()
    }
    if (d[0] === 'volume') {
      this.volumes.add(last)
      return ok()
    }
    if (d[0] === 'container' && d[1] === 'inspect') {
      const c = this.containers.get(last)
      return c ? ok(`${c.image} ${c.running}`) : no('No such container')
    }
    if (d[0] === 'inspect') return ok(String(!!this.containers.get(last)?.running))
    if (d[0] === 'run') {
      const image = d.find((a) => a.startsWith('ensemble-operator/')) || ''
      this.containers.set(d[d.indexOf('--name') + 1], { image, running: true })
      return ok()
    }
    if (d[0] === 'start') {
      this.containers.get(last)!.running = true
      return ok()
    }
    if (d[0] === 'stop') {
      for (const c of this.containers.values()) c.running = false
      return ok()
    }
    if (d[0] === 'rm') this.containers.delete(last)
    return ok()

  }
  hold(_file: string, _args: string[], onExit?: () => void): { stop(): void } {
    this.holds++
    this.holderExit = onExit ?? null
    return { stop: () => void this.released++ }
  }
  async download(item: { bytes: number }, target: string, options: { signal?: AbortSignal; onProgress?(fraction: number): void }): Promise<void> {
    if (this.files.has(norm(target))) return void options.onProgress?.(1)
    options.onProgress?.(0.5)
    if (this.hang === 'download') {
      this.files.set(norm(`${target}.part`), 'half')
      await this.waitForStop(options.signal)
      throw new Error('stopped')
    }
    if (this.failDownload) throw new Error('the connection was lost')
    this.files.set(norm(target), 'x'.repeat(8))
    options.onProgress?.(1)
  }
  freeBytes = async (): Promise<number | null> => this.free
  exists(p: string): boolean {
    const key = norm(p)
    return this.files.has(key) || [...this.files.keys()].some((k) => k.startsWith(`${key}/`))
  }
  size = (p: string): number => this.files.get(norm(p))?.length ?? 0
  mkdir(): void {}
  removeFile(p: string): void {
    this.files.delete(norm(p))
  }
  removeEmptyDir(): void {}
  alive = (pid: number): boolean => this.alivePids.has(pid)
  read = (p: string): string | null => this.files.get(norm(p)) ?? null
  write(p: string, text: string): void {
    this.files.set(norm(p), text)
  }
  context(_vendor: string, entries: string[]): Buffer {
    const role = entries.includes('Dockerfile.workspace') ? 'workspace' : 'browser'
    return Buffer.from(JSON.stringify([entries, this.recipe[role]]))
  }

  /** Every call that names a WSL system, with the name it gave. */
  named(): string[] {
    const out: string[] = []
    for (const call of this.calls) for (const flag of ['--distribution', '--unregister', '--terminate', '--import', '--manage']) if (call.includes(flag)) out.push(call[call.indexOf(flag) + 1])
    return out
  }
  did(...words: string[]): number {
    return this.calls.filter((call) => words.every((w) => call.includes(w))).length
  }
}

function make(pc = new FakePc(), log: string[] = []) {
  const sandbox = createOperatorSandbox({ dataDir: DATA, installRoot: ROOT, vendorRoot: () => `${APP}\\operator`, bridgeDir: () => `${APP}\\operator-bin`, host: pc, log: (line) => log.push(line) })
  const seen: OperatorComputerStatus[] = []
  sandbox.onStatus((s) => seen.push(s))
  return { pc, sandbox, seen, log, name: guestName(ROOT) }
}
const outcome = (p: Promise<void>): Promise<string> =>
  p.then(
    () => 'done',
    (e: Error) => e.message,
  )
/** The phases a run went through, each once. */
const phases = (seen: OperatorComputerStatus[]): string[] => seen.map((s) => s.phase).filter((p, i, all) => p !== all[i - 1])
const steps = (seen: OperatorComputerStatus[]): string[] => seen.flatMap((s) => (s.step ? [s.step] : [])).filter((p, i, all) => p !== all[i - 1])

/** An engine that is simply on or off, for the service. */
class PlainEngine implements OperatorEngine {
  state: OperatorEngineStatus = { state: 'stopped', restarts: 0 }
  failed: string[] = []
  private listeners = new Set<(s: OperatorEngineStatus) => void>()
  private set(state: OperatorEngineStatus['state']): void {
    this.state = { ...this.state, state }
    for (const l of this.listeners) l({ ...this.state })
  }
  async start(): Promise<OperatorEngineStatus> {
    this.set('ready')
    return { ...this.state }
  }
  async stop(): Promise<void> {
    this.set('stopped')
  }
  status = (): OperatorEngineStatus => ({ ...this.state })
  onStatus(listener: (s: OperatorEngineStatus) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  client(): never {
    throw new OperatorApiError('not_ready', 'No client in this check.')
  }
  computerReady(): void {}
  computerFailed(message: string): void {
    this.failed.push(message)
  }
}

export default async function operatorComputer(c: Ctx): Promise<void> {
  const { check, same, until, pause } = c

  // ------------------------------------------------------------------ names
  {
    const name = guestName(ROOT)
    check('the guest has a name of its own (ensemble-operator-<12 hex>)', GUEST_NAME.test(name), name)
    same('the same folder gives the same guest, however it is written', guestName('d:/ensemble/OPERATOR-computer'), name)
    check('another folder gives another guest', guestName('E:\\elsewhere') !== name)
    check('neither of the systems already on this PC could pass for it', !GUEST_NAME.test('Ubuntu') && !GUEST_NAME.test('docker-desktop') && !GUEST_NAME.test('ensemble-operator-') && !GUEST_NAME.test(`${name}x`))
    const names = containerNames(name.slice(-12))
    check('its two containers have names the engine accepts', /^nod-workspace(?:-[a-zA-Z0-9_-]+)?$/.test(names.workspace) && /^nod-browser(?:-[a-zA-Z0-9_-]+)?$/.test(names.browser), JSON.stringify(names))
  }

  // ------------------------------------------------------------------ not installed
  {
    const { pc, sandbox } = make()
    const s = await sandbox.refresh()
    same('a PC without it: not installed, nothing of it there', [s.phase, s.installed, sandbox.ready()], ['not-installed', false, false])
    same('it says what a setup needs and what is free', [s.neededBytes, s.freeBytes], [OPERATOR_COMPUTER_NEEDED_BYTES, 78 * GB])
    check('the line in Settings names the space and the folder', computerLine(s) === 'Not set up yet. It needs about 20 GB in D:/Ensemble/operator-computer (78 GB free).', computerLine(s))
    same('looking starts no program on a PC that never had it', pc.calls.length, 0)

  }

  // ------------------------------------------------------------------ a whole setup
  {
    const { pc, sandbox, seen, name } = make()
    await sandbox.refresh()
    seen.length = 0
    same('a setup runs to the end', await outcome(sandbox.ensure()), 'done')
    same('states: installing, then ready', phases(seen), ['installing', 'ready'])
    same('steps in order', steps(seen), ['check', 'download', 'import', 'system', 'docker', 'workspace', 'browser', 'containers'])
    const progress = seen.flatMap((s) => (typeof s.progress === 'number' ? [s.progress] : []))
    check('progress only goes up, from 0 to under 1', progress.length > 8 && progress.every((p, i) => p >= 0 && p < 1.0001 && (i === 0 || p >= progress[i - 1])), progress.join(' '))
    check('each step says what it is doing', seen.filter((s) => s.phase === 'installing').every((s) => !!s.message && /…/.test(s.message)))
    const s = sandbox.status()
    same('ready: it is there, with its size on disk', [s.phase, s.installed, (s.diskBytes ?? 0) > 0, sandbox.ready()], ['ready', true, true, true])
    check('ready: no step, progress or error left over', s.step === undefined && s.progress === undefined && s.error === undefined)
    same('the three downloads are kept for a retry', Object.values(GUEST_DOWNLOADS).map((d) => pc.exists(`${ROOT}\\downloads\\${d.name}`)), [true, true, true])
    same('it was imported once, as WSL 2, under its own folder', pc.calls.filter((call) => call.includes('--import')).map((call) => call.slice(2)), [[name, `${ROOT}\\disk`, `${ROOT}\\downloads\\${GUEST_DOWNLOADS.rootfs.name}`, '--version', '2']])
    same('both images were built inside the guest, from their own recipe', pc.calls.filter((call) => call.includes('build')).map((call) => call[call.indexOf('--file') + 1]), ['Dockerfile.workspace', 'Dockerfile.browser'])
    check('the builds read their files from the call itself, never a Windows folder', pc.calls.filter((call) => call.includes('build')).every((call) => call[call.length - 1] === '-'))
    same('two containers run, on images of its own', [...pc.containers.entries()].map(([k, v]) => [k, v.running, /^ensemble-operator\/(workspace|browser):[a-f0-9]{16}$/.test(v.image)]), [
      [`nod-workspace-${name.slice(-12)}`, true, true],
      [`nod-browser-${name.slice(-12)}`, true, true],
    ])
    same('each container has a network of its own', [...pc.networks].sort(), [`nod-browser-${name.slice(-12)}`, `nod-workspace-${name.slice(-12)}`])
    check('the firewall around those networks went in', pc.inputs.includes(GUEST_FIREWALL))
    check('the system was set up by the provisioning script, and the guest program handed in', pc.inputs.includes(GUEST_PROVISION) && pc.inputs.includes(GUEST_PROGRAM))
    same('something keeps the guest awake while it is in use', [pc.holds, pc.released], [1, 0])
    const saved = JSON.parse(pc.read(`${ROOT}\\state.json`) || '{}')
    same('what was done is written down', [saved.name, saved.provisioned, saved.complete, Object.keys(saved.images || {}).sort()], [name, true, true, ['browser', 'workspace']])

    // What the engine is handed.
    const env = sandbox.environment()
    same('environment: exactly the names the engine takes', Object.keys(env).sort(), ['DOCKER_CONFIG', 'DOCKER_CONTEXT', 'DOCKER_HOST', 'NOD_WSL_DISTRIBUTION', 'PATH', 'TEMP', 'TMP'])
    same('environment: the docker bridge first on the PATH, then Windows itself, nothing else', env.PATH.split(';'), [`${APP}\\operator-bin`, 'C:\\Windows\\System32'])
    same('environment: the guest is named', env.NOD_WSL_DISTRIBUTION, name)
    same('environment: no Docker of this PC can be picked up', [env.DOCKER_HOST, env.DOCKER_CONTEXT], ['', ''])
    check('environment: docker settings and temp files stay in the Operator’s own folder', [env.DOCKER_CONFIG, env.TEMP, env.TMP].every((p) => norm(p).startsWith(`${norm(DATA)}/`)), JSON.stringify(env))
    const engineSource = fs.readFileSync(path.join(process.cwd(), 'vendor', 'operator', 'src', 'server', 'index.ts'), 'utf8')
    check('environment: every name is one the engine copies in', Object.keys(env).every((k) => engineSource.includes(`'${k}'`)))
    same('the engine gets its container names from its first moment', sandbox.launchEnvironment(), { WORKSPACE_CONTAINER: `nod-workspace-${name.slice(-12)}`, BROWSER_CONTAINER: `nod-browser-${name.slice(-12)}` })
    same('where it lives', sandbox.installRoot(DATA), ROOT)

    // Only its own guest, ever.
    check('every call that names a WSL system names the Operator’s own', pc.named().length > 20 && pc.named().every((n) => n === name), [...new Set(pc.named())].join(', '))
    check('WSL as a whole is never shut down', !pc.calls.some((call) => call.includes('--shutdown')))
    check('nothing but wsl.exe is started', pc.calls.every((call) => norm(call[0]) === norm(WSL)))
    same('the systems that were on this PC are still there', ['Ubuntu', 'docker-desktop'].map((n) => pc.guests.has(n)), [true, true])

    // Asking again, and coming back in a new process.
    const before = pc.calls.length
    await sandbox.ensure()
    same('asking for it again while it is ready does nothing', pc.calls.length, before)
    const again = make(pc)
    same('a new start of Ensemble finds it set up, not running', (await again.sandbox.refresh()).phase, 'stopped')
    check('…and says it starts with the Operator', /^Set up, not running/.test(computerLine(again.sandbox.status())) && /starts with the Operator/.test(computerLine(again.sandbox.status())))
    again.seen.length = 0
    const callsBefore = pc.calls.length
    await again.sandbox.ensure()
    same('starting it: starting, then ready (no install)', phases(again.seen), ['starting', 'ready'])
    const startCalls = pc.calls.slice(callsBefore)
    check('starting it downloads, imports and builds nothing', !startCalls.some((call) => call.includes('--import') || call.includes('build') || call.includes('--unregister')))

    // Stop.
    await again.sandbox.stop()
    same('stop: set up, not running', [again.sandbox.status().phase, again.sandbox.ready()], ['stopped', false])
    check('stop: the containers and the guest were stopped, by name', pc.did('stop', '--time') === 1 && pc.calls.some((call) => call[1] === '--terminate' && call[2] === name))
    same('stop: nothing was deleted', [pc.guests.has(name), pc.exists(`${ROOT}\\disk\\ext4.vhdx`), pc.exists(`${ROOT}\\state.json`)], [true, true, true])

    // A changed recipe rebuilds that image only, and the old one goes.
    const oldBrowser = [...pc.images].find((i) => i.includes('/browser:'))!
    const oldWorkspace = [...pc.images].find((i) => i.includes('/workspace:'))!
    pc.recipe.browser = 'two'
    const builds = pc.did('build')
    await again.sandbox.ensure()
    same('a changed browser recipe rebuilds the browser only', pc.did('build') - builds, 1)
    check('…and the image of the old recipe is removed', !pc.images.has(oldBrowser) && pc.images.has(oldWorkspace) && pc.images.size === 2, [...pc.images].join(' '))

    // Remove.
    again.seen.length = 0
    await again.sandbox.remove()
    same('remove: removing, then not installed', phases(again.seen), ['removing', 'not-installed'])
    same('remove: the guest, its disk, its notes and its downloads are gone', [pc.guests.has(name), pc.exists(`${ROOT}\\disk`), pc.exists(`${ROOT}\\state.json`), pc.exists(`${ROOT}\\downloads`), again.sandbox.status().installed], [false, false, false, false, false])
    same('remove: it unregistered one system, its own', pc.calls.filter((call) => call[1] === '--unregister').map((call) => call[2]), [name])
    same('remove: the other systems on this PC are untouched', [...pc.guests].sort(), ['Ubuntu', 'docker-desktop'])
    check('remove: still only its own name in every call', pc.named().every((n) => n === name))
  }

  // ------------------------------------------------------------------ errors a person can act on
  {
    const tight = make()
    tight.pc.free = 6.2 * GB
    same('not enough space: said in plain words, with the numbers', await outcome(tight.sandbox.ensure()), COMPUTER_ERRORS.noSpace('D:', 6.2 * GB))
    same('not enough space: failed, with its own code', [tight.sandbox.status().phase, tight.sandbox.status().error?.code], ['failed', 'no-space'])
    check('not enough space: nothing was downloaded or imported', tight.pc.named().length === 0 && !tight.pc.exists(`${ROOT}\\downloads`) && !tight.pc.guests.has(tight.name))
    check('the words name the drive, the need and what is free', /D:/.test(COMPUTER_ERRORS.noSpace('D:', 6.2 * GB)) && /20 GB/.test(COMPUTER_ERRORS.noSpace('D:', 6.2 * GB)) && /6\.2 GB/.test(COMPUTER_ERRORS.noSpace('D:', 6.2 * GB)))

    const none = make()
    none.pc.files.delete(norm(WSL))
    same('WSL missing: said in plain words, with what to run', await outcome(none.sandbox.ensure()), COMPUTER_ERRORS.wslMissing)
    same('WSL missing: its own code', none.sandbox.status().error?.code, 'wsl-missing')

    const off = make()
    off.pc.statusError = 'WSL2 is not supported with your current machine configuration. Please enable the "Virtual Machine Platform" optional component and ensure virtualization is enabled in the BIOS. Error code: Wsl/Service/CreateInstance/CreateVm/HCS/HCS_E_HYPERV_NOT_INSTALLED'
    same('virtualisation off: said in plain words', await outcome(off.sandbox.ensure()), COMPUTER_ERRORS.virtualisationOff)
    same('virtualisation off: its own code, nothing imported', [off.sandbox.status().error?.code, off.pc.guests.has(off.name)], ['virtualisation-off', false])

    const optional = make()
    optional.pc.statusError = 'The Windows Subsystem for Linux optional component is not enabled. Please enable it and try again.'
    same('WSL switched off in Windows counts as missing', [await outcome(optional.sandbox.ensure()), optional.sandbox.status().error?.code], [COMPUTER_ERRORS.wslMissing, 'wsl-missing'])

    const mac = make()
    mac.pc.platform = 'darwin'
    same('another kind of computer: unsupported, and it says so', [(await mac.sandbox.refresh()).phase, await outcome(mac.sandbox.ensure()), mac.sandbox.status().phase], ['unsupported', COMPUTER_ERRORS.unsupported, 'unsupported'])

    const broken = make()
    broken.pc.files.delete(norm(`${APP}\\operator-bin\\docker.exe`))
    same('a build of Ensemble without the bridge says so before touching anything', [(await outcome(broken.sandbox.ensure())).includes('Reinstall Ensemble'), broken.sandbox.status().error?.code, broken.pc.named().length], [true, 'bridge-missing', 0])

    const offline = make()
    offline.pc.failDownload = true
    const said = await outcome(offline.sandbox.ensure())
    check('a failed download says which file, and that what came down is kept', /A download did not finish \(ubuntu-base/.test(said) && /kept/.test(said), said)
    same('a failed download: its own code, nothing imported', [offline.sandbox.status().error?.code, offline.pc.guests.has(offline.name)], ['download', false])
  }

  // ------------------------------------------------------------------ a step fails, Try again carries on
  {
    const { pc, sandbox, seen, name } = make()
    pc.failBuild = 'browser'
    const said = await outcome(sandbox.ensure())
    check('a failed build: says which part and the last line of the reason', said === 'Building the browser did not work: ERROR: failed to build: the mirror did not answer', said)
    same('a failed build: failed, the guest and the finished image kept', [sandbox.status().phase, sandbox.status().installed, pc.guests.has(name), [...pc.images].filter((i) => i.includes('/workspace:')).length], ['failed', true, true, 1])
    same('the failed line in Settings is the reason itself', computerLine(sandbox.status()), said)
    pc.failBuild = null
    seen.length = 0
    const before = { imports: pc.did('--import'), builds: pc.did('build') }
    same('Try again runs to the end', await outcome(sandbox.ensure()), 'done')
    same('Try again imports nothing again and builds only what was missing', [pc.did('--import') - before.imports, pc.did('build') - before.builds], [0, 1])
    same('Try again: installing, then ready, with no error left', [phases(seen), sandbox.status().error], [['installing', 'ready'], undefined])
    check('Try again starts at the check and goes straight to its Docker', steps(seen).join(' ') === 'check docker browser containers', steps(seen).join(' '))

    // In a new process, a setup that never finished is shown as such.
    const half = make()
    half.pc.failBuild = 'workspace'
    await outcome(half.sandbox.ensure())
    const later = make(half.pc)
    const s = await later.sandbox.refresh()
    same('a setup that never finished is found again as failed, with words for it', [s.phase, s.error?.message, s.installed], ['failed', COMPUTER_ERRORS.interrupted, true])
  }

  // ------------------------------------------------------------------ cancel leaves nothing half-imported
  for (const where of ['download', 'import', 'build'] as const) {
    const { pc, sandbox, seen, name } = make()
    pc.hang = where
    const at = new Promise<void>((resolve) => (pc.reached = resolve))
    const run = outcome(sandbox.ensure())
    await at
    same(`cancel during the ${where}: it was under way`, [sandbox.status().phase, sandbox.status().step], ['installing', where === 'build' ? 'workspace' : where])
    if (where !== 'download') check(`cancel during the ${where}: the guest was half there`, pc.guests.has(name) && pc.exists(`${ROOT}\\disk\\ext4.vhdx`))
    sandbox.cancel()
    same(`cancel during the ${where}: the setup ends saying so`, await run, 'Setting up the Operator’s computer was cancelled.')
    same(`cancel during the ${where}: nothing half-imported is left`, [pc.guests.has(name), pc.exists(`${ROOT}\\disk`), pc.exists(`${ROOT}\\state.json`), pc.containers.size, pc.images.size], [false, false, false, 0, 0])
    same(`cancel during the ${where}: back to not installed, no error`, [sandbox.status().phase, sandbox.status().error, sandbox.status().step, sandbox.status().progress], ['not-installed', undefined, undefined, undefined])
    same(`cancel during the ${where}: what keeps a guest awake was let go`, pc.holds, pc.released)
    check(`cancel during the ${where}: only its own guest was named, the others are still there`, pc.named().every((n) => n === name) && pc.guests.has('Ubuntu') && pc.guests.has('docker-desktop'))
    check(`cancel during the ${where}: the last state is the one the window got`, seen[seen.length - 1]?.phase === 'not-installed')
    // And a fresh setup works afterwards.
    pc.hang = null
    pc.reached = null
    same(`after a cancel during the ${where}, a new setup runs to the end`, [await outcome(sandbox.ensure()), sandbox.status().phase], ['done', 'ready'])
  }

  // Cancel while a set-up computer is only starting: it is stopped, never deleted.
  {
    const first = make()
    await first.sandbox.ensure()
    await first.sandbox.stop()
    const { pc, sandbox, name } = make(first.pc)
    await sandbox.refresh()
    pc.recipe.workspace = 'two'
    pc.hang = 'build'
    const at = new Promise<void>((resolve) => (pc.reached = resolve))
    const run = outcome(sandbox.ensure())
    await at
    sandbox.cancel()
    await run
    same('cancel on a computer that was already set up: stopped, and all of it kept', [sandbox.status().phase, pc.guests.has(name), pc.exists(`${ROOT}\\disk\\ext4.vhdx`), pc.exists(`${ROOT}\\state.json`)], ['stopped', true, true, true])
  }

  // Ensemble closing (stop, not cancel) in the middle of a setup keeps what is built.
  {
    const { pc, sandbox, name } = make()
    pc.hang = 'build'
    const at = new Promise<void>((resolve) => (pc.reached = resolve))
    const run = outcome(sandbox.ensure())
    await at
    await sandbox.stop()
    same('closing Ensemble during a setup: interrupted, not cancelled', await run, 'Setting up the Operator’s computer was interrupted.')
    same('…the guest is kept and Settings offers to carry on', [sandbox.status().phase, sandbox.status().error?.message, pc.guests.has(name), pc.exists(`${ROOT}\\disk\\ext4.vhdx`)], ['failed', COMPUTER_ERRORS.interrupted, true, true])
    pc.hang = null
    pc.reached = null
    const imports = pc.did('--import')
    same('…and carrying on finishes without importing again', [await outcome(sandbox.ensure()), pc.did('--import') - imports, sandbox.status().phase], ['done', 0, 'ready'])
  }

  // ------------------------------------------------------------------ never on a guess, never more than its own
  {
    // A computer that is set up and stopped, to try things on.
    const ready = async (): Promise<FakePc> => {
      const first = make()
      await first.sandbox.ensure()
      await first.sandbox.stop()
      return first.pc
    }
    const counts = (pc: FakePc): number[] => [pc.did('--import'), pc.calls.filter((call) => call[1] === '--unregister').length]

    // Windows does not say which systems there are: nothing is assumed, nothing is written over.
    {
      const pc = await ready()
      const { sandbox, name } = make(pc)
      await sandbox.refresh()
      const before = counts(pc)
      pc.listFails = true
      const said = await outcome(sandbox.ensure())
      check('when Windows does not say which systems exist, the start fails in plain words', /^Windows did not say which Linux systems are on this PC/.test(said), said)
      same('…and the finished computer is untouched: not imported over, not unregistered, still marked set up', [counts(pc), pc.guests.has(name), JSON.parse(pc.read(`${ROOT}\\state.json`) || '{}').complete], [before, true, true])
      pc.listFails = false
      same('…and the next try starts it as usual', [await outcome(sandbox.ensure()), sandbox.status().phase, counts(pc)], ['done', 'ready', before])
    }

    // Old WSL answers in UTF-16.
    {
      const pc = await ready()
      pc.utf16 = true
      const { sandbox } = make(pc)
      await sandbox.refresh()
      const before = counts(pc)
      same('a list that comes back as UTF-16 is still read: the computer is started, not set up again', [await outcome(sandbox.ensure()), sandbox.status().phase, counts(pc)], ['done', 'ready', before])
    }

    // Ensemble's notes on a finished computer were lost.
    {
      const pc = await ready()
      pc.removeFile(`${ROOT}\\state.json`)
      const { sandbox, name } = make(pc)
      const before = counts(pc)
      same('a computer whose notes were lost is carried on, never begun again', [(await sandbox.refresh()).phase, await outcome(sandbox.ensure()), sandbox.status().phase, counts(pc), pc.guests.has(name)], ['failed', 'done', 'ready', before, true])
      same('…and it is marked set up again', JSON.parse(pc.read(`${ROOT}\\state.json`) || '{}').complete, true)
    }

    // A system of that name that is not the Operator's.
    {
      const { pc, sandbox, name } = make()
      pc.guests.add(name)
      pc.foreign = true
      same('a system of that name that Ensemble did not make is left exactly as it is', [await outcome(sandbox.ensure()), sandbox.status().error?.code, counts(pc), pc.guests.has(name)], [COMPUTER_ERRORS.exists, 'exists', [0, 0], true])
      await sandbox.remove()
      same('…until the person removes it', [pc.guests.has(name), sandbox.status().phase], [false, 'not-installed'])
    }

    // Another copy of Ensemble is using it.
    {
      const pc = await ready()
      pc.write(`${ROOT}\\in-use.json`, JSON.stringify({ pid: 999 }))
      pc.alivePids.add(999)
      const { sandbox, name } = make(pc)
      await sandbox.refresh()
      const calls = pc.calls.length
      same('in use by another copy of Ensemble: a start is refused in plain words', [await outcome(sandbox.ensure()), sandbox.status().error?.code], [COMPUTER_ERRORS.inUse, 'in-use'])
      same('…so is Remove', await outcome(sandbox.remove()), COMPUTER_ERRORS.inUse)
      await sandbox.stop()
      check('…and nothing was stopped, started or deleted under the other copy', pc.guests.has(name) && !pc.calls.slice(calls).some((call) => call.includes('--distribution') || call.includes('--terminate') || call.includes('--unregister')) && pc.exists(`${ROOT}\\in-use.json`))
      pc.alivePids.delete(999)
      same('a mark left by a copy that is gone does not block anything', [await outcome(sandbox.ensure()), sandbox.status().phase], ['done', 'ready'])
    }

    // Stopping a computer that is asleep wakes nothing.
    {
      const pc = await ready()
      const { sandbox } = make(pc)
      await sandbox.refresh()
      const calls = pc.calls.length
      await sandbox.stop()
      check('stopping a computer that is not running starts nothing in it', !pc.calls.slice(calls).some((call) => call.includes('--distribution')), JSON.stringify(pc.calls.slice(calls)))
    }

    // The guest ends on its own (WSL shut down or updated).
    {
      const { pc, sandbox } = make()
      await sandbox.ensure()
      pc.holderExit?.()
      same('a computer that stopped on its own is no longer called ready', [sandbox.status().phase, sandbox.ready()], ['stopped', false])
      same('…and starts again when asked', [await outcome(sandbox.ensure()), sandbox.ready()], ['done', true])
    }

    // Remove is one thing at a time.
    {
      const pc = await ready()
      const { sandbox, name } = make(pc)
      await sandbox.refresh()
      let open: () => void = () => {}
      pc.gate = new Promise<void>((resolve) => (open = resolve))
      const removing = outcome(sandbox.remove())
      await pause(20)
      same('while it is being removed, nothing else can begin', [(await sandbox.refresh()).phase, await outcome(sandbox.ensure())], ['removing', COMPUTER_ERRORS.removing])
      open()
      pc.gate = null
      same('…and the removal ends as it should', [await removing, sandbox.status().phase, pc.guests.has(name)], ['done', 'not-installed', false])
    }

    // Remove deletes what Ensemble put there, by name, and nothing beside it.
    {
      const pc = await ready()
      pc.write(`${ROOT}\\downloads\\holiday.jpg`, 'not ours')
      pc.write(`${ROOT}\\notes.txt`, 'not ours')
      const { sandbox } = make(pc)
      await sandbox.refresh()
      await sandbox.remove()
      same('Remove leaves files it did not put there', [pc.exists(`${ROOT}\\downloads\\holiday.jpg`), pc.exists(`${ROOT}\\notes.txt`), pc.exists(`${ROOT}\\downloads\\${GUEST_DOWNLOADS.docker.name}`), pc.exists(`${ROOT}\\state.json`), pc.exists(`${ROOT}\\in-use.json`)], [true, true, false, false, false])
    }
    same(
      'a folder that is not the computer’s own is refused outright',
      (() => {
        try {
          createOperatorSandbox({ dataDir: DATA, installRoot: 'C:\\Users\\someone', vendorRoot: () => APP, bridgeDir: () => APP, host: new FakePc() })
          return 'made'
        } catch (e) {
          return /folder of its own/.test((e as Error).message)
        }
      })(),
      true,
    )

    // Windows keeps the guest when a first setup is cancelled.
    {
      const { pc, sandbox, name } = make()
      pc.hang = 'build'
      const at = new Promise<void>((resolve) => (pc.reached = resolve))
      const run = outcome(sandbox.ensure())
      await at
      pc.stuck = true
      sandbox.cancel()
      await run
      same('a cancel that Windows does not carry out is said, not hidden', [sandbox.status().phase, sandbox.status().error?.message, sandbox.status().installed, pc.guests.has(name)], ['failed', COMPUTER_ERRORS.leftover, true, true])
    }

    // The firewall comes before Docker, and the guest must be closed off.
    {
      const { pc, sandbox } = make()
      await sandbox.ensure()
      const rules = pc.inputs.indexOf(GUEST_FIREWALL)
      const dockerStart = pc.inputs.findIndex((i) => i.startsWith('{"identity"'))
      check('the firewall rules go in before the guest’s Docker starts, and again once its networks exist', rules >= 0 && rules < dockerStart && pc.inputs.filter((i) => i === GUEST_FIREWALL).length === 2)
      const open = make()
      open.pc.openToWindows = true
      same('a guest that can still see this PC’s drives is stopped, not used', [await outcome(open.sandbox.ensure()), open.pc.containers.size, open.pc.up.size], [COMPUTER_ERRORS.notClosedOff, 0, 0])
    }
  }

  // ------------------------------------------------------------------ the build context

  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-tar-'))
    const deep = `src/${'a'.repeat(60)}/${'b'.repeat(60)}/file.ts`
    fs.mkdirSync(path.join(dir, path.dirname(deep)), { recursive: true })
    fs.writeFileSync(path.join(dir, 'Dockerfile.workspace'), 'FROM scratch\n')
    fs.writeFileSync(path.join(dir, deep), 'x'.repeat(700))
    fs.mkdirSync(path.join(dir, 'node_modules'))
    fs.writeFileSync(path.join(dir, 'node_modules', 'secret.txt'), 'not for the build')
    const tar = tarOf(dir, ['Dockerfile.workspace', 'src', 'missing'])
    const entries: { name: string; size: number; sum: boolean }[] = []
    for (let at = 0; at + 512 <= tar.length; ) {
      const h = tar.subarray(at, at + 512)
      if (h.every((b) => b === 0)) break
      const text = (from: number, len: number): string => h.subarray(from, from + len).toString().replace(/\0.*$/, '')
      const size = parseInt(text(124, 12), 8)
      let sum = 0
      for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i]
      const prefix = text(345, 155)
      entries.push({ name: (prefix ? `${prefix}/` : '') + text(0, 100), size, sum: sum === parseInt(text(148, 8), 8) })
      at += 512 + Math.ceil(size / 512) * 512
    }
    same('the build context is a tar of exactly what was asked for', entries.map((e) => [e.name, e.size]), [
      ['Dockerfile.workspace', 13],
      [deep, 700],
    ])
    check('…with valid headers, long names included, in whole blocks', entries.every((e) => e.sum) && tar.length % 512 === 0)
    fs.rmSync(dir, { recursive: true, force: true })
  }

  // ------------------------------------------------------------------ the guest's own scripts
  {
    check('the guest is closed off from Windows: no drives mounted, no Windows programs', /\[automount\]' 'enabled=false'/.test(GUEST_PROVISION) && /\[interop\]' 'enabled=false'/.test(GUEST_PROVISION))
    check('its Docker gives containers no default network', /"bridge":"none"/.test(GUEST_PROVISION))
    check('the firewall rejects this PC and private networks', ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '127.0.0.0/8'].every((range) => GUEST_FIREWALL.includes(range)))
    check('the guest program passes docker calls only for the Operator’s own workspace', /nod-workspace-\[a-f0-9\]\{12\}/.test(GUEST_PROGRAM))
    check('each download is pinned to a size and a SHA-256, over https', Object.values(GUEST_DOWNLOADS).every((d) => /^https:\/\//.test(d.url) && d.bytes > 1_000_000 && /^[a-f0-9]{64}$/.test(d.sha256)))
  }

  // ------------------------------------------------------------------ the docker bridge refuses any other system
  if (process.platform === 'win32') {
    const bridge = path.join(process.cwd(), 'resources', 'operator-bin', 'docker.exe')
    check('the docker bridge is in the build', fs.existsSync(bridge))
    if (fs.existsSync(bridge)) {
      const run = (name?: string): number | null => spawnSync(bridge, ['version'], { env: { SYSTEMROOT: process.env.SYSTEMROOT || 'C:\\Windows', ...(name === undefined ? {} : { NOD_WSL_DISTRIBUTION: name }) }, timeout: 20_000 }).status
      same('the bridge refuses to pass a call to Docker Desktop, Ubuntu, or nothing', [run('docker-desktop'), run('Ubuntu'), run(), run('ensemble-operator-zzzzzzzzzzzz'), run('ensemble-operator-0123456789ab; calc')], [64, 64, 64, 64, 64])
    }
    const source = fs.readFileSync(path.join(process.cwd(), 'native', 'operator-docker.cs'), 'utf8')
    check('the bridge is built from the source in the repo, which names only the Operator’s guest', source.includes('^ensemble-operator-[a-f0-9]{12}$') && source.includes('/usr/local/bin/operator-docker'))
  }

  // ------------------------------------------------------------------ the demo stand-in, the service, the window's calls
  {
    const demo = createDemoComputer({ stepMs: 5 })
    const seen: OperatorComputerStatus[] = []
    demo.onStatus((s) => seen.push(s))
    same('demo: starts not installed', [demo.status().phase, demo.ready()], ['not-installed', false])
    await demo.ensure()
    same('demo: a setup plays the same states', [phases(seen), demo.ready()], [['installing', 'ready'], true])
    same('demo: and the same steps', steps(seen), ['check', 'download', 'import', 'system', 'docker', 'workspace', 'browser', 'containers'])
    await demo.stop()
    same('demo: stop', demo.status().phase, 'stopped')
    await demo.remove()
    same('demo: remove', [demo.status().phase, demo.status().installed], ['not-installed', false])
    const run = outcome(demo.ensure())
    demo.cancel()
    same('demo: cancel puts it back', [await run, demo.status().phase], ['Setting up the Operator’s computer was cancelled.', 'not-installed'])
    const words: string[] = []
    for (const state of ['not-installed', 'installing', 'ready', 'stopped', 'failed', 'no-space', 'wsl-missing', 'virtualisation-off'] as const) {
      demo.setDemo(state)
      words.push(computerLine(demo.status()))
    }
    same('demo: each state has its line for Settings', words, [
      'Not set up yet. It needs about 20 GB in D:/Ensemble/operator-computer (78 GB free).',
      'Building the workspace… step 7 of 13 · 52%',
      'Ready · 7.4 GB in D:/Ensemble/operator-computer',
      'Set up, not running · 7.4 GB in D:/Ensemble/operator-computer. It starts with the Operator.',
      'A download did not finish (docker-28.5.1.tgz: the connection was lost). Check the internet connection and try again; what was downloaded is kept.',
      COMPUTER_ERRORS.noSpace('D:', 6.2 * GB),
      COMPUTER_ERRORS.wslMissing,
      COMPUTER_ERRORS.virtualisationOff,
    ])

    // Through the service, as Settings uses it.
    const dataDir = path.join(os.tmpdir(), 'ensemble-opcomputer-service')
    fs.rmSync(dataDir, { recursive: true, force: true })
    fs.mkdirSync(dataDir, { recursive: true })
    const engine = new PlainEngine()
    const computer = createDemoComputer({ stepMs: 5 })
    const events: OperatorHubEvent[] = []
    const service = new OperatorService({ engine, computer, demo: true, dataDir, emit: (ev) => events.push(ev) })
    service.start()
    const handlers = operatorHandlers(() => service)
    check('the window has the two calls for the computer', (OPERATOR_METHODS as readonly string[]).includes('operatorComputer') && (OPERATOR_METHODS as readonly string[]).includes('operatorComputerDemo') && typeof handlers.operatorComputer === 'function')
    const first = await handlers.operatorView()
    same('the view carries the computer: not ready, not installed, with the note', [first.computer.ready, first.computer.status?.phase, first.computer.note], [false, 'not-installed', OPERATOR_COMPUTER_NOTE])
    const started = await handlers.operatorComputer('setup')
    check('Set up answers at once, with the setup under way', started.computer.status?.phase === 'installing', started.computer.status?.phase)
    await until('the stand-in computer finishes setting up', () => computer.status().phase !== 'installing', 10_000)
    await pause(350)
    same('set up with the Operator off: it is left stopped, to start with the Operator', service.view().computer.status?.phase, 'stopped')
    check('the window was told as it went (a view per change, not per line)', events.filter((e) => e.type === 'operator' && e.view.computer.status?.phase === 'installing').length >= 1 && events.some((e) => e.type === 'operator' && e.view.computer.status?.phase === 'stopped'))

    await service.setEnabled(true)
    await handlers.operatorComputer('setup')
    await until('it starts beside a running Operator', () => computer.ready(), 10_000)
    await pause(350)
    same('with the Operator on it stays up, and the view says ready', [service.view().computer.ready, service.view().computer.status?.phase], [true, 'ready'])
    const removed = await handlers.operatorComputer('remove')
    same('Remove: gone, and the running engine is told its computer is not there', [removed.computer.status?.phase, removed.computer.ready, engine.failed.length], ['not-installed', false, 1])
    check('…in words that say where to set it up', /Settings › Team and usage/.test(engine.failed[0] || ''))

    void handlers.operatorComputer('setup')
    await until('a second setup is under way', () => computer.status().phase === 'installing', 10_000)
    const cancelled = await handlers.operatorComputer('cancel')
    await until('the cancel lands', () => computer.status().phase === 'not-installed', 10_000)
    check('Cancel from the window stops the setup', cancelled.computer.status?.phase === 'installing' || cancelled.computer.status?.phase === 'not-installed')
    same('an action the window made up is only a look', (await handlers.operatorComputer('format-c' as never)).computer.status?.phase, 'not-installed')
    same('the demo states reach the view', (await handlers.operatorComputerDemo('no-space')).computer.status?.error?.code, 'no-space')
    const text = JSON.stringify(service.view().computer)
    check('the view of the computer holds no port, token or process id', !/token|"port"|"pid"/i.test(text))
    await service.dispose()

    // A real team never gets the stand-in's switches.
    const real = new OperatorService({ engine: new PlainEngine(), demo: false, dataDir, emit: () => {} })
    same('a team without a computer to set up says so', [await real.computer('setup').then(() => 'ok', (e: Error) => e.message), real.view().computer.status], ['The Operator’s computer cannot be set up here.', undefined])
    same('only the demo team can put the stand-in in a state', await real.computerDemo('ready').then(() => 'ok', (e: Error) => e.message), 'Only the demo team has a stand-in computer.')
    await real.dispose()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }

  // ------------------------------------------------------------------ the hub's demo team has one
  {
    const view = c.hub.operator.view()
    check('the demo team’s Operator has a computer to set up', view.computer.status?.phase !== undefined && view.computer.status?.installRoot === 'D:/Ensemble/operator-computer')
  }

  // ------------------------------------------------------------------ no "Nod", no "n8n"
  {
    const mine = ['src/main/operator/sandbox.ts', 'src/main/operator/sandbox-guest.ts', 'src/main/operator/demo-computer.ts', 'src/shared/operator-computer.ts', 'native/operator-docker.cs', 'scripts/build-operator-docker.mjs', 'scripts/operator-check-computer.ts', 'scripts/operator-check-computer-tools.mjs']
    const hits: string[] = []
    for (const file of mine) {
      const text = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
      for (const rule of FORBIDDEN_NAMES as { name: string; re: RegExp }[]) if (rule.re.test(text)) hits.push(`${file}: ${rule.name}`)
    }
    same('the computer’s own files never say "Nod" or "n8n"', hits, [])
    // Everything a person can be shown: every state's line, every error, the note.
    const { pc, sandbox, seen } = make()
    pc.failBuild = 'browser'
    await outcome(sandbox.ensure())
    pc.failBuild = null
    await sandbox.ensure()
    const shown = [...seen.flatMap((s) => [computerLine(s), s.message || '', s.error?.message || '']), ...Object.values(COMPUTER_ERRORS).map((v) => (typeof v === 'function' ? v('D:', GB) : v)), OPERATOR_COMPUTER_NOTE, GUEST_PROGRAM.match(/sys\.exit\('([^']+)'/g)?.join(' ') || ''].join('\n')
    check('nothing a person is shown says "Nod" or "n8n"', !(FORBIDDEN_NAMES as { re: RegExp }[]).some((rule) => rule.re.test(shown)))
    check('its guest is named for Ensemble’s Operator', /^ensemble-operator-/.test(sandbox.status().name))
  }
}
