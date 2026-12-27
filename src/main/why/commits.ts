// Where no request is known, the project's own history may say why a line is there. Git is only asked to read, in the
// quiet way of src/main/code/disk.ts, and starts no program a project names.
import fs from 'node:fs'
import path from 'node:path'
import type { WhyCommit } from '@shared/why'
import { git } from '../code/disk'
import { realPath } from '../guard'
import { align, unitsOf } from './lines'

const WAIT_MS = 3000
/** The last file asked about, as its newest commit has it, and what its lines are from as far as asked. */
let last: { key: string; text: string; by: Map<number, WhyCommit | null> } | undefined

/** Is there a `.git` here or above? Starting Git only to hear that there is none takes longer than the rest of the answer. */
function inGit(dir: string): boolean {
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return true
    if (path.dirname(d) === d) return false
  }
}

/** The commit this line of the text is from. Null: no git, not in it yet, or too slow. */
export async function commitOf(full: string, text: string, line: number): Promise<WhyCommit | null> {
  const dir = path.dirname(realPath(full))
  if (!inGit(dir)) return null
  const name = path.basename(realPath(full))
  const [said, skips] = await Promise.all([git(dir, ['rev-parse', '--verify', 'HEAD'], WAIT_MS, 10_000), git(dir, ['config', '--get-all', 'blame.ignoreRevsFile'], WAIT_MS, 10_000)])
  // Blame opens that file whatever else it is told: not when the project names one on another computer.
  if (skips?.split('\n').some((f) => /^\s*[\\/]{2}/.test(f))) return null
  const head = said?.trim()
  if (!head) return null
  const key = `${head} ${dir} ${name}`
  if (last?.key !== key) {
    const was = await git(dir, ['cat-file', 'blob', `${head}:./${name}`], WAIT_MS, 4 * 1024 * 1024)
    if (was === null) return null
    last = { key, text: was, by: new Map() }
  }
  const mine = last
  const [from, units] = [unitsOf('x', mine.text), unitsOf('x', text)]
  const i = units.findIndex((u) => u.line === line)
  const at = i >= 0 && units[i].k ? align(from, units, () => 1)[i] : -1
  if (at < 0) return null
  const n = from[at].line
  if (!mine.by.has(n)) mine.by.set(n, read(await git(dir, ['blame', '--no-textconv', '-w', '--porcelain', '-L', `${n},${n}`, head, '--', name], WAIT_MS, 1024 * 1024)))
  return mine.by.get(n)!
}

function read(out: string | null): WhyCommit | null {
  const sha = /^[0-9a-f]{40,64}/.exec(out || '')?.[0]
  const of = (what: string): string => new RegExp(`^${what} (.*)$`, 'm').exec(out!.split('\n\t')[0])?.[1] ?? ''
  return sha ? { sha, subject: of('summary'), author: of('author'), at: Number(of('author-time')) * 1000 } : null
}
