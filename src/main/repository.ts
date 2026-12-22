import fs from 'node:fs'
import path from 'node:path'

function canonical(dir: string): string {
  // Compare like Git, including /var -> /private/var on macOS. A missing boundary can
  // still be compared lexically. Never make a network probe to resolve a UNC entry.
  if (process.platform === 'win32' && /^[/\\]{2}/.test(dir)) return dir
  try { return fs.realpathSync.native(dir) } catch { return dir }
}

const key = (p: string) => process.platform === 'win32' ? p.toLowerCase() : p

/** Cheap discovery for worktree decisions and replay. Git checks the starting
 * directory itself, but stops before ascending into a configured ceiling. */
export function gitRoot(dir: string): string | null {
  let at = path.resolve(dir)
  const spec = process.env.GIT_CEILING_DIRECTORIES
  const ceilings = new Set<string>()
  if (spec) {
    at = canonical(at)
    let resolveLinks = true
    for (const value of spec.split(path.delimiter)) {
      if (!value) resolveLinks = false
      else if (path.isAbsolute(value)) {
        const full = path.resolve(value)
        ceilings.add(key(resolveLinks ? canonical(full) : full))
      }
    }
  }
  for (;;) {
    if (fs.existsSync(path.join(at, '.git'))) return at
    const up = path.dirname(at)
    if (up === at || ceilings.has(key(up))) return null
    at = up
  }
}
