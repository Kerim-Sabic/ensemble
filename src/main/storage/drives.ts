import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fillRate, type Sample } from '@shared/storage'
import { win } from '../copy-base'

// The drives: how much room there is, how fast it goes, and which of them something new may be put on.

export interface Space { free: number; size: number; /** Names the drive, however its folders are written. */ id: string }
export interface Drive { root: string; ssd: boolean }

/** Everything the engine asks of the computer's drives. Checks put drives of an invented size here. */
export interface DriveIo {
  /** The room where a folder is, or would be. Null: it cannot be read. */
  space(at: string): Promise<Space | null>
  /** The real, built-in drives. */
  drives(): Promise<Drive[]>
}

export async function above(at: string): Promise<string> {
  let dir = path.resolve(at)
  for (; path.dirname(dir) !== dir; dir = path.dirname(dir)) if (await fs.promises.access(dir).then(() => true, () => false)) break
  return dir
}

async function space(at: string): Promise<Space | null> {
  // A folder on another computer may take half a minute to say that it is not there.
  if (/^[\\/]{2}/.test(at)) return null
  try {
    const dir = await above(at)
    const [s, st] = await Promise.all([fs.promises.statfs(dir), fs.promises.stat(dir, { bigint: true })])
    const size = s.blocks * s.bsize
    return size > 0 ? { free: s.bavail * s.bsize, size, id: String(st.dev) } : null
  } catch {
    return null
  }
}

const run = (file: string, args: string[]): Promise<string> => new Promise((done) => execFile(file, args, { windowsHide: true, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (_e, out) => done(String(out || ''))))

/**
 * Windows calls a cloud program's drive "fixed" and gives it the size of C:, so a drive's own word is not enough: only
 * one with a partition on a disk inside this computer counts, and not a USB one. What cannot be read is left out.
 */
const ASK = `$ErrorActionPreference='SilentlyContinue'; $m=@{}; Get-PhysicalDisk | % { $m["$($_.DeviceId)"]="$($_.MediaType)" }
Get-Partition | ? { $_.DriveLetter } | % { $d=$_ | Get-Disk; $v=$_ | Get-Volume
if ($v.FileSystem -in 'NTFS','ReFS' -and "$($d.BusType)" -notin 'USB','1394','SD','MMC','iSCSI','File Backed Virtual','Virtual' -and -not $d.IsReadOnly) { "$($_.DriveLetter)|$($m["$($d.Number)"])" } }`

export const readDrives = (text: string): Drive[] => [...text.matchAll(/^([A-Z])\|(\w*)\s*$/gm)].map((m) => ({ root: `${m[1]}:\\`, ssd: m[2] === 'SSD' }))

/**
 * A Mac's built-in disks, out of `diskutil info -all`: the system's own, and a second one inside this computer. A volume
 * beside the system's shares its room (one container), so it is no other drive; whatever can be pulled out is left out.
 */
export function readVolumes(text: string): Drive[] {
  const all = text.split(/^\*{5,}\s*$/m).map((b) => {
    const get = (name: string): string => new RegExp(`^\\s*${name}:\\s*(.+?)\\s*$`, 'm').exec(b)?.[1] ?? ''
    return { at: get('Mount Point'), whole: get('Part of Whole'), ssd: get('Solid State') === 'Yes', good: get('Device Location') === 'Internal' && !/Removable|Ejectable/.test(get('Removable Media')) && get('Protocol') !== 'Disk Image' && !/^Yes/.test(get('Volume Read-Only')) && /APFS|HFS|Mac OS Extended/.test(get('File System Personality')) }
  })
  const own = all.find((v) => v.at === '/')
  const more = own ? all.filter((v) => v.good && v.whole && v.whole !== own.whole && /^\/Volumes\/[^/]+$/.test(v.at)) : []
  return [{ root: '/', ssd: own?.ssd ?? true }, ...more.filter((v, i) => more.findIndex((o) => o.whole === v.whole) === i).map((v) => ({ root: v.at, ssd: v.ssd }))]
}

async function drives(): Promise<Drive[]> {
  if (process.platform === 'darwin') return readVolumes(await run('/usr/sbin/diskutil', ['info', '-all']))
  if (!win) return [{ root: '/', ssd: true }]
  return readDrives(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ASK]))
}

/** The list hardly ever changes and takes seconds to ask for: asked once, and only when a drive is short. */
let known: Promise<Drive[]> | null = null
export const systemDrives: DriveIo = {
  space,
  drives: () => (known ??= drives().then((d) => {
    if (!d.length) known = null
    return d
  })),
}

/** What was seen of each drive while the app runs. */
export class Watch {
  private seen = new Map<string, { at: string; size: number; free: number; samples: Sample[] }>()
  add(at: string, s: Space, up: number): void {
    const have = this.seen.get(s.id) ?? { at, size: s.size, free: s.free, samples: [] }
    this.seen.set(s.id, have)
    // The computer was started again, or slept in a way that set its running time back: what came before says nothing.
    if (have.samples.length && up < have.samples[have.samples.length - 1].up) have.samples = []
    Object.assign(have, { size: s.size, free: s.free })
    have.samples.push({ up, free: s.free })
    if (have.samples.length > 120) have.samples.splice(0, 60)
  }
  /** After the app made room itself: that is no sign of how fast the drive fills. */
  anew(id: string): void {
    const have = this.seen.get(id)
    if (have) have.samples = []
  }
  rate(id: string, up: number): number {
    return fillRate(this.seen.get(id)?.samples ?? [], up)
  }
  all(): { id: string; at: string; size: number; free: number }[] {
    return [...this.seen].map(([id, x]) => ({ id, at: x.at, size: x.size, free: x.free }))
  }
}
