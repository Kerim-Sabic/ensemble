// Explicit opt-in project scoping across nested folders, pure and shared by the engine, window and
// checks (no Node APIs, no storage). Default behavior is exact folder equality: notes stay inside
// their own folder and never bleed into siblings or parent monorepos unless the person explicitly
// opts a project root in. Global preferences (scope: null) always apply everywhere.

/**
 * One opted-in project root.
 * - `include === undefined`: `root` and all nested subfolders share this project scope (unless a
 *   deeper opted-in root claims them).
 * - `include: string[]`: only `root` and folders equal to or inside the validated nested subfolders
 *   in `include` share this project scope. An empty array fails closed (covers `root` only).
 */
export interface ProjectScopeRule {
  root: string
  include?: string[]
}

export type ProjectScopeInput = string | ProjectScopeRule

/** Optional settings shape for explicit opt-in project scopes (wired on Settings by Hub/types). */
export interface ProjectScopeSettings {
  memoryProjectScopes?: ProjectScopeRule[]
}

const DRIVE_ABS = /^([a-zA-Z]:)(?:\/(.*))?$/
const DRIVE_REL = /^[a-zA-Z]:/

/** True only when a scope genuinely means "everywhere" (null, undefined, or blank string). */
export function isGlobalScope(scope: string | null | undefined): boolean {
  return scope === null || scope === undefined || (typeof scope === 'string' && !scope.trim())
}

function resolveSegments(raw: string, allowLeadingParent: boolean): string[] {
  const out: string[] = []
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop()
      else if (allowLeadingParent) out.push('..')
      continue
    }
    out.push(part)
  }
  return out
}

/**
 * A folder path in the canonical form notes are scoped by: forward slashes, dot segments resolved
 * without escaping above root, no trailing slash. Windows drive and UNC paths are lower-cased;
 * POSIX paths preserve case so distinct directories like `/src/Shop` and `/src/shop` never collide.
 * Returns null for empty or unaddressable root-only paths such as `/`.
 */
export function scopeKey(folder: string | null | undefined): string | null {
  if (typeof folder !== 'string') return null
  const slash = folder.trim().replace(/\\/g, '/')
  if (!slash) return null
  // UNC share path: //server/share[/rest] (handles repeated slashes such as //host//share/project)
  if (slash.startsWith('//') && !slash.startsWith('///')) {
    const restParts = slash.slice(2).split('/')
    let idx = 0
    while (idx < restParts.length && !restParts[idx]) idx++
    const host = restParts[idx++]
    while (idx < restParts.length && !restParts[idx]) idx++
    const share = restParts[idx++]
    if (!host || !share) return null
    const base = `//${host.toLowerCase()}/${share.toLowerCase()}`
    const segs = resolveSegments(restParts.slice(idx).join('/'), false)
    return segs.length ? `${base}/${segs.join('/').toLowerCase()}` : base
  }
  // Windows drive path: c:/rest or c:
  const d = DRIVE_ABS.exec(slash)
  if (d) {
    const base = d[1].toLowerCase()
    const segs = resolveSegments(d[2] || '', false)
    return segs.length ? `${base}/${segs.join('/').toLowerCase()}` : base
  }
  // POSIX absolute path (including collapsed ///foo): preserve case
  if (slash.startsWith('/')) {
    const segs = resolveSegments(slash, false)
    return segs.length ? `/${segs.join('/')}` : null
  }
  // Relative path: keep leading '..' so traversals remain visible and fail root/containment checks.
  const segs = resolveSegments(slash, true)
  return segs.length ? segs.join('/') : null
}

/**
 * Accepts only absolute paths with at least one folder segment below filesystem/share root.
 * Rejects empty strings, '/', 'C:', 'C:/', '//host/share', and relative paths.
 */
export function normalizeProjectRoot(folder: string | null | undefined): string | null {
  const norm = scopeKey(folder)
  if (!norm) return null
  if (/^\/\/[^/]+\/[^/]+\/.+/.test(norm)) return norm
  if (/^[a-z]:\/.+/.test(norm)) return norm
  if (/^\/[^/]+/.test(norm) && !norm.startsWith('//')) return norm
  return null
}

/** True iff `folder` is equal to `root` or strictly nested inside `root` (never a sibling prefix). */
export function isPathWithin(folder: string | null | undefined, root: string | null | undefined): boolean {
  const f = scopeKey(folder)
  const r = scopeKey(root)
  if (!f || !r) return false
  return f === r || f.startsWith(`${r}/`)
}

function normalizeDescendant(root: string, candidate: string | null | undefined): string | null {
  if (typeof candidate !== 'string') return null
  const slash = candidate.trim().replace(/\\/g, '/')
  if (!slash) return null
  let resolved: string | null
  if (slash.startsWith('/') || DRIVE_ABS.test(slash)) {
    resolved = scopeKey(slash)
  } else if (DRIVE_REL.test(slash)) {
    return null
  } else {
    resolved = scopeKey(`${root}/${slash}`)
  }
  if (!resolved || !resolved.startsWith(`${root}/`)) return null
  return resolved
}

