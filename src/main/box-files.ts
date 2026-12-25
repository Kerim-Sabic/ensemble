// What the message box asks of this computer while the person types: the names of the files in the chat's folder
// (for "@"), and a home for a long pasted text. Nothing is read but names, and nothing leaves the computer.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Attachment } from '@shared/types'
import { git } from './code/disk'
import { isSecret } from './code/skip'

/** More names than anyone looks through, and few enough to search between two key presses. */
export const NAMES_MAX = 12_000
const WALK_MS = 1200
const FRESH_MS = 20_000
/** Other people's code and what a build makes: never what "@" is after. */
const LEFT_OUT = /(?:^|\/)(?:node_modules|bower_components|vendor|dist|out|build|target|\.git|\.next|\.cache|\.venv|venv|__pycache__|coverage)\//

const worth = (file: string): boolean => !!file && file.length < 400 && !LEFT_OUT.test(file) && !isSecret(file)

/** A folder without git: read level by level, so the names near the top come first and a huge one only costs a moment. */
async function walk(root: string): Promise<string[]> {
  const files: string[] = []
  const next = ['']
  const until = Date.now() + WALK_MS
  while (next.length && files.length < NAMES_MAX && Date.now() < until) {
    const dir = next.shift()!
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && rel.split('/').length < 8 && worth(`${rel}/a`)) next.push(rel)
      } else if (e.isFile() && worth(rel)) files.push(rel)
    }
  }
  return files
}

const same = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
const kept = new Map<string, { at: number; names: Promise<string[]> }>()

/** The files of a folder, with forward slashes. Asked again within a few seconds, it answers with what it has. */
export function fileNames(cwd: string): Promise<string[]> {
  // The home folder and a whole drive are no project.
  if (!cwd || !path.isAbsolute(cwd) || same(cwd, os.homedir()) || path.resolve(cwd) === path.parse(path.resolve(cwd)).root) return Promise.resolve([])
  const was = kept.get(cwd)
  if (was && Date.now() - was.at < FRESH_MS) return was.names
  const names = git(cwd, ['ls-files', '-co', '--exclude-standard', '-z', '--deduplicate'], 4000).then((out) => (out ? out.split('\0').filter(worth) : walk(cwd))).then((all) => all.slice(0, NAMES_MAX), () => [])
  if (kept.size > 8) kept.delete(kept.keys().next().value!)
  kept.set(cwd, { at: Date.now(), names })
  return names
}

export const TEXT_MAX = 5_000_000

/** A long pasted text as a file beside the pasted pictures, so it goes with the message as one. */
export function saveText(dataDir: string, text: string): Attachment | null {
  if (!text.trim() || text.length > TEXT_MAX) return null
  const dir = path.join(dataDir, 'pasted')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  let name = `pasted-${stamp}.txt`
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `pasted-${stamp}-${n}.txt`
  const file = path.join(dir, name)
  fs.writeFileSync(file, text, 'utf8')
  // On its chip and to the agents it is what it is; the time stays in the file's own name.
  return { path: file, name: 'Pasted text.txt', kind: 'file' }
}
