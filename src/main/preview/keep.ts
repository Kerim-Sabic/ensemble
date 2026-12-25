// Copies of the files a version was made of, kept with the chat: an older version opens as the page it was, and can be
// put back byte for byte. Only what the page really used when the app opened it itself (look.ts) is kept. A copy is
// named after its content, so a file that stays the same through ten versions is kept once.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { KeptFile, Shown } from '@shared/preview'

export const KEEP = { file: 12 * 1024 * 1024, version: 40 * 1024 * 1024, files: 80, chat: 160 * 1024 * 1024 } as const

const NAME = /^[0-9a-f]{24}(\.[a-z0-9]{1,12})?$/
const slash = (p: string): string => p.replace(/\\/g, '/')
export const within = (folder: string, file: string): boolean => {
  const rel = path.relative(folder, file)
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

/** The name of a copy: what is in it, and its kind, so it is served as what it is. */
function nameOf(bytes: Buffer, file: string): string {
  const ext = path.extname(file).toLowerCase()
  return createHash('sha256').update(bytes).digest('hex').slice(0, 24) + (/^\.[a-z0-9]{1,12}$/.test(ext) ? ext : '')
}

/** Where a kept file belongs, from where its page stands now. */
export const placeOf = (page: string, p: string): string => path.resolve(path.dirname(page), p)

export class Kept {
  constructor(private dir: (chatId: string) => string) {}

  folder(chatId: string): string {
    return path.join(this.dir(chatId), 'kept')
  }

  copy(chatId: string, h: string): string | null {
    return NAME.test(h) ? path.join(this.folder(chatId), h) : null
  }

  /**
   * Copies of these files as they are now. `page` is what they belong to; their places are written down from there.
   * `left`: how many were too large or too many and were not kept. Null when one changed after `before`: what was seen
   * then is not what stands there now.
   */
  async take(chatId: string, page: string, files: Iterable<string>, before = Infinity): Promise<{ files: KeptFile[]; left: number } | null> {
    const out: KeptFile[] = []
    let left = 0
    let size = 0
    for (const file of new Set(files)) {
      const st = await fs.promises.stat(file).catch(() => null)
      if (!st?.isFile()) continue
      if (st.mtimeMs > before) return null
      if (st.size > KEEP.file || size + st.size > KEEP.version || out.length >= KEEP.files) {
        left++
        continue
      }
      const bytes = await fs.promises.readFile(file).catch(() => null)
      if (!bytes) {
        left++
        continue
      }
      size += bytes.length
      out.push({ p: slash(path.relative(path.dirname(page), file)), h: await this.put(chatId, bytes, file) })
    }
    return { files: out, left }
  }

  private async put(chatId: string, bytes: Buffer, file: string): Promise<string> {
    const h = nameOf(bytes, file)
    const to = path.join(this.folder(chatId), h)
    if ((await fs.promises.stat(to).catch(() => null))?.size === bytes.length) return h
    await fs.promises.mkdir(path.dirname(to), { recursive: true })
    const tmp = `${to}.${process.pid}.tmp`
    await fs.promises.writeFile(tmp, bytes)
    await fs.promises.rename(tmp, to)
    return h
  }

  /** The bytes of a copy, or null when it is gone or no longer what its name says. */
  async read(chatId: string, h: string): Promise<Buffer | null> {
    const file = this.copy(chatId, h)
    const bytes = file && (await fs.promises.readFile(file).catch(() => null))
    return bytes && nameOf(bytes, h) === h ? bytes : null
  }

  /** Whether every copy of a version is still there. */
  async whole(chatId: string, files: KeptFile[]): Promise<boolean> {
    return (await Promise.all(files.map((f) => { const c = this.copy(chatId, f.h); return !!c && fs.promises.stat(c).then((s) => s.isFile(), () => false) }))).every(Boolean)
  }

  /** Copies no version has any more go. Past the limit of a chat, its oldest versions lose theirs first. True when a version lost some. */
  async sweep(chatId: string, list: Shown[]): Promise<boolean> {
    const dir = this.folder(chatId)
    const sizes = new Map<string, number>()
    for (const f of await fs.promises.readdir(dir).catch(() => [] as string[])) {
      const st = await fs.promises.stat(path.join(dir, f)).catch(() => null)
      if (st?.isFile()) sizes.set(f, st.size)
    }
    const versions = list.flatMap((s) => (s.versions || []).map((v) => ({ v, now: v.v === s.version }))).filter((x) => x.v.files?.length)
      .sort((a, b) => Number(b.now) - Number(a.now) || b.v.at - a.v.at)
    const keep = new Set<string>()
    let size = 0
    let lost = false
    for (const { v, now } of versions) {
      const fresh = [...new Set(v.files!.map((f) => f.h))].filter((h) => !keep.has(h))
      const more = fresh.reduce((n, h) => n + (sizes.get(h) || 0), 0)
      if (!now && size + more > KEEP.chat) {
        delete v.files
        delete v.left
        lost = true
        continue
      }
      size += more
      for (const h of fresh) keep.add(h)
    }
    for (const f of sizes.keys()) if (!keep.has(f)) await fs.promises.rm(path.join(dir, f), { force: true }).catch(() => undefined)
    return lost
  }
}

/** One file that is put back: where it goes and what will be in it. */
export interface BackStep { to: string; p: string; h: string }

/**
 * What putting these files back would write: only the ones that are different now. Null when one of them would land
 * outside `base`, by its name or through a link.
 */
export async function planBack(kept: Kept, chatId: string, page: string, base: string, files: KeptFile[]): Promise<BackStep[] | null> {
  const top = await fs.promises.realpath(base).catch(() => '')
  if (!top) return null
  const out: BackStep[] = []
  for (const f of files) {
    const to = placeOf(page, f.p)
    if (!within(base, to)) return null
    // The nearest folder that is there says where the file really lands.
    let there = to
    let real = await fs.promises.realpath(there).catch(() => '')
    while (!real && path.dirname(there) !== there) real = await fs.promises.realpath((there = path.dirname(there))).catch(() => '')
    if (!real || (real !== top && !within(top, real))) return null
    const st = await fs.promises.lstat(to).catch(() => null)
    if (st && !st.isFile()) return null
    const now = st && (await fs.promises.readFile(to).catch(() => null))
    if (!now || nameOf(now, f.h) !== f.h) out.push({ to, p: f.p, h: f.h })
  }
  // All copies have to be there and whole before anything is touched.
  for (const s of out) if (!(await kept.read(chatId, s.h))) return null
  return out
}

/** Writes the files. When one cannot be written, those before it get back what they held. */
export async function putBack(kept: Kept, chatId: string, steps: BackStep[]): Promise<void> {
  const done: { to: string; was: Buffer | null }[] = []
  try {
    for (const s of steps) {
      const bytes = await kept.read(chatId, s.h)
      if (!bytes) throw new Error('A kept copy is gone.')
      const was = await fs.promises.readFile(s.to).catch(() => null)
      await fs.promises.mkdir(path.dirname(s.to), { recursive: true })
      done.push({ to: s.to, was })
      await place(s.to, bytes)
    }
  } catch (e) {
    for (const d of done.reverse()) {
      if (d.was) await place(d.to, d.was).catch(() => undefined)
      else await fs.promises.rm(d.to, { force: true }).catch(() => undefined)
    }
    throw e
  }
}

/** In one step where the system lets us, so nobody ever reads half a file. */
async function place(to: string, bytes: Buffer): Promise<void> {
  const tmp = `${to}.${process.pid}.ensemble-tmp`
  try {
    await fs.promises.writeFile(tmp, bytes)
    await fs.promises.rename(tmp, to)
  } catch {
    await fs.promises.rm(tmp, { force: true }).catch(() => undefined)
    // Held open by another program: written in place instead.
    await fs.promises.writeFile(to, bytes)
  }
}
