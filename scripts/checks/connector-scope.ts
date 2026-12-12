import type { Ctx } from './ctx'
import type { ConnectorInput } from '../../src/shared/connectors'
import type { Account } from '../../src/shared/types'

export default async function connectorScope({ freshHub, work, same }: Ctx) {
  const { hub } = await freshHub('connector-scope')
  try {
    const chat = hub.createChat({ cwd: work })
    const [a, b, other] = hub.accounts.accounts
    const child: Account = { ...a, id: 'helper', spawned: { base: a.id, chatId: chat.id, by: b.id, at: 0, depth: 1 } }
    const refreshed: string[] = []
    for (const account of [a, b, other, child]) {
      const session = hub['session'](chat, account)
      session.recycle = () => { refreshed.push(account.id) }
    }
    const expect = (label: string, ...accounts: Account[]) =>
      same('connector scope: ' + label, refreshed.splice(0).sort(), accounts.map(row => row.id).sort())
    const input: ConnectorInput = { name: 'Studio', spec: { kind: 'http', url: 'https://studio.invalid/mcp' }, source: 'custom', accounts: [a.id] }
    const { id } = hub.connectorSave(input)
    expect('an added service only refreshes its users and their agents', a, child)
    hub.connectorSave({ ...input, id, accounts: [b.id] })
    expect('both sides of a transfer refresh once', a, child, b)
    hub.connectorSignOut(id)
    expect('a sign-out leaves other work alone', b)
    hub.connectorSave({ ...input, id, enabled: false })
    expect('disabling refreshes only previous users', b)
    hub.connectorSave({ ...input, id, accounts: 'all', enabled: false })
    expect('editing a disabled service leaves work alone')
    hub.connectorSave({ ...input, id, accounts: 'all', enabled: true })
    expect('all means every active session', a, b, other, child)
    hub.connectorSave({ ...input, id })
    expect('restricting a shared service drops stale access', a, b, other, child)
    hub.connectorRemove(id)
    expect('removal refreshes only previous users', a, child)
  } finally { await hub.dispose() }
}
