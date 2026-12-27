// The tests that cover what an agent has just changed, named without being asked (find_code knows them).
import path from 'node:path'
import type { ProjectMap } from './map'

const WAIT_MS = 1500
const MOST = 6

/** Out of find_code's answer about one file. */
export const testsIn = (text: string): string[] =>
  (/^Tests that cover it \(\d+\): (.+)$/m.exec(text)?.[1] || '').split(', ').map((s) => s.trim()).filter((s) => s && s !== '…')

/** One sentence, or nothing: no test is known, or the map does not say in time. Never holds a step up for long. */
export async function coveredBy(map: Pick<ProjectMap, 'usable' | 'find'>, root: string, files: string[], wait = WAIT_MS): Promise<string> {
  if (!map.usable(root)) return ''
  const rels = files.map((f) => path.relative(root, path.resolve(root, f)).replace(/\\/g, '/')).filter((r) => r && !r.startsWith('..') && !path.isAbsolute(r)).slice(0, 12)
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
