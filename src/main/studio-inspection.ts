import { createHash } from 'node:crypto'
import fs from 'node:fs'
import type { CutProbe } from '../shared/studio-inspection'
import { VIDEO_EXT } from '../shared/tools'
import { probeTimeline, refusePath } from './film-scan'

/** Check the open handle and the path. A replacement can have the same size and modification time. */
export function cutRevision(stat: fs.BigIntStats): string {
  return createHash('sha256').update([stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/')).digest('hex')
}

function localVideo(path: string): boolean {
  return typeof path === 'string' && path.length <= 4096 && VIDEO_EXT.test(path) && !refusePath(path) &&
    !(process.platform === 'win32' && path.slice(2).includes(':'))
}

/** Use the checked handle for the entire byte range even if a new export replaces its path. */
export async function openCut(path: string, revision: string) {
  if (!localVideo(path) || !/^[a-f0-9]{64}$/.test(revision)) return
  const real = await fs.promises.realpath(path)
  if (!localVideo(real)) return
  const stat = await fs.promises.stat(real, { bigint: true })
  if (!stat.isFile() || cutRevision(stat) !== revision) return
  const file = await fs.promises.open(real, 'r')
  const current = await file.stat({ bigint: true }).catch(() => undefined)
  if (current?.isFile() && cutRevision(current) === revision) return { file, size: Number(current.size) }
  await file.close()
}

export async function inspectCut(path: string, signal: AbortSignal, recheck: boolean): Promise<CutProbe> {
  const invalid = { ok: false, error: 'Choose a video file on this computer.' } as const
  const changed = { ok: false, error: 'The cut changed during inspection. Reload it to check the new version.' } as const
  if (!localVideo(path)) return invalid
  signal.throwIfAborted()
  const real = await fs.promises.realpath(path)
  if (!localVideo(real)) return invalid
  const stat = await fs.promises.stat(real, { bigint: true })
  if (!stat.isFile() || stat.size <= 0n) return invalid
  const revision = cutRevision(stat)
  const file = await fs.promises.open(real, 'r')
  try {
    if (cutRevision(await file.stat({ bigint: true })) !== revision) return changed
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(512 * 1024)
    let size = 0n
    while (size < stat.size) {
      signal.throwIfAborted()
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null)
      if (!bytesRead) return changed
      hash.update(buffer.subarray(0, bytesRead))
      size += BigInt(bytesRead)
    }
    signal.throwIfAborted()
    const timing = recheck ? undefined : await probeTimeline(real, signal, true)
    if (size !== stat.size || cutRevision(await file.stat({ bigint: true })) !== revision ||
        real !== await fs.promises.realpath(path) || cutRevision(await fs.promises.stat(real, { bigint: true })) !== revision) return changed
    signal.throwIfAborted()
    return { ok: true, sha256: hash.digest('hex'), revision, timing }
  } finally {
    await file.close()
  }
}

/** A single Studio window. Switching clips interrupts both hashing and the local timing probe. */
export class CutInspections {
  private current?: { id: string; controller: AbortController }

  async start(path: string, id: string, recheck = false): Promise<CutProbe> {
    if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || typeof recheck !== 'boolean')
      return { ok: false, error: 'Invalid inspection request.' }
    this.cancel()
    const controller = new AbortController()
    this.current = { id, controller }
    const timeout = setTimeout(() => controller.abort(), 120_000)
    try {
      return await inspectCut(path, controller.signal, recheck)
    } catch {
      return { ok: false, error: controller.signal.aborted ? 'Inspection stopped or timed out.' : 'Could not read this cut. Check its location and try again.' }
    } finally {
      clearTimeout(timeout)
      if (this.current?.controller === controller) this.current = undefined
    }
  }

  cancel(id?: string): void {
    if (id === undefined || id === this.current?.id) this.current?.controller.abort()
  }
}
