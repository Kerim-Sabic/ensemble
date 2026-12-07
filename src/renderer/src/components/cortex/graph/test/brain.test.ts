import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { REGION_RULES, UNMAPPED_RULE, familyOf, isCerebellum, isCortex, isOuter, isSulcus, parcelMatches, parcelsFor, regionColours, ruleFor, splitParcel, surfaceFamily } from '../brain/parcels'
import { hash32, placeNotes, type ParcelGeometry, type PlaceNote } from '../brain/placement'

// The parcel ids that are really in the asset.
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/brain/parcels.json'), 'utf8')) as { frameOffset: number[]; parcels: { id: string; source: string; licence: string }[] }
const IDS = manifest.parcels.map((p) => p.id)

// The brain_region values in a real vault (2026-12-07), without the bracketed detail.
const VAULT_REGIONS = [
  'Temporal lobe', 'Episodic memory', 'Fusiform face area', 'Neocortex', 'Motor cortex', 'Cerebellum', 'Premotor cortex', 'Sensory cortex',
  'Brainstem', 'Limbic system', 'Reward circuit', 'Visual cortex', 'Parietal lobe', 'Visual area V5/MT', 'Amygdala', 'Corpus callosum',
  'Language areas', 'Association cortex', 'Prefrontal cortex', 'Social brain', 'Basal ganglia', 'Hippocampus', 'Procedural memory',
]

describe('the brain asset', () => {
  it('has a stated licence and a source for every mesh it ships', () => {
    for (const p of manifest.parcels) {
      expect(p.licence, p.id).toMatch(/^CC BY(-SA)? [34]\.0/)
      expect(p.source.length, p.id).toBeGreaterThan(5)
    }
  })

  it('takes the cortex from Brain for Blender and everything else from BodyParts3D', () => {
    const cortex = manifest.parcels.filter((p) => isCortex(p.id))
    const rest = manifest.parcels.filter((p) => !isCortex(p.id))
    expect(cortex.length).toBe(126)
    expect(cortex.every((p) => /Brain for Blender/.test(p.source) && /CC BY-SA 3\.0/.test(p.licence))).toBe(true)
    expect(rest.length).toBeGreaterThan(30)
    expect(rest.every((p) => /^BodyParts3D FMA\d+/.test(p.source) && p.licence === 'CC BY 4.0')).toBe(true)
  })

  it('has both sides of every paired structure, one cerebellum and a whole brainstem', () => {
    const ids = new Set(IDS)
    for (const id of IDS) if (id.endsWith('_l')) expect(ids.has(id.slice(0, -2) + '_r'), id).toBe(true)
    for (const id of ['cerebellum', 'pons', 'medulla_oblongata', 'midbrain', 'corpus_callosum', 'hypothalamus']) expect(ids.has(id), id).toBe(true)
    expect(IDS.filter(isCerebellum)).toEqual(['cerebellum'])
    expect(['cerebellum', 'pons', 'medulla_oblongata', 'midbrain'].every(isOuter)).toBe(true)
  })

  it('records the measured offset between the two sources (a few centimetres, mostly up and back)', () => {
    expect(manifest.frameOffset.length).toBe(3)
    expect(Math.abs(manifest.frameOffset[0])).toBeLessThan(0.002)
    expect(manifest.frameOffset[1]).toBeGreaterThan(0.05)
    expect(manifest.frameOffset[2]).toBeLessThan(-0.05)
  })
})

