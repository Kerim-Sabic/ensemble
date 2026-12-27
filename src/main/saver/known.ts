// Know instead of search: what the team already learned about a project, held against its files as they are now.
// Two sources, both on this computer and both without a model: the notes in the team's memory, and the checks that
// passed in earlier work, which the app writes down itself (<data>/known/<project>.json).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { rankNotes, scopeKey } from '@shared/memory'
import { evidenceAt, expired } from '@shared/project-memory'
import type { MemoryNote } from '@shared/types'
import { readJson, writeJson } from '../util'
import type { Notes } from './notes'

interface Known { checks: { command: string; at: number; times: number }[] }
const KEPT = 40
const DAY = 86_400_000
/** What a note must score to be about the request at all, beside the best one. */
const NEAR = 0.45

export class ProjectKnowledge {
  constructor(private root: string) {}
  private file(cwd: string): string {
    return path.join(this.root, `${createHash('sha1').update(scopeKey(cwd) || '').digest('hex').slice(0, 16)}.json`)
  }

  /** The checks of a piece of work that is done: those that passed are worth knowing, one that fails now is not. */
  learn(cwd: string, checks: Notes['checks'], at = Date.now()): void {
    // A long one with paths of its own is about that one job.
    const list = checks.filter((c) => c.command.length <= 160 && !/[\n;]|&&\s*(?:git|rm|del)\b/.test(c.command))
    if (!list.length) return
    const all = readJson<Known>(this.file(cwd), { checks: [] })
    const map = new Map(all.checks.map((c) => [c.command, c]))
    for (const c of list) {
      if (!c.ok) map.delete(c.command)
      else map.set(c.command, { command: c.command, at, times: (map.get(c.command)?.times || 0) + 1 })
    }
    const next = [...map.values()].sort((a, b) => b.at - a.at).slice(0, KEPT)
    if (JSON.stringify(next) === JSON.stringify(all.checks)) return
    try {
      fs.mkdirSync(this.root, { recursive: true })
      writeJson(this.file(cwd), { checks: next })
    } catch {
      /* A full drive: nothing is learned, nothing breaks. */
    }
  }

  /** What is known and bears on a request, or ''. At most `most` characters. */
  forWork(cwd: string, text: string, notes: MemoryNote[], most = 1600, now = Date.now()): string {
    const out: string[] = []
    let room = most
    const add = (line: string): void => {
      if (line.length + 1 > room) return
      out.push(line)
      room -= line.length + 1
    }
    const hits = rankNotes(notes.filter((n) => n.status !== 'waiting' && n.trust !== 'outside' && !expired(n, now)), text, { scope: cwd })
    for (const { note: n } of hits.filter((h) => h.score >= hits[0].score * NEAR).slice(0, 5)) {
      const state = held(cwd, `${n.title} ${n.body}`, evidenceAt(n))
      if (state === null) continue
      const body = n.body.replace(/\s+/g, ' ').trim()
      add(`- ${n.title}: ${body.length > 360 ? `${body.slice(0, 359).trimEnd()}… (all of it: memory_search)` : body}${n.trust === 'inferred' || n.trust === 'legacy' ? ' (not confirmed by the user)' : ''}${state}`)
    }
    const checks = readJson<Known>(this.file(cwd), { checks: [] }).checks.filter((c) => now - c.at < 60 * DAY && runnable(cwd, c.command)).sort((a, b) => b.times - a.times || b.at - a.at).slice(0, 3)
    if (checks.length) add(`- Checks that passed here before: ${checks.map((c) => `\`${c.command}\``).join(', ')}`)
    return out.length ? `Known about this project from earlier work, held against its files a moment ago:\n${out.join('\n')}` : ''
  }
}

const PATH = /(?:[a-zA-Z]:)?(?:[\w@.-]*[\\/])+[\w@.-]+\.[a-z]{1,5}\b/g
/** What a note's files say about it now: '' as then, words where one changed or went, null when all it speaks of is gone. */
export function held(cwd: string, text: string, at: number): string | null {
  const files = [...new Set((text.replace(/https?:\/\/\S+/g, ' ').match(PATH) || []))].slice(0, 8)
  const gone: string[] = []
  const newer: string[] = []
  for (const f of files) {
    try {
      const s = fs.statSync(path.resolve(cwd, f))
      if (s.isFile() && s.mtimeMs > at + 60_000) newer.push(path.basename(f))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') gone.push(path.basename(f))
    }
  }
  if (files.length && gone.length === files.length) return null
  const say = [gone.length ? `${gone.slice(0, 3).join(', ')} ${gone.length === 1 ? 'is' : 'are'} not there any more` : '', newer.length ? `${newer.slice(0, 3).join(', ')} changed since: look before you rely on it` : ''].filter(Boolean)
  return say.length ? ` [${say.join('; ')}]` : ''
}

/** Whether a command could still run: its script is in package.json, and the file it names is there. */
export function runnable(cwd: string, command: string): boolean {
  const script = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)/.exec(command)?.[1]
  if (script && !['test', 'exec', 'dlx', 'install', 'vitest', 'tsc', 'jest', 'eslint'].includes(script)) {
    const scripts = readJson<{ scripts?: Record<string, string> }>(path.join(cwd, 'package.json'), {}).scripts
    if (!scripts?.[script]) return false
  }
  const file = /^(?:node|python3?|py|tsx|bash|sh)\s+(?:-\w+\s+)*([\w@./\\-]+\.\w+)/.exec(command)?.[1]
  return !file || fs.existsSync(path.resolve(cwd, file))
}
