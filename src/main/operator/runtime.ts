// The one Operator engine of this Ensemble process, and its place in the app's life.
// Creating it starts nothing: the Operator is off until someone turns it on (engine.start()).
import { app, safeStorage } from 'electron'
import path from 'node:path'
import { createOperatorEngine, type OperatorEngine } from './engine'
import { createOperatorSandbox, type OperatorSandbox } from './sandbox'

let engine: OperatorEngine | undefined
let computer: Required<OperatorSandbox> | undefined

type Options = { dataDir: string; log: (kind: string, detail: unknown) => void }

/**
 * The Operator's own computer (sandbox.ts). Creating it touches nothing on this PC: it is set up
 * only when someone asks for that in Settings, and started with the engine once it is set up.
 */
export function operatorComputer(options: Options): Required<OperatorSandbox> {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath || ''
  computer ??= createOperatorSandbox({
    dataDir: path.join(options.dataDir, 'operator'),
    vendorRoot: () => (app.isPackaged ? path.join(resources, 'operator') : path.join(app.getAppPath(), 'vendor', 'operator')),
    bridgeDir: () => (app.isPackaged ? path.join(resources, 'operator-bin') : path.join(app.getAppPath(), 'resources', 'operator-bin')),
    log: (line) => options.log('operator', line),
  })
  return computer
}

/** The engine. `dataDir` is Ensemble's data folder; the Operator keeps its own subfolder in it. */
export function operatorEngine(options: Options): OperatorEngine {
  engine ??= createOperatorEngine({
    dataDir: path.join(options.dataDir, 'operator'),
    log: (line) => options.log('operator', line),
    sandbox: operatorComputer(options),
    vendorRoot: app.isPackaged ? undefined : path.join(app.getAppPath(), 'vendor', 'operator'),
    runtimeRoot: app.isPackaged ? undefined : path.join(app.getAppPath(), '.operator-runtime'),
    secretBox: safeStorage.isEncryptionAvailable()
      ? { seal: (plain) => safeStorage.encryptString(plain).toString('base64'), open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')) }
      : undefined,
  })
  return engine
}

/** True while the engine, its database or its computer could still be running. */
export function operatorRunning(): boolean {
  const phase = computer?.status().phase
  return (!!engine && engine.status().state !== 'stopped') || phase === 'ready' || phase === 'starting' || phase === 'installing' || phase === 'removing'
}

/** Stops the engine, its database and its computer. Safe to call when none of them ever started. */
export async function stopOperator(): Promise<void> {
  await engine?.stop()
  // The engine stops its computer when it was running; this covers a computer that was being set up while the Operator was off.
  const phase = computer?.status().phase
  if (phase === 'ready' || phase === 'starting' || phase === 'installing' || phase === 'removing') await computer?.stop().catch(() => {})
}
