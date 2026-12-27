// "Keep it up to date" (10.0, G20): a page, a table or a report that was made from a file, a folder or an address is
// made anew when that changes, by saved steps and without a model. The shapes and the words, shared by the engine
// (src/main/stay), the window (components/stay) and the checks (stay100).

export type StayKind = 'file' | 'folder' | 'address'
export interface StaySource {
  id: string
  kind: StayKind
  /** A path from the project's folder, or the address. */
  at: string
}

export interface StayCard {
  id: string
  /**
   * 'making': the agent hands its steps over and the app tries them. 'failed': it could not be kept, and `why` says so.
   * 'looking': the app has just started and has not compared the source yet. 'busy': the source changed, it is being
   * made anew. 'current': made from the source as it is. 'stopped': the source changed and this is still the one from before.
   */
  state: 'making' | 'failed' | 'looking' | 'busy' | 'current' | 'stopped'
  /** The results, as paths from the project's folder; the first is the one it is called by. */
  made: string[]
  reads: StaySource[]
  cwd: string
  chatId: string
  turnId: string
  madeAt: number
  /** The source as it stood at this moment is what the page shows. */
  asOf: number
  /** An address is looked at from time to time: when that was last. */
  lookedAt?: number
  /** Why the last good one stays, in one sentence. */
  why?: string
  /** It is not the source: somebody has worked on the result itself since. */
  hand?: boolean
  /** Its agent is at the repair. */
  repairing?: boolean
  /** Made anew so many times by itself. */
  times: number
}

export const baseOf = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() || p
/** "orders.csv", "the folder days", "example.com". */
export function sourceWords(s: StaySource): string {
  if (s.kind === 'folder') return `the folder ${baseOf(s.at)}`
  if (s.kind === 'file') return baseOf(s.at)
  try {
    return new URL(s.at).host
  } catch {
    return s.at
  }
}

