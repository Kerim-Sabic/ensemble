// Opening a link from a reply that points at something on this computer (see src/shared/links.ts).
// A click never runs anything: archives, installers and scripts are shown in their folder instead.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SHOW_ONLY, TEXT_EXT } from '@shared/links'

export type LocalOpen = 'opened' | 'shown' | 'copied'

/** The file or folder a link names, as it is on disk, or null when there is nothing there. */
export function resolveLocal(raw: string): string | null {
  let p = String(raw || '').trim()
  if (!p) return null
  if (/^~[\\/]/.test(p)) p = path.join(os.homedir(), p.slice(2))
  p = path.resolve(p)
  const tries = [p]
  // A line number the window did not recognise: file.ts:530.
  const m = /^(.*\.[\w-]+):\d+(?::\d+)?$/.exec(p)
  if (m) tries.push(m[1])
  for (const t of tries) {
    try {
      fs.statSync(t)
      return t
    } catch {
      /* not there */
    }
  }
  return null
}

export interface LocalHost {
  openPath(p: string): Promise<string>
  showItemInFolder(p: string): void
  writeText(text: string): void
}

/** Most text copied from a link: a captions file, a prompt, a list. Larger files are opened instead. */
const COPY_MAX = 1024 * 1024

/**
 * Does what a click on a local link should: opens the file or folder with its usual app, shows
 * archives and anything that runs in their folder, or puts a text file's words on the clipboard
 * when the link asked for that. Throws, in words for the user, when there is nothing there.
 */
export async function openLocal(raw: string, how: 'open' | 'copy', host: LocalHost): Promise<LocalOpen> {
  const p = resolveLocal(raw)
  if (!p) throw new Error(`That file is not there any more: ${raw}`)
  const st = fs.statSync(p)
  if (st.isDirectory()) {
    const err = await host.openPath(p)
    if (err) throw new Error(err)
    return 'opened'
  }
  if (how === 'copy' && TEXT_EXT.test(p) && st.size <= COPY_MAX) {
    host.writeText(fs.readFileSync(p, 'utf8'))
    return 'copied'
  }
  if (SHOW_ONLY.test(p)) {
    host.showItemInFolder(p)
    return 'shown'
  }
  const err = await host.openPath(p)
  if (err) {
    // No app is set to open it: show it in its folder, where the user can choose one.
    host.showItemInFolder(p)
    return 'shown'
  }
  return 'opened'
}
