// The Connectors window's rules, without React: who a connector really reaches, how healthy it is,
// what a search finds, and whether an edit would hand it to more accounts than before. Pure, so
// scripts/checks/connect57.ts can hold them. Nothing here changes a connector.

import { appOnly, builtIn, teamServed, type CatalogEntry, type ConnectorView, type FoundConnector } from '@shared/connectors'

export interface Who {
  id: string
  name: string
}

/** Who a connector reaches, said truthfully: "all" only when it is 'all' (which includes accounts added later). */
export interface Scope {
  kind: 'all' | 'every-current' | 'some' | 'none'
  /** The current accounts it reaches, by name, in the team's order. */
  names: string[]
  /** Saved account ids that are no longer on the team (kept as they are, never dropped silently). */
  removed: number
  /** For a row: "All accounts, and new ones", "Studio and Video", "3 of 12 accounts", "No account". */
  label: string
  /** For a sentence: "every account", "Studio and Video", "3 accounts", "no account". */
  phrase: string
}

const list = (names: string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

export function scopeOf(accounts: 'all' | string[], team: Who[]): Scope {
  if (accounts === 'all') return { kind: 'all', names: team.map((a) => a.name), removed: 0, label: 'All accounts, and new ones', phrase: 'every account' }
  const ids = new Set(accounts)
  const names = team.filter((a) => ids.has(a.id)).map((a) => a.name)
  const removed = accounts.filter((id) => !team.some((a) => a.id === id)).length
  const gone = removed ? ` (+${removed} removed)` : ''
  if (!names.length) return { kind: 'none', names, removed, label: `No account${gone}`, phrase: 'no account' }
  if (names.length === team.length) return { kind: 'every-current', names, removed, label: `All ${team.length} current accounts, not new ones${gone}`, phrase: `all ${team.length} current accounts` }
  const short = names.length <= 2 ? list(names) : `${names.length} of ${team.length} accounts`
  return { kind: 'some', names, removed, label: short + gone, phrase: names.length <= 3 ? list(names) : `${names.length} accounts` }
}

/** Whether an account's agents get the connector (enabled or not: that is health, not scope). */
export const reaches = (c: Pick<ConnectorView, 'accounts'>, accountId: string): boolean => c.accounts === 'all' || c.accounts.includes(accountId)

/** Wants the service's own sign-in: marked so by a test, or an older test that failed the way unsigned-in services do. */
export function wantsSignIn(c: ConnectorView): boolean {
  if (c.spec.kind === 'stdio' || c.test?.ok || (builtIn(c.catalogId) && c.catalogId !== 'youtube')) return false
  return !!c.test?.needsSignIn || (!!c.test && !c.signedIn && /POSTing to endpoint|authori[sz]ation required|401|unauthori[sz]ed/i.test(c.test.error || ''))
}

export type HealthState = 'working' | 'sign-in' | 'failing' | 'untried' | 'off' | 'app-only'

export interface Health {
  state: HealthState
  label: string
  tone: 'ok' | 'warn' | 'bad' | 'quiet'
  tools: string[]
}

/** How a connector is doing, from its last real try. Off wins: a switched-off connector reaches nobody. */
/** Gemini media review: no tool an agent can call. It runs only on media the person picks for a message. */
export const mediaReview = (c: Pick<ConnectorView, 'catalogId'>): boolean => c.catalogId === 'gemini-review'

export function healthOf(c: ConnectorView): Health {
  const tools = c.test?.ok ? c.test.tools : []
  if (appOnly(c.spec)) return { state: 'app-only', label: 'Only runs inside the Codex app', tone: 'quiet', tools }
  if (!c.enabled) return { state: 'off', label: 'Off', tone: 'quiet', tools }
  if (wantsSignIn(c)) return { state: 'sign-in', label: c.signedIn ? 'Sign in again' : 'Needs you to sign in', tone: 'warn', tools }
  if (!c.test) return { state: 'untried', label: c.signedIn ? 'Signed in, not tried yet' : 'Not tried yet', tone: 'quiet', tools }
  // A tool count would mislead here ("0 tools" reads as broken): say what it is ready for.
  if (c.test.ok && mediaReview(c)) return { state: 'working', label: 'Ready · reviews only media you pick', tone: 'ok', tools: [] }
  if (c.test.ok && c.test.partial) return { state: 'working', label: 'Partial tool list', tone: 'warn', tools }
  if (c.test.ok) return { state: 'working', label: `Works · ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}${c.signedIn ? ' · signed in' : ''}`, tone: 'ok', tools }
  return { state: 'failing', label: c.test.error?.trim() || 'Did not connect', tone: 'bad', tools }
}

/** The counts above the list, only what is there: "6 connected · 3 working · 1 needs sign-in · 1 not working". */
export function healthLine(cs: ConnectorView[]): string {
  const n = (s: HealthState): number => cs.filter((c) => healthOf(c).state === s).length
  const parts = [`${cs.length} connected`]
  if (n('working')) parts.push(`${n('working')} working`)
  if (n('sign-in')) parts.push(`${n('sign-in')} ${n('sign-in') === 1 ? 'needs' : 'need'} sign-in`)
  if (n('failing')) parts.push(`${n('failing')} not working`)
  if (n('untried')) parts.push(`${n('untried')} not tried`)
  if (n('off')) parts.push(`${n('off')} off`)
  return parts.join(' · ')
}

/** The name an agent calls a tool by. */
export const toolName = (slug: string, tool: string): string => `mcp__${slug}__${tool}`

const words = (q: string): string[] => q.trim().toLowerCase().split(/\s+/).filter(Boolean)
const hit = (hay: (string | undefined)[], q: string[]): boolean => {
  const h = hay.filter(Boolean).join(' ').toLowerCase()
  return q.every((w) => h.includes(w))
}

/** The tools of a connector a search names, so the row can show them. */
export function toolHits(c: ConnectorView, q: string): string[] {
  const ws = words(q)
  if (!ws.length) return []
  return healthOf(c).tools.filter((t) => ws.some((w) => t.toLowerCase().includes(w) || toolName(teamServed(c.catalogId) ? 'team' : c.slug, t).toLowerCase().includes(w)))
}

/** A connected service matches by its name, short name, description, where it came from, or any of its tools. */
export const connectorMatches = (c: ConnectorView, q: string): boolean => !words(q).length || hit([c.name, c.slug, c.blurb, c.source, ...healthOf(c).tools.map(t => toolName(c.slug, t))], words(q))
export function connectorArgs(text: string, saved?: string[]): string[] {
  if (saved && saved.join('\n') === text) return saved
  return text.split(/\r?\n/).filter(line => line.trim())
}
const jobs: Record<string, string> = {
  colab: 'gpu tpu training train model render rendering notebook jupyter python machine learning google collab',
  vercel: 'hosting deploy preview production site builds errors logs frontend',
  youtube: 'google channel videos shorts content creator views subscribers',
  'youtube-public': 'google channel videos shorts viral views competitors handle',
  atlassian: 'jira confluence tickets wiki', figma: 'ui design mockups screens',
  linear: 'tasks backlog bugs tracker sprint', sentry: 'bugs crashes traces',
  notion: 'docs documents notes wiki database',
}
export const catalogMatches = (e: CatalogEntry, q: string): boolean => !words(q).length || hit([e.name, e.slug, e.blurb, e.group, jobs[e.id] || '', e.access === 'browser' ? 'browser sign in oauth' : ''], words(q))

export function endpointSuggestion(text: string): { url: string; name: string } | undefined {
  try {
    const url = new URL(text.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return
    return { url: url.href, name: url.hostname }
  } catch { return }
}
export const foundMatches = (f: FoundConnector, q: string): boolean => !words(q).length || hit([f.name, f.slug, f.where], words(q))

/**
 * Whether saving `after` would hand the connector to accounts it did not reach before: who gains it, and
 * whether accounts added later would too. Narrowing, or keeping the same accounts, is never a widening.
 */
export function widening(before: 'all' | string[] | undefined, after: 'all' | string[], team: Who[]): { widens: boolean; gained: string[]; future: boolean } {
  if (before === undefined || before === 'all') return { widens: false, gained: [], future: false }
  const had = new Set(before)
  const now = after === 'all' ? team.map((a) => a.id) : after
  const gained = team.filter((a) => now.includes(a.id) && !had.has(a.id)).map((a) => a.name)
  const future = after === 'all'
  return { widens: gained.length > 0 || future, gained, future }
}

/** The sentence that asks before a widening is saved. */
export function wideningLine(name: string, w: { gained: string[]; future: boolean }): string {
  const who = w.gained.length ? (w.gained.length <= 3 ? list(w.gained) : `${w.gained.length} more accounts`) : ''
  if (who && w.future) return `This gives ${name} to ${who}, and to every account added later.`
  if (w.future) return `This gives ${name} to every account added later too.`
  return `This gives ${name} to ${who}.`
}
