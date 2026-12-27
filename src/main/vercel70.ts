// Vercel for the team, read only: projects, deployments and their status, and a short diagnosis of a failed build,
// through the Vercel REST API with a personal or team access token. The lead calls vercelTools(slug, get) once per
// connected account; every tool calls get() when it runs, so a changed or withdrawn token counts at once. The token
// goes only into the Authorization header of GET requests to one fixed host, and never into what a tool returns or
// into an error. Environment variables, deploy hooks, build commands and raw logs are never returned: a diagnosis
// keeps only the log lines that point at the failure, with anything that looks like a secret hidden.
//
// Credential values (from the connector's env):
//   VERCEL_TOKEN    required; sent as "Authorization: Bearer <token>".
//   VERCEL_TEAM_ID  optional; a team ID (team_…) is sent as teamId, a team slug as slug, on every request.
//
// What the API offers, checked in Vercel's own reference pages on 2026-12-15 (each page: last_updated 2026-12-15):
//   GET /v10/projects                       https://vercel.com/docs/rest-api/reference/endpoints/projects/retrieve-a-list-of-projects
//       (search ≤ 100 chars, limit, from; answer: a bare array or { projects, pagination { count, next } }; project
//       objects include env with key/value/type, so only listed fields are read here)
//   GET /v9/projects/{idOrName}             https://vercel.com/docs/rest-api/projects/find-a-project-by-id-or-name
//       (also carries env, crons, protectionBypass, link.deployHooks: none of it is returned)
//   GET /v7/deployments                     https://vercel.com/docs/rest-api/deployments/list-deployments
//       (projectId, state = BUILDING ERROR INITIALIZING QUEUED READY CANCELED BLOCKED, target, branch, since, until,
//       limit; answer { deployments, pagination { count, next, prev } } where next is a timestamp; fields uid, name,
//       url, created, state, readyState, readySubstate, target, creator, inspectorUrl, errorCode, errorMessage, meta)
//   GET /v13/deployments/{idOrUrl}          https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url
//       (readyState, readySubstate, errorCode, errorStep, errorMessage, errorLink, buildingAt, ready, createdAt, alias,
//       regions, project; also env and build.env, which are never read)
//   GET /v3/deployments/{idOrUrl}/events    https://vercel.com/docs/rest-api/deployments/get-deployment-events
//       (the build log; direction backward|forward, follow 0|1, limit; items carry type command|stdout|stderr|exit|
//       fatal|deployment-state|…, created, and text either at the top or in payload.text; level error|warning)
//   errors                                  https://vercel.com/docs/rest-api/errors ({ error: { code, message } };
//       codes forbidden, rate_limited, bad_request, not_found, …)
// Authentication is "bearerToken: HTTP bearer" on each endpoint page; teamId and slug are "The Team identifier/slug
// to perform the request on behalf of". The pages say nothing about redirects: any redirect is refused here.
// A made-up token sent to GET /v10/projects on 2026-12-15 came back 403 with
// {"error":{"code":"forbidden","message":"Not authorized","invalidToken":true}}, not 401: invalidToken is read as a bad token.
import { z } from 'zod'
import type { TeamTool } from './providers/types'

/** The one function that reaches the network. Tests hand in a fake. */
export type VercelFetch = (url: string, init: RequestInit) => Promise<Response>

export interface VercelOptions {
  fetch?: VercelFetch
  /** Per request, in milliseconds. */
  timeoutMs?: number
  /** The clock, for "as of" lines. */
  now?: () => Date
}

export const VERCEL_LIMITS = {
  timeoutMs: 15000,
  bodyBytes: 2_000_000,
  eventsBytes: 4_000_000,
  listDefault: 20,
  listMax: 100,
  /** Build log events read for one diagnosis, newest first. */
  events: 2000,
  /** Log lines kept in a diagnosis: the first few that point at a failure, and the last ones before it ended. */
  firstLines: 8,
  lastLines: 22,
  line: 300,
  aliases: 10,
  domains: 20,
  output: 40000,
} as const

const ORIGIN = 'https://api.vercel.com'
/** The only reads there are. Anything else is refused before a request is made. */
const PATHS = [/^\/v10\/projects$/, /^\/v9\/projects\/[^/]+$/, /^\/v7\/deployments$/, /^\/v13\/deployments\/[^/]+$/, /^\/v3\/deployments\/[^/]+\/events$/]

const PROJECT = /^[A-Za-z0-9._-]{1,100}$/
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]{6,64}$/
const HOSTNAME = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?)+$/
const TEAM_ID = /^team_[A-Za-z0-9]{1,64}$/
const TEAM_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/
const BRANCH = /^[A-Za-z0-9._\/-]{1,200}$/
const CURSOR = /^[A-Za-z0-9+\/=._:-]{1,500}$/
const STAMP = /^\d{10,16}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const CREDENTIAL = /^[\x21-\x7e]{8,4096}$/
const STATES = ['READY', 'ERROR', 'BUILDING', 'QUEUED', 'INITIALIZING', 'CANCELED', 'BLOCKED'] as const
const KNOWN_STATES: ReadonlySet<string> = new Set([...STATES, 'DELETED'])

