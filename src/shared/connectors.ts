// Connectors: outside services (GitHub, a database, a search engine, a folder) that every
// agent on the team can use, through the Model Context Protocol. Shared by the main process,
// which runs them, and the window, which sets them up.

/** How a connector is reached: a program run on this computer, or an address on the web. */
export interface ConnectorSpec {
  kind: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
}

export const SOCIAL_ENDPOINTS = {
  buffer: 'https://mcp.buffer.com/mcp',
  'meta-ads': 'https://mcp.facebook.com/ads',
} as const
export type SocialService = keyof typeof SOCIAL_ENDPOINTS
export type SocialAccess = 'read' | 'confirm'

/** Match the actual address, including a custom/imported connector. Never trust the display name. */
export function socialService(spec: ConnectorSpec): SocialService | undefined {
  if (spec.kind === 'stdio' || !spec.url) return
  try {
    const url = new URL(spec.url)
    if (url.hostname.replace(/\.$/, '') === 'mcp.buffer.com') return 'buffer'
    if (url.hostname.replace(/\.$/, '') !== 'mcp.facebook.com') return
    // Repeated slashes, case and percent-encoding must not turn the ads endpoint into an ordinary connector.
    let route = url.pathname
    try { route = decodeURIComponent(route) } catch { /* Keep the raw path. */ }
    if (/^\/ads(?:\/|$)/i.test(route.replace(/[\/]+/g, '/'))) return 'meta-ads'
  } catch { /* Not a usable service address. */ }
}

export interface ConnectorTest {
  channel?: string
  ok: boolean
  /** Discovery stopped at a page or tool limit, or a repeated cursor. */
  partial?: boolean
  /** The tools it offers, by name. */
  tools: string[]
  error?: string
  /** The service turned the connection away until someone signs in (OAuth). */
  needsSignIn?: boolean
  at: number
}

export type ConnectorSource = 'catalog' | 'claude-code' | 'codex' | 'desktop' | 'custom'

export interface Connector {
  id: string
  /** What people call it. */
  name: string
  /** The short name its tools go by: mcp__<slug>__<tool>. */
  slug: string
  blurb?: string
  spec: ConnectorSpec
  /** Which values in env and headers are secrets. They are kept encrypted and never sent to the window. */
  secrets: string[]
  enabled: boolean
  /** Which accounts' agents get it. 'all' includes accounts added later. */
  accounts: 'all' | string[]
  source: ConnectorSource
  catalogId?: string
  /** Ensemble's local policy for supported social services, independent of OAuth grants. */
  socialAccess?: SocialAccess
  test?: ConnectorTest
  /** The service's own sign-in (OAuth): client registration and tokens, sealed as one JSON string. Never sent to the window. */
  oauth?: string
  /** New with every change to the connection or its sign-in. */
  stamp?: string
  createdAt: number
}

/** What the window sees of a connector: everything but the secret values, which show as saved or not. */
export interface ConnectorView extends Omit<Connector, 'spec' | 'oauth'> {
  spec: ConnectorSpec
  /** Signed in to the service through its own sign-in page. */
  signedIn?: boolean
  /** For each secret: whether a value is saved. */
  saved: Record<string, boolean>
}

/** A connector found in another app's settings on this computer, ready to bring in. */
export interface FoundConnector {
  key: string
  name: string
  slug: string
  source: Exclude<ConnectorSource, 'catalog' | 'custom'>
  /** Where it was found, in words: "Claude Code (Main)". */
  where: string
  spec: ConnectorSpec
  /** Present when it is already set up in Ensemble. */
  added?: boolean
  /** A web address with no key, which usually means the service asks you to sign in once it is brought in. */
  mayNeedSignIn?: boolean
  /** A program that only runs inside the app it came from (Codex's own tools, for example). */
  appOnly?: boolean
}

export interface ConnectorInput {
  id?: string
  name: string
  slug?: string
  blurb?: string
  spec: ConnectorSpec
  /** A secret left empty keeps the value already saved. */
  secrets?: string[]
  enabled?: boolean
  accounts?: 'all' | string[]
  source: ConnectorSource
  catalogId?: string
  socialAccess?: SocialAccess
}

// ───────────── the catalog ─────────────

export interface CatalogField {
  key: string
  label: string
  placeholder?: string
  help?: string
  secret?: boolean
  /** A folder chosen with the folder picker. */
  folder?: boolean
  optional?: boolean
  /** Where to get the value. */
  link?: string
}

