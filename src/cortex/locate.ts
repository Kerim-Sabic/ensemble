// Where Ensemble keeps a library's index and the embedding model, so a program outside the app (the
// Cortex MCP server) opens exactly the same ones. No Electron here: this runs under plain Node or
// under Ensemble's own binary as Node (ELECTRON_RUN_AS_NODE=1).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MODELS } from './embed'

/** Ensemble's data folder on this system (the app's userData/data), unless told otherwise. */
export function defaultDataDir(): string {
  if (process.env.ENSEMBLE_DATA) return process.env.ENSEMBLE_DATA
  const home = os.homedir()
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Ensemble', 'data')
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Ensemble', 'data')
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Ensemble', 'data')
}

/** The same folder the app uses for a library's index (src/main/vault.ts indexDirFor; a check keeps them equal). */
export function indexDirFor(dataDir: string, root: string): string {
  const id = createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 10)
  return path.join(dataDir, 'cortex', 'vaults', `${path.basename(root).replace(/[^\w.-]+/g, '_') || 'vault'}-${id}`)
}

export const modelDirFor = (dataDir: string): string => path.join(dataDir, 'cortex', 'models')

/** The library the app has open, from its settings, or null. */
export function libraryFromSettings(dataDir: string): string | null {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')) as { vaultPath?: string | null }
    return typeof s.vaultPath === 'string' && s.vaultPath.trim() ? s.vaultPath : null
  } catch {
    return null
  }
}

/** The ONNX file transformers.js reads for a weight format. */
const ONNX_FILE: Record<string, string> = { fp32: 'model.onnx', q8: 'model_quantized.onnx', int8: 'model_int8.onnx', uint8: 'model_uint8.onnx', fp16: 'model_fp16.onnx', q4: 'model_q4.onnx' }

/** Whether a model's files are already on this computer (nothing is downloaded outside the app). */
export function modelOnDisk(modelDir: string, name: string): boolean {
  const spec = MODELS[name]
  if (!spec) return false
  const dir = path.join(modelDir, ...spec.repo.split('/'))
  return fs.existsSync(path.join(dir, 'tokenizer.json')) && fs.existsSync(path.join(dir, 'onnx', ONNX_FILE[spec.dtype] || 'model.onnx'))
}

/** The model the library's vectors were made with (the one with the most), read without writing; null when there are none. */
export function vectorModelOf(indexDir: string): string | null {
  const file = path.join(indexDir, 'index.sqlite')
  if (!fs.existsSync(file)) return null
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(file, { readOnly: true })
    const row = db.prepare('select model, count(*) as n from vectors group by model order by n desc limit 1').get() as { model?: string } | undefined
    return row?.model && MODELS[row.model] ? row.model : null
  } catch {
    return null
  } finally {
    db?.close()
  }
}
