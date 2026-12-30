import { OPERATOR_ID, OPERATOR_NAME } from '../shared/operator-ui'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import {
  ACCENTS,
  PROVIDER_NAMES,
  type AccentKey,
  type Account,
  type AccountCandidate,
  type AccountStatus,
  type AccountUsage,
  type GeminiAllowance,
  type HubEvent,
  type LoginProgress,
  type ModelOption,
  type Provider,
  type Supply,
  type UsageWindow,
  type YearSaid,
} from '@shared/types'
import { monthOf, supplyNow, supplyOf } from '@shared/failover'
import { readGeminiUsage, type GeminiWindows } from '@shared/gemini-usage'
import { claudeResets } from '@shared/resets'
import { exists, readJson, slugify, writeJson } from './util'
import { claudeEnv, claudeModelOption, probeClaude, tryYearLogin, useYearLogin } from './providers/claude'
import { codexEnv, codexLoginStatus, codexOwnModel } from './providers/codex'
import { probeCodex } from './providers/codex-probe'
import { codexSignedAt, codexSignIn, RENEW, renewCodex } from './providers/codex-signin'
import { askGeminiUsage, probeGemini, type GeminiAnswer } from './providers/gemini-acp'
import { downloadGemini, findGemini, geminiCheckDir, geminiDir, googleAccount } from './providers/gemini-cli'
import { GROK_MISFIT, probeGrok, type GrokAccount } from './providers/grok-acp'
import { downloadGrok, findGrok, GROK_SIGN_OUT_FAILED, grokCheckDir, grokLogin, grokLogout } from './providers/grok-cli'
import { within } from './providers/grok-files'
import { realPath } from './guard'
import { findClaude, findCodex } from './locate'
import type { Sealer } from './connectors'
import { openYearWindow, readToken, YearLogins } from './year-login'
import { claudePays } from '@shared/billing'
import { ENDS_EARLY_MS, endOf, saysEnded } from '@shared/signin'
import { NEW_USER } from './setup'

interface ClaudeAuthStatus {
  loggedIn?: boolean
  email?: string | null
  orgName?: string | null
  subscriptionType?: string | null
  apiProvider?: string | null
  apiKeySource?: string | null
  authMethod?: string | null
  /** From Claude Code 2.1.318: the latest the stored sign-in ends (ISO date), or null when it is not known. */
  loginExpiresAt?: string | null
}

/** What is kept about a sign-in between starts, so that one that ends while the app is closed is still noticed. No secrets. */
interface KeptSignIn {
  email?: string
  endsAt?: number | null
  /** Signed out without the person asking for it: when that was found out. */
  endedAt?: number
  /**
   * It was refused although its program still called it signed in. It counts as out until this changes: its end date, or for
   * ChatGPT when it was made or last renewed.
   */
  refused?: number
  /**
   * A reply was refused in words that say it is over, though Claude Code still called it signed in: its end date then, or
   * NO_DATE. It counts as over only while there is one for a year to work on.
   */
  doubt?: number
  /** ChatGPT: OpenAI did not renew the one made or renewed then. It works until it runs out. */
  unrenewed?: number
  /** The person took away what the account worked on: that it is out is no news. */
  left?: true
}
const NO_DATE = -1
/** A ChatGPT sign-in this young was not refused for its age. */
const FRESH_MS = 10 * 60_000

/**
 * The end date as the app keeps it. Only a claude.ai sign-in has one, and only programs that name the field replace a
 * sign-in once the new one is there (older ones removed the old one first): without it, nothing is said and none is renewed early.
 */
const endsAt = (auth: ClaudeAuthStatus): number | null | undefined =>
  auth.loginExpiresAt === undefined || (auth.authMethod && auth.authMethod !== 'claude.ai') || auth.apiKeySource ? undefined : endOf(auth.loginExpiresAt)

const PLAN_LABEL: Record<string, string> = {
  team: 'Team',
  max: 'Max',
  pro: 'Pro',
  free: 'Free',
  enterprise: 'Enterprise',
  ultra: 'Ultra',
}

function planLabel(raw?: string | null): string | undefined {
  if (!raw) return undefined
  const k = raw.toLowerCase().replace(/^claude\s+/, '')
  return PLAN_LABEL[k] || raw.replace(/^claude\s+/i, '')
}

// Offered until the account itself reports its list.
const CHATGPT_MODELS: ModelOption[] = [{ value: '', label: 'Default' }]

function codexChoices(models: ModelOption[], configDir: string | null): ModelOption[] {
  if (!models.length) return []
  const own = codexOwnModel(configDir)
  if (own && models.some(m => m.value === own)) for (const m of models) m.isDefault = m.value === own
  return [{ value: '', label: 'Default', description: models.find(m => m.isDefault)?.label }, ...models]
}

/** Google's CLI as this file uses it, so that a check can stand in for it. */
interface GoogleTools {
  find: typeof findGemini
  probe: typeof probeGemini
  account: typeof googleAccount
  download: typeof downloadGemini
  usage?: typeof askGeminiUsage
}

/** xAI's program as this file uses it, so that a check can stand in for it. */
export interface GrokTools {
  find: typeof findGrok
  probe: typeof probeGrok
  login: typeof grokLogin
  logout: typeof grokLogout
  download: typeof downloadGrok
}

export interface AccountHost {
  dataDir: string
  /** Demo mode never touches real accounts: everything below is canned. */
  demo?: boolean
  emit(ev: HubEvent): void
  claudePath(): string | null
  /** The team's usual lead as set by the user, if any. Used to give an all-ChatGPT team's lead a lead's role. */
  leadId?(): string | null
  /** A different Google sign-in must not inherit a previous provider conversation. */
  googleDisconnected?(id: string): void
  modelsChanged?(id: string): void
  /** Seals a sign-in for a year for this person alone. Absent where the computer cannot: then none is kept. */
  yearBox?: Sealer
  /** An account changed to its sign-in for a year, or back: programs still open have the one before. */
  signInChanged?(id: string): void
  /** Whether anybody works on this account now. */
  atWork?(id: string): boolean
  /** Opens a sign-in page in the person's browser. */
  openLink?(url: string): void
}

/** What the app asks Codex about a ChatGPT account. Checks put their own here. */
export interface ChatgptTools {
  find: typeof findCodex
  status: typeof codexLoginStatus
  probe: typeof probeCodex
  signedAt: typeof codexSignedAt
  renew: typeof renewCodex
  signIn: typeof codexSignIn
}

/** Two of the week's refills this far apart are not one account's. */
const SAME_WEEK_MS = 3 * 3_600_000

/**
 * Roles the app gives ChatGPT accounts by itself. A role still equal to one of these was not
 * typed by the user, so it may be changed when the team changes.
 */
export const DEFAULT_ROLES = {
  /** One ChatGPT account beside Claude accounts. */
  beside: 'Images and a second opinion',
  /** The lead of a team with no Claude account. */
  lead: 'Lead and coding',
  /** Further ChatGPT accounts, in turn. */
  more: ['Coding', 'Research', 'Review and testing', 'Images and design'],
} as const
const AUTO_ROLES = new Set<string>([DEFAULT_ROLES.beside, DEFAULT_ROLES.lead, ...DEFAULT_ROLES.more])

const DEMO_FOUND: AccountCandidate[] = [
  { provider: 'claude', configDir: null, suggestedName: 'Main', signedIn: true, email: 'you@example.com', plan: 'Max' },
  { provider: 'claude', configDir: 'demo://claude-3', suggestedName: 'Claude 3', signedIn: true, email: 'work@example.com', plan: 'Team' },
  { provider: 'claude', configDir: 'demo://hello', suggestedName: 'Hello', signedIn: true, email: 'hello@example.com', plan: 'Team' },
  { provider: 'chatgpt', configDir: null, suggestedName: 'ChatGPT', signedIn: true },
  { provider: 'claude', configDir: 'demo://claude-2', suggestedName: 'Claude 2', signedIn: false },
]

const DEMO_MODELS: ModelOption[] = [
  { value: 'default', label: 'Default (recommended)', description: 'Sonnet 5.6 · Efficient for routine tasks' },
  claudeModelOption({ value: 'opus', displayName: 'Opus', resolvedModel: 'claude-opus-5-6', description: 'Opus 5.6 · For complex work and everyday tasks', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] }),
  { value: 'fable', label: 'Fable 5.2', description: 'For your toughest challenges', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  claudeModelOption({ value: 'sonnet', displayName: 'Sonnet', resolvedModel: 'claude-sonnet-5-6', description: 'Sonnet 5.6 · Most efficient for simpler tasks', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] }),
  { value: 'haiku', label: 'Haiku 5.5', description: 'Fastest for quick answers', efforts: ['low', 'medium', 'high'] },
]

