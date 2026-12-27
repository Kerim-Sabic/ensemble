// Ends a program behind the app's back, with all it started: what a task manager, a crash or a full memory does.
import { execFileSync } from 'node:child_process'

export function endTree(pid: number): void {
  if (process.platform === 'win32') return void execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/).map(Number))
  if (!rows.some(([p]) => p === pid)) throw new Error(`no process ${pid}`)
  const all = [pid]
  for (let i = 0; i < all.length; i++) for (const [p, of] of rows) if (of === all[i] && !all.includes(p)) all.push(p)
  // The first one first: a keeper that saw its command end would still write that down.
  for (const p of all) try { process.kill(p, 'SIGKILL') } catch { /* it ended meanwhile */ }
}
