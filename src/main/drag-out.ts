// Dragging a result out of Ensemble (10.0): onto the desktop, into a folder, a mail or another program.
// The window names a file; only a file or folder that is really there, named in full, is handed to the system.
import fs from 'node:fs'
import path from 'node:path'

/** The file to drag for what the window named, or null. */
export function draggable(raw: unknown): string | null {
  const p = typeof raw === 'string' ? raw : ''
  if (!p || !path.isAbsolute(p)) return null
  try {
    fs.statSync(p)
    return path.resolve(p)
  } catch {
    return null
  }
}
