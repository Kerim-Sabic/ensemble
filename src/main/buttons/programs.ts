// The programs a saved step may start, as they are on this computer. Only what is really there counts: Windows keeps an
// empty "python.exe" on the PATH that opens a shop instead.
import fs from 'node:fs'
import path from 'node:path'

const NAMES: Record<string, string[]> = { python: ['python', 'python3'], powershell: ['powershell', 'pwsh'] }

function find(name: string, env: NodeJS.ProcessEnv): string | undefined {
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  for (const n of NAMES[name] || [name])
    for (const d of dirs) {
      const file = path.join(d, process.platform === 'win32' ? `${n}.exe` : n)
      try {
        if (fs.statSync(file).size > 0) return file
      } catch { /* not in this folder */ }
    }
  return undefined
}

export function program(name: string, env: NodeJS.ProcessEnv = process.env): { file: string; env?: Record<string, string> } | undefined {
  const file = find(name, env)
  if (file) return { file }
  // The app carries Node with it, so a computer without one can still run a script.
  return name === 'node' ? { file: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } } : undefined
}
