import { afterAll, describe, expect, it } from 'vitest'
import { Resolver } from '../links'
import { fixture } from './helpers'

const keys = (paths: string[]) => paths.map((p, i) => ({ id: i + 1, lpath: p.toLowerCase() }))

describe('Resolver (Obsidian-style shortest-path links)', () => {
  const notes = ['Projects/Northwind', 'Projects/Ensemble', 'Archive/Old/Northwind', 'Daily/Inbox', 'Projects/Sub/Inbox', 'Inbox', 'Knowledge/v1.5 notes', 'Daily/2026-12-07', 'Daily/Log', 'Projects/Sub/Log', 'Archive/Old/Deep/Log']
  const r = new Resolver(keys(notes))
  const id = (p: string): number => notes.indexOf(p) + 1

  it('resolves a full path from the vault root', () => {
    expect(r.resolve('Projects/Northwind', 'daily/2026-12-07')).toBe(id('Projects/Northwind'))
    expect(r.resolve('projects/northwind.md', 'daily/2026-12-07')).toBe(id('Projects/Northwind'))
  })
  it('resolves a bare name that only one note has', () => {
    expect(r.resolve('Ensemble', 'daily/2026-12-07')).toBe(id('Projects/Ensemble'))
  })
  it('a bare name that is a note at the vault root means that note', () => {
    // This is how Obsidian writes the link to the root note when others share its name.
    expect(r.resolve('Inbox', 'daily/2026-12-07')).toBe(id('Inbox'))
    expect(r.resolve('Inbox', 'knowledge/x')).toBe(id('Inbox'))
  })
  it('prefers the note in the same folder when several share a name', () => {
    expect(r.resolve('Log', 'daily/2026-12-07')).toBe(id('Daily/Log'))
    expect(r.resolve('Log', 'projects/sub/x')).toBe(id('Projects/Sub/Log'))
  })
  it('otherwise prefers the note nearest the vault root', () => {
    expect(r.resolve('Log', 'knowledge/x')).toBe(id('Daily/Log'))
    expect(r.resolve('Northwind', 'knowledge/x')).toBe(id('Projects/Northwind'))
  })
  it('matches the end of a path', () => {
    expect(r.resolve('Old/Northwind', 'knowledge/x')).toBe(id('Archive/Old/Northwind'))
    expect(r.resolve('Sub/Inbox', 'daily/x')).toBe(id('Projects/Sub/Inbox'))
  })
  it('resolves relative paths', () => {
    expect(r.resolve('../Projects/Ensemble.md', 'daily/2026-12-07')).toBe(id('Projects/Ensemble'))
    expect(r.resolve('./Inbox', 'daily/2026-12-07')).toBe(id('Daily/Inbox'))
    expect(r.resolve('../../outside', 'daily/2026-12-07')).toBeNull()
  })
  it('handles a dot in a note name, and leaves files that are not notes unresolved', () => {
    expect(r.resolve('v1.5 notes', 'daily/x')).toBe(id('Knowledge/v1.5 notes'))
    expect(r.resolve('diagram.png', 'daily/x')).toBeNull()
    expect(r.resolve('No such note', 'daily/x')).toBeNull()
  })
})

