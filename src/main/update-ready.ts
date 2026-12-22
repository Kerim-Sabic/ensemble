// The new version, made ready while this one runs (Windows, Ensemble 8.6; the installer's half is build/setup-swap.nsh).
//
// A downloaded and verified installer is asked to unpack and check itself in a folder beside the installed app
// ("ensemble.next"), at a low priority. That copy is then started once, out of sight, with invented data: a version that
// cannot open its window on this computer is never installed. The restart after that only changes two folder names.
//
// The folder that was replaced ("ensemble.old") stays until the new version has opened. When it does not open, the
// installer brings the old one back and starts it with --update-undone, and that version is not installed again by itself.
import { spawn } from 'node:child_process'
import nodeFs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Fs = Pick<typeof nodeFs, 'promises'>
export type Readiness = { ok: true; quick: boolean; why?: string } | { ok: false; why: string }
/**
 * Why a version is not installed again by itself: it did not start when it was tried, the installer took it back, or the
 * installer left everything as it was because files were missing or another program held a folder.
 */
export interface Held { version: string; why: 'start' | 'undone' | 'files' | 'held' }
const VERSION = /^\d+\.\d+\.\d+[\w.-]*$/

/** How a program ended: its exit code, or that it could not be started, took too long, or never got as far as its window. */
export type Ended = number | 'missing' | 'slow' | 'stuck'
export type Run = (file: string, args: string[], o: { ms: number; env?: NodeJS.ProcessEnv; stays?: boolean }) => Promise<Ended>

/** Exit code of a start check that ran out of time without anything having gone wrong. */
export const START_SLOW = 3
const MINUTE = 60_000

export const runProgram: Run = (file, args, o) => new Promise((resolve) => {
  let done = false
  const end = (r: Ended): void => {
    if (done) return
    done = true
    clearTimeout(timer)
    resolve(r)
  }
  // `stays`: it finishes also when Ensemble quits meanwhile. One that takes far too long is ended all the same: only one
  // installer runs at a time, and "Restart now" would close Ensemble for one that then does nothing.
  const child = spawn(file, args, { cwd: os.tmpdir(), env: o.env, detached: !!o.stays, stdio: 'ignore', windowsHide: true })
  const timer = setTimeout(() => {
    child.kill()
    end('slow')
  }, o.ms)
  child.on('error', () => end('missing'))
  child.on('exit', (code) => end(code ?? 1))
  if (o.stays) child.unref()
  else if (child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* it has ended */ }
})

/** Whether an installer knows --prepare. One that does not would install, and close the app that asked. */
export async function knowsPrepare(installer: string): Promise<boolean> {
  const word = Buffer.from('EnsemblePrepare', 'utf16le')
  const file = await nodeFs.promises.open(installer, 'r')
  try {
    // It is in the version details, which lie before the archive.
    const head = Buffer.alloc(4 * 1024 * 1024)
    const { bytesRead } = await file.read(head, 0, head.length, 0)
    return head.subarray(0, bytesRead).includes(word)
  } finally {
    await file.close()
  }
}

export interface ReadyOptions {
  installer: string
  version: string
  /** The folder of the installed app. */
  dir: string
  /** Room on the drives for the second copy. Without it the update stays the plain kind. */
  room?(): Promise<boolean>
  run?: Run
  log?(what: unknown): void
  /** Electron's original-fs, which deletes an .asar file as the file it is. */
  fs?: Fs
  /** Between two looks at an installer that is still at work. */
  pause?: number
  /** What this copy of Ensemble was started with. */
  argv?: string[]
}

/** Whether a program is running from this file: Windows then lets nobody write to it. */
export async function busy(file: string): Promise<boolean> {
  return nodeFs.promises.open(file, 'r+').then((h) => h.close().then(() => false), (e: NodeJS.ErrnoException) => e.code === 'EBUSY' || e.code === 'ETXTBSY')
}

