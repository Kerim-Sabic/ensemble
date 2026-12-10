import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { ConflictError, Vault } from '../../src/main/vault'
import { Recall } from '../../src/main/recall'
import { ChatSearch } from '../../src/cortex/service'
import type { Embedder } from '../../src/cortex/types'
import type { Chat, Item, VaultHit } from '../../src/shared/types'
import type { TeamTool } from '../../src/main/providers/types'

// Cortex inside Ensemble: the vault tools keep their contracts, writes are locked, search says when it ran by
// words only, and the chat index sees new messages without reading every transcript again.

const NOTES: Record<string, string> = {
  'AGENTS.md': '# Guide\n\nProjects in `Projects/`.\n',
  'Projects/Storefront.md': '---\ntype: project\nstatus: active\nupdated: 2026-11-10\n---\n\n# Storefront\n\nThe web shop.\n\n## Decisions\n- [[Decisions/Three pricing tiers|Three pricing tiers]]\n',
  'Decisions/Three pricing tiers.md': '---\ntype: decision\nstatus: accepted\nupdated: 2026-11-02\n---\n\n# Three pricing tiers\n\nStarter, Team and Scale. Annual billing gets a discount. See [[Projects/Storefront|Storefront]].\n',
  'Knowledge/Checkout flows.md': '---\ntype: concept\n---\n\n# Checkout flows\n\nA hosted checkout page converts better than an embedded form. Webhooks are the source of truth for payment.\n',
  'Knowledge/Sleep and recovery.md': '# Sleep and recovery\n\nSeven to nine hours a night. Muscles repair while you rest.\n',
}

function makeVault(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-check-vault-'))
  for (const [rel, text] of Object.entries(NOTES)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), text, 'utf8')
  }
  return root
}