function normalizeIncludeList(root: string, raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const set = new Set<string>()
  for (const item of raw) {
    const sub = normalizeDescendant(root, typeof item === 'string' ? item : null)
    if (sub) set.add(sub)
  }
  return [...set].sort()
}

function intersectSubtrees(a: string[], b: string[]): string[] {
  const out = new Set<string>()
  for (const x of a) if (b.some((y) => isPathWithin(x, y))) out.add(x)
  for (const y of b) if (a.some((x) => isPathWithin(y, x))) out.add(y)
  return [...out].sort()
}

/**
 * Validates, deduplicates and deterministically sorts explicit opt-in project scope rules.
 * Any explicit `include` value that has no valid nested subfolder (or is not an array) fails
 * closed to `include: []` (root only) rather than widening to all nested subfolders.
 * Duplicate roots keep the more explicit restriction and intersect conflicting `include` lists.
 */
export function normalizeProjectScopes(scopes?: readonly ProjectScopeInput[] | null): ProjectScopeRule[] {
  if (!Array.isArray(scopes) || !scopes.length) return []
  const byRoot = new Map<string, ProjectScopeRule>()
  for (const entry of scopes) {
    const rawRoot = typeof entry === 'string' ? entry : entry && typeof entry === 'object' ? entry.root : null
    const root = normalizeProjectRoot(rawRoot)
    if (!root) continue
    const hasInclude = typeof entry === 'object' && entry !== null && 'include' in entry && entry.include !== undefined
    const next: ProjectScopeRule = hasInclude ? { root, include: normalizeIncludeList(root, entry.include) } : { root }
    const prev = byRoot.get(root)
    if (!prev) {
      byRoot.set(root, next)
    } else if (prev.include !== undefined && next.include !== undefined) {
      byRoot.set(root, { root, include: intersectSubtrees(prev.include, next.include) })
    } else if (next.include !== undefined) {
      byRoot.set(root, next)
    }
    // If `prev` is restricted (`include !== undefined`) and `next` is unrestricted, keep `prev` (fail-closed).
  }
  return [...byRoot.values()].sort((a, b) => a.root.localeCompare(b.root))
}

/**
 * Resolves a folder to its effective project scope using deepest-opted-in-root-wins, fail-closed:
 * 1. Without a containing opted-in root, returns the folder's exact `scopeKey`.
 * 2. Under a deepest opted-in root with `include === undefined`, returns that root.
 * 3. Under a deepest opted-in root with explicit `include`, returns that root only when the folder
 *    is the root itself or inside one of its validated `include` subfolders; otherwise returns the
 *    folder's exact `scopeKey` (never falls back to an outer opted-in parent).
 */
export function resolveProjectScope(folder: string | null | undefined, projectScopes?: readonly ProjectScopeInput[] | null): string | null {
  const norm = scopeKey(folder)
  if (!norm) return null
  const rules = normalizeProjectScopes(projectScopes)
  if (!rules.length) return norm
  let deepest: ProjectScopeRule | null = null
  for (const r of rules) {
    if (!isPathWithin(norm, r.root)) continue
    if (!deepest || r.root.length > deepest.root.length) deepest = r
  }
  if (!deepest) return norm
  if (deepest.include === undefined) return deepest.root
  if (norm === deepest.root || deepest.include.some((inc) => isPathWithin(norm, inc))) return deepest.root
  return norm
}

/** True iff both paths are non-null and resolve to the same effective project scope. */
export function sameProjectScope(a: string | null | undefined, b: string | null | undefined, projectScopes?: readonly ProjectScopeInput[] | null): boolean {
  const ra = resolveProjectScope(a, projectScopes)
  const rb = resolveProjectScope(b, projectScopes)
  return !!ra && ra === rb
}

/**
 * True iff a note in `noteScope` belongs in `targetScope`. Only genuinely global notes (null,
 * undefined or blank `noteScope`) match every project; invalid non-empty scopes such as `/` fail
 * closed instead of becoming global.
 */
export function scopeIncludes(noteScope: string | null | undefined, targetScope: string | null | undefined, projectScopes?: readonly ProjectScopeInput[] | null): boolean {
  if (isGlobalScope(noteScope)) return true
  return sameProjectScope(noteScope, targetScope, projectScopes)
}

/** Adds an explicit opt-in project root, rejecting filesystem roots and relative paths. */
export function addProjectScope(
  scopes: readonly ProjectScopeInput[] | undefined,
  root: string,
  include?: string[],
): { ok: true; scopes: ProjectScopeRule[]; rule: ProjectScopeRule } | { ok: false; reason: string } {
  const normRoot = normalizeProjectRoot(root)
  if (!normRoot) return { ok: false, reason: 'Choose a specific project folder, not a drive or filesystem root.' }
  const current = normalizeProjectScopes(scopes)
  const existing = current.find((r) => r.root === normRoot)
  if (existing && include === undefined) return { ok: true, scopes: current, rule: existing }
  const rule: ProjectScopeRule = include !== undefined ? { root: normRoot, include: normalizeIncludeList(normRoot, include) } : { root: normRoot }
  const next = [...current.filter((r) => r.root !== normRoot), rule].sort((a, b) => a.root.localeCompare(b.root))
  return { ok: true, scopes: next, rule }
}

