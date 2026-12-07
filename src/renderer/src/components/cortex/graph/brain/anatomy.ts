// Where each brain region sits in a brain-shaped volume. Notes can carry brain_region values named
// after real anatomy ("Prefrontal cortex (decisions)", "Cerebellum (feedback and correction)"), so the
// graph places each region where it belongs: frontal at the front, occipital at the back, cerebellum low
// at the back, brainstem below, deep structures near the midline.
//
// Frame (brain units, about 180 long): x = lateral (+ right hemisphere), y = up, z = anterior (+ front).

export type Vec3 = [number, number, number]

export interface RegionShape {
  /** Anatomical name this region was matched to. */
  name: string
  /** Centre for the right hemisphere (x is mirrored for the left). */
  center: Vec3
  /** Ellipsoid radii. */
  radii: Vec3
  /** 'both' = one cluster per hemisphere; 'left' = left only (language); 'mid' = on the midline. */
  side: 'both' | 'left' | 'mid'
}

// Order matters: the first rule whose keyword is in the region name wins ("premotor" before "motor").
const RULES: [string[], RegionShape][] = [
  [['prefrontal', 'frontal', 'executive'], { name: 'Prefrontal cortex', center: [30, 20, 64], radii: [22, 24, 18], side: 'both' }],
  [['premotor', 'supplementary motor'], { name: 'Premotor cortex', center: [34, 42, 30], radii: [20, 15, 15], side: 'both' }],
  [['motor'], { name: 'Motor cortex', center: [36, 48, 8], radii: [22, 13, 12], side: 'both' }],
  [['sensory', 'somatosensory', 'attention'], { name: 'Sensory cortex', center: [36, 46, -14], radii: [22, 13, 12], side: 'both' }],
  [['parietal', 'numbers'], { name: 'Parietal lobe', center: [34, 36, -40], radii: [22, 18, 18], side: 'both' }],
  [['limbic', 'cingulate', 'emotion'], { name: 'Limbic system', center: [9, 24, -2], radii: [6, 10, 34], side: 'both' }],
  [['v5', '/mt', 'motion perception'], { name: 'Visual area V5/MT', center: [50, 2, -56], radii: [10, 11, 11], side: 'both' }],
  [['visual', 'occipital', 'seeing'], { name: 'Visual cortex', center: [22, 12, -76], radii: [18, 22, 12], side: 'both' }],
  [['fusiform', 'face'], { name: 'Fusiform face area', center: [36, -26, -32], radii: [12, 8, 20], side: 'both' }],
  [['language', 'broca', 'wernicke', 'persuasion'], { name: 'Language areas', center: [-54, 6, 20], radii: [12, 14, 22], side: 'left' }],
  [['hippocamp'], { name: 'Hippocampus', center: [27, -18, -16], radii: [6, 6, 14], side: 'both' }],
  [['episodic'], { name: 'Episodic memory', center: [33, -12, -2], radii: [10, 10, 20], side: 'both' }],
  [['procedural'], { name: 'Procedural memory', center: [18, -8, -26], radii: [9, 9, 10], side: 'both' }],
  [['semantic', 'temporal'], { name: 'Temporal lobe', center: [56, -16, 6], radii: [13, 16, 32], side: 'both' }],
  [['amygdala', 'threat', 'fear'], { name: 'Amygdala', center: [26, -21, 12], radii: [7, 7, 7], side: 'both' }],
  [['reward', 'striatum', 'accumbens', 'dopamine'], { name: 'Reward circuit', center: [12, -4, 24], radii: [8, 8, 10], side: 'both' }],
  [['basal ganglia', 'habit'], { name: 'Basal ganglia', center: [20, 2, 6], radii: [10, 10, 14], side: 'both' }],
  [['social', 'mentaliz'], { name: 'Social brain', center: [12, 32, 48], radii: [8, 16, 16], side: 'both' }],
  [['corpus callosum', 'callosum', 'connection'], { name: 'Corpus callosum', center: [0, 15, -2], radii: [5, 4, 40], side: 'mid' }],
  [['thalamus'], { name: 'Thalamus', center: [8, 6, -4], radii: [7, 7, 9], side: 'both' }],
  [['cerebell'], { name: 'Cerebellum', center: [24, -40, -62], radii: [23, 15, 18], side: 'both' }],
  [['brainstem', 'brain stem', 'autonomic', 'medulla', 'pons'], { name: 'Brainstem', center: [0, -55, -26], radii: [10, 26, 11], side: 'mid' }],
  [['neocortex', 'doctrine'], { name: 'Neocortex', center: [30, 56, -4], radii: [24, 9, 50], side: 'both' }],
  [['association', 'context'], { name: 'Association cortex', center: [52, 24, -20], radii: [13, 20, 26], side: 'both' }],
]

const FALLBACK: RegionShape = { name: 'Association cortex', center: [52, 24, -20], radii: [13, 20, 26], side: 'both' }

/** The anatomical shape for a region name. Unknown names go to the association cortex. */
export function anatomyFor(region: string | undefined): RegionShape {
  if (!region) return FALLBACK
  const r = region.toLowerCase()
  for (const [keys, shape] of RULES) if (keys.some((k) => r.includes(k))) return shape
  return FALLBACK
}

/** One cerebral hemisphere, as the ellipsoid that notes without a region line (the cortical shell). */
export const HEMISPHERE: { center: Vec3; radii: Vec3 } = { center: [36, 10, 0], radii: [35, 52, 84] }

/** The translucent hull: two hemispheres, two cerebellar lobes, the brainstem. */
export const HULL: { center: Vec3; radii: Vec3 }[] = [
  { center: [36, 10, 0], radii: [37, 54, 86] },
  { center: [-36, 10, 0], radii: [37, 54, 86] },
  { center: [24, -40, -62], radii: [26, 18, 21] },
  { center: [-24, -40, -62], radii: [26, 18, 21] },
  { center: [0, -55, -26], radii: [12, 28, 13] },
]

/** A small stable hash of a string, for choosing a hemisphere deterministically. */
export function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export interface Placement {
  center: Vec3
  radii: Vec3
  /** True: keep on the hemisphere surface (cortical shell) instead of filling the ellipsoid. */
  shell: boolean
  /** Group for repulsion: region and hemisphere. */
  group: string
}

/**
 * Where one note goes. With a region: that region's ellipsoid, in one hemisphere chosen by a hash of the
 * path (or the left for language, the midline for midline structures). Without one: the cortical shell.
 */
export function placementFor(region: string | undefined, path: string): Placement {
  const left = hash32(path) % 2 === 0
  if (!region) {
    const c = HEMISPHERE.center
    return { center: [left ? -c[0] : c[0], c[1], c[2]], radii: HEMISPHERE.radii, shell: true, group: left ? 'shell:L' : 'shell:R' }
  }
  const s0 = anatomyFor(region)
  // Clusters fill a little more than the textbook size, so the lobes read at a glance.
  const s = { ...s0, radii: s0.radii.map((r) => r * 1.25) as Vec3 }
  if (s.side === 'mid') return { center: [0, s.center[1], s.center[2]], radii: s.radii, shell: false, group: `${s.name}:M` }
  if (s.side === 'left') return { center: [-Math.abs(s.center[0]), s.center[1], s.center[2]], radii: s.radii, shell: false, group: `${s.name}:L` }
  return { center: [left ? -s.center[0] : s.center[0], s.center[1], s.center[2]], radii: s.radii, shell: false, group: `${s.name}:${left ? 'L' : 'R'}` }
}
