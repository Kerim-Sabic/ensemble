// What a script of a button may do while it runs: read, compute, and write in its own work folder. It reaches no address
// but those the person allowed for this button by name, starts no other program, and changes nothing of the project.
// Node and Python are held to that while they run. PowerShell and ffmpeg cannot be, so their steps are read beforehand
// (src/shared/button.ts, powershellOdd). This keeps a mistake or a planted line from getting out; it is not a wall
// against a program made to break out of its own language.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export interface Fence {
  /** The only folder it writes to. */
  work: string
  project: string
  /** The folder with the button's own scripts. */
  steps: string
  /** Addresses the person allowed. */
  reaches: string[]
}

/** Runs before the script, in its process. MAY stands for the allowed addresses. */
const NODE = String.raw`
import net from 'node:net'; import dns from 'node:dns'; import dgram from 'node:dgram'; import cp from 'node:child_process'; import wt from 'node:worker_threads'; import { syncBuiltinESMExports } from 'node:module'
const may = new Set(MAY)
const no = (what) => Object.assign(new Error('A step of a button ' + what), { code: 'EFENCE' })
const host = (h) => { const x = String(h ?? 'localhost').toLowerCase().replace(/^\[|\]$/g, ''); if (!may.has(x)) throw no('may not reach ' + x + '. Only addresses in "reaches" that the person allowed.') }
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...a) {
  const first = Array.isArray(a[0]) ? a[0][0] : a[0]
  const o = first && typeof first === 'object' ? first : typeof first === 'string' && !/^\d+$/.test(first) ? { path: first } : { host: typeof a[1] === 'string' ? a[1] : undefined }
  if (o.path) throw no('may not talk to another program.')
  host(o.host)
  return connect.apply(this, a)
}
net.Server.prototype.listen = () => { throw no('may not wait for others to connect.') }
for (const d of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) for (const k of Object.getOwnPropertyNames(d)) if (/^(lookup|lookupService|resolve\w*|reverse)$/.test(k) && typeof d[k] === 'function') { const f = d[k]; d[k] = function (...a) { host(a[0]); return f.apply(this, a) } }
for (const k of ['send', 'connect', 'bind']) dgram.Socket.prototype[k] = () => { throw no('may not send anything over the network.') }
const start = () => { throw no('may not start another program: give it a step of its own.') }
for (const k of ['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) cp[k] = start
cp.ChildProcess.prototype.spawn = start
wt.Worker = class { constructor() { throw no('may not start workers.') } }
process.binding = process._linkedBinding = () => { throw no('may not go below Node.') }
syncBuiltinESMExports()
`

const PYTHON = String.raw`
import sys, os, json, runpy
F = json.loads(sys.argv[1]); sys.argv = sys.argv[2:]
def _fence():
    real, sep, low = os.path.realpath, os.sep, os.path.normcase
    flat = lambda p: low(real(os.fsdecode(p)))
    under = lambda p, d: p == d or p.startswith(d.rstrip(sep) + sep)
    work, shut = flat(F['work']), [flat(F['project']), flat(F['steps'])]
    may, known, busy = set(F['reaches']), set(), []
    def no(what): raise PermissionError('A step of a button ' + what)
    def host(h):
        h = (h.decode() if isinstance(h, (bytes, bytearray)) else str(h or 'localhost')).lower().strip('[]')
        if h in known: return
        if h not in may: no('may not reach ' + h + '. Only addresses in "reaches" that the person allowed.')
        if not busy:
            busy.append(1)
            try:
                import socket
                known.update(str(x[4][0]).lower() for x in socket.getaddrinfo(h, None))
            except OSError: pass
            finally: busy.pop()
    def write(p):
        if isinstance(p, int) or p is None or busy: return
        busy.append(1)
        try: at = flat(p)
        except (OSError, ValueError, TypeError): return
        finally: busy.pop()
        if any(under(at, d) for d in shut) and not under(at, work): no('may only write in its work folder, not ' + str(p))
    def pair():
        f = sys._getframe(2)
        for _ in range(3):
            if f is None: return False
            if f.f_code.co_name in ('socketpair', '_fallback_socketpair') and os.path.basename(f.f_code.co_filename) == 'socket.py': return True
            f = f.f_back
        return False
    W = os.O_WRONLY | os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_TRUNC
    def hook(e, a):
        if e == 'open':
            if (isinstance(a[1], str) and any(c in a[1] for c in 'wax+')) or (not isinstance(a[1], str) and isinstance(a[2], int) and a[2] & W): write(a[0])
        elif e.startswith('socket.'):
            if e in ('socket.getaddrinfo', 'socket.gethostbyname', 'socket.gethostbyaddr'): host(a[0])
            elif e in ('socket.connect', 'socket.sendto', 'socket.sendmsg', 'socket.bind') and not pair():
                if e == 'socket.connect' and isinstance(a[1], tuple): host(a[1][0])
                else: no('may not send anything over the network.')
        elif e in ('subprocess.Popen', 'os.system', 'os.exec', 'os.spawn', 'os.posix_spawn', 'os.startfile', 'os.startfile/2', 'os.fork', 'os.forkpty', '_winapi.CreateProcess', 'pty.spawn'): no('may not start another program: give it a step of its own.')
        elif e in ('os.remove', 'os.rmdir', 'os.mkdir', 'os.truncate', 'os.chmod', 'os.utime', 'shutil.rmtree'): write(a[0])
        elif e in ('os.rename', 'os.link', 'os.symlink'): write(a[0]); write(a[1])
    sys.addaudithook(hook)
_fence(); del _fence, F
sys.path[0] = os.path.dirname(os.path.abspath(sys.argv[0]))
runpy.run_path(sys.argv[0], run_name='__main__')
`

