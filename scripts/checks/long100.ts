// After a summary a chat's own past is one search away (chat_history_search). Made-up words only, no program and no model.
import type { Ctx } from './ctx'

export default async function long100({ check, same, freshHub }: Ctx): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { hub } = (await freshHub('long100')) as any
  try {
    const chat = [...hub.chats.values()][0] || hub.createChat({ cwd: process.cwd(), title: 'The fair' })
    const lead = hub.lead(chat)
    const session = hub.session(chat, lead)
    const at = Date.now()
    session.items.push({ id: 'mine', kind: 'user', ts: at - 3_600_000, text: 'The zebra crossing on the map stays yellow.' }, { id: 'later', kind: 'user', ts: at + 3_600_000, text: 'Is the zebra crossing done?' })
    const search = (hub.toolsFor(session) as { name: string; run(a: object): Promise<string> }[]).find((x) => x.name === 'chat_history_search')!
    const none = 'No earlier chat mentions that.'
    chat.sessions[lead.id] = { providerSessionId: 'x' }
    same('long100: an agent that still has the whole chat is not given its own words again', await search.run({ query: 'zebra crossing' }), none)
    hub.onSummarised(session, { type: 'summarised', trigger: 'auto', pre: 200_000, post: 40_000 })
    const mine = await search.run({ query: 'zebra crossing' })
    check('long100: after a summary its own past is one search away, word for word, and says that it is this chat', /^You, .+, earlier in this chat \(row mine\):\nThe zebra crossing on the map stays yellow\.$/.test(mine), mine.slice(0, 200))
  } finally {
    await hub.dispose()
  }
}
