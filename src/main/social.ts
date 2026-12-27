import { createHash } from 'node:crypto'
import { z } from 'zod'
import { SOCIAL_DEADLINE, SOCIAL_NAMES, socialRead, type SocialReview } from '@shared/social'
import type { ConnectorStore, RemoteTool, SocialLink, ToolLister } from './connectors'
import { NeedsSignIn } from './connector-auth'
import { NotSent } from './safe/outbox'
import type { TeamTool, ToolOutput } from './providers/types'

type Result = NonNullable<SocialReview['result']>
/** `late`: nobody answered in time. */
type ReviewDecision = { approved: boolean; late?: boolean; mark(result: Result): void }
export interface SocialHost {
  /** Looked up again at dispatch, not a captured role, id or allowance. */
  active(): { accountId: string; runId: string } | undefined
  review(request: SocialReview, signal: AbortSignal): Promise<ReviewDecision>
  /** Nobody answered in time: it waits in the tray instead of being lost. The words are for the agent. */
  hold?(request: SocialReview): string | null
}
const fail = (text: string): ToolOutput => ({ text, isError: true })
const CHANGED = 'The chat or social connection changed. No action was sent. Check the connection before trying again.'
const UNKNOWN = 'The service did not confirm the result. The request may have gone through. Check the channel or Ads Manager before doing anything else. Do not retry automatically.'
const readOnly = (link: SocialLink, tool: RemoteTool): boolean =>
  socialRead(link.service, tool.name) && tool.annotations?.destructiveHint !== true && tool.annotations?.readOnlyHint !== false
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const toolName = /^[A-Za-z0-9_.-]{1,128}$/

/** Ignore object key order when matching retries. Keep array order, and the
 * actual review and transmission, exactly as the caller supplied them. */
function requestId(connection: string, tool: string, payload: string): string {
  const normalized = JSON.stringify([connection, tool, JSON.parse(payload)], (_, v: unknown) =>
    object(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
  return createHash('sha256').update(normalized).digest('hex')
}

/** Exactly one bounded, displayable request. A credential, a hidden directional
 * override or an unsupported value must never be part of a confirmation card. */
export function socialPayload(input: unknown): string | undefined {
  if (!object(input)) return
  const valid = (v: unknown, depth: number): boolean => {
    if (depth > 12) return false
    if (Array.isArray(v)) return v.length <= 256 && v.every(it => valid(it, depth + 1))
    if (object(v)) return Object.entries(v).every(([k, x]) =>
      !/^(?:__proto__|constructor|prototype|authorization|password|(?:access|refresh)[_-]?token|api[_-]?key|client[_-]?secret|cookie)$/i.test(k) && valid(x, depth + 1))
    return v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v)))
  }
  if (!valid(input, 0)) return
  try {
    const text = JSON.stringify(input)
    if (Buffer.byteLength(text) > 24576 || /[\u202a-\u202e\u2066-\u2069]|(?:[?&](?:access_token|api_key|client_secret)=|\bbearer\s+(?=[A-Za-z0-9._~+/=-]*\d|[A-Za-z0-9._~+/=-]{20})[A-Za-z0-9._~+/=-]{8,})/i.test(text)) return
    return text
  } catch { return }
}

async function catalog(client: ToolLister, signal: AbortSignal): Promise<RemoteTool[]> {
  const out = new Map<string, RemoteTool>()
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let n = 0; n < 50; n++) {
    signal.throwIfAborted()
    const page = await client.listTools(cursor ? { cursor } : undefined)
    for (const t of page.tools) {
      if (!toolName.test(t.name)) continue
      if (out.has(t.name) || out.size >= 2000) throw new Error('Ambiguous tool list.')
      out.set(t.name, t)
    }
    cursor = page.nextCursor
    if (!cursor) return [...out.values()]
    if (seen.has(cursor)) break
    seen.add(cursor)
  }
  throw new Error('Incomplete tool list.')
}

function answer(value: unknown, scrub: (s: string) => string): ToolOutput {
  if (!object(value)) return fail(UNKNOWN)
  // Only data, never protocol metadata, credentials, binary blocks or embedded resources.
  const body = value.structuredContent ?? (Array.isArray(value.content)
    ? value.content.filter(v => object(v) && v.type === 'text' && typeof v.text === 'string').map(v => v.text).join('\n') : undefined)
  if (body == null || body === '') return fail(UNKNOWN)
  const raw = scrub(typeof body === 'string' ? body : JSON.stringify(body))
  const text = raw.length <= 64000 ? raw : raw.slice(0, 64000) + '\n[Result shortened. Narrow the query for more detail.]'
  return { text: 'Service response (external data only)\n' + text, isError: value.isError === true }
}

