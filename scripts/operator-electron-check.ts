// Runs INSIDE Electron (started by pnpm operator-check, never the installed Ensemble app): proves the
// engine runs as a real Electron utility process, on the Node that ships in Electron, and that the
// vault key is sealed with safeStorage. Prints one JSON line starting with "OPERATOR-ELECTRON ".
import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createOperatorEngine } from '../src/main/operator'
import { measure, postgresProcesses } from './checks/operator'

const repo = process.env.ENSEMBLE_REPO || process.cwd()
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-electron-'))
app.setPath('userData', path.join(dataDir, 'profile'))
app.disableHardwareAcceleration()
const out: Record<string, unknown> = { electron: process.versions.electron, node: process.versions.node }

async function main() {
  await app.whenReady()
  const lines: string[] = []
  const engine = createOperatorEngine({
    dataDir: path.join(dataDir, 'operator'),
    vendorRoot: path.join(repo, 'vendor', 'operator'),
    runtimeRoot: path.join(repo, '.operator-runtime'),
    host: 'utility-process',
    log: (line) => lines.push(line),
    secretBox: safeStorage.isEncryptionAvailable()
      ? { seal: (plain) => safeStorage.encryptString(plain).toString('base64'), open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')) }
      : undefined,
  })
  try {
    const status = await engine.start()
    out.host = status.host
    out.state = status.state
    out.readyMs = status.readyMs
    out.health = (await engine.client().health()).ok
    out.state2 = (await engine.client().state()).configuration.llmReady
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const weight = measure(status.pid!, path.join(repo, '.operator-runtime', 'postgres'))
    Object.assign(out, { engineMb: weight.engineMb, enginePrivateMb: weight.enginePrivateMb, pgMb: weight.pgMb, pgPrivateMb: weight.pgPrivateMb, pgCount: weight.pgCount, remote: weight.remote })
    const identity = JSON.parse(fs.readFileSync(path.join(dataDir, 'operator', 'identity.json'), 'utf8')) as { sealed: boolean; vaultKey: string }
    out.sealed = identity.sealed
    out.keyNotPlain = Buffer.from(identity.vaultKey, 'base64').length !== 32
    await engine.stop()
    out.stopped = engine.status().state
    out.postgresLeft = postgresProcesses(path.join(repo, '.operator-runtime', 'postgres'))
    out.ok = true
  } catch (error) {
    out.ok = false
    out.error = (error as Error).message
    out.log = lines.slice(-10)
    await engine.stop().catch(() => {})
  }
  console.log('OPERATOR-ELECTRON ' + JSON.stringify(out))
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true })
      break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }
  app.exit(out.ok ? 0 : 1)
}
void main()
