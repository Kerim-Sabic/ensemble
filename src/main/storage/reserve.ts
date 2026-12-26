import { randomFill } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

// Room kept back for the app's own saves. A drive can be filled in seconds by a program nobody asked; the chats are then
// saved into the room this file gives up.

const fill = promisify(randomFill) as unknown as (b: Buffer) => Promise<unknown>
const PIECE = 4 * 1024 * 1024
/** A second save that failed for the same reason, a moment later, may try again too. */
const SAME_MS = 10_000

export class Reserve {
  private gaveAt = -Infinity
  private making?: Promise<boolean>
  constructor(private readonly dir: string, readonly bytes = 128 * 1024 * 1024) {}

  get file(): string {
    return path.join(this.dir, 'room-for-saving.bin')
  }

  /** There, and really taking up its room. */
  whole(): boolean {
    try {
      return fs.statSync(this.file).size >= this.bytes
    } catch {
      return false
    }
  }

  /** Makes it, in pieces, in the background. Random bytes: a drive that packs its files would keep no room for zeros. */
  make(): Promise<boolean> {
    return (this.making ??= this.write().finally(() => (this.making = undefined)))
  }

  private async write(): Promise<boolean> {
    if (this.whole()) return true
    const tmp = `${this.file}.tmp`
    try {
      const fh = await fs.promises.open(tmp, 'w')
      try {
        const piece = Buffer.allocUnsafe(Math.min(PIECE, this.bytes))
        for (let n = 0; n < this.bytes; n += piece.length) {
          await fill(piece)
          await fh.write(piece, 0, Math.min(piece.length, this.bytes - n))
        }
        await fh.sync()
      } finally {
        await fh.close()
      }
      await fs.promises.rename(tmp, this.file)
      return true
    } catch {
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined)
      return false
    }
  }

  /** The drive is full and something of the app's own has to be saved now. True when trying again makes sense. */
  give(): boolean {
    const now = performance.now()
    try {
      if (fs.existsSync(this.file)) {
        fs.unlinkSync(this.file)
        this.gaveAt = now
      }
    } catch {
      return false
    }
    return now - this.gaveAt < SAME_MS
  }
}
