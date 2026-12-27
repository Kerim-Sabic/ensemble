// A self-test of the parts that must survive packaging, run inside an installed or packed copy:
//   Ensemble.exe --self-test=<results.json>   (with --user-data-dir and ENSEMBLE_DATA pointing at a scratch folder)
// It indexes a small sample vault in Cortex, searches it by words, lets the embedding model download
// into the data folder, searches by words and meaning, then starts the Operator engine, checks its
// health, stops it and looks for anything left running. It writes what it saw as JSON and the app
// quits. Nothing here runs unless the flag is given; it never touches the real profile by itself.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { app } from 'electron'
import { builtBeside, THREADS } from './beside'
import { Vault, workerFile } from './vault'
import { operatorEngine } from './operator/runtime'

/** The results file, when the app was started with --self-test=<file>. */
export function selfTestTarget(argv: string[]): string | null {
  const a = argv.find((x) => x.startsWith('--self-test='))
  return a ? path.resolve(a.slice('--self-test='.length)) : null
}

const NOTES: Record<string, string> = {
  'Pricing.md': '# Pricing\n\nThe Team plan costs 29 dollars a month. Yearly billing takes 20% off.\n\nSee [[Plans]] and [[Checkout]].\n',
  'Plans.md': '# Plans\n\nStarter is free, Team is for small groups, Scale is for companies.\n\nPrices: [[Pricing]].\n',
  'Checkout.md': '# Checkout\n\nCard payments go through the payment provider. Receipts are e-mailed.\n',
  'Kitchen/Opening hours.md': '# Opening hours\n\nThe bakery opens at seven and closes at six, Monday to Saturday.\n',
  'Notes/Ideas.md': '# Ideas\n\n- A loyalty card for regulars\n- Sourdough classes on Sundays\n',
}

/** PIDs of processes whose program lives under `dir` (Windows), to find anything the engine left behind. */
function processesUnder(dir: string): { pid: number; name: string }[] {
  if (process.platform !== 'win32') return []
  try {
    const want = path.resolve(dir).toLowerCase().replace(/'/g, "''")
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith('${want}') } | ForEach-Object { "$($_.ProcessId)\t$($_.Name)" }`],
      { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
    )
    return out
      .split(/\r?\n/)
      .filter((l) => l.includes('\t'))
      .map((l) => ({ pid: Number(l.split('\t')[0]), name: l.split('\t')[1] }))
  } catch {
    return []
  }
}

const alive = (pid?: number): boolean => {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function packagedSelfTest(o: { out: string; dataDir: string; log: (kind: string, detail: unknown) => void }): Promise<boolean> {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath || ''
  const report: Record<string, unknown> = { at: new Date().toISOString(), packaged: app.isPackaged, resourcesPath: resources, dataDir: o.dataDir, electron: process.versions.electron, node: process.versions.node }
  const save = (): void => {
    fs.mkdirSync(path.dirname(o.out), { recursive: true })
    fs.writeFileSync(o.out, JSON.stringify(report, null, 2))
  }
  let ok = true
  // Without its thread a part works on, only it holds up the window: nobody would notice but by its slowness.
  const threads = Object.fromEntries(THREADS.map((t) => [t, builtBeside(t)]))
  report.threads = threads
  ok &&= Object.values(threads).every(Boolean)

  // ───── Cortex ─────
  const cortex: Record<string, unknown> = { worker: workerFile() }
  report.cortex = cortex
  const root = path.join(o.dataDir, 'selftest-vault')
  fs.rmSync(root, { recursive: true, force: true })
  for (const [rel, text] of Object.entries(NOTES)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), text)
  }
  const states: string[] = []
  let vault: Vault | null = null
  try {
    const t0 = Date.now()
    vault = new Vault(root, { dataDir: o.dataDir, onState: (s) => states.push(`${s.phase}${s.download ? ` ${Math.round(s.download.loaded / 1e6)}/${Math.round(s.download.total / 1e6)} MB` : ''}${s.error ? ` (${s.error})` : ''}`) })
    await vault.warm()
    cortex.indexedMs = Date.now() - t0
    cortex.notes = vault.info().notes
    const lexical = vault.search('pricing yearly')
    cortex.lexical = { hits: lexical.length, top: lexical[0]?.path }
    // The model downloads into the data folder on first use; wait for every chunk to have a vector.
    const t1 = Date.now()
    for (;;) {
      const s = vault.state
      if (s?.error) throw new Error(`index: ${s.error}`)
      if (s && s.model && s.total > 0 && s.vectors >= s.total) break
      if (Date.now() - t1 > 30 * 60_000) throw new Error('the model did not finish downloading and embedding in 30 minutes')
      await wait(1000)
    }
    cortex.embeddedMs = Date.now() - t1
    cortex.model = vault.state?.model
    const modelDir = path.join(o.dataDir, 'cortex', 'models')
    cortex.modelBytes = (function size(d: string): number {
      let n = 0
      for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) n += e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size
      return n
    })(modelDir)
    const hybrid = await vault.find('how much does it cost per month')
    cortex.hybrid = { mode: hybrid.mode, hits: hybrid.hits.length, top: hybrid.hits[0]?.path, note: hybrid.note }
    cortex.ok = (cortex.notes as number) === Object.keys(NOTES).length && lexical.length > 0 && hybrid.mode === 'hybrid' && hybrid.hits[0]?.path === 'Pricing.md'
  } catch (e) {
    cortex.error = (e as Error).stack || String(e)
    cortex.ok = false
  } finally {
    cortex.states = [...new Set(states)].slice(-20)
    await vault?.close().catch(() => {})
  }
  ok &&= cortex.ok === true
  save()

  // ───── Operator ─────
  const operator: Record<string, unknown> = {}
  report.operator = operator
  const runtime = path.join(resources, 'operator-runtime')
  try {
    const engine = operatorEngine({ dataDir: o.dataDir, log: (kind, detail) => o.log(kind, detail) })
    const t0 = Date.now()
    const status = await engine.start()
    operator.startMs = Date.now() - t0
    operator.status = { state: status.state, host: status.host, readyMs: status.readyMs }
    operator.health = await engine.client().health()
    operator.running = processesUnder(runtime).map((p) => p.name)
    const pid = status.pid
    await engine.stop()
    await wait(3000)
    operator.stoppedState = engine.status().state
    operator.engineAlive = alive(pid)
    operator.leftOver = processesUnder(runtime).concat(processesUnder(path.join(resources, 'operator')))
    operator.ok = status.state === 'ready' && (operator.health as { ok?: boolean })?.ok === true && (operator.running as string[]).some((n) => /postgres/i.test(n)) && operator.stoppedState === 'stopped' && !operator.engineAlive && (operator.leftOver as unknown[]).length === 0
  } catch (e) {
    operator.error = (e as Error).stack || String(e)
    operator.ok = false
  }
  ok &&= operator.ok === true
  report.ok = ok
  save()
  return ok
}