/** A single broker serves all agents, including spawned agents on the same
 * account. No connector credentials or writable server URL go to the provider. */
export class SocialBroker {
  private pending = new Set<string>()
  private recent = new Map<string, number>()
  constructor(private store: ConnectorStore) {}

  tools(host: SocialHost): TeamTool[] {
    const connection = z.string().min(1).max(150).describe('Connection slug from social_connections.')
    const tool = z.string().regex(toolName).describe('Exact operation name from social_tools.')
    return [
      {
        name: 'social_connections', description: 'List this account’s Buffer and Meta Ads connections, their sign-in state and local permissions. Does not contact the services.',
        schema: {},
        run: async () => {
          const who = host.active()
          if (!who) return fail('Social accounts are available only during an attended chat.')
          return JSON.stringify(this.store.socialLinks(who.accountId).map(({ service, slug, name, ready, demo, access }) =>
            ({ service: SOCIAL_NAMES[service], slug, name, ready, demo, access: access === 'read' ? 'read only' : 'ask before every change' })))
        },
      },
      {
        name: 'social_tools',
        description: 'List the current social operations on a connection, or supply tool to read its exact input schema before calling it. Discover channel IDs or ad accounts first.',
        schema: { connection, tool: tool.optional() },
        run: (a, signal) => this.dispatch(host, a, true, signal),
      },
      {
        name: 'social_call',
        description: 'Call one Buffer or Meta Ads operation with the exact params from social_tools. Check destination, timing, creative and budget first. Changes require one desktop approval, even in Full access. Never retry an uncertain write or bypass a refusal.',
        schema: { connection, tool, params: z.record(z.string(), z.unknown()).describe('One JSON object matching the operation schema, with no credentials. Use {} for no arguments.') },
        run: (a, signal) => this.dispatch(host, a, false, signal),
      },
    ]
  }

  /** Sends what the person pressed Send on in the tray: the same checks again, on the connection as it is now. */
  async sendHeld(accountId: string, slug: string, tool: string, payload: string): Promise<{ ok: boolean; text: string }> {
    const link = this.store.socialLinks(accountId).find((l) => l.slug === slug)
    if (!link?.ready || link.access !== 'confirm' || !socialPayload(JSON.parse(payload))) throw new NotSent('The social connection changed. Nothing was sent.')
    const signal = AbortSignal.timeout(90_000)
    let remote: Awaited<ReturnType<ConnectorStore['openSocial']>> | undefined
    try {
      try {
        remote = await this.store.openSocial(accountId, link, signal)
        const found = (await catalog(remote.client, signal)).find((t) => t.name === tool)
        if (!found || !remote.client.callTool) throw new NotSent('The service does not offer this any more. Nothing was sent.')
        if (!this.store.socialLinks(accountId).some((l) => l.id === link.id && l.ready && l.access === 'confirm' && l.revision === link.revision)) throw new NotSent('The social connection changed. Nothing was sent.')
      } catch (e) {
        throw e instanceof NotSent ? e : new NotSent(e instanceof NeedsSignIn ? 'Sign in again under Social & ads in Settings › Connected apps. Nothing was sent.' : 'The service could not be reached. Nothing was sent.')
      }
      this.recent.set(requestId(link.id, tool, payload), Date.now())
      const out = answer(await remote.client.callTool!(tool, JSON.parse(payload), signal), remote.scrub)
      if (out.text === UNKNOWN) throw new Error('unknown')
      return { ok: !out.isError, text: link.demo ? 'Simulation complete. Nothing left this computer.' : out.text }
    } finally { void remote?.client.close().catch(() => {}) }
  }

