import fs from 'node:fs'
import { BUILT_INS, builtIn, CATALOG, COLAB, secretKeys, teamServed, type BuiltIn } from '@shared/connectors'
import { ColabBridge, COLAB_TOOLS, OPEN_TOOL } from './colab'
import { googleClient, googleGrant, GoogleGrantExpired } from './google-youtube'
import { timeLeft } from './connector-auth'
import { youtubeTools, testYoutube } from './youtube70'
import { testGeminiReview, type GeminiAccess } from './gemini-review'
import { vercelTools, testVercel } from './vercel70'
import type { TeamTool } from './providers/types'
import { mcpClient } from './lazy'
import os from 'node:os'
import path from 'node:path'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { LOOKS_SECRET, appOnly, toSlug, type Connector, type ConnectorInput, type ConnectorSpec, type ConnectorTest, type ConnectorView, type FoundConnector } from '@shared/connectors'
import type { Account } from '@shared/types'
import { readJson, uid, writeJson } from './util'
import { NeedsSignIn, renew, signIn as oauthSignIn, cancelSignIn, type OAuthState } from './connector-auth'
import { SOCIAL_ENDPOINTS, socialService, type SocialAccess, type SocialService } from '@shared/connectors'
import { SOCIAL_DEADLINE } from '@shared/social'
import { demoSocialClient } from './social-demo'
import { NotSent } from './safe/outbox'

// The connectors the team uses: kept in Ensemble's data folder with their secrets encrypted,
// handed to every agent when it starts, and tested on request. Connectors already set up in
// Claude Code, Codex or the Claude desktop app can be brought in from their own settings.

export interface Sealer {
  seal(plain: string): string
  open(sealed: string): string
}

/** Kept as-is where no encryption is available (terminal tests). Marked so a real seal is never mistaken for it. */
const PLAIN: Sealer = { seal: (s) => `plain:${s}`, open: (s) => (s.startsWith('plain:') ? s.slice(6) : s) }

/** Windows starts npx and friends through cmd, the way Claude Code itself expects. */
/** What a service says when it wants a sign-in before anything else. */
const WANTS_SIGN_IN = /\b401\b|unauthori[sz]ed|authori[sz]ation required|invalid_token|missing.{0,20}token|-32001/i

const SHIMS = new Set(['npx', 'npm', 'pnpm', 'pnpx', 'yarn', 'bunx', 'uvx', 'uv'])
/** Windows' own cmd starts these, and its "not found" goes to a stream nobody reads: the test looks for the program itself. */
export function onPath(cmd: string, env = process.env): boolean {
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  const ends = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']
  return dirs.some((d) => ends.some((x) => fs.existsSync(path.join(d, cmd + x))))
}
function launch(spec: ConnectorSpec): { command: string; args: string[] } {
  const cmd = spec.command || ''
  const args = spec.args || []
  if (process.platform === 'win32' && SHIMS.has(cmd.toLowerCase())) return { command: 'cmd', args: ['/c', cmd, ...args] }
  return { command: cmd, args }
}

/** What a test needs of an MCP client: list a page of tools, and close. Replaceable in checks. */
export interface ToolLister {
  listTools(params?: { cursor?: string }): Promise<{ tools: RemoteTool[]; nextCursor?: string }>
  callTool?(name: string, params: Record<string, unknown>, signal?: AbortSignal, timeout?: number): Promise<unknown>
  close(): Promise<void>
}
export interface RemoteTool {
  name: string
  description?: string
  inputSchema?: unknown
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }
}
export interface SocialLink {
  id: string
  slug: string
  name: string
  service: SocialService
  access: SocialAccess
  revision: number
  ready: boolean
  demo: boolean
}
/** `wait` is how long the first answer may take: a program that is downloaded first needs more than the usual minute. */
export type ConnectFn = (spec: ConnectorSpec, headers: Record<string, string>, wait?: number) => Promise<ToolLister>

/** A connector's tools are read a page at a time, up to these bounds, so a misbehaving server cannot hold a test forever. */
export const TOOL_PAGES = 50
export const TOOL_LIMIT = 2000

/** The real connection: an MCP client over the connector's transport. */
const realConnect: ConnectFn = async (s, headers, wait) => {
  const { Client, getDefaultEnvironment, StdioClientTransport, StreamableHTTPClientTransport, SSEClientTransport } = await mcpClient()
  const client = new Client({ name: 'ensemble', version: '1.0.0' })
  const transport =
    s.kind === 'stdio'
      ? new StdioClientTransport({ ...launch(s), env: { ...getDefaultEnvironment(), ...process.env, ...(s.env || {}) } as Record<string, string>, stderr: 'ignore' })
      : s.kind === 'sse'
        ? new SSEClientTransport(new URL(s.url || ''), { requestInit: { headers } })
        : new StreamableHTTPClientTransport(new URL(s.url || ''), { requestInit: { headers } })
  try {
    await client.connect(transport, wait ? { timeout: wait } : undefined)
  } catch (e) {
    await client.close().catch(() => undefined)
    throw e
  }
  return {
    listTools: (params) => client.listTools(params),
    callTool: (name, args, signal, timeout = 45000) => client.callTool({ name, arguments: args }, undefined, { signal, timeout }),
    close: () => client.close(),
  }
}

/** Every tool name, page after page, within the bounds; a cursor seen twice ends it. */
export async function allTools(lister: ToolLister, pages = TOOL_PAGES, limit = TOOL_LIMIT): Promise<{ tools: string[]; more: boolean }> {
  const names: string[] = []
  const unique = new Set<string>()
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < pages; page++) {
    const r = await lister.listTools(cursor ? { cursor } : undefined)
    for (const tool of r.tools || []) {
      if (!tool?.name || typeof tool.name !== 'string' || unique.has(tool.name)) continue
      if (names.length >= limit) return { tools: names, more: true }
      unique.add(tool.name)
      names.push(tool.name)
    }
    cursor = r.nextCursor || undefined
    if (!cursor) return { tools: names, more: false }
    if (names.length >= limit) return { tools: names, more: true }
    if (seen.has(cursor)) return { tools: names, more: true }
    seen.add(cursor)
  }
  return { tools: names, more: !!cursor }
}

