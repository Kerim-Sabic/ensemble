// Who answers at a port of this computer, and since when. Nothing is ended here: this only says whether a program is
// surely the one a chat started.
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'

const win = process.platform === 'win32'
const SYSTEM = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')

function said(program: string, args: string[], ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    const p = spawn(program, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const end = (v: string | null): void => { clearTimeout(t); resolve(v) }
    const t = setTimeout(() => { p.kill(); end(null) }, ms)
    p.stdout.on('data', (d: Buffer) => { if (out.length < 4_000_000) out += d.toString('latin1') })
    p.on('error', () => end(null))
    p.on('close', () => end(out))
  })
}

const ASK: [string, string[]] = win ? [path.join(SYSTEM, 'NETSTAT.EXE'), ['-ano']] : ['lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn']]
function portsIn(out: string): Map<number, number> | null {
  const found = new Map<number, number>()
  if (win) {
    // The word for the state is in the language of Windows. A line with nobody at the other end is one that waits.
    for (const m of out.matchAll(/^\s*TCP\s+\S+:(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s+\S+\s+(\d+)\s*$/gm)) found.set(Number(m[1]), Number(m[2]))
  } else {
    let pid = 0
    for (const line of out.split('\n')) {
      if (line[0] === 'p') pid = Number(line.slice(1))
      const port = line[0] === 'n' && Number(/:(\d+)$/.exec(line)?.[1])
      if (port && pid) found.set(port, pid)
    }
  }
  return found.size ? found : null
}

/** The ports of this computer that a program waits at, each with the program's number. Null when it cannot be told. */
export const listening = async (): Promise<Map<number, number> | null> => portsIn((await said(...ASK, 8_000)) || '')
/** The same while the app closes, when nothing waits for an answer any more. */
export const listeningNow = (): Map<number, number> | null => portsIn(spawnSync(...ASK, { windowsHide: true, encoding: 'latin1', timeout: 4_000 }).stdout || '')

/** When these programs began (ms), those that are there. On Windows this takes a second or more: only asked when it matters. */
export async function began(pids: number[]): Promise<Map<number, number>> {
  const ids = [...new Set(pids)].filter((p) => Number.isInteger(p) && p > 4)
  const found = new Map<number, number>()
  if (!ids.length) return found
  if (win) {
    const out = await said(path.join(SYSTEM, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      `Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.StartTime.ToFileTimeUtc())" }`], 30_000)
    // Windows counts from 1601, in tenths of a microsecond.
    for (const m of (out || '').matchAll(/^(\d+) (\d+)\s*$/gm)) found.set(Number(m[1]), Number(BigInt(m[2]) / 10_000n) - 11_644_473_600_000)
  } else {
    const out = await said('ps', ['-o', 'pid=,lstart=', '-p', ids.join(',')], 8_000)
    for (const m of (out || '').matchAll(/^\s*(\d+)\s+(.+?)\s*$/gm)) if (Date.parse(m[2])) found.set(Number(m[1]), Date.parse(m[2]))
  }
  return found
}