const two = (n: number): string => String(n).padStart(2, '0')
/** 14:05 today, else with the day: 26 Dec, 14:05. */
export function timeWords(at: number, now: number): string {
  const [d, n] = [new Date(at), new Date(now)]
  const t = `${two(d.getHours())}:${two(d.getMinutes())}`
  if (d.toDateString() === n.toDateString()) return t
  return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}${d.getFullYear() === n.getFullYear() ? '' : ` ${d.getFullYear()}`}, ${t}`
}

/** The one line beside the thing. */
export function stayLine(c: StayCard, now: number): string {
  const t = timeWords(c.asOf, now)
  if (c.state === 'making') return 'Trying whether it can be made without the team'
  if (c.state === 'looking') return `As of ${t}. Looking for changes`
  if (c.state === 'busy') return `As of ${t}. Being made anew`
  if (c.state === 'stopped') return `Still as of ${t}`
  return `As of ${t}`
}
/** What stands behind that line, when it is pointed at. */
export function stayDetail(c: StayCard, now: number): string {
  const from = c.reads.map(sourceWords).join(' and ')
  if (c.state === 'stopped') return `${c.why || 'It could not be made anew.'} What you see is the last good one.`
  if (c.state === 'making' || c.state === 'failed') return c.why || ''
  const away = c.reads.some((r) => r.kind === 'address')
  return `Made from ${from}. When that changes, it is made anew by itself${c.times ? ` (${c.times} ${c.times === 1 ? 'time' : 'times'} so far)` : ''}.${away && c.lookedAt ? ` Last looked at ${timeWords(c.lookedAt, now)}, every half hour while Ensemble is open.` : ''}`
}

/** "sales/2026-w48.csv", "hours-march.xlsx": the file of one time, not one that goes on growing. */
export const ofOneTime = (s: StaySource): boolean =>
  s.kind === 'file' && /(?<!\d)(?:19|20)\d\d(?!\d)|(?<![\p{L}\d])(?:kw|w|q|week|woche)[-_ ]?\d{1,2}(?![\p{L}\d])|(?<!\p{L})(?:jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|märz|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?|sep(?:t|tember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)(?!\p{L})/iu.test(baseOf(s.at))

const DATA = /\.(?:csv|tsv|json|xlsx|txt|md|log|xml|ya?ml)$/i
/** What can be made again and stays the same kind of thing. */
export const PAGE = /\.(?:html?|md|csv|tsv|txt|json|svg|xlsx)$/i
export interface StayStep { name: string; input: unknown }

/**
 * What a job read, from its steps: files and folders of the project, and addresses that answer with data.
 * `kindOf` looks at the disk; what the job made itself is no source.
 */
export function sourcesOf(steps: StayStep[], asked: string, cwd: string, made: string[], kindOf: (rel: string) => 'file' | 'folder' | null): StaySource[] {
  const flat = (p: string): string => p.replace(/\\\\?/g, '/').replace(/^\.\//, '')
  const root = flat(cwd).replace(/\/+$/, '')
  const own = new Set(made.map((m) => flat(m).toLowerCase()))
  const found = new Map<string, StaySource>()
  const rel = (p: string): string | null => {
    const f = flat(p)
    const out = f.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? f.slice(root.length + 1) : f
    return !out || /^(?:[a-z]:|\/|~)/i.test(out) || out.split('/').some((x) => x === '..' || x.startsWith('.')) ? null : out.replace(/\/+$/, '')
  }
  const add = (p: string): void => {
    const r = rel(p)
    if (!r || own.has(r.toLowerCase()) || found.has(r.toLowerCase())) return
    const kind = kindOf(r)
    if (kind === 'file' ? DATA.test(r) : kind === 'folder') found.set(r.toLowerCase(), { id: '', kind: kind!, at: r })
  }
  const texts: string[] = [asked]
  for (const s of steps) {
    const i = (s.input && typeof s.input === 'object' ? s.input : {}) as Record<string, unknown>
    for (const k of ['file_path', 'path', 'notebook_path']) if (typeof i[k] === 'string' && !/^(?:write|edit|multiedit|notebookedit)$/i.test(s.name)) add(i[k] as string)
    // The commands and the programs written on the way name what they open.
    for (const k of ['command', 'content', 'new_string', 'url', 'script', 'code', 'patch']) if (typeof i[k] === 'string') texts.push((i[k] as string).slice(0, 200_000))
  }
  for (const t of texts) {
    for (const m of t.matchAll(/(?:[\p{L}\p{N}_.:~-]+[\\/]+)*[\p{L}\p{N}_ .()-]*[\p{L}\p{N}_)-]\.(?:csv|tsv|json|xlsx|txt|md|log|xml|ya?ml)\b/giu)) for (const p of new Set([m[0].trim(), m[0].trim().split(/\s/).pop()!])) add(p)
    for (const m of t.matchAll(/(?<![\p{L}\p{N}_.:/\\-])([\p{L}\p{N}_-]+(?:[\\/]+[\p{L}\p{N}_-]+)*)[\\/]+(?=["'`*\s)]|$)/giu)) add(m[1])
    for (const m of t.matchAll(/\b(?:folder|directory|ordner|mapa|mape|readdirSync|listdir|glob|iterdir|Path)\b[^\n]{0,30}?["'`(\s]([\p{L}\p{N}_-]+(?:[\\/][\p{L}\p{N}_-]+)*)(?=["'`\s)]|$)/giu)) if (kindOf(rel(m[1]) || '') === 'folder') add(m[1])
    for (const m of t.matchAll(/\bhttps?:\/\/[^\s"'`<>)\]}\\]+/gi)) {
      const u = m[0].replace(/[.,;:!?]+$/, '')
      if (/\.(?:csv|tsv|json|txt|xml)\b|[?&/](?:format|output|alt|export)=?(?:csv|tsv|json)\b|\/api\b|\bapi\./i.test(u) && !found.has(u)) found.set(u, { id: '', kind: 'address', at: u })
    }
  }
  // A folder whose files were opened one by one is the source, not each of them; notes about how to work are none.
  let list = [...found.values()].filter((s) => !/(?:^|\/)(?:claude|agents|readme|license|package(?:-lock)?|tsconfig\w*)\.(?:md|json|txt)$/i.test(s.at))
  for (const f of list.filter((s) => s.kind === 'folder')) {
    const within = list.filter((s) => s.kind === 'file' && s.at.toLowerCase().startsWith(`${f.at.toLowerCase()}/`))
    list = within.length === 1 ? list.filter((s) => s !== f) : list.filter((s) => !within.includes(s))
  }
  return list.slice(0, 6).map((s, i) => ({ ...s, id: `s${i + 1}` }))
}