export interface CatalogEntry {
  id: string
  name: string
  slug: string
  blurb: string
  /** A word for the tile. */
  /** Native read-only integrations keep credentials inside Ensemble. */
  access?: 'google' | 'browser' | 'read' | 'review'
  group: 'Code' | 'Web' | 'Data' | 'Files' | 'Media' | 'Thinking' | 'Social'
  /** What it needs on this computer to run. */
  needs?: 'node' | 'uv'
  fields: CatalogField[]
  /** The connection, with {{field}} where a field's value goes. */
  spec: ConnectorSpec
  docs?: string
}

export const BUILT_INS = {
  'gemini-review': 'https://generativelanguage.googleapis.com',
  vercel: 'https://api.vercel.com',
  youtube: 'https://www.googleapis.com/youtube/v3',
  'youtube-public': 'https://www.googleapis.com/youtube/v3/',
} as const
export type BuiltIn = keyof typeof BUILT_INS
export function builtIn(id?: string): id is BuiltIn {
  return !!id && Object.hasOwn(BUILT_INS, id)
}

/** Google Colab: a program Ensemble runs once for the whole team (src/main/colab.ts), instead of once for every agent. */
export const COLAB = 'colab'
/** Offered to agents by Ensemble itself, next to the team tools, and not as a program or address of their own. */
export const teamServed = (id?: string): boolean => builtIn(id) || id === COLAB

