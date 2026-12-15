import { z } from 'zod'
import { vercelTools, testVercel, hideSecrets, deploymentArg, VERCEL_LIMITS, type VercelFetch } from '../../src/main/vercel70'
import type { TeamTool, ToolOutput } from '../../src/main/providers/types'
import type { Ctx } from './ctx'

// The Vercel tools (src/main/vercel70.ts) against a fake transport: no network, no account, no token of anyone's.
// What is checked: tool names and schemas; that the credential is fetched when a tool runs and goes only into the
// Authorization header of GET requests to api.vercel.com; team scoping; inputs encoded or refused; redirects, errors,
// timeouts and oversized answers turned into safe messages; and that environment variables, deploy hooks, build
// commands and secrets in build logs never reach what an agent reads.
export default async function vercel70(c: Ctx): Promise<void> {
  const { check, same } = c
  const TOKEN = 'vtok_TESTTOKEN_abcdef123456'
  const NOW = Date.parse('2026-12-15T09:00:00Z')
  const day = 86_400_000

  // ───────────── what Vercel would send (shapes from the REST reference, values invented) ─────────────
  const PROJECT = {
    id: 'prj_abc123def456ghi789',
    name: 'northwind-shop',
    accountId: 'team_northwind1',
    framework: 'nextjs',
    nodeVersion: '22.x',
    rootDirectory: 'apps/web',
    createdAt: NOW - 90 * day,
    updatedAt: NOW - day,
    buildCommand: 'API_KEY=topsecretbuild next build',
    env: [{ key: 'STRIPE_SECRET_KEY', value: 'sk_live_ENVVALUE123456', type: 'encrypted', target: ['production'] }],
    passwordProtection: { deploymentType: 'all' },
    protectionBypass: { 'bypass-secret-xyz987': { scope: 'automation-bypass' } },
    crons: { definitions: [{ host: 'shop.example', path: '/api/cron?key=cronsecret42', schedule: '0 * * * *' }] },
    link: { type: 'github', org: 'northwind', repo: 'shop', productionBranch: 'main', deployHooks: [{ name: 'hook', url: 'https://api.vercel.com/v1/integrations/deploy/prj_x/HOOKSECRET123' }] },
    alias: [{ domain: 'shop.northwind.example', redirect: null }, { domain: 'northwind-shop.vercel.app' }],
    targets: { production: { id: 'dpl_prod111111', url: 'northwind-shop-abc.vercel.app', readyState: 'READY', createdAt: NOW - 2 * day } },
    latestDeployments: [
      { uid: 'dpl_err222222', url: 'northwind-shop-err.vercel.app', readyState: 'ERROR', createdAt: NOW - 3600_000, target: null, meta: { githubCommitRef: 'feature/cart', githubCommitSha: '0123456789abcdef0123', githubCommitMessage: 'Add cart (token=ghp_ABCDEFGHIJKLMNOPQRSTUVWX123456)' } },
    ],
  }
  const READY = { uid: 'dpl_prod111111', name: 'northwind-shop', url: 'northwind-shop-abc.vercel.app', created: NOW - 2 * day, readyState: 'READY', state: 'READY', target: 'production', buildingAt: NOW - 2 * day, ready: NOW - 2 * day + 42_000, creator: { uid: 'u1', username: 'ada' }, inspectorUrl: 'https://vercel.com/northwind/northwind-shop/dpl_prod111111', meta: { githubCommitRef: 'main', githubCommitSha: 'fedcba9876543210fedc', githubCommitMessage: 'Release 1.4' } }
  const FAILED = {
    uid: 'dpl_err222222',
    id: 'dpl_err222222',
    name: 'northwind-shop',
    url: 'northwind-shop-err.vercel.app',
    createdAt: NOW - 3600_000,
    buildingAt: NOW - 3590_000,
    readyState: 'ERROR',
    target: null,
    errorCode: 'BUILD_FAILED',
    errorStep: 'build',
    errorMessage: `Command "npm run build" exited with 1 (auth token ${TOKEN})`,
    errorLink: 'https://vercel.com/docs/errors/build-failed',
    alias: ['northwind-shop-git-feature-cart.vercel.app'],
    regions: ['iad1'],
    env: ['SECRET_ENV_IN_DEPLOYMENT'],
    build: { env: ['BUILD_ENV_SECRET'] },
    lambdas: [{ id: 'lambda1', entrypoint: 'LAMBDA_ENTRY_SECRET' }],
    project: { id: 'prj_abc123def456ghi789', name: 'northwind-shop', framework: 'nextjs' },
    creator: { uid: 'u2', username: 'ben' },
    meta: { githubCommitRef: 'feature/cart', githubCommitSha: '0123456789abcdef0123', githubCommitMessage: 'Add cart' },
  }
  const BUILDING = { uid: 'dpl_bld333333', name: 'northwind-shop', url: 'northwind-shop-bld.vercel.app', created: NOW - 60_000, readyState: 'BUILDING', target: null }
  const letters = (n: number): string => String.fromCharCode(97 + (n % 26)) + String.fromCharCode(97 + Math.floor(n / 26))
  const EVENTS = [
    { type: 'command', created: NOW - 3590_000, payload: { text: 'Running "npm run build"', serial: '0001' } },
    { type: 'stdout', created: NOW - 3589_000, payload: { text: 'Cloning github.com/northwind/shop (Branch: feature/cart, Commit: 0123456)', serial: '0002' } },
    { type: 'stdout', created: NOW - 3588_000, payload: { text: 'DATABASE_URL=postgres://admin:hunter2pass@db.example.com:5432/shop could not connect', serial: '0003' } },
    { type: 'stdout', created: NOW - 3587_000, payload: { text: 'warn  - You are using an older Next.js', serial: '0004' } },
    { type: 'stderr', created: NOW - 3586_000, payload: { text: "\u001b[31mType error: Property 'price' does not exist on type 'Item'.\u001b[39m", serial: '0005' } },
    { type: 'stderr', created: NOW - 3585_000, payload: { text: 'Error: request failed with Authorization: Bearer abcdefghijklmnop1234', serial: '0006' } },
    { type: 'stderr', created: NOW - 3584_000, payload: { text: 'Failed: registry token=TOKEN_SECRET_VALUE_9999 was refused', serial: '0007' } },
    { type: 'stderr', created: NOW - 3583_000, payload: { text: 'Error: AWS key AKIAABCDEFGHIJKLMNOP is invalid', serial: '0008' } },
    { type: 'stderr', created: NOW - 3582_000, payload: { text: 'Error: session eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U expired', serial: '0009' } },
    { type: 'stderr', created: NOW - 3581_000, payload: { text: `Error: VERCEL_TOKEN ${TOKEN} printed by a script`, serial: '0010' } },
    ...Array.from({ length: 60 }, (_, i) => ({ type: 'stderr', created: NOW - 3500_000 + i, payload: { text: `Error: Cannot find module 'pkg-${letters(i)}'`, serial: `01${String(i).padStart(2, '0')}` } })),
    { type: 'stderr', created: NOW - 3400_000, payload: { text: 'npm ERR! code ELIFECYCLE', serial: '0200' } },
    { type: 'exit', created: NOW - 3399_000, payload: { text: 'Command "npm run build" exited with 1', serial: '0201' } },
  ].reverse() // newest first, as asked for with direction=backward

  // ───────────── the fake transport ─────────────
  type Seen = { url: URL; init: RequestInit }
  const everything: Seen[] = []
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
  const vercel = (route?: (u: URL, init: RequestInit) => Response | Promise<Response>): { fetch: VercelFetch; seen: Seen[] } => {
    const seen: Seen[] = []
    return {
      seen,
      fetch: async (url, init) => {
        const u = new URL(url)
        seen.push({ url: u, init })
        everything.push({ url: u, init })
        if (route) return route(u, init)
        const p = u.pathname
        if (p === '/v10/projects') return json({ projects: [PROJECT], pagination: { count: 1, next: 1765000000000 } })
        if (p === '/v9/projects/northwind-shop' || p === '/v9/projects/prj_abc123def456ghi789') return json(PROJECT)
        if (p === '/v7/deployments') {
          const state = u.searchParams.get('state')
          const list = state === 'ERROR' ? [FAILED] : [BUILDING, FAILED, READY]
          return json({ deployments: list, pagination: { count: list.length, next: 1764900000000, prev: null } })
        }
        if (p === '/v13/deployments/dpl_err222222' || p === '/v13/deployments/northwind-shop-err.vercel.app') return json(FAILED)
        if (p === '/v13/deployments/dpl_prod111111') return json(READY)
        if (p === '/v3/deployments/dpl_err222222/events') return json(EVENTS)
        return json({ error: { code: 'not_found', message: 'Not found' } }, 404)
      },
    }
  }
  let asked = 0
  let values: Record<string, string> = { VERCEL_TOKEN: TOKEN }
  const get = async (): Promise<Record<string, string>> => {
    asked++
    return { ...values }
  }
  const said = (o: string | ToolOutput): string => (typeof o === 'string' ? o : o.text)
  const run = async (tool: TeamTool | undefined, a: Record<string, unknown>, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> => {
    try {
      return { ok: true, text: said(await (tool as TeamTool).run(a, signal)) }
    } catch (e) {
      return { ok: false, text: `${(e as Error).name}: ${(e as Error).message}` }
    }
  }
  const SECRETS = [TOKEN, 'sk_live_ENVVALUE123456', 'HOOKSECRET123', 'topsecretbuild', 'bypass-secret-xyz987', 'cronsecret42', 'SECRET_ENV_IN_DEPLOYMENT', 'BUILD_ENV_SECRET', 'LAMBDA_ENTRY_SECRET', 'hunter2pass', 'TOKEN_SECRET_VALUE_9999', 'abcdefghijklmnop1234', 'AKIAABCDEFGHIJKLMNOP', 'eyJhbGciOiJIUzI1NiJ9', 'ghp_ABCDEFGHIJKLMNOPQRSTUVWX123456']
  const leaks = (text: string): string[] => SECRETS.filter((s) => text.includes(s))
  const tools = (fetch: VercelFetch, slug = 'vercel', opts: { timeoutMs?: number } = {}): Record<string, TeamTool> =>
    Object.fromEntries(vercelTools(slug, get, { fetch, now: () => new Date(NOW), ...opts }).map((t) => [t.name.replace(/^.*?_(projects|project|deployments|deployment|diagnose)$/, '$1'), t]))

  // ───────────── names and schemas ─────────────
  const made = vercelTools('vercel', get, { fetch: vercel().fetch })
  same('the tools are named with the account slug', made.map((t) => t.name), ['vercel_projects', 'vercel_project', 'vercel_deployments', 'vercel_deployment', 'vercel_diagnose'])
  same('making the tools does not fetch the credential', asked, 0)
  const odd = vercelTools('Vercel Team-A (work)', get).map((t) => t.name)
  check('an odd slug becomes a short, safe prefix', odd.every((n) => /^[a-z0-9_]{1,64}$/.test(n) && n.startsWith('vercel_team_a_work_')) && new Set(odd).size === odd.length, odd.join(', '))
  check('two accounts do not collide', vercelTools('vercel_2', get).every((t) => !made.some((m) => m.name === t.name)))
  check('every tool has a zod schema and a description saying it is read only', made.every((t) => z.object(t.schema).safeParse({}).success !== undefined && /Read only/.test(t.description)))
  check('the required inputs are required', !z.object(made[1].schema).safeParse({}).success && !z.object(made[3].schema).safeParse({}).success && z.object(made[4].schema).safeParse({}).success)

  // ───────────── projects ─────────────
  const v1 = vercel()
  const t1 = tools(v1.fetch)
  const projects = await run(t1.projects, {})
  const r0 = v1.seen[0]
  const headers = (r0?.init.headers || {}) as Record<string, string>
  check('projects: a GET to https://api.vercel.com/v10/projects with the token only in the Authorization header', projects.ok && r0.url.origin === 'https://api.vercel.com' && r0.url.pathname === '/v10/projects' && r0.init.method === 'GET' && headers.Authorization === `Bearer ${TOKEN}` && !r0.url.toString().includes(TOKEN), r0 ? r0.url.toString() : projects.text)
  check('redirects are refused at the transport, cookies and referrer are not sent', r0?.init.redirect === 'error' && r0?.init.credentials === 'omit' && r0?.init.referrerPolicy === 'no-referrer')
  same('the credential is fetched when the tool runs', asked, 1)
  check('projects: name, framework, repository, production address and latest deployment', /northwind-shop/.test(projects.text) && /"framework":"nextjs"/.test(projects.text) && /"repo":"northwind\/shop"/.test(projects.text) && /https:\/\/northwind-shop-abc\.vercel\.app/.test(projects.text) && /"state":"ERROR"/.test(projects.text), projects.text.slice(0, 400))
  same('projects: no environment variable, hook, build command, bypass or cron secret', leaks(projects.text), [])
  check('projects: env, passwordProtection and buildCommand are not even named', !/"env"|passwordProtection|buildCommand|deployHooks|protectionBypass|crons/.test(projects.text))
  check('projects: the next page is offered as a cursor', /"next":"1765000000000"/.test(projects.text) && /pass "next" as "cursor"/.test(projects.text))
  const more = await run(t1.projects, { search: 'north wind', limit: 500, cursor: '1765000000000' })
  const q = v1.seen[1]?.url.searchParams
  check('projects: search, limit (capped at 100) and cursor are passed as encoded query values', more.ok && q?.get('search') === 'north wind' && q?.get('limit') === '100' && q?.get('from') === '1765000000000' && v1.seen[1].url.search.includes('search=north+wind'), v1.seen[1]?.url.search)
  const badCursor = await run(t1.projects, { cursor: 'x&teamId=team_evil' })
  check('projects: a cursor this tool did not give out is refused before any request', !badCursor.ok && /cursor/.test(badCursor.text) && v1.seen.length === 2, badCursor.text)

  // A changed token counts at once; a broken connection is told plainly; no token means no request.
  values = { VERCEL_TOKEN: 'vtok_ROTATED_zyxwv98765' }
  await run(t1.projects, {})
  check('a new token is used on the very next run', ((v1.seen[2]?.init.headers || {}) as Record<string, string>).Authorization === 'Bearer vtok_ROTATED_zyxwv98765')
  values = { VERCEL_TOKEN: TOKEN }
  const before = v1.seen.length
  const gone = await run(tools(v1.fetch, 'vercel').projects, {}).then(async () => {
    const broken = vercelTools('vercel', async () => {
      throw new Error('The connection changed. Ask the user to check Connectors.')
    }, { fetch: v1.fetch })
    return run(broken[0], {})
  })
  check('a connection that changed is said so, and nothing is asked of Vercel', !gone.ok && /not available: The connection changed/.test(gone.text) && v1.seen.length === before + 1, gone.text)
  const none = await run(vercelTools('vercel', async () => ({ VERCEL_TEAM_ID: 'team_abc' }), { fetch: v1.fetch })[0], {})
  check('no token: a safe message and no request', !none.ok && /has no token/.test(none.text) && v1.seen.length === before + 1, none.text)

  // ───────────── team scoping ─────────────
  const teamFor = async (team: string): Promise<{ ok: boolean; text: string; q?: URLSearchParams }> => {
    const v = vercel()
    const r = await run(vercelTools('vercel', async () => ({ VERCEL_TOKEN: TOKEN, VERCEL_TEAM_ID: team }), { fetch: v.fetch })[0], {})
    return { ...r, q: v.seen[0]?.url.searchParams }
  }
  const byId = await teamFor('team_abc123XYZ')
  const bySlug = await teamFor('northwind-labs')
  const blank = await teamFor('')
  const template = await teamFor('{{team}}')
  const wrong = await teamFor('team id; drop')
  check('a team ID is sent as teamId, a team slug as slug, a blank or unfilled one not at all', byId.q?.get('teamId') === 'team_abc123XYZ' && !byId.q?.has('slug') && bySlug.q?.get('slug') === 'northwind-labs' && !bySlug.q?.has('teamId') && !blank.q?.has('teamId') && !blank.q?.has('slug') && !template.q?.has('teamId') && !template.q?.has('slug'))
  check('a team that is neither is refused before any request', !wrong.ok && /team ID \(team_…\) or a team slug/.test(wrong.text) && !wrong.q, wrong.text)

  // ───────────── one project ─────────────
  const v2 = vercel()
  const t2 = tools(v2.fetch)
  const project = await run(t2.project, { project: 'northwind-shop' })
  check('project: /v9/projects/{name}, with domains, Node version, root directory and recent deployments', project.ok && v2.seen[0].url.pathname === '/v9/projects/northwind-shop' && /shop\.northwind\.example/.test(project.text) && /"nodeVersion":"22\.x"/.test(project.text) && /"rootDirectory":"apps\/web"/.test(project.text) && /"recent":\[/.test(project.text), project.text.slice(0, 400))
  same('project: no secret of any kind', leaks(project.text), [])
  check("project: a commit message's token is hidden but the message stays", /Add cart \(token=\[hidden\]\)/.test(project.text), project.text)
  const sneaky = await Promise.all(['../v2/user', 'shop?teamId=team_evil', 'a/b', '', 'x'.repeat(101)].map((p) => run(t2.project, { project: p })))
  check('project: names that could change the address are refused before any request', sneaky.every((r) => !r.ok) && v2.seen.length === 1, sneaky.map((r) => r.text).join(' | '))
  const dots = await run(t2.project, { project: '..' })
  check('project: ".." cannot climb out of the path', !dots.ok && v2.seen.length === 1, dots.text)

  // ───────────── deployments ─────────────
  const v3 = vercel()
  const t3 = tools(v3.fetch)
  const deps = await run(t3.deployments, { project: 'northwind-shop', state: 'error, ready', branch: 'feature/cart', since: '2026-12-01', before: 1765000000000, production: true, limit: 5 })
  const dq = v3.seen[1]?.url.searchParams
  check('deployments: a project name is looked up for its ID, then /v7/deployments is asked with every filter', deps.ok && v3.seen[0].url.pathname === '/v9/projects/northwind-shop' && v3.seen[1].url.pathname === '/v7/deployments' && dq?.get('projectId') === 'prj_abc123def456ghi789' && dq?.get('state') === 'ERROR,READY' && dq?.get('branch') === 'feature/cart' && dq?.get('since') === String(Date.parse('2026-12-01T00:00:00Z')) && dq?.get('until') === '1765000000000' && dq?.get('target') === 'production' && dq?.get('limit') === '5', v3.seen.map((s) => s.url.pathname + s.url.search).join(' '))
  check('deployments: production only keeps production rows', /dpl_prod111111/.test(deps.text) && !/dpl_err222222/.test(deps.text), deps.text.slice(0, 300))
  const all = await run(t3.deployments, {})
  check('deployments: state, target, branch, commit, who, build time, error code and message, inspector link', /"state":"BUILDING"/.test(all.text) && /"target":"preview"/.test(all.text) && /"branch":"feature\/cart"/.test(all.text) && /"sha":"0123456789ab"/.test(all.text) && /"by":"ada"/.test(all.text) && /"buildSeconds":42/.test(all.text) && /"code":"BUILD_FAILED"/.test(all.text) && /https:\/\/vercel\.com\/northwind\/northwind-shop\/dpl_prod111111/.test(all.text), all.text.slice(0, 600))
  check('deployments: the summary counts the states and points at the diagnosis', /1 BUILDING, 1 ERROR, 1 READY/.test(all.text) && /1 failed: use vercel_diagnose/.test(all.text) && /"next":"1764900000000"/.test(all.text), all.text.split('\n')[0])
  same("deployments: Vercel's error message is shown without the token in it", leaks(all.text), [])
  const asks = v3.seen.length
  const badState = await run(t3.deployments, { state: 'FAILED' })
  const badBefore = await run(t3.deployments, { before: 'tomorrow' })
  const badSince = await run(t3.deployments, { since: '15/12/2026' })
  const badBranch = await run(t3.deployments, { branch: 'main&teamId=x' })
  check('deployments: a state, page, day or branch that is not valid is refused before any request', [badState, badBefore, badSince, badBranch].every((r) => !r.ok) && v3.seen.length === asks && /READY, ERROR/.test(badState.text), [badState, badBefore, badSince, badBranch].map((r) => r.text).join(' | '))

  // ───────────── one deployment ─────────────
  const v4 = vercel()
  const t4 = tools(v4.fetch)
  const dep = await run(t4.deployment, { deployment: 'dpl_err222222' })
  check('deployment: /v13/deployments/{id} with state, step, code, aliases, regions and project', dep.ok && v4.seen[0].url.pathname === '/v13/deployments/dpl_err222222' && /is ERROR: BUILD_FAILED in build/.test(dep.text) && /"regions":\["iad1"\]/.test(dep.text) && /northwind-shop-git-feature-cart\.vercel\.app/.test(dep.text) && /"projectId":"prj_abc123def456ghi789"/.test(dep.text) && /docs\/errors\/build-failed/.test(dep.text), dep.text.slice(0, 500))
  same('deployment: no env, build env, functions or token', leaks(dep.text), [])
  check('deployment: env, build and lambdas are not even named', !/"env":|"build":|lambdas/.test(dep.text))
  const byUrl = await run(t4.deployment, { deployment: 'https://northwind-shop-err.vercel.app/checkout?x=1' })
  check('deployment: an address with a path is read as its host name', byUrl.ok && v4.seen[1].url.pathname === '/v13/deployments/northwind-shop-err.vercel.app', v4.seen[1]?.url.pathname)
  same('deployment references are read strictly', ['dpl_err222222', 'Northwind-Shop-err.vercel.app', 'northwind-shop-err.vercel.app/x'].map((s) => deploymentArg(s)), ['dpl_err222222', 'northwind-shop-err.vercel.app', 'northwind-shop-err.vercel.app'])
  const wrongRefs = await Promise.all(['https://user:pass@x.vercel.app', 'not a host', '../../v2/user', 'localhost'].map((d) => run(t4.deployment, { deployment: d })))
  check('deployment: credentials in a link, spaces and paths are refused before any request', wrongRefs.every((r) => !r.ok) && v4.seen.length === 2, wrongRefs.map((r) => r.text).join(' | '))

  // ───────────── diagnosis ─────────────
  const v5 = vercel()
  const t5 = tools(v5.fetch)
  const diag = await run(t5.diagnose, { deployment: 'dpl_err222222' })
  const ev = v5.seen[1]?.url
  check('diagnose: reads the deployment, then the build log once, newest first, without following', diag.ok && v5.seen[0].url.pathname === '/v13/deployments/dpl_err222222' && ev?.pathname === '/v3/deployments/dpl_err222222/events' && ev.searchParams.get('follow') === '0' && ev.searchParams.get('direction') === 'backward' && ev.searchParams.get('limit') === String(VERCEL_LIMITS.events) && v5.seen.length === 2, v5.seen.map((s) => s.url.toString()).join(' '))
  check('diagnose: the summary gives the state, the code, the step and the message', /is ERROR, BUILD_FAILED in build: “Command "npm run build" exited with 1/.test(diag.text), diag.text.split('\n')[0])
  check('diagnose: the lines that matter are kept, in the order they were written', /Type error: Property 'price' does not exist on type 'Item'\./.test(diag.text) && /npm ERR! code ELIFECYCLE/.test(diag.text) && diag.text.indexOf('Type error') < diag.text.indexOf('npm ERR!'), diag.text.slice(-700))
  check('diagnose: the last command and the warnings are reported', /"lastCommand":"Running \\"npm run build\\""/.test(diag.text) && /"warnings":1/.test(diag.text))
  same('diagnose: no secret from the log, the error message or the connection', leaks(diag.text), [])
  check('diagnose: lines that do not point at the failure, and colour codes, are left out', !/Cloning github/.test(diag.text) && !diag.text.includes('\u001b') && !/\\u001b/.test(diag.text))
  const shown = (JSON.parse(diag.text.slice(diag.text.indexOf('\n') + 1)) as { logLines: string[] }).logLines
  check('diagnose: never the whole log — the first and the last lines that matter, with a count of the rest', shown.length === VERCEL_LIMITS.firstLines + VERCEL_LIMITS.lastLines + 1 && shown.some((l) => /more lines like these/.test(l)) && shown.every((l) => l.length <= VERCEL_LIMITS.line), `${shown.length} lines`)
  check('diagnose: hidden values are marked, so the line still reads', shown.some((l) => /DATABASE_URL=\[hidden\] could not connect/.test(l)) && shown.some((l) => /Authorization: \[hidden\]/.test(l)) && shown.some((l) => /token=\[hidden\] was refused/.test(l)) && shown.some((l) => /AWS key \[hidden\] is invalid/.test(l)), shown.slice(0, 10).join(' | '))

  const v6 = vercel()
  const latest = await run(tools(v6.fetch).diagnose, { project: 'northwind-shop' })
  check("diagnose: a project's latest failed deployment is found first (state=ERROR, limit=1)", latest.ok && v6.seen.map((s) => s.url.pathname).join(' ') === '/v9/projects/northwind-shop /v7/deployments /v13/deployments/dpl_err222222 /v3/deployments/dpl_err222222/events' && v6.seen[1].url.searchParams.get('state') === 'ERROR' && v6.seen[1].url.searchParams.get('limit') === '1' && v6.seen[1].url.searchParams.get('projectId') === 'prj_abc123def456ghi789', v6.seen.map((s) => s.url.pathname + s.url.search).join(' '))
  const v7 = vercel()
  const fine = await run(tools(v7.fetch).diagnose, { deployment: 'dpl_prod111111' })
  check('diagnose: a deployment that built is said so, and its log is not read', fine.ok && /is READY \(built in 42 s\): there is no failure to explain/.test(fine.text) && v7.seen.length === 1, fine.text.split('\n')[0])
  const v8 = vercel((u) => (u.pathname === '/v7/deployments' ? json({ deployments: [], pagination: { count: 0, next: null } }) : json({}, 404)))
  const nothing = await run(tools(v8.fetch).diagnose, {})
  check('diagnose: nothing failed, nothing to read', nothing.ok && /No failed deployment was found/.test(nothing.text) && v8.seen.length === 1 && !v8.seen[0].url.searchParams.has('projectId'), nothing.text)
  const v9 = vercel((u) => {
    if (u.pathname.startsWith('/v13/')) return json(FAILED)
    const ndjson = EVENTS.slice(-3).map((e) => JSON.stringify(e)).join('\n') + '\nnot json\n'
    return new Response(ndjson, { status: 200, headers: { 'content-type': 'application/stream+json' } })
  })
  const streamed = await run(tools(v9.fetch).diagnose, { deployment: 'dpl_err222222' })
  check('diagnose: a log sent as one JSON object per line is read too', streamed.ok && /Running \\"npm run build\\"/.test(streamed.text) && /"linesRead":3/.test(streamed.text), streamed.text.slice(0, 300))

  // ───────────── when things go wrong ─────────────
  const once = async (route: (u: URL, init: RequestInit) => Response | Promise<Response>, opts: { timeoutMs?: number; team?: string } = {}, a: Record<string, unknown> = {}, signal?: AbortSignal): Promise<{ ok: boolean; text: string; calls: number }> => {
    const v = vercel(route)
    const list = vercelTools('vercel', async () => ({ VERCEL_TOKEN: TOKEN, ...(opts.team ? { VERCEL_TEAM_ID: opts.team } : {}) }), { fetch: v.fetch, timeoutMs: opts.timeoutMs })
    const r = await run(list[0], a, signal)
    return { ...r, calls: v.seen.length }
  }
  const redirect = await once(() => new Response(null, { status: 302, headers: { location: 'https://evil.example/steal' } }))
  check('a redirect is refused and not followed', !redirect.ok && /redirect, which is refused/.test(redirect.text) && redirect.calls === 1, redirect.text)
  const thrown = await once(() => {
    throw new TypeError(`fetch failed: redirect to https://evil.example/?t=${TOKEN}`)
  })
  check('a transport failure (as fetch reports a refused redirect) says so without its details', !thrown.ok && /Could not reach Vercel/.test(thrown.text) && !leaks(thrown.text).length, thrown.text)
  const echo = { error: { code: 'forbidden', message: `Not authorized: token ${TOKEN} lacks scope` } }
  const e401 = await once(() => json(echo, 401))
  const e403 = await once(() => json(echo, 403), { team: 'team_abc123' })
  const e404 = await once(() => json({ error: { code: 'not_found', message: 'Not found' } }, 404), {}, {})
  const e429 = await once(() => json({ error: { code: 'rate_limited', message: 'Too many', limit: { remaining: 0, reset: 1 } } }, 429))
  const e500 = await once(() => new Response('<html>oops</html>', { status: 502 }))
  check('401: the token was not accepted, make a new one', !e401.ok && /did not accept the token/.test(e401.text))
  // What api.vercel.com really answered to a made-up token on 2026-12-15: 403 {"error":{"code":"forbidden","message":"Not authorized","invalidToken":true}}.
  const invalid = await once(() => json({ error: { code: 'forbidden', message: 'Not authorized', invalidToken: true } }, 403))
  check('403 with invalidToken (what Vercel sends for a bad token): the token was not accepted', !invalid.ok && /did not accept the token/.test(invalid.text), invalid.text)
  check('403 with a team: says the token or the team ID is the problem', !e403.ok && /not allowed to read this for the team set on this connection/.test(e403.text) && /team ID/.test(e403.text))
  check('404, 429 and 5xx get plain messages', /found no projects/.test(e404.text) && /limiting requests/.test(e429.text) && /having trouble \(HTTP 502\)/.test(e500.text), [e404.text, e429.text, e500.text].join(' | '))
  same('an error never carries the token, even when Vercel echoes it', [e401, e403, e404, e429, e500].flatMap((r) => leaks(r.text)), [])
  check("Vercel's own words are passed on with the token hidden", /Vercel said: “Not authorized: token \[hidden\] lacks scope”/.test(e403.text), e403.text)
  const t0 = Date.now()
  // A real request holds a socket open; this fake holds a timer instead, so the test process waits for the time limit.
  const slow = await once((_, init) => new Promise<Response>((_, reject) => {
    const hold = setTimeout(() => reject(new Error('the time limit never came')), 5000)
    init.signal?.addEventListener('abort', () => (clearTimeout(hold), reject(new DOMException('aborted', 'AbortError'))))
  }), { timeoutMs: 120 })
  check('a request that does not answer is given up on in time', !slow.ok && /did not answer within/.test(slow.text) && Date.now() - t0 < 3000, `${slow.text} (${Date.now() - t0} ms)`)
  const stop = new AbortController()
  stop.abort()
  const stopped = await once(() => json({ projects: [] }), {}, {}, stop.signal)
  check('a stopped run asks nothing', !stopped.ok && /Stopped before Vercel was asked/.test(stopped.text) && stopped.calls === 0, stopped.text)
  const huge = await once(() => new Response('[' + '"x",'.repeat(600_000) + '"x"]', { status: 200 }))
  check('an answer larger than the limit is refused', !huge.ok && /larger than 2 MB/.test(huge.text), huge.text)
  const notJson = await once(() => new Response('<html>hello</html>', { status: 200, headers: { 'content-type': 'text/html' } }))
  check('an answer that is not JSON is refused', !notJson.ok && /not the JSON expected/.test(notJson.text), notJson.text)
  const many = await once(() => json({ projects: Array.from({ length: 100 }, (_, i) => ({ ...PROJECT, id: `prj_many${String(i).padStart(4, '0')}abcdef`, name: `project-${i}-${'n'.repeat(90)}` })) }), {}, { limit: 100 })
  check('a long answer is cut to a bounded size, and says so', many.ok && many.text.length <= VERCEL_LIMITS.output + 80 && /Cut at/.test(many.text), `${many.text.length} characters`)
  same('a long answer still carries no secret', leaks(many.text), [])

  // ───────────── the connection test ─────────────
  const tv = vercel()
  let tested = ''
  await testVercel({ VERCEL_TOKEN: TOKEN, VERCEL_TEAM_ID: 'team_abc123' }, { fetch: tv.fetch }).then(
    () => (tested = 'ok'),
    (e) => (tested = (e as Error).message),
  )
  check('testVercel: one safe read of a single project, in the team', tested === 'ok' && tv.seen.length === 1 && tv.seen[0].url.pathname === '/v10/projects' && tv.seen[0].url.searchParams.get('limit') === '1' && tv.seen[0].url.searchParams.get('teamId') === 'team_abc123' && tv.seen[0].init.method === 'GET', tested)
  const fails = async (vals: Record<string, string>, route?: (u: URL) => Response): Promise<{ message: string; calls: number }> => {
    const v = vercel(route)
    try {
      await testVercel(vals, { fetch: v.fetch })
      return { message: 'RESOLVED', calls: v.seen.length }
    } catch (e) {
      return { message: `${(e as Error).name}: ${(e as Error).message}`, calls: v.seen.length }
    }
  }
  const bad = await fails({ VERCEL_TOKEN: TOKEN }, () => json(echo, 401))
  const noTok = await fails({})
  const spaces = await fails({ VERCEL_TOKEN: 'two words here' })
  const shape = await fails({ VERCEL_TOKEN: TOKEN }, () => json({ hello: 'world' }))
  const team404 = await fails({ VERCEL_TOKEN: TOKEN, VERCEL_TEAM_ID: 'team_nope' }, () => json({ error: { code: 'not_found', message: 'Team not found' } }, 404))
  check('testVercel: a refused token throws a safe VercelError', /^VercelError: Vercel did not accept the token/.test(bad.message) && !leaks(bad.message).length, bad.message)
  check('testVercel: no token, or one that cannot be a token, throws before any request', /has no token/.test(noTok.message) && noTok.calls === 0 && /characters a token cannot have/.test(spaces.message) && spaces.calls === 0, `${noTok.message} | ${spaces.message}`)
  check('testVercel: an answer of the wrong shape, or an unknown team, fails', /not with the list of projects/.test(shape.message) && /no such team/.test(team404.message), `${shape.message} | ${team404.message}`)

  // ───────────── over the whole run ─────────────
  check('every request was a GET to https://api.vercel.com, with the token never in the address', everything.length > 30 && everything.every((s) => s.init.method === 'GET' && s.url.origin === 'https://api.vercel.com' && !s.url.toString().includes(TOKEN) && !s.url.toString().includes('ROTATED')), `${everything.length} requests`)
  same('hiding secrets leaves an ordinary line alone', hideSecrets("Type error: Property 'price' does not exist on type 'Item'."), "Type error: Property 'price' does not exist on type 'Item'.")
}
