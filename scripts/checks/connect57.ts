import type { Ctx } from './ctx'
import type { ConnectorView } from '../../src/shared/connectors'
import { CATALOG } from '../../src/shared/connectors'
import { catalogMatches, connectorArgs, connectorMatches, healthLine, healthOf, reaches, scopeOf, toolHits, toolName, widening, wideningLine } from '../../src/renderer/src/components/connectorsView'

// The Connectors window's rules (src/renderer/src/components/connectorsView.ts): true scope wording, health
// from the last real try, search across services, tools and the catalog, and no widening by accident.
// Invented accounts and connectors only.
export default async function connectChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const team = ['Main', 'Studio', 'Video', 'Research', 'Finance', 'Harbor Audio', 'Northwind Ops'].map((name, i) => ({ id: `a${i}`, name }))
  const C = (over: Partial<ConnectorView>): ConnectorView => ({ id: 'c', name: 'Video tools', slug: 'video', spec: { kind: 'stdio', command: 'node' }, secrets: [], enabled: true, accounts: 'all', source: 'custom', saved: {}, createdAt: 1, ...over })

  // Scope: "all" only when it is 'all'.
  same('connectors: all means every account, and new ones', scopeOf('all', team).label, 'All accounts, and new ones')
  same('connectors: every current account picked one by one is not "all": new ones do not get it', [scopeOf(team.map((a) => a.id), team).kind, scopeOf(team.map((a) => a.id), team).label], ['every-current', 'All 7 current accounts, not new ones'])
  same('connectors: a few accounts are named, many are counted', [scopeOf(['a1', 'a2'], team).label, scopeOf(['a1', 'a2', 'a3', 'a4'], team).label], ['Studio and Video', '4 of 7 accounts'])
  same('connectors: none is said, and removed accounts are counted, not hidden', [scopeOf([], team).label, scopeOf(['gone', 'a1'], team).label, scopeOf(['gone'], team).label], ['No account', 'Studio (+1 removed)', 'No account (+1 removed)'])
  same('connectors: the sentence form for toasts never claims the whole team', [scopeOf('all', team).phrase, scopeOf(['a1', 'a2'], team).phrase, scopeOf(['a1', 'a2', 'a3', 'a4'], team).phrase, scopeOf([], team).phrase], ['every account', 'Studio and Video', '4 accounts', 'no account'])
  check('connectors: reaches follows the scope exactly', reaches(C({ accounts: 'all' }), 'a9') && reaches(C({ accounts: ['a1'] }), 'a1') && !reaches(C({ accounts: ['a1'] }), 'a2'))

  // Health, from the last real try; off wins.
  const ok = C({ test: { ok: true, tools: ['render_scene', 'cut_clip', 'export_mp4'], at: 5 } })
  same('connectors: health of each kind', [ok, C({}), C({ enabled: false, test: ok.test }), C({ spec: { kind: 'http', url: 'https://example.com/mcp' }, test: { ok: false, tools: [], error: 'HTTP 401 Unauthorized', at: 1 } }), C({ test: { ok: false, tools: [], error: 'spawn foo ENOENT', at: 1 } })].map((x) => healthOf(x).state), ['working', 'untried', 'off', 'sign-in', 'failing'])
  same('connectors: a working one names its tool count', healthOf(ok).label, 'Works · 3 tools')
  same('connectors: a failing one says the real error', healthOf(C({ test: { ok: false, tools: [], error: 'spawn foo ENOENT', at: 1 } })).label, 'spawn foo ENOENT')
  same('connectors: the counts line says only what is there', healthLine([ok, C({}), C({ enabled: false }), C({ test: { ok: false, tools: [], error: 'x', at: 1 } })]), '4 connected · 1 working · 1 not working · 1 not tried · 1 off')

  // Search: services, their tools, and the catalog.
  same('connectors: incomplete discovery is labelled', healthOf(C({ test: { ok: true, tools: ['edit'], partial: true, at: 8 } })).label, 'Partial tool list')
  check('connectors: pasting a full tool name finds the service', connectorMatches(ok, 'mcp__video__cut_clip'))
  same('connectors: a single path with spaces stays one argument', connectorArgs('Film assets/take one'), ['Film assets/take one'])
  same('connectors: editing scope preserves multi-line arguments', connectorArgs('-e\na()\nb()', ['-e', 'a()\nb()']), ['-e', 'a()\nb()'])
  check('connectors: a search finds a service by a tool it offers', connectorMatches(ok, 'export_mp4') && !connectorMatches(ok, 'invoice'))
  same('connectors: the tools a search names, by short or full name', [toolHits(ok, 'clip'), toolHits(ok, 'mcp__video__render'), toolHits(ok, '')], [['cut_clip'], ['render_scene'], []])
  same('connectors: tools are named the way agents call them', toolName('video', 'cut_clip'), 'mcp__video__cut_clip')
  check('connectors: the catalog is searchable by name and kind', CATALOG.some((e) => catalogMatches(e, 'github')) && CATALOG.some((e) => catalogMatches(e, 'search')) && !CATALOG.some((e) => catalogMatches(e, 'zzzz')))

  // No widening by accident.
  same('connectors: adding an account is a widening, named', widening(['a1'], ['a1', 'a2'], team), { widens: true, gained: ['Video'], future: false })
  same('connectors: switching to all is a widening, with accounts added later', widening(['a1'], 'all', team), { widens: true, gained: ['Main', 'Video', 'Research', 'Finance', 'Harbor Audio', 'Northwind Ops'], future: true })
  check('connectors: narrowing, keeping, or a new connector never asks', !widening(['a1', 'a2'], ['a1'], team).widens && !widening(['a1'], ['a1'], team).widens && !widening(undefined, 'all', team).widens && !widening('all', ['a1'], team).widens)
  same('connectors: the question says who gains it', [wideningLine('Video tools', { gained: ['Video'], future: false }), wideningLine('Video tools', { gained: ['A', 'B', 'C', 'D'], future: true }), wideningLine('Video tools', { gained: [], future: true })], ['This gives Video tools to Video.', 'This gives Video tools to 4 more accounts, and to every account added later.', 'This gives Video tools to every account added later too.'])
}
