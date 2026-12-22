import fs from 'node:fs'
import { nativeClip } from '@shared/astra'
import { localFilePath, type ClipSize } from '@shared/clip-readiness'

/** At most this many files are looked at for one message box. */
export const CLIP_SIZES_MAX = 64

/**
 * The sizes of clips already attached in the message box, for native video readiness (src/shared/clip-readiness.ts).
 * Only absolute paths on this computer to an MP4 or WebM regular file are looked at, with one stat each, off the main
 * thread (fs.promises); nothing is opened, read, decoded or sent, and network shares are never touched. The answer is
 * in the order asked and never repeats a path.
 */
export async function clipSizes(paths: unknown): Promise<ClipSize[]> {
  if (!Array.isArray(paths)) return []
  return Promise.all(paths.slice(0, CLIP_SIZES_MAX).map(async (p): Promise<ClipSize> => {
    if (typeof p !== 'string' || !localFilePath(p) || !nativeClip(p)) return { why: 'not local' }
    try {
      const st = await fs.promises.stat(p)
      return st.isFile() ? { size: st.size } : { why: 'not a file' }
    } catch (e) {
      return { why: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' }
    }
  }))
}
