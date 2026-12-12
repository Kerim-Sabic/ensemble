import type { Chat } from '@shared/types'

/** The store supplies newest first. One conversation per working directory, with
 * the selected directory first. An explicit sidebar folder is a hard boundary. */
export function recentWork(chats: Chat[], cwd: string | null, folder: string | null, windows: boolean): Chat[] {
  const key = (path: string) => windows ? path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase() : path.replace(/\/+$/, '') || '/'
  const target = cwd ? key(cwd) : null
  const found: Chat[] = []
  const seen = new Set<string>()
  for (const c of chats) {
    if (!c.cwd || c.watchId || (folder && c.folderId !== folder) || !c.title.trim() ||
        (!c.snippet && !c.recovery && !c.titleLocked && /^new chat$/i.test(c.title.trim()))) continue
    const k = key(c.cwd)
    if (seen.has(k)) continue
    if (k === target) found.unshift(c)
    else if (found.length < 3) found.push(c)
    else continue
    seen.add(k)
    if (found.length >= 3 && (target === null || seen.has(target))) break
  }
  return found.slice(0, 3)
}
