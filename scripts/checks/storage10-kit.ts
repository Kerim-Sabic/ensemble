// Drives of an invented size for the checks of storage: a folder is a drive, and what lies in it takes its room.
import fs from 'node:fs'
import path from 'node:path'
import type { DriveIo } from '../../src/main/storage/drives'
import { Storage, type StorageHost } from '../../src/main/storage/storage'

export const MB = 1024 * 1024
export const DAY = 86_400_000
export const HOUR = 3_600_000

export function used(dir: string): number {
  let n = 0
  let list: fs.Dirent[] = []
  try {
    list = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    /* gone meanwhile: git makes and removes files while it works */
  }
  for (const d of list) {
    const at = path.join(dir, d.name)
    if (d.isSymbolicLink()) continue
    if (d.isDirectory()) n += used(at)
    else if (d.isFile()) n += fs.statSync(at, { throwIfNoEntry: false })?.size ?? 0
  }
  return n
}

/** `real`: a built-in drive. A cloud program's drive is one that is there and not in the list. */
export interface Fake { root: string; size: number; real?: boolean; ssd?: boolean }
export const drivesOf = (all: Fake[]): DriveIo => ({
  space: async (at) => {
    const d = all.find((x) => path.resolve(at).toLowerCase().startsWith(x.root.toLowerCase()))
    return d && fs.existsSync(d.root) ? { free: Math.max(0, d.size - used(d.root)), size: d.size, id: d.root } : null
  },
  drives: async () => all.filter((d) => d.real !== false).map((d) => ({ root: d.root, ssd: d.ssd !== false })),
})

export interface Clocked { wall: number; up: number }
export function engine(dataDir: string, drives: Fake[], clock: Clocked, over: Partial<StorageHost> = {}): { s: Storage; said: string[] } {
  const said: string[] = []
  fs.mkdirSync(dataDir, { recursive: true })
  const s = new Storage({
    dataDir, demo: false, owner: () => 'ended', uses: () => [], folders: () => [], busy: () => false,
    toast: (_l, t) => void said.push(t), io: drivesOf(drives), temp: path.join(path.dirname(dataDir), 'no-temp'), reserveBytes: 64 * 1024, ...over,
  })
  s.now = () => clock.wall
  s.up = () => clock.up
  return { s, said }
}

export function put(dir: string, rel: string, bytes: number | string): string {
  const at = path.join(dir, rel)
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.writeFileSync(at, typeof bytes === 'string' ? bytes : Buffer.alloc(bytes, 7))
  return at
}
export const pass = (c: Clocked, ms: number): void => void Object.assign(c, { wall: c.wall + ms, up: c.up + ms })
export const link = (target: string, at: string): void => fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir')
/** Takes away the link alone. (rmdir does that on Windows only; elsewhere a link is no folder.) */
export const unlink = (at: string): void => fs.unlinkSync(at)

/** Every path below a folder with its content, links by where they lead. */
export function picture(dir: string): string {
  const out: string[] = []
  const walk = (rel: string): void => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${d.name}` : d.name
      const at = path.join(dir, r)
      if (d.isSymbolicLink()) out.push(`${r} -> ${fs.readlinkSync(at)}`)
      else if (d.isDirectory()) {
        out.push(`${r}/`)
        walk(r)
      } else out.push(`${r} ${fs.readFileSync(at).toString('base64').slice(0, 200)} ${fs.statSync(at).size}`)
    }
  }
  walk('')
  return out.join('\n')
}
