import type { Ctx } from './ctx'
import { CATALOG, socialService, type ConnectorView } from '../../src/shared/connectors'
import { healthOf } from '../../src/renderer/src/components/connectorsView'
import {
  SOCIAL_ACCESS_LABEL,
  SOCIAL_LINKS,
  socialAccessLine,
  socialAccessOf,
  socialDefaultScope,
  socialEntries,
  socialFind,
  socialHealth,
  socialNeedsSignIn,
  socialProblem,
  socialSlug,
  socialSuggestedName,
  socialTile,
} from '../../src/renderer/src/components/socialView'

// The Social & ads setup rules in the Connectors window (src/renderer/src/components/socialView.ts): which
// connection is social (by address), search by network, the state a row shows, who a new connection starts
// with, and what blocks a save. Invented names only. Not registered here: the lead adds it to checks/index.ts.
export default async function socialui65(c: Ctx): Promise<void> {
  const { check, same } = c
  const team = ['Ada', 'Studio', 'Video'].map((name, i) => ({ id: `a${i}`, name }))
  const C = (over: Partial<ConnectorView>): ConnectorView => ({ id: 'c1', name: 'Buffer', slug: 'buffer', spec: { kind: 'http', url: 'https://mcp.buffer.com/mcp' }, secrets: [], enabled: true, accounts: ['a0'], source: 'catalog', catalogId: 'buffer', saved: {}, createdAt: 1, ...over })
  const ok = { ok: true, tools: ['list_channels', 'create_post', 'get_analytics'], at: 5 }

  // The catalog choices, and the service told from the address, not the name.
  same('social: the catalog has Buffer then Meta Ads in the Social group', socialEntries(CATALOG).map((e) => e.id), ['buffer', 'meta-ads'])
  same('social: a connector is social by its address, whatever it is called', [socialService({ kind: 'http', url: 'https://mcp.buffer.com/mcp' }), socialService({ kind: 'http', url: 'https://example.com/mcp' }), socialService({ kind: 'http', url: 'https://mcp.facebook.com/ads' }), socialService({ kind: 'http', url: 'https://mcp.facebook.com/other' })], ['buffer', undefined, 'meta-ads', undefined])
  check('social: a renamed Buffer connector is still social, and a lookalike name is not', socialNeedsSignIn(C({ name: 'My posts' })) && !socialNeedsSignIn(C({ name: 'Buffer', spec: { kind: 'http', url: 'https://example.com/mcp' } })))

  // Search by network.
  same('social: an empty search shows both services', socialFind('').services, ['buffer', 'meta-ads'])
  same('social: Instagram is found through Buffer (posts) and Meta Ads (Instagram ads)', [socialFind('instagram').services, socialFind('instagram').networks.map((n) => n.id)], [['buffer', 'meta-ads'], ['instagram', 'instagram-ads']])
  same('social: "instagram ads" and "campaign" find Meta Ads', [socialFind('instagram ads').services, socialFind('campaign').services], [['meta-ads'], ['meta-ads']])
  same('social: Twitter finds X through Buffer; YouTube, TikTok and LinkedIn are there too', [socialFind('twitter').networks.map((n) => n.name), ['youtube', 'tiktok', 'linkedin'].every((q) => socialFind(q).services[0] === 'buffer')], [['X'], true])
  same('social: a word that is no network or service finds nothing', socialFind('spreadsheet').services, [])

  // State shown on a row.
  same('social: not signed in says so, with a warning tone', [socialHealth(C({})).label, socialHealth(C({})).tone, socialHealth(C({})).state], ['Not signed in', 'warn', 'sign-in'])
  same('social: signed in and tried says how many tools', socialHealth(C({ signedIn: true, test: ok })).label, 'Signed in · 3 tools')
  same('social: signed in and not tried yet', socialHealth(C({ signedIn: true })).label, 'Signed in, not tried yet')
  same('social: a failed try keeps its error and is not called ready', [socialHealth(C({ signedIn: true, test: { ok: false, tools: [], error: 'HTTP 500', at: 1 } })).tone, socialHealth(C({ signedIn: true, test: { ok: false, tools: [], error: 'HTTP 500', at: 1 } })).label], ['bad', 'HTTP 500'])
  same('social: switched off is Off, whatever the sign-in', socialHealth(C({ enabled: false, signedIn: true, test: ok })).label, 'Off')
  same('social: other connectors are exactly as before', socialHealth(C({ spec: { kind: 'stdio', command: 'node' }, test: ok })), healthOf(C({ spec: { kind: 'stdio', command: 'node' }, test: ok })))
  check('social: the row offers sign-in (not "Try it") until signed in, and not when off', socialNeedsSignIn(C({})) && !socialNeedsSignIn(C({ signedIn: true })) && !socialNeedsSignIn(C({ enabled: false })))
  same('social: tiles count connections and name what is waiting', [socialTile('buffer', []).line, socialTile('buffer', [C({}), C({ id: 'c2', signedIn: true })]).line, socialTile('buffer', [C({ signedIn: true, test: ok })]).line, socialTile('meta-ads', [C({})]).line], ['Not connected', '2 connected · 1 not signed in', '1 connected', 'Not connected'])

  // Access: read only unless asked, and said plainly.
  same('social: access defaults to read only; only "confirm" asks before changes', [socialAccessOf(C({})), socialAccessOf(C({ socialAccess: 'read' })), socialAccessOf(C({ socialAccess: 'confirm' })), socialAccessOf(undefined)], ['read', 'read', 'confirm', 'read'])
  same('social: the two settings have plain labels', [SOCIAL_ACCESS_LABEL.read, SOCIAL_ACCESS_LABEL.confirm], ['Read only', 'Asks before changes'])
  check('social: the read line promises no changes; the confirm line says each needs a separate OK; Meta Ads adds that ads spend money', /cannot post, edit or spend/.test(socialAccessLine('read', 'buffer')) && /separately/.test(socialAccessLine('confirm', 'buffer')) && /spend money/.test(socialAccessLine('confirm', 'meta-ads')) && !/spend money/.test(socialAccessLine('confirm', 'buffer')))

  // Who a new connection starts with: the lead when known, else nobody (never everyone).
  same('social: a known lead starts alone; an unknown or removed lead means nobody yet', [socialDefaultScope('a1', team), socialDefaultScope(undefined, team), socialDefaultScope('gone', team)], [['a1'], [], []])

  // What blocks a save.
  const others = [C({ name: 'Buffer · Northwind' })]
  same('social: a name is needed, and must differ from another connection (case aside)', [socialProblem({ name: '  ', accounts: ['a0'], others }) !== null, socialProblem({ name: 'buffer · northwind', accounts: ['a0'], others }), socialProblem({ name: 'Buffer · Harbor Audio', accounts: ['a0'], others })], [true, 'Another connection already has that name.', null])
  same('social: nobody picked blocks a save; "all" stays allowed only because the form lets it through for an old connection', [socialProblem({ name: 'Buffer', accounts: [], others: [] }), socialProblem({ name: 'Buffer', accounts: 'all', others: [] })], ['Pick which accounts get it.', null])

  // Several connections of one service: names and tool names never collide.
  same('social: the first Buffer takes the plain short name; later ones get their own, never a duplicate', [socialSlug('buffer', 'Buffer', []), socialSlug('buffer', 'Buffer · Northwind', ['buffer']), socialSlug('buffer', 'Northwind', ['buffer', 'buffer_northwind']), socialSlug('meta-ads', 'Meta Ads', [])], ['buffer', 'buffer_buffer_northwind'.replace('buffer_buffer', 'buffer'), 'buffer_northwind_2', 'meta_ads'])
  same('social: the first connection suggests its service name; the next is left for the person to name', [socialSuggestedName('buffer', []), socialSuggestedName('buffer', [C({})]), socialSuggestedName('meta-ads', [C({})])], ['Buffer', '', 'Meta Ads'])
  same('social: the guidance links are the official pages', [SOCIAL_LINKS.buffer.map((l) => l.url), SOCIAL_LINKS['meta-ads'].map((l) => l.url)], [['https://publish.buffer.com/settings/channels', 'https://developers.buffer.com/guides/integrations/mcp.html'], ['https://www.facebook.com/business/tools/ads-mcp-server']])
}