/** Unpacks the new version beside this one and tries it. `quick` is whether the restart only has to change places. */
export async function makeReady(o: ReadyOptions): Promise<Readiness> {
  const run = o.run ?? runProgram
  const plain = (why: string): Readiness => {
    o.log?.(`not made ready beforehand: ${why}`)
    return { ok: true, quick: false, why }
  }
  if (!(await knowsPrepare(o.installer).catch(() => false))) return plain('this installer does not do that')
  if (o.room && !(await o.room().catch(() => true))) return plain('not enough room for a second copy')
  // Ensemble was closed and opened again while the installer was at work beside it: a second one would only end at once.
  for (const until = Date.now() + 20 * MINUTE; Date.now() < until && (await busy(o.installer)); ) await new Promise((r) => setTimeout(r, o.pause ?? 2000))
  const began = Date.now()
  const code = await run(o.installer, ['/S', '--prepare'], { ms: 20 * MINUTE, stays: true })
  if (code !== 0) return plain(`the installer ended with ${code}`)
  const next = `${o.dir}.next`
  const said = await nodeFs.promises.readFile(path.join(next, 'ensemble-ready.txt'), 'utf8').catch(() => '')
  // Another folder, when this copy of the app is not the installed one.
  if (!said.startsWith(o.version + ' ')) return plain('it is not beside this copy of Ensemble')
  const unpacked = Date.now()
  const ended = await tryStart(path.join(next, path.basename(process.execPath)), run, o.argv?.includes('--disable-gpu'))
  o.log?.(`${o.version} made ready in ${unpacked - began} ms, start check ${ended} in ${Date.now() - unpacked} ms`)
  if (ended === 0 || ended === 'slow' || ended === START_SLOW) return { ok: true, quick: true }
  // Its files may be damaged although their sizes are right: the next try unpacks them anew.
  await (o.fs ?? nodeFs).promises.rm(next, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch((error) => o.log?.(error))
  return { ok: false, why: `Ensemble ${o.version} did not start when it was tried (${ended}).` }
}

/**
 * Starts a copy of the app once, out of sight and with invented data. Tried twice before it counts as unable to start, the
 * second time without the graphics card, as Ensemble itself offers it when its window stays blank.
 */
export async function tryStart(exe: string, run: Run = runProgram, plain = false): Promise<Ended> {
  let ended: Ended = 'missing'
  for (let i = 0; i < 2; i++) {
    const dir = await nodeFs.promises.mkdtemp(path.join(os.tmpdir(), 'ensemble-start-'))
    try {
      const env: NodeJS.ProcessEnv = {}
      for (const [k, v] of Object.entries(process.env)) if (!/^(ENSEMBLE_|ELECTRON_)/i.test(k)) env[k] = v
      const report = path.join(dir, 'start.json')
      ended = await run(exe, [`--start-check=${report}`, ...(plain || i ? ['--disable-gpu'] : [])], { ms: 2 * MINUTE, env: { ...env, ENSEMBLE_DEMO: '1', ENSEMBLE_HIDDEN: '1', ENSEMBLE_DATA: path.join(dir, 'data') } })
      // The report is begun once there is a window (start-check.ts). Without one it was not slow: it stands still before that.
      if (ended === 'slow' && !nodeFs.existsSync(report)) ended = 'stuck'
    } finally {
      await nodeFs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined)
    }
    if (ended === 0 || ended === 'slow' || ended === START_SLOW) return ended
  }
  return ended
}

/** The window is there: the installer, which is watching for this, may finish, and the old version is no longer needed. */
export async function opened(dir: string, fs: Fs = nodeFs): Promise<void> {
  await fs.promises.rm(path.join(dir, 'first-start.txt'), { force: true, maxRetries: 10, retryDelay: 200 })
}

/** 8.10.0 is newer than 8.9.1. A pre-release word is ignored. */
export function newer(a: string, b: string): boolean {
  const n = (v: string): number[] => v.split('-')[0].split('.').map((x) => Number(x) || 0)
  const [x, y] = [n(a), n(b)]
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

const aFolder = async (fs: Fs, p: string): Promise<boolean> => fs.promises.lstat(p).then((s) => s.isDirectory() && !s.isSymbolicLink(), () => false)

/**
 * What updates left beside the app. Removes "ensemble.next" unless it is a newer version that is ready to be installed,
 * and "ensemble.old" once this version has opened. Only these two names, only real folders.
 * Pass Electron's original-fs: the ordinary one takes an .asar file inside for a folder and cannot delete it.
 */
export async function tidy(dir: string, version: string, which: 'next' | 'old', fs: Fs = nodeFs): Promise<boolean> {
  const at = `${dir}.${which}`
  if (!(await aFolder(fs, at))) return false
  if (which === 'next') {
    const said = await fs.promises.readFile(path.join(at, 'ensemble-ready.txt'), 'utf8').catch(() => '')
    if (said && newer(said.split(' ')[0], version)) return false
  } else {
    // The installer is still watching this version, or it never opened: its old one may have to come back.
    if (await fs.promises.access(path.join(dir, 'first-start.txt')).then(() => true, () => false)) return false
  }
  await fs.promises.rm(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  return true
}

/** The version that is not installed again by itself, kept across restarts until a newer one is in. */
export class HeldBack {
  private now?: Held
  /** What happened just before this start, for the person to be told. */
  news?: Held
  /** `left`: what the installer wrote down when it left everything as it was (build/setup-swap.nsh). Read once. */
  constructor(private file: string, version: string, argv: string[] = [], left?: string) {
    const undone = argv.find((a) => a.startsWith('--update-undone='))?.slice('--update-undone='.length)
    try {
      const h = JSON.parse(nodeFs.readFileSync(file, 'utf8')) as Held
      if (typeof h.version === 'string' && ['start', 'undone', 'files', 'held'].includes(h.why)) this.now = h
    } catch { /* none */ }
    if (undone && VERSION.test(undone)) this.set((this.news = { version: undone, why: 'undone' }))
    if (left) try {
      const [which, why] = nodeFs.readFileSync(left, 'utf8').trim().split(' ')
      if (VERSION.test(which) && (why === 'files' || why === 'held')) this.set((this.news = { version: which, why }))
      nodeFs.rmSync(left, { force: true })
    } catch { /* The usual: it installed. */ }
    // It, or a newer one, is what runs now.
    if (this.now && !newer(this.now.version, version)) this.set((this.news = undefined))
  }
  get(): Held | undefined {
    return this.now
  }
  set(h: Held | undefined): void {
    this.now = h
    try {
      if (h) nodeFs.writeFileSync(this.file, JSON.stringify(h))
      else nodeFs.rmSync(this.file, { force: true })
    } catch { /* It is asked again next time. */ }
  }
}
