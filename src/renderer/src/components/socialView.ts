// Social & ads (Buffer, Meta Ads): the setup rules, without React. The service is told from the address
// (socialService), never from the name. Ensemble's own access setting is separate from what the service grants.
// Pure, so scripts/checks/socialui65.ts can hold them. Nothing here changes a connector.

import { socialService, toSlug, type CatalogEntry, type ConnectorView, type SocialAccess, type SocialService } from '@shared/connectors'
import { healthOf, type Health, type Who } from './connectorsView'

export const SOCIAL_NAME: Record<SocialService, string> = { buffer: 'Buffer', 'meta-ads': 'Meta Ads' }

/** The links a person is sent to, per service. */
export const SOCIAL_LINKS: Record<SocialService, { label: string; url: string }[]> = {
  buffer: [
    { label: 'Link your channels in Buffer', url: 'https://publish.buffer.com/settings/channels' },
    { label: 'Buffer MCP guide', url: 'https://developers.buffer.com/guides/integrations/mcp.html' },
  ],
  'meta-ads': [{ label: 'Meta Ads MCP guide', url: 'https://www.facebook.com/business/tools/ads-mcp-server' }],
}

/** The one-line description on a service's tile: what it is for, without repeating the list of networks under it. */
export const SOCIAL_TILE_LINE: Record<SocialService, string> = {
  buffer: 'Draft and schedule posts on the channels you link in Buffer.',
  'meta-ads': 'Review and manage your Facebook and Instagram ads.',
}

/** What has to be true on the service's side before Ensemble can use it, in one sentence. */
export const SOCIAL_GUIDE: Record<SocialService, string> = {
  buffer: 'Link each channel you want in Buffer first. Ensemble can only reach channels your Buffer account already has.',
  'meta-ads': 'Sign in with a Facebook account that can manage the ad accounts you want. Ads can spend money.',
}

export interface SocialNetwork {
  id: string
  name: string
  /** Which service reaches it. */
  via: SocialService
  /** Extra words that find it. */
  words?: string[]
}

/** What a person searches for. Buffer reaches the channels linked in the person's Buffer account; Meta Ads, Facebook and Instagram ads. */
export const SOCIAL_NETWORKS: SocialNetwork[] = [
  { id: 'instagram', name: 'Instagram', via: 'buffer', words: ['insta', 'reels'] },
  { id: 'facebook', name: 'Facebook', via: 'buffer', words: ['fb'] },
  { id: 'youtube', name: 'YouTube', via: 'buffer', words: ['shorts'] },
  { id: 'tiktok', name: 'TikTok', via: 'buffer' },
  { id: 'linkedin', name: 'LinkedIn', via: 'buffer' },
  { id: 'x', name: 'X', via: 'buffer', words: ['twitter', 'tweet'] },
  { id: 'threads', name: 'Threads', via: 'buffer' },
  { id: 'pinterest', name: 'Pinterest', via: 'buffer' },
  { id: 'facebook-ads', name: 'Facebook ads', via: 'meta-ads', words: ['ad', 'ads', 'campaign', 'budget', 'meta'] },
  { id: 'instagram-ads', name: 'Instagram ads', via: 'meta-ads', words: ['ad', 'ads', 'campaign', 'budget', 'meta'] },
]

export const socialOf = (c: Pick<ConnectorView, 'spec'>): SocialService | undefined => socialService(c.spec)

/** The catalog entries of the Social & ads area, in catalog order (Buffer first). */
export const socialEntries = (all: CatalogEntry[]): CatalogEntry[] => all.filter((e) => e.group === 'Social')

export interface SocialFind {
  /** The service tiles that match, in order. */
  services: SocialService[]
  /** The networks the search names, for "Instagram goes through Buffer". */
  networks: SocialNetwork[]
}

const wordsOf = (q: string): string[] => q.trim().toLowerCase().split(/\s+/).filter(Boolean)
const ALL: SocialService[] = ['buffer', 'meta-ads']

/** What the Social & ads area shows for a search: everything when empty, else the services and networks it names. */
export function socialFind(q: string): SocialFind {
  const ws = wordsOf(q)
  if (!ws.length) return { services: ALL, networks: SOCIAL_NETWORKS }
  const networks = SOCIAL_NETWORKS.filter((n) => ws.every((w) => [n.name, n.id, ...(n.words || [])].some((x) => x.toLowerCase().includes(w))))
  const services = ALL.filter((s) => {
    const about = s === 'buffer' ? ['social', 'post', 'posts', 'schedule', 'publish'] : ['social', 'ads', 'ad', 'campaign', 'campaigns', 'budget', 'meta']
    const hay = [SOCIAL_NAME[s], s, ...about, ...SOCIAL_NETWORKS.filter((n) => n.via === s).map((n) => n.name)].join(' ').toLowerCase().split(/[^a-z0-9]+/)
    // A word matches the start of a word ("thre" finds Threads), never the middle of one ("ads" is not in Threads).
    return ws.every((w) => hay.some((h) => h.startsWith(w))) || networks.some((n) => n.via === s)
  })
  return { services, networks }
}