export const CATALOG: CatalogEntry[] = [
  {
    id: 'buffer', name: 'Buffer', slug: 'buffer', group: 'Social',
    blurb: 'Draft and schedule posts for Instagram, Facebook, LinkedIn, X, TikTok, YouTube and other connected channels.',
    spec: { kind: 'http', url: SOCIAL_ENDPOINTS.buffer },
    fields: [], docs: 'https://buffer.com/mcp',
  },
  {
    id: 'meta-ads', name: 'Meta Ads', slug: 'meta_ads', group: 'Social',
    blurb: 'Review performance and manage Facebook and Instagram ads, audiences, campaigns and budgets.',
    spec: { kind: 'http', url: SOCIAL_ENDPOINTS['meta-ads'] },
    fields: [], docs: 'https://www.facebook.com/business/tools/ads-mcp-server',
  },
  {
    id: 'vercel', name: 'Vercel', slug: 'vercel', group: 'Code', access: 'read',
    blurb: 'Check projects, deployment status and failed builds.',
    fields: [
      { key: 'token', label: 'Vercel token', secret: true, link: 'https://vercel.com/account/tokens', help: 'Limit the token to the team you want to share. Ensemble only makes read requests.' },
      { key: 'team', label: 'Team ID', optional: true, placeholder: 'team_…' },
    ],
    spec: { kind: 'http', url: BUILT_INS.vercel, env: { VERCEL_TOKEN: '{{token}}', VERCEL_TEAM_ID: '{{team}}' } },
    docs: 'https://vercel.com/docs/rest-api',
  },
  {
    id: 'gemini-review', name: 'Gemini media review', slug: 'gemini_review', group: 'Media', access: 'review',
    blurb: 'Review public YouTube links, direct media links and attached files with sound. Your chat gets timestamped notes. Google API charges may apply.',
    fields: [{ key: 'key', label: 'Gemini API key', secret: true, link: 'https://aistudio.google.com/apikey',
      help: 'Separate from a Gemini sign-in. Only media you select for a message goes to Google. Connecting checks model access without starting a review.' }],
    spec: { kind: 'http', url: BUILT_INS['gemini-review'], env: { GEMINI_API_KEY: '{{key}}' } },
    docs: 'https://ai.google.dev/gemini-api/docs/video-understanding',
  },
  {
    id: 'youtube', name: 'YouTube', slug: 'youtube', group: 'Media', access: 'google',
    blurb: 'Sign in with Google to inspect your channel, uploads and video statistics.',
    fields: [{ key: 'client', label: 'Google Desktop app credentials', secret: true, link: 'https://console.cloud.google.com/apis/credentials', placeholder: 'Choose a JSON file or paste its contents', help: 'Create an OAuth client of type Desktop app. Download its JSON file. Only read access to YouTube is requested.' }],
    spec: { kind: 'http', url: BUILT_INS.youtube, env: { YOUTUBE_CLIENT_SECRET: '{{client}}' } },
    docs: 'https://developers.google.com/youtube/v3/guides/auth/installed-apps',
  },
  {
    id: 'youtube-public', name: 'YouTube Public', slug: 'youtube_public', group: 'Media', access: 'read',
    blurb: 'Research public channels by handle, compare uploads and find popular videos.',
    fields: [{ key: 'key', label: 'YouTube Data API key', secret: true, link: 'https://console.cloud.google.com/apis/credentials', help: 'Restrict the key to YouTube Data API v3. Public data only.' }],
    spec: { kind: 'http', url: BUILT_INS['youtube-public'], env: { YOUTUBE_API_KEY: '{{key}}' } },
    docs: 'https://developers.google.com/youtube/v3/getting-started',
  },
  {
    id: 'linear', name: 'Linear', slug: 'linear', group: 'Code', access: 'browser',
    blurb: 'Review issues, projects and milestones in read-only mode.', fields: [],
    spec: { kind: 'http', url: 'https://mcp.linear.app/mcp/readonly' }, docs: 'https://linear.app/docs/mcp',
  },
  {
    id: 'notion', name: 'Notion', slug: 'notion', group: 'Files', access: 'browser',
    blurb: 'Search pages and work with your workspace documents.', fields: [],
    spec: { kind: 'http', url: 'https://mcp.notion.com/mcp' }, docs: 'https://developers.notion.com/docs/get-started-with-mcp',
  },
  {
    id: 'figma', name: 'Figma', slug: 'figma', group: 'Media', access: 'browser',
    blurb: 'Bring design context, components and layouts into code.', fields: [],
    spec: { kind: 'http', url: 'https://mcp.figma.com/mcp' }, docs: 'https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/',
  },
  {
    id: 'sentry', name: 'Sentry', slug: 'sentry', group: 'Code', access: 'browser',
    blurb: 'Investigate production errors, issues and stack traces.', fields: [],
    spec: { kind: 'http', url: 'https://mcp.sentry.dev/mcp' }, docs: 'https://docs.sentry.io/product/sentry-mcp/',
  },
  {
    id: 'atlassian', name: 'Atlassian', slug: 'atlassian', group: 'Code', access: 'browser',
    blurb: 'Work with Jira issues and Confluence pages.', fields: [],
    spec: { kind: 'http', url: 'https://mcp.atlassian.com/v2/mcp' }, docs: 'https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/',
  },
  {
    id: 'github',
    name: 'GitHub',
    slug: 'github',
    blurb: 'Repositories, issues, pull requests and code search',
    group: 'Code',
    fields: [{ key: 'token', label: 'Personal access token', secret: true, placeholder: 'github_pat_…', link: 'https://github.com/settings/personal-access-tokens', help: 'A fine-grained token with access to the repositories the team should see.' }],
    spec: { kind: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer {{token}}' } },
    docs: 'https://github.com/github/github-mcp-server',
  },
  {
    id: 'context7',
    name: 'Context7',
    slug: 'context7',
    blurb: 'Up-to-date documentation for libraries and frameworks',
    group: 'Code',
    fields: [{ key: 'key', label: 'API key', secret: true, optional: true, help: 'Optional. Works without one, with lower limits.', link: 'https://context7.com/dashboard' }],
    spec: { kind: 'http', url: 'https://mcp.context7.com/mcp', headers: { CONTEXT7_API_KEY: '{{key}}' } },
    docs: 'https://github.com/upstash/context7',
  },
  {
    id: 'supabase',
    name: 'Supabase',
    slug: 'supabase',
    blurb: 'Databases, tables, migrations and edge functions',
    group: 'Data',
    needs: 'node',
    fields: [{ key: 'token', label: 'Access token', secret: true, placeholder: 'sbp_…', link: 'https://supabase.com/dashboard/account/tokens' }],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@supabase/mcp-server-supabase@latest'], env: { SUPABASE_ACCESS_TOKEN: '{{token}}' } },
    docs: 'https://github.com/supabase-community/supabase-mcp',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    slug: 'stripe',
    blurb: 'Customers, products, prices and payments',
    group: 'Data',
    needs: 'node',
    fields: [{ key: 'key', label: 'Secret key', secret: true, placeholder: 'sk_test_… or rk_…', link: 'https://dashboard.stripe.com/apikeys', help: 'A test key or a restricted key is safest.' }],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@stripe/mcp', '--tools=all'], env: { STRIPE_SECRET_KEY: '{{key}}' } },
    docs: 'https://github.com/stripe/agent-toolkit',
  },
  {
    id: 'brave-search',
    name: 'Brave Search',
    slug: 'brave',
    blurb: 'Web, news and image search',
    group: 'Web',
    needs: 'node',
    fields: [{ key: 'key', label: 'API key', secret: true, link: 'https://brave.com/search/api/' }],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@brave/brave-search-mcp-server'], env: { BRAVE_API_KEY: '{{key}}' } },
    docs: 'https://github.com/brave/brave-search-mcp-server',
  },
  {
    id: 'playwright',
    name: 'Playwright',
    slug: 'playwright',
    blurb: 'A scriptable browser for testing sites the team builds',
    group: 'Web',
    needs: 'node',
    fields: [],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'] },
    docs: 'https://github.com/microsoft/playwright-mcp',
  },
  {
    id: 'cloudflare-docs',
    name: 'Cloudflare docs',
    slug: 'cloudflare_docs',
    blurb: 'Search the Cloudflare documentation',
    group: 'Web',
    fields: [],
    spec: { kind: 'http', url: 'https://docs.mcp.cloudflare.com/mcp' },
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    slug: 'huggingface',
    blurb: 'Models, datasets, papers and Spaces',
    group: 'Data',
    fields: [{ key: 'token', label: 'Access token', secret: true, optional: true, link: 'https://huggingface.co/settings/tokens', help: 'Optional, for private models and higher limits.' }],
    spec: { kind: 'http', url: 'https://huggingface.co/mcp', headers: { Authorization: 'Bearer {{token}}' } },
  },
  {
    id: COLAB,
    name: 'Google Colab',
    slug: 'colab',
    blurb: 'A notebook on a computer at Google, with a GPU if your Colab has one: train models, render, run heavy scripts',
    group: 'Code',
    needs: 'uv',
    fields: [],
    // The commit of v1.0.2, as a download, so that Git is not needed. Its libraries are the ones there were when this was last tried, so that a newer one cannot break it.
    spec: { kind: 'stdio', command: 'uvx', args: ['--exclude-newer', '2026-12-22T00:00:00Z', '--from', 'https://github.com/googlecolab/colab-mcp/archive/b85ab6ec5206e06fdd289ff4ff3f9c4ee767b422.zip', 'colab-mcp'] },
    docs: 'https://github.com/googlecolab/colab-mcp',
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    slug: 'elevenlabs',
    blurb: 'Voices, speech and sound effects',
    group: 'Media',
    needs: 'uv',
    fields: [{ key: 'key', label: 'API key', secret: true, link: 'https://elevenlabs.io/app/settings/api-keys' }],
    spec: { kind: 'stdio', command: 'uvx', args: ['elevenlabs-mcp'], env: { ELEVENLABS_API_KEY: '{{key}}' } },
    docs: 'https://github.com/elevenlabs/elevenlabs-mcp',
  },
  {
    id: 'filesystem',
    name: 'A folder',
    slug: 'folder',
    blurb: 'Read and write files in one folder outside the project',
    group: 'Files',
    needs: 'node',
    fields: [{ key: 'path', label: 'Folder', folder: true }],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '{{path}}'] },
  },
  {
    id: 'memory',
    name: 'Knowledge graph',
    slug: 'graph',
    blurb: 'A memory of people, things and how they relate',
    group: 'Thinking',
    needs: 'node',
    fields: [],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'] },
  },
  {
    id: 'sequential-thinking',
    name: 'Step-by-step thinking',
    slug: 'thinking',
    blurb: 'Structured reasoning for hard problems',
    group: 'Thinking',
    needs: 'node',
    fields: [],
    spec: { kind: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'] },
  },
]

