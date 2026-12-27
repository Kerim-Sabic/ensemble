// Which files of a folder are its documents: what git or the folder's own .gitignore leaves out stays out, and so do
// files that hold keys or passwords. No link is followed.
import fs from 'node:fs'
import path from 'node:path'
import { git } from '../code/disk'
import { isSource, langOf } from '../code/scan'
import { isSecret, wanted } from '../code/skip'
import { PAPER, PLAIN, UNREAD } from './types'

const WALK_MAX = 80_000
const WALK_MS = 15_000
/** Lists of passwords as people keep them. Never read, never named. */
const KEPT = /(?:^|\/)[^/]*(?:pass(?:w[oö]rt(?:e|er)?|words?|woerter)|kennw(?:ort|örter|oerter)|zugangsdaten|login-?daten|logins?|recovery[-_ ]?(?:codes?|keys?|phrase)|seed[-_ ]?phrase)[^/]*$/i
export const secret = (rel: string): boolean => isSecret(rel) || KEPT.test(rel.normalize('NFC'))

/** One line of a .gitignore as a test on a path below its folder. */
function rule(line: string): { test: RegExp; not: boolean; dir: boolean } | null {
  let s = line.replace(/(?<!\\)\s+$/, '')
  if (!s || s.startsWith('#')) return null
  const not = s.startsWith('!')
  if (not) s = s.slice(1)
  const dir = s.endsWith('/')
  if (dir) s = s.slice(0, -1)
  const rooted = s.includes('/')
  s = s.replace(/^\//, '')
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '*') {
      if (s[i + 1] === '*') { i++; if (s[i + 1] === '/') { i++; out += '(?:.*/)?' } else out += '.*' } else out += '[^/]*'
    } else if (c === '?') out += '[^/]'
    else if (c === '[' && s.indexOf(']', i + 2) > 0) { const e = s.indexOf(']', i + 2); out += `[${s.slice(i + 1, e).replace(/^!/, '^').replace(/[\\\]]/g, '\\$&')}]`; i = e }
    else if (c === '\\' && i + 1 < s.length) out += s[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  try { return { test: new RegExp(`^${rooted ? '' : '(?:.*/)?'}${out}$`, process.platform === 'linux' ? '' : 'i'), not, dir } } catch { return null }
}

export interface Found { papers: string[]; /** Notes, pages and tables as text: documents only where there is no program. */ plain: string[]; unread: string[]; /** Files of a program. */ source: number; cut: boolean }

const okay = (rel: string, listed: boolean): boolean => {
  const cut = rel.lastIndexOf('/')
  return !/(?:^|\/)(?:~\$|\.)[^/]*$/.test(rel) && (cut < 0 || wanted(`${rel.slice(0, cut)}/a.ts`, listed)) && !secret(rel)
}

function sort(files: Iterable<string>, cut: boolean): Found {
  const out: Found = { papers: [], plain: [], unread: [], source: 0, cut }
  for (const f of files) {
    if (PAPER.test(f)) out.papers.push(f)
    else if (PLAIN.test(f)) out.plain.push(f)
    else if (UNREAD.test(f)) out.unread.push(f)
    else if (isSource(langOf(f) || '')) out.source++
  }
  return out
}

export async function documents(root: string): Promise<Found | null> {
  const said = await git(root, ['ls-files', '-co', '--exclude-standard', '-z', '--deduplicate'])
  if (said) return sort(said.split('\0').filter((f) => f && okay(f, true)), false)
  const files: string[] = []
  const next: { dir: string; rules: { at: string; list: NonNullable<ReturnType<typeof rule>>[] }[] }[] = [{ dir: '', rules: [] }]
  const until = Date.now() + WALK_MS
  let seen = 0
  while (next.length) {
    const { dir, rules } = next.shift()!
    let entries: fs.Dirent[]
    try { entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true }) } catch { if (!dir) return null; continue }
    let mine = rules
    if (entries.some((e) => e.name === '.gitignore' && e.isFile())) {
      const text = await fs.promises.readFile(path.join(root, dir, '.gitignore'), 'utf8').catch(() => '')
      mine = [...rules, { at: dir ? dir + '/' : '', list: text.slice(0, 200_000).split(/\r?\n/).map(rule).filter((r) => r !== null) }]
    }
    for (const e of entries) {
      if (++seen > WALK_MAX || Date.now() > until) return sort(files, true)
      if (e.isSymbolicLink()) continue
      const rel = dir ? `${dir}/${e.name}` : e.name, folder = e.isDirectory()
      if (!folder && !e.isFile()) continue
      // The last line that speaks of a path decides.
      let out = false
      for (const r of mine) for (const l of r.list) if ((!l.dir || folder) && l.test.test(rel.slice(r.at.length))) out = !l.not
      if (out) continue
      if (folder) { if (rel.split('/').length < 24 && okay(`${rel}/a`, true)) next.push({ dir: rel, rules: mine }) } else if (okay(rel, true)) files.push(rel)
    }
  }
  return sort(files, false)
}