/** An error whose message is safe to show to an agent or a person: no credential, no request address. */
export class VercelError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VercelError'
  }
}

const NO_TOKEN = 'This Vercel connection has no token. Add one in Settings › Connected apps.'

// ── hiding secrets in free text (log lines, commit messages, Vercel's own error messages) ──

const SECRET_KEY = String.raw`[A-Za-z0-9_.-]*(?:secret|token|passw(?:or)?d|pwd|api[_-]?key|apikey|access[_-]?key|private[_-]?key|authorization|auth[_-]?token|auth[_-]?key|credential|session|cookie|signature|dsn|database[_-]?url|db[_-]?url|connection[_-]?string|_key)[A-Za-z0-9_.-]*`
const HIDE: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden private key]'],
  [/\b(bearer|basic|token)(\s+)[A-Za-z0-9._~+\/=-]{8,}/gi, '$1$2[hidden]'],
  [new RegExp(String.raw`(${SECRET_KEY})(\s*[=:]\s*|"\s*:\s*)(["']?)[^\s"',;&)\]}>]+`, 'gi'), '$1$2$3[hidden]'],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s\/:@]+:[^\s\/@]+@/gi, '$1[hidden]@'],
  [/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, '[hidden]'],
  [/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/g, '[hidden]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9_-]{20,})/g, '[hidden]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email hidden]'],
  // Long strings of letters and digits mixed: keys, hashes, tokens nobody named.
  [/(?<![A-Za-z0-9+_-])(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{32,}={0,2}/g, '[hidden]'],
]

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Removes the connection's own credential values, wherever they appear. */
function withoutSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const s of secrets) if (s && s.length >= 6) out = out.replace(new RegExp(escapeRe(s), 'g'), '[hidden]')
  return out
}

/** Free text as it may be shown: no control characters or colour codes, credentials and secret-looking values hidden, clipped. */
export function hideSecrets(text: string, secrets: readonly string[] = [], max: number = VERCEL_LIMITS.line): string {
  let out = withoutSecrets(text, secrets)
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  for (const [re, to] of HIDE) out = out.replace(re, to)
  out = out.trim()
  return out.length > max ? `${out.slice(0, max - 1)}…` : out
}

// ── small readers ──

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
/** A plain value from Vercel, clipped and without control characters. Not for free text that may hold secrets. */
const str = (v: unknown, n = 120): string | null => (typeof v === 'string' && v.trim() ? clip(v.replace(/[\x00-\x1f\x7f]/g, '').trim(), n) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const iso = (v: unknown): string | null => {
  const n = num(v)
  if (n === null || n <= 0) return null
  const d = new Date(n)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(/\.\d{3}Z$/, 'Z')
}
const stateOf = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.toUpperCase() : ''
  return KNOWN_STATES.has(s) ? s : null
}
const host = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '') : ''
  return HOSTNAME.test(s) ? s.toLowerCase() : null
}
const id = (v: unknown, re = /^[A-Za-z0-9_-]{1,80}$/): string | null => (typeof v === 'string' && re.test(v) ? v : null)
const drop = <T extends Json>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length))) as T

// ── access ──

type Team = { teamId: string } | { slug: string } | null
interface Grant {
  token: string
  team: Team
  secrets: string[]
}

function grantOf(values: Record<string, string>): Grant {
  const token = typeof values?.VERCEL_TOKEN === 'string' ? values.VERCEL_TOKEN.trim() : ''
  if (!token) throw new VercelError(NO_TOKEN)
  if (!CREDENTIAL.test(token)) throw new VercelError('The Vercel token has characters a token cannot have. Copy it again from vercel.com/account/tokens.')
  const raw = typeof values?.VERCEL_TEAM_ID === 'string' ? values.VERCEL_TEAM_ID.trim() : ''
  let team: Team = null
  if (raw && !/^\{\{.*\}\}$/.test(raw)) {
    if (TEAM_ID.test(raw)) team = { teamId: raw }
    else if (TEAM_SLUG.test(raw)) team = { slug: raw }
    else throw new VercelError('The Vercel team is not a team ID (team_…) or a team slug. Check it in Settings › Connected apps.')
  }
  return { token, team, secrets: [token] }
}

async function grantFrom(get: () => Promise<Record<string, string>>): Promise<Grant> {
  let values: Record<string, string>
  try {
    values = await get()
  } catch (e) {
    const why = e instanceof Error && e.message ? clip(e.message.replace(/[\x00-\x1f\x7f]/g, ' '), 200) : 'it could not be opened'
    throw new VercelError(`The Vercel connection is not available: ${why}`)
  }
  return grantOf(values || {})
}

interface Call {
  fetch: VercelFetch
  timeoutMs: number
  grant: Grant
  signal?: AbortSignal
}

