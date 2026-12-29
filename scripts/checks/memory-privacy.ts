import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import type { ChatShared } from '../../src/shared/rooms'
import { forgetMemoryExports, privateContext, privateTool, writeMemoryExport } from '../../src/main/memory-privacy'

const room: ChatShared = { projectId: 'p1', role: 'member', name: 'Test room', people: [], connected: false }
const team = 'Ensemble/Team memory.md'
const secret = 'orchardkestrel'
const summary = (id: string, text: string): string => [
  '---', 'type: chat', 'source: ensemble', `chat: ${id}`, 'project: "Garden"', 'team: ["A"]',
  'created: 2026-12-10', 'updated: 2026-12-11', '---', '', '# Plan', '', 'Worked in `Garden`, led by A.',
  '', '## What was asked', `- Check ${text}`, '', '## Where it ended', 'The rest stays.', '',
].join('\n')

/** The file checks need only a disposable working directory. No service, app or vault discovery. */
export function memoryPrivacyFiles({ work, same, check }: Pick<Ctx, 'work' | 'same' | 'check'>): void {
  same('a local signal OR a live room with no cached signal keeps private context out', [
    privateContext({}, null), privateContext({ shared: room }, null), privateContext({}, room), privateContext({ shared: room }, room),
  ], [true, false, false, false])
  same('private tools never include the shared project’s own tools',
    ['memory_save', 'memory_search', 'memory_delete', 'chat_history_search', 'vault_context', 'vault_read', 'vault_search', 'vault_save', 'shared_memory_search', 'shared_memory_save', 'board_read'].map(privateTool),
    [true, true, true, true, true, true, true, true, false, false, false])

  const root = fs.mkdtempSync(path.join(work, 'memory-exports-'))
  const noted: string[] = []
  const v = { root, exists: true, noted: (rel: string) => { noted.push(rel) } }
  const chat = (id: string) => ({ id, memoryNote: `Ensemble/Chats/2026-12-10 ${id}.md` })
  const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8')
  const put = (rel: string, value: string): void => fs.writeFileSync(path.join(root, rel), value, 'utf8')
  const a = chat('a')
  const b = chat('b')
  const handwritten = chat('handwritten')
  const edited = chat('edited')
  const stale = chat('stale')
  const orphan = chat('orphan')
  const linked = chat('linked')
  const words = `${secret}\n  one two three four five six seven eight nine ten eleven twelve`
  const flat = words.replace(/\s+/g, ' ')
  const teamBody = [
    '---', 'type: memory', 'source: ensemble', 'updated: 2026-12-11', '---', '', '# Team memory', '',
    'Standing facts the Ensemble team keeps between chats. Edit them in Ensemble (Knowledge); changes here are overwritten.', '',
    `- **Garden notes**: ${flat} _(you, 2026-12-10)_`, '- **A**: OK _(you, 2026-12-10)_', '- **Other**: Keep this row _(you, 2026-12-10)_', '',
  ].join('\n')
  try {
    same('forget never creates an export or even its directories', [forgetMemoryExports(v, [a], [secret]).changed, fs.existsSync(path.join(root, 'Ensemble'))], [0, false])
    check('mismatched chat metadata cannot start a new export', !writeMemoryExport(v, a.memoryNote, summary('different', flat), a.id))
    check('a new summary can be exported', writeMemoryExport(v, a.memoryNote, summary(a.id, flat), a.id))
    check('a repeat export is idempotent', writeMemoryExport(v, a.memoryNote, summary(a.id, flat), a.id) && noted.length === 1)
    check('a title collision cannot replace another chat’s summary', !writeMemoryExport(v, a.memoryNote, summary('other', 'different'), 'other') && read(a.memoryNote).includes(secret))
    put(team, teamBody)
    put(b.memoryNote, summary(b.id, `${flat.slice(0, 48)}…`))
    put(orphan.memoryNote, summary(orphan.id, secret))
    put(handwritten.memoryNote, `---\ntype: chat\nsource: ensemble\nchat: handwritten\n---\n\nMy own note ${secret}`)
    put(stale.memoryNote, summary('different', secret))
    writeMemoryExport(v, edited.memoryNote, summary(edited.id, secret), edited.id)
    fs.appendFileSync(path.join(root, edited.memoryNote), 'A line I added.\n')
    put('Private.md', summary(linked.id, secret))
    fs.linkSync(path.join(root, 'Private.md'), path.join(root, linked.memoryNote))
    const protectedPaths = ['Private.md', ...[orphan, handwritten, edited, stale, linked].map((c) => c.memoryNote)]
    const originals = protectedPaths.map(read)
    noted.length = 0
    const result = forgetMemoryExports(v, [a, b, handwritten, edited, stale, linked, { id: 'linked', memoryNote: 'Ensemble/Chats/../../Private.md' }], [words], { title: 'Garden notes', body: words })
    same('only linked, intact exports are changed and reindexed, including pre-checksum exports', [result, noted], [{ changed: 3, skipped: 5 }, [team, a.memoryNote, b.memoryNote]])
    check('the collapsed and clipped forms leave both summaries, other text stays', [a, b].every((c) => !read(c.memoryNote).includes(secret) && read(c.memoryNote).includes('The rest stays.')))
    check('the mirror loses only the matching row', !read(team).includes(secret) && !read(team).includes('Garden notes') && read(team).includes('Keep this row'))
    same('short note has a precise team row, no matching across chats', forgetMemoryExports(v, [a], [], { title: 'A', body: 'OK' }).changed, 1)
    check('the short row is gone', !read(team).includes('**A**: OK') && read(team).includes('Keep this row'))
    same('no duplicate rewrite on a second pass', forgetMemoryExports(v, [a, b], [words]), { changed: 0, skipped: 0 })
    same('a title that also appears in the app’s instructions leaves the instructions alone', forgetMemoryExports(v, [], ['Ensemble']).changed, 0)
    same('an earlier version still in the mirror loses its whole row',
      forgetMemoryExports(v, [], ['Keep this row'], { title: 'Now', body: 'New', versions: [{ title: 'Other', body: 'Keep this row', at: 1 }] }).changed, 1)
    check('the earlier row is gone and the team file remains', !read(team).includes('**Other**') && read(team).includes('# Team memory'))
    check('a normal refresh also respects handwritten or edited notes', [handwritten, edited].every((c) => !writeMemoryExport(v, c.memoryNote, summary(c.id, 'new'), c.id)))
    same('private, untracked, handwritten, edited, wrong-chat and hard-linked files stay byte for byte', protectedPaths.map(read), originals)
    const manual = `---\ntype: memory\nsource: ensemble\nupdated: 2026-12-11\n---\n\n# Team memory\n\nMy own ${secret}\n`
    put(team, manual)
    same('a user file at the team path is protected on Forget and on refresh', [forgetMemoryExports(v, [], [secret]).skipped, writeMemoryExport(v, team, teamBody), read(team)], [1, false, manual])

    const redirected = path.join(root, 'redirected')
    fs.mkdirSync(redirected)
    fs.symlinkSync(path.join(root, 'Ensemble'), path.join(redirected, 'Ensemble'), process.platform === 'win32' ? 'junction' : 'dir')
    const before = read(orphan.memoryNote)
    same('a redirected parent blocks both mirror paths', forgetMemoryExports({ ...v, root: redirected }, [orphan], [secret]), { changed: 0, skipped: 2 })
    same('the redirected target stays untouched', read(orphan.memoryNote), before)
  } finally {
    fs.rmSync(root, { force: true, recursive: true })
  }
}