describe('region to parcel mapping', () => {
  it('maps every region in the vault to parcels that exist in the asset', () => {
    for (const r of VAULT_REGIONS) {
      const rule = ruleFor(r)
      expect(rule, r).not.toBeNull()
      expect(rule, r).not.toBe(UNMAPPED_RULE)
      expect(parcelsFor(r, IDS).length, r).toBeGreaterThan(0)
    }
  })

  it('every parcel name in the rules exists in the asset', () => {
    const bases = new Set(IDS.map((id) => splitParcel(id).base))
    for (const rule of [...REGION_RULES, UNMAPPED_RULE]) {
      for (const p of rule.parcels) {
        const ok = p.endsWith('*') ? [...bases].some((b) => b.startsWith(p.slice(0, -1))) : bases.has(p)
        expect(ok, `${rule.anatomy}: ${p}`).toBe(true)
      }
    }
  })

  it('picks the specific rule first', () => {
    expect(ruleFor('Premotor cortex')!.anatomy).toMatch(/Premotor/)
    expect(ruleFor('Motor cortex')!.anatomy).toBe('Precentral gyrus')
    expect(ruleFor('Prefrontal cortex')!.parcels).toContain('superior_frontal_gyrus')
    expect(ruleFor('Visual area V5/MT')!.anatomy).toMatch(/V5/)
    expect(ruleFor('Visual cortex')!.parcels).toContain('cuneus')
    expect(ruleFor('Limbic system')!.parcels[0]).toMatch(/cingulate/)
    expect(ruleFor('Hippocampus')!.deep).toBe(true)
  })

  it('sends an unknown region to the association cortex, and no region to nothing', () => {
    expect(ruleFor('Pineal gland')).toBe(UNMAPPED_RULE)
    expect(parcelsFor('Pineal gland', IDS).every((id) => /angular|supramarginal|jensen/.test(id))).toBe(true)
    expect(ruleFor(undefined)).toBeNull()
    expect(parcelsFor(undefined, IDS)).toEqual([])
  })

  it('keeps language on the left and the right perisylvian cortex on the right', () => {
    expect(parcelsFor('Language areas', IDS).every((id) => id.endsWith('_l'))).toBe(true)
    expect(parcelsFor('Neocortex', IDS).every((id) => id.endsWith('_r'))).toBe(true)
    expect(parcelMatches(ruleFor('Language areas')!, 'temporal_plane_r')).toBe(false)
  })

  it('no parcel is claimed by two regions of the vault', () => {
    const owner = new Map<string, string>()
    for (const r of VAULT_REGIONS) {
      for (const id of parcelsFor(r, IDS)) {
        expect(owner.get(id), `${id}: ${owner.get(id)} and ${r}`).toBeUndefined()
        owner.set(id, r)
      }
    }
  })

  it('colours the surface by anatomical lobe, so no lobe colour crosses the lateral sulcus', () => {
    expect(surfaceFamily('opercular_part_of_inferior_frontal_gyrus_l')).toBe('Frontal')
    expect(surfaceFamily('triangular_part_of_inferior_frontal_gyrus_r')).toBe('Frontal')
    expect(surfaceFamily('superior_temporal_gyrus_lateral_part_l')).toBe('Temporal')
    expect(surfaceFamily('middle_temporal_gyrus_r')).toBe('Temporal')
    expect(surfaceFamily('precentral_gyrus_l')).toBe('Frontal')
    expect(surfaceFamily('postcentral_gyrus_l')).toBe('Parietal')
    expect(surfaceFamily('occipital_pole_r')).toBe('Occipital')
    expect(surfaceFamily('cerebellum')).toBe('Cerebellum')
    expect(surfaceFamily('pons')).toBe('Brainstem')
    // The insula lies inside the lateral sulcus: no colour on the outer surface.
    expect(IDS.filter((id) => /insula/.test(id)).every((id) => surfaceFamily(id) === null)).toBe(true)
  })

  it('classifies parcels', () => {
    expect(isCortex('precentral_gyrus_l')).toBe(true)
    expect(isCortex('thalamus_l')).toBe(false)
    expect(isCerebellum('cerebellum')).toBe(true)
    expect(isCortex('cerebellum')).toBe(false)
    expect(isCortex('superior_parietal_lobule_l')).toBe(true)
    expect(isOuter('pons')).toBe(true)
    expect(isOuter('hippocampus_l')).toBe(false)
    expect(isSulcus('central_sulcus_l')).toBe(true)
    expect(isSulcus('paracentral_gyrus_and_sulcus_l')).toBe(false)
    expect(IDS.filter(isCortex).length).toBeGreaterThan(100)
  })

  it('gives each family its hue and each region a distinct colour', () => {
    expect(familyOf('Prefrontal cortex')).toBe('Frontal')
    expect(familyOf('Hippocampus')).toBe('Limbic and memory')
    expect(familyOf(undefined)).toBe('Unassigned')
    const c = regionColours(VAULT_REGIONS)
    const keys = new Set([...c.values()].map((v) => v.map((x) => x.toFixed(2)).join()))
    expect(keys.size).toBe(VAULT_REGIONS.length)
  })
})