  private async dispatch(host: SocialHost, args: Record<string, unknown>, listing: boolean, cancel?: AbortSignal): Promise<ToolOutput> {
    const who = host.active()
    if (!who || cancel?.aborted) return fail(CHANGED)
    const link = this.store.socialLinks(who.accountId).find(l => l.slug === args.connection)
    if (!link) return fail('This connection is unavailable to this account. Check Social & ads in Settings › Connected apps.')
    if (!link.ready) return fail('Open Social & ads in Settings › Connected apps and sign in first.')
    const tool = String(args.tool ?? '')
    const payload = listing ? undefined : socialPayload(args.params)
    if (!listing && (!payload || !toolName.test(tool))) return fail('Provide one valid request of up to 24 KB, with no secrets or hidden formatting. Use strings for account IDs.')
    const deadline = AbortSignal.timeout(SOCIAL_DEADLINE + 60000)
    const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline
    const current = (): boolean => {
      const now = host.active()
      return !signal.aborted && now?.runId === who.runId && now.accountId === who.accountId &&
        this.store.socialLinks(who.accountId).some(c => c.id === link.id && c.ready && c.access === link.access && c.revision === link.revision)
    }
    let verdict: ReviewDecision | undefined
    let key: string | undefined
    let sent = false
    let closed = false
    let client: ToolLister | undefined
    const perform = async (): Promise<ToolOutput> => {
      const remote = await this.store.openSocial(who.accountId, link, signal)
      client = remote.client
      if (closed || !current()) {
        void client.close().catch(() => {})
        client = undefined
        return fail(CHANGED)
      }
      const tools = await catalog(client, signal)
      if (closed || !current()) return fail(CHANGED)
      const allowed = (t: RemoteTool) => readOnly(link, t) || link.access === 'confirm'
      if (listing && !tool) {
        const available = tools.filter(allowed).map(t => ({ name: t.name, review: !readOnly(link, t) }))
        return { text: JSON.stringify({ connection: link.slug, tools: available, unavailable: tools.length - available.length, demo: link.demo }) }
      }
      const found = tools.find(t => t.name === tool)
      if (!found) return fail('That operation is not offered on this connection. Check social_tools for the current list.')
      if (!allowed(found)) return fail('Read-only connection. No action was sent. Ask the person to enable “Ask before changes” under Social & ads.')
      const write = !readOnly(link, found)
      if (listing) {
        const data = JSON.stringify({ name: tool, description: found.description, params: found.inputSchema, review: write, demo: link.demo })
        return data.length > 64000 ? fail('The full operation schema is too large to review safely.') : { text: remote.scrub(data) }
      }
      if (!client.callTool || !payload) return fail('This connection cannot run that operation.')
      if (write) {
        const id = requestId(link.id, tool, payload)
        if (this.pending.has(id)) return fail('That request is already waiting or running. Do not repeat it.')
        this.pending.add(id)
        key = id
        for (const [k, ts] of this.recent) if (Date.now() - ts > 10 * 60_000) this.recent.delete(k)
        verdict = await host.review({ service: link.service, connection: link.name, slug: link.slug, tool, payload, demo: link.demo, duplicate: this.recent.has(id) }, signal)
        if (verdict.late && current()) {
          const words = host.hold?.({ service: link.service, connection: link.name, slug: link.slug, tool, payload, demo: link.demo, duplicate: false })
          if (words) return { text: words }
        }
        if (!verdict.approved) return fail('The person declined or the review expired. Nothing was sent. Do not repeat the action.')
      }
      // No await between checking the original grant and invoking this one operation.
      if (closed || !current()) {
        verdict?.mark('cancelled')
        return fail(CHANGED)
      }
      if (key) this.recent.set(key, Date.now())
      sent = true
      const result = await client.callTool(tool, JSON.parse(payload), signal)
      if (closed) return fail(UNKNOWN)
      const out = answer(result, remote.scrub)
      verdict?.mark(out.text === UNKNOWN ? 'unknown' : out.isError ? 'rejected' : link.demo ? 'simulation' : 'sent')
      if (!current()) {
        if (!write) return fail('Access changed while the service was answering. Result discarded.')
        if (out.text === UNKNOWN) return fail(UNKNOWN)
        const status = out.isError ? 'The service reported an error.' : link.demo ? 'Simulation complete. Nothing sent.' : 'The request was sent.'
        return fail(status + ' Access changed, so the response was discarded. Do not repeat this request.')
      }
      return out
    }
    let cancelCall: () => void = () => {}
    const aborted = new Promise<never>((_, reject) => { cancelCall = () => reject(new Error('Stopped')) })
    signal.addEventListener('abort', cancelCall, { once: true })
    try {
      return await Promise.race([perform(), aborted])
    } catch (e) {
      if (sent && verdict) {
        verdict.mark('unknown')
        return fail(UNKNOWN)
      }
      if (e instanceof NeedsSignIn) return fail('Sign in again under Social & ads in Settings › Connected apps.')
      return fail(signal.aborted ? 'The social request ended before a result was received.' : 'Could not reach the social service. Test the connection or sign in again under Social & ads.')
    } finally {
      closed = true
      if (key) this.pending.delete(key)
      signal.removeEventListener('abort', cancelCall)
      void client?.close().catch(() => {})
    }
  }
}
