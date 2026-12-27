// Which files an agent made itself in this chat, so that it may take its own helper file away again without a question.
// The chat's record cannot say it: it keeps only the beginning of a long command. A file counts from the moment the app
// saw a step about to write it where nothing was, and only for as long as it is, to the byte, what that agent's last
// step on it left behind. Changed by anybody else, too large to compare, a link or a folder: it does not count, and the
// person is asked as before. In memory only: after a restart they are asked as well.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const LARGEST = 1024 * 1024
const MOST = 400

/** What a plain file is right now, or null. */
function printOf(file: string): string | null {
  try {
    const s = fs.lstatSync(file, { bigint: true })
    if (!s.isFile() || s.size > BigInt(LARGEST)) return null
    return [s.dev, s.ino, s.size, s.mtimeNs, s.birthtimeNs, createHash('sha256').update(fs.readFileSync(file)).digest('hex')].join(' ')
  } catch { return null }
}
const gone = (file: string): boolean => {
  try { fs.lstatSync(file); return false } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' }
}

export class OwnFiles {
  /** By chat, agent and file. No print: a step is writing it at this moment. */
  private readonly files = new Map<string, { who: string; file: string; print: string | null }>()
  private key(who: string, file: string): string { return `${who}\n${process.platform === 'win32' ? path.resolve(file).toLowerCase() : file}` }
  private who(chatId: string, agentId: string): string { return `${chatId}\n${agentId}` }

  /** Whether this agent made this file and it is still as that agent left it. */
  has(chatId: string, agentId: string, file: string): boolean {
    const had = this.files.get(this.key(this.who(chatId, agentId), file))
    return !!had?.print && had.print === printOf(file)
  }

  /** A step of this agent is about to run: `born` it writes where nothing is, `text` names what else it may change. */
  begins(chatId: string, agentId: string, born: string[], text: string): void {
    const who = this.who(chatId, agentId)
    const low = text.toLowerCase()
    for (const [key, f] of this.files) {
      if (f.who !== who || !f.print || !low.includes(path.basename(f.file).toLowerCase())) continue
      // Somebody else was at it before this step: from here on it is not only this agent's.
      if (f.print === printOf(f.file)) f.print = null
      else this.files.delete(key)
    }
    for (const file of born) {
      if (!gone(file)) continue
      const key = this.key(who, file)
      this.files.delete(key)
      this.files.set(key, { who, file, print: null })
    }
    while (this.files.size > MOST) this.files.delete(this.files.keys().next().value!)
  }

  /** Its steps have ended, and none is under way: what they left is what counts. */
  ended(chatId: string, agentId: string): void {
    const who = this.who(chatId, agentId)
    for (const [key, f] of this.files) {
      if (f.who !== who || f.print) continue
      f.print = printOf(f.file)
      if (!f.print) this.files.delete(key)
    }
  }
}