function failure(status: number, body: unknown, c: Call, notFound: string): VercelError {
  const err = obj(obj(body).error)
  const code = typeof err.code === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(err.code) ? err.code : null
  const said = typeof err.message === 'string' && err.message.trim() ? hideSecrets(err.message, c.grant.secrets, 180) : null
  const tail = said ? ` Vercel said: “${said}”` : ''
  const team = c.grant.team ? ' for the team set on this connection' : ''
  let text: string
  if (status === 401 || err.invalidToken === true) text = 'Vercel did not accept the token (it may be revoked or expired). Make a new token and update the connection in Settings › Connected apps.'
  else if (status === 403) text = `The token is not allowed to read this${team}. Check the token's scope${c.grant.team ? ' and the team ID' : ''} in Settings › Connected apps.${tail}`
  else if (status === 404) text = `${notFound}${tail}`
  else if (status === 410) text = 'That is gone from Vercel (it was deleted).'
  else if (status === 429 || code === 'rate_limited') text = 'Vercel is limiting requests right now. Try again in a minute.'
  else if (status >= 500) text = `Vercel is having trouble (HTTP ${status}). Try again later.`
  else text = `Vercel refused the request (HTTP ${status}${code ? `, ${code}` : ''}).${tail}`
  return new VercelError(text)
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      throw new VercelError(`Vercel's answer was larger than ${Math.round(max / 1_000_000)} MB. Ask for fewer.`)
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return new TextDecoder().decode(all)
}

/** One GET to api.vercel.com. Returns the parsed JSON; for the build log also newline-separated JSON. */
async function request(c: Call, path: string, params: Record<string, string>, opts: { notFound: string; events?: boolean }): Promise<unknown> {
  const url = new URL(path, ORIGIN)
  if (url.origin !== ORIGIN || url.username || url.password || url.search || url.hash || !PATHS.some((re) => re.test(url.pathname))) throw new VercelError('That Vercel address is not allowed.')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const team = c.grant.team
  if (team && 'teamId' in team) url.searchParams.set('teamId', team.teamId)
  else if (team) url.searchParams.set('slug', team.slug)
  if (c.signal?.aborted) throw new VercelError('Stopped before Vercel was asked.')
  const timeout = AbortSignal.timeout(c.timeoutMs)
  const signal = c.signal ? AbortSignal.any([c.signal, timeout]) : timeout
  let res: Response
  try {
    res = await c.fetch(url.toString(), {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json', Authorization: `Bearer ${c.grant.token}` },
      signal,
    })
  } catch {
    if (c.signal?.aborted) throw new VercelError('Stopped while waiting for Vercel.')
    if (timeout.aborted) throw new VercelError(`Vercel did not answer within ${Math.round(c.timeoutMs / 1000)} seconds.`)
    throw new VercelError('Could not reach Vercel (no connection, or Vercel answered with a redirect, which is refused).')
  }
  if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect' || res.redirected) {
    await res.body?.cancel().catch(() => undefined)
    throw new VercelError('Vercel answered with a redirect, which is refused.')
  }
  let text: string
  try {
    text = await readCapped(res, opts.events ? VERCEL_LIMITS.eventsBytes : VERCEL_LIMITS.bodyBytes)
  } catch (e) {
    if (e instanceof VercelError) throw e
    if (c.signal?.aborted) throw new VercelError('Stopped while reading Vercel’s answer.')
    if (timeout.aborted) throw new VercelError(`Vercel did not finish answering within ${Math.round(c.timeoutMs / 1000)} seconds.`)
    throw new VercelError('Vercel’s answer broke off.')
  }
  let body: unknown = undefined
  try {
    body = JSON.parse(text)
  } catch {
    if (opts.events && res.ok) {
      const rows: unknown[] = []
      for (const line of text.split('\n')) {
        if (!line.trim()) continue
        try {
          rows.push(JSON.parse(line))
        } catch {
          /* a line that is not JSON is skipped */
        }
      }
      body = rows
    }
  }
  if (!res.ok) throw failure(res.status, body, c, opts.notFound)
  if (body === undefined || body === null || typeof body !== 'object') throw new VercelError('Vercel sent an answer that is not the JSON expected.')
  return body
}

// ── reading what was asked for ──

function limitOf(v: unknown, fallback: number = VERCEL_LIMITS.listDefault): number {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? Math.min(VERCEL_LIMITS.listMax, n) : fallback
}

function projectArg(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) throw new VercelError('Name the project: its name as shown in Vercel, or its ID (prj_…).')
  if (!PROJECT.test(s)) throw new VercelError('That is not a Vercel project name or ID (letters, digits, dot, dash and underscore, up to 100 characters).')
  return s
}

