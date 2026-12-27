// The files a command may write: agents change code with sed, a script or a here-document as often as with their edit
// tool, and nobody reports those. Used beside an edit (faults/) and for the tests of a change (tests/).
import fs from 'node:fs'
import path from 'node:path'

/** A command that may write a file. */
const WRITES = /(?:^|[\s;&|(])(?:sed\s+(?:-\S+\s+)*-[a-zA-Z]*i|perl\s+-\S*i|python3?|node|ruby|tee|mv|cp|rm|patch|prettier|eslint|biome|git\s+(?:checkout|restore|apply|mv|rm|revert)|set-content|add-content|out-file|move-item|copy-item|remove-item)(?=\s|$)|[^-=0-9&>]>{1,2}\s*[^&\s>]/im

/** The files a command names, as far as its words say it. */
export function filesNamed(command: string, cwd: string): string[] {
  if (!WRITES.test(command) || command.length > 200_000) return []
  const out = new Set<string>()
  for (const m of command.matchAll(/(?<![\w./\\:-])((?:[A-Za-z]:)?[\w./\\@+*-]+\.(?:[cm]?[jt]sx?|py|json|ya?ml|s?css|less|html?))(?![\w-])/g)) {
    // Git Bash writes C:\ as /c/.
    const named = process.platform === 'win32' ? m[1]!.replace(/^\/([a-z])\//i, '$1:/') : m[1]!
    const at = path.resolve(cwd, named)
    if (!named.includes('*')) out.add(at)
    else if (!path.dirname(named).includes('*')) {
      const [a, b] = path.basename(at).split('*') as [string, string]
      try { for (const f of fs.readdirSync(path.dirname(at))) if (f.startsWith(a) && f.endsWith(b) && out.size < 40) out.add(path.join(path.dirname(at), f)) } catch { /* no such folder */ }
    }
    if (out.size >= 40) break
  }
  return [...out]
}
