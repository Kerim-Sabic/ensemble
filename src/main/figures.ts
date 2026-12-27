// The figures a live answer names a file for (src/shared/iui-from.ts). The window asks with the block as the agent
// wrote it; this reads the file, only inside the chat's own folders, and gives the block back with its figures.
import fs from 'node:fs'
import path from 'node:path'
import { BLOCK_TYPES, KIND_ALIASES, looseJson, TYPE_ALIASES } from '@shared/iui'
import { tidy } from '@shared/iui-fit'
import { fill, NoFigures, readFrom, readRows } from '@shared/iui-from'
import { within } from './preview/keep'

export type Figures = { ok: true; source: string; at: number; name: string } | { ok: false; why: string; gone?: true }

/** A larger file is not read: working it out would hold up the app. */
export const MAX_FILE = 40 * 1024 * 1024

export class FigureReader {
  /** The blocks read last, with their figures, for where nothing can wait for a file: the phone and a saved chat. */
  private last = new Map<string, string>()

  private reading = new Set<Promise<unknown>>()

  constructor(private readonly folders: (chatId: string) => string[] | null) {}

  /** The block with the figures of its file as they were last read; null when it was not read yet, which it then is. */
  have(chatId: string, source: string): string | null {
    const hit = this.last.get(`${chatId}/${source}`)
    if (!hit) {
      const p = this.read(chatId, source).finally(() => this.reading.delete(p))
      this.reading.add(p)
    }
    return hit ?? null
  }

  /** Waits for files being read, but not for long. False when there was nothing to wait for. */
  async settled(ms = 700): Promise<boolean> {
    if (!this.reading.size) return false
    let t: NodeJS.Timeout | undefined
    await Promise.race([Promise.allSettled(this.reading), new Promise((r) => (t = setTimeout(r, ms)))])
    clearTimeout(t)
    return true
  }

  private async find(chatId: string, file: string): Promise<{ full: string; at: number; bytes: number } | string> {
    const folders = this.folders(chatId)
    if (!folders?.length) return 'This chat is gone.'
    if (!/\.(csv|tsv|jsonl?|txt)$/i.test(file)) return 'Figures can be read from csv, tsv and json files.'
    for (const f of folders) {
      const full = path.resolve(f, file)
      if (!folders.some((q) => within(q, full))) continue
      const st = await fs.promises.stat(full).catch(() => null)
      if (!st?.isFile()) continue
      // A link that leads out of the folder is not in the folder.
      const real = await fs.promises.realpath(full).catch(() => '')
      const bases = await Promise.all(folders.map((q) => fs.promises.realpath(q).catch(() => q)))
      if (!real || !bases.some((q) => within(q, real))) return 'That file is outside this chat’s folder.'
      return { full: real, at: st.mtimeMs, bytes: st.size }
    }
    return folders.some((f) => within(f, path.resolve(folders[0], file))) ? `There is no ${path.basename(file)} in this chat’s folder now.` : 'That file is outside this chat’s folder.'
  }

  /** When the file last changed; null when it cannot be read any more. */
  async age(chatId: string, file: string): Promise<number | null> {
    const f = await this.find(chatId, String(file || ''))
    return typeof f === 'string' ? null : f.at
  }

  async read(chatId: string, source: string): Promise<Figures> {
    let name = 'The file'
    try {
      const raw = looseJson(String(source).slice(0, 400_000))
      const one = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown>
      const { type, o } = tidy(one, BLOCK_TYPES, TYPE_ALIASES, KIND_ALIASES)
      const from = readFrom(one?.from ?? o.from)
      if (!type || !from?.file) return { ok: false, why: 'This answer does not say which file its figures come from.' }
      name = path.basename(from.file)
      const f = await this.find(chatId, from.file)
      if (typeof f === 'string') return { ok: false, why: f, gone: true }
      if (f.bytes > MAX_FILE) return { ok: false, why: `${name} is too large to read here (${Math.round(f.bytes / 1024 / 1024)} MB).` }
      const rows = readRows(await fs.promises.readFile(f.full, 'utf8'), name, from.at)
      const filled = JSON.stringify(fill(o, type, from, rows))
      this.last.delete(`${chatId}/${source}`)
      this.last.set(`${chatId}/${source}`, filled)
      if (this.last.size > 60) this.last.delete(this.last.keys().next().value as string)
      return { ok: true, source: filled, at: f.at, name }
    } catch (e) {
      return { ok: false, why: e instanceof NoFigures ? `The figures could not be read from ${name}: ${e.message}.` : `${name} could not be read.` }
    }
  }
}