/** Removes an opted-in project root without modifying or deleting any stored notes. */
export function removeProjectScope(scopes: readonly ProjectScopeInput[] | undefined, root: string): ProjectScopeRule[] {
  const normRoot = scopeKey(root)
  if (!normRoot) return normalizeProjectScopes(scopes)
  return normalizeProjectScopes(scopes).filter((r) => r.root !== normRoot)
}

/** Returns the outer opted-in scope that would absorb `root` if `root` were removed, or null. */
export function parentScopeAfterRemoval(scopes: readonly ProjectScopeInput[] | undefined, root: string): string | null {
  const normRoot = normalizeProjectRoot(root)
  if (!normRoot) return null
  const remaining = removeProjectScope(scopes, normRoot)
  const resolved = resolveProjectScope(normRoot, remaining)
  return resolved && resolved !== normRoot ? resolved : null
}

/** Adds a validated nested subfolder strictly inside `root`, switching the root to selected-subfolders mode. */
export function addProjectSubfolder(
  scopes: readonly ProjectScopeInput[] | undefined,
  root: string,
  subfolder: string,
): { ok: true; scopes: ProjectScopeRule[]; subfolder: string } | { ok: false; reason: string } {
  const normRoot = normalizeProjectRoot(root)
  if (!normRoot) return { ok: false, reason: 'Choose a valid project root folder first.' }
  const sub = normalizeDescendant(normRoot, subfolder)
  if (!sub) return { ok: false, reason: `Choose a nested folder inside ${projectScopeLabel(normRoot)}. Sibling, parent and outside folders stay separate.` }
  const current = normalizeProjectScopes(scopes)
  const existing = current.find((r) => r.root === normRoot)
  const include = [...new Set([...(existing?.include || []), sub])].sort()
  const rule: ProjectScopeRule = { root: normRoot, include }
  const next = [...current.filter((r) => r.root !== normRoot), rule].sort((a, b) => a.root.localeCompare(b.root))
  return { ok: true, scopes: next, subfolder: sub }
}

/** Removes one selected subfolder from `root` (stays fail-closed as `include: []` if the last one is removed). */
export function removeProjectSubfolder(scopes: readonly ProjectScopeInput[] | undefined, root: string, subfolder: string): ProjectScopeRule[] {
  const normRoot = normalizeProjectRoot(root)
  if (!normRoot) return normalizeProjectScopes(scopes)
  const normSub = normalizeDescendant(normRoot, subfolder) ?? scopeKey(subfolder)
  return normalizeProjectScopes(scopes).map((r) => {
    if (r.root !== normRoot || r.include === undefined) return r
    return { root: r.root, include: r.include.filter((x) => x !== normSub) }
  })
}

/** Switches an opted-in root between sharing all nested subfolders and sharing only selected subfolders. */
export function setProjectScopeMode(
  scopes: readonly ProjectScopeInput[] | undefined,
  root: string,
  mode: 'all-subfolders' | 'selected',
  selected?: string[],
): ProjectScopeRule[] {
  const normRoot = normalizeProjectRoot(root)
  if (!normRoot) return normalizeProjectScopes(scopes)
  const current = normalizeProjectScopes(scopes)
  const existing = current.find((r) => r.root === normRoot)
  const rule: ProjectScopeRule =
    mode === 'all-subfolders'
      ? { root: normRoot }
      : { root: normRoot, include: normalizeIncludeList(normRoot, selected ?? existing?.include ?? []) }
  return [...current.filter((r) => r.root !== normRoot), rule].sort((a, b) => a.root.localeCompare(b.root))
}

/** Reads validated project scope rules from a settings object without assuming the field is already typed. */
export function readProjectScopes(settings: unknown): ProjectScopeRule[] {
  if (!settings || typeof settings !== 'object') return []
  const raw = (settings as { memoryProjectScopes?: unknown }).memoryProjectScopes
  if (!Array.isArray(raw)) return []
  return normalizeProjectScopes(raw as ProjectScopeInput[])
}

/** Builds a Settings patch carrying normalized opt-in project scopes. */
export function projectScopesPatch(scopes: readonly ProjectScopeInput[]): ProjectScopeSettings {
  return { memoryProjectScopes: normalizeProjectScopes(scopes) }
}

/** Short display label for a folder path (its final segment). */
export function projectScopeLabel(folder: string): string {
  return scopeKey(folder)?.split('/').filter(Boolean).pop() || folder
}

/** Display label for a nested subfolder relative to its project root. */
export function relativeSubfolderLabel(root: string, subfolder: string): string {
  const normRoot = scopeKey(root)
  const normSub = scopeKey(subfolder)
  if (normRoot && normSub && normSub.startsWith(`${normRoot}/`)) return normSub.slice(normRoot.length + 1)
  return projectScopeLabel(subfolder)
}
