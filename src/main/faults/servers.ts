// The project's own TypeScript, kept warm in a process of its own: asked over its standard input and output, in the way
// its version speaks (up to 6 its editor server, from 7 on the language server built into it).
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export interface Diag { file: string; line: number; col: number; code: number; text: string }
export interface TsServer {
  readonly pid?: number
  /** What the server is to take these files for; undefined: no longer held, the one on the disk counts. */
  hold(files: Map<string, string | undefined>): void
  /** Errors of one file. `all` false: it belongs to no tsconfig, so only its form is judged. */
  errors(file: string, signal: AbortSignal): Promise<{ all: boolean; list: Diag[] }>
  /** Files that import it. */
  usedBy(file: string, signal: AbortSignal): Promise<string[]>
  close(): void
  readonly gone: Promise<void>
}

/** The TypeScript a file is checked with: the nearest one above it, not beyond the project (`top`). */
export function typescriptFor(file: string, top: string): { dir: string; version: string } | null {
  for (let dir = path.dirname(file), i = 0; i < 40; i++) {
    const at = path.join(dir, 'node_modules', 'typescript')
    try {
      const version = String(JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')).version)
      if (Number(version.split('.')[0]) >= 4) return { dir: at, version }
      return null
    } catch { /* not here */ }
    const up = path.dirname(dir)
    if (up === dir || path.relative(top, dir) === '') return null
    dir = up
  }
  return null
}

/** The program of version 7 and later, beside the package that names it. */
function native(dir: string): string | null {
  const name = path.join('@typescript', `typescript-${process.platform}-${process.arch}`, 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc')
  // Beside the package, or beside what a link to it leads to (pnpm).
  for (const base of [path.dirname(dir), real(dir) && path.dirname(real(dir)!), path.join(dir, 'node_modules')]) if (base && fs.existsSync(path.join(base, name))) return path.join(base, name)
  return null
}
const real = (p: string): string | null => { try { return fs.realpathSync.native(p) } catch { return null } }

/** `null`: there is none that can be asked. */
export function startServer(root: string, ts: { dir: string; version: string }, node = process.execPath): TsServer | null {
  if (Number(ts.version.split('.')[0]) >= 7) {
    const exe = native(ts.dir)
    return exe ? new Lsp(spawn(exe, ['--lsp', '--stdio'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: env() }), root) : null
  }
  const main = path.join(ts.dir, 'lib', 'tsserver.js')
  if (!fs.existsSync(main)) return null
  return new Classic(spawn(node, ['--max-old-space-size=3072', main, '--disableAutomaticTypingAcquisition', '--suppressDiagnosticEvents', '--noGetErrOnBackgroundUpdate'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: env() }), root)
}
function env(): NodeJS.ProcessEnv {
  const { NODE_OPTIONS: _n, TSS_LOG: _t, ...rest } = process.env
  return { ...rest, ELECTRON_RUN_AS_NODE: '1' }
}

/** Messages with a Content-Length line before them, both ways. */
abstract class Wire<A> {
  protected next = 1
  protected readonly open = new Map<number, (a: A | null) => void>()
  readonly gone: Promise<void>
  constructor(protected readonly child: ChildProcess, private readonly blankLine: string) {
    let buf: Buffer = Buffer.alloc(0)
    let want = -1
    child.stdout!.on('data', (d: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d
      for (;;) {
        if (want < 0) {
          const at = buf.indexOf(this.blankLine)
          if (at < 0) return
          want = Number(/Content-Length:\s*(\d+)/i.exec(buf.subarray(0, at).toString('latin1'))?.[1] ?? 0)
          buf = buf.subarray(at + this.blankLine.length)
        }
        if (buf.length < want) return
        const text = buf.subarray(0, want).toString('utf8')
        buf = buf.subarray(want)
        want = -1
        try { this.heard(JSON.parse(text)) } catch { /* not for us */ }
      }
    })
    this.gone = new Promise((r) => {
      const end = (): void => { for (const f of [...this.open.values()]) f(null); r() }
      child.once('exit', end)
      child.once('error', end)
    })
    child.stdin!.on('error', () => undefined)
    // It never keeps the app from closing, and it ends when the app does: its input ends.
    child.unref()
    for (const s of [child.stdin, child.stdout]) (s as unknown as { unref?(): void } | null)?.unref?.()
  }
  get pid(): number | undefined { return this.child.pid }
  protected abstract heard(m: any): void
  protected wait(id: number, signal?: AbortSignal): Promise<A | null> {
    return new Promise((resolve) => {
      if (this.child.exitCode !== null || signal?.aborted) return resolve(null)
      const done = (a: A | null): void => { this.open.delete(id); signal?.removeEventListener('abort', stop); resolve(a) }
      const stop = (): void => { this.stop(id); done(null) }
      signal?.addEventListener('abort', stop, { once: true })
      this.open.set(id, done)
    })
  }
  protected stop(_id: number): void { /* it finishes what it is at */ }
  close(): void {
    try { this.child.stdin!.end() } catch { /* gone */ }
    this.child.kill()
  }
}

const slash = (f: string): string => f.split(path.sep).join('/')

/** Up to version 6: tsserver. */
class Classic extends Wire<any> implements TsServer {
  constructor(child: ChildProcess, private readonly root: string) { super(child, '\r\n\r\n') }
  protected heard(m: any): void { if (m.type === 'response') this.open.get(m.request_seq)?.(m) }
  private ask(command: string, args: object, signal?: AbortSignal): Promise<any> {
    const seq = this.next++
    this.child.stdin!.write(`${JSON.stringify({ seq, type: 'request', command, arguments: args })}\n`)
    return this.wait(seq, signal)
  }
  hold(files: Map<string, string | undefined>): void {
    const openFiles: object[] = [], closedFiles: string[] = []
    for (const [f, text] of files) if (text === undefined) closedFiles.push(slash(f)); else openFiles.push({ file: slash(f), fileContent: text, projectRootPath: slash(this.root) })
    void this.ask('updateOpen', { openFiles, closedFiles })
  }
  async errors(file: string, signal: AbortSignal): Promise<{ all: boolean; list: Diag[] }> {
    const args = { file: slash(file), includeLinePosition: true }
    const [info, form] = await Promise.all([this.ask('projectInfo', { file: slash(file), needFileNameList: false }, signal), this.ask('syntacticDiagnosticsSync', args, signal)])
    const all = !!info?.body?.configFileName && /\.json$/.test(info.body.configFileName)
    const more = all ? await this.ask('semanticDiagnosticsSync', args, signal) : null
    const list = [...(form?.body || []), ...(more?.body || [])].filter((d: any) => d.category === 'error')
      .map((d: any) => ({ file, line: d.startLocation?.line ?? 1, col: d.startLocation?.offset ?? 1, code: d.code, text: String(d.message) }))
    return { all, list }
  }
  async usedBy(file: string, signal: AbortSignal): Promise<string[]> {
    const a = await this.ask('fileReferences', { file: slash(file) }, signal)
    return [...new Set<string>((a?.body?.refs || []).map((r: any) => path.resolve(r.file)))]
  }
}

/** From version 7 on: the language server protocol. */
class Lsp extends Wire<any> implements TsServer {
  private readonly held = new Map<string, number>()
  private readonly ready: Promise<unknown>
  private watcher?: fs.FSWatcher
  private changed = new Map<string, number>()
  constructor(child: ChildProcess, root: string) {
    super(child, '\r\n\r\n')
    const uri = pathToFileURL(root).href
    this.ready = this.ask('initialize', {
      processId: process.pid, rootUri: uri, workspaceFolders: [{ uri, name: 'project' }],
      capabilities: { textDocument: { diagnostic: { relatedDocumentSupport: false } }, workspace: { didChangeWatchedFiles: { dynamicRegistration: true } }, general: { positionEncodings: ['utf-16'] } },
    }).then(() => this.tell('initialized', {}))
    // This server does not look at the disk by itself: what changes there is passed on.
    try {
      this.watcher = fs.watch(root, { recursive: true, persistent: false }, (_e, name) => {
        if (!name || /(?:^|[\\/])(?:\.git|dist|build|out|coverage)[\\/]/.test(name) || !/\.(?:[cm]?[jt]sx?|json)$/.test(name) || this.changed.size > 5000) return
        this.changed.set(path.join(root, name), 1)
      })
      this.watcher.on('error', () => this.watcher?.close())
    } catch { /* a folder that cannot be watched */ }
  }
  protected heard(m: any): void {
    if (m.id !== undefined && m.method) return this.write({ jsonrpc: '2.0', id: m.id, result: m.method === 'workspace/configuration' ? (m.params?.items || []).map(() => null) : null })
    if (m.id !== undefined) this.open.get(m.id)?.(m)
  }
  private write(m: object): void {
    const text = JSON.stringify(m)
    this.child.stdin!.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`)
  }
  private tell(method: string, params: object): void { this.write({ jsonrpc: '2.0', method, params }) }
  private ask(method: string, params: object, signal?: AbortSignal): Promise<any> {
    const id = this.next++
    this.write({ jsonrpc: '2.0', id, method, params })
    return this.wait(id, signal)
  }
  protected override stop(id: number): void { this.tell('$/cancelRequest', { id }) }
  hold(files: Map<string, string | undefined>): void {
    void this.ready.then(() => {
      if (this.changed.size) {
        const changes = [...this.changed.keys()].map((f) => ({ uri: pathToFileURL(f).href, type: fs.existsSync(f) ? 2 : 3 }))
        this.changed.clear()
        // One that is new counts as made: told both ways it is right for either.
        this.tell('workspace/didChangeWatchedFiles', { changes: changes.flatMap((c) => (c.type === 2 ? [{ ...c, type: 1 }, c] : [c])) })
      }
      for (const [f, text] of files) {
        const uri = pathToFileURL(f).href
        const version = this.held.get(f)
        if (text === undefined) { if (version !== undefined) { this.held.delete(f); this.tell('textDocument/didClose', { textDocument: { uri } }) } continue }
        this.held.set(f, (version ?? 0) + 1)
        if (version === undefined) this.tell('textDocument/didOpen', { textDocument: { uri, languageId: /x$/.test(f) ? 'typescriptreact' : /\.[cm]?js$/.test(f) ? 'javascript' : 'typescript', version: 1, text } })
        else this.tell('textDocument/didChange', { textDocument: { uri, version: version + 1 }, contentChanges: [{ text }] })
      }
    })
  }
  async errors(file: string, signal: AbortSignal): Promise<{ all: boolean; list: Diag[] }> {
    await this.ready
    const textDocument = { uri: pathToFileURL(file).href }
    const [info, a] = await Promise.all([this.ask('custom/projectInfo', { textDocument }, signal), this.ask('textDocument/diagnostic', { textDocument }, signal)])
    const all = /\.json$/.test(info?.result?.configFilePath || info?.result?.configFileName || '')
    const list = (a?.result?.items || []).filter((d: any) => (d.severity ?? 1) === 1 && (all || (d.code >= 1000 && d.code < 2000)))
      .map((d: any) => ({ file, line: d.range.start.line + 1, col: d.range.start.character + 1, code: Number(d.code), text: String(d.message) }))
    return { all, list }
  }
  async usedBy(): Promise<string[]> { return [] }
  override close(): void { this.watcher?.close(); super.close() }
}
