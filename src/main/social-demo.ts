import type { SocialService } from '@shared/connectors'
import type { RemoteTool, ToolLister } from './connectors'

/** No network, no tokens, no actual social data. Also used by the desktop demo
 * so a person can try declining and approving without having a social account. */
export function demoSocialClient(service: SocialService): ToolLister {
  const tool = (name: string, description: string, fields: string[]): RemoteTool => ({
    name, description: 'Simulation. ' + description,
    inputSchema: { type: 'object', properties: Object.fromEntries(fields.map(k => [k, { type: k === 'saveToDraft' ? 'boolean' : 'string' }])) },
  })
  const tools = service === 'buffer'
    ? [tool('get_account', 'List workspaces.', []), tool('list_channels', 'List linked social channels.', ['organizationId']),
       tool('create_post', 'Prepare a test post.', ['channelId', 'text', 'schedulingType', 'mode', 'dueAt', 'saveToDraft'])]
    : [tool('ads_get_ad_accounts', 'List ad accounts.', []), tool('ads_create_campaign', 'Prepare a paused campaign.', ['ad_account_id', 'campaign_name', 'buying_type', 'status', 'objective'])]
  return {
    async listTools() { return { tools } },
    async callTool(name) {
      const example = name === 'get_account' ? { organizations: [{ id: 'studio-demo', name: 'Example studio' }] }
        : name === 'list_channels' ? { channels: [{ id: 'photo-demo', service: 'instagram', name: 'Studio example' }] }
        : name === 'ads_get_ad_accounts' ? { accounts: [{ ad_account_id: 'ads-demo', ad_account_name: 'Studio example' }] }
        : { message: 'Simulation approved. Nothing was published, scheduled, created or spent.' }
      return { structuredContent: { simulation: true, ...example } }
    },
    async close() {},
  }
}
