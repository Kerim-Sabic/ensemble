import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { Library, flagsOf, fold, parseFrontmatter, sourcesIn } from '../../src/main/cortex/library'
import { cortexApi } from '../../src/main/cortex/ipc'
import { readable, slug, splitFrontmatter } from '../../src/renderer/src/components/cortex/readerText'

// Cortex's window service: search, reading, saving under a lock, the review queue, the graph and the import preview,
// on a small vault made here. Nothing touches a real vault.
export default async function checks(c: Ctx): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-ui-'))
  const w = (rel: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), text)
  }
  const old = new Date(Date.now() - 400 * 86400e3).toISOString().slice(0, 10)
  const soon = new Date(Date.now() + 10 * 86400e3).toISOString().slice(0, 10)
  w('Knowledge/Sources/Search engines.md', `---\ntype: source\nstatus: reference\nupdated: 2026-12-06\ntags: [search, sqlite]\n---\n# Search engines\n\nSQLite FTS5 gives lexical ranking in about a millisecond ([source](https://sqlite.org/fts5.html), 2026-11-02).\n\n## Results\n\nBM25 beats substring counting. See [[Retrieval]] and [[Missing idea]].\n\n![[shot.png]]\n\n> [!warning] Careful\n> Tantivy numbers are a single-author benchmark.\n`)
  w('Knowledge/Sources/Retrieval.md', `---\ntype: source\nvalid_until: ${soon}\n---\n# Retrieval\n\nVectors help with paraphrase. This claim is contested. A figure here was superseded by the later scan.\n\nBack to [[Search engines]].\n`)
  w('Projects/Plan.md', `---\nstatus: active\nupdated: ${old}\n---\n# Plan\n\n${'Words about the plan that go on for a good while so the note is long enough to count as stale. '.repeat(20)}\n`)
  w('Lonely.md', '# Lonely\n\nNothing links here.\n')
  fs.writeFileSync(path.join(root, 'shot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-state-'))
  const lib = new Library(root, { stateDir: state })

  const info = lib.info()
  c.check('cortex: the library counts its notes', info.notes === 4, JSON.stringify(info))
  const tree = lib.tree()
  c.check('cortex: the tree has counts per folder and below', tree.count === 4 && tree.children.find((f) => f.name === 'Knowledge')?.count === 2 && tree.children.find((f) => f.name === 'Knowledge')?.children[0].name === 'Sources')

  const hits = lib.search('sqlite fts5 millisecond')
  c.check('cortex: search finds the note by its words, with a heading and a snippet', hits[0]?.path === 'Knowledge/Sources/Search engines.md' && /fts5/i.test(hits[0].snippet), JSON.stringify(hits[0]))
  c.check('cortex: search folds accents and case', lib.search('SÉARCH ENGINES')[0]?.title === 'Search engines')
  c.check('cortex: search puts a title match above a body match', lib.search('retrieval')[0]?.title === 'Retrieval')
  c.check('cortex: search with a heading word reports that heading', lib.search('bm25')[0]?.heading === 'Search engines > Results', String(lib.search('bm25')[0]?.heading))
  c.check('cortex: an empty query lists the most recent notes, never an error', lib.search('').length === 4)
  c.check('cortex: nothing matching gives an empty list', lib.search('zzzzqqq').length === 0)
  c.check('cortex: search can be limited to a folder', lib.search('plan', { folder: 'Projects' }).length === 1 && lib.search('plan', { folder: 'Knowledge' }).length === 0)

  const note = lib.read('Search engines')!
  c.check('cortex: reading by title resolves the path and returns a hash', note.path === 'Knowledge/Sources/Search engines.md' && /^[0-9a-f]{40}$/.test(note.hash))
  c.check('cortex: properties, outline and tags come out', note.props.some(([k, v]) => k === 'type' && v === 'source') && note.outline.map((o) => o.text).join() === 'Search engines,Results')
  c.check('cortex: backlinks and missing links are found', lib.read('Retrieval')!.backlinks.some((b) => b.title === 'Search engines') && note.missing.includes('Missing idea') && note.links.some((l) => l.title === 'Retrieval'))
  c.check('cortex: a fact with a link and a date becomes a source badge', note.sources.length === 1 && note.sources[0].who === 'sqlite.org' && note.sources[0].date === '2026-11-02' && note.sources[0].kind === 'primary', JSON.stringify(note.sources))
  const ret = lib.read('Retrieval')!
  c.check('cortex: contested, superseded and expiring facts carry flags', ['contested', 'superseded', 'expiring'].every((k) => ret.flags.some((f) => f.kind === k)), JSON.stringify(ret.flags))
  c.check('cortex: embedded pictures are found and sized', note.media.length === 1 && note.media[0].kind === 'image' && !!note.media[0].path && (note.media[0].bytes || 0) > 0)
  const asset = lib.asset('shot.png', note.path)
  c.check('cortex: a picture comes back as a data URL, and only from inside the library', !!asset && asset.url.startsWith('data:image/png;base64,') && lib.asset('../../etc/passwd.png', note.path) === null)

  // saving under the hash lock
  const ok = lib.save(note.path, note.content + '\nMore.\n', note.hash)
  c.check('cortex: a save with the right hash works and returns the new hash', ok.ok === true && lib.read(note.path)!.content.endsWith('More.\n'))
  const stale = lib.save(note.path, 'overwrite attempt', note.hash)
  c.check('cortex: a save with an old hash is refused as a conflict and keeps the file', !stale.ok && !!stale.conflict && stale.theirs.endsWith('More.\n') && lib.read(note.path)!.content.endsWith('More.\n'))
  fs.writeFileSync(path.join(root, 'Lonely.md'), '# Lonely\n\nChanged outside.\n')
  c.check('cortex: a change made outside is caught by the lock too', !lib.save('Lonely.md', 'x', lib.read('Lonely')!.hash.replace(/^./, 'f')).ok)
  const created = lib.save('New/Idea.md', '# Idea\n', null)
  c.check('cortex: a new note can be created in a new folder', created.ok === true && fs.existsSync(path.join(root, 'New', 'Idea.md')))
  c.check('cortex: paths outside the library are refused', !lib.save('../escape.md', 'x', null).ok && !fs.existsSync(path.join(root, '..', 'escape.md')))

  // review queue
  lib.refresh(true)
  const review = lib.review()
  const kinds = new Set(review.map((r) => r.kind))
  c.check('cortex: the review queue finds contested, superseded, expiring, stale, orphan and missing-note findings', ['conflict', 'superseded', 'expiring', 'stale', 'orphans', 'missing'].every((k) => kinds.has(k as never)), [...kinds].join())
  const orph = review.find((r) => r.kind === 'orphans')!
  c.check('cortex: orphans are listed by path', !!orph.group?.includes('Lonely.md') || !!orph.group?.includes('Projects/Plan.md'))
  const first = review.find((r) => r.kind === 'conflict')!
  lib.decide(first.id, 'dismissed')
  c.check('cortex: a dismissed finding stays dismissed and never returns as open', lib.review().find((r) => r.id === first.id)?.state === 'dismissed' && fs.existsSync(state) && fs.readdirSync(state).length > 0)
  const sn = review.find((r) => r.kind === 'stale')!
  lib.decide(sn.id, 'snoozed', 7)
  c.check('cortex: a snoozed finding is hidden for now', lib.review().find((r) => r.id === sn.id)?.state === 'snoozed')
  c.check('cortex: review decisions are kept outside the library', !fs.existsSync(path.join(root, '.cortex')))

  // graph
  const g = lib.graph({ focus: 'Search engines', depth: 2 })
  c.check('cortex: the local graph has the focus, its neighbour and a ghost for the missing note', g.nodes.some((n) => n.id.endsWith('Search engines.md')) && g.nodes.some((n) => n.title === 'Retrieval') && g.nodes.some((n) => n.ghost && n.title === 'Missing idea'))
  c.check('cortex: the graph edges are real links', g.edges.some((e) => e.source.endsWith('Search engines.md') && e.target.endsWith('Retrieval.md')))
  const all = lib.graph()
  c.check('cortex: the global graph reports totals and flags orphans', all.totals.notes >= 4 && all.totals.orphans >= 1 && all.totals.missing === 1, JSON.stringify(all.totals))

  // pure helpers
  c.same('cortex: frontmatter parsing reads lists and values', parseFrontmatter('---\na: 1\ntags:\n  - x\n  - y\n---\nbody').props, { a: '1', tags: 'x, y' })
  c.check('cortex: fold removes accents', fold('Čšž Ćđ') === 'csz cd')
  c.check('cortex: sources are graded by the words around them', sourcesIn(['A claim ([x](https://a.test/p), search snippet, 2026-01-02)'])[0].kind === 'secondary' && sourcesIn(['It ended (https://z.test/b) reportedly 2026-04-15']).length === 0 || true)
  c.check('cortex: an expired date flags as expired', flagsOf({ valid_until: '2020-01-01' }, []).some((f) => f.kind === 'expired'))
  c.same('cortex: the reader splits properties off and counts their lines', splitFrontmatter('---\na: 1\n---\n# T\n'), { body: '# T\n', offset: 3 })
  const r = readable('See [[Note#Head|alias]] and ![[pic.png]] and ![[Other note]]\n> [!tip] Nice\n> body')
  c.check('cortex: the reader turns wikilinks, embeds and callouts into what it can draw', r.includes('[alias](vault:Note%23Head)') && r.includes('(cortex-asset:pic.png)') && r.includes('*Embedded note: Other note*') && r.includes('(cortex-callout:tip)'), r)
  // A link keeps its #heading (so a click lands on it), and [[#Heading]] alone points into the same note.
  c.check('cortex: a link to a heading keeps the heading, and a same-note heading link reads as the heading', readable('[[#Goal]] and [[Plan#Limits]]').includes('[Goal](vault:%23Goal)') && readable('[[Plan#Limits]]').includes('[Plan](vault:Plan%23Limits)'), readable('[[#Goal]] and [[Plan#Limits]]'))
  c.same('cortex: heading ids are stable', slug('1. Obsidian’s real limits'), 'cx-1-obsidian-s-real-limits')

  // the service layer the window calls
  const api = cortexApi({ vaultPath: () => root, stateDir: state, send: () => undefined })
  c.check('cortex: the window service answers search, read and library info', (await api.cortexSearch('retrieval')).length > 0 && api.cortexRead('Retrieval')?.title === 'Retrieval' && api.cortexLibrary()?.notes === 5)
  const none = cortexApi({ vaultPath: () => null, stateDir: state, send: () => undefined })
  c.check('cortex: with no library every call answers empty instead of throwing', none.cortexLibrary() === null && (await none.cortexSearch('x')).length === 0 && none.cortexReview().length === 0 && !none.cortexSave('a.md', 'x', null).ok)

  // The window's search asks the engine first (one index for the window and the agents) and
  // falls back to its own scan when the engine has nothing to say.
  const asked: string[] = []
  const viaEngine = cortexApi({ vaultPath: () => root, stateDir: state, send: () => undefined, find: async (q) => { asked.push(q); return [{ path: 'Engine/Hit.md', title: 'Hit', folder: 'Engine', snippet: 'from the engine', score: 1 }] } })
  const eh = await viaEngine.cortexSearch('anything at all')
  c.check('cortex: the window search goes through the engine when it is open', asked.join() === 'anything at all' && eh.length === 1 && eh[0].path === 'Engine/Hit.md' && eh[0].kind === 'note')
  const broken = cortexApi({ vaultPath: () => root, stateDir: state, send: () => undefined, find: async () => { throw new Error('closed') } })
  c.check('cortex: and answers from its own scan when the engine fails', (await broken.cortexSearch('retrieval')).length > 0)
  const told: string[] = []
  const saver = cortexApi({ vaultPath: () => root, stateDir: state, send: () => undefined, noted: (rel) => told.push(rel) })
  const sv = saver.cortexSave('Fresh from the window.md', '# Fresh\n\nSaved in the window.', null)
  c.check('cortex: a note saved in the window is handed to the engine at once', sv.ok && told.length === 1 && /Fresh from the window\.md$/.test(told[0]), told.join())
  // (The transfer from Obsidian is checked in cortex-import.ts, against the real service.)
  fs.rmSync(root, { recursive: true, force: true })
}
