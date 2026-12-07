import { describe, expect, it, vi } from 'vitest'
import { TextSimilarityProvider } from '../suggest'
import { acceptSuggestion, linkTextFor, type WriterLike } from '../accept'
import type { GraphData, GraphNode } from '../types'

const n = (id: string, title: string, extra: Partial<GraphNode> = {}): GraphNode => ({ id, title, path: id, folder: id.split('/')[0], tags: [], ...extra })

describe('TextSimilarityProvider', () => {
  it('suggests notes that share distinctive words and are not linked yet', () => {
    const nodes = [
      n('Ideas/Vector search for notes.md', 'Vector search for notes', { tags: ['search'] }),
      n('Engines/Search engine design.md', 'Search engine design', { tags: ['search'] }),
      n('Journal/Lunch.md', 'Lunch'),
      n('Journal/Walk.md', 'Walk'),
    ]
    const data: GraphData = { libraryId: 't', nodes, edges: [] }
    const s = new TextSimilarityProvider({ maxDocFreq: 1 }).suggest(data, { minScore: 0.1 })
    const pairs = s.map((x) => [x.source, x.target].sort().join('|'))
    expect(pairs).toContain(['Ideas/Vector search for notes.md', 'Engines/Search engine design.md'].sort().join('|'))
    expect(s.every((x) => x.score >= 0 && x.score <= 1)).toBe(true)
  })

  it('never suggests a link that already exists, nor a note to itself', () => {
    const nodes = [n('A/x.md', 'Search tool'), n('A/y.md', 'Search tool')]
    const data: GraphData = { libraryId: 't', nodes, edges: [{ source: 'A/x.md', target: 'A/y.md', kind: 'link' }] }
    const s = new TextSimilarityProvider({ maxDocFreq: 1 }).suggest(data, { minScore: 0 })
    expect(s).toEqual([])
  })

  it('skips ghosts and returns nothing for a tiny library', () => {
    const data: GraphData = { libraryId: 't', nodes: [n('A/x.md', 'Only')], edges: [] }
    expect(new TextSimilarityProvider().suggest(data)).toEqual([])
  })
})

describe('acceptSuggestion', () => {
  const src = n('Projects/Northwind.md', 'Northwind')
  const dst = n('Ideas/Vector search.md', 'Vector search')

  it('appends a wikilink with the note hash as the optimistic lock', async () => {
    const write = vi.fn(() => ({ path: src.path, hash: 'h2' }))
    const vault: WriterLike = { read: () => ({ hash: 'h1' }), write }
    const res = await acceptSuggestion(vault, src, dst, [src, dst])
    expect(write).toHaveBeenCalledWith('Projects/Northwind.md', '\n[[Vector search]]\n', { mode: 'append', expectedHash: 'h1' })
    expect(res).toEqual({ path: 'Projects/Northwind.md', hash: 'h2', line: '[[Vector search]]' })
  })

  it('refuses ghosts and notes that are gone', async () => {
    const vault: WriterLike = { read: () => null, write: vi.fn() }
    await expect(acceptSuggestion(vault, src, { ...dst, ghost: true, path: '' }, [])).rejects.toThrow()
    await expect(acceptSuggestion(vault, src, dst, [])).rejects.toThrow(/no longer/)
  })

  it('uses the path when two notes share a title', () => {
    const other = n('Archive/Vector search.md', 'Vector search')
    expect(linkTextFor(dst, [dst, other])).toBe('Ideas/Vector search')
    expect(linkTextFor(dst, [dst])).toBe('Vector search')
  })
})
