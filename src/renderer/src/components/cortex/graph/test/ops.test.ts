import { describe, expect, it } from 'vitest'
import type { GraphData, GraphNode } from '../types'
import { colorMap, colorKey, indexGraph, localSubgraph, shortestPath, searchNodes, passes, visibleIds, nearestInDirection, radiusFor, isOrphan, OTHER_COLOR, PALETTE, fold } from '../ops'
import { generateSynthetic } from '../synthetic'

const note = (id: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  title: id.replace(/\.md$/, '').split('/').pop()!,
  path: id,
  folder: id.includes('/') ? id.split('/')[0] : '(root)',
  tags: [],
  ...extra,
})

/** a - b - c - d chain, e isolated, ghost g linked from c. */
function chain(): GraphData {
  const nodes = [
    note('A/a.md', { tags: ['ads'], type: 'project', created: Date.UTC(2026, 0, 1), updated: Date.UTC(2026, 3, 1) }),
    note('A/b.md', { tags: ['ads', 'pricing'], created: Date.UTC(2026, 1, 1) }),
    note('B/c.md', { type: 'source', updated: Date.UTC(2026, 2, 1) }),
    note('B/d.md', {}),
    note('C/e.md', {}),
    { id: 'ghost:g', title: 'g', path: '', folder: '', tags: [], ghost: true },
  ]
  const edges = [
    { source: 'A/a.md', target: 'A/b.md', kind: 'link' as const },
    { source: 'A/b.md', target: 'B/c.md', kind: 'link' as const },
    { source: 'B/c.md', target: 'B/d.md', kind: 'link' as const },
    { source: 'B/c.md', target: 'ghost:g', kind: 'link' as const },
    { source: 'A/a.md', target: 'B/d.md', kind: 'suggested' as const, score: 0.9 },
  ]
  return { libraryId: 'test', nodes, edges }
}

describe('indexGraph', () => {
  it('counts degrees over resolved links only', () => {
    const idx = indexGraph(chain())
    expect(idx.degree.get('B/c.md')).toBe(3)
    expect(idx.degree.get('A/a.md')).toBe(1)
    expect(idx.adj.get('B/d.md')?.has('A/a.md')).toBe(false) // suggestion is not a link
  })

  it('finds orphans, but never ghosts', () => {
    const data = chain()
    const idx = indexGraph(data)
    expect(isOrphan(idx, data.nodes.find((n) => n.id === 'C/e.md')!)).toBe(true)
    expect(isOrphan(idx, data.nodes.find((n) => n.ghost)!)).toBe(false)
    expect(isOrphan(idx, data.nodes.find((n) => n.id === 'A/a.md')!)).toBe(false)
  })
})

describe('radiusFor', () => {
  it('follows the design spec clamp', () => {
    expect(radiusFor(0)).toBe(3.5)
    expect(radiusFor(4)).toBeCloseTo(3 + 1.9 * 2)
    expect(radiusFor(10_000)).toBe(15)
  })
})

describe('colour', () => {
  it('assigns the palette by frequency and puts the rest in slate', () => {
    const nodes = Array.from({ length: 10 }, (_, i) => note(`F${i}/x${i}.md`))
    // Ten folders with one note each: the first seven get the palette, the rest the "other" colour.
    const map = colorMap(nodes, 'folder')
    const colours = [...map.values()]
    expect(new Set(colours).size).toBe(PALETTE.length)
    expect(colours.filter((c) => c === OTHER_COLOR).length).toBe(3)
  })

  it('keys by type, tag and folder', () => {
    const g = note('A/x.md', { type: 'decision', tags: ['pricing'] })
    expect(colorKey(g, 'type')).toBe('decision')
    expect(colorKey(g, 'tag')).toBe('pricing')
    expect(colorKey(g, 'folder')).toBe('A')
    expect(colorKey(note('loose.md'), 'tag')).toBe('(untagged)')
  })
})

describe('filters', () => {
  it('filters by folder, type, tag, ghosts and orphans', () => {
    const data = chain()
    const idx = indexGraph(data)
    expect([...visibleIds(idx, data, { folders: ['A'] })].sort()).toEqual(['A/a.md', 'A/b.md'])
    expect([...visibleIds(idx, data, { types: ['source'] })]).toEqual(['B/c.md'])
    expect([...visibleIds(idx, data, { tags: ['pricing'] })]).toEqual(['A/b.md'])
    expect(visibleIds(idx, data, { hideGhosts: true }).has('ghost:g')).toBe(false)
    expect([...visibleIds(idx, data, { onlyOrphans: true })]).toEqual(['C/e.md'])
  })

  it('applies a time window by created or updated and drops undated notes while it is set', () => {
    const data = chain()
    const idx = indexGraph(data)
    const from = Date.UTC(2026, 0, 15)
    const created = visibleIds(idx, data, { time: { from, by: 'created' } })
    expect(created.has('A/a.md')).toBe(false) // created 1 Jan, before the window
    expect(created.has('A/b.md')).toBe(true) // created 1 Feb
    expect(created.has('B/d.md')).toBe(false) // no date at all
    const updated = visibleIds(idx, data, { time: { to: Date.UTC(2026, 2, 31), by: 'updated' } })
    expect(updated.has('A/a.md')).toBe(false) // updated April
    expect(updated.has('B/c.md')).toBe(true)
    expect(passes(idx, data.nodes[0], {})).toBe(true)
  })
})

