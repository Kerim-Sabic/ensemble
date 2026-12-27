import fs from 'node:fs'
import { look, type Tree } from '../copy-base'

// What is never deleted or moved by the app, wherever it lies: a look at names, never at contents. Finding one means the
// whole folder stays. A name too many here costs some room; one too few could cost somebody's sign-in.

const FOLDER = /^(?:\.git|\.hg|\.svn|\.jj|\.claude.*|\.codex.*|\.gemini.*|\.grok.*|\.cursor|\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.password-store|user data|local storage|indexeddb|savegames?|saved games)$/
const FILE = /^(?:login data.*|cookies(?:-journal)?|web data|local state|key[34]\.db|logins\.json|cookies\.sqlite|\.env(?:\..+)?|\.?credentials(?:\.json)?|auth\.json|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|\.netrc|\.npmrc|\.pgpass)$/
const KIND = /\.(?:db|db3|sqlite3?|sqlite-wal|mdb|accdb|mdf|ldf|dump|ndf|ibd|fdb|gdb|realm|mdbx|rdb|vhdx?|avhdx?|vmdk|vdi|qcow2?|hdd|ova|vmem|vmsn|img|wim|sparseimage|bak|bkf|tib|tibx|gho|vbk|ost|pst|kdbx?|key|pem|p12|pfx|jks|keystore|sav)$/

const WHAT: [RegExp, string][] = [[/^\.(?:git|hg|svn|jj)$/, 'a project with its own history'], [FOLDER, 'sign-ins, settings or saved games'], [FILE, 'sign-ins or keys']]

/** Why an entry keeps its folder, or null. `rel` has forward slashes. */
export function precious(rel: string, st: Pick<fs.Stats, 'size' | 'blocks'> & { isFile(): boolean }): string | null {
  const parts = rel.toLowerCase().split('/')
  const name = parts[parts.length - 1]
  // Installed packages bring sample keys and databases along: only a repository or a link to the cloud counts in there.
  const installed = parts.slice(0, -1).includes('node_modules')
  if (st.isFile() ? online(st) : false) return `${rel} is only online`
  if (installed && !/^\.(?:git|hg|svn|jj)$/.test(name)) return null
  for (const [like, what] of WHAT) if (like.test(name)) return `it holds ${what} (${rel})`
  return KIND.test(name) && name !== 'thumbs.db' ? `it holds a database, a backup, a virtual disk or a key (${rel})` : null
}

/** A file with a size and nothing on the drive: a cloud program would fetch it if it were opened. Very small files live in the drive's own table and look alike. */
export const online = (st: Pick<fs.Stats, 'size' | 'blocks'>): boolean => st.size > 4096 && st.blocks === 0

export interface Seen extends Tree { why: string | null }

/** Walks a folder, opening nothing and entering no link. `why`: what in it means it has to stay. */
export async function see(dir: string, stop?: () => boolean): Promise<Seen> {
  let why: string | null = null
  const t = await look(dir, stop, undefined, (rel, st) => void (why ??= precious(rel, st)))
  return { ...t, why: why ?? (t.odd ? `it holds something of an unusual kind (${t.odd})` : null) }
}