describe('links in the index', () => {
  const fx = fixture({
    'Projects/Northwind.md': '# Northwind\n\nLinks to [[Ensemble]] and [[Missing note]] and ![[shot.png]].',
    'Projects/Ensemble.md': '# Ensemble\n\nSee [[Projects/Northwind|Northwind]] twice: [[Northwind#Pricing]].',
    'Daily/2026-12-07.md': 'Worked on [[Northwind]].',
  })
  afterAll(() => fx.cleanup())
  const v = fx.open()

  it('lists outlinks with what they resolve to', () => {
    const out = v.outlinks('Projects/Northwind.md')
    expect(out.map((l) => [l.target, l.path])).toEqual([
      ['Ensemble', 'Projects/Ensemble.md'],
      ['Missing note', undefined],
      ['shot.png', undefined],
    ])
    expect(out[2].embed).toBe(true)
  })
  it('lists backlinks with the line of each link', () => {
    const back = v.backlinks('Projects/Northwind.md')
    expect(back.map((l) => l.path)).toEqual(['Daily/2026-12-07.md', 'Projects/Ensemble.md', 'Projects/Ensemble.md'])
    expect(back[2].heading).toBe('Pricing')
    expect(back.every((l) => l.line >= 1)).toBe(true)
  })
  it('a note that appears later captures the links that were waiting for it', () => {
    expect(v.backlinks('Missing note.md')).toEqual([])
    fx.put('Knowledge/Missing note.md', '# Found')
    v.rescan()
    expect(v.backlinks('Knowledge/Missing note.md').map((l) => l.path)).toEqual(['Projects/Northwind.md'])
    expect(v.outlinks('Projects/Northwind.md')[1].path).toBe('Knowledge/Missing note.md')
  })
  it('a note that is removed leaves its links unresolved, not dangling', () => {
    fx.rm('Projects/Ensemble.md')
    v.rescan()
    expect(v.outlinks('Projects/Northwind.md')[0].path).toBeUndefined()
    expect(v.backlinks('Projects/Northwind.md').map((l) => l.path)).toEqual(['Daily/2026-12-07.md'])
  })
  it('resolve() turns a path, a title, an alias or a [[link]] into note paths', () => {
    fx.put('People/Ana.md', '---\naliases: [Ana K, AK]\n---\n# Ana')
    v.rescan()
    expect(v.resolve('[[Northwind|the app]]')).toEqual(['Projects/Northwind.md'])
    expect(v.resolve('projects/northwind')).toEqual(['Projects/Northwind.md'])
    expect(v.resolve('ak')).toEqual(['People/Ana.md'])
    expect(v.resolve('Missing')).toEqual(['Knowledge/Missing note.md'])
    expect(v.resolve('nothing like this')).toEqual([])
  })
})

describe('graph export', () => {
  const fx = fixture({
    'Projects/Northwind.md': '---\ntype: project\nstatus: active\ncreated: 2026-10-01\nupdated: 2026-11-02\ntags: [studio, ai]\n---\n# Northwind\n\nSee [[Ensemble]], [[Missing]], [[Northwind]] and ![[shot.png]].',
    'Projects/Ensemble.md': '---\ntags:\n  - "#app"\n  - agents\n---\n# Ensemble\n\nBack to [[Northwind]] and [[Northwind]].',
    'Loose.md': '# Loose\n\nNo links, no tags.',
  })
  afterAll(() => fx.cleanup())
  const g = fx.open().graph()

  it('has a node per note with counts and properties', () => {
    expect(g.nodes.map((n) => n.path)).toEqual(['Loose.md', 'Projects/Ensemble.md', 'Projects/Northwind.md'])
    const m = g.nodes.find((n) => n.path === 'Projects/Northwind.md')!
    expect(m).toMatchObject({ title: 'Northwind', folder: 'Projects', type: 'project', status: 'active', created: '2026-10-01', updated: '2026-11-02', tags: ['studio', 'ai'] })
    // Resolved outlinks: Ensemble and itself; Missing and the image do not resolve. Inlinks: two from Ensemble.
    expect(m.links).toBe(2)
    expect(m.inlinks).toBe(2)
    const e = g.nodes.find((n) => n.path === 'Projects/Ensemble.md')!
    expect(e.tags).toEqual(['app', 'agents'])
    expect(e.links).toBe(2)
    expect(e.inlinks).toBe(1)
    expect(g.nodes.find((n) => n.path === 'Loose.md')).toMatchObject({ tags: [], links: 0, inlinks: 0, props: {} })
    expect(m.props).toMatchObject({ type: 'project', tags: ['studio', 'ai'], created: '2026-10-01' })
  })
  it('has an edge per link, unresolved ones included', () => {
    const fromM = g.edges.filter((x) => x.source === 'Projects/Northwind.md')
    expect(fromM.map((x) => [x.targetRaw, x.target, x.embed])).toEqual([
      ['Ensemble', 'Projects/Ensemble.md', false],
      ['Missing', undefined, false],
      ['Northwind', 'Projects/Northwind.md', false],
      ['shot.png', undefined, true],
    ])
    expect(fromM.every((x) => x.line === 10)).toBe(true)
    expect(g.edges.filter((x) => x.source === 'Projects/Ensemble.md')).toHaveLength(2)
    expect(g.edges).toHaveLength(6)
  })
})