describe('localSubgraph', () => {
  it('follows links both ways, up to the depth, clamped to 1..3', () => {
    const idx = indexGraph(chain())
    expect([...localSubgraph(idx, 'A/a.md', 1)].sort()).toEqual(['A/a.md', 'A/b.md'])
    expect([...localSubgraph(idx, 'A/a.md', 2)].sort()).toEqual(['A/a.md', 'A/b.md', 'B/c.md'])
    expect(localSubgraph(idx, 'A/a.md', 9).has('B/d.md')).toBe(true) // clamped to 3 hops, reaches d
    expect(localSubgraph(idx, 'A/a.md', 0).size).toBe(2) // clamped to depth 1
    expect(localSubgraph(idx, 'C/e.md', 3).size).toBe(1) // isolated
  })
})

describe('shortestPath', () => {
  it('returns the fewest hops, in order', () => {
    const idx = indexGraph(chain())
    expect(shortestPath(idx, 'A/a.md', 'B/d.md')).toEqual(['A/a.md', 'A/b.md', 'B/c.md', 'B/d.md'])
    expect(shortestPath(idx, 'B/d.md', 'A/a.md')).toEqual(['B/d.md', 'B/c.md', 'A/b.md', 'A/a.md'])
    expect(shortestPath(idx, 'A/a.md', 'A/a.md')).toEqual(['A/a.md'])
  })

  it('returns null when the notes are not connected or a note is missing', () => {
    const idx = indexGraph(chain())
    expect(shortestPath(idx, 'A/a.md', 'C/e.md')).toBeNull()
    expect(shortestPath(idx, 'A/a.md', 'Nope.md')).toBeNull()
  })

  it('finds the path on a large synthetic graph', () => {
    const data = generateSynthetic(5000, 3)
    const idx = indexGraph(data)
    const ids = data.nodes.filter((n) => !n.ghost).map((n) => n.id)
    const p = shortestPath(idx, ids[0], ids[ids.length - 1])
    expect(p === null || p[0] === ids[0]).toBe(true)
    if (p) {
      for (let i = 0; i + 1 < p.length; i++) expect(idx.adj.get(p[i])?.has(p[i + 1])).toBe(true)
    }
  })
})

describe('search', () => {
  it('matches every term, ignores case and accents, ranks title prefix first', () => {
    const data: GraphData = {
      libraryId: 't',
      nodes: [note('x/Ads engine.md'), note('y/Notes on ads.md'), note('z/Éléphant.md', { tags: ['zoo'] })],
      edges: [],
    }
    expect(searchNodes(data, 'ADS')[0]).toBe('x/Ads engine.md')
    expect(searchNodes(data, 'ads engine')).toEqual(['x/Ads engine.md'])
    // A note whose title is exactly what was typed comes before notes that merely start with it.
    const two = { ...data, nodes: [{ ...data.nodes[0], id: 'a/Pricing strategy.md', path: 'a/Pricing strategy.md', title: 'Pricing strategy' }, { ...data.nodes[0], id: 'b/Pricing.md', path: 'b/Pricing.md', title: 'Pricing' }] }
    expect(searchNodes(two, 'pricing')[0]).toBe('b/Pricing.md')
    expect(searchNodes(data, 'elephant')).toEqual(['z/Éléphant.md'])
    expect(searchNodes(data, 'zoo')).toEqual(['z/Éléphant.md'])
    expect(searchNodes(data, '   ')).toEqual([])
    expect(fold('Éléphant')).toBe('elephant')
  })
})

describe('nearestInDirection', () => {
  const from = { x: 0, y: 0 }
  it('picks the nearest candidate inside the 90 degree cone', () => {
    const c = [
      { id: 'right-near', x: 2, y: 0.5 },
      { id: 'right-far', x: 9, y: 0 },
      { id: 'up', x: 0.5, y: -3 },
    ]
    expect(nearestInDirection(from, 'right', c)).toBe('right-near')
    expect(nearestInDirection(from, 'up', c)).toBe('up')
    expect(nearestInDirection(from, 'left', c)).toBeNull()
  })
})