/** Puts field values into a catalog spec. A header or variable whose field was left empty is dropped. */
export function fillSpec(spec: ConnectorSpec, values: Record<string, string>): ConnectorSpec {
  const fill = (s: string): string => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k] ?? '')
  const map = (m?: Record<string, string>): Record<string, string> | undefined => {
    if (!m) return undefined
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(m)) {
      const empty = /\{\{(\w+)\}\}/.test(v) && !(v.match(/\{\{(\w+)\}\}/g) || []).some((t) => values[t.slice(2, -2)])
      if (!empty) out[k] = fill(v)
    }
    return Object.keys(out).length ? out : undefined
  }
  return { kind: spec.kind, command: spec.command, args: spec.args?.map(fill), env: map(spec.env), url: spec.url && fill(spec.url), headers: map(spec.headers) }
}

/** The env and header names that hold a catalog entry's secret fields. */
export function secretKeys(entry: CatalogEntry): string[] {
  const secret = new Set(entry.fields.filter((f) => f.secret).map((f) => f.key))
  const out: string[] = []
  for (const m of [entry.spec.env, entry.spec.headers]) for (const [k, v] of Object.entries(m || {})) if ([...v.matchAll(/\{\{(\w+)\}\}/g)].some((x) => secret.has(x[1]))) out.push(k)
  return out
}

/** A name its tools can go by: letters, digits and underscores. */
export const toSlug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'connector'

/** Names that look like they hold a secret, for connectors brought in from elsewhere. */
export const LOOKS_SECRET = /key|token|secret|password|pass|auth|cookie|credential/i

/** A program shipped inside another app's install (Codex's own tools): it only works when that app starts it. */
export function appOnly(spec: ConnectorSpec): boolean {
  return spec.kind === 'stdio' && /\\WindowsApps\\|[\\/]app[\\/]resources[\\/]/i.test(spec.command || '')
}
