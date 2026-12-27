// The tests that cover what an agent has just changed, named without being asked (find_code knows them).
import path from 'node:path'
import type { AfterPart } from '../after-step'
import { below } from '../safe/lies'
import type { ProjectMap } from './map'

const WAIT_MS = 1500
const MOST = 6

/** Out of find_code's answer about one file. */
export const testsIn = (text: string): string[] =>
  (/^Tests that cover it \(\d+\): (.+)$/m.exec(text)?.[1] || '').split(', ').map((s) => s.trim()).filter((s) => s && s !== '…')

/** The files that use it, out of the same answer. */
export const usersIn = (text: string): string[] =>
  (/^Used by \(\d+\): (.+)$/m.exec(text)?.[1] || '').split(', ').map((s) => s.trim()).filter((s) => s && s !== '…')

/** The tests that reach a file: its own, or where it has none those of the files that use it. */
export async function testsOf(map: Pick<ProjectMap, 'find'>, root: string, rel: string): Promise<string[]> {
  const text = await map.find(root, '', rel)
  const own = testsIn(text)
  if (own.length) return own
  return [...new Set((await Promise.all(usersIn(text).slice(0, 4).map((f) => map.find(root, '', f)))).flatMap(testsIn))].slice(0, 12)
}

/** One sentence, or nothing: no test is known, or the map does not say in time. Never holds a step up for long. */
export async function coveredBy(map: Pick<ProjectMap, 'usable' | 'find'>, root: string, files: string[], wait = WAIT_MS): Promise<string> {
  if (!map.usable(root)) return ''
  const rels = files.map((f) => below(root, f)).filter((r): r is string => !!r).slice(0, 12)
  if (!rels.length) return ''
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), wait) })
  const found = await Promise.race([Promise.all(rels.map((r) => map.find(root, '', r).catch(() => ''))), late])
  clearTimeout(timer)
  if (!found) return ''
  const tests = [...new Set(found.flatMap(testsIn))].filter((t) => !rels.includes(t))
  if (!tests.length) return ''
  return `Tests that cover ${rels.length === 1 ? rels[0] : 'these files'}: ${tests.slice(0, MOST).join(', ')}${tests.length > MOST ? ` and ${tests.length - MOST} more` : ''}.`
}

/** For src/main/after-step.ts: once for each file in a reply. */
export function testsPart(map: () => Pick<ProjectMap, 'usable' | 'find'>): AfterPart['say'] {
  const told = new WeakMap<object, Set<string>>()
  return ({ root, edits, turn }) => {
    const had = told.get(turn) || new Set<string>()
    told.set(turn, had)
    const fresh = edits.map((f) => path.resolve(root, f)).filter((f) => !had.has(f))
    for (const f of fresh) had.add(f)
    return fresh.length ? coveredBy(map(), root, fresh) : ''
  }
}

/** The right names beside an error of a package, once each in a reply. */
export function namesPart(map: () => Pick<ProjectMap, 'names'>): AfterPart['say'] {
  const told = new WeakMap<object, Set<string>>()
  return async ({ commands, turn }) => {
    const had = told.get(turn) || new Set<string>()
    told.set(turn, had)
    const all = await Promise.all(commands.filter((c) => c.failed !== false).slice(0, 4).map((c) => map().names(c.cwd, c.output)))
    const fresh = [...new Set(all.flat())].filter((l) => !had.has(l))
    for (const l of fresh) had.add(l)
    return fresh
  }
}