/** A sphere of radius R at the origin as a triangle soup (an icosphere-like lat/long mesh). */
function sphere(R: number, id: string, deep: boolean): ParcelGeometry {
  const tris: number[] = []
  const N = 16
  const pt = (i: number, j: number) => {
    const th = (i / N) * Math.PI
    const ph = (j / N) * 2 * Math.PI
    return [R * Math.sin(th) * Math.cos(ph), R * Math.cos(th), R * Math.sin(th) * Math.sin(ph)]
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const a = pt(i, j)
      const b = pt(i + 1, j)
      const c = pt(i + 1, j + 1)
      const d = pt(i, j + 1)
      tris.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
  return { id, tris: Float32Array.from(tris), anchor: [0, 0, 0], deep }
}

describe('placement', () => {
  const notes = (n: number, parcels: string[], depth: [number, number] = [2, 5]): PlaceNote[] => Array.from({ length: n }, (_, i) => ({ id: `note-${i}.md`, parcels, depth }))

  it('puts surface notes just beneath the surface, toward the anchor', () => {
    const p = placeNotes([sphere(50, 'cortex', false)], notes(200, ['cortex']))
    for (let i = 0; i < 200; i++) {
      const r = Math.hypot(p.positions[3 * i], p.positions[3 * i + 1], p.positions[3 * i + 2])
      expect(r).toBeLessThanOrEqual(50 - 2 + 0.6)
      // The test sphere is faceted: its faces sag up to 1 mm inside the true radius.
      expect(r).toBeGreaterThanOrEqual(50 - 5 - 1.1)
      expect(p.parcelOf[i]).toBe(0)
    }
  })

  it('fills the volume of a deep structure', () => {
    const p = placeNotes([sphere(20, 'nucleus', true)], notes(300, ['nucleus']))
    let inner = 0
    for (let i = 0; i < 300; i++) {
      const r = Math.hypot(p.positions[3 * i], p.positions[3 * i + 1], p.positions[3 * i + 2])
      expect(r).toBeLessThanOrEqual(20.01)
      if (r < 12) inner++
    }
    expect(inner).toBeGreaterThan(30) // not only a shell
  })

  it('spaces notes apart (far better than random)', () => {
    const p = placeNotes([sphere(50, 'cortex', false)], notes(150, ['cortex']))
    let min = Infinity
    for (let i = 0; i < 150; i++)
      for (let j = i + 1; j < 150; j++) {
        const d = Math.hypot(p.positions[3 * i] - p.positions[3 * j], p.positions[3 * i + 1] - p.positions[3 * j + 1], p.positions[3 * i + 2] - p.positions[3 * j + 2])
        if (d < min) min = d
      }
    expect(min).toBeGreaterThan(2.5) // surface per note is about 190 mm², so spacing near 11 mm is possible
  })

  it('is deterministic, and keeps positions that are already known', () => {
    const g = [sphere(50, 'cortex', false)]
    const a = placeNotes(g, notes(60, ['cortex']))
    const b = placeNotes(g, notes(60, ['cortex']))
    expect([...a.positions]).toEqual([...b.positions])
    const fixed = new Map<string, [number, number, number]>([['note-3.md', [1, 2, 3]]])
    const c = placeNotes(g, notes(60, ['cortex']), fixed)
    expect([c.positions[9], c.positions[10], c.positions[11]]).toEqual([1, 2, 3])
    expect(c.parcelOf[3]).toBe(0)
  })

  it('handles notes with no usable parcel, and separate groups', () => {
    const g = [sphere(50, 'a', false), sphere(10, 'b', true)]
    const list: PlaceNote[] = [
      { id: 'x.md', parcels: ['a'], depth: [1, 2] },
      { id: 'y.md', parcels: ['b'], depth: [1, 2] },
      { id: 'z.md', parcels: ['missing'], depth: [1, 2] },
    ]
    const p = placeNotes(g, list)
    expect(p.parcelOf[0]).toBe(0)
    expect(p.parcelOf[1]).toBe(1)
    expect(p.parcelOf[2]).toBe(-1)
    expect(hash32('a')).not.toBe(hash32('b'))
  })
})

import { inferRegions } from '../brain/infer'
import type { GraphData, GraphNode } from '../types'

describe('inferRegions', () => {
  const n = (id: string, region?: string, extra: Partial<GraphNode> = {}): GraphNode => ({ id, title: id, path: id, folder: '', tags: [], region, ...extra })
  const link = (a: string, b: string) => ({ source: a, target: b, kind: 'link' as const })

  it('gives an untagged note the region most of its linked notes have, and marks it', () => {
    const data: GraphData = {
      libraryId: 't',
      nodes: [n('a', 'Motor cortex'), n('b', 'Motor cortex'), n('c', 'Hippocampus'), n('x'), n('lonely')],
      edges: [link('x', 'a'), link('b', 'x'), link('x', 'c')],
    }
    const out = inferRegions(data)
    const x = out.nodes.find((m) => m.id === 'x')!
    expect(x.region).toBe('Motor cortex')
    expect(x.regionInferred).toBe(true)
    expect(out.nodes.find((m) => m.id === 'lonely')!.region).toBeUndefined()
    expect(out.nodes.find((m) => m.id === 'a')!.regionInferred).toBeUndefined()
    expect(data.nodes.find((m) => m.id === 'x')!.region).toBeUndefined() // the input is not changed
  })

  it('reaches notes two links away, never tags ghosts, and ignores suggested links', () => {
    const data: GraphData = {
      libraryId: 't',
      nodes: [n('a', 'Cerebellum'), n('x'), n('y'), n('g', undefined, { ghost: true }), n('s')],
      edges: [link('a', 'x'), link('x', 'y'), link('a', 'g'), { source: 'a', target: 's', kind: 'suggested' }],
    }
    const out = inferRegions(data)
    expect(out.nodes.find((m) => m.id === 'y')!.region).toBe('Cerebellum')
    expect(out.nodes.find((m) => m.id === 'g')!.region).toBeUndefined()
    expect(out.nodes.find((m) => m.id === 's')!.region).toBeUndefined()
  })

  it('returns the same object when nothing can be inferred', () => {
    const data: GraphData = { libraryId: 't', nodes: [n('a'), n('b')], edges: [link('a', 'b')] }
    expect(inferRegions(data)).toBe(data)
  })
})