/** A deployment ID (dpl_…) or its address (my-app-abc123.vercel.app, with or without https://). */
export function deploymentArg(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) throw new VercelError('Name the deployment: its ID (dpl_…) or its address (….vercel.app).')
  if (DEPLOYMENT_ID.test(s)) return s
  let name = s
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s)
      if (u.username || u.password) throw new Error('credentials')
      name = u.hostname
    } catch {
      throw new VercelError('That deployment address could not be read.')
    }
  } else name = s.replace(/\/.*$/, '')
  if (!HOSTNAME.test(name)) throw new VercelError('That is not a deployment ID (dpl_…) or a deployment address.')
  return name.toLowerCase()
}

function dayStamp(v: unknown, what: string): number | null {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) return null
  if (!DATE.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw new VercelError(`"${what}" must be a day written YYYY-MM-DD.`)
  return Date.parse(`${s}T00:00:00Z`)
}

function link(v: unknown): Json | null {
  const l = obj(v)
  const owner = str(l.org, 80) ?? str(l.repoOwner, 80) ?? str(l.projectNamespace, 80)
  const repo = str(l.repo, 120) ?? str(l.projectName, 120)
  const type = str(l.type, 20)
  if (!repo && !type) return null
  return drop({ provider: type, repo: owner && repo && !repo.includes('/') ? `${owner}/${repo}` : repo, productionBranch: str(l.productionBranch, 120) })
}

function commitOf(meta: Json, secrets: readonly string[]): Json | null {
  const pick = (...keys: string[]): unknown => keys.map((k) => meta[k]).find((v) => typeof v === 'string' && v.trim())
  const branch = str(pick('githubCommitRef', 'gitlabCommitRef', 'bitbucketCommitRef', 'gitCommitRef'), 120)
  const sha = pick('githubCommitSha', 'gitlabCommitSha', 'bitbucketCommitSha', 'gitCommitSha')
  const message = pick('githubCommitMessage', 'gitlabCommitMessage', 'bitbucketCommitMessage', 'gitCommitMessage')
  const out = drop({
    branch,
    sha: typeof sha === 'string' && /^[0-9a-f]{7,64}$/i.test(sha) ? sha.slice(0, 12) : null,
    message: typeof message === 'string' && message.trim() ? hideSecrets(message.split('\n')[0], secrets, 120) : null,
  })
  return Object.keys(out).length ? out : null
}

/** A deployment as a row: what it is, where, and how it went. Only these fields are ever read. */
function deploymentRow(d: Json, secrets: readonly string[]): Json {
  const state = stateOf(d.readyState) ?? stateOf(d.state) ?? stateOf(d.status)
  const meta = obj(d.meta)
  const created = num(d.createdAt) ?? num(d.created)
  const building = num(d.buildingAt)
  const ready = num(d.ready)
  const error = drop({ code: str(d.errorCode, 60), step: str(d.errorStep, 60), message: typeof d.errorMessage === 'string' && d.errorMessage.trim() ? hideSecrets(d.errorMessage, secrets, 240) : null })
  return drop({
    id: id(d.uid) ?? id(d.id),
    project: str(d.name, 100),
    url: host(d.url) ? `https://${host(d.url)}` : null,
    state,
    substate: str(d.readySubstate, 20),
    target: str(d.target, 20) ?? 'preview',
    created: iso(created),
    buildSeconds: building && ready && ready >= building ? Math.round((ready - building) / 1000) : null,
    commit: commitOf(meta, secrets),
    by: str(obj(d.creator).username, 60) ?? str(obj(d.creator).githubLogin, 60),
    error: Object.keys(error).length ? error : null,
    inspect: typeof d.inspectorUrl === 'string' && /^https:\/\/vercel\.com\/[A-Za-z0-9._~\/-]{1,300}$/.test(d.inspectorUrl) ? d.inspectorUrl : null,
  })
}

function projectRow(p: Json, secrets: readonly string[], detail = false): Json {
  const targets = obj(p.targets)
  const prod = obj(targets.production)
  const latest = arr(p.latestDeployments).map(obj)
  const row: Json = {
    id: id(p.id),
    name: str(p.name, 100),
    framework: str(p.framework, 40),
    updated: iso(p.updatedAt),
    created: iso(p.createdAt),
    repo: link(p.link),
    production: Object.keys(prod).length ? drop({ url: host(prod.url) ? `https://${host(prod.url)}` : null, state: stateOf(prod.readyState), at: iso(num(prod.createdAt) ?? num(prod.created)), id: id(prod.id) }) : null,
    latest: latest[0] ? deploymentRow({ ...latest[0], name: p.name }, secrets) : null,
  }
  if (p.paused === true) row.paused = true
  if (detail) {
    row.nodeVersion = str(p.nodeVersion, 12)
    row.rootDirectory = str(p.rootDirectory, 200)
    row.domains = arr(p.alias)
      .map((a) => host(typeof a === 'string' ? a : obj(a).domain))
      .filter((h): h is string => !!h)
      .slice(0, VERCEL_LIMITS.domains)
    row.recent = latest.slice(0, 5).map((d) => deploymentRow({ ...d, name: p.name }, secrets))
    delete row.latest
  }
  return drop(row)
}

