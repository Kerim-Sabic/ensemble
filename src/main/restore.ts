import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import path from 'node:path'
import type { RewindPreview } from '@shared/types'

export const cannotRestore = (error: string): RewindPreview => ({ ok: false, files: [], added: 0, removed: 0, error })

export function foldersOverlap(a: string, b: string): boolean {
  const inside = (rel: string) => !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
  return inside(path.relative(a, b)) || inside(path.relative(b, a))
}

// The provider knows the checkpoint contents. Bind its preview to local file
// identities too, so even an edit with the same line counts invalidates it.
function versions(cwd: string, preview: RewindPreview): string {
  const files = [...preview.files].sort().map(file => {
    const full = path.resolve(cwd, file)
    const st = lstatSync(full, { bigint: true, throwIfNoEntry: false })
    if (!st) return [full, 'absent']
    if (!st.isFile()) throw new Error('Expected a regular file')
    return [full, st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].map(String)
  })
  return JSON.stringify([cwd, preview.added, preview.removed, files])
}

/** One pending preview per agent session. A failed or repeated apply cannot reuse it. */
export class RestoreGuard {
  private pending?: { turn: string; id: string; at: number; snapshot: string }

  clear(): void { this.pending = undefined }

  async run(turn: string, cwd: string, apply: boolean, id: string | undefined, rewind: (write: boolean) => Promise<RewindPreview>, available: () => boolean): Promise<RewindPreview> {
    const prior = this.pending
    this.clear()
    const stale = () => cannotRestore('The files or the checkpoint changed. Preview the restore again.')
    if (apply && (!prior || prior.turn !== turn || prior.id !== id || Date.now() - prior.at > 5 * 60_000)) return stale()
    const preview = await rewind(false)
    if (!preview.ok) return preview
    if (!preview.files.length) return apply ? stale() : preview
    if (!available()) return cannotRestore('Work started in this project. Wait for it to finish and preview again.')
    let snapshot: string
    try { snapshot = versions(cwd, preview) } catch { return cannotRestore('A file could not be checked. The restore was cancelled.') }
    if (!apply) {
      const previewId = randomUUID()
      this.pending = { turn, id: previewId, at: Date.now(), snapshot }
      return { ...preview, previewId }
    }
    if (snapshot !== prior?.snapshot) return stale()
    const result = await rewind(true)
    return result.ok && !result.files.length ? { ...result, files: preview.files } : result
  }
}