/**
 * An error as the window may show it: the connector's own secret values, bearer tokens, the query
 * part of addresses (where keys often travel) and long key-shaped strings taken out, then clipped.
 */
export function safeError(msg: string, secrets: string[] = []): string {
  let out = String(msg || 'It failed without saying why.')
  for (const v of secrets) if (v && v.length >= 4) out = out.split(v).join('[hidden]')
  out = out
    .replace(/\b(bearer|basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [hidden]')
    .replace(/(https?:\/\/[^\s?#"']+)\?[^\s"']*/gi, '$1?[hidden]')
    .replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, '[hidden]')
  return out.length > 300 ? `${out.slice(0, 299)}…` : out
}

const COLAB_SPEC = CATALOG.find((e) => e.id === COLAB)!.spec

export class ConnectorStore {
  private file: string
  private list: Connector[]
  /** Opens a sign-in page in the person's browser. */
  opener: (url: string) => void = () => undefined
  /** How a test connects. Replaced in checks with a fake. */
  connect: ConnectFn = realConnect
  /** How a sign-in is renewed. Replaced in checks with a fake. */
  renewer: typeof renew = renew
  /** How long a test may take, all pages included. */
  testMs = 90_000
  /** The same for Google Colab, whose program and its Python are downloaded the first time. */
  colabMs = 240_000
  /** The one Colab notebook the whole team works in. */
  readonly colab = new ColabBridge(async () => {
    if (!this.colabEntry()) throw new Error('Google Colab is switched off in Settings › Connected apps.')
    const c = await this.connect(COLAB_SPEC, {}, this.colabMs)
    return {
      tools: async () => (await c.listTools()).tools,
      call: (name, args, o) => c.callTool!(name, args, o.signal, o.timeout),
      close: () => c.close(),
    }
  })
  /**
   * Each connector's revision: it moves on whenever the connection may have changed (an edit, a
   * removal, a sign-out, a new sign-in). Tests, calls and sign-ins bind to this revision.
   * Token rotation binds separately to the exact sealed credentials and endpoint.
   */
  private revs = new Map<string, number>()
  private mediaGrants = new Map<string, AbortController>()
  /** Tests under way, by connector and revision: a second request for the same one shares it. */
  private running = new Map<string, Promise<ConnectorTest>>()
  private renewing = new Map<string, { sealed: string; task: Promise<boolean> }>()
  private demoSocial = new Set<string>()

  constructor(
    dataDir: string,
    private sealer: Sealer = PLAIN,
    private demo = false,
  ) {
    this.file = path.join(dataDir, 'connectors.json')
    this.list = readJson<Connector[]>(this.file, [])
  }

  private persist(): void {
    writeJson(this.file, this.list)
  }

  private rev(id: string): number {
    return this.revs.get(id) || 0
  }
  private bump(id: string): void {
    this.revs.set(id, this.rev(id) + 1)
    // Known after a restart too: what waits in the tray was held for the connection as it was then.
    const c = this.list.find((x) => x.id === id)
    if (c) { c.stamp = uid('v'); this.persist() }
    this.mediaGrants.get(id)?.abort()
    this.mediaGrants.delete(id)
  }
  private colabEntry(): Connector | undefined {
    return this.list.find((c) => c.catalogId === COLAB && c.enabled)
  }
  /** Whether this account's agents may use the notebook. */
  colabFor(accountId: string): boolean {
    return !this.demo && this.list.some((c) => c.catalogId === COLAB && c.enabled && !!c.test?.ok && (c.accounts === 'all' || c.accounts.includes(accountId)))
  }
  /** Still the same connector, unchanged since `rev`. */
  private current(id: string, rev: number): Connector | undefined {
    return this.rev(id) === rev ? this.list.find((x) => x.id === id) : undefined
  }

  all(): Connector[] {
    return this.list
  }

  private oauthOf(c: Connector): OAuthState {
    if (!c.oauth) return {}
    try {
      return JSON.parse(this.sealer.open(c.oauth)) as OAuthState
    } catch {
      return {}
    }
  }

  private saveOauth(id: string, st: OAuthState, rev?: number): void {
    // A sign-in or a renewal that finishes after the connector changed (another address, removed,
    // signed out) belongs to the old connection: it is dropped, not saved over the new one.
    const c = rev === undefined ? this.list.find((x) => x.id === id) : this.current(id, rev)
    if (!c) return
    c.oauth = this.sealer.seal(JSON.stringify(st))
    this.persist()
  }

  /** The issuer can invalidate the previous refresh token as soon as it answers.
   * Even a cancelled call must retain that rotation if the grant still belongs
   * to this connection. Concurrent tests, scheduled renewals and calls share it. */
  private refresh(c: Connector, state: OAuthState): Promise<boolean> {
    const sealed = c.oauth
    const url = c.spec.url
    if (!sealed || !url || !state.tokens) return Promise.resolve(false)
    const previous = this.renewing.get(c.id)
    if (previous?.sealed === sealed) return previous.task
    const rotate = async (): Promise<boolean> => {
      let updated: OAuthState | undefined
      try {
        const margin = socialService(c.spec) ? SOCIAL_DEADLINE + 60_000 : 15 * 60_000
        let ok = false
        if (c.catalogId === 'youtube') {
          if (timeLeft(state) > margin) return false
          if (!state.tokens?.refresh_token) throw new NeedsSignIn()
          const client = googleClient(this.open(c).env?.YOUTUBE_CLIENT_SECRET)
          updated = await googleGrant(client, { grant_type: 'refresh_token', refresh_token: state.tokens.refresh_token })
          ok = true
        } else ok = await this.renewer(url, state, next => { updated = next }, margin)
        const live = this.list.find(x => x.id === c.id)
        if (!ok || !updated?.tokens?.access_token || !live || live.oauth !== sealed || live.spec.url !== url) return false
        this.saveOauth(c.id, updated)
        return live.oauth !== sealed
      } catch (error) {
        if (error instanceof GoogleGrantExpired) throw new NeedsSignIn()
        throw error
      } finally {
        if (this.renewing.get(c.id)?.sealed === sealed) this.renewing.delete(c.id)
      }
    }
    const task = rotate()
    this.renewing.set(c.id, { sealed, task })
    return task
  }

  /** The headers an online connector is called with, a sign-in's token included. */
  private bearer(c: Connector, s: ConnectorSpec): Record<string, string> | undefined {
    if (s.kind === 'stdio') return s.headers
    const token = this.oauthOf(c).tokens?.access_token
    if (!token || Object.keys(s.headers || {}).some((k) => k.toLowerCase() === 'authorization')) return s.headers
    return { ...(s.headers || {}), Authorization: `Bearer ${token}` }
  }

  private signedIn(c: Connector): boolean {
    if (socialService(c.spec)) {
      if (this.demo) return this.demoSocial.has(c.id)
      if (Object.entries(c.spec.headers || {}).some(([key, value]) => /^authorization$/i.test(key) && !!value)) return true
    }
    return !!this.oauthOf(c).tokens?.access_token
  }

  private clearSocialHeader(c: Connector): void {
    if (!socialService(c.spec) || !c.spec.headers) return
    for (const k of Object.keys(c.spec.headers)) if (/^authorization$/i.test(k)) delete c.spec.headers[k]
    c.secrets = c.secrets.filter(k => !/^authorization$/i.test(k))
  }

  /** What the window may see: secret values left out. */
  views(): ConnectorView[] {
    return this.list.map((c) => {
      const saved: Record<string, boolean> = {}
      const hide = (m?: Record<string, string>): Record<string, string> | undefined => {
        if (!m) return undefined
        const out: Record<string, string> = {}
        for (const [k, v] of Object.entries(m)) {
          if (c.secrets.includes(k)) {
            saved[k] = !!v
            out[k] = ''
          } else out[k] = v
        }
        return out
      }
      const { oauth, ...rest } = c
      return { ...rest, spec: { ...c.spec, env: hide(c.spec.env), headers: hide(c.spec.headers) }, saved, signedIn: this.signedIn(c) }
    })
  }

  /** The spec with its secrets readable, for running it. */
  private open(c: Connector): ConnectorSpec {
    const show = (m?: Record<string, string>): Record<string, string> | undefined => {
      if (!m) return undefined
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(m)) {
        try {
          out[k] = c.secrets.includes(k) && v ? this.sealer.open(v) : v
        } catch {
          out[k] = ''
        }
      }
      return out
    }
    return { ...c.spec, env: show(c.spec.env), headers: show(c.spec.headers) }
  }

  put(input: ConnectorInput): Connector {
    const had = input.id ? this.list.find((c) => c.id === input.id) : undefined
    const id = input.catalogId ?? had?.catalogId
    // A saved key cannot be transplanted into a custom endpoint or process.
    if (had && (builtIn(had.catalogId) || builtIn(id)) && id !== had.catalogId) throw new Error('Create a new connection to change service.')
    if (builtIn(id)) {
      const template = CATALOG.find(entry => entry.id === id)!
      if (input.spec.kind !== 'http' || input.spec.url !== BUILT_INS[id] || Object.keys(input.spec.headers ?? {}).length ||
          Object.keys(input.spec.env ?? {}).some(k => !Object.hasOwn(template.spec.env!, k))) {
        throw new Error('Use the built-in setup for this service.')
      }
      input = { ...input, secrets: secretKeys(template), source: 'catalog' }
    }
    // Which program runs is Ensemble's choice, with each version the one it was tried with.
    if (id === COLAB) input = { ...input, spec: COLAB_SPEC, secrets: [], source: 'catalog' }
    const service = socialService(input.spec)
    const previous = had && socialService(had.spec)
    if ((previous && service !== previous) || (service && (input.spec.kind !== 'http' || input.spec.url?.trim().replace(/\/$/, '') !== SOCIAL_ENDPOINTS[service]))) {
      throw new Error('Use the official address in Social & ads. Add a separate connection to change services.')
    }
    if (input.catalogId && Object.hasOwn(SOCIAL_ENDPOINTS, input.catalogId) && input.catalogId !== service)
      throw new Error('This address does not match the social service.')
    const name = input.name.trim() || had?.name || 'Connector'
    let slug = toSlug(input.slug || had?.slug || name)
    // The team's own tools already go by "team".
    if (slug === 'team') slug = 'team_connector'
    for (let n = 2; this.list.some((c) => c.slug === slug && c.id !== had?.id); n++) slug = `${toSlug(input.slug || name)}_${n}`
    const secrets = [...new Set([...(input.secrets || []).map(k => k.trim()), ...Object.keys({ ...input.spec.env, ...input.spec.headers }).map(k => k.trim()).filter((k) => LOOKS_SECRET.test(k))])]
    // A secret sent back empty keeps what was saved; one with a value is sealed.
    const seal = (m: Record<string, string> | undefined, old: Record<string, string> | undefined): Record<string, string> | undefined => {
      if (!m) return undefined
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(m)) {
        const key = k.trim()
        if (!key) continue
        if (secrets.includes(key)) out[key] = v ? this.sealer.seal(v) : old?.[key] || ''
        else out[key] = v
      }
      return Object.keys(out).length ? out : undefined
    }
    const spec: ConnectorSpec = {
      kind: input.spec.kind,
      command: input.spec.kind === 'stdio' ? input.spec.command?.trim() : undefined,
      args: input.spec.kind === 'stdio' ? (input.spec.args || []).filter((a) => a !== '') : undefined,
      env: seal(input.spec.env, had?.spec.env),
      url: input.spec.kind !== 'stdio' ? input.spec.url?.trim() : undefined,
      headers: input.spec.kind !== 'stdio' ? seal(input.spec.headers, had?.spec.headers) : undefined,
    }
    if (id === 'youtube') {
      const client = googleClient(spec.env?.YOUTUBE_CLIENT_SECRET ? this.sealer.open(spec.env.YOUTUBE_CLIENT_SECRET) : '')
      if (input.spec.env?.YOUTUBE_CLIENT_SECRET) spec.env!.YOUTUBE_CLIENT_SECRET = this.sealer.seal(JSON.stringify({ installed: client }))
    }
    const c: Connector = {
      id: had?.id || uid('k'),
      name,
      slug,
      blurb: input.blurb ?? had?.blurb,
      spec,
      secrets,
      enabled: input.enabled ?? had?.enabled ?? true,
      accounts: input.accounts ?? had?.accounts ?? (service || builtIn(id) ? [] : 'all'),
      ...(service ? { socialAccess: (input.socialAccess ?? (previous ? had?.socialAccess : undefined)) === 'confirm' ? 'confirm' : 'read' } : {}),
      source: input.source,
      catalogId: input.catalogId ?? had?.catalogId,
      // A changed connection has not been tried yet.
      test: had && JSON.stringify(had.spec) === JSON.stringify(spec) ? had.test : undefined,
      // A sign-in belongs to the address it was made for.
      oauth: had && had.spec.url === spec.url && (id !== 'youtube' || had.spec.env?.YOUTUBE_CLIENT_SECRET === spec.env?.YOUTUBE_CLIENT_SECRET) ? had.oauth : undefined,
      createdAt: had?.createdAt || Date.now(),
    }
    this.list = had ? this.list.map((x) => (x.id === c.id ? c : x)) : [...this.list, c]
    // A changed connection or sign-in: whatever was under way for the old one must not land on it.
    if (had && (had.enabled !== c.enabled || JSON.stringify(had.spec) !== JSON.stringify(spec) || had.oauth !== c.oauth || JSON.stringify(had.accounts) !== JSON.stringify(c.accounts)
      || (builtIn(id) && had.slug !== c.slug)
      || (service && (had.socialAccess !== c.socialAccess || had.name !== c.name || had.slug !== c.slug)))) this.bump(c.id)
    this.persist()
    if (!this.colabEntry()) void this.colab.close()
    return c
  }

  remove(id: string): void {
    this.demoSocial.delete(id)
    this.list = this.list.filter((c) => c.id !== id)
    this.bump(id)
    this.persist()
    if (!this.colabEntry()) void this.colab.close()
  }

  setTest(id: string, test: ConnectorTest, rev?: number): void {
    const c = rev === undefined ? this.list.find((x) => x.id === id) : this.current(id, rev)
    if (!c) return
    c.test = test
    if (c.catalogId === 'gemini-review' && !test.ok) {
      this.mediaGrants.get(id)?.abort()
      this.mediaGrants.delete(id)
    }
    this.persist()
  }

  /** Credentials are resolved again for each call. A prior model's tool list is never authority. */
  socialLinks(accountId: string): SocialLink[] {
    const out: SocialLink[] = []
    for (const c of this.list) {
      if (!c.enabled || (c.accounts !== 'all' && !c.accounts.includes(accountId))) continue
      const service = socialService(c.spec)
      if (!service || c.spec.kind !== 'http' || c.spec.url?.replace(/\/$/, '') !== SOCIAL_ENDPOINTS[service]) continue
      const ready = !c.test?.needsSignIn && this.signedIn(c)
      out.push({ id: c.id, name: c.name, slug: c.slug, service, ready, access: c.socialAccess === 'confirm' ? 'confirm' : 'read', revision: this.rev(c.id), demo: this.demo })
    }
    return out
  }

  /** Open a scoped client for discovery or for a single reviewed request. The
   * caller rechecks the run and connection after every asynchronous boundary. */
  async openSocial(accountId: string, link: SocialLink, signal: AbortSignal): Promise<{ client: ToolLister; scrub(s: string): string }> {
    const current = (): Connector => {
      signal.throwIfAborted()
      const c = this.current(link.id, link.revision)
      if (!c || !this.socialLinks(accountId).some(l => l.id === link.id && l.ready && l.access === link.access && l.service === link.service))
        throw new Error('The social connection changed. Check it in Settings › Connected apps.')
      return c
    }
    const c = current()
    if (this.demo) return { client: demoSocialClient(link.service), scrub: s => s }
    const auth = this.oauthOf(c)
    if (auth.tokens) {
      try {
        await this.refresh(c, auth)
      } catch (e) {
        if (e instanceof NeedsSignIn) this.setTest(c.id, { ok: false, needsSignIn: true, tools: [], at: Date.now(), error: 'Sign in again to use this connection.' }, link.revision)
        throw e
      }
    }
    const live = current()
    const spec = this.open(live)
    const headers = this.bearer(live, spec) || {}
    if (!Object.entries(headers).some(([key, val]) => /^authorization$/i.test(key) && !!val.trim())) throw new NeedsSignIn()
    const tokens = this.oauthOf(live).tokens
    const secrets = [tokens?.access_token, tokens?.refresh_token, ...Object.values(headers), ...Object.values(headers).map(s => s.replace(/^Bearer\s+/i, ''))]
    const client = await this.connect(spec, headers)
    try {
      current()
      return { client, scrub(s) {
        for (const key of secrets) if (key && key.length >= 4) s = s.split(key).join('[hidden]')
        return s.replace(/\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [hidden]')
      } }
    } catch (e) {
      void client.close().catch(() => {})
      throw e
    }
  }

  /** The connection behind a name an agent's program uses, when it is one of Ensemble's own and this account has it. */
  link(service: string, accountId: string): { id: string; name: string; rev: string } | null {
    const plain = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]+/g, '_')
    const c = this.list.find((x) => plain(x.slug) === plain(service) && x.enabled && !teamServed(x.catalogId) && !socialService(x.spec) && (x.accounts === 'all' || x.accounts.includes(accountId)))
    return c ? { id: c.id, name: c.name, rev: c.stamp || String(c.createdAt) } : null
  }

  /** The stamp of a social connection, for what waits in the tray. */
  socialStamp(slug: string, accountId: string): { name: string; rev: string } | null {
    const l = this.socialLinks(accountId).find((x) => x.slug === slug)
    const c = l && this.list.find((x) => x.id === l.id)
    return l && c ? { name: l.name, rev: c.stamp || String(c.createdAt) } : null
  }

  /** One call over this connection, for what the person pressed Send on. NotSent: nothing left this computer. */
  async callOnce(service: string, accountId: string, rev: string, tool: string, args: Record<string, unknown>, ms = 90_000): Promise<{ ok: boolean; text: string }> {
    const now = (): Connector => {
      const l = this.link(service, accountId)
      const c = l && l.rev === rev ? this.list.find((x) => x.id === l.id) : undefined
      if (!c) throw new NotSent('The connection changed. Nothing was sent.')
      return c
    }
    const c = now()
    if (this.demo) return { ok: true, text: 'Demo: nothing left this computer.' }
    const auth = this.oauthOf(c)
    let client: ToolLister
    const secrets: string[] = []
    try {
      if (c.spec.kind !== 'stdio' && auth.tokens) await this.refresh(c, auth)
      const live = now()
      const spec = this.open(live)
      const headers = this.bearer(live, spec) || {}
      for (const v of [...Object.values(headers), ...Object.values(spec.env || {})]) secrets.push(v, v.replace(/^Bearer\s+/i, ''))
      client = await this.connect(spec, headers)
    } catch (e) {
      if (e instanceof NotSent) throw e
      throw new NotSent(e instanceof NeedsSignIn ? 'Sign in to this service again in Settings › Connected apps. Nothing was sent.' : `The service could not be reached. Nothing was sent. ${safeError((e as Error)?.message || String(e), secrets)}`)
    }
    try {
      now()
      if (!client.callTool) throw new NotSent('This connection cannot be used here. Nothing was sent.')
      const r = await client.callTool(tool, args, AbortSignal.timeout(ms), ms) as { isError?: boolean; content?: { type?: string; text?: string }[]; structuredContent?: unknown }
      const text = (Array.isArray(r?.content) ? r.content.filter((x) => x?.type === 'text' && typeof x.text === 'string').map((x) => x.text).join('\n') : '') || (r?.structuredContent ? JSON.stringify(r.structuredContent) : '')
      return { ok: r?.isError !== true, text: secrets.reduce((t, v) => (v && v.length >= 4 ? t.split(v).join('[hidden]') : t), text).slice(0, 4000) }
    } finally { void client.close().catch(() => undefined) }
  }

  /** The connectors one account's agents get, by slug, in the shape Claude Code takes. `skip` are names the account already has. */
  forClaude(account: Account, skip: ReadonlySet<string> = new Set()): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {}
    for (const c of this.list) {
      if (teamServed(c.catalogId) || socialService(c.spec)) continue // Social credentials stay in Ensemble and never reach a model CLI.
      if (!c.enabled || skip.has(c.slug) || (c.accounts !== 'all' && !c.accounts.includes(account.id))) continue
      const s = this.open(c)
      if (s.kind === 'stdio') {
        const l = launch(s)
        out[c.slug] = { type: 'stdio', command: l.command, args: l.args, ...(s.env ? { env: s.env } : {}) }
      } else {
        const headers = this.bearer(c, s)
        out[c.slug] = { type: s.kind, url: s.url, ...(headers ? { headers } : {}) }
      }
    }
    return out
  }

  /** The same for a ChatGPT account, in the shape of Codex's settings. */
  forCodex(account: Account, skip: Set<string> = new Set()): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {}
    for (const c of this.list) {
      if (teamServed(c.catalogId) || socialService(c.spec)) continue
      if (!c.enabled || skip.has(c.slug) || (c.accounts !== 'all' && !c.accounts.includes(account.id))) continue
      const s = this.open(c)
      if (s.kind === 'stdio') {
        const l = launch(s)
        out[c.slug] = { command: l.command, args: l.args, ...(s.env ? { env: s.env } : {}), startup_timeout_sec: 60, tool_timeout_sec: 300 }
      } else {
        const headers = this.bearer(c, s)
        out[c.slug] = { url: s.url, ...(headers ? { http_headers: headers } : {}), tool_timeout_sec: 300 }
      }
    }
    return out
  }

  /**
   * Connects, lists every tool (page by page, within bounds), and disconnects. A first run of an npx
   * connector downloads it, so it gets a while. Two requests for the same connector at the same
   * revision share one test; a result is saved only if the connector is still what was tested.
   */
  test(id: string): Promise<ConnectorTest> {
    const key = `${id}#${this.rev(id)}`
    const going = this.running.get(key)
    if (going) return going
    const p = this.runTest(id, this.rev(id)).finally(() => {
      if (this.running.get(key) === p) this.running.delete(key)
    })
    this.running.set(key, p)
    return p
  }

  private builtInTools(c: Connector, service: BuiltIn, get: () => Promise<Record<string,string>>): TeamTool[] {
    // Only a selection in the message box can start a billable media request.
    if (service === 'gemini-review') return []
    return service === 'vercel' ? vercelTools(c.slug, get) : youtubeTools(c.slug, get)
  }

  /** Bind the queued request to one tested connector. Never give the agent a key or a callable service. */
  mediaReviewAccess(id: string, accountId: string): GeminiAccess | undefined {
    if (this.demo) return
    const rev = this.rev(id)
    const allowed = () => {
      const c = this.current(id, rev)
      return c && c.catalogId === 'gemini-review' && c.spec.kind === 'http' &&
        c.spec.url === BUILT_INS['gemini-review'] && c.enabled && c.test?.ok &&
        (c.accounts === 'all' || c.accounts.includes(accountId)) ? c : undefined
    }
    if (!allowed()) return
    const grants = this.mediaGrants.get(id) ?? new AbortController()
    this.mediaGrants.set(id, grants)
    return {
      signal: grants.signal,
      key: () => {
        const c = allowed()
        return c && !grants.signal.aborted ? this.open(c).env?.GEMINI_API_KEY : undefined
      },
    }
  }

  private async credentials(c: Connector, service: BuiltIn): Promise<Record<string,string>> {
    if (c.spec.kind !== 'http' || c.spec.url !== BUILT_INS[service]) throw new Error('Reconnect this service.')
    if (service !== 'youtube') return this.open(c).env ?? {}
    const state = this.oauthOf(c)
    if (!state.tokens?.access_token) throw new NeedsSignIn()
    try {
      await this.refresh(c, state)
    } catch (error) {
      if (error instanceof NeedsSignIn || timeLeft(state) <= 10000) throw error
    }
    const current = this.oauthOf(c)
    if (!current.tokens?.access_token || timeLeft(current) < 10000) throw new NeedsSignIn()
    return { GOOGLE_ACCESS_TOKEN: current.tokens.access_token }
  }

  /** Only Ensemble sees the secret. Recheck access both before a call and after waiting for a refresh. */
  serviceTools(accountId: string): TeamTool[] {
    if (this.demo) return []
    return this.list.flatMap(c => {
      const service = c.catalogId
      if (!builtIn(service)) return []
      const rev = this.rev(c.id)
      const allowed = () => {
        const link = this.current(c.id, rev)
        return link?.enabled && link.test?.ok && (link.accounts === 'all' || link.accounts.includes(accountId))
      }
      if (!allowed()) return []
      return this.builtInTools(c, service, async () => {
        if (!allowed()) throw new Error('The connection changed. Ask the user to check Settings › Connected apps.')
        const credentials = await this.credentials(this.current(c.id, rev)!, service)
        if (!allowed()) throw new Error('Access changed while the connection was refreshing.')
        return credentials
      }).map(tool => ({
        ...tool,
        async run(args: Record<string, unknown>, signal?: AbortSignal) {
          // Access may also change after the HTTP request has left this computer.
          try {
            const result = await tool.run(args, signal)
            if (allowed()) return result
          } catch (error) {
            if (allowed()) throw error
          }
          return { isError: true, text: 'The connection changed. Results withheld. Check Settings › Connected apps.' }
        },
      }))
    })
  }

  private async runTest(id: string, rev: number): Promise<ConnectorTest> {
    const c = this.list.find((x) => x.id === id)
    if (!c) return { ok: false, tools: [], error: 'That connector no longer exists.', at: Date.now() }
    const s = this.open(c)
    const done = (r: ConnectorTest): ConnectorTest => {
      this.setTest(id, r, rev)
      // The connector changed while it was being tried: say so instead of reporting on the old one.
      return this.rev(id) === rev ? r : { ok: false, tools: [], at: Date.now(), error: this.list.some((x) => x.id === id) ? 'The connector changed while it was being tried. Try it again.' : 'That connector no longer exists.' }
    }
    if (builtIn(c.catalogId)) {
      const tools = this.builtInTools(c, c.catalogId, async () => ({})).map(t => t.name)
      try {
        if (this.demo) throw new Error('Connect this service outside the demo team.')
        const credentials = await this.credentials(c, c.catalogId)
        let channel: string | undefined
        if (c.catalogId === 'vercel') await testVercel(credentials)
        else if (c.catalogId === 'gemini-review') await testGeminiReview(credentials.GEMINI_API_KEY)
        else channel = await testYoutube(credentials)
        return done({ ok: true, tools, channel, at: Date.now() })
      } catch (error) {
        const needsSignIn = error instanceof NeedsSignIn
        return done({ ok: false, needsSignIn, tools: [], at: Date.now(), error: needsSignIn ? 'Sign in with Google to read your YouTube channel.' : safeError(error instanceof Error ? error.message : String(error), Object.values(s.env ?? {})) })
      }
    }
    const colab = c.catalogId === COLAB
    if (colab && this.demo) return done({ ok: true, at: Date.now(), tools: [...COLAB_TOOLS] })
    const service = socialService(c.spec)
    if (service && this.demo) {
      if (!this.demoSocial.has(id)) return done({ ok: false, needsSignIn: true, at: Date.now(), tools: [], error: 'Try the simulated sign-in.' })
      const { tools } = await allTools(demoSocialClient(service))
      return done({ ok: true, at: Date.now(), tools })
    }
    if (appOnly(s)) return done({ ok: false, tools: [], at: Date.now(), error: 'This tool is part of the Codex desktop app and only runs inside it. Remove it here; Codex keeps it.' })
    const secrets = Object.entries({ ...s.env, ...s.headers }).filter(([k]) => c.secrets.includes(k)).map(([, v]) => v)
    let lister: ToolLister | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    /** Set once the test is over: a connection that arrives later closes itself at once. */
    let over = false
    let result: ConnectorTest
    const limit = colab ? this.colabMs : this.testMs
    try {
      const work = (async () => {
        const auth = this.oauthOf(c)
        if (s.kind !== 'stdio' && auth.tokens) {
          secrets.push(auth.tokens.access_token, auth.tokens.refresh_token || '')
          try {
            await this.refresh(c, auth)
          } catch (e) {
            if (e instanceof NeedsSignIn) throw e
          }
        }
        // A refresh may have finished after a sign-out, transfer or timeout.
        const now = this.current(id, rev)
        if (!now || over) throw new Error('Connector changed.')
        const headers = this.bearer(now, s) || {}
        const tokens = this.oauthOf(now).tokens
        if (tokens) secrets.push(tokens.access_token, tokens.refresh_token || '')
        const l = await this.connect(colab ? COLAB_SPEC : s, headers, colab ? limit : undefined)
        if (over) {
          await l.close().catch(() => undefined)
          throw new Error('late')
        }
        lister = l
        return allTools(l)
      })()
      const late = new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error(`It did not answer within ${Math.round(limit / 1000)} seconds.`)), limit)
      })
      work.catch(() => undefined)
      const { tools, more } = await Promise.race([work, late])
      // What it offers by itself is only the way to a page; agents get the team's two tools for it.
      if (colab && !tools.includes(OPEN_TOOL)) throw new Error('Google’s Colab program started, but it is not the one Ensemble knows.')
      result = { ok: true, tools: colab ? [...COLAB_TOOLS] : tools, ...(more ? { partial: true } : {}), at: Date.now() }
    } catch (e) {
      if (e instanceof NeedsSignIn) return done({ ok: false, tools: [], at: Date.now(), needsSignIn: true, error: 'The sign-in ran out. Sign in again.' })
      const msg = (e as Error)?.message || String(e)
      const keyed = c.secrets.length > 0 && Object.values({ ...s.env, ...s.headers }).some(Boolean)
      const wantsSignIn = s.kind !== 'stdio' && (!keyed || !!service) && WANTS_SIGN_IN.test(msg)
      result = {
        ok: false,
        tools: [],
        at: Date.now(),
        needsSignIn: wantsSignIn || undefined,
        error: wantsSignIn
          ? this.oauthOf(c).tokens
            ? 'The service turned the sign-in down. Sign in again.'
            : 'Sign in to start using it.'
          : /401|403|unauthori[sz]ed|forbidden/i.test(msg)
            ? 'The service refused the key. Check the token and its permissions.'
            : /ENOENT|not recognized|cannot find/i.test(msg) || (s.kind === 'stdio' && SHIMS.has((s.command || '').toLowerCase()) && !onPath(s.command!))
              ? `${s.command} is not installed on this computer.${s.command === 'uvx' ? ' Install uv from astral.sh/uv.' : s.command === 'npx' ? ' Install Node.js from nodejs.org.' : ''}`
              : safeError(msg, secrets),
      }
    } finally {
      over = true
      if (timer) clearTimeout(timer)
      const l = lister as ToolLister | null
      if (l) void l.close().catch(() => undefined)
    }
    return done(result)
  }

  /** Signs in to an online connector with the service's own page, then tries it. */
  async signIn(id: string): Promise<ConnectorTest> {
    const c = this.list.find((x) => x.id === id)
    if (!c || c.spec.kind === 'stdio') throw new Error('Only online connectors have a sign-in.')
    if (builtIn(c.catalogId) && (c.catalogId !== 'youtube' || this.demo)) throw new Error('Use the connector setup outside the demo.')
    // A new sign-in is a new connection: tests of the old one are left to finish unsaved.
    this.bump(id)
    if (this.demo && socialService(c.spec)) {
      this.demoSocial.add(id)
      return this.test(id)
    }
    const rev = this.rev(id)
    await oauthSignIn(c.spec.url || '', this.oauthOf(c), (st) => {
      const now = this.current(id, rev)
      if (!now) return
      // On successful browser sign-in, discard a previous imported bearer.
      // The credential the person just chose must be the one actually used.
      this.clearSocialHeader(now)
      now.test = undefined
      this.saveOauth(id, st, rev)
    }, this.opener, fetch, c.catalogId === 'youtube' ? googleClient(this.open(c).env?.YOUTUBE_CLIENT_SECRET) : undefined)
    if (this.rev(id) !== rev) throw new Error(this.list.some((x) => x.id === id) ? 'The connector changed while you were signing in. Sign in again.' : 'That connector was removed while you were signing in.')
    this.bump(id)
    return this.test(id)
  }

  cancelSignIn(): void {
    cancelSignIn()
  }

  /** Forgets a connector's sign-in. */
  signOut(id: string): void {
    const c = this.list.find((x) => x.id === id)
    if (!c) return
    delete c.oauth
    this.clearSocialHeader(c)
    this.demoSocial.delete(id)
    c.test = undefined
    this.bump(id)
    this.persist()
  }

  /**
   * Renews sign-ins that run out soon. True when any token changed, so agents can be restarted with it.
   * One that only a new sign-in can fix is marked, so the window can ask for it.
   */
  async renewAll(onSaved?: (scope: Connector['accounts']) => void): Promise<boolean> {
    let changed = false
    for (const c of this.list) {
      if (this.demo && (builtIn(c.catalogId) || socialService(c.spec))) continue
      if (!c.enabled || !c.oauth || c.spec.kind === 'stdio') continue
      const st = this.oauthOf(c)
      if (!st.tokens) continue
      const rev = this.rev(c.id)
      try {
        const saved = await this.refresh(c, st)
        const live = this.list.find(x => x.id === c.id)
        if (saved && live?.enabled && live.oauth && live.spec.url === c.spec.url) {
          changed = true
          onSaved?.(live.accounts)
        }
      } catch (e) {
        if (e instanceof NeedsSignIn) this.setTest(c.id, { ok: false, tools: [], at: Date.now(), needsSignIn: true, error: 'The sign-in ran out. Sign in again.' }, rev)
      }
    }
    return changed
  }
}

