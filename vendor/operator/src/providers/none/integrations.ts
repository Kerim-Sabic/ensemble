// Changed by the Ensemble authors, 2026: replaces the hosted Composio connection
// service that upstream shipped with. This build has no built-in app catalog;
// app connections reach the Operator through Ensemble's own MCP connectors.
import {
  IntegrationConnectionError,
  type IntegrationProvider,
} from '../../ports/integrations.ts';

const unavailable = () =>
  new IntegrationConnectionError('unavailable', 'session', undefined, 'connections_unavailable');

export function createNoIntegrations(): IntegrationProvider {
  return {
    id: 'none',
    configured: false,
    webhooksConfigured: false,
    supportsSubscriptions: [],
    supportedServices: [],
    async listServices() {
      return [];
    },
    async createSession() {
      throw unavailable();
    },
    async deleteSession() {},
    async inspectAccount() {
      throw unavailable();
    },
    async deleteAccount() {},
    parseCallback() {
      throw unavailable();
    },
    async subscribe() {
      throw unavailable();
    },
    async unsubscribe() {},
    async verifyWebhook() {
      throw unavailable();
    },
    matchesSubscription() {
      return false;
    },
  };
}
