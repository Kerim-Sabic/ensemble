// The folder of an open page: tells which of its files changed, once they have settled. Nothing is watched otherwise.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { refused } from './site'

const SETTLE = 120
const AT_MOST = 600

export function watchSite(root: string, changed: (files: string[]) => void): () => void {
  let files = new Set<string>()
  let timer: NodeJS.Timeout | undefined
  let since = 0
  let over = false
  const fire = (): void => {
    timer = undefined
    const list = [...files]
    files = new Set()
    if (!over && list.length) changed(list)
  }
  // A home folder or a whole drive changes all the time: only the page's own level is watched there.
  const wide = !path.relative(root, os.homedir()).startsWith('..') && !path.isAbsolute(path.relative(root, os.homedir()))
  let watcher: fs.FSWatcher | undefined
  try {
    watcher = fs.watch(root, { recursive: !wide, persistent: false }, (_type, name) => {
      if (over || !name) return
      const rel = String(name).replace(/\\/g, '/')
      const parts = rel.split('/')
      // Editors write beside the file first; nothing the page cannot load matters to it.
      if (parts.some(refused) || !/\.[a-z0-9]{1,11}$/i.test(rel) || /\.(tmp|swp|crswap|log)$/i.test(rel)) return
      files.add(rel)
      if (files.size > 500) files = new Set([...files].slice(-200))
      const now = Date.now()
      if (!timer) since = now
      clearTimeout(timer)
      timer = setTimeout(fire, Math.max(0, Math.min(SETTLE, since + AT_MOST - now)))
    })
    watcher.on('error', () => { watcher?.close() })
  } catch {
    /* the page still opens; it is read again when it is opened again */
  }
  return () => {
    over = true
    clearTimeout(timer)
    watcher?.close()
  }
}
