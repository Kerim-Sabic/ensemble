// A space carried by a folder both can open (a network drive, a synced folder) instead of a Git remote. No Git program
// runs in there, for sending or for receiving: whoever can write to that folder could put a hook or a setting into a
// repository, and both start programs on this computer. What lies there are closed files and nothing else:
//   <name>.ensemble/<space>/<person>/record      what this person says, sealed and signed
//   <name>.ensemble/<space>/<person>/p-<piece>   one finished piece, sealed
// They are read as plain bytes into our own box, bounded in size and number, and only there does Git see them. A link in
// place of a file or a folder is not followed. A file is written beside its place and moved into it, so nobody reads half.
import fs from 'node:fs'
import path from 'node:path'
import { DUO_LIMITS } from '@shared/duo'

const PERSON = /^[a-f0-9]{24}$/
const PIECE = /^p-[A-Za-z0-9_-]{1,40}$/
const OURS = /^(?:record|p-[A-Za-z0-9_-]{1,40})(?:\.part-[a-z0-9]+)?$/

const isFolder = (dir: string): boolean => !!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()

/** A file as it lies there, never through a link and never more than `max`. */
async function bytes(file: string, max: number): Promise<Buffer | null> {
  const st = await fs.promises.lstat(file).catch(() => null)
  if (!st?.isFile() || st.size > max) return null
  const h = await fs.promises.open(file, 'r').catch(() => null)
  if (!h) return null
  try {
    const now = await h.stat()
    if (!now.isFile() || now.size > max) return null
    const out = Buffer.alloc(now.size)
    let at = 0
    while (at < out.length) {
      const { bytesRead } = await h.read(out, at, out.length - at, at)
      if (!bytesRead) return null
      at += bytesRead
    }
    return out
  } catch {
    return null
  } finally {
    await h.close().catch(() => {})
  }
}

export interface Lying {
  person: string
  record: Buffer
  /** The pieces' names, with a mark that changes when the file does. */
  pieces: { name: string; mark: string }[]
}

export class Folder {
  constructor(
    readonly root: string,
    readonly space: string,
  ) {}
  private get dir(): string {
    return path.join(this.root, this.space)
  }
  private of(person: string): string {
    if (!PERSON.test(person)) throw new Error('Not a person of this space.')
    return path.join(this.dir, person)
  }

  /** Whether the folder can be opened at all. */
  get there(): boolean {
    return isFolder(this.root)
  }

  async read(): Promise<Lying[]> {
    if (!isFolder(this.dir)) return []
    const out: Lying[] = []
    for (const person of (await fs.promises.readdir(this.dir)).filter((n) => PERSON.test(n)).slice(0, 200)) {
      const one = await this.person(person)
      if (one) out.push(one)
    }
    return out
  }
  async person(person: string): Promise<Lying | null> {
    const dir = this.of(person)
    if (!isFolder(this.dir) || !isFolder(dir)) return null
    const record = await bytes(path.join(dir, 'record'), DUO_LIMITS.recordBytes)
    if (!record) return null
    const pieces: Lying['pieces'] = []
    for (const name of (await fs.promises.readdir(dir).catch(() => [])).filter((n) => PIECE.test(n)).slice(0, DUO_LIMITS.pieces * 2)) {
      const st = await fs.promises.lstat(path.join(dir, name)).catch(() => null)
      if (st?.isFile() && st.size <= DUO_LIMITS.pieceBytes + 64) pieces.push({ name, mark: `${person}/${name}:${st.size}:${st.mtimeMs}` })
    }
    return { person, record, pieces: pieces.sort((a, b) => (a.name < b.name ? -1 : 1)) }
  }
  piece(person: string, name: string): Promise<Buffer | null> {
    return PIECE.test(name) ? bytes(path.join(this.of(person), name), DUO_LIMITS.pieceBytes + 64) : Promise.resolve(null)
  }

  /** What this person has to say, whole: the pieces first, so that a record never names one that is not there. */
  async write(person: string, files: { name: string; data: () => Promise<Buffer | null>; have: boolean }[]): Promise<void> {
    if (!isFolder(this.root)) throw new Error('no such file or directory')
    for (const d of [this.dir, this.of(person)]) {
      if (!isFolder(d)) await fs.promises.mkdir(d)
      if (!isFolder(d)) throw new Error('Permission denied: something else stands in its place.')
    }
    const dir = this.of(person)
    for (const f of [...files].sort((a, b) => Number(a.name === 'record') - Number(b.name === 'record'))) {
      if (f.have || !OURS.test(f.name)) continue
      const data = await f.data()
      if (!data) throw new Error(`${f.name} could not be read here.`)
      const part = path.join(dir, `${f.name}.part-${Math.random().toString(36).slice(2, 10)}`)
      try {
        await fs.promises.writeFile(part, data, { flag: 'wx' })
        // A synced folder holds a file for a moment while it reads it.
        for (let n = 0; ; n++) {
          try {
            await fs.promises.rename(part, path.join(dir, f.name))
            break
          } catch (e) {
            if (n >= 5 || !/EPERM|EACCES|EBUSY/.test((e as NodeJS.ErrnoException).code || '')) throw e
            await new Promise((r) => setTimeout(r, 60 * 2 ** n))
          }
        }
      } catch (e) {
        await fs.promises.rm(part, { force: true }).catch(() => {})
        throw e
      }
    }
    const keep = new Set(files.map((f) => f.name))
    for (const n of await fs.promises.readdir(dir)) if (OURS.test(n) && !keep.has(n)) await fs.promises.rm(path.join(dir, n), { force: true }).catch(() => {})
  }

  /** Takes away what a person had there: our kind of files, and the folder when nothing else is in it. */
  async remove(person: string): Promise<void> {
    const dir = this.of(person)
    if (!isFolder(this.dir) || !isFolder(dir)) return
    for (const n of await fs.promises.readdir(dir)) if (OURS.test(n)) await fs.promises.rm(path.join(dir, n), { force: true })
    await fs.promises.rmdir(dir).catch(() => {})
  }
}
