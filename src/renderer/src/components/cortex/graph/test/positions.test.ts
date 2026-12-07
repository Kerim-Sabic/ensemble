import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalPositionStore, MemoryPositionStore, placeNodes, signatureOf, type Positions } from '../positions'
import type { GraphData } from '../types'
import { withAlpha } from '../theme'

const data = (ids: string[], links: [string, string][] = []): GraphData => ({
  libraryId: 'lib',
  nodes: ids.map((id) => ({ id, title: id, path: id, folder: '', tags: [] })),
  edges: links.map(([s, t]) => ({ source: s, target: t, kind: 'link' as const })),
})

describe('position cache', () => {
  it('signature changes when a note is added or removed, not when order changes', () => {
    const a = signatureOf(data(['a', 'b', 'c']))
    expect(signatureOf(data(['c', 'b', 'a']))).toBe(a)
    expect(signatureOf(data(['a', 'b']))).not.toBe(a)
    expect(signatureOf(data(['a', 'b', 'c', 'd']))).not.toBe(a)
  })

  it('memory store round-trips per library', () => {
    const s = new MemoryPositionStore()
    expect(s.get('one')).toBeNull()
    s.set('one', { signature: 's', positions: { a: [1, 2] }, savedAt: 1 })
    expect(s.get('one')?.positions.a).toEqual([1, 2])
    expect(s.get('two')).toBeNull()
  })

  it('local store persists to localStorage and survives a new instance', () => {
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    })
    try {
      new LocalPositionStore('p:').set('lib', { signature: 's', positions: { a: [3, 4] }, savedAt: 9 })
      expect(mem.has('p:lib')).toBe(true)
      expect(new LocalPositionStore('p:').get('lib')?.positions.a).toEqual([3, 4])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('local store keeps working when storage throws (quota or disabled)', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('disabled')
      },
      setItem: () => {
        throw new Error('quota')
      },
    })
    try {
      const s = new LocalPositionStore('q:')
      s.set('lib', { signature: 's', positions: { a: [5, 6] }, savedAt: 1 })
      expect(s.get('lib')?.positions.a).toEqual([5, 6])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('placeNodes', () => {
  beforeEach(() => {})
  afterEach(() => {})

  it('keeps cached positions exactly', () => {
    const prev: Positions = { a: [1, 1], b: [2, 2] }
    const out = placeNodes(data(['a', 'b']), prev, () => 0.5)
    expect(out).toEqual(prev)
  })

  it('places a new note near the mean of its placed neighbours', () => {
    const prev: Positions = { a: [0, 0], b: [10, 10] }
    const out = placeNodes(data(['a', 'b', 'new'], [['new', 'a'], ['new', 'b']]), prev, () => 0.5)
    expect(out.new[0]).toBeCloseTo(5, 0)
    expect(out.new[1]).toBeCloseTo(5, 0)
  })

  it('gives every node a position when there is no cache', () => {
    const out = placeNodes(data(['x', 'y', 'z'], [['x', 'y']]), null, () => 0.25)
    expect(Object.keys(out).sort()).toEqual(['x', 'y', 'z'])
    for (const p of Object.values(out)) expect(p.every(Number.isFinite)).toBe(true)
  })
})

describe('withAlpha', () => {
  it('turns hex and rgb colours into rgba, and leaves other forms alone', () => {
    expect(withAlpha('#2b68f2', 0.5)).toBe('rgba(43, 104, 242, 0.5)')
    expect(withAlpha('#fff', 1)).toBe('rgba(255, 255, 255, 1)')
    expect(withAlpha('rgb(1, 2, 3)', 0.2)).toBe('rgba(1, 2, 3, 0.2)')
    expect(withAlpha('var(--x)', 0.2)).toBe('var(--x)')
  })
})