const GPT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const GPT_SPEEDS = [{ id: 'priority', name: 'Fast', description: '1.5x speed, increased usage' }]
const DEMO_GPT_MODELS: ModelOption[] = [
  { value: '', label: 'Default', description: 'GPT-6.1-Sol' },
  { value: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', description: 'Latest workhorse model for coding and everyday work.', efforts: GPT_EFFORTS, isDefault: true, speeds: GPT_SPEEDS },
  { value: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', description: 'Complex work, design and video review.', efforts: [...GPT_EFFORTS, 'persistent'], inputModalities: ['text', 'image', 'audio'], speeds: GPT_SPEEDS },
  { value: 'gpt-6-astra', label: 'GPT-6-Astra', description: 'Frontier intelligence for the most demanding work.', efforts: GPT_EFFORTS, speeds: GPT_SPEEDS },
  { value: 'gpt-6-luna', label: 'GPT-6-Luna', description: 'Fast and affordable model for easier tasks.', efforts: GPT_EFFORTS },
]

const DEMO_GROK_MODELS: ModelOption[] = [
  { value: 'grok-demo', label: 'Grok (demo)', description: 'For complex work', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'high', isDefault: true },
  { value: 'grok-fast-demo', label: 'Grok Fast (demo)', description: 'For quick answers', efforts: ['low', 'medium', 'high'], defaultEffort: 'low' },
]
const demoModels = (p: Provider): ModelOption[] => (p === 'claude' ? DEMO_MODELS : p === 'grok' ? DEMO_GROK_MODELS : DEMO_GPT_MODELS)
const demoPlan = (p: Provider): string => (p === 'chatgpt' ? 'ChatGPT Plus' : p === 'grok' ? 'SuperGrok' : 'Pro')

const DEMO_GEMINI_USAGE = `Gemini models
  Weekly limit: 71% remaining, resets in 4d 6h
  Five-hour limit: 88% remaining, resets in 2h 40m
Claude and GPT models
  Weekly limit: 100% remaining`

const DEMO_COMMANDS = [
  { name: 'review', description: 'Review the changes on this branch' },
  { name: 'security-review', description: 'Look for security problems in the pending changes' },
  { name: 'compact', description: 'Summarize the conversation so far to free up room', hint: '[what to keep]' },
  { name: 'init', description: 'Write a CLAUDE.md that describes this project' },
  { name: 'simplify', description: 'Clean up the code that was just changed' },
]

/**
 * A map of accounts' details that also answers for agents started inside a chat:
 * such an agent has no sign-in or allowance of its own, so a lookup under its id
 * gives its account's entry.
 */
class ByAccount<V> extends Map<string, V> {
  constructor(private base: (id: string) => string) {
    super()
  }
  override get(id: string): V | undefined {
    return super.get(this.base(id))
  }
  override has(id: string): boolean {
    return super.has(this.base(id))
  }
}

export class AccountManager {
  accounts: Account[] = []
  /** Agents started inside chats, by id. They are kept with their chat; this is only for looking them up. */
  private spawned = new Map<string, Account>()
  /** The account behind an id: itself, or the account a spawned agent works on. */
  readonly baseId = (id: string): string => this.spawned.get(id)?.spawned?.base || id
  statuses = new ByAccount<AccountStatus>(this.baseId)
  usage = new ByAccount<AccountUsage>(this.baseId)
  private logins = new Map<string, ChildProcess>()
  private demoLogins = new Map<string, NodeJS.Timeout>()
  private kept: Record<string, KeptSignIn>
  /** Looks at a refused sign-in under way, so that several replies refused together ask once. */
  private looks = new Map<string, Promise<boolean | 'changed'>>()
  /** How often each account was found signed out: a check that began before that says nothing about after it. */
  private outs = new Map<string, number>()
  /** Accounts the person is signing out right now. */
  private leaving = new Set<string>()
  private file: string
  private usageFile: string
  /** Grok accounts are kept in a file of their own: a copy of the app from before Grok would take them for ChatGPT. */
  private grokFile: string
  /** A Grok sign-in under way, by account. */
  private grokJobs = new Map<string, { abort: AbortController; prev?: AccountStatus }>()
  private probing = new Map<string, Promise<void>>()
  /** A ChatGPT sign-in under way, by account. */
  private chatgptJobs = new Map<string, AbortController>()
  /** Before this moment a ChatGPT sign-in is not renewed again. */
  private renewNext = new Map<string, number>()
  private years: YearLogins
  /** Accounts that work on their sign-in for a year now, and since when. */
  private onYear = new Map<string, number>()
  private modelChecks = new Map<string, Promise<boolean>>()
  private unwatchClaude?: () => void
  private disposed = false
  private googleJob?: { account: Account; action: 'login' | 'check' | 'logout'; model?: string | null; abort: AbortController; done: Promise<void>; prev?: AccountStatus }
  /** A Google sign-in asked for while a sign-out was still running. It starts when that ends. */
  private googleQueued?: { account: Account; done: Promise<void> }

  /** What Google's CLI last said about the Gemini allowance, kept for a minute so that looking twice asks once. */
  private googleSaid?: { id: string; at: number; answer: Promise<GeminiAllowance> }

  constructor(private host: AccountHost, private google: GoogleTools = { find: findGemini, probe: probeGemini, account: googleAccount, download: downloadGemini, usage: askGeminiUsage },
    private grok: GrokTools = { find: findGrok, probe: probeGrok, login: grokLogin, logout: grokLogout, download: downloadGrok },
    private readClaude: typeof probeClaude = probeClaude,
    private year: { open: typeof openYearWindow; try: typeof tryYearLogin } = { open: openYearWindow, try: tryYearLogin },
    private chatgpt: ChatgptTools = { find: findCodex, status: codexLoginStatus, probe: probeCodex, signedAt: codexSignedAt, renew: renewCodex, signIn: codexSignIn }) {
    this.file = path.join(host.dataDir, 'accounts.json')
    this.usageFile = path.join(host.dataDir, 'usage.json')
    this.kept = readJson<Record<string, KeptSignIn>>(path.join(host.dataDir, 'sign-ins.json'), {})
    this.grokFile = path.join(host.dataDir, 'grok-accounts.json')
    this.accounts = readJson<Account[]>(this.file, [])
    for (const a of readJson<Account[]>(this.grokFile, [])) {
      if (a?.provider !== 'grok' || this.accounts.some((x) => x.id === a.id)) continue
      const at = this.accounts.findIndex((x) => x.createdAt > a.createdAt)
      this.accounts.splice(at < 0 ? this.accounts.length : at, 0, a)
    }
    this.years = new YearLogins(path.join(host.dataDir, 'year-logins'), host.yearBox, this.accounts.map((a) => a.id))
    for (const u of readJson<AccountUsage[]>(this.usageFile, [])) this.usage.set(u.accountId, { ...u, supply: supplyOf(u, u.supply) })
    if (this.balanceRoles(false)) this.write()
  }

  /**
   * Gives ChatGPT accounts roles that fit the team as it is. Beside a Claude account, the first
   * keeps "Images and a second opinion"; on a team with no Claude account the lead gets "Lead
   * and coding"; the others get coding, research, review and design in turn. Only roles the app
   * gave are changed: one the user typed is left alone. Returns whether anything changed.
   */
  balanceRoles(save = true): boolean {
    const team = this.accounts.filter((a) => a.enabled)
    const claude = team.some((a) => a.provider === 'claude')
    const leadId = this.host.leadId?.() || null
    const gpt = this.accounts.filter((a) => a.provider === 'chatgpt' && a.enabled)
    // On an all-ChatGPT team the lead is the one set as lead, else the first, as the hub picks it.
    const lead = claude ? null : gpt.find((a) => a.id === leadId) || gpt[0]
    const order = lead ? [lead, ...gpt.filter((a) => a !== lead)] : gpt
    let changed = false
    let n = 0
    order.forEach((a, i) => {
      if (!a.role || !AUTO_ROLES.has(a.role)) return
      const want = a === lead ? DEFAULT_ROLES.lead : claude && i === 0 ? DEFAULT_ROLES.beside : DEFAULT_ROLES.more[n++ % DEFAULT_ROLES.more.length]
      if (a.role === want) return
      a.role = want
      changed = true
    })
    if (changed && save) this.save()
    return changed
  }

  private write(): void {
    writeJson(this.file, this.accounts.filter((a) => a.provider !== 'grok'))
    const grok = this.accounts.filter((a) => a.provider === 'grok')
    if (grok.length || exists(this.grokFile)) writeJson(this.grokFile, grok)
  }

  private save(): void {
    this.write()
    this.host.emit({ type: 'accounts', accounts: this.accounts })
  }

  /** An account, or an agent started inside a chat. */
  get(id: string): Account | undefined {
    return this.accounts.find((a) => a.id === id) || this.spawned.get(id)
  }

  /** Makes an agent started inside a chat findable by its id. */
  register(agent: Account): void {
    if (agent.spawned) this.spawned.set(agent.id, agent)
  }

  unregister(id: string): void {
    this.spawned.delete(id)
  }

  /** Everyone who can be named in a chat: the accounts, then the agents started in that chat. */
  private pool(chatId?: string): Account[] {
    if (!chatId) return this.accounts
    return [...this.accounts, ...[...this.spawned.values()].filter((a) => a.spawned?.chatId === chatId && !a.spawned.gone)]
  }

  byName(nameOrId: string, chatId?: string): Account | undefined {
    const k = nameOrId.trim().toLowerCase()
    const all = this.pool(chatId)
    return all.find((a) => a.id === k || a.name.toLowerCase() === k) || all.find((a) => a.name.toLowerCase().replace(/\s+/g, '') === k.replace(/\s+/g, ''))
  }

  defaultDir(provider: Provider): string {
    if (provider === 'gemini') return path.join(os.homedir(), '.gemini')
    return path.join(os.homedir(), provider === 'claude' ? '.claude' : provider === 'grok' ? '.grok' : '.codex')
  }

  /** null when the account uses the provider's default folder. */
  configDir(a: Account): string | null {
    return a.configDir
  }

  isReady(id: string): boolean {
    const a = this.get(id)
    return !!a && a.enabled && !a.spawned?.gone && this.statuses.get(id)?.state === 'ready'
  }

  /** A Claude or ChatGPT account that is known to be signed out: nothing it is given can run. */
  signedOut(id: string): boolean {
    const p = this.get(id)?.provider
    return (p === 'claude' || p === 'chatgpt') && this.statuses.get(id)?.state === 'signed-out'
  }

  /** True while an account has run out of its current window. */
  limitedUntil(id: string): number | null {
    // Agents started inside a chat use their account's allowance, which is kept under the account.
    const u = this.usage.get(this.baseId(id))
    if (!u) return null
    const now = Date.now()
    for (const w of [u.session, u.weekly, u.weekly ? undefined : monthOf(u)]) {
      if (w && (w.status === 'rejected' || w.utilization >= 1) && w.resetsAt && w.resetsAt > now) return w.resetsAt
    }
    return null
  }

  /** Whether an account (or the account a started agent works on) can take work: ok, running low, or out. */
  supply(id: string): Supply {
    return supplyNow(this.usage.get(this.baseId(id)))
  }

  /** Works an account's state out again (a window refilled with nothing reported) and tells the window if it changed. */
  recheck(id: string): Supply {
    const u = this.usage.get(this.baseId(id))
    if (!u) return { state: 'ok', until: null }
    const now = supplyOf(u, u.supply)
    if (now.state !== u.supply?.state || now.until !== u.supply?.until) {
      const next = { ...u, supply: now }
      this.usage.set(u.accountId, next)
      this.host.emit({ type: 'account-usage', usage: next })
    }
    return now
  }

  private nextAccent(): AccentKey {
    const used = new Set(this.accounts.map((a) => a.accent))
    return ACCENTS.find((a) => !used.has(a)) || ACCENTS[this.accounts.length % ACCENTS.length]
  }

  private uniqueId(name: string): string {
    const base = slugify(name)
    let id = base
    let n = 2
    while (this.accounts.some((a) => a.id === id)) id = `${base}-${n++}`
    return id
  }

  /** Folders on this machine that look like signed-in accounts we are not using yet. */
  async discover(): Promise<AccountCandidate[]> {
    const homeDir = os.homedir()
    const have = (provider: Provider, dir: string | null): boolean =>
      this.accounts.some((a) => a.provider === provider && (a.configDir || this.defaultDir(provider)).toLowerCase() === (dir || this.defaultDir(provider)).toLowerCase())
    if (this.host.demo && NEW_USER) return []
    if (this.host.demo) return DEMO_FOUND.filter((c) => !have(c.provider, c.configDir)).map((c) => ({ ...c }))
    let names: string[] = []
    try {
      names = fs.readdirSync(homeDir)
    } catch {
      /* unreadable home: nothing to suggest */
    }
    const out: AccountCandidate[] = []
    const jobs: Promise<void>[] = []
    for (const n of names) {
      const full = path.join(homeDir, n)
      const claude = /^\.claude(-[\w.-]+)?$/.exec(n)
      const codex = /^\.codex(-[\w.-]+)?$/.exec(n)
      const grok = /^\.grok(-[\w.-]+)?$/.exec(n)
      if (claude && (exists(path.join(full, '.credentials.json')) || exists(path.join(full, '.claude.json')))) {
        const dir = n === '.claude' ? null : full
        if (have('claude', dir)) continue
        const suffix = (claude[1] || '').slice(1)
        const c: AccountCandidate = { provider: 'claude', configDir: dir, suggestedName: suffix ? prettyName(suffix) : 'Main', signedIn: false }
        out.push(c)
        jobs.push(
          this.claudeAuth(dir).then((s) => {
            c.signedIn = !!s?.loggedIn
            c.email = s?.email || undefined
            c.plan = planLabel(s?.subscriptionType)
          }),
        )
      } else if (codex && exists(path.join(full, 'auth.json'))) {
        const dir = n === '.codex' ? null : full
        if (have('chatgpt', dir)) continue
        const suffix = (codex[1] || '').slice(1)
        const c: AccountCandidate = { provider: 'chatgpt', configDir: dir, suggestedName: suffix ? prettyName(suffix) : 'ChatGPT', signedIn: false }
        out.push(c)
        const exe = findCodex()
        if (exe) jobs.push(codexLoginStatus(exe, dir).then((s) => void (c.signedIn = s.signedIn)))
      } else if (grok && exists(path.join(full, 'auth.json'))) {
        // ~/.grok is the person's own, for the terminal: a Grok account here gets a folder of its own (grok-cli.ts, keepApart).
        const dir = full
        if (n === '.grok' || have('grok', dir)) continue
        const suffix = (grok[1] || '').slice(1)
        const c: AccountCandidate = { provider: 'grok', configDir: dir, suggestedName: prettyName(suffix), signedIn: false }
        out.push(c)
        const exe = this.grok.find(this.host.dataDir)
        if (exe) jobs.push(this.askGrok(exe, dir, 20000).then((s) => { c.signedIn = !!s; c.email = s?.email; c.plan = s?.plan }, () => { /* an old program must not block adding another account */ }))
      }
    }
    const agy = this.google.find(this.host.dataDir)
    if (agy && !have('gemini', null)) {
      // Do not start a session or open a browser just to list the accounts.
      jobs.push((async () => {
        try {
          if (await this.google.account(agy, geminiCheckDir(this.host.dataDir), 'status') && !have('gemini', null))
            out.push({ provider: 'gemini', configDir: null, suggestedName: 'Gemini', signedIn: true })
        } catch { /* An old CLI must not block adding another account. */ }
      })())
    }
    await Promise.all(jobs)
    // The account Claude Code itself uses comes first, ChatGPT last.
    const rank = (c: AccountCandidate): number => (c.provider === 'claude' ? (c.configDir === null ? 0 : 1) : 2)
    return out.sort((a, b) => rank(a) - rank(b) || Number(b.signedIn) - Number(a.signedIn) || a.suggestedName.localeCompare(b.suggestedName, undefined, { numeric: true }))
  }

  add(input: { name: string; provider: Provider; configDir?: string | null; create?: boolean; accent?: AccentKey }): Account {
    if (!['claude', 'chatgpt', 'gemini', 'grok'].includes(input.provider)) throw new Error('Choose Claude, ChatGPT, Gemini or Grok.')
    const google = input.provider === 'gemini'
    if (google && (input.configDir || this.accounts.some(a => a.provider === 'gemini')))
      throw new Error('Ensemble shares one Google sign-in with Antigravity CLI. Open the Gemini account already on your team.')
    if (input.provider === 'grok' && input.configDir && !this.host.demo) {
      // One folder is one sign-in, and ~/.grok is the person's own, for the terminal (grok-cli.ts, keepApart).
      const dir = realPath(input.configDir)
      if (within(dir, realPath(this.defaultDir('grok')))) throw new Error('That folder belongs to the Grok you use in a terminal. Add the account without choosing a folder: it then gets one of its own.')
      const other = this.accounts.find((a) => {
        const theirs = a.provider === 'operator' ? null : realPath(a.configDir || this.defaultDir(a.provider))
        return !!theirs && within(dir, theirs) && within(theirs, dir)
      })
      if (other) throw new Error(`${other.name} already uses that folder. Choose another one, or none: the account then gets one of its own.`)
    }
    const name = input.name.trim() || PROVIDER_NAMES[input.provider]
    const id = this.uniqueId(name)
    let configDir = input.configDir ?? null
    const create = input.create || (input.provider === 'grok' && !configDir)
    if (google) {
      configDir = null
    } else if (create && this.host.demo) {
      configDir = `demo://${id}`
    } else if (create) {
      const base = input.provider === 'claude' ? '.claude-' : input.provider === 'grok' ? '.grok-' : '.codex-'
      let dir = path.join(os.homedir(), base + id)
      let n = 2
      while (exists(dir)) dir = path.join(os.homedir(), `${base}${id}-${n++}`)
      fs.mkdirSync(dir, { recursive: true })
      configDir = dir
    }
    const account: Account = {
      id,
      name,
      provider: input.provider,
      configDir,
      accent: input.accent || (google && !this.accounts.some(a => a.accent === 'blue') ? 'blue' : input.provider === 'chatgpt' && !this.accounts.some((a) => a.accent === 'green') ? 'green' : input.provider === 'grok' && !this.accounts.some((a) => a.accent === 'slate') ? 'slate' : this.nextAccent()),
      model: null,
      effort: null,
      // A first guess; balanceRoles sets the one that fits the team.
      role: input.provider === 'chatgpt' ? DEFAULT_ROLES.beside : null,
      enabled: true,
      createdAt: Date.now(),
    }
    this.accounts.push(account)
    this.balanceRoles(false)
    this.save()
    void this.refresh(id)
    return account
  }

  update(id: string, patch: Partial<Pick<Account, 'name' | 'accent' | 'model' | 'effort' | 'role' | 'enabled'>>): Account {
    const a = this.get(id)
    if (!a) throw new Error('No such account')
    if (patch.name !== undefined) a.name = patch.name.trim() || a.name
    if (patch.role !== undefined) a.role = patch.role?.trim().slice(0, 160) || null
    if (patch.accent !== undefined) a.accent = patch.accent
    if (patch.model !== undefined) a.model = patch.model || null
    if (patch.effort !== undefined) a.effort = patch.effort || null
    if (patch.enabled !== undefined) a.enabled = patch.enabled
    // Who is on the team decides which roles the app gives.
    if (patch.enabled !== undefined) this.balanceRoles(false)
    this.save()
    return a
  }

  /** Forgets the account here. The usual sign-in and its folder are left untouched; one for a year was kept by this app and goes. */
  remove(id: string): void {
    // First, because this alone can fail: then nothing has changed.
    this.dropYear(id)
    this.cancelLogin(id)
    if (this.get(id)?.provider === 'gemini') {
      this.googleJob?.abort.abort()
      this.googleJob = undefined
      this.host.googleDisconnected?.(id)
    }
    this.accounts = this.accounts.filter((a) => a.id !== id)
    this.statuses.delete(id)
    this.usage.delete(id)
    this.keep(id, null)
    this.balanceRoles(false)
    this.save()
  }

  private keep(id: string, next: KeptSignIn | null): void {
    if (this.host.demo || JSON.stringify(this.kept[id] || null) === JSON.stringify(next)) return
    if (next) this.kept[id] = next
    else delete this.kept[id]
    writeJson(path.join(this.host.dataDir, 'sign-ins.json'), this.kept)
  }

  /** Found signed out. One that was signed in, and that the person did not sign out here, ended by itself: they are told. */
  private setOut(accountId: string, refused?: number): void {
    const was = this.kept[accountId]
    const prev = this.statuses.get(accountId)
    const endedAt = was?.endedAt || prev?.endedAt || (!this.leaving.has(accountId) && !was?.left && (was || prev?.state === 'ready') ? Date.now() : undefined)
    if (was || endedAt) this.keep(accountId, { ...was, email: was?.email || prev?.email, endedAt, refused: refused ?? was?.refused })
    this.outs.set(accountId, (this.outs.get(accountId) || 0) + 1)
    this.setStatus({ accountId, state: 'signed-out', endedAt, year: this.yearOf(accountId), checkedAt: Date.now() })
  }

  /**
   * A reply was refused for its sign-in: looks at that sign-in once. True only when the account really is out, by its own
   * program's answer. An answer that cannot be read changes nothing, and the refusal's words alone never do. 'changed': it has
   * another sign-in that works, so the same can be sent again. `from`: when the program that was refused had started.
   */
  lookAgain(id: string, words?: string, from?: number): Promise<boolean | 'changed'> {
    const accountId = this.baseId(id)
    const a = this.accounts.find((x) => x.id === accountId)
    if (!a || (a.provider !== 'claude' && a.provider !== 'chatgpt')) return Promise.resolve(false)
    if (this.host.demo || this.signedOut(accountId)) return Promise.resolve(this.signedOut(accountId))
    // Refused with the sign-in the account had before.
    if (from !== undefined && from < (this.changedAt.get(accountId) || 0)) return Promise.resolve('changed')
    const running = this.looks.get(accountId)
    if (running) return running
    const look = this.look(a, words).catch(() => false).finally(() => this.looks.delete(accountId))
    this.looks.set(accountId, look)
    return look
  }

  private async look(a: Account, words?: string): Promise<boolean | 'changed'> {
    let refused: number | undefined
    if (a.provider === 'claude') {
      if (this.onYear.has(a.id)) return this.lookAtYear(a)
      const exe = findClaude(this.host.claudePath())
      if (!exe) return false
      const auth = await this.claudeAuth(a.configDir)
      // With one for a year at hand, being told in words that this one is over is enough: Claude Code may see it last.
      const doubted = async (end: number | null | undefined): Promise<false | 'changed'> => {
        if (!saysEnded(words)) return false
        await this.reviveYear(a, exe)
        return !this.disposed && this.get(a.id) === a && this.goYear(a, { doubt: end || NO_DATE }) ? 'changed' : false
      }
      if (!auth) return doubted(this.kept[a.id]?.endsAt)
      if (auth.loggedIn) {
        // Still called signed in. Past its end date the refusal is right all the same, and in the days before it when the refusal says so.
        const end = endsAt(auth)
        if (!end || Date.now() < (saysEnded(words) ? end - ENDS_EARLY_MS : end)) return doubted(end)
        refused = end
      }
      await this.reviveYear(a, exe)
    } else {
      const exe = this.chatgpt.find()
      const said = exe ? await this.chatgpt.status(exe, a.configDir) : null
      if (!exe || !said || said.unread) return false
      if (said.signedIn) {
        // It only looks whether there is one. Renewing it tells whether OpenAI still takes it, and mostly puts it right.
        const at = this.chatgpt.signedAt(a.configDir)
        if (!at || !/chatgpt/i.test(said.method || '')) return false
        const renewed = await this.chatgpt.renew(exe, a.configDir)
        if (this.disposed || this.get(a.id) !== a || renewed === 'unsure') return false
        if (renewed === 'renewed') {
          // Renewed a moment ago and refused all the same: it is not the sign-in, and once more would not help.
          if (Date.now() - at < FRESH_MS) return false
          this.changed(a)
          void this.refresh(a.id)
          return 'changed'
        }
        refused = this.chatgpt.signedAt(a.configDir) || at
      }
    }
    if (this.disposed || this.get(a.id) !== a) return false
    if (this.goYear(a, { refused })) return 'changed'
    this.setOut(a.id, refused)
    return true
  }

  /**
   * Has a ChatGPT sign-in renewed long before it runs out, while nobody works on the account when that can be waited for
   * (providers/codex-signin.ts). An account that is never used stays signed in this way too.
   */
  private async keepChatgpt(a: Account, exe: string): Promise<void> {
    const at = this.chatgpt.signedAt(a.configDir)
    const age = at ? Date.now() - at : 0
    if (!at || age < RENEW.quiet || (age < RENEW.anyway && this.host.atWork?.(a.id)) || Date.now() < (this.renewNext.get(a.id) || 0)) return
    this.renewNext.set(a.id, Date.now() + RENEW.again)
    if ((await this.chatgpt.renew(exe, a.configDir)) !== 'over' || this.disposed || this.get(a.id) !== a || this.chatgpt.signedAt(a.configDir) !== at) return
    // Turned down: what it has now still works until it runs out, and the person hears of it before that.
    this.renewNext.set(a.id, Date.now() + 24 * RENEW.again)
    this.keep(a.id, { ...this.kept[a.id], unrenewed: at })
  }

  /** What is known about a ChatGPT sign-in's age, and its end once OpenAI has turned a renewal down. */
  private chatgptDates(a: Account): Pick<AccountStatus, 'renewedAt' | 'endsAt'> {
    const at = this.chatgpt.signedAt(a.configDir)
    if (!at) return {}
    return { renewedAt: at, ...(this.kept[a.id]?.unrenewed === at ? { endsAt: at + RENEW.over } : {}) }
  }

  /** Who a ChatGPT account is. That its sign-in was not renewed is remembered as long as it is the same one. */
  private keepWho(a: Account, email: string | undefined): void {
    const { unrenewed } = this.kept[a.id] || {}
    this.keep(a.id, { email, ...(unrenewed && unrenewed === this.chatgpt.signedAt(a.configDir) ? { unrenewed } : {}) })
  }

  /** The app's own browser sign-in for ChatGPT. The sign-in there is stays until the new one is saved. */
  private async chatgptLogin(a: Account, exe: string): Promise<void> {
    const id = a.id
    const job = new AbortController()
    this.chatgptJobs.set(id, job)
    const current = (): boolean => !this.disposed && this.get(id) === a && this.chatgptJobs.get(id) === job
    const before = this.kept[id]?.email || this.statuses.get(id)?.email
    const why = await this.chatgpt.signIn(exe, a.configDir, job.signal, (url) => {
      if (!current()) return
      this.progress({ accountId: id, state: 'waiting', url })
      if (/^https:\/\//.test(url)) this.host.openLink?.(url)
    }).catch(() => 'The ChatGPT program did not answer. Try again in a moment.')
    if (!current()) return
    if (!why) {
      if (this.kept[id]) this.keep(id, { ...this.kept[id], refused: undefined })
      this.renewNext.delete(id)
    }
    // A check that began earlier saw the old one.
    await Promise.resolve(this.probing.get(id)).then(() => this.refresh(id))
    if (!current()) return
    this.chatgptJobs.delete(id)
    const now = this.statuses.get(id)
    const ready = now?.state === 'ready'
    this.progress(ready && !why
      ? { accountId: id, state: 'success', ...(before && now.email && !sameEmail(before, now.email) ? { other: { was: before, now: now.email } } : {}) }
      : { accountId: id, state: 'failed', message: ready ? `${why} The sign-in you have still works.` : why || 'Sign-in did not complete.' })
  }

  // ----- a Claude sign-in for a year (year-login.ts) -----
  // The ordinary sign-in comes first as long as it lasts: only that one tells what is left of the allowance, and only it brings
  // the connectors of claude.ai. When it is over, the account works on with the one for a year, and nobody is signed out.

  /** When an account last changed from one of its sign-ins to the other. */
  private changedAt = new Map<string, number>()

  private yearOf(id: string): AccountStatus['year'] {
    const y = this.years.get(id)
    if (!y) return undefined
    const wrong = y.refused ? 'refused' : this.fits(id, y.email) ? undefined : 'other'
    return { endsAt: y.endsAt, inUse: this.onYear.has(id), ...(wrong ? { wrong } : {}), ...(wrong === 'other' ? { whose: y.email } : {}) }
  }

  /** It belongs to the address the account is, or last was, signed in with. */
  private fits(id: string, email: string | undefined): boolean {
    const now = this.kept[id]?.email
    return !email || !now || sameEmail(email, now)
  }

  /** The one for a year, when it can be worked on. */
  private usableYear(id: string): ReturnType<YearLogins['get']> {
    const y = this.years.get(id)
    return y && !y.refused && this.fits(id, y.email) ? y : null
  }

  /** One that was turned down is asked once more before it counts: a mistake at Claude's end must not cost a year. */
  private async reviveYear(a: Account, exe: string): Promise<void> {
    const y = this.years.get(a.id)
    if (!y?.refused || !this.fits(a.id, y.email)) return
    if ((await this.year.try(a.configDir, y.token, this.host.dataDir, exe)).said === 'works' && this.years.get(a.id)?.token === y.token) this.years.refuse(a.id, undefined)
  }

  private changed(a: Account): void {
    this.changedAt.set(a.id, Date.now())
    this.host.signInChanged?.(a.id)
  }

  /** The ordinary sign-in is over: goes on with the one for a year. False when there is none that works. */
  private goYear(a: Account, why: Pick<KeptSignIn, 'refused' | 'doubt'> = {}): boolean {
    const y = a.provider === 'claude' ? this.usableYear(a.id) : null
    if (!y || this.leaving.has(a.id)) return false
    const prev = this.statuses.get(a.id)
    const first = !this.onYear.has(a.id)
    // Remembered, or the next check would go back to the one that was just refused.
    if (why.refused || why.doubt) this.keep(a.id, { ...this.kept[a.id], ...(why.refused ? { refused: why.refused } : { doubt: why.doubt }) })
    // A check that began before this saw the other sign-in.
    if (first) this.outs.set(a.id, (this.outs.get(a.id) || 0) + 1)
    this.onYear.set(a.id, this.onYear.get(a.id) || Date.now())
    useYearLogin(a.configDir, y.token)
    this.setStatus({
      accountId: a.id,
      state: 'ready',
      email: y.email || prev?.email,
      plan: y.plan || prev?.plan,
      pays: 'plan',
      organization: y.organization || prev?.organization,
      models: prev?.models,
      commands: prev?.commands,
      year: { endsAt: y.endsAt, inUse: true },
      checkedAt: Date.now(),
    })
    if (first) this.changed(a)
    return true
  }

  /** Back to the ordinary sign-in, or to none. */
  private leaveYear(a: Account): void {
    if (!this.onYear.delete(a.id)) return
    useYearLogin(a.configDir, null)
    this.changed(a)
  }

  /** A reply was refused on the sign-in for a year. Only when Claude turns it down once more is it over. */
  private async lookAtYear(a: Account): Promise<boolean | 'changed'> {
    const y = this.years.get(a.id)
    const exe = findClaude(this.host.claudePath())
    if (y && (!exe || (await this.year.try(a.configDir, y.token, this.host.dataDir, exe)).said !== 'refused')) return false
    if (this.disposed || this.get(a.id) !== a || !this.onYear.has(a.id)) return false
    // Another one took its place while Claude was asked: what was refused is not in use any more.
    if (y && this.years.get(a.id)?.token !== y.token) return this.usableYear(a.id) ? 'changed' : false
    this.years.refuse(a.id, Date.now())
    const auth = await this.claudeAuth(a.configDir)
    if (this.disposed || this.get(a.id) !== a || !this.onYear.has(a.id)) return false
    const ends = auth?.loggedIn ? endsAt(auth) : undefined
    const over = !auth?.loggedIn || (!!ends && (Date.now() >= ends || this.kept[a.id]?.refused === ends))
    this.leaveYear(a)
    if (!over) {
      void this.refresh(a.id)
      return 'changed'
    }
    this.setOut(a.id)
    return true
  }

  /** Throws when it cannot be taken off the disk. Nothing has changed then. */
  dropYear(id: string): void {
    try {
      this.years.drop(id)
    } catch {
      throw new Error('The sign-in for a year could not be deleted from this computer, so nothing was changed. Another program may be holding its file. Try again in a moment.')
    }
    const a = this.accounts.find((x) => x.id === id)
    if (a) this.leaveYear(a)
  }

  private yearAccount(id: string): Account {
    const a = this.accounts.find((x) => x.id === id)
    if (!a || a.provider !== 'claude') throw new Error('Only a Claude account has a sign-in for a year.')
    if (!this.host.demo && !this.years.able) throw new Error('This computer has no way to keep a sign-in encrypted, so Ensemble does not keep one for a year here.')
    return a
  }

  async yearOpen(id: string): Promise<void> {
    const a = this.yearAccount(id)
    if (this.host.demo) return
    const exe = findClaude(this.host.claudePath())
    if (!exe) throw new Error('Claude Code is not installed on this computer.')
    await this.year.open(exe, a.configDir, claudeEnv(a.configDir, true))
  }

  /** How often an account's sign-ins were changed by hand. What was being tried before that is not kept after it. */
  private turns = new Map<string, number>()
  private turn(id: string): number {
    this.turns.set(id, (this.turns.get(id) || 0) + 1)
    return this.turns.get(id)!
  }

  /** Keeps a sign-in for a year, once Claude has taken it. Its text is never part of what this says. */
  async yearKeep(id: string, text: string, sure = false): Promise<YearSaid> {
    const a = this.yearAccount(id)
    const prev = this.statuses.get(id)
    if (this.host.demo) {
      await new Promise((r) => setTimeout(r, 900))
      const endsAt = Date.now() + 365 * 86400e3
      this.setStatus({ ...(prev || { accountId: id, checkedAt: Date.now() }), state: 'ready', endedAt: undefined, year: { endsAt, inUse: prev?.state !== 'ready' } })
      return { ok: true, endsAt, ...(this.usage.get(id)?.weekly ? {} : { unsure: true }) }
    }
    const token = readToken(text)
    if (!token) return { ok: false, message: 'What you copied last is not the sign-in. In Claude’s window, select the whole line that starts with sk-ant-oat01, copy it, and press Paste again.' }
    const other = this.accounts.find((x) => x.id === this.years.whose(token))
    if (other && other !== a) return { ok: false, message: `${other.name} already has this one. Sign in to claude.ai in your browser with ${a.name}’s own account, then open Claude’s window again.` }
    const exe = findClaude(this.host.claudePath())
    if (!exe) throw new Error('Claude Code is not installed on this computer.')
    const turn = this.turn(id)
    const who = this.kept[id]?.email
    const tried = await this.year.try(a.configDir, token, this.host.dataDir, exe)
    if (this.disposed || this.get(id) !== a) return { ok: false, message: 'This account is not there any more.' }
    // It is what the person did last that counts, and one made for the address before is not this one's.
    if (this.turns.get(id) !== turn || !this.fits(id, who)) return { ok: false, message: `${a.name}’s sign-in was changed while this one was tried, so it was not kept. Press Paste again if you still want it.` }
    if (tried.said === 'refused') return { ok: false, message: 'Claude did not accept this one, so it was not kept. Check that you copied the whole line, or open Claude’s window again for a new one.' }
    if (tried.said === 'unsure') return { ok: false, message: 'Claude could not be reached to try it, so it was not kept yet. Leave Claude’s window open and press Paste again in a moment.' }
    // Two accounts' weeks never refill at the same moment. A sign-in of the wrong one would quietly use up that one's allowance.
    const weekOf = (x: string): number | null => { const at = this.usage.get(x)?.weekly?.resetsAt; return at && at > Date.now() ? at : null }
    const [at, week] = [tried.weekAt, weekOf(id)]
    const known = !!at && !!week
    // Without this account's own week to hold it against, that of the others may still tell.
    const theirs = at && !week ? this.accounts.find((x) => x !== a && x.provider === 'claude' && Math.abs((weekOf(x.id) || 0) - at) < 60_000) : undefined
    if (!sure && (theirs || (known && Math.abs(week - at) > SAME_WEEK_MS)))
      return { ok: false, another: true, message: `This works, but it looks like ${theirs ? `${theirs.name}’s` : 'another account’s'}: its week refills ${theirs ? `when ${theirs.name}’s does` : `at a different time than ${a.name}’s`}. Check which account your browser used at claude.ai.` }
    const kept = this.kept[id]
    try {
      this.years.set(id, token, { email: kept?.email || prev?.email, plan: prev?.plan, organization: prev?.organization })
    } catch {
      return { ok: false, message: 'It could not be saved on this computer, so it was not kept. Is the disk full?' }
    }
    // One that takes the place of the one in use is used from now on.
    if (this.onYear.has(id)) {
      useYearLogin(a.configDir, token)
      this.changed(a)
    }
    await Promise.resolve(this.probing.get(id)).then(() => this.refresh(id))
    return { ok: true, endsAt: this.years.get(id)?.endsAt || 0, ...(known ? {} : { unsure: true }) }
  }

  async yearForget(id: string): Promise<void> {
    const a = this.yearAccount(id)
    if (this.host.demo) {
      const s = this.statuses.get(id)
      if (s) this.setStatus({ ...s, state: s.year?.inUse ? 'signed-out' : s.state, year: undefined })
      return
    }
    const used = this.onYear.has(id)
    this.turn(id)
    this.dropYear(id)
    // The person took it away themselves: nothing ran out. The usual one is as over as it was, whatever its program says.
    const { email, refused, doubt } = this.kept[id] || {}
    const over = refused ?? (doubt === NO_DATE ? undefined : doubt)
    if (used) this.keep(id, over ? { email, refused: over, left: true } : null)
    if (used) this.leaving.add(id)
    // A check that is still running saw it: its word is not the last one.
    await Promise.resolve(this.probing.get(id)).then(() => this.refresh(a.id)).finally(() => this.leaving.delete(id))
  }

  /**
   * The Operator teammate (src/main/operator/service.ts): added the first time it is turned on,
   * switched on and off with its engine, never probed for a sign-in. Its status is the engine's.
   */
  setOperator(on: boolean, status: Omit<AccountStatus, 'accountId'>): void {
    let a = this.accounts.find((x) => x.id === OPERATOR_ID)
    if (!a && !on) return
    if (!a) {
      a = { id: OPERATOR_ID, name: OPERATOR_NAME, provider: 'operator', configDir: null, accent: 'blue', model: null, effort: null, role: 'Errands on the web, with a computer and browser of its own', enabled: on, createdAt: Date.now() }
      this.accounts.push(a)
      this.save()
    } else if (a.enabled !== on) {
      a.enabled = on
      this.save()
    }
    this.setStatus({ ...status, accountId: OPERATOR_ID })
  }

  private setStatus(s: AccountStatus): void {
    const previous = this.statuses.get(s.accountId)
    this.statuses.set(s.accountId, s)
    this.host.emit({ type: 'account-status', status: s })
    // A long-lived process can still resolve "opus" to the previous version. Don't interrupt a turn.
    if (this.get(s.accountId)?.provider === 'claude' && s.models?.length && s.models !== previous?.models &&
      previous?.models?.some(m => {
        const next = s.models?.find(n => n.value === m.value)
        return !next || (m.resolvedModel || m.label) !== (next.resolvedModel || next.label)
      })) {
      this.host.modelsChanged?.(s.accountId)
    }
  }

  setUsage(id: string, partial: Omit<AccountUsage, 'accountId' | 'updatedAt'>): void {
    // What an agent started inside a chat uses comes out of its account's allowance.
    const accountId = this.baseId(id)
    const prev = this.usage.get(accountId)
    const next: AccountUsage = {
      accountId,
      session: partial.session ?? prev?.session,
      weekly: partial.weekly ?? prev?.weekly,
      scoped: partial.scoped ?? prev?.scoped,
      // Resets come with ChatGPT's allowance read; Claude does not report them to apps like this one.
      resets: partial.resets ?? prev?.resets ?? (this.get(accountId)?.provider === 'claude' ? claudeResets() : undefined),
      // Part of the allowance reading: a new reading that does not say is "not read", not what an old one said.
      credits: partial.session || partial.weekly ? partial.credits : prev?.credits,
      updatedAt: Date.now(),
    }
    next.supply = supplyOf(next, prev?.supply)
    this.usage.set(accountId, next)
    this.host.emit({ type: 'account-usage', usage: next })
    writeJson(this.usageFile, [...this.usage.values()])
  }

  /**
   * What Claude Code says about the sign-in, or null when it gave no answer that can be read (it
   * timed out while busy, or printed something else). No answer is not the same as signed out.
   */
  private claudeAuth(configDir: string | null): Promise<ClaudeAuthStatus | null> {
    const exe = findClaude(this.host.claudePath())
    if (!exe) return Promise.resolve({})
    return new Promise((resolve) => {
      execFile(exe, ['auth', 'status', '--json'], { env: claudeEnv(configDir, true), windowsHide: true, timeout: 20000 }, (_err, stdout) => {
        try {
          const auth = JSON.parse(stdout) as ClaudeAuthStatus
          resolve(auth && typeof auth.loggedIn === 'boolean' ? auth : null)
        } catch {
          resolve(null)
        }
      })
    })
  }

  async refresh(id?: string): Promise<void> {
    const targets = id ? this.accounts.filter((a) => a.id === id) : this.accounts
    await Promise.all(targets.map((a) => this.refreshOne(a)))
  }

  /** Claude's native updater replaces the executable (or its symlink). Watch the file,
   * not a process or a version feed. No downloads or update-channel changes. */
  watchClaude(): void {
    this.unwatchClaude?.()
    if (this.host.demo || this.disposed) return
    const exe = findClaude(this.host.claudePath())
    const local = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
    const files = new Set(exe && this.host.claudePath() ? [exe] : exe ? [exe, local] : [local])
    const replaced = (now: fs.Stats): void => {
      if (now.size && !this.disposed) {
        this.watchClaude()
        void this.refreshClaudeModels()
      }
    }
    for (const file of files) fs.watchFile(file, { persistent: false, interval: 3000 }, replaced)
    this.unwatchClaude = () => { for (const file of files) fs.unwatchFile(file, replaced) }
  }

  async refreshClaudeModels(): Promise<void> {
    // A check launched before the update could be running the previous executable.
    for (const a of this.accounts) {
      if (a.provider !== 'claude' || !a.enabled || this.disposed) continue
      await Promise.all([this.probing.get(a.id), this.modelChecks.get(a.id)])
      await this.refreshModels(a.id)
    }
  }

  /** Opening a picker must not launch a login, run a prompt or wait for usage. Leave the
   * previous list and the person's selection alone on a failed, empty or superseded read. */
  refreshModels(id: string): Promise<boolean> {
    const running = this.modelChecks.get(id)
    if (running) return running
    const a = this.accounts.find(x => x.id === id)
    const prev = this.statuses.get(id)
    if (this.disposed || !a?.enabled || a.provider === 'operator' || prev?.state !== 'ready') return Promise.resolve(false)
    const model = a.model
    const check = this.readModels(a, prev).then(models => {
      if (!models?.length || this.disposed || this.get(id) !== a || !a.enabled || a.model !== model ||
        this.statuses.get(id) !== prev || (a.provider === 'gemini' && this.googleJob)) return false
      if (JSON.stringify(models) !== JSON.stringify(prev.models)) this.setStatus({ ...prev, models })
      return true
    }).catch(() => false).finally(() => this.modelChecks.delete(id))
    this.modelChecks.set(id, check)
    return check
  }

  private async readModels(a: Account, prev: AccountStatus): Promise<ModelOption[] | null> {
    if (this.host.demo) return prev.models || null
    if (a.provider === 'claude') {
      const exe = findClaude(this.host.claudePath())
      if (!exe) return null
      const probe = await this.readClaude(a.configDir, this.host.dataDir, exe, true)
      if (prev.email && probe.email && prev.email !== probe.email) return null
      return probe.models
    }
    if (a.provider === 'chatgpt') {
      const exe = this.chatgpt.find()
      if (!exe) return null
      const probe = await this.chatgpt.probe(exe, a.configDir, 'models')
      return codexChoices(probe.models, a.configDir)
    }
    if (a.provider === 'grok') {
      const exe = this.grok.find(this.host.dataDir)
      return exe ? (await this.askGrok(exe, a.configDir))?.models || null : null
    }
    if (a.provider === 'gemini' && !this.googleJob) {
      const exe = this.google.find(this.host.dataDir)
      if (exe) return this.google.probe(exe, geminiCheckDir(this.host.dataDir), AbortSignal.timeout(35000), undefined, a.model)
    }
    return null
  }

  private refreshOne(a: Account): Promise<void> {
    // The Operator has no sign-in to probe: its status follows its engine (setOperator).
    if (a.provider === 'operator') return Promise.resolve()
    if (a.provider === 'gemini') return this.googleAction(a, 'check')
    const running = this.probing.get(a.id)
    if (running) return running
    const p = this.doRefresh(a).finally(() => this.probing.delete(a.id))
    this.probing.set(a.id, p)
    return p
  }

  private async doRefresh(a: Account): Promise<void> {
    const prev = this.statuses.get(a.id)
    if (this.host.demo) {
      const known = NEW_USER ? undefined : DEMO_FOUND.find((c) => c.provider === a.provider && c.configDir === a.configDir)
      const signedIn = known ? known.signedIn : !!prev && prev.state === 'ready'
      this.setStatus({
        accountId: a.id,
        state: signedIn ? 'ready' : 'signed-out',
        email: signedIn ? known?.email : undefined,
        plan: signedIn ? known?.plan || demoPlan(a.provider) : undefined,
        renewedAt: signedIn && a.provider === 'chatgpt' ? Date.now() - 2 * 86400e3 : undefined,
        pays: signedIn ? 'plan' : undefined,
        models: demoModels(a.provider),
        commands: a.provider === 'claude' ? DEMO_COMMANDS : undefined,
        checkedAt: Date.now(),
      })
      if (signedIn && !this.usage.has(a.id)) {
        const seed = a.id.length * 0.11
        const h = 3600e3
        // Three accounts in three different spots, so the choice of model by allowance can be seen:
        // one on pace, one whose strongest model is used up, one with plenty left and a refill close.
        const shown: Record<string, [week: number, weekHours: number, top: number]> = { 'claude:': [0.68, 83, 0.86], 'claude:demo://claude-3': [0.55, 102, 1], 'claude:demo://hello': [0.45, 17, 0.4] }
        const fixed = shown[`${a.provider}:${a.configDir || ''}`]
        this.setUsage(a.id, {
          session: { utilization: 0.08 + (seed % 0.5), resetsAt: Date.now() + 2.6 * h },
          weekly: fixed ? { utilization: fixed[0], resetsAt: Date.now() + fixed[1] * h } : { utilization: 0.2 + ((seed * 1.7) % 0.6), resetsAt: Date.now() + 84 * h },
          scoped: a.provider === 'claude' ? [{ label: 'Fable', utilization: fixed ? fixed[2] : 0.12 + (seed % 0.3), resetsAt: Date.now() + (fixed ? fixed[1] : 84) * h }] : undefined,
          // A ChatGPT account holding one free reset, as the real ones do; Claude accounts say they are not reported.
          resets: a.provider === 'chatgpt' ? { state: 'listed', items: [{ label: 'Full reset (Weekly + 5 hr)', count: 1, expiresAt: Date.now() + 17 * 24 * h }], total: 1 } : undefined,
        })
      }
      return
    }
    if (!prev) this.setStatus({ accountId: a.id, state: 'checking', checkedAt: Date.now() })
    const outs = this.outs.get(a.id)
    // Removed, or found signed out by a refused reply, while this check was still asking.
    const stale = (): boolean => this.disposed || this.get(a.id) !== a || this.outs.get(a.id) !== outs
    try {
      if (a.provider === 'claude') {
        const exe = findClaude(this.host.claudePath())
        if (!exe) {
          this.setStatus({ accountId: a.id, state: 'error', error: 'Claude Code is not installed on this computer.', year: this.yearOf(a.id), checkedAt: Date.now() })
          return
        }
        const auth = await this.claudeAuth(a.configDir)
        // A check that gave no answer leaves a working account as it was; the next one, or the next turn, tells.
        if (!auth) {
          if (prev?.state === 'ready') this.setStatus({ ...prev, checkedAt: Date.now() })
          else this.setStatus({ accountId: a.id, state: 'error', error: 'Claude Code did not answer the sign-in check in time. It is tried again shortly.', year: this.yearOf(a.id), checkedAt: Date.now() })
          return
        }
        if (stale()) return
        const ends = endsAt(auth)
        const kept = this.kept[a.id]
        const out = !auth.loggedIn || (!!kept?.refused && kept.refused === ends)
        // Past its last day it is refused at any moment, and one that was refused in words is over whatever its program says.
        // With another one at hand there is no need to wait for that.
        const over = (!!ends && Date.now() >= ends) || (kept?.doubt !== undefined && kept.doubt === (ends || NO_DATE))
        if (out || (over && this.usableYear(a.id))) {
          if (out) await this.reviveYear(a, exe)
          if (stale()) return
          if (!this.goYear(a)) {
            // Its year is over too, or it was taken away meanwhile.
            this.leaveYear(a)
            return this.setOut(a.id)
          }
          const probe = await this.readClaude(a.configDir, this.host.dataDir, exe).catch(() => null)
          const now = this.statuses.get(a.id)
          if (!probe || this.disposed || this.get(a.id) !== a || !this.onYear.has(a.id) || now?.state !== 'ready') return
          this.setStatus({ ...now, models: probe.models.length ? probe.models : now.models, commands: probe.commands.length ? probe.commands : now.commands, checkedAt: Date.now() })
          if (probe.usage) this.setUsage(a.id, probe.usage)
          return
        }
        this.leaveYear(a)
        // Another person's sign-in: what the one before had left says nothing about it.
        if (auth.email && kept?.email && !sameEmail(auth.email, kept.email)) this.dropUsage(a.id)
        this.keep(a.id, { email: auth.email || kept?.email, endsAt: ends })
        // Signed in: show that right away, then fill in models and usage.
        this.setStatus({
          accountId: a.id,
          state: 'ready',
          email: auth.email || prev?.email,
          plan: planLabel(auth.subscriptionType) || prev?.plan,
          pays: claudePays(auth) || (prev?.email === auth.email ? prev?.pays : undefined),
          organization: auth.orgName || prev?.organization,
          models: prev?.models,
          commands: prev?.commands,
          endsAt: ends,
          year: this.yearOf(a.id),
          checkedAt: Date.now(),
        })
        const probe = await this.readClaude(a.configDir, this.host.dataDir, exe)
        if (stale()) return
        this.setStatus({
          accountId: a.id,
          state: 'ready',
          email: probe.email || auth.email || undefined,
          plan: planLabel(probe.plan) || planLabel(auth.subscriptionType),
          pays: probe.pays || claudePays(auth),
          organization: probe.organization || auth.orgName || undefined,
          models: probe.models.length ? probe.models : prev?.email === (probe.email || auth.email) ? prev?.models : undefined,
          commands: probe.commands,
          endsAt: ends,
          year: this.yearOf(a.id),
          checkedAt: Date.now(),
        })
        if (probe.usage) this.setUsage(a.id, probe.usage)
      } else if (a.provider === 'grok') {
        // Without the program there is no sign-in either: the sign-in button gets it first.
        const exe = this.grok.find(this.host.dataDir)
        const said = exe ? await this.askGrok(exe, a.configDir) : null
        if (this.get(a.id) !== a || this.grokJobs.has(a.id)) return
        this.setGrok(a.id, said)
      } else {
        const exe = this.chatgpt.find()
        if (!exe) {
          this.setStatus({ accountId: a.id, state: 'error', error: 'The ChatGPT agent runtime is missing from this install.', checkedAt: Date.now() })
          return
        }
        const s = await this.chatgpt.status(exe, a.configDir)
        if (stale()) return
        // As above: no answer leaves a working account as it was.
        if (s.unread && prev?.state === 'ready') return this.setStatus({ ...prev, checkedAt: Date.now() })
        if (s.unread) return this.setStatus({ accountId: a.id, state: 'signed-out', endedAt: this.kept[a.id]?.endedAt, checkedAt: Date.now() })
        if (!s.signedIn) return this.setOut(a.id)
        const refused = this.kept[a.id]?.refused
        if (refused && refused === this.chatgpt.signedAt(a.configDir)) {
          // OpenAI turned it down, and nobody has signed in since. Asked once an hour, so that a mistake at its end passes by itself.
          const again = Date.now() >= (this.renewNext.get(a.id) || 0)
          if (again) this.renewNext.set(a.id, Date.now() + RENEW.again)
          if (!again || (await this.chatgpt.renew(exe, a.configDir)) !== 'renewed') return stale() ? undefined : this.setOut(a.id, refused)
          if (stale()) return
        }
        const plan = /chatgpt/i.test(s.method || '')
        this.keepWho(a, this.kept[a.id]?.email)
        // Signed in: show that right away, then fill in the plan, models and allowance.
        this.setStatus({
          accountId: a.id,
          state: 'ready',
          email: prev?.email,
          plan: prev?.plan || 'ChatGPT',
          pays: prev?.pays,
          models: prev?.models?.length ? prev.models : CHATGPT_MODELS,
          ...(plan ? this.chatgptDates(a) : {}),
          checkedAt: Date.now(),
        })
        if (plan) {
          const had = this.chatgpt.signedAt(a.configDir)
          await this.keepChatgpt(a, exe)
          // Signed out meanwhile: the check that follows says so.
          if (stale() || (had && !this.chatgpt.signedAt(a.configDir))) return
          const { renewedAt, endsAt } = this.chatgptDates(a)
          if (endsAt && Date.now() >= endsAt) return this.setOut(a.id, renewedAt)
        }
        try {
          const probe = await this.chatgpt.probe(exe, a.configDir)
          if (stale()) return
          if (probe.email) {
            if (this.kept[a.id]?.email && !sameEmail(probe.email, this.kept[a.id].email)) this.dropUsage(a.id)
            this.keepWho(a, probe.email)
          }
          const choices = codexChoices(probe.models, a.configDir)
          this.setStatus({
            accountId: a.id,
            state: 'ready',
            email: probe.email || prev?.email,
            plan: probe.plan ? `ChatGPT ${probe.plan}` : probe.pays === 'api' ? 'API key' : prev?.plan || 'ChatGPT',
            pays: probe.pays || prev?.pays,
            models: choices.length ? choices : prev?.models?.length && (!probe.email || prev.email === probe.email) ? prev.models : CHATGPT_MODELS,
            ...(plan ? this.chatgptDates(a) : {}),
            checkedAt: Date.now(),
          })
          if (probe.usage) this.setUsage(a.id, probe.usage)
        } catch {
          /* the account works without these details */
        }
      }
    } catch (e) {
      // A failed refresh should not knock a working account offline.
      if (stale()) return
      if (prev?.state === 'ready') this.setStatus({ ...prev, checkedAt: Date.now() })
      else this.setStatus({ accountId: a.id, state: 'error', error: (e as Error).message, checkedAt: Date.now() })
    }
  }

  // ───────── Grok ─────────

  private askGrok(exe: string, configDir: string | null, ms = 45000): Promise<GrokAccount | null> {
    return this.grok.probe(exe, configDir, grokCheckDir(this.host.dataDir), AbortSignal.timeout(ms))
  }

  private setGrok(accountId: string, said: GrokAccount | null): void {
    if (!said) return this.setStatus({ accountId, state: 'signed-out', checkedAt: Date.now() })
    this.setStatus({ accountId, state: 'ready', email: said.email, plan: said.plan, pays: said.pays, models: said.models, checkedAt: Date.now() })
    if (said.usage) this.setUsage(accountId, said.usage)
  }

  /** A reply found the sign-in run out. */
  grokExpired(id: string): void {
    const accountId = this.baseId(id)
    if (this.get(accountId)?.provider !== 'grok' || this.grokJobs.has(accountId)) return
    this.setStatus({ accountId, state: 'signed-out', checkedAt: Date.now() })
  }

  /** The sign-in the person asked for: the program first, when it is missing, then xAI's own page with a code to confirm. */
  private async grokLogin(a: Account): Promise<void> {
    const accountId = a.id
    const job = { abort: new AbortController(), prev: this.statuses.get(accountId) }
    this.grokJobs.set(accountId, job)
    const stop = job.abort.signal
    const current = (): boolean => !stop.aborted && this.get(accountId) === a && this.grokJobs.get(accountId) === job
    const progress = (state: LoginProgress['state'], more: Partial<LoginProgress> = {}): void => { if (current()) this.progress({ accountId, state, ...more }) }
    progress('starting')
    try {
      const data = this.host.dataDir
      const exe = this.grok.find(data) || await this.grok.download(data, stop, (pct) => progress('starting', { message: 'Downloading Grok Build…', pct }))
      stop.throwIfAborted()
      if (a.configDir) fs.mkdirSync(a.configDir, { recursive: true })
      progress('starting', { message: 'Opening Grok sign-in…' })
      await this.grok.login(exe, a.configDir, grokCheckDir(data), AbortSignal.any([stop, AbortSignal.timeout(10 * 60 * 1000)]), (said) => progress('waiting', said))
      progress('starting', { message: 'Checking Grok sign-in…' })
      const said = await this.askGrok(exe, a.configDir).catch(async (e: Error) => {
        // Too old, or no Grok Build at all: the newest one is put into the app's own folder, where it is found first.
        if (e?.message !== GROK_MISFIT || !current()) throw e
        const fresh = await this.grok.download(data, stop, (pct) => progress('starting', { message: 'Downloading the newest Grok Build…', pct }))
        return this.askGrok(fresh, a.configDir)
      })
      if (!current()) return
      this.grokJobs.delete(accountId)
      this.setGrok(accountId, said)
      this.progress(said ? { accountId, state: 'success' } : { accountId, state: 'failed', message: 'Grok sign-in did not finish. Please try again.' })
    } catch (e) {
      if (!current()) return
      this.grokJobs.delete(accountId)
      // Never relay raw sign-in or protocol data to the window.
      const message = e instanceof Error && e.constructor === Error && /^(?:Could not download Grok|The download |xAI did |Install Grok |Grok |Free some )/.test(e.message)
        ? e.message : 'Could not connect to Grok. Check your connection and try again.'
      this.setStatus(job.prev?.state === 'ready' ? { ...job.prev, checkedAt: Date.now() } : { accountId, state: 'signed-out', checkedAt: Date.now() })
      this.progress({ accountId, state: 'failed', message })
    }
  }

  /** Re-reads how much allowance a ChatGPT account has left. Claude accounts report theirs as they work. */
  async refreshUsage(id: string): Promise<void> {
    const a = this.get(id)
    if (!a || this.host.demo) return
    if (a.provider === 'grok') {
      // What is spent comes out of the account, also when an agent started in a chat spent it.
      const own = this.accounts.find((x) => x.id === this.baseId(id))
      const exe = this.grok.find(this.host.dataDir)
      if (!own || !exe || this.grokJobs.has(own.id)) return
      const said = await this.askGrok(exe, own.configDir).catch(() => null)
      if (said?.usage && this.get(own.id) === own) this.setUsage(own.id, said.usage)
      return
    }
    if (a.provider !== 'chatgpt') return
    const exe = this.chatgpt.find()
    if (!exe) return
    try {
      const probe = await this.chatgpt.probe(exe, a.configDir, 'usage')
      if (probe.usage) this.setUsage(id, probe.usage)
    } catch {
      /* try again after the next turn */
    }
  }

  /** The Gemini allowance, asked because somebody is looking at it. What can be read as numbers also goes where every
   * other account's allowance is shown. Google's text stays in memory: it may name the signed-in person. */
  geminiAllowance(id: string, again = false): Promise<GeminiAllowance> {
    const accountId = this.baseId(id)
    const a = this.get(accountId)
    if (!a || a.provider !== 'gemini') return Promise.reject(new Error('No Gemini account.'))
    const kept = this.googleSaid
    if (kept?.id === accountId && Date.now() - kept.at < (again ? 5_000 : 60_000)) return kept.answer
    const answer = this.askGoogle(accountId).catch((): GeminiAllowance => ({ state: 'failed', at: Date.now() }))
    const said = { id: accountId, at: Date.now(), answer }
    this.googleSaid = said
    // No answer is not kept: after signing in, the next look asks.
    void answer.then((a) => { if ((a.state === 'signed-out' || a.state === 'failed') && this.googleSaid === said) this.googleSaid = undefined })
    return answer
  }

  private async askGoogle(accountId: string): Promise<GeminiAllowance> {
    const signedIn = this.statuses.get(accountId)?.state === 'ready'
    if (!signedIn || this.googleJob) return { state: signedIn ? 'failed' : 'signed-out', at: Date.now() }
    let said: GeminiAnswer
    if (this.host.demo) said = { state: 'answered', text: DEMO_GEMINI_USAGE }
    else {
      const exe = this.google.find(this.host.dataDir)
      if (!exe) this.dropUsage(accountId)
      if (!exe || !this.google.usage) return { state: exe ? 'not-offered' : 'signed-out', at: Date.now() }
      said = await this.google.usage(exe, geminiCheckDir(this.host.dataDir), AbortSignal.timeout(30_000))
    }
    if (said.state !== 'answered') {
      // Signed out elsewhere, too: an old figure must not stand in the sidebar as if it were today's.
      if (said.state === 'not-offered' || said.state === 'signed-out') this.setGoogleUsage(accountId, {})
      return { state: said.state, at: Date.now() }
    }
    const read = readGeminiUsage(said.text)
    const known = !!(read.session || read.weekly)
    // Signed out, or another account, while Google was answering.
    if (this.statuses.get(accountId)?.state === 'ready') this.setGoogleUsage(accountId, read)
    return { state: known ? 'read' : said.text ? 'words' : 'not-offered', ...read, text: said.text.slice(0, 6000) || undefined, at: Date.now() }
  }

  private progress(p: LoginProgress): void {
    this.host.emit({ type: 'login', progress: p })
  }

  googleExpired(id: string): void {
    const accountId = this.baseId(id)
    if (this.get(accountId)?.provider !== 'gemini' || this.googleJob?.action === 'login') return
    this.googleJob?.abort.abort()
    this.googleJob = undefined
    this.setStatus({ accountId, state: 'signed-out', checkedAt: Date.now() })
    this.forgetGoogleUsage(accountId)
    this.host.googleDisconnected?.(accountId)
  }

  /**
   * Each answer replaces the one before: a limit Google no longer names is not known any more. For the rest of the app only
   * a limit with its refill time counts, because nothing else would ever say that the number is old.
   */
  private setGoogleUsage(accountId: string, read: GeminiWindows): void {
    const lasting = (w: UsageWindow | undefined): UsageWindow | undefined => (w?.resetsAt ? w : undefined)
    const now = { session: lasting(read.session), weekly: lasting(read.weekly) }
    if (!now.session && !now.weekly) return this.dropUsage(accountId)
    this.usage.delete(accountId)
    this.setUsage(accountId, now)
  }

  /** The next sign-in can be somebody else's: what Google said about this one goes with it. */
  private forgetGoogleUsage(accountId: string): void {
    this.googleSaid = undefined
    this.dropUsage(accountId)
  }

  private dropUsage(accountId: string): void {
    if (!this.usage.delete(accountId)) return
    this.host.emit({ type: 'account-usage', usage: { accountId, updatedAt: Date.now() } })
    writeJson(this.usageFile, [...this.usage.values()])
  }

  /** A cancelled sign-in or a late probe must never turn a removed account back on. */
  private googleAction(a: Account, action: 'check' | 'login' | 'logout'): Promise<void> {
    const running = this.googleJob
    if (running?.account === a && running.action === 'logout' && action === 'login') {
      // A sign-in asked for while the sign-out is still running is not dropped: it starts
      // as soon as the sign-out is over, unless it is cancelled or the account goes first.
      this.progress({ accountId: a.id, state: 'starting', message: 'Finishing sign-out first…' })
      if (this.googleQueued?.account === a) return this.googleQueued.done
      const queued = { account: a, done: Promise.resolve() }
      this.googleQueued = queued
      queued.done = running.done.catch(() => {}).then(() => {
        if (this.googleQueued !== queued) return
        this.googleQueued = undefined
        if (this.get(a.id) === a) return this.googleAction(a, 'login')
      })
      return queued.done
    }
    if (running?.account === a && (running.action === 'logout' || (action === 'check' ? running.action === 'login' || running.model === a.model : action === running.action))) return running.done
    running?.abort.abort()
    const abort = new AbortController()
    // What the account was before this began, so a cancelled sign-in can put it back.
    const job = { account: a, action, model: a.model, abort, done: Promise.resolve(), prev: this.statuses.get(a.id) }
    this.googleJob = job
    job.done = this.runGoogle(a, action, abort.signal).finally(() => {
      if (this.googleJob === job) this.googleJob = undefined
    })
    return job.done
  }

  private async runGoogle(a: Account, action: 'check' | 'login' | 'logout', stop: AbortSignal): Promise<void> {
    const accountId = a.id
    const prev = this.statuses.get(accountId)
    const login = action === 'login'
    const current = (): boolean => !stop.aborted && this.get(accountId) === a
    const progress = (state: LoginProgress['state'], message?: string, pct?: number): void => {
      if (login && current()) this.progress({ accountId, state, message, pct })
    }
    const signedOut = (): void => {
      if (!current()) return
      this.setStatus({ accountId, state: 'signed-out', checkedAt: Date.now() })
      this.forgetGoogleUsage(accountId)
      if (prev?.state !== 'signed-out' || action === 'logout') this.host.googleDisconnected?.(accountId)
    }
    if (!prev || login || action === 'logout') this.setStatus({ accountId, state: 'checking', checkedAt: Date.now() })
    progress('starting', 'Checking Google sign-in…')
    try {
      let models: ModelOption[] | null = null
      if (this.host.demo) {
        if (login) {
          progress('waiting', 'Simulating Google sign-in. No browser will open.')
          await new Promise<void>(resolve => {
            const timer = setTimeout(resolve, 1400)
            stop.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
          })
        }
        if (login || (action === 'check' && prev?.state === 'ready')) models = [
          { value: 'gemini-pro-demo', label: 'Gemini Pro (demo)', efforts: ['low', 'medium', 'high'], isDefault: true },
          { value: 'gemini-flash-demo', label: 'Gemini Flash (demo)', efforts: ['low', 'high'] },
        ]
      } else {
        const data = this.host.dataDir
        let exe = this.google.find(data)
        const hadCopy = exe === path.join(geminiDir(data), 'agy.exe')
        const install = () => this.google.download(data, stop, pct => progress('starting', 'Downloading Google Antigravity CLI…', pct))
        if (!exe && login) exe = await install()
        stop.throwIfAborted()
        if (!exe && (action === 'logout' || login)) throw new Error('Install Google Antigravity CLI before trying again.')
        if (exe) {
          const cwd = geminiCheckDir(data)
          if (action === 'logout') await this.google.account(exe, cwd, 'logout', stop)
          else {
            const probe = (file: string) => {
              stop.throwIfAborted()
              progress('starting', 'Checking Google sign-in…')
              const signal = AbortSignal.any([stop, AbortSignal.timeout(login ? 300000 : 35000)])
              return this.google.probe(file, cwd, signal, login ? () => progress('waiting') : undefined, a.model)
            }
            try {
              models = await probe(exe)
            } catch (e) {
              // Only a deliberate login can repair our own incompatible binary.
              // Never replace a system install or redownload on an OAuth refusal.
              if (!login || !hadCopy || !current() || !(e instanceof Error) || !/Update Google Antigravity CLI/.test(e.message)) throw e
              models = await probe(await install())
            }
          }
        }
      }
      if (!current()) return
      if (!models) {
        signedOut()
        progress('failed', 'Google sign-in did not finish. Please try again.')
        return
      }
      this.setStatus({ accountId, state: 'ready', models, checkedAt: Date.now() })
      progress('success')
    } catch (e) {
      if (!current()) return
      // Never relay raw OAuth or JSON-RPC error data to the renderer.
      const text = e instanceof Error && e.constructor === Error && /^(?:Could not |Update Google |The download |Google |Install Google |Antigravity CLI |Free some |That Gemini )/.test(e.message)
        ? e.message : 'Could not connect to Gemini. Check Google Antigravity CLI and finish signing in with the Google account on your plan.'
      if (action === 'logout') {
        if (prev) this.setStatus(prev)
        else signedOut()
        throw new Error(text)
      }
      this.setStatus({ accountId, state: 'error', error: text, checkedAt: Date.now() })
      progress('failed', text)
    }
  }

  /** Runs the provider's own sign-in. It opens the browser and finishes by itself. */
  login(id: string): void {
    const a = this.get(id)
    if (!a) throw new Error('No such account')
    if (a.provider === 'gemini') {
      if (a.spawned) throw new Error('Sign in on the Gemini account.')
      void this.googleAction(a, 'login')
      return
    }
    this.cancelLogin(id)
    this.turn(id)
    if (this.host.demo) {
      this.progress({ accountId: id, state: 'waiting', url: 'https://example.com/sign-in' })
      const was = this.statuses.get(id)
      const email = was?.email || DEMO_FOUND.find((c) => c.provider === a.provider && c.configDir === a.configDir)?.email || 'new@example.com'
      this.demoLogins.set(id, setTimeout(() => {
        this.demoLogins.delete(id)
        this.setStatus({ accountId: id, state: 'ready', email, plan: was?.plan || demoPlan(a.provider), models: demoModels(a.provider), endsAt: a.provider === 'claude' ? Date.now() + 90 * 86400e3 : undefined, checkedAt: Date.now() })
        this.progress({ accountId: id, state: 'success' })
      }, 6000))
      return
    }
    if (a.provider === 'grok') {
      if (a.spawned) throw new Error('Sign in on the Grok account.')
      void this.grokLogin(a)
      return
    }
    const isClaude = a.provider === 'claude'
    const exe = isClaude ? findClaude(this.host.claudePath()) : this.chatgpt.find()
    if (!exe) {
      this.progress({ accountId: id, state: 'failed', message: isClaude ? 'Claude Code is not installed.' : 'The ChatGPT runtime is missing.' })
      return
    }
    if (a.configDir) fs.mkdirSync(a.configDir, { recursive: true })
    this.progress({ accountId: id, state: 'starting' })
    if (!isClaude) return void this.chatgptLogin(a, exe)
    const before = this.kept[id]?.email || this.statuses.get(id)?.email
    const had = this.statuses.get(id)
    const child = spawn(exe, ['auth', 'login'], {
      env: claudeEnv(a.configDir, true),
      windowsHide: true,
    })
    this.logins.set(id, child)
    let url: string | undefined
    let tail = ''
    const onData = (d: Buffer): void => {
      const text = d.toString()
      tail = (tail + text).slice(-600)
      const m = /(https?:\/\/[^\s"']+)/.exec(text)
      if (m && !url) url = m[1]
      this.progress({ accountId: id, state: 'waiting', url })
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('error', (e) => {
      this.logins.delete(id)
      this.progress({ accountId: id, state: 'failed', message: e.message })
    })
    child.on('exit', (code) => {
      if (this.logins.get(id) !== child) return
      this.logins.delete(id)
      // A finished sign-in is a new one, whatever was refused before it. A check that began earlier saw the old one.
      if (code === 0 && this.kept[id]) this.keep(id, { ...this.kept[id], refused: undefined, doubt: undefined })
      void Promise.resolve(this.probing.get(id)).then(() => this.refresh(id)).then(() => {
        const now = this.statuses.get(id)
        // An account that was signed in before is still signed in when its renewal fails: that is no success.
        const ok = now?.state === 'ready' && (code === 0 || had?.state !== 'ready' || had.endsAt !== now.endsAt)
        this.progress(
          ok
            ? { accountId: id, state: 'success', ...(before && now.email && !sameEmail(before, now.email) ? { other: { was: before, now: now.email } } : {}) }
            : { accountId: id, state: 'failed', message: now?.state === 'ready' ? 'The sign-in was not renewed. The one you have still works.' : code === 0 ? 'Sign-in did not complete.' : lastLine(tail) || 'Sign-in was not completed.' },
        )
      })
    })
  }

  /** Some sign-ins hand back a code to paste instead of redirecting. */
  submitLoginCode(id: string, code: string): void {
    this.logins.get(id)?.stdin?.write(code.trim() + '\n')
  }

  cancelLogin(id: string): void {
    if (this.googleQueued?.account.id === id) {
      // A sign-in still waiting for the sign-out to end: it never starts.
      this.googleQueued = undefined
      this.progress({ accountId: id, state: 'cancelled' })
      return
    }
    if (this.googleJob?.account.id === id && this.googleJob.action === 'login') {
      const { account, prev } = this.googleJob
      this.googleJob.abort.abort()
      this.googleJob = undefined
      // Cancelling a second sign-in does not sign anyone out. An account that was ready
      // is shown as it was, then looked at again without a browser to be sure.
      const wasReady = prev?.state === 'ready'
      this.setStatus(wasReady ? { ...prev, checkedAt: Date.now() } : { accountId: id, state: 'signed-out', checkedAt: Date.now() })
      this.progress({ accountId: id, state: 'cancelled' })
      if (wasReady && this.get(id) === account) void this.googleAction(account, 'check')
      return
    }
    const chatgpt = this.chatgptJobs.get(id)
    if (chatgpt) {
      this.chatgptJobs.delete(id)
      chatgpt.abort()
      this.progress({ accountId: id, state: 'cancelled' })
      return
    }
    const grok = this.grokJobs.get(id)
    if (grok) {
      this.grokJobs.delete(id)
      grok.abort.abort()
      // Cancelling a second sign-in signs nobody out.
      this.setStatus(grok.prev?.state === 'ready' ? { ...grok.prev, checkedAt: Date.now() } : { accountId: id, state: 'signed-out', checkedAt: Date.now() })
      this.progress({ accountId: id, state: 'cancelled' })
      return
    }
    if (this.demoLogins.has(id)) {
      clearTimeout(this.demoLogins.get(id))
      this.demoLogins.delete(id)
      this.progress({ accountId: id, state: 'cancelled' })
      return
    }
    const child = this.logins.get(id)
    if (!child) return
    this.logins.delete(id)
    child.kill()
    this.progress({ accountId: id, state: 'cancelled' })
  }

  async logout(id: string): Promise<void> {
    const a = this.get(id)
    if (!a) return
    if (a.provider === 'gemini') {
      if (a.spawned) throw new Error('Sign out on the Gemini account.')
      this.cancelLogin(id)
      return this.googleAction(a, 'logout')
    }
    // The demo never runs a sign-out command. Its "Main" has no folder of its own, so the command
    // would sign out this computer's real Claude.
    if (this.host.demo) {
      this.cancelLogin(id)
      this.usage.delete(id)
      this.setStatus({ accountId: id, state: 'signed-out', checkedAt: Date.now() })
      return
    }
    if (a.provider === 'grok') {
      if (a.spawned) throw new Error('Sign out on the Grok account.')
      this.cancelLogin(id)
      const exe = this.grok.find(this.host.dataDir)
      // Without the program nobody is signed out while the sign-in still lies in the folder.
      if (!exe && a.configDir && exists(path.join(a.configDir, 'auth.json'))) throw new Error(GROK_SIGN_OUT_FAILED)
      if (exe) await this.grok.logout(exe, a.configDir, grokCheckDir(this.host.dataDir))
      this.dropUsage(id)
      this.setStatus({ accountId: id, state: 'signed-out', checkedAt: Date.now() })
      return
    }
    const isClaude = a.provider === 'claude'
    // First, because this alone can fail: then nothing has changed.
    this.leaving.add(id)
    this.turn(id)
    try {
      this.dropYear(id)
    } catch (e) {
      this.leaving.delete(id)
      throw e
    }
    const exe = isClaude ? findClaude(this.host.claudePath()) : this.chatgpt.find()
    if (!exe) {
      this.leaving.delete(id)
      if (isClaude) await this.refresh(id)
      return
    }
    // The person ends it themselves: nothing ran out, so nothing is said about it.
    this.keep(id, null)
    await new Promise<void>((resolve) => {
      execFile(exe, isClaude ? ['auth', 'logout'] : ['logout'], { env: isClaude ? claudeEnv(a.configDir, true) : codexEnv(a.configDir), windowsHide: true, timeout: 20000 }, () => resolve())
    })
    this.usage.delete(id)
    await Promise.resolve(this.probing.get(id)).then(() => this.refresh(id)).finally(() => this.leaving.delete(id))
  }

  dispose(): void {
    this.disposed = true
    this.unwatchClaude?.()
    this.googleJob?.abort.abort()
    this.googleJob = undefined
    this.googleQueued = undefined
    for (const job of this.grokJobs.values()) job.abort.abort()
    this.grokJobs.clear()
    for (const job of this.chatgptJobs.values()) job.abort()
    this.chatgptJobs.clear()
    for (const c of this.logins.values()) c.kill()
    for (const t of this.demoLogins.values()) clearTimeout(t)
    this.demoLogins.clear()
    this.logins.clear()
  }
}

function prettyName(suffix: string): string {
  const m = /^account[-_]?(\d+)$/i.exec(suffix)
  if (m) return `Claude ${m[1]}`
  return suffix.replace(/[-_.]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

const sameEmail = (a: string | undefined, b: string | undefined): boolean => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()

function lastLine(s: string): string {
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return lines[lines.length - 1] || ''
}
