import fs from 'node:fs'
import path from 'node:path'

/** Every thread that is built beside the program (electron.vite.config.ts). */
export const THREADS = ['cortex-worker', 'code-worker', 'docs-worker', 'find-worker', 'undo-worker', 'rehearse-worker', 'storage-worker', 'records-worker', 'stay-worker', 'differ-worker', 'why-worker', 'joins-worker'] as const

/**
 * The built thread of that name, beside this program, when it was built with one. What is read later (`await import`)
 * lies in a folder of its own within the program's, chunks/, and so does whatever it shares with the rest: so the
 * folder above is looked in as well. Nobody else asks where they lie (scripts/checks/swift100.ts holds that).
 */
export function builtBeside(name: (typeof THREADS)[number], here: string | undefined = import.meta.dirname): string | null {
  if (!here) return null
  for (const dir of [here, path.dirname(here)]) for (const end of ['js', 'mjs']) {
    const p = path.join(dir, `${name}.${end}`)
    if (fs.existsSync(p)) return p
  }
  return null
}
