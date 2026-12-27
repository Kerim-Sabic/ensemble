// One writer at a time in a project's folder. Merging a task's copy, discarding one, "Take it" on a joined result and a
// piece from another person all come through here; whoever comes second waits its turn and is told who is at it.
import { AsyncLocalStorage } from 'node:async_hooks'
import fs from 'node:fs'
import path from 'node:path'
import { gitRoot } from './repository'

/** The project a folder belongs to: its git folder, which every checkout of it shares, or the folder itself. */
export function projectOf(dir: string): string {
  let at = path.resolve(dir)
  const root = gitRoot(at)
  if (root) {
    at = path.join(root, '.git')
    try {
      // A checkout beside the project has a file here that names its own part of the project's git folder.
      if (fs.statSync(at).isFile()) {
        at = path.resolve(root, /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(at, 'utf8'))?.[1].trim() || '.git')
        const shared = path.join(at, 'commondir')
        if (fs.existsSync(shared)) at = path.resolve(at, fs.readFileSync(shared, 'utf8').trim())
      }
    } catch { /* what git itself says about it comes with the work */ }
  }
  try { at = fs.realpathSync.native(at) } catch { /* gone: the work itself says so */ }
  return process.platform === 'win32' ? at.toLowerCase() : at
}

interface Turn { who: string; over: boolean; done: Promise<void> }

export class FolderLine {
  private lines = new Map<string, Turn[]>()
  private inside = new AsyncLocalStorage<Map<string, Turn>>()

  /** Who writes into this project now, in words; '' when nobody does. */
  at(dir: string): string {
    return this.lines.get(projectOf(dir))?.[0]?.who || ''
  }

  /**
   * Runs `work` alone in the project `dir` belongs to, after whoever came before. `waits` hears once who that is.
   * Asked for again from inside the same work it goes straight on. Whatever `work` ends with, the next one comes.
   */
  async turn<T>(dir: string, who: string, work: () => Promise<T>, waits?: (who: string) => void): Promise<T> {
    const key = projectOf(dir)
    const held = this.inside.getStore()
    if (held?.get(key)?.over === false) return work()
    let end!: () => void
    const me: Turn = { who, over: false, done: new Promise<void>((r) => { end = r }) }
    const line = this.lines.get(key) || []
    if (!line.length) this.lines.set(key, line)
    const before = line.at(-1)
    line.push(me)
    try {
      if (before) {
        try { waits?.(line[0].who) } catch { /* telling is not the work */ }
        await before.done
      }
      return await this.inside.run(new Map([...(held || []), [key, me]]), work)
    } finally {
      me.over = true
      line.splice(line.indexOf(me), 1)
      if (!line.length) this.lines.delete(key)
      end()
    }
  }
}
