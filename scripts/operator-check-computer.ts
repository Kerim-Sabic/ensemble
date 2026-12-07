// The Operator's computer from a terminal, for development: sets the REAL guest up on this PC,
// shows its state, runs the engine with it, stops or removes it. It only ever touches the guest
// named ensemble-operator-<hash>; Docker Desktop and other WSL systems are left alone. Never the
// installed Ensemble app.
//   pnpm operator:computer status | setup | engine | tools | stop | remove
//     --root <folder>         where the guest lives (default D:/Ensemble/operator-computer)
//     --data <folder>         the Operator's data folder for this run (default: ensemble-operator-check in the system's temp folder, or ENSEMBLE_OPERATOR_DATA)
//     --engine-root <folder>  a checkout whose vendor/operator has its packages and .operator-runtime its PostgreSQL (default: this one)
//     --cancel-after <s>      with setup: cancel that many seconds in

//   engine: starts the real engine with the computer, asks it for a picture of its browser, stops both.
//   tools:  calls the workspace and the browser through the engine's own code, with no model (opens a page, saves a picture).
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createOperatorEngine } from '../src/main/operator/engine'
import { createOperatorSandbox } from '../src/main/operator/sandbox'
import { computerLine } from '../src/shared/operator-computer'

const arg = (k: string): string | undefined => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : undefined)
const stamp = (): string => new Date().toISOString().slice(11, 19)
const say = (line: string): void => console.log(`[${stamp()}] ${line}`)
const repo = process.cwd()
const data = arg('data') || process.env.ENSEMBLE_OPERATOR_DATA || path.join(os.tmpdir(), 'ensemble-operator-check', 'operator-data')
const engineRoot = arg('engine-root') || repo
const electron = path.join(repo, 'node_modules', 'electron', 'dist', 'electron.exe')
const sandbox = createOperatorSandbox({
  dataDir: data,
  installRoot: arg('root'),
  vendorRoot: () => path.join(repo, 'vendor', 'operator'),
  bridgeDir: () => path.join(repo, 'resources', 'operator-bin'),
  log: say,
})
let last = ''
sandbox.onStatus((s) => {
  const line = `${s.phase}: ${computerLine(s)}`
  if (line !== last) say((last = line))
})

/** `docker ...` in the guest, through the same bridge and environment the engine gets. */
function docker(args: string[]): string {
  const env = { SYSTEMROOT: process.env.SYSTEMROOT, USERPROFILE: process.env.USERPROFILE, LOCALAPPDATA: process.env.LOCALAPPDATA, ...sandbox.environment() } as NodeJS.ProcessEnv
  const r = spawnSync('docker', args, { env, encoding: 'utf8', shell: false, timeout: 60_000 })
  return `${r.stdout || ''}${r.stderr || ''}`.trim()
}

/** The workspace and the browser, called through the engine's own code on Electron's Node. With a thread, the page opens as that engine's browser and stays open. */
async function tools(engineThread?: string): Promise<number> {
  const names = sandbox.launchEnvironment()
  const env = { SYSTEMROOT: process.env.SYSTEMROOT, USERPROFILE: process.env.USERPROFILE, LOCALAPPDATA: process.env.LOCALAPPDATA, ...sandbox.environment(), ELECTRON_RUN_AS_NODE: '1' } as NodeJS.ProcessEnv
  const args = [path.join(repo, 'scripts', 'operator-check-computer-tools.mjs'), path.join(engineRoot, 'vendor', 'operator'), names.WORKSPACE_CONTAINER, names.BROWSER_CONTAINER, path.dirname(data), arg('url') || 'https://example.com/']
  const child = spawn(electron, engineThread ? [...args, path.resolve(data), engineThread] : args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let text = ''
  child.stdout.on('data', (d: Buffer) => (text += d.toString()))
  child.stderr.on('data', (d: Buffer) => (text += d.toString()))
  const exit = await new Promise<number>((resolve) => child.on('exit', (c) => resolve(c ?? 1)))
  for (const line of text.split(/\r?\n/).filter(Boolean)) say(line.startsWith('TOOLS ') ? JSON.stringify(JSON.parse(line.slice(6)), null, 1) : line.slice(0, 400))
  return exit
}

const command = process.argv[2] || 'status'
let code = 0
try {
  say(JSON.stringify(await sandbox.refresh()))
  if (command === 'setup') {
    // --cancel-after <seconds>: press Cancel that long into the setup, to see what a cancel leaves behind.
    const cancelAfter = Number(arg('cancel-after'))
    if (cancelAfter > 0)
      setTimeout(() => {
        say(`cancel, ${cancelAfter} s in (${sandbox.status().message || sandbox.status().phase})`)
        sandbox.cancel()
      }, cancelAfter * 1000)
    await sandbox.ensure()
    say(`environment ${JSON.stringify({ ...sandbox.environment(), ...sandbox.launchEnvironment() })}`)
    // Left running: the next `setup` or the engine finds it up. `stop` shuts it down.
  } else if (command === 'stop') {
    await sandbox.stop()
  } else if (command === 'remove') {
    await sandbox.remove()
  } else if (command === 'engine') {
    // The engine starts first, with the computer not yet up, as in the app: it must learn of it when it is ready.
    const engine = createOperatorEngine({
      dataDir: data,
      vendorRoot: path.join(engineRoot, 'vendor', 'operator'),
      runtimeRoot: path.join(engineRoot, '.operator-runtime'),
      host: 'child-process',
      electronBinary: electron,
      sandbox,
      log: (line) => say(`engine: ${line}`),
      startTimeoutMs: 150_000,
    })
    try {
      const started = await engine.start()
      say(`engine ${started.state} after ${started.readyMs} ms; computer ${sandbox.status().phase}`)
      const client = engine.client()
      const state = await client.state()
      say(`engine health ${JSON.stringify(await client.health())}; model connected: ${state.configuration.llmReady}`)
      const sent = await client.send({ text: 'Open example.com' }).then(
        () => 'accepted',
        (e: { code?: string }) => e.code,
      )
      say(`a brief without a model: ${sent}`)
      for (let i = 0; i < 600 && !sandbox.ready(); i++) await new Promise((r) => setTimeout(r, 500))
      say(`computer ${sandbox.status().phase}`)
      say(`containers:\n${docker(['ps', '--format', '{{.Names}}\t{{.Image}}\t{{.Status}}'])}`)
      // The engine asks its browser for a picture: engine → docker bridge → guest → browser container.
      const shot = async (label: string): Promise<boolean> => {
        const began = Date.now()
        const image = await client.browserScreen!()
        const file = path.join(path.dirname(data), 'engine-browser-screen.png')
        if (image) fs.writeFileSync(file, image)
        say(`engine GET /api/browser/screen (${label}): ${image ? `${image.length} bytes, ${Buffer.from(image.subarray(1, 4)).toString()} → ${file}` : 'the browser answered, no page open (404)'} in ${Date.now() - began} ms`)
        return !!image
      }
      await shot('before any page')
      // No model is connected, so a page is opened in the engine's browser from outside (same data folder, same thread), then the engine is asked again.
      code = await tools(state.threadId)
      if (!(await shot('after opening the page'))) code = 1
    } finally {
      await engine.stop()
      say(`engine ${engine.status().state}; computer ${sandbox.status().phase}`)
    }
  } else if (command === 'tools') {
    await sandbox.ensure()
    code = await tools()
  }
  say(`done: ${JSON.stringify(sandbox.status())}`)
  process.exit(code)
} catch (e) {
  say(`FAILED: ${(e as Error).message}`)
  process.exit(1)
}
