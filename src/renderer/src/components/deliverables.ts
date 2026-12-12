// What a chat made, organised: each file the team created or changed, put in a group people think in
// (pages, documents, data, pictures, code, settings), the meaningful ones first, with a short readable
// location and the one action that opens it best. Pure, so scripts/checks/deliver57.ts can hold it.

import { mediaKind } from '@shared/tools'

export type DeliverableGroup = 'pages' | 'docs' | 'data' | 'media' | 'code' | 'config'

export const GROUPS: { id: DeliverableGroup; label: string; one: string; many: string }[] = [
  { id: 'pages', label: 'Pages and apps', one: 'page', many: 'pages' },
  { id: 'docs', label: 'Documents', one: 'document', many: 'documents' },
  { id: 'data', label: 'Data and tables', one: 'data file', many: 'data files' },
  { id: 'media', label: 'Pictures and media', one: 'picture or clip', many: 'pictures and clips' },
  { id: 'code', label: 'Code', one: 'code file', many: 'code files' },
  { id: 'config', label: 'Settings and other', one: 'file', many: 'files' },
]

/** How a deliverable opens: in Ensemble's own viewer, as a diff, or in the app the computer uses for it. */
export type OpenWith = 'viewer' | 'diff' | 'system' | 'preview'

export interface Deliverable {
  /** As shown: relative to the chat's folder when it is inside it, forward slashes. */
  path: string
  /** The full path on disk, for opening and showing in the folder. */
  full: string
  name: string
  /** The folder it is in, shortened for reading ("src/…/checkout"); '' at the top of the chat's folder. */
  where: string
  group: DeliverableGroup
  status?: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
  added?: number
  removed?: number
  /** When an agent last wrote it, 0 when only git knows. */
  ts: number
  open: OpenWith
  /** A page or document people open first (index.html, README.md, the report). */
  lead: boolean
}

const PAGE = /\.(html?|xhtml)$/i
const DOC = /\.(md|mdx|markdown|txt|rtf|pdf|docx?|odt|pptx?|key|tex|rst|adoc)$/i
const DATA = /\.(csv|tsv|xlsx?|ods|json|jsonl|ndjson|ya?ml|xml|sql|sqlite|db|parquet|geojson|ipynb)$/i
const CODE = /\.(m?[jt]sx?|cjs|cts|vue|svelte|astro|css|scss|sass|less|py|rb|go|rs|java|kt|kts|swift|c|cc|cpp|h|hpp|cs|php|lua|dart|scala|sh|ps1|bat|r|jl|ex|exs|zig|sol|graphql|gql|proto)$/i
/** Files that steer a project rather than make up what it delivers. */
const CONFIG = /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|tsconfig[^/]*\.json|jsconfig\.json|\.?[^/]*\.config\.[cm]?[jt]s|\.env[^/]*|\.gitignore|\.gitattributes|\.npmrc|\.editorconfig|\.prettierrc[^/]*|\.eslintrc[^/]*|dockerfile|docker-compose[^/]*\.ya?ml|makefile|cargo\.(toml|lock)|go\.(mod|sum)|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|gemfile(\.lock)?|vite\.config\.[^/]+|\.github\/[^]*)$/i
/** Pages and documents that are the front door of what was made. */
const LEAD = /(^|\/)(index\.html?|readme\.md|report[^/]*\.(md|pdf|docx?|html?)|summary[^/]*\.(md|pdf|docx?)|dashboard[^/]*\.html?)$/i

export function groupOf(path: string): DeliverableGroup {
  const p = path.replace(/\\/g, '/')
  if (CONFIG.test(p)) return 'config'
  if (mediaKind(p) || /\.(svg|ico|avif|tiff?|heic)$/i.test(p)) return 'media'
  if (PAGE.test(p)) return 'pages'
  if (DOC.test(p)) return 'docs'
  if (DATA.test(p)) return 'data'
  if (CODE.test(p)) return 'code'
  return 'config'
}

/**
 * A folder, readable in a narrow panel: whole when short, otherwise its first part and the last two
 * ("src/…/pages/checkout"), so a deep or temporary location never fills the row.
 */
export function shortWhere(dir: string, max = 34): string {
  const d = dir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (d.length <= max) return d
  const parts = d.split('/').filter(Boolean)
  if (parts.length <= 2) return `…${d.slice(-(max - 1))}`
  const tail = parts.slice(-2).join('/')
  const head = parts[0]
  const out = `${head}/…/${tail}`
  return out.length <= max + 6 ? out : `…/${tail.length > max ? tail.slice(-(max - 2)) : tail}`
}