interface Can { hold: boolean; net: boolean }
const able = new Map<string, Promise<Can>>()
/** Whether this Node can be held to a folder, asked of it once and without holding up the app. */
function nodeCan(file: string, env: NodeJS.ProcessEnv): Promise<Can> {
  let a = able.get(file)
  if (!a) {
    a = new Promise((done) => {
      execFile(file, ['--permission', '--allow-fs-read=*', '-p', "process.allowedNodeEnvironmentFlags.has('--allow-net')"], { env, encoding: 'utf8', windowsHide: true, timeout: 20_000 }, (e, out) => {
        // Only a Node that says it does not know the word goes without. One that never answered is held, and asked again.
        const said = !e || typeof e.code === 'number'
        if (!said) able.delete(file)
        done({ hold: !e || !said, net: /true/.test(out || '') })
      })
    })
    able.set(file, a)
  }
  return a
}

/** The words that start a script behind its fence, for the programs that can have one. */
export async function fenced(program: 'node' | 'python', file: string, script: string, rest: string[], f: Fence, env: NodeJS.ProcessEnv): Promise<{ args: string[]; env: Record<string, string> }> {
  // What a library puts aside goes to the work folder and leaves with it.
  const own = { TEMP: f.work, TMP: f.work, TMPDIR: f.work, NODE_OPTIONS: '', PYTHONDONTWRITEBYTECODE: '1' }
  if (program === 'python') return { args: ['-c', PYTHON, JSON.stringify(f), script, ...rest], env: own }
  const can = await nodeCan(file, env)
  const real = ((): string => { try { return fs.realpathSync.native(f.work) } catch { return f.work } })()
  const hold = can.hold ? ['--permission', '--allow-fs-read=*', ...[...new Set([f.work, real])].map((d) => `--allow-fs-write=${path.join(d, '*')}`), '--allow-addons', '--disable-warning=SecurityWarning', ...(can.net && f.reaches.length ? ['--allow-net'] : [])] : []
  return { args: [...hold, '--import', `data:text/javascript,${encodeURIComponent(NODE.replace('MAY', () => JSON.stringify(f.reaches)))}`, script, ...rest], env: own }
}

/** Git of a button only reads the project, and starts nothing the project's own settings name. */
export function gitOnlyReads(project: string, words: string[]): { args: string[]; env: Record<string, string> } {
  const plain = /^(?:log|show|diff|diff-tree|whatchanged)$/.test(words[0]) ? ['--no-ext-diff', '--no-textconv'] : []
  return {
    args: ['-C', project, '--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null/none', '-c', 'core.quotepath=false', '-c', 'log.showSignature=false', words[0], ...plain, ...words.slice(1)],
    env: { GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: 'none', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', GIT_EXTERNAL_DIFF: '' },
  }
}