/** A tiny embedder for checks: a word-hashing vector, slow on documents so the words-only window can be seen. */
function slowEmbedder(docDelayMs: number): Embedder {
  const dim = 64
  const vec = (text: string): Float32Array => {
    const v = new Float32Array(dim)
    for (const w of text.toLowerCase().match(/[a-z]{3,}/g) || []) {
      let h = 0
      for (let i = 0; i < w.length; i++) h = (h * 31 + w.charCodeAt(i)) >>> 0
      v[h % dim] += 1
    }
    let n = 0
    for (const x of v) n += x * x
    n = Math.sqrt(n) || 1
    return v.map((x) => x / n)
  }
  return {
    id: 'check-hash-64',
    dim,
    embedQuery: async (t) => vec(t),
    embedDocuments: async (ts) => {
      await new Promise((r) => setTimeout(r, docDelayMs))
      return ts.map(vec)
    },
  }
}

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-check-data-'))

  // ───────────── the tool contracts, by words ─────────────
  {
    const root = makeVault()
    const v = new Vault(root, { dataDir: data, semantic: false, worker: false })
    await v.warm()
    const hits = v.search('pricing tiers')
    const keys: (keyof VaultHit)[] = ['path', 'title', 'folder', 'snippet']
    check('cortex: vault search finds the note by its words, as a VaultHit', hits[0]?.path === 'Decisions/Three pricing tiers.md' && keys.every((k) => typeof hits[0][k] === 'string') && hits[0].type === 'decision' && hits[0].updated === '2026-11-02', JSON.stringify(hits[0]))
    check('cortex: the index lives under the app data, nothing is written into the vault', !fs.existsSync(path.join(root, '.cortex')) && !fs.existsSync(path.join(root, '.index')) && fs.readdirSync(path.join(data, 'cortex', 'vaults')).length === 1)
    const text = await v.searchText({ query: 'pricing tiers', limit: 3 })
    check('cortex: vault_search answers with the path first and a line of context', text.startsWith('Decisions/Three pricing tiers.md (decision, accepted, updated 2026-11-02)') && /Starter, Team and Scale/.test(text), text.slice(0, 200))
    check('cortex: with words only by choice, the answer carries no "words only" note', !/\n\n\(/.test(text))
    const none = await v.searchText({ query: 'zebra crossing' })
    check('cortex: nothing found says so', /^No note in the vault matches that/.test(none), none)
    const ctx = await v.contextText({ question: 'what are the pricing tiers called?', budget: 400 })
    check('cortex: vault_context hands over the passage that answers, with its path and lines', /^Decisions\/Three pricing tiers\.md.*\(lines \d+-\d+\)/.test(ctx) && /Starter, Team and Scale/.test(ctx) && /about \d+ tokens/.test(ctx), ctx.slice(0, 300))
    check('cortex: vault_context with nothing to go on says so', /^Nothing in the notes answers/.test(await v.contextText({ question: 'zebra crossing' })) && /^Say what you want to know/.test(await v.contextText({})))
    same('cortex: a [[link]] resolves to its note', v.resolve('[[Three pricing tiers]]'), ['Decisions/Three pricing tiers.md'])
    same('cortex: the project note for a working folder', v.projectNote(path.join(os.tmpdir(), 'storefront')), 'Projects/Storefront.md')
    const n = v.read('Projects/Storefront.md')
    check('cortex: vault_read gives the text, links, backlinks and a hash', !!n && /The web shop/.test(n.content) && n.links.some((l) => /three pricing tiers/i.test(l)) && n.backlinks.includes('Decisions/Three pricing tiers.md') && /^[0-9a-f]{8,}$/.test(n.hash || ''), JSON.stringify(n && { links: n.links, back: n.backlinks, hash: n.hash }))

    // ───────────── writes under the lock ─────────────
    const first = n!.hash!
    const a = v.save({ path: 'Projects/Storefront.md', content: '- Annual is 20% off.', mode: 'section', heading: 'Decisions', expectedHash: first })
    check('cortex: a write with the hash just read goes through and returns the new hash', !a.created && a.hash !== first && /20% off/.test(fs.readFileSync(path.join(root, 'Projects/Storefront.md'), 'utf8')), JSON.stringify(a))
    let refused: unknown = null
    try {
      v.save({ path: 'Projects/Storefront.md', content: '- Annual is 15% off.', mode: 'append', expectedHash: first })
    } catch (e) {
      refused = e
    }
    check('cortex: a write with an old hash is refused, and nothing is written', refused instanceof ConflictError && (refused as ConflictError).currentHash === a.hash && !/15% off/.test(fs.readFileSync(path.join(root, 'Projects/Storefront.md'), 'utf8')), String(refused))
    fs.appendFileSync(path.join(root, 'Projects/Storefront.md'), '\nEdited by hand in Obsidian.\n')
    let outside: unknown = null
    try {
      v.save({ path: 'Projects/Storefront.md', content: '- Late note.', mode: 'append', expectedHash: a.hash })
    } catch (e) {
      outside = e
    }
    check('cortex: a change made outside the app since the read also refuses the write', outside instanceof ConflictError, String(outside))
    const free = v.save({ path: 'Projects/Storefront.md', content: '- Without a hash it adds as before.', mode: 'append' })
    check('cortex: without a hash a write goes through as it always did', !free.created && /Edited by hand/.test(fs.readFileSync(path.join(root, 'Projects/Storefront.md'), 'utf8')) && /as before/.test(fs.readFileSync(path.join(root, 'Projects/Storefront.md'), 'utf8')))
    let exists: unknown = null
    try {
      v.save({ path: 'Projects/Storefront.md', content: 'x', mode: 'create' })
    } catch (e) {
      exists = e
    }
    check('cortex: create never overwrites a note that is there', exists instanceof Error && /already exists/.test(String(exists)), String(exists))
    const made = v.save({ path: 'Knowledge/New idea', content: '# New idea\n\nA fresh note about webhooks.', mode: 'create' })
    check('cortex: a note written by the app is found by search at once', made.created && made.path === 'Knowledge/New idea.md' && v.search('fresh webhooks')[0]?.path === 'Knowledge/New idea.md', JSON.stringify(v.search('fresh webhooks').map((h) => h.path)))
    await v.close()
  }

  // ───────────── the tools themselves, on the hub ─────────────
  {
    const hub = c.hub
    const h = hub as unknown as { session(chat: Chat, a: unknown): unknown; toolsFor(s: unknown): TeamTool[]; vault: Vault | null }
    if (h.vault) {
      const chat = hub.createChat({ cwd: c.work, title: 'Cortex tools' })
      const tools = h.toolsFor(h.session(chat, c.lead))
      const run = (name: string, a: Record<string, unknown>): Promise<string> => Promise.resolve(tools.find((t) => t.name === name)!.run(a)).then(String)
      const made = await run('vault_save', { path: 'Knowledge/Cortex tool check.md', content: '# Cortex tool check\n\nWritten by the checks.', mode: 'create' })
      const hash = /\(hash ([0-9a-f]+)\)/.exec(made)?.[1]
      check('cortex tools: vault_save says what it wrote and its hash', /^Created Knowledge\/Cortex tool check\.md \(hash [0-9a-f]+\)\./.test(made) && !!hash, made)
      const read = await run('vault_read', { note: 'Knowledge/Cortex tool check.md' })
      check('cortex tools: vault_read gives the same hash', read.includes(`hash="${hash}"`), read.slice(0, 120))
      await run('vault_save', { path: 'Knowledge/Cortex tool check.md', content: 'A second line.', mode: 'append', expected_hash: hash })
      const stale = await run('vault_save', { path: 'Knowledge/Cortex tool check.md', content: 'A stale line.', mode: 'append', expected_hash: hash })
      check('cortex tools: a stale hash is refused in words an agent can act on', /^Not written: Knowledge\/Cortex tool check\.md was changed by someone else after you read it\. Read it again with vault_read/.test(stale), stale)
      const found = await run('vault_search', { query: 'cortex tool check' })
      check('cortex tools: vault_search finds it', found.startsWith('Knowledge/Cortex tool check.md'), found.slice(0, 160))
      await hub.deleteChat(chat.id)
    } else check('cortex tools: the demo hub has a vault to test with', false)
  }

  // ───────────── words only until meaning is ready, and saying so ─────────────
  {
    const root = makeVault()
    const v = new Vault(root, { dataDir: data, worker: false, embedder: slowEmbedder(400) })
    await v.warm()
    const early = await v.find('getting enough rest at night')
    const earlyText = await v.searchText({ query: 'getting enough rest at night' })
    check('cortex fallback: before vectors exist the search runs by words and says so', early.mode === 'lexical' && /Search by meaning is being prepared/.test(early.note || '') && /\n\n\(Search by meaning is being prepared[^)]*\)$/.test(earlyText), JSON.stringify({ mode: early.mode, note: early.note, state: v.state?.phase }))
    const end = Date.now() + 15_000
    while (Date.now() < end && !(v.state?.phase === 'ready' && v.state.vectors >= v.state.total && v.state.total > 0)) await c.pause(50)
    const later = await v.find('getting enough rest at night')
    check('cortex fallback: once vectors exist the same search runs by words and meaning, with no note', later.mode === 'hybrid' && !later.note, JSON.stringify({ mode: later.mode, note: later.note, state: v.state }))
    check('cortex fallback: the vault info says how far meaning search is', v.info().index?.phase === 'ready' && v.info().index!.vectors === v.info().index!.total, JSON.stringify(v.info().index))
    await v.close()
  }

  // ───────────── the chat index stays fresh ─────────────
  {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-check-chats-'))
    const chat = { id: 'c1', title: 'Launch plan', cwd: dataDir, createdAt: 0, updatedAt: 0, permission: 'ask' } as unknown as Chat
    const dir = path.join(dataDir, 'chats', chat.id)
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'acc1.json')
    const rows: Item[] = [{ id: 'r1', kind: 'user', ts: Date.now() - 60_000, text: 'Book the venue in Mostar for the launch party.' } as Item]
    fs.writeFileSync(file, JSON.stringify(rows))
    const open: Item[] = [{ id: 'o1', kind: 'user', ts: Date.now(), text: 'Ask the printer about the banners.' } as Item]
    const recall = new Recall({ dataDir, chats: () => [chat], liveItems: () => null, live: () => [{ chatId: 'c1', accountId: 'acc2', items: open }], nameOf: () => 'Main' })
    const a = await recall.search('venue in Mostar')
    check('chat index: a message on disk is found, with its chat and row', a[0]?.itemId === 'r1' && a[0].chatId === 'c1' && a[0].title === 'Launch plan' && a[0].who === 'you', JSON.stringify(a[0]))
    const b = await recall.search('printer banners')
    check('chat index: a message of an open chat is found before it reaches the disk', b[0]?.itemId === 'o1', JSON.stringify(b.map((x) => x.itemId)))
    open.push({ id: 'o2', kind: 'assistant', ts: Date.now(), text: 'The printer can deliver the banners by Friday.' } as Item)
    const c2 = await recall.search('deliver by Friday')
    check('chat index: a new row of an open chat is found on the next search', c2[0]?.itemId === 'o2' && c2[0].who === 'Main', JSON.stringify(c2.map((x) => x.itemId)))
    recall.forget('c1')
    const gone = (await recall.search('venue in Mostar')).filter((x) => x.chatId === 'c1' && x.itemId === 'r1')
    check('chat index: a deleted chat leaves the index', !gone.length)
    await recall.close()

    // A transcript that changes on disk is read again, and only it.
    const cs = new ChatSearch({ chatsDir: path.join(dataDir, 'chats'), indexDir: path.join(dataDir, 'cortex2'), live: () => [], recheckMs: 0 })
    await cs.sync(true)
    check('chat index: the file is in the index', (await cs.search('venue Mostar'))[0]?.itemId === 'r1')
    rows.push({ id: 'r2', kind: 'assistant', ts: Date.now(), text: 'The venue confirmed the booking for Saturday.' } as Item)
    fs.writeFileSync(file, JSON.stringify(rows))
    const fresh = await cs.search('venue confirmed booking')
    check('chat index: a transcript changed on disk is read again before the next search', fresh[0]?.itemId === 'r2', JSON.stringify(fresh.map((x) => x.itemId)))
    const t = performance.now()
    await cs.search('venue')
    check('chat index: a search with nothing new to read is quick', performance.now() - t < 200, `${Math.round(performance.now() - t)} ms`)
    await cs.close()
    const reopened = new ChatSearch({ chatsDir: path.join(dataDir, 'chats'), indexDir: path.join(dataDir, 'cortex2'), live: () => [], recheckMs: 0 })
    check('chat index: it is kept on disk, so a restart does not read the transcripts again before the first search', reopened.index.size === 2 && (await reopened.search('confirmed booking'))[0]?.itemId === 'r2', `${reopened.index.size} rows`)
    await reopened.close()
  }
}
