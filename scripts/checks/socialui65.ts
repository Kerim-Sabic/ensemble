import type { Ctx } from './ctx'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Item } from '../../src/shared/types'
import type { SocialReview } from '../../src/shared/social'
import { SocialReviewCard, bufferPublishing, bufferPublishingLabel, hasUnshownFields, needsAcknowledgement, reviewRows } from '../../src/renderer/src/components/chat/SocialReviewCard'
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
  socialStarter,
} from '../../src/renderer/src/components/socialView'

// The Social & ads setup rules in the Connectors window (src/renderer/src/components/socialView.ts): which
// connection is social (by address), search by network, the state a row shows, who a new connection starts
// with, and what blocks a save. Invented names only. Not registered here: the lead adds it to checks/index.ts.
export default async function socialui65(c: Ctx): Promise<void> {
  const { check, same } = c
  same('Offline suggestions respect the selected policy', [socialStarter('buffer','read','team',true),socialStarter('meta-ads','confirm','other',true)], ['List my Buffer channels','Preview a Meta ad'])
  check('Live suggestions identify the connection and ask for no changes', socialStarter('meta-ads','confirm','adbiz',false).includes('adbiz') && socialStarter('buffer','read','biz',false).includes('Don’t send'))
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
  same('social: tiles count connections and name what is waiting', [socialTile('buffer', []).line, socialTile('buffer', [C({}), C({ id: 'c2', signedIn: true })]).line, socialTile('buffer', [C({ signedIn: true, test: ok })]).line, socialTile('meta-ads', [C({})]).line], ['Not connected', '2 saved · 1 not signed in', '1 connected', 'Not connected'])

  // Access: read only unless asked, and said plainly.
  same('social: access defaults to read only; only "confirm" asks before changes', [socialAccessOf(C({})), socialAccessOf(C({ socialAccess: 'read' })), socialAccessOf(C({ socialAccess: 'confirm' })), socialAccessOf(undefined)], ['read', 'read', 'confirm', 'read'])
  same('social: the two settings have plain labels', [SOCIAL_ACCESS_LABEL.read, SOCIAL_ACCESS_LABEL.confirm], ['Read only', 'Ask before changes'])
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

  // ── The review card for a Buffer post (src/renderer/src/components/chat/SocialReviewCard.tsx): what approving
  // does, said from the request's own fields, the deciding rows first, and a tick box before anything that
  // Buffer publishes by itself. Invented channel ids and text only.
  const P = (over: Record<string, unknown>): Record<string, unknown> => ({ channelId: 'photo-demo', text: 'The studio doors are open on Saturday.', ...over })
  same('review: a draft never publishes, even when shareNow was sent with it', [bufferPublishing(P({ saveToDraft: true, mode: 'shareNow' })).auto, bufferPublishing(P({ saveToDraft: true, mode: 'shareNow' })).text], [false, 'Saves a draft in Buffer. Nothing is published.'])
  same('review: a reminder is not published automatically', [bufferPublishing(P({ schedulingType: 'notification', mode: 'customScheduled' })).auto, /reminds you to post this yourself/.test(bufferPublishing(P({ schedulingType: 'notification' })).text)], [false, true])
  same('review: shareNow publishes right away', [bufferPublishing(P({ mode: 'shareNow' })).auto, bufferPublishing(P({ mode: 'shareNow' })).now, /right away/.test(bufferPublishing(P({ mode: 'shareNow' })).text)], [true, true, true])
  same('review: shareNext publishes in the next slot, and no time is made up', [bufferPublishing(P({ mode: 'shareNext' })).auto, !!bufferPublishing(P({ mode: 'shareNext' })).now, /next slot/.test(bufferPublishing(P({ mode: 'shareNext' })).text), /\d/.test(bufferPublishing(P({ mode: 'shareNext' })).text)], [true, false, true, false])
  same('review: a scheduled post shows the time exactly as it was sent', [bufferPublishing(P({ mode: 'customScheduled', dueAt: '2026-12-20T09:30:00Z' })).auto, bufferPublishing(P({ mode: 'customScheduled', dueAt: '2026-12-20T09:30:00Z' })).text], [true, 'Buffer publishes this automatically at the time sent (2026-12-20T09:30:00Z, as written in the request).'])
  same('review: a scheduled post with no time says the request shows none', [bufferPublishing(P({ mode: 'customScheduled' })).auto, /shows no time/.test(bufferPublishing(P({ mode: 'customScheduled' })).text)], [true, true])
  same('review: the queue, and a request with no mode, publish automatically from the channel schedule', [bufferPublishing(P({ mode: 'addToQueue' })), bufferPublishing(P({})), bufferPublishing(P({ mode: null }))].map((x) => [x.auto, /queue and is published automatically/.test(x.text)]), [[true, true], [true, true], [true, true]])
  same('review: a mode this app does not know is treated as publishing', [bufferPublishing(P({ mode: 'shareLater' })).auto, bufferPublishing(P({ mode: 'shareLater' })).text], [true, 'This may publish automatically. Check the exact request below.'])

  same('review: the Publishing row has a plain word for each mode', ['addToQueue', 'shareNow', 'shareNext', 'customScheduled'].map((mode) => bufferPublishingLabel(P({ mode }))), ['Add to queue', 'Share now', 'Next slot', 'Scheduled'])
  same('review: draft, reminder, no mode and an unknown mode are said as sent, never hidden', [bufferPublishingLabel(P({ saveToDraft: true })), bufferPublishingLabel(P({ saveToDraft: true, mode: 'shareNow' })), bufferPublishingLabel(P({ schedulingType: 'notification' })), bufferPublishingLabel(P({})), bufferPublishingLabel(P({ mode: 'shareLater' })), bufferPublishingLabel(P({ mode: 'shareNow', saveToDraft: 'true' }))], ['Draft', 'Draft (mode shareNow was also sent)', 'Reminder only', 'Add to queue (no mode sent)', 'Unknown: shareLater', 'Share now · saveToDraft sent as "true"'])
  same('review: a Buffer post lists channel, publishing and time first, then the rest', reviewRows('buffer', 'create_post', P({ organizationId: 'studio-demo', mode: 'customScheduled', dueAt: '2026-12-20T09:30:00Z', schedulingType: 'automatic' })), [['Channel ID', 'photo-demo'], ['Publishing', 'Scheduled'], ['Publish at', '2026-12-20T09:30:00Z'], ['Organization ID', 'studio-demo'], ['Scheduling type', 'automatic']])
  same('review: a post with no channel says so in the first row', reviewRows('buffer', 'create_post', { text: 'Hello', mode: 'shareNow' })[0], ['Channel ID', 'Not in the request'])
  same('review: other requests keep their rows as they were', [reviewRows('buffer', 'delete_post', { postId: 'p1', mode: 'x' }), reviewRows('meta-ads', 'ads_create_campaign', { ad_account_id: 'ads-demo', status: 'PAUSED' })], [[['Post ID', 'p1']], [['Ad account ID', 'ads-demo'], ['Status', 'PAUSED']]])
  same('review: mode and saveToDraft count as shown only where the Publishing row shows them', [hasUnshownFields('buffer', 'create_post', P({ mode: 'addToQueue', saveToDraft: false })), hasUnshownFields('buffer', 'create_post', P({ mode: 'addToQueue', assets: [] })), hasUnshownFields('buffer', 'delete_post', { postId: 'p1', mode: 'x' }), hasUnshownFields('buffer', 'delete_post', { postId: 'p1' })], [false, true, true, false])

  const R = (over: Partial<SocialReview>): SocialReview => ({ service: 'buffer', connection: 'Buffer · Northwind', slug: 'buffer_northwind', tool: 'create_post', payload: '{}', demo: true, ...over })
  same('review: the tick box is needed for every post Buffer publishes itself', ['addToQueue', 'shareNow', 'shareNext', 'customScheduled', 'shareLater', undefined].map((mode) => needsAcknowledgement(R({}), P(mode === undefined ? {} : { mode }))), [true, true, true, true, true, true])
  same('review: a draft or a reminder needs no tick box, unless it repeats a recent request', [needsAcknowledgement(R({}), P({ saveToDraft: true, mode: 'shareNow' })), needsAcknowledgement(R({}), P({ schedulingType: 'notification' })), needsAcknowledgement(R({ duplicate: true }), P({ saveToDraft: true })), needsAcknowledgement(R({ duplicate: true }), P({ schedulingType: 'notification' }))], [false, false, true, true])
  same('review: ads always need it; another Buffer request does not by itself', [needsAcknowledgement(R({ service: 'meta-ads', tool: 'ads_create_campaign' }), { status: 'PAUSED' }), needsAcknowledgement(R({ service: 'meta-ads', tool: 'ads_create_campaign' }), undefined), needsAcknowledgement(R({ tool: 'delete_post' }), { postId: 'p1' })], [true, true, false])

  // The card itself, rendered as it first appears (nothing ticked, nothing clicked).
  const item = (title: string): Extract<Item, { kind: 'permission' }> => ({ id: 'i1', ts: 1, kind: 'permission', requestId: 'r1', toolName: 'social_call', title, status: 'pending' }) as Extract<Item, { kind: 'permission' }>
  const html = (params: Record<string, unknown>, over: Partial<SocialReview> = {}): string => renderToStaticMarkup(createElement(SocialReviewCard, { item: item('Add to the publishing queue'), data: R({ payload: JSON.stringify(params), ...over }) }))
  const long = 'A long post. '.repeat(120)
  const queued = html(P({ mode: 'addToQueue', text: long }))
  const at = (h: string, needle: string): number => h.indexOf(needle)
  const rowsTag = /<dl[^>]*data-social-rows[^>]*>/.exec(queued)?.[0] || ''
  check('review card: channel and publishing come before the post text, and are not inside a scrolling box', at(queued, 'data-social-rows') > 0 && at(queued, 'data-social-rows') < at(queued, 'data-social-text') && at(queued, 'photo-demo') < at(queued, 'A long post.') && at(queued, 'Add to queue') < at(queued, 'A long post.') && !!rowsTag && !/max-h-|overflow-y/.test(rowsTag), rowsTag)
  const timed = html(P({ mode: 'customScheduled', dueAt: '2026-12-20T09:30:00Z', text: long }))
  check('review card: a scheduled post shows its time row before the text', at(timed, 'Publish at') > 0 && at(timed, 'Publish at') < at(timed, 'A long post.'))
  const approve = (h: string): string => /<button[^>]*>(?:(?!<\/button>)[\s\S])*Approve (?:demo|once)<\/button>/.exec(h)?.[0] || ''
  const locked = (h: string): boolean => /<input[^>]*type="checkbox"/.test(h) && /^<button[^>]*\sdisabled=""/.test(approve(h))
  same('review card: auto-publishing posts show the tick box and start with Approve locked', ['addToQueue', 'shareNow', 'shareNext', 'customScheduled', 'shareLater'].map((mode) => locked(html(P({ mode })))), [true, true, true, true, true])
  const draft = html(P({ saveToDraft: true, mode: 'shareNow' }))
  check('review card: a draft has no tick box and Approve is open', !/<input[^>]*type="checkbox"/.test(draft) && !!approve(draft) && !/^<button[^>]*\sdisabled=""/.test(approve(draft)), approve(draft))
  check('review card: the notice says plainly that the queue publishes, and names the channel id as sent', /data-social-publishing="auto"/.test(queued) && /published automatically/.test(queued) && /Channel ID <bdi[^>]*>photo-demo<\/bdi>, as sent\./.test(queued))
  const live = html(P({ mode: 'addToQueue' }), { demo: false })
  check('review card: a simulation says no live changes; a live request does not claim to be one', /Simulation, no live changes/.test(queued) && /No live changes/.test(queued) && !/Simulation/.test(live) && /Approve once/.test(live))
  check('review card: the acknowledgement names what happens (now, or automatically)', /I checked the channel and want to publish now\./.test(html(P({ mode: 'shareNow' }))) && /understand Buffer will publish this automatically\./.test(queued) && /publish this again automatically\./.test(html(P({ mode: 'addToQueue' }), { duplicate: true })))
}
