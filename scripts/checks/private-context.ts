import fs from 'node:fs'
import path from 'node:path'
import { toolText } from '../../src/main/providers/types'
import { privateTool } from '../../src/main/memory-privacy'
import type { Ctx } from './ctx'

/** Use the real tool handlers, including a handle obtained before this chat became shared. */
export default async function privateContext({ freshHub, check, same, work }: Ctx): Promise<void> {
  const { hub, dataDir } = await freshHub('private-context')
  try {
    const vault = path.join(dataDir, 'test-notes')
    fs.mkdirSync(vault, { recursive: true })
    fs.writeFileSync(path.join(vault, 'Example.md'), '# Example\nPrivate sample from the local notebook.')
    hub.updateSettings({ vaultPath: vault, memoryEnabled: true, recall: true })
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd: work, title: 'Timing notes' })
    const session = hub['session'](chat, lead)
    const tools = () => hub['toolsFor'](session)
    const ctx = () => hub['briefingContext'](chat, lead, true)
    const privateTools = () => tools().filter(t => privateTool(t.name))
    const old = privateTools()
    const memory = old.find(t => t.name === 'memory_search')!
    const word = 'candidviolet'
    const now = Date.now()
    hub.memory.save({ title: 'Tone', body: 'Keep project notes short.', kind: 'preference', trust: 'user', scope: work }, 'you')
    hub.memory.save({ title: word, body: 'Older instruction.', kind: 'fact', trust: 'inferred', scope: work,
      source: { by: 'review', at: now - 200 * 86400000 } }, 'review')
    for (let i = 0; i < 8; i++) {
      hub.memory.save({ title: 'Current example ' + i, body: 'Use the ' + word + ' example ' + i, kind: 'fact',
        trust: 'inferred', scope: work, source: { by: 'review', at: now } }, 'review')
      if (i === 0) {
        const hit = toolText(await memory.run({ query: word }))
        check('agent search puts a newer body match before an expired title and explains the expiry',
          hit.includes('Current example 0') && hit.indexOf('Older instruction') > hit.indexOf('Current example 0') &&
          /out of date/i.test(hit), hit)
      }
    }
    const hits = toolText(await memory.run({ query: word }))
    same('the eight-hit cap is applied after the freshness sort', [(hits.match(/Current example/g) || []).length, hits.includes('Older instruction')], [8, false])
    const query = 'papercanary'
    const nested = path.join(work, 'examples')
    const adjacent = path.join(work, 'examples-old')
    hub.memory.save({ title: query + ' one', body: 'Inside the project', scope: nested, trust: 'user' }, 'you')
    hub.memory.save({ title: query + ' two', body: 'Different project', scope: adjacent, trust: 'user' }, 'you')
    const find = async () => toolText(await tools().find(t => t.name === 'memory_search')!.run({ query }))
    check('new subfolder notes stay separate by default', !(await find()).includes(query))
    hub.updateSettings({ memoryProjectScopes: [{ root: work, include: [nested] }] })
    const sharedHit = await find()
    check('the agent tool uses only the selected subfolder after opting in', sharedHit.includes('Inside the project') && !sharedHit.includes('Different project'), sharedHit)
    hub.updateSettings({ memoryProjectScopes: [] })
    check('removing the grouping restores the original scope', !(await find()).includes(query))
    const external = hub.memory.notes.find(n => n.title === query + ' two')!
    const quote = 'Keep this ending short.'
    const rows = [{ label: 'r1', accountId: lead.id, item: { kind: 'user' as const, id: 'u', ts: now, text: quote } }]
    const proposal = { kind: 'fact' as const, title: 'Cut length', body: quote, scope: 'project' as const, row: 'r1', quote }
    const result = await hub.reviewer.apply(chat, rows, [{ ...proposal, action: 'retire', id: external.id }])
    check('a review cannot retire a note from a neighboring project', !result.kept && external.status === 'active')
    check('a private chat receives the vault and project preferences', !!ctx().vault && !!hub['savedPreferences'](chat) && old.some(t => t.name === 'vault_context'))

    // Exercise the room transition without a server or a peer.
    const rooms = hub.rooms['host']
    const recall = hub['recall']
    let searches = 0
    hub['recall'] = () => { searches++; return 'Private notebook passage.' }
    chat.sessions[lead.id] = { providerSessionId: 'private-thread', fork: true }
    rooms.markShared(chat.id, { projectId: 'sample', role: 'host', name: 'Shared', people: [], connected: false })
    session.emit({ type: 'session', sessionId: 'late-private-thread' })
    check('sharing drops the private conversation id including late updates', !chat.sessions[lead.id]?.providerSessionId)
    same('a shared chat has no private note, vault or history tools', privateTools().map(t => t.name), [])
    check('shared briefings leave private context out even while disconnected',
      !ctx().memory && !ctx().vault && !hub['savedPreferences'](chat) && !hub['recalledFor'](chat, 'private'))
    same('shared messages never run a private lookup', searches, 0)
    const staleHandle = await memory.run({ query: word })
    const late = await hub.reviewer.apply(chat, rows, [{ ...proposal, action: 'add' }])
    check('a late review cannot add a private note once the chat is shared', !late.kept && !hub.memory.notes.some(n => n.title === proposal.title))
    check('a tool created before sharing cannot return private notes after the transition',
      !toolText(staleHandle).includes(word) && typeof staleHandle !== 'string' && staleHandle.isError)
    chat.sessions[lead.id] = { providerSessionId: 'shared-thread' }
    rooms.markShared(chat.id, null)
    check('leaving a room drops its provider conversation id', !chat.sessions[lead.id]?.providerSessionId)
    same('returning to a private project re-enables lookup', [hub['recalledFor'](chat, 'private'), searches], ['Private notebook passage.', 1])
    hub['recall'] = recall
    check('after leaving, a private chat can use its own tools again', !!ctx().vault && privateTools().length === old.length)

    // Demo mode does not schedule real exports. Exercise the writer against this fixture only.
    const v = hub['vault']
    if (!v || path.resolve(v.root) !== path.resolve(vault)) throw Error('Expected an isolated fixture notebook')
    const team = path.join(vault, 'Ensemble', 'Team memory.md')
    const savedSearch = v.search
    try {
      v.search = () => [
        { path: 'Ensemble/Team memory.md', snippet: 'ExpiredProjectFact', title: 'Memory' },
        { path: 'Elsewhere.md', snippet: 'ValidReference', title: 'Reference' },
      ] as ReturnType<typeof v.search>
      const found = hub['recalledFor'](chat, 'project sample')
      check('automatic recall skips the unscoped aggregate while keeping ordinary references',
        !found.includes('ExpiredProjectFact') && found.includes('ValidReference'), found)
    } finally { v.search = savedSearch }
    const refresh = () => { hub['refreshTeamMemory'](v); hub['refreshTeamMemory'].flush() }
    hub.updateSettings({ chatNotes: true })
    refresh()
    check('an ordinary memory edit cannot create a new export', !fs.existsSync(team))
    hub['writeTeamMemory']()
    const mirror = () => fs.readFileSync(team, 'utf8')
    check('the export contains the current note', mirror().includes(external.body))
    hub.memory.retire(external.id)
    refresh()
    check('retirement removes the old instruction from the intact export', !mirror().includes(external.body))
    hub.undoMemory(external.id)
    refresh()
    check('undo restores the instruction in the export', mirror().includes(external.body))
    hub.updateSettings({ chatNotes: false })
    hub.forgetMemory(external.id)
    check('Forget still reaches the existing export when automatic notes are off', !mirror().includes(external.body))
    fs.appendFileSync(team, 'A manual addition.\n')
    const edited = mirror()
    hub.updateSettings({ chatNotes: true })
    refresh()
    same('a refresh never replaces an edited export', mirror(), edited)
  } finally {
    await hub.dispose()
  }
}
