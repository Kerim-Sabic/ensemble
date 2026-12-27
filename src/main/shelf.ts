// Outside services on the shelf. An agent knows which ones there are by name; the tools and the manual of one come in
// only when somebody names it or the agent opens it (the team tool open_service). Before 10.0 every agent began with all
// of them, whatever its task was.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Account } from '@shared/types'
import { nativeSocial, ofSettings } from './connectors'

export interface Service {
  /** What it is kept under: the connector's slug, or the name the account's own program gives it. */
  id: string
  name: string
  /** team: one of Ensemble's connectors. own: in the account's own Claude Code settings. cloud: connected on claude.ai. */
  from: 'team' | 'own' | 'cloud'
}

const CLOUD = 'claude.ai '
const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** What a Claude account's own program would load by itself, read from its settings file. Buffer and Meta Ads stay with Ensemble. */
export function accountServices(account: Pick<Account, 'provider' | 'configDir'>): Service[] {
  if (account.provider !== 'claude') return []
  const file = path.join(account.configDir || os.homedir(), '.claude.json')
  return ofSettings(file, 'services', () => readServices(file, account))
}

function readServices(file: string, account: Pick<Account, 'provider' | 'configDir'>): Service[] {
  let j: { mcpServers?: unknown; claudeAiMcpEverConnected?: unknown } = {}
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return [] }
  const social = new Set(nativeSocial(account))
  const own = j.mcpServers && typeof j.mcpServers === 'object' ? Object.keys(j.mcpServers) : []
  const cloud = Array.isArray(j.claudeAiMcpEverConnected) ? j.claudeAiMcpEverConnected.filter((n): n is string => typeof n === 'string') : []
  return [
    ...own.filter((n) => !social.has(n)).map((n): Service => ({ id: n, name: n, from: 'own' })),
    ...cloud.map((n): Service => ({ id: n.startsWith(CLOUD) ? n : CLOUD + n, name: n.replace(CLOUD, ''), from: 'cloud' })),
  ]
}

/** First words too common to stand for a service by themselves. */
const COMMON = new Set(['claude', 'google', 'microsoft', 'clinical', 'design', 'search', 'database', 'browser', 'memory', 'server', 'project'])
/** claude.ai services by name, for one the person connected there that this account's file does not list yet. */
const KNOWN = ['Asana', 'Atlassian', 'Canva', 'Figma', 'Gmail', 'Google Calendar', 'Google Docs', 'Google Drive', 'Google Sheets', 'Google Slides', 'HubSpot', 'Intercom', 'Notion', 'PostHog', 'Sentry', 'Slack', 'Supabase', 'monday.com']

const says = (text: string, s: Pick<Service, 'id' | 'name'>): boolean => {
  for (const n of [plain(s.name), plain(s.id)]) {
    if (n && text.includes(` ${n} `)) return true
    const first = n.split(' ')[0]!
    if (first !== n && first.length >= 6 && !COMMON.has(first) && text.includes(` ${first} `)) return true
  }
  return false
}

/** The services a message or a task names. */
export function named(text: string, list: Service[], cloud: boolean): string[] {
  const t = ` ${plain(text)} `
  const out = list.filter((s) => says(t, s)).map((s) => s.id)
  if (cloud) for (const name of KNOWN) if (!list.some((s) => plain(s.name) === plain(name)) && says(t, { id: name, name })) out.push(CLOUD + name)
  return out
}

/** The one an agent asks for by name: as listed, by its slug, or one connected on claude.ai that is not listed yet. */
export function asked(name: string, list: Service[], cloud: boolean): Service | null {
  const want = plain(name.replace(/^mcp__/, '').split('__')[0]!.replace(CLOUD, ''))
  if (!want) return null
  const hit = list.find((s) => plain(s.name) === want || plain(s.id) === want || plain(s.id.replace(CLOUD, '')) === want)
  if (hit) return hit
  const known = cloud ? KNOWN.find((n) => plain(n) === want) : undefined
  return known ? { id: CLOUD + known, name: known, from: 'cloud' } : null
}

export interface Shelved {
  /** The account's own servers and claude.ai services left closed, by the exact name its program knows. */
  deny: string[]
  /** Nothing from claude.ai at all: none of it is open. */
  cloud: boolean
}

export function shelved(list: Service[], open: ReadonlySet<string>): Shelved {
  const cloud = ![...open].some((id) => id.startsWith(CLOUD))
  return { cloud, deny: list.filter((s) => s.from !== 'team' && !open.has(s.id) && !(cloud && s.from === 'cloud')).map((s) => s.id) }
}

/** How its tools are named, for the answer to an agent that opened it. */
export const toolPrefix = (s: Service): string => `mcp__${s.id.replace(/[^a-zA-Z0-9_-]/g, '_')}__`
