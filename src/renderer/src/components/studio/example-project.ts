// Which project a chat's creative examples belong to. A project is what it is for notes: the chat's own
// folder, or the project root the person opted it into under Memory › Project folders (the same rule,
// from @shared/project-scope, so sibling folders and parent monorepos never share examples by default).
//
// Pure: scripts/checks/studio-examples.ts holds it.

import { isPathWithin, normalizeProjectRoot, resolveProjectScope, scopeKey, type ProjectScopeInput } from '@shared/project-scope'
import { EXAMPLES_PREFIX } from './examples'

export interface ExampleProject {
  /** The key the examples are kept under, or '' when this chat cannot keep any. */
  project: string
  /** Why it cannot, in words for the person, or ''. */
  blocked: string
  /** The project as the window names it. */
  name: string
}

export const SHARED_BLOCK = 'Creative examples stay out of shared projects.'
export const NO_FOLDER_BLOCK = 'This chat has no project folder, so examples cannot be kept.'
export const ROOT_BLOCK = 'This chat works at the top of a drive, not in a project folder, so examples cannot be kept.'

const parts = (p: string): string[] => p.replace(/\\/g, '/').split('/').filter(Boolean)

/**
 * The opted-in root's name as the chat's folder spells it ("Orchid", not "orchid"), when that is plain.
 * Windows keys are lower case and POSIX keys keep their case, so the two are compared without it.
 */
function rootName(folder: string, root: string): string {
  const want = parts(root)
  const have = parts(folder)
  const last = want[want.length - 1] || root
  const spelled = !have.some((p) => p === '.' || p === '..') ? have[want.length - 1] : undefined
  return spelled && spelled.toLowerCase() === last.toLowerCase() ? spelled : last
}

/**
 * The project of a chat as examples see it. A chat of a shared project never gets examples (what is kept
 * on this computer stays out of shared work), and neither does one with no folder or one that works at
 * the top of a drive. `label` names a folder the way the window does ("Home folder").
 */
export function exampleProject(
  chat: { cwd?: string | null; shared?: unknown } | undefined,
  scopes: readonly ProjectScopeInput[] | null | undefined,
  label: (folder: string) => string,
): ExampleProject {
  if (chat?.shared) return { project: '', blocked: SHARED_BLOCK, name: '' }
  const folder = typeof chat?.cwd === 'string' ? chat.cwd.trim() : ''
  const own = scopeKey(folder)
  if (!folder || !own) return { project: '', blocked: NO_FOLDER_BLOCK, name: '' }
  if (!normalizeProjectRoot(folder)) {
    const relative = !/^(?:[a-zA-Z]:|[\\/])/.test(folder)
    return { project: '', blocked: relative ? NO_FOLDER_BLOCK : ROOT_BLOCK, name: '' }
  }
  const project = resolveProjectScope(folder, scopes) || own
  return { project, blocked: '', name: project === own ? label(folder) : rootName(folder, project) }
}

/**
 * Projects inside this one whose examples were kept before the person made this folder one project
 * (Memory › Project folders): they are not used here, but this project can still delete them. From the
 * keys of this window's storage; nothing outside this project is listed.
 */
export function nestedProjects(keys: readonly string[], project: string, scopes: readonly ProjectScopeInput[] = []): string[] {
  if (!project || !scopes.length || resolveProjectScope(project, scopes) !== project) return []
  const out = new Set<string>()
  for (const k of keys) {
    if (!k.startsWith(EXAMPLES_PREFIX)) continue
    let p: unknown
    try {
      p = JSON.parse(k.slice(EXAMPLES_PREFIX.length))
    } catch {
      continue
    }
    if (typeof p === 'string' && scopeKey(p) === p && p !== project && isPathWithin(p, project) &&
        resolveProjectScope(p, scopes) === project) out.add(p)
  }
  return [...out].sort()
}
