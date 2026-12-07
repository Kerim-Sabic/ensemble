// SEAM FOR PHASE 5: Ensemble's own MCP connectors, pushed into the engine.
//
// Upstream's hosted connection service is gone, so the Operator starts with no app
// connections. Phase 5 calls pushConnectors() whenever Ensemble's connector list changes;
// each entry becomes an MCP server the Operator can use, through POST /api/apps/mcp.
// The contract is fixed here so phase 5 only has to fill in the body.
import type { OperatorClient } from '../../shared/operator-api'

export interface ConnectorForOperator {
  /** Stable id from Ensemble's connector list. */
  id: string
  name: string
  /** The MCP endpoint (http or https). Stdio servers are not offered to the Operator. */
  url: string
  /** Header the endpoint wants (for example Authorization), already resolved by Ensemble. */
  headers?: Record<string, string>
}

export interface ConnectorSync {
  added: string[]
  removed: string[]
  skipped: Array<{ id: string; reason: string }>
}

export async function pushConnectors(_client: OperatorClient, _connectors: ConnectorForOperator[]): Promise<ConnectorSync> {
  throw new Error('Connecting Ensemble’s connectors to the Operator arrives in phase 5.')
}
