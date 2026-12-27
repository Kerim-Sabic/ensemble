// What records.ts (packed on the person's press) and records-month.ts (copies made by itself) share.
import fs, { promises as fsp } from 'node:fs'

export const MB = 1024 * 1024
export const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** A drive keeps at least this while something is packed or unpacked. */
export const SPARE = 300 * MB
export const PART = '.ensemble-part'

export interface PartFile { at: string; bytes: number; mtime: number; sha: string; part: string; packed: number }
export interface Index { v: 1; id: string; at: number; files: PartFile[] }
export interface FileOf { at: string; bytes: number; mtime: number; links: number }
/** `lasts`: after how many days without use its program deletes it. */
export interface Rec { id: string; files: FileOf[]; bytes: number; mtime: number; lasts?: number }

export const total = (list: { bytes: number }[]): number => list.reduce((n, x) => n + x.bytes, 0)
export const stat = (at: string): Promise<fs.Stats | null> => fsp.lstat(at).catch(() => null)
export async function sameFile(f: { at: string; bytes: number; mtime: number }): Promise<boolean> {
  const s = await stat(f.at)
  return !!s?.isFile() && s.size === f.bytes && s.mtimeMs === f.mtime
}
/** On disk whole or not at all, without holding the app up. */
export async function putIndex(at: string, x: Index): Promise<boolean> {
  try {
    const f = await fsp.open(`${at}.new`, 'w')
    try {
      await f.writeFile(JSON.stringify(x))
      await f.sync()
    } finally {
      await f.close()
    }
    await fsp.rename(`${at}.new`, at)
    return true
  } catch {
    await fsp.rm(`${at}.new`, { force: true }).catch(() => undefined)
    return false
  }
}
