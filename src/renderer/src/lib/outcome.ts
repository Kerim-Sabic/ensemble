// What came out of a piece of work, read off the rows of everyone who took part: the files that changed, the
// pictures that were made, how the last run of each check went, and the answer. Only what is on record.
// Pure, so scripts/checks/outcome90.ts can check it.

import type { Item } from '@shared/types'
import { describeTool, IMAGE_EXT } from '@shared/tools'
import { runOf, runSummary } from '@shared/trace'
import { firstAfter } from '@shared/worktime'
import { changeOf, passed } from './scene'
import { normPath } from './derive'

export interface OutFile {
  path: string
  plus: number
  minus: number
  /** False when a row no longer holds all of a change, so the count is left out. */
  counted: boolean
  made: boolean
  who: string[]
  /** Its latest change, to go and look at. */
  item: string
  at: number
}

export interface OutCheck {
  what: string
  command: string
  /** "14 passed", "2 failed", or how it ended when it did not say. */
  sum: string
  ok: boolean
  who: string
  item: string
  at: number
}

export interface Outcome {
  files: OutFile[]
  pictures: { path: string; who: string; at: number; caption?: string }[]
  checks: OutCheck[]
  answer: { id: string; text: string } | null
  commands: number
  lookups: number
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export function outcomeOf(rows: Record<string, Item[]>, from: number, to: number, leadId: string | undefined): Outcome {
  const files = new Map<string, OutFile>()
  const pictures = new Map<string, Outcome['pictures'][number]>()
  const checks = new Map<string, OutCheck>()
  let answer: Outcome['answer'] = null
  let commands = 0
  let lookups = 0
  const change = (path: string, who: string, id: string, at: number, made: boolean, c: { plus: number; minus: number } | null): void => {
    const key = normPath(path)
    const had = files.get(key)
    if (!had) files.set(key, { path, plus: c?.plus || 0, minus: c?.minus || 0, counted: !!c, made, who: [who], item: id, at })
    else {
      had.plus += c?.plus || 0
      had.minus += c?.minus || 0
      had.counted &&= !!c
      if (!had.who.includes(who)) had.who.push(who)
      if (at >= had.at) Object.assign(had, { item: id, at })
    }
  }
  for (const [who, items] of Object.entries(rows)) {
    for (let i = firstAfter(items, from); i < items.length && items[i].ts <= to; i++) {
      const it = items[i]
      if (it.kind === 'assistant' && who === leadId && it.text.trim()) answer = { id: it.id, text: it.text }
      else if (it.kind === 'image' && !it.media) pictures.set(normPath(it.path), { path: it.path, who, at: it.ts, caption: it.caption })
      else if (it.kind === 'tool') {
        const { icon } = describeTool(it.name, it.input)
        const input = obj(it.input)
        if (icon === 'web' || icon === 'read' || icon === 'search') lookups++
        if (icon === 'terminal') {
          commands++
          const command = str(input.command)
          const what = it.status === 'running' ? null : runOf(command)
          if (what) {
            const sum = passed(runSummary(it.output || ''))
            const old = checks.get(what)
            // The last run of a check is the one that counts.
            if (!old || it.ts >= old.at) checks.set(what, { what, command, sum: sum || (it.status === 'error' ? 'failed' : 'finished'), ok: it.status === 'done' && !/failed$/.test(sum || ''), who, item: it.id, at: it.ts })
          }
        }
        if ((icon === 'write' || icon === 'edit') && it.status === 'done') {
          if (Array.isArray(input.changes)) {
            const list = (input.changes as unknown[]).map(obj).filter((c) => str(c.path))
            for (const c of list) change(str(c.path), who, it.id, it.ts, str(c.kind) === 'add', str(c.diff) ? changeOf({ ...it, input: { changes: [c] } }) : null)
          } else {
            const path = str(input.file_path) || str(input.notebook_path) || str(input.path)
            if (path && !IMAGE_EXT.test(path)) change(path, who, it.id, it.ts, icon === 'write' && /creat/i.test(it.output || ''), changeOf(it))
          }
        }
      }
    }
  }
  // A file made in this piece of work is new however often it was changed after that: what counts is how long it became.
  for (const f of files.values()) if (f.made && f.counted) Object.assign(f, { plus: Math.max(0, f.plus - f.minus), minus: 0 })
  return {
    files: [...files.values()].sort((a, b) => b.plus + b.minus - (a.plus + a.minus) || a.path.localeCompare(b.path)),
    pictures: [...pictures.values()].sort((a, b) => a.at - b.at),
    checks: [...checks.values()].sort((a, b) => Number(a.ok) - Number(b.ok) || b.at - a.at),
    answer,
    commands,
    lookups,
  }
}
