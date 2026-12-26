// What a chat made, as it was at a moment: a page opens with the files it had then, a picture or a document is handed
// over as a copy. Nothing in the chat's folder is written, and nothing is read that the page of now could not read.
import fs from 'node:fs'
import path from 'node:path'
import type { TimeThing } from '@shared/time'
import type { UndoDiff } from '@shared/undo'
import type { Results } from '../preview/results'
import { siteFolder } from '../preview/site'
import type { Undo } from '.'

const real = (p: string): Promise<string> => fs.promises.realpath(p).catch(() => path.resolve(p))
const slash = (p: string): string => p.split(path.sep).join('/')
/** Where a path lies below a folder, with forward slashes; null when it does not. */
const below = (root: string, file: string): string | null => {
  const rel = path.relative(root, file)
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? slash(rel) : null
}

export async function thingThen(undo: Undo, results: Results, chatId: string, moment: string, shownId: string): Promise<TimeThing> {
  const shown = results.store.list(chatId).find((s) => s.id === shownId)
  const was = undo.then(chatId, moment)
  if (!shown?.full || !was) return {}
  const root = await real(was.root)
  // The file itself may be gone by now: its folder says where it stood.
  const full = path.join(await real(path.dirname(shown.full)), path.basename(shown.full))
  const rel = below(root, full)
  if (!rel) return { same: true }
  const own = was.files.get(rel.toLowerCase())
  if (own && own.id === null && own.kept) return { none: true }
  if (shown.kind !== 'page') {
    if (!own) return { same: true }
    const bytes = own.id && undo.bytes(own.id)
    if (!bytes) return {}
    const dir = path.join(results.shotDir(chatId), 'then')
    const file = path.join(dir, own.id!.slice(0, 24) + path.extname(full).toLowerCase())
    if (!fs.existsSync(file)) {
      await fs.promises.mkdir(dir, { recursive: true })
      await fs.promises.writeFile(`${file}.tmp`, bytes)
      await fs.promises.rename(`${file}.tmp`, file)
    }
    return { file }
  }
  if (!was.files.size) return { same: true }
  // Served from where the page of now is served; from the chat's folder when it is gone, or reached further then.
  const now = await siteFolder(full, root)
  const text = own?.id ? undo.bytes(own.id)?.toString('utf8') || '' : ''
  const base = now && !/["'(]\s*\.\.\//.test(text) ? now.root : root
  const then = new Map<string, () => Buffer | null>()
  for (const f of was.files.values()) {
    const at = f.kept ? below(base, path.join(root, f.path)) : null
    if (at) then.set(at.toLowerCase(), () => (f.id ? undo.bytes(f.id) : null))
  }
  const page = below(base, full)
  return then.size && page ? { open: results.openThen(chatId, shown, moment, base, page, then) } : { same: true }
}

const SHOWN = 400_000

/** One file then and now. */
export async function textThen(undo: Undo, chatId: string, moment: string, file: string): Promise<UndoDiff> {
  const no = (error: string): UndoDiff => ({ ok: false, error, before: '', after: '' })
  const was = undo.then(chatId, moment)
  const f = was?.files.get(file.toLowerCase())
  if (!was || !f) return no('It was the same then.')
  if (!f.kept) return no('No copy of this file was kept.')
  const before = f.id ? undo.bytes(f.id) : Buffer.alloc(0)
  if (!before) return no('The copy of this file was cleared.')
  const full = path.join(was.root, f.path)
  const st = await fs.promises.lstat(full).catch(() => null)
  const after = st?.isFile() && st.size <= SHOWN ? await fs.promises.readFile(full).catch(() => Buffer.alloc(0)) : Buffer.alloc(0)
  const plain = (b: Buffer): boolean => b.length <= SHOWN && !b.subarray(0, 8000).includes(0)
  if (!plain(before) || !plain(after) || (st?.isFile() && st.size > SHOWN)) return { ok: true, binary: true, before: '', after: '' }
  return { ok: true, before: before.toString('utf8'), after: after.toString('utf8') }
}
