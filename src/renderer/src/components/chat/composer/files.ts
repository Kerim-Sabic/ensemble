import type { Attachment } from '@shared/types'
import { IMAGE_EXT } from '@shared/tools'
import { api, baseName } from '@/lib/util'

/**
 * Files and folders that were dropped or pasted, as attachments. A picture that comes from a web page or the
 * clipboard has no file behind it, so a copy is saved first. `folders` says which of them are folders. `lost` counts what could not be read at all.
 */
export async function attachmentsFrom(files: readonly File[], folders: readonly boolean[] = []): Promise<{ list: Attachment[]; lost: number }> {
  const all = await Promise.all(files.map(async (f, i): Promise<Attachment | null> => {
    const path = api.pathForFile(f)
    if (path && folders[i]) return { path, name: baseName(path), kind: 'file', folder: true }
    if (path) return { path, name: baseName(path), kind: IMAGE_EXT.test(path) ? 'image' : 'file' }
    if (!f.type.startsWith('image/')) return null
    try {
      return await api.saveImage(await f.arrayBuffer(), f.type)
    } catch {
      return null
    }
  }))
  const list = all.filter((a): a is Attachment => !!a)
  return { list, lost: all.length - list.length }
}
