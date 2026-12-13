import fs from 'node:fs/promises'
import path from 'node:path'
import { APP_LIMITS } from '@shared/iui'
import type { FilePreview } from '@shared/types'

/** The renderer only suggests a filename. Only the native picker supplies the destination. */
export async function savePreviewCopy(name: string, text: string, choose: (suggestion: string, ext: string) => Promise<string | null>) {
  const ext = typeof name === 'string' && name.match(/\.(html?|md|markdown|txt)$/i)?.[1]?.toLowerCase()
  if (!ext || typeof text !== 'string' || !text.trim() || text.includes('\0') || Buffer.byteLength(text) > APP_LIMITS.html)
    throw new Error('Choose a supported document with up to 300 KB of text.')
  const stem = path.win32.basename(name).slice(0, -ext.length - 1).replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 90)
  const target = await choose((stem || 'Document') + ' - copy.' + ext, ext)
  if (!target) return null
  if (!path.isAbsolute(target) || path.extname(target).toLowerCase() !== '.' + ext ||
    /[:\0]/.test(target.slice(path.parse(target).root.length)) || /^\\\\/.test(target))
    throw new Error('Choose a local file with the same extension.')
  // Refuse even a confirmed overwrite, including links. The original may have changed since opening.
  await fs.writeFile(target, text, { flag: 'wx', mode: 0o600 })
  return target
}

/** Read a bounded local text file. Only the app frame may run HTML. */
export async function previewFile(folder: string, relative: string): Promise<FilePreview> {
  const denied = { error: 'Choose a page or text document inside this project.' }
  const large = { error: 'This file is too large to preview. Open it in its app instead.' }
  if (typeof relative !== 'string' || !relative || relative.length > 4096 || /[:\0]/.test(relative) ||
    relative.split(/[\\/]/).some(part => !part || part === '.' || part === '..') ||
    !/\.(html?|md|markdown|txt)$/i.test(relative)) return denied
  try {
    const root = await fs.realpath(folder)
    const candidate = path.resolve(root, relative)
    const resolved = await fs.realpath(candidate)
    const rel = path.relative(root, resolved)
    if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel) ||
      path.relative(candidate, resolved) || !(await fs.lstat(candidate)).isFile()) return denied
    const handle = await fs.open(resolved, 'r')
    try {
      const stat = await handle.stat()
      if (!stat.isFile()) return denied
      if (stat.size > APP_LIMITS.html) return large
      const data = Buffer.alloc(stat.size + 1)
      let offset = 0
      while (offset < data.length) {
        const { bytesRead } = await handle.read(data, offset, data.length - offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      if (offset !== stat.size) return { error: 'The file changed while opening. Reload the preview.' }
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, offset))
      if (text.includes('\0')) return denied
      if (!text.trim()) return { error: 'This file is empty.' }
      return { text, format: /\.html?$/i.test(relative) ? 'html' : /\.txt$/i.test(relative) || text.length > 80_000 ? 'text' : 'markdown' }
    } finally {
      await handle.close()
    }
  } catch {
    return { error: 'Could not read this file as UTF-8 text. It may have moved or changed.' }
  }
}