/** How a social connection is limited by Ensemble itself. Omitted means read only. */
export const socialAccessOf = (c: Pick<ConnectorView, 'socialAccess'> | undefined): SocialAccess => (c?.socialAccess === 'confirm' ? 'confirm' : 'read')

export const SOCIAL_ACCESS_LABEL: Record<SocialAccess, string> = { read: 'Read only', confirm: 'Ask before changes' }

/** A suggestion only. Never send a message or overwrite someone's draft on connect. */
export function socialStarter(service: SocialService, access: SocialAccess, slug: string, demo: boolean): string {
  if (demo && access === 'confirm') return service === 'buffer' ? 'Preview a Buffer post' : 'Preview a Meta ad'
  if (demo) return service === 'buffer' ? 'List my Buffer channels' : 'List my Meta ad accounts'
  return service === 'buffer'
    ? `List my channels using ${slug}. Suggest three posts for the first one here in chat. Don’t send or schedule anything.`
    : `List my ad accounts using ${slug}. Summarize spend over the last seven days by account and currency. Don’t change anything.`
}

/** What each setting means for an agent, in one sentence. */
export function socialAccessLine(access: SocialAccess, service: SocialService): string {
  if (access === 'read') return 'Agents can look and read. They cannot post, edit or spend.'
  return service === 'meta-ads'
    ? 'Agents may propose changes to ads. You approve each one separately on this computer, and ads can spend money.'
    : 'Agents may propose posts and edits. You approve each one separately on this computer.'
}

/** A social connection that is on but not signed in: "Try it" would only fail, so its row offers the sign-in. */
export const socialNeedsSignIn = (c: ConnectorView): boolean => !!socialOf(c) && c.enabled && !c.signedIn

/** The row's state for a social connection, said plainly. Anything else is healthOf as it was. */
export function socialHealth(c: ConnectorView): Health {
  const base = healthOf(c)
  if (!socialOf(c) || base.state === 'off' || base.state === 'app-only') return base
  if (!c.signedIn) return { state: 'sign-in', label: 'Not signed in', tone: 'warn', tools: base.tools }
  if (base.state === 'working') {
    const n = base.tools.length
    return { ...base, label: `Signed in · ${n} ${n === 1 ? 'tool' : 'tools'}${c.test?.partial ? ' (partial list)' : ''}`, tone: c.test?.partial ? 'warn' : 'ok' }
  }
  if (base.state === 'untried') return { ...base, label: 'Signed in, not tried yet' }
  return base
}

/** For a service tile: how many connections it has, and what comes first. */
export function socialTile(service: SocialService, list: ConnectorView[]): { count: number; line: string; tone: Health['tone'] } {
  const mine = list.filter((c) => socialOf(c) === service)
  if (!mine.length) return { count: 0, line: 'Not connected', tone: 'quiet' }
  const waiting = mine.filter((c) => c.enabled && !c.signedIn).length
  const failing = mine.filter((c) => c.enabled && c.signedIn && c.test && !c.test.ok).length
  const off = mine.filter((c) => !c.enabled).length
  const n = `${mine.length} saved`
  if (waiting) return { count: mine.length, line: `${n} · ${waiting} not signed in`, tone: 'warn' }
  if (failing) return { count: mine.length, line: `${n} · ${failing} not working`, tone: 'bad' }
  if (off) return { count: mine.length, line: `${n} · ${off} off`, tone: 'quiet' }
  return { count: mine.length, line: `${mine.length} connected`, tone: 'ok' }
}

/** Who a new social connection starts with: the current lead when it is on the team, otherwise nobody (the person picks). */
export const socialDefaultScope = (leadId: string | undefined, team: Who[]): string[] => (leadId && team.some((a) => a.id === leadId) ? [leadId] : [])

/** Why a social connection cannot be saved yet, or null. `accounts` may be 'all' only when it already was. */
export function socialProblem(o: { name: string; accounts: 'all' | string[]; others: Pick<ConnectorView, 'name'>[] }): string | null {
  const name = o.name.trim()
  if (!name) return 'Give this connection a name, so you can tell it from another workspace or account.'
  if (o.others.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) return 'Another connection already has that name.'
  if (o.accounts !== 'all' && !o.accounts.length) return 'Pick which accounts get it.'
  return null
}

/** A tool-safe short name for a new connection: the service's own for the first, else the service plus the name, never a duplicate. */
export function socialSlug(service: SocialService, name: string, taken: string[]): string {
  const base = service === 'buffer' ? 'buffer' : 'meta_ads'
  const own = toSlug(name)
  const want = own === base || own.startsWith(`${base}_`) ? own : `${base}_${own}`
  const first = want.slice(0, 32).replace(/_+$/, '')
  const used = new Set(taken)
  let slug = first
  for (let i = 2; used.has(slug); i++) slug = `${first.slice(0, 29 - String(i).length)}_${i}`
  return slug
}

/** The first connection's suggested name is the service's; later ones are left for the person to name. */
export const socialSuggestedName = (service: SocialService, list: ConnectorView[]): string => (list.some((c) => socialOf(c) === service) ? '' : SOCIAL_NAME[service])
