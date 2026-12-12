// The A/B driver: every case, on two builds of Ensemble, in alternating order, N trials. Each
// arm is a checkout folder (the main checkout for one arm, a worktree for another
// branch) with its own node_modules. Each attempt runs in a process of its own, built from that
// checkout, so the arms never share code. Real accounts: this spends allowance.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import type { ReplaySet } from './types'

const EXTERNALS = ['electron', '@anthropic-ai/claude-agent-sdk', '@openai/codex-sdk', 'zod', '@modelcontextprotocol/sdk/server/mcp.js', '@modelcontextprotocol/sdk/server/streamableHttp.js', '@modelcontextprotocol/sdk/client/index.js', '@modelcontextprotocol/sdk/client/stdio.js', '@modelcontextprotocol/sdk/client/streamableHttp.js', '@modelcontextprotocol/sdk/client/sse.js']

/** Builds the one-attempt program for an arm inside its checkout; returns the file to run. */
export function buildArm(armDir: string, harness: string): string {
  const slash = (p: string): string => path.resolve(p).split(path.sep).join('/')
  const outDir = path.join(armDir, 'out', 'replay-harness')
  fs.mkdirSync(outDir, { recursive: true })
  const entry = path.join(outDir, 'arm-entry.ts')
  const src = fs.readFileSync(path.join(harness, 'scripts', 'replay', 'arm-entry.ts'), 'utf8').replace(/__HUB__/g, `${slash(armDir)}/src/main/hub`).replace(/__HARNESS__/g, slash(harness))
  fs.writeFileSync(entry, src)
  const rolldown = path.join(armDir, 'node_modules', 'rolldown', 'bin', 'cli.mjs')
  const args = [entry, '--platform', 'node', '--format', 'esm', '--dir', outDir, ...EXTERNALS.flatMap((e) => ['--external', e])]
  execFileSync(process.execPath, [rolldown, ...args], { cwd: armDir, stdio: 'inherit' })
  return path.join(outDir, 'arm-entry.js')
}

export interface AbOptions {
  cases: string
  out: string
  arms: { label: string; dir: string }[]
  trials: number
  only?: string[]
  minutes: number
  model?: string
  /** Keep each arm's team to one provider's accounts (claude, chatgpt). */
  provider?: string
  harness: string
  /** For the checks: run each attempt with this instead of a built program. */
  runOne?: (arm: { label: string; dir: string }, args: string[]) => Promise<void>
}

/** Runs every case on both arms, alternating which goes first, and appends each attempt to `out`. */
export async function abRun(o: AbOptions): Promise<void> {
  // Both child processes must read and write the same files even with relative CLI paths.
  o = { ...o, cases: path.resolve(o.cases), out: path.resolve(o.out), arms: o.arms.map(a => ({ ...a, dir: path.resolve(a.dir) })) }
  if (!Number.isSafeInteger(o.trials) || o.trials < 1 || !Number.isFinite(o.minutes) || o.minutes <= 0) throw new Error('Invalid replay budget')
  if (o.arms.length !== 2 || new Set(o.arms.map(a => a.label)).size !== 2) throw new Error('Use two distinct arm labels')
  const set = JSON.parse(fs.readFileSync(o.cases, 'utf8')) as ReplaySet
  const cases = set.cases.filter((c) => !o.only?.length || o.only.includes(c.id))
  if (!cases.length || o.only?.some(id => !cases.some(c => c.id === id))) throw new Error('Missing replay cases')
  if (fs.statSync(o.out, { throwIfNoEntry: false })?.size) throw new Error('Use a new results file for each comparison')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-replay-'))
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true })
  const programs = new Map<string, string>()
  if (!o.runOne) for (const arm of o.arms) programs.set(arm.label, buildArm(arm.dir, o.harness))
  console.log(`${cases.length} cases × ${o.trials} trials × ${o.arms.length} arms = ${cases.length * o.trials * o.arms.length} attempts. Results: ${o.out}`)
  for (let t = 0; t < o.trials; t++) {
    for (let i = 0; i < cases.length; i++) {
      // Alternate which arm goes first, so neither gets the warmer caches or the quieter hour every time.
      const flip = (t + i) % 2 === 1
      const order = flip ? [...o.arms].reverse() : o.arms
      for (let k = 0; k < order.length; k++) {
        const arm = order[k]
        const args = ['--cases', o.cases, '--id', cases[i].id, '--arm', arm.label, '--trial', String(t), '--order', String(k), '--minutes', String(o.minutes), '--work', work, '--out', o.out, ...(o.model ? ['--model', o.model] : []), ...(o.provider ? ['--provider', o.provider] : [])]
        const before = fs.statSync(o.out, { throwIfNoEntry: false })?.size ?? 0
        const label = `${cases[i].id} / ${arm.label} / trial ${t}`
        if (o.runOne) await o.runOne(arm, args)
        else {
          const child = spawnSync(process.execPath, [programs.get(arm.label)!, ...args], { cwd: arm.dir, stdio: 'inherit' })
          if (child.error || child.status !== 0) throw new Error(`${label} stopped: ${child.error?.message || child.signal || child.status}`)
        }
        // A missing or misplaced result must never disappear from the denominator.
        const size = (fs.statSync(o.out, { throwIfNoEntry: false })?.size ?? 0) - before
        if (size <= 0) throw new Error(`No result for ${label}`)
        const fd = fs.openSync(o.out, 'r')
        try {
          const data = Buffer.alloc(size)
          fs.readSync(fd, data, 0, size, before)
          const row = JSON.parse(data.toString('utf8'))
          if (row?.arm !== arm.label || row.caseId !== cases[i].id || row.trial !== t || row.order !== k || typeof row.verified !== 'boolean') {
            throw new Error(`Wrong result for ${label}`)
          }
        } finally {
          fs.closeSync(fd)
        }
      }
    }
  }
  fs.rmSync(work, { recursive: true, force: true })
}
