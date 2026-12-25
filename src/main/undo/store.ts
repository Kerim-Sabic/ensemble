// The app's own copies of a folder's files, by what is in them, and the small records beside them. It lives in the
// app's data folder and nowhere else: nothing here reads or writes a project's .git, so no setting of a project
// can change a byte of it or start anything. Every write is a new file put in place by a rename.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

/** Where the checks stop the work, as a crash would. Does nothing in the app. */
export type Hook = (step: string) => void

export const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

export class Store {
  private made = new Set<string>()
  private kept = new Set<string>()
  private n = 0

  constructor(readonly dir: string, public hook: Hook = () => {}) {}

  private at(id: string): string {
    return path.join(this.dir, 'blobs', id.slice(0, 2), id)
  }

  private folder(dir: string): void {
    if (this.made.has(dir)) return
    fs.mkdirSync(dir, { recursive: true })
    this.made.add(dir)
  }

  private place(file: string, bytes: Buffer | string, sure: boolean): void {
    this.folder(path.dirname(file))
    const tmp = `${file}.${process.pid}.tmp`
    let fd: number
    try { fd = fs.openSync(tmp, 'w') } catch (e) {
      // Its folder was taken away since it was made.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.made.clear()
      this.folder(path.dirname(file))
      fd = fs.openSync(tmp, 'w')
    }
    try {
      fs.writeFileSync(fd, bytes)
      if (sure) fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    fs.renameSync(tmp, file)
  }

  /** Keeps the bytes and says their name. `sure`: on the disk, and read back, before anything else happens. */
  put(bytes: Buffer, sure = false): string {
    const id = sha(bytes)
    const file = this.at(id)
    if (fs.existsSync(file)) {
      if (!sure || this.get(id)) return id
    }
    this.place(file, zlib.deflateSync(bytes, { level: 1 }), sure)
    if (sure && !this.get(id)) throw new Error('A copy of the file could not be read back.')
    return id
  }

  /** As `put`, for the many files of a picture: several at a time, off this thread where it can be. */
  async keep(bytes: Buffer): Promise<string> {
    const id = sha(bytes)
    const file = this.at(id)
    if (this.kept.has(id)) return id
    this.folder(path.dirname(file))
    const packed = await new Promise<Buffer>((done, no) => zlib.deflate(bytes, { level: 1 }, (e, out) => (e ? no(e) : done(out))))
    const tmp = `${file}.${process.pid}.${this.n++}.tmp`
    await fs.promises.writeFile(tmp, packed)
    try { await fs.promises.rename(tmp, file) } catch (e) {
      await fs.promises.rm(tmp, { force: true })
      if (!fs.existsSync(file)) throw e
    }
    this.kept.add(id)
    return id
  }

  /** The bytes of that name, or null when they are gone or no longer what the name says. */
  get(id: string): Buffer | null {
    try {
      const bytes = zlib.inflateSync(fs.readFileSync(this.at(id)))
      return sha(bytes) === id ? bytes : null
    } catch { return null }
  }

  has(id: string): boolean {
    return fs.existsSync(this.at(id))
  }

  read<T>(name: string, fallback: T): T {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')) as T } catch { return fallback }
  }

  write(name: string, value: unknown, sure = false): void {
    this.place(path.join(this.dir, name), JSON.stringify(value), sure)
  }

  drop(name: string): void {
    try { fs.unlinkSync(path.join(this.dir, name)) } catch { /* not there */ }
  }

  names(sub: string): string[] {
    try { return fs.readdirSync(path.join(this.dir, sub)) } catch { return [] }
  }

  /** Every copy there is, and how many bytes it takes on the disk. */
  sizes(): Map<string, number> {
    const out = new Map<string, number>()
    for (const two of this.names('blobs')) for (const name of this.names(path.join('blobs', two))) {
      try { out.set(name, fs.statSync(path.join(this.dir, 'blobs', two, name)).size) } catch { /* gone */ }
    }
    return out
  }

  /** Throws away these copies. */
  remove(names: Iterable<string>): void {
    this.kept.clear()
    for (const name of names) try { fs.unlinkSync(path.join(this.dir, 'blobs', name.slice(0, 2), name)) } catch { /* gone */ }
  }

  /** Throws away everything. */
  wipe(): void {
    this.kept.clear()
    this.made.clear()
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