async function projectId(c: Call, project: string): Promise<{ id: string; name: string | null }> {
  if (/^prj_[A-Za-z0-9]{6,64}$/.test(project)) return { id: project, name: null }
  const p = obj(await request(c, `/v9/projects/${encodeURIComponent(project)}`, {}, { notFound: `Vercel found no project named “${project}” that this token can see.` }))
  const found = id(p.id)
  if (!found) throw new VercelError('Vercel sent a project without an ID.')
  return { id: found, name: str(p.name, 100) }
}

// ── the diagnosis of a build ──

const POINTS_AT_FAILURE =
  /\b(?:error|err!|errors|failed|failure|fatal|exception|cannot|can't|could not|unable to|not found|missing|denied|exited with|exit code|command failed|unhandled|panic|traceback|enoent|eacces|eaddrinuse|timed out|timeout|out of memory|killed|segmentation fault|invalid)\b|\berr!/i
const WARNING = /\bwarn(?:ing)?\b/i

interface LogLine {
  at: number
  serial: string
  type: string
  text: string
  level: string | null
}

function logLines(body: unknown): LogLine[] {
  const rows = Array.isArray(body) ? body : arr(obj(body).events)
  const out: LogLine[] = []
  rows.forEach((r, i) => {
    const e = obj(r)
    const payload = obj(e.payload)
    const type = typeof e.type === 'string' ? e.type : ''
    const text = typeof e.text === 'string' ? e.text : typeof payload.text === 'string' ? payload.text : ''
    if (!text || !['stdout', 'stderr', 'command', 'exit', 'fatal', 'report', 'deployment-state'].includes(type)) return
    const at = num(e.created) ?? num(Number(e.created)) ?? num(payload.created) ?? num(e.date) ?? num(payload.date) ?? 0
    const serial = typeof e.serial === 'string' ? e.serial : typeof payload.serial === 'string' ? payload.serial : String(i).padStart(8, '0')
    const level = e.level === 'error' || e.level === 'warning' ? e.level : null
    for (const part of text.split(/\r?\n/)) if (part.trim()) out.push({ at, serial, type, text: part, level })
  })
  // The log may come newest first: put it back in the order it was written.
  return out.map((l, i) => ({ l, i })).sort((a, b) => a.l.at - b.l.at || (a.l.serial < b.l.serial ? -1 : a.l.serial > b.l.serial ? 1 : 0) || a.i - b.i).map(({ l }) => l)
}

/** The lines that point at what went wrong, secrets hidden; never the whole log. */
export function diagnose(body: unknown, secrets: readonly string[] = []): { lines: string[]; warnings: number; errors: number; lastCommand: string | null; read: number } {
  const all = logLines(body)
  const marked: string[] = []
  const seen = new Set<string>()
  let warnings = 0
  let lastCommand: string | null = null
  for (const l of all) {
    if (l.type === 'command') lastCommand = hideSecrets(l.text, secrets, 160)
    const bad = l.level === 'error' || l.type === 'fatal' || POINTS_AT_FAILURE.test(l.text)
    if (!bad) {
      if (l.level === 'warning' || WARNING.test(l.text)) warnings++
      continue
    }
    const shown = hideSecrets(l.text, secrets)
    const key = shown.replace(/\d+/g, '#').toLowerCase()
    if (!shown || seen.has(key)) continue
    seen.add(key)
    marked.push(shown)
  }
  const { firstLines, lastLines } = VERCEL_LIMITS
  const lines = marked.length <= firstLines + lastLines ? marked : [...marked.slice(0, firstLines), `… ${marked.length - firstLines - lastLines} more lines like these …`, ...marked.slice(-lastLines)]
  return { lines, warnings, errors: marked.length, lastCommand, read: all.length }
}

// ── output ──

function finish(summary: string, data: unknown, secrets: readonly string[]): string {
  const text = withoutSecrets(`${summary}\n${JSON.stringify(data)}`, secrets)
  return text.length > VERCEL_LIMITS.output ? `${text.slice(0, VERCEL_LIMITS.output)}\n[Cut at ${VERCEL_LIMITS.output} characters; ask for fewer.]` : text
}

function safe(e: unknown): never {
  if (e instanceof VercelError) throw e
  throw new VercelError(`The Vercel tool failed unexpectedly (${e instanceof Error ? e.name : 'unknown'}).`)
}

const statesNote = (rows: Json[]): string => {
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(String(r.state ?? 'UNKNOWN'), (counts.get(String(r.state ?? 'UNKNOWN')) || 0) + 1)
  return [...counts].map(([k, n]) => `${n} ${k}`).join(', ')
}

// ── the tools ──

/**
 * The read-only Vercel tools for one connected account. `slug` names the account in the tool names (slug_projects,
 * slug_project, slug_deployments, slug_deployment, slug_diagnose); `get` returns the account's current credential
 * values (VERCEL_TOKEN, optional VERCEL_TEAM_ID) and is called on every run, never when the tools are made.
 */
export function vercelTools(slug: string, get: () => Promise<Record<string, string>>, options: VercelOptions = {}): TeamTool[] {
  const prefix = String(slug || 'vercel').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'vercel'
  const fetcher: VercelFetch = options.fetch || ((url, init) => fetch(url, init))
  const timeoutMs = options.timeoutMs ?? VERCEL_LIMITS.timeoutMs
  const now = options.now || (() => new Date())
  const who = `the Vercel connection “${prefix}”`
  const open = async (signal?: AbortSignal): Promise<Call> => ({ fetch: fetcher, timeoutMs, grant: await grantFrom(get), signal })
  const asOf = (): string => now().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const NO_DEPLOYMENT = 'Vercel found no such deployment that this token can see.'

  return [
    {
      name: `${prefix}_projects`,
      description: `List the Vercel projects ${who} can see, most recently updated first: name, ID, framework, linked repository, the production deployment's address and state, and the latest deployment. Read only. Environment variables and other settings are never shown. Pass "next" back as "cursor" for more.`,
      schema: {
        search: z.string().max(100).optional().describe('Only projects whose name contains this'),
        limit: z.number().int().min(1).max(VERCEL_LIMITS.listMax).optional().describe(`How many (default ${VERCEL_LIMITS.listDefault}, at most ${VERCEL_LIMITS.listMax})`),
        cursor: z.string().optional().describe('The "next" value from an earlier call, to continue the list'),
      },
      run: async (a, signal) => {
        try {
          const params: Record<string, string> = { limit: String(limitOf(a.limit)) }
          const search = typeof a.search === 'string' ? a.search.trim() : ''
          if (search) {
            if (search.length > 100 || /[\x00-\x1f\x7f]/.test(search)) throw new VercelError('"search" must be plain text of at most 100 characters.')
            params.search = search
          }
          const cursor = a.cursor === undefined || a.cursor === null || a.cursor === '' ? '' : String(a.cursor).trim()
          if (cursor) {
            if (!CURSOR.test(cursor)) throw new VercelError('That cursor is not one this tool gave out.')
            params.from = cursor
          }
          const c = await open(signal)
          const body = await request(c, '/v10/projects', params, { notFound: 'Vercel found no projects for this token.' })
          const list = (Array.isArray(body) ? body : arr(obj(body).projects)).map(obj)
          const rows = list.map((p) => projectRow(p, c.grant.secrets))
          const nextRaw = obj(obj(body).pagination).next
          const next = typeof nextRaw === 'number' || (typeof nextRaw === 'string' && CURSOR.test(nextRaw)) ? String(nextRaw) : null
          const data: Json = { asOf: asOf(), projects: rows }
          if (next) data.next = next
          return finish(`${rows.length} Vercel project${rows.length === 1 ? '' : 's'}${search ? ` matching “${clip(search, 40)}”` : ''}.${next ? ' More are available: pass "next" as "cursor".' : ''}`, data, c.grant.secrets)
        } catch (e) {
          safe(e)
        }
      },
    },
    {
      name: `${prefix}_project`,
      description: `Read one Vercel project through ${who}: framework, Node version, root directory, linked repository and production branch, domains, the production deployment, and the most recent deployments with their state. Read only. Environment variables, deploy hooks, build commands and protection settings are never shown.`,
      schema: { project: z.string().describe('The project name as shown in Vercel, or its ID (prj_…)') },
      run: async (a, signal) => {
        try {
          const project = projectArg(a.project)
          const c = await open(signal)
          const p = obj(await request(c, `/v9/projects/${encodeURIComponent(project)}`, {}, { notFound: `Vercel found no project named “${project}” that this token can see.` }))
          const row = projectRow(p, c.grant.secrets, true)
          const prod = obj(row.production)
          return finish(`Vercel project ${row.name ?? project}${row.framework ? ` (${row.framework})` : ''}: production ${prod.state ? `is ${prod.state}` : 'has no deployment yet'}${prod.url ? ` at ${prod.url}` : ''}.`, { asOf: asOf(), project: row }, c.grant.secrets)
        } catch (e) {
          safe(e)
        }
      },
    },
    {
      name: `${prefix}_deployments`,
      description: `List Vercel deployments through ${who}, newest first: address, state (READY, ERROR, BUILDING, QUEUED, INITIALIZING, CANCELED, BLOCKED), production or preview, branch and commit, who made it, build time, and for failed ones Vercel's error code and message. Read only. Filter by project, state (for example ERROR for failed builds), branch, production only, or a first day. Pass "next" back as "before" for older ones. Use ${prefix}_diagnose on a failed one to see why.`,
      schema: {
        project: z.string().optional().describe('Only this project: its name or ID (prj_…)'),
        state: z.string().optional().describe('Only these states, comma separated: READY, ERROR, BUILDING, QUEUED, INITIALIZING, CANCELED, BLOCKED'),
        production: z.boolean().optional().describe('Only production deployments'),
        branch: z.string().optional().describe('Only deployments of this Git branch'),
        since: z.string().optional().describe('Only deployments made on or after this day, YYYY-MM-DD'),
        limit: z.number().int().min(1).max(VERCEL_LIMITS.listMax).optional().describe(`How many (default ${VERCEL_LIMITS.listDefault}, at most ${VERCEL_LIMITS.listMax})`),
        before: z.union([z.number(), z.string()]).optional().describe('The "next" value from an earlier call, for older deployments'),
      },
      run: async (a, signal) => {
        try {
          const params: Record<string, string> = { limit: String(limitOf(a.limit)) }
          const project = a.project === undefined || a.project === null || a.project === '' ? null : projectArg(a.project)
          if (typeof a.state === 'string' && a.state.trim()) {
            const states = a.state.split(/[\s,]+/).filter(Boolean).map((s) => s.toUpperCase())
            const bad = states.filter((s) => !(STATES as readonly string[]).includes(s))
            if (bad.length) throw new VercelError(`"state" can be ${STATES.join(', ')}; not ${clip(bad.join(', '), 60)}.`)
            params.state = [...new Set(states)].join(',')
          }
          if (a.production === true) params.target = 'production'
          if (typeof a.branch === 'string' && a.branch.trim()) {
            if (!BRANCH.test(a.branch.trim())) throw new VercelError('That is not a Git branch name.')
            params.branch = a.branch.trim()
          }
          const since = dayStamp(a.since, 'since')
          if (since !== null) params.since = String(since)
          if (a.before !== undefined && a.before !== null && a.before !== '') {
            const b = String(a.before).trim()
            if (!STAMP.test(b)) throw new VercelError('"before" must be the "next" value from an earlier call.')
            params.until = b
          }
          const c = await open(signal)
          let named: string | null = null
          if (project) {
            const p = await projectId(c, project)
            params.projectId = p.id
            named = p.name ?? project
          }
          const body = obj(await request(c, '/v7/deployments', params, { notFound: 'Vercel found no deployments for this.' }))
          let rows = arr(body.deployments).map((d) => deploymentRow(obj(d), c.grant.secrets))
          if (a.production === true) rows = rows.filter((r) => r.target === 'production')
          const nextRaw = obj(body.pagination).next
          const next = typeof nextRaw === 'number' && Number.isFinite(nextRaw) ? String(nextRaw) : typeof nextRaw === 'string' && STAMP.test(nextRaw) ? nextRaw : null
          const data: Json = { asOf: asOf(), deployments: rows }
          if (next) data.next = next
          const failed = rows.filter((r) => r.state === 'ERROR').length
          return finish(
            `${rows.length} deployment${rows.length === 1 ? '' : 's'}${named ? ` of ${named}` : ''}, newest first${rows.length ? ` (${statesNote(rows)})` : ''}.${failed ? ` ${failed} failed: use ${prefix}_diagnose with its id to see why.` : ''}${next ? ' Older ones are available: pass "next" as "before".' : ''}`,
            data,
            c.grant.secrets,
          )
        } catch (e) {
          safe(e)
        }
      },
    },
    {
      name: `${prefix}_deployment`,
      description: `Read one Vercel deployment through ${who} by its ID (dpl_…) or address: state, production or preview, project, branch and commit, aliases, regions, when it was built and how long it took, and for a failed one the error code, the step it failed in and Vercel's message. Read only. Use ${prefix}_diagnose to see the build log lines that explain a failure.`,
      schema: { deployment: z.string().describe('The deployment ID (dpl_…) or its address (….vercel.app)') },
      run: async (a, signal) => {
        try {
          const ref = deploymentArg(a.deployment)
          const c = await open(signal)
          const d = obj(await request(c, `/v13/deployments/${encodeURIComponent(ref)}`, {}, { notFound: NO_DEPLOYMENT }))
          const row = deploymentRow(d, c.grant.secrets)
          const project = obj(d.project)
          const detail = drop({
            ...row,
            project: str(project.name, 100) ?? row.project,
            projectId: id(d.projectId) ?? id(project.id),
            framework: str(project.framework, 40),
            aliases: arr(d.alias).map(host).filter((h): h is string => !!h).slice(0, VERCEL_LIMITS.aliases),
            regions: arr(d.regions).map((r) => id(r, /^[a-z0-9]{2,10}$/)).filter((r): r is string => !!r).slice(0, 10),
            source: str(d.source, 30),
            errorLink: typeof d.errorLink === 'string' && /^https:\/\/vercel\.com\/[A-Za-z0-9._~\/#-]{1,300}$/.test(d.errorLink) ? d.errorLink : null,
          })
          const err = obj(row.error)
          return finish(
            `Deployment ${row.id ?? ref}${detail.project ? ` of ${detail.project}` : ''} (${row.target}) is ${row.state ?? 'in an unknown state'}${err.code ? `: ${err.code}${err.step ? ` in ${err.step}` : ''}` : ''}.${row.state === 'ERROR' ? ` Use ${prefix}_diagnose to see the build log lines that explain it.` : ''}`,
            { asOf: asOf(), deployment: detail },
            c.grant.secrets,
          )
        } catch (e) {
          safe(e)
        }
      },
    },
    {
      name: `${prefix}_diagnose`,
      description: `Explain why a Vercel build failed, through ${who}: the deployment's state, Vercel's error code, failing step and message, the last command that ran, and the build log lines that point at the failure (the first few and the last ones, at most ${VERCEL_LIMITS.firstLines + VERCEL_LIMITS.lastLines + 1}), with anything that looks like a secret hidden. Never the whole log, never environment variables. Give a deployment, or a project to take its latest failed deployment, or nothing for the latest failed deployment of any project. Read only.`,
      schema: {
        deployment: z.string().optional().describe('The deployment ID (dpl_…) or its address'),
        project: z.string().optional().describe('A project name or ID: its latest failed deployment is diagnosed'),
      },
      run: async (a, signal) => {
        try {
          const given = a.deployment === undefined || a.deployment === null || a.deployment === '' ? null : deploymentArg(a.deployment)
          const project = given || a.project === undefined || a.project === null || a.project === '' ? null : projectArg(a.project)
          const c = await open(signal)
          let ref = given
          if (!ref) {
            const params: Record<string, string> = { state: 'ERROR', limit: '1' }
            if (project) params.projectId = (await projectId(c, project)).id
            const list = obj(await request(c, '/v7/deployments', params, { notFound: 'Vercel found no deployments for this.' }))
            const first = obj(arr(list.deployments)[0])
            ref = id(first.uid) ?? id(first.id)
            if (!ref) return finish(`No failed deployment${project ? ` of ${project}` : ''} was found.`, { asOf: asOf(), failed: null }, c.grant.secrets)
          }
          const d = obj(await request(c, `/v13/deployments/${encodeURIComponent(ref)}`, {}, { notFound: NO_DEPLOYMENT }))
          const row = deploymentRow(d, c.grant.secrets)
          const name = str(obj(d.project).name, 100) ?? (row.project as string | undefined) ?? null
          const state = row.state as string | undefined
          if (state === 'READY') {
            return finish(`Deployment ${row.id ?? ref}${name ? ` of ${name}` : ''} built and is READY${row.buildSeconds ? ` (built in ${row.buildSeconds} s)` : ''}: there is no failure to explain.`, { asOf: asOf(), deployment: row }, c.grant.secrets)
          }
          const events = await request(c, `/v3/deployments/${encodeURIComponent(String(row.id ?? ref))}/events`, { direction: 'backward', follow: '0', limit: String(VERCEL_LIMITS.events) }, { notFound: 'Vercel has no build log for this deployment.', events: true })
          const found = diagnose(events, c.grant.secrets)
          const err = obj(row.error)
          const going = state === 'BUILDING' || state === 'QUEUED' || state === 'INITIALIZING'
          const cause = err.code || err.message ? `${err.code ?? 'failed'}${err.step ? ` in ${err.step}` : ''}${err.message ? `: “${err.message}”` : ''}` : null
          const summary = [
            `Deployment ${row.id ?? ref}${name ? ` of ${name}` : ''} (${row.target}) is ${state ?? 'in an unknown state'}${going ? ' and still going, so the log may not be complete' : ''}${cause ? `, ${cause}` : ''}.`,
            found.lines.length ? `${found.errors} log line${found.errors === 1 ? '' : 's'} point at the failure; ${found.lines.length === found.errors ? 'all are' : 'the first and the last are'} shown, with secrets hidden.` : 'No log line points at a failure.',
            found.read >= VERCEL_LIMITS.events ? `Only the last ${VERCEL_LIMITS.events} log events were read.` : '',
          ]
            .filter(Boolean)
            .join(' ')
          return finish(summary, { asOf: asOf(), deployment: row, lastCommand: found.lastCommand, logLines: found.lines, warnings: found.warnings, linesRead: found.read }, c.grant.secrets)
        } catch (e) {
          safe(e)
        }
      },
    },
  ]
}

/**
 * Proves the values work with one real, safe read: the first project the token can see, in the team when one is set.
 * Throws a VercelError with a message safe to show.
 */
export async function testVercel(values: Record<string, string>, options: VercelOptions = {}): Promise<void> {
  try {
    const grant = grantOf(values || {})
    const c: Call = { fetch: options.fetch || ((url: string, init: RequestInit) => fetch(url, init)), timeoutMs: options.timeoutMs ?? VERCEL_LIMITS.timeoutMs, grant }
    const body = await request(c, '/v10/projects', { limit: '1' }, { notFound: grant.team ? 'Vercel found no such team for this token. Check the team ID.' : 'Vercel found nothing for this token.' })
    if (!Array.isArray(body) && !Array.isArray(obj(body).projects)) throw new VercelError('Vercel answered, but not with the list of projects expected.')
  } catch (e) {
    safe(e)
  }
}