// ───────────── what other apps on this computer already have ─────────────

function fromJson(name: string, v: Record<string, unknown>): ConnectorSpec | null {
  if (typeof v.command === 'string') return { kind: 'stdio', command: v.command, args: Array.isArray(v.args) ? v.args.map(String) : undefined, env: (v.env as Record<string, string>) || undefined }
  if (typeof v.url === 'string') return { kind: v.type === 'sse' ? 'sse' : 'http', url: v.url, headers: (v.headers as Record<string, string>) || undefined }
  void name
  return null
}

/** Just enough TOML for the `[mcp_servers.name]` tables of a Codex config. */
function codexServers(text: string): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  let cur: Record<string, unknown> | null = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim()
    if (!line) continue
    const head = /^\[(.+)\]$/.exec(line)
    if (head) {
      const parts = head[1].split('.').map((p) => p.trim().replace(/^"|"$/g, ''))
      if (parts[0] !== 'mcp_servers' || parts.length < 2) {
        cur = null
        continue
      }
      const server = (out[parts[1]] ||= {})
      cur = parts.length === 2 ? server : ((server[parts[2]] as Record<string, unknown>) ||= {})
      continue
    }
    const kv = /^([\w"-]+)\s*=\s*(.+)$/.exec(line)
    if (!kv || !cur) continue
    const key = kv[1].replace(/^"|"$/g, '')
    const val = kv[2].trim()
    try {
      cur[key] = val.startsWith('[') || val.startsWith('"') || /^(true|false|-?\d+(\.\d+)?)$/.test(val) ? JSON.parse(val.replace(/'/g, '"')) : val
    } catch {
      cur[key] = val.replace(/^['"]|['"]$/g, '')
    }
  }
  return out
}

/** Connectors set up in Claude Code (each account), the Claude desktop app and Codex. */
export function findConnectors(accounts: Account[]): FoundConnector[] {
  const home = os.homedir()
  const out: FoundConnector[] = []
  const add = (source: FoundConnector['source'], where: string, name: string, spec: ConnectorSpec | null): void => {
    if (!spec || name === 'team') return
    const key = `${source}:${where}:${name}`
    if (out.some((f) => f.key === key)) return
    out.push({ key, name, slug: toSlug(name), source, where, spec, appOnly: appOnly(spec) || undefined, mayNeedSignIn: spec.kind !== 'stdio' && !Object.keys(spec.headers || {}).length && !/[?&](key|token|api)/i.test(spec.url || '') })
  }
  for (const a of accounts.filter((x) => x.provider === 'claude')) {
    const file = a.configDir ? path.join(a.configDir, '.claude.json') : path.join(home, '.claude.json')
    const j = readJson<{ mcpServers?: Record<string, Record<string, unknown>> }>(file, {})
    for (const [n, v] of Object.entries(j.mcpServers || {})) add('claude-code', `Claude Code (${a.name})`, n, fromJson(n, v))
  }
  const desktop: string[] = []
  const local = process.env.LOCALAPPDATA
  if (local) {
    try {
      for (const d of fs.readdirSync(path.join(local, 'Claude-Data'))) desktop.push(path.join(local, 'Claude-Data', d, 'claude_desktop_config.json'))
    } catch {
      /* not installed */
    }
  }
  if (process.env.APPDATA) desktop.push(path.join(process.env.APPDATA, 'Claude', 'claude_desktop_config.json'))
  desktop.push(path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'))
  for (const f of desktop) {
    const j = readJson<{ mcpServers?: Record<string, Record<string, unknown>> }>(f, {})
    for (const [n, v] of Object.entries(j.mcpServers || {})) add('desktop', 'Claude desktop app', n, fromJson(n, v))
  }
  for (const a of accounts.filter((x) => x.provider === 'chatgpt')) {
    const file = path.join(a.configDir || path.join(home, '.codex'), 'config.toml')
    let text = ''
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      continue
    }
    for (const [n, v] of Object.entries(codexServers(text))) {
      const spec: ConnectorSpec | null =
        typeof v.command === 'string'
          ? { kind: 'stdio', command: v.command, args: Array.isArray(v.args) ? v.args.map(String) : undefined, env: (v.env as Record<string, string>) || undefined }
          : typeof v.url === 'string'
            ? { kind: 'http', url: v.url, headers: (v.http_headers as Record<string, string>) || undefined }
            : null
      add('codex', `Codex (${a.name})`, n, spec)
    }
  }
  return out
}

/**
 * Buffer and Meta Ads servers the account's own program would load by itself, by the name it gives
 * them: Claude Code's user and project entries in `.claude.json` and any `.mcp.json` from the working
 * folder upwards, or Codex's `config.toml`. A run must switch these off, or an agent could change a
 * social account without the review card. A local wrapper (`npx mcp-remote <address>`) counts too.
 */
export function nativeSocial(account: Pick<Account, 'provider' | 'configDir'>, cwd?: string): string[] {
  const names = new Set<string>()
  const social = (v: unknown): boolean => {
    if (!v || typeof v !== 'object') return false
    const o = v as Record<string, unknown>
    const texts = [o.url, o.command, ...(Array.isArray(o.args) ? o.args : [])].filter((x): x is string => typeof x === 'string')
    return texts.some((t) => !!socialService({ kind: 'http', url: t.trim() }))
  }
  const take = (servers: unknown): void => {
    if (!servers || typeof servers !== 'object') return
    for (const [name, v] of Object.entries(servers)) if (social(v)) names.add(name)
  }
  if (account.provider === 'claude') {
    const file = path.join(account.configDir || os.homedir(), '.claude.json')
    const j = readJson<{ mcpServers?: unknown; projects?: Record<string, { mcpServers?: unknown }> }>(file, {})
    take(j.mcpServers)
    if (cwd) {
      const same = (p: string): string => path.resolve(p).replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()
      const here = same(cwd)
      for (const [dir, p] of Object.entries(j.projects || {})) if (same(dir) === here) take(p?.mcpServers)
      for (let dir = path.resolve(cwd), n = 0; n < 40; n++) {
        take(readJson<{ mcpServers?: unknown }>(path.join(dir, '.mcp.json'), {}).mcpServers)
        const up = path.dirname(dir)
        if (up === dir) break
        dir = up
      }
    }
  } else if (account.provider === 'chatgpt') {
    try {
      take(codexServers(fs.readFileSync(path.join(account.configDir || path.join(os.homedir(), '.codex'), 'config.toml'), 'utf8')))
    } catch { /* No settings file: nothing of its own. */ }
  }
  return [...names]
}

const lastRead = new Map<string, { at: string; value: unknown }>()
/**
 * What something says about a program's own settings file, worked out again only when the file has changed: it can hold
 * megabytes, and every reply asks about it several times. The value is shared, so it is never changed by who asked.
 */
export function ofSettings<T>(file: string, what: string, work: () => T): T {
  let at: string
  try {
    const s = fs.statSync(file)
    at = `${s.mtimeMs} ${s.size} ${s.ino}`
  } catch {
    return work()
  }
  const key = `${what} ${file}`
  const was = lastRead.get(key)
  if (was?.at === at) return was.value as T
  const value = work()
  lastRead.set(key, { at, value })
  return value
}

/** The connector names an account already has in its own Claude Code settings, so they are not given twice. */
export function ownConnectors(account: Account): ReadonlySet<string> {
  if (account.provider !== 'claude') return new Set()
  const file = path.join(account.configDir || os.homedir(), '.claude.json')
  return ofSettings(file, 'connectors', () => new Set(Object.keys(readJson<{ mcpServers?: Record<string, unknown> }>(file, {}).mcpServers || {}).map(toSlug)))
}
