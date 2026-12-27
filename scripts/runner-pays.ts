// Does the engine room pay? The kind of work the records of agents show most: a piece of work, a command everything after
// it depends on, the next piece. Real commands and the real engine; the model is not there, its times are the recorded ones.
//
//   npm run runner:pays
//
// Measured here: when an agent hears of the end of its command, the three ways it can wait. Then worked out from it: a
// job of 200 such rounds with the recorded lengths. Only time is counted: nothing here says that the work is better.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findShell } from '../src/main/engine/keeper'
import type { AgentSession } from '../src/main/session'
import { small } from './checks/runner10-kit'

/** From the records after 9.0 (1,448 waits in a row, times only): seconds from the first wait to the last one's end, at the 10th, 25th, 50th, 75th, 90th percent. */
const WAITED = [22, 49, 117, 272, 679]
/** What a model needs between two waits, in seconds (the median there). */
const STEP = 4.5
/** Of all hours asleep, those in a plain sleep; the rest is a loop that looks every few seconds. */
const PLAIN = 37 / 83
/** The share of an agent's time asleep after 9.0. */
const ASLEEP = 0.27

const root = path.join(os.tmpdir(), `ensemble-auto-pays ${process.pid}`)
const now = (): number => performance.now()
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const shell = findShell()!
const sh = (command: string, cwd: string): Promise<void> => new Promise((r) => spawn(process.platform === 'win32' ? path.join(path.dirname(shell.perl), 'bash.exe') : shell.shell, ['-c', command], { cwd, windowsHide: true, stdio: 'ignore', env: { ...process.env, ...shell.env } }).on('close', () => r()))

/** 9.0: the command in the background with its log, and the agent sleeps and looks, again and again. */
async function slept(secs: number, loop: boolean, dir: string): Promise<{ heard: number; steps: number }> {
  const log = `${loop ? 'loop' : 'plain'}-${secs}.txt`
  const t0 = now()
  void sh(`sleep ${secs}; echo done > ${log}`, dir)
  for (let steps = 1; ; steps++) {
    await wait(STEP * 1000)
    await sh(loop ? `for i in $(seq 22); do [ -e ${log} ] && break; sleep 5; done` : 'sleep 60', dir)
    if (fs.existsSync(path.join(dir, log))) return { heard: (now() - t0) / 1000 - secs, steps }
  }
}

async function main(): Promise<void> {
  const dir = path.join(root, 'work')
  const s = small(path.join(root, 'data'), dir)
  s.runs.times.tick = 1000
  const lengths = [12, 27, 41, 58, 73]
  const called = async (secs: number): Promise<{ heard: number; steps: number }> => {
    const id = `agent${secs}`
    const session = { chat: s.engine.host.chat('c1'), account: { id, provider: 'claude', permission: 'auto', enabled: true } } as unknown as AgentSession
    const t0 = now()
    const said = String(await s.runs.run(session, { command: `sleep ${secs}`, what: 'Tests' } as never))
    if (!/You are called when it ends/.test(said)) return { heard: (now() - t0) / 1000 - secs, steps: 1 }
    while (!s.woken.some((w) => w.agentId === id)) await wait(20)
    return { heard: (now() - t0) / 1000 - secs, steps: 1 }
  }
  s.rights = { ...s.rights, accounts: lengths.map((n) => `agent${n}`) }
  const [plain, loop, engine] = await Promise.all([
    Promise.all(lengths.map((n) => slept(n, false, dir))),
    Promise.all(lengths.map((n) => slept(n, true, dir))),
    Promise.all(lengths.map(called)),
  ])
  const f = (n: number): string => n.toFixed(1)
  console.log('seconds from the end of the command until the agent hears of it (model steps spent on waiting)')
  lengths.forEach((n, i) => console.log(`  a command of ${n} s: sleeping ${f(plain[i]!.heard)} (${plain[i]!.steps}) · looking in a loop ${f(loop[i]!.heard)} (${loop[i]!.steps}) · engine ${f(engine[i]!.heard)} (${engine[i]!.steps})`))

  // The job, from what was just measured: lengths in between are drawn along a straight line between the percentiles.
  const own = engine.reduce((a, x) => a + x.heard, 0) / engine.length
  let seed = 10
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  const at = [0.1, 0.25, 0.5, 0.75, 0.9]
  const draw = (): number => {
    const p = Math.min(0.9, Math.max(0.1, rand()))
    const i = Math.max(1, at.findIndex((a) => a >= p))
    return WAITED[i - 1]! + ((p - at[i - 1]!) / (at[i]! - at[i - 1]!)) * (WAITED[i]! - WAITED[i - 1]!)
  }
  let before = 0; let after = 0; let steps = 0; let asleep = 0
  const rounds = 200
  for (let i = 0; i < rounds; i++) {
    const waited = draw()
    // What was waited is over the command's own length by what the sleeping added.
    const plainly = rand() < PLAIN
    const each = plainly ? 60 : 110
    const n = Math.max(1, Math.ceil(waited / (each + STEP)))
    const extra = plainly ? Math.min(waited * 0.8, (each + STEP) * rand()) : 2.5
    before += waited; steps += n; asleep += waited - n * STEP * (n > 1 ? 1 : 0)
    after += waited - extra + own
  }
  const work = asleep / ASLEEP - before
  const pc = (n: number): string => `${(n * 100).toFixed(1)} %`
  console.log(`a job of ${rounds} rounds in which everything depends on each command:`)
  console.log(`  9.0      ${f((work + before) / 3600)} h, asleep ${pc(asleep / (work + before))}, ${steps} model steps only to wait`)
  console.log(`  engine   ${f((work + after) / 3600)} h, asleep 0 %, ${rounds} model steps to be called; nobody at work while a command runs ${pc(after / (work + after))}`)
  console.log(`  shorter by ${pc(1 - (work + after) / (work + before))}`)
  for (const share of [0.25, 0.5]) console.log(`  if other work of the same job fills ${share * 100} % of the wait: shorter by ${pc(1 - (work + after * (1 - share)) / (work + before))}`)
  s.engine.dispose?.()
}
main().then(async () => { await wait(500); fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); process.exit(0) }, (e) => { console.error(e); process.exit(1) })
