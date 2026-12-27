// The first start: where a first job may run, and what the app saw in a folder. Pure, so it can be checked with made-up folders.

/** What the app saw in a folder: its name, the names at its top level, and whether it is a git repository. */
export interface FolderProbe {
  path: string
  name: string
  /** File and folder names at the top level (folders end with "/"). A few hundred at most. */
  entries: string[]
  git: boolean
  /** Set when the folder could not be read. */
  missing?: boolean
}

// ───────────── where the first task runs ─────────────

/** A path in one shape for comparing: forward slashes, no trailing slash, lower case for Windows paths. */
export function pathKey(p: string): string {
  const raw = String(p || '').trim()
  let s = raw.replace(/\\/g, '/')
  const win = /^[a-z]:/i.test(s) || s.startsWith('//')
  s = s.replace(/\/+$/, '')
  if (/^[a-z]:$/i.test(s)) s += '/'
  if (!s && /^[\\/]/.test(raw)) s = '/'
  return win ? s.toLowerCase() : s
}

const isRoot = (k: string): boolean => k === '/' || /^[a-z]:\/$/i.test(k) || /^\/\/[^/]+(\/[^/]+)?$/.test(k)

/** Folders of a person's own that hold their files, never a working folder by themselves. */
const PERSONAL = /^(desktop|documents|downloads|pictures|music|videos|movies|library|appdata|onedrive|onedrive - .+|icloud drive)$/i

const baseName = (p: string): string => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''

/**
 * Why a folder must not be where a first task runs, in one plain sentence, or null when it is fine:
 * a drive root, the home folder, a folder that holds the home folder, or a personal folder such as
 * Documents itself. The team can change any file in the folder it works in.
 */
export function unsafeFolder(dir: string | null | undefined, home: string): string | null {
  const k = pathKey(dir || '')
  if (!k) return null
  const h = pathKey(home)
  const why = 'the team can change any file in the folder it works in'
  if (isRoot(k)) return `Not the top of a drive: ${why}, so choose a project folder.`
  if (h && k === h) return `Not your home folder: ${why}, so choose a project folder inside it.`
  if (h && h.startsWith(`${k}/`)) return `Not a folder that holds your home folder: ${why}, so choose a project folder.`
  const parent = k.slice(0, k.lastIndexOf('/')) || '/'
  const grand = parent.slice(0, parent.lastIndexOf('/')) || '/'
  const name = baseName(String(dir))
  // Documents, Desktop and the like, right in the home folder or in its OneDrive.
  if (PERSONAL.test(name) && (parent === h || (grand === h && /^onedrive/i.test(baseName(parent)))))
    return `Not your ${name} folder itself: ${why}, so choose a project folder inside it.`
  return null
}

/**
 * Where a first task runs when nobody chose a folder: a new folder of the app's own, "Ensemble" in
 * Documents (or in the home folder when there is no Documents). Never the home folder, a personal
 * folder itself or a drive root. Pure: the caller creates it.
 */
export function appFolder(home: string, documents?: string | null): string {
  const sep = /^[a-z]:/i.test(home) || home.includes('\\') ? '\\' : '/'
  const join = (a: string, b: string): string => `${a.replace(/[\\/]+$/, '')}${sep}${b}`
  const docs = documents && !isRoot(pathKey(documents)) && pathKey(documents) !== pathKey(home) ? documents : ''
  const first = join(docs || home, 'Ensemble')
  return unsafeFolder(first, home) ? join(home, 'Ensemble') : first
}

/** A recent project found on this computer: a git folder that Claude Code or Codex worked in. */
export interface RecentProject {
  path: string
  name: string
  /** When it was last worked in (ms), as far as the app can tell. */
  at: number
}

/** What the first-run screen offers for the folder: the app's own folder and recent projects. */
export interface FirstFolders {
  app: string
  recent: RecentProject[]
}
