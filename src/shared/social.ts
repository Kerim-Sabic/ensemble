import type { SocialService } from './connectors'

/** Only the desktop confirmation card can authorise these changes. The payload
 * is the exact JSON snapshot that will go to the service, never a model summary. */
export interface SocialReview {
  service: SocialService
  connection: string
  slug: string
  tool: string
  payload: string
  demo: boolean
  duplicate?: boolean
  result?: 'sent' | 'rejected' | 'unknown' | 'cancelled' | 'simulation'
}

export const SOCIAL_NAMES: Record<SocialService, string> = { buffer: 'Buffer', 'meta-ads': 'Meta Ads' }
export const SOCIAL_DEADLINE = 4 * 60_000

/** A conservative list, checked again against the current server's tool list.
 * Unknown operations, including future tools marked readOnlyHint, always ask. */
const reads: Record<SocialService, ReadonlySet<string>> = {
  buffer: new Set([
    'get_account', 'list_channels', 'get_channel', 'list_posts', 'get_post', 'get_aggregated_post_metrics',
    'list_ideas', 'get_idea', 'list_tags', 'list_templates', 'get_template', 'list_comments', 'get_comment',
    'list_post_comments', 'list_snippets', 'list_assets', 'get_post_metrics', 'get_channel_metrics',
  ]),
  'meta-ads': new Set([
    'ads_get_ad_accounts', 'ads_get_account_info', 'ads_get_ad_entities', 'ads_get_ad_account_pages', 'ads_get_user_pages',
    'ads_get_pages_for_business', 'ads_get_ig_accounts', 'ads_get_ig_media', 'ads_get_field_context',
    'ads_get_creatives', 'ads_get_creative_ads', 'ads_get_ad_images', 'ads_get_ad_videos',
    'ads_get_ad_preview', 'ads_get_opportunity_score', 'ads_get_insights', 'ads_get_ads_insights',
    'ads_insights_advertiser_context', 'ads_get_activity_history', 'ads_get_ad_account_activities',
    'ads_get_ad_account_custom_audiences', 'ads_get_custom_audience', 'ads_get_custom_audience_adsets',
    'ads_get_campaigns', 'ads_get_ad_sets', 'ads_get_ads', 'ads_get_report', 'ads_get_performance',
  ]),
}
export function socialRead(service: SocialService, tool: string): boolean {
  return reads[service].has(tool)
}

export function socialAction(service: SocialService, tool: string, fields: Record<string, unknown>): string {
  if (service === 'buffer' && tool === 'create_post') {
    if (fields.saveToDraft === true) return 'Save a draft'
    if (fields.schedulingType === 'notification') return 'Schedule a posting reminder'
    if (fields.mode === 'shareNow') return 'Publish now'
    if (fields.mode === 'shareNext') return 'Publish in the next slot'
    if (fields.mode === 'customScheduled') return 'Schedule a post'
    if (fields.mode === 'addToQueue' || fields.mode == null) return 'Add to the publishing queue'
  }
  const text = tool.replace(/^ads_/, '').replace(/[_-]+/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Do not interpret budget units, time zones or account nicknames on the person's behalf. */
export function socialFields(params: Record<string, unknown>): [string, string][] {
  const rows: [string, string][] = []
  const labels: Record<string, string> = {
    channelId: 'Channel ID', organizationId: 'Organization ID', postId: 'Post ID', dueAt: 'Publish at',
    schedulingType: 'Publishing', ad_account_id: 'Ad account ID', account_id: 'Account ID', campaign_id: 'Campaign ID',
    adset_id: 'Ad set ID', ad_set_id: 'Ad set ID', ad_id: 'Ad ID', name: 'Name', status: 'Status', objective: 'Objective',
    campaign_name: 'Campaign', ad_set_name: 'Ad set', ad_name: 'Ad', buying_type: 'Buying type',
    entity_type: 'Entity type', entity_id: 'Entity ID', creative_id: 'Creative ID', page_id: 'Page ID',
    daily_budget: 'Daily budget', lifetime_budget: 'Lifetime budget', spend_cap: 'Spend cap',
    campaign_daily_budget: 'Campaign daily budget', campaign_lifetime_budget: 'Campaign lifetime budget',
    currency: 'Currency', campaign_start_time: 'Campaign starts', campaign_stop_time: 'Campaign stops',
    start_time: 'Starts', end_time: 'Ends', url: 'Link', link: 'Link',
  }
  for (const [key, label] of Object.entries(labels)) {
    const val = params[key]
    if (typeof val === 'string' || typeof val === 'number') {
      const amount = key.endsWith('_budget') || key === 'spend_cap'
      rows.push([label, String(val) + (amount ? ' (as sent, in account units)' : '')])
    }
  }
  return rows
}
