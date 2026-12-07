import { describe, expect, it } from 'vitest'
import { fromEngineGraph, parseDate, tagsOf, splitRegion, type EngineGraphLike, type EngineNode, type PropertiesReader } from '../adapter'

const node = (path: string, extra: Partial<EngineNode> = {}): EngineNode => ({
  path,
  title: path.replace(/\.md$/, '').split('/').pop()!,
  folder: path.includes('/') ? path.split('/')[0] : '(root)',
  tags: [],
  links: 0,
  inlinks: 0,
  ...extra,
})

const props = (map: Record<string, Record<string, string | string[]>>): PropertiesReader => ({
  properties: (rel) => map[rel] ?? null,
})

describe('fromEngineGraph', () => {
  it('maps notes: title, folder, type, status, tags and dates', () => {
    const g: EngineGraphLike = {
      nodes: [
        node('Projects/Northwind.md', { type: 'project', status: 'active', tags: ['Ads', 'pricing'], created: '2026-01-05', updated: '2026-02-01' }),
        node('Ideas/Loose.md'),
      ],
      edges: [],
    }
    const d = fromEngineGraph(g, 'lib')
    expect(d.libraryId).toBe('lib')
    const m = d.nodes.find((n) => n.id === 'Projects/Northwind.md')!
    expect(m.title).toBe('Northwind')
    expect(m.folder).toBe('Projects')
    expect(m.type).toBe('project')
    expect(m.status).toBe('active')
    expect(m.tags).toEqual(['ads', 'pricing'])
    expect(m.created).toBe(Date.parse('2026-01-05'))
    expect(m.updated).toBe(Date.parse('2026-02-01'))
    expect(d.nodes.find((n) => n.id === 'Ideas/Loose.md')!.type).toBeUndefined()
  })

  it('takes the brain region from frontmatter through the properties reader', () => {
    const g: EngineGraphLike = { nodes: [node('a.md'), node('b.md'), node('c.md')], edges: [] }
    const d = fromEngineGraph(
      g,
      'lib',
      props({
        'a.md': { brain_region: 'Temporal lobe (semantic memory)' },
        'b.md': { brain_region: '"Temporal lobe (semantic memory)"' },
        'c.md': { title: 'Renamed' },
      }),
    )
    expect(d.nodes[0]).toMatchObject({ region: 'Temporal lobe', regionDetail: 'semantic memory' })
    expect(d.nodes[1]).toMatchObject({ region: 'Temporal lobe', regionDetail: 'semantic memory' })
    expect(d.nodes[2].region).toBeUndefined()
    expect(d.nodes[2].title).toBe('Renamed')
  })

  it('resolves links to note edges, drops self links and duplicates', () => {
    const g: EngineGraphLike = {
      nodes: [node('a.md'), node('b.md')],
      edges: [
        { source: 'a.md', target: 'b.md', targetRaw: 'b', embed: false, line: 1 },
        { source: 'a.md', target: 'b.md', targetRaw: 'b', embed: false, line: 4 },
        { source: 'a.md', target: 'a.md', targetRaw: 'a', embed: false, line: 5 },
      ],
    }
    expect(fromEngineGraph(g, 'x').edges).toEqual([{ source: 'a.md', target: 'b.md', kind: 'link' }])
  })

  it('makes one ghost per unresolved target and skips attachments', () => {
    const g: EngineGraphLike = {
      nodes: [node('a.md'), node('b.md')],
      edges: [
        { source: 'a.md', targetRaw: 'Missing topic', embed: false, line: 1 },
        { source: 'b.md', targetRaw: 'missing topic', embed: false, line: 2 },
        { source: 'a.md', targetRaw: 'photo.png', embed: true, line: 3 },
      ],
    }
    const d = fromEngineGraph(g, 'x')
    const ghosts = d.nodes.filter((n) => n.ghost)
    expect(ghosts).toHaveLength(1)
    expect(ghosts[0]).toMatchObject({ id: 'ghost:missing topic', title: 'Missing topic' })
    expect(d.edges.filter((e) => e.target === ghosts[0].id)).toHaveLength(2)
    expect(d.edges.some((e) => e.target?.includes('photo'))).toBe(false)
  })

  it('ignores edges from paths that are not notes', () => {
    const g: EngineGraphLike = { nodes: [node('a.md')], edges: [{ source: 'gone.md', target: 'a.md', targetRaw: 'a', embed: false, line: 1 }] }
    expect(fromEngineGraph(g, 'x').edges).toEqual([])
  })
})

describe('splitRegion', () => {
  it('splits lobe and detail, and strips quotes', () => {
    expect(splitRegion('Motor cortex (execution)')).toEqual({ region: 'Motor cortex', detail: 'execution' })
    expect(splitRegion('"Episodic memory (film stories)"')).toEqual({ region: 'Episodic memory', detail: 'film stories' })
    expect(splitRegion('Brainstem')).toEqual({ region: 'Brainstem' })
    expect(splitRegion(['Amygdala (risk and threat)'])).toEqual({ region: 'Amygdala', detail: 'risk and threat' })
    expect(splitRegion(undefined)).toEqual({})
    expect(splitRegion('  ')).toEqual({})
  })
})

describe('helpers', () => {
  it('parses dates and tags', () => {
    expect(parseDate('[[2026-03-04]]')).toBe(Date.parse('2026-03-04'))
    expect(parseDate('not a date')).toBeUndefined()
    expect(tagsOf('a, b c')).toEqual(['a', 'b', 'c'])
    expect(tagsOf(['#X', 'x'])).toEqual(['x'])
  })
})