/** The path as shown: inside the chat's folder it is relative, elsewhere it stays as it is. */
export function relativeTo(base: string, path: string): string {
  const p = path.replace(/\\/g, '/')
  const b = base.replace(/\\/g, '/').replace(/\/+$/, '')
  return b && p.toLowerCase().startsWith(`${b.toLowerCase()}/`) ? p.slice(b.length + 1) : p
}

/** The full path of a file git reported relative to the chat's folder. */
export function fullPath(base: string, rel: string): string {
  if (/^([a-z]:[\\/]|\/|\\\\)/i.test(rel)) return rel
  const sep = base.includes('\\') ? '\\' : '/'
  return `${base.replace(/[\\/]+$/, '')}${sep}${rel.replace(/[\\/]/g, sep)}`
}

export interface Source {
  base: string
  /** Git's list, when the chat's folder is a repository. */
  changed?: { path: string; status: Deliverable['status']; added?: number; removed?: number }[]
  /** What the agents wrote, with when (their tool calls). */
  touched: { path: string; ts: number }[]
}

/**
 * Every deliverable, grouped and in a meaningful order: the front-door pages and documents first,
 * then the most recently written, then by name. With git, its list is the truth and the agents' writes
 * only add when; without git, the agents' writes are the list.
 */
export function deliverables({ base, changed, touched }: Source): Deliverable[] {
  const when = new Map<string, number>()
  for (const t of touched) {
    const k = relativeTo(base, t.path).toLowerCase()
    when.set(k, Math.max(when.get(k) || 0, t.ts))
  }
  const rows: Deliverable[] = []
  const add = (rel: string, full: string, extra: Partial<Deliverable>, fromGit: boolean): void => {
    const shown = rel.replace(/\\/g, '/')
    const i = shown.lastIndexOf('/')
    const name = i < 0 ? shown : shown.slice(i + 1)
    const dir = i < 0 ? '' : shown.slice(0, i)
    const group = groupOf(shown)
    const deleted = extra.status === 'deleted'
    const preview = !deleted && !/^(?:[a-z]:|\/)/i.test(shown) && !shown.split('/').includes('..') && /\.(html?|md|markdown|txt)$/i.test(shown)
    const open: OpenWith = preview ? 'preview'
      : !deleted && group === 'media' && /image|video/.test(mediaKind(shown) || '') ? 'viewer'
      : fromGit && (deleted || group === 'code' || group === 'config' || group === 'data') ? 'diff' : 'system'
    rows.push({ path: shown, full, name, where: shortWhere(dir), group, ts: when.get(shown.toLowerCase()) || 0, open, lead: LEAD.test(shown) && !deleted, ...extra })
  }
  if (changed) {
    for (const f of changed) add(f.path, fullPath(base, f.path), { status: f.status, added: f.added, removed: f.removed }, true)
  } else {
    const seen = new Set<string>()
    for (const t of [...touched].sort((a, b) => b.ts - a.ts)) {
      const rel = relativeTo(base, t.path)
      if (seen.has(rel.toLowerCase())) continue
      seen.add(rel.toLowerCase())
      add(rel, fullPath(base, t.path), {}, false)
    }
  }
  const order = new Map(GROUPS.map((g, i) => [g.id, i]))
  return rows.sort((a, b) => (order.get(a.group) ?? 9) - (order.get(b.group) ?? 9) || Number(b.lead) - Number(a.lead) || Number(a.status === 'deleted') - Number(b.status === 'deleted') || b.ts - a.ts || a.path.localeCompare(b.path))
}

/** The rows a filter keeps: a group (or all) and words matched against the name and the location. */
export function filterDeliverables(list: Deliverable[], group: DeliverableGroup | 'all', words: string): Deliverable[] {
  const q = words.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((d) => (group === 'all' || d.group === group) && q.every((w) => d.path.toLowerCase().includes(w)))
}

/** How many of each group, in the panel's order, leaving out the empty ones. */
export function groupCounts(list: Deliverable[]): { id: DeliverableGroup; label: string; count: number }[] {
  return GROUPS.map((g) => ({ id: g.id, label: g.label, count: list.filter((d) => d.group === g.id).length })).filter((g) => g.count > 0)
}