export default async function checks(c: Ctx): Promise<void> {
  memoryPrivacyFiles(c)
  const { hub } = await c.freshHub('memory-privacy')
  try {
    // The demo vault and the room marker are local fixtures. Never call rooms.share or start a server.
    const vault = hub['vault']!
    const lead = hub.lead()!
    const folder = hub.createFolder('Garden')
    hub.updateFolder(folder.id, { instructions: 'Private folder instructions' })
    const chat = hub.createChat({ cwd: c.work, title: 'Garden plan', folderId: folder.id })
    const session = hub['session'](chat, lead)
    const note = hub.memory.save({ title: 'Garden plan', body: secret, kind: 'preference' }, 'you')
    session.add({ kind: 'user', id: 'u', text: `Remember ${secret}`, ts: Date.now() })
    session.add({ kind: 'assistant', id: 'a', text: 'Details. '.repeat(80), ts: Date.now() })
    hub['writeChatNote'](chat)
    const read = (rel: string): string => fs.readFileSync(vault.absolute(rel), 'utf8')
    const rel = chat.memoryNote!
    const files = [team, rel]
    const prior = files.map(read)
    const previous = hub['toolsFor'](session)
    c.check('private mode retains the notebook, Vault tools and summaries', prior.every((s) => s.includes(secret)) && previous.some((t) => t.name === 'vault_context') && hub.briefingFor(chat.id, lead.id).includes('Private folder instructions'))
    hub.rooms['host'].markShared(chat.id, room)
    const ctx = hub['briefingContext'](chat, lead, true)
    c.check('an offline shared marker blocks private project, memory and vault context', !ctx.memory && !ctx.project && !ctx.vault && !hub['savedPreferences'](chat) && !hub.memoryCore(chat.id).ids.length)
    c.check('a new shared context has no private tools', !hub['toolsFor'](session).some((t) => privateTool(t.name)))
    const stale = await previous.find((t) => t.name === 'memory_search')!.run({ query: secret })
    c.check('a tool issued before sharing cannot return private text', !JSON.stringify(stale).includes(secret))
    session.add({ kind: 'user', id: 'other', text: 'A shared question', ts: Date.now() })
    hub['writeChatNote'](chat)
    c.same('a delayed export cannot add a shared turn to the private vault', files.map(read), prior)
    hub.settings.chatNotes = false
    hub.forgetMemory(note.id)
    c.check('deliberate Forget still cleans both saved exports when automatic notes are off', files.every((rel) => !read(rel).includes(secret)))
  } finally {
    await hub.dispose()
  }
}
