// The mapping from a note's brain_region to real brain parcels (the meshes in assets/brain/brain.glb: the
// cortex is named after the Destrieux parcellation, the deep parts after BodyParts3D), and the colour families.
// Pure data and functions: no three.js here, so it is unit-tested.

export type Family = 'Frontal' | 'Parietal' | 'Temporal' | 'Occipital' | 'Limbic and memory' | 'Deep nuclei' | 'Cerebellum' | 'Brainstem' | 'Unassigned'

export interface RegionRule {
  /** Canonical name shown for the anatomy. */
  anatomy: string
  family: Family
  /** A region matches when its lowercase name contains one of these. First rule that matches wins. */
  keys: string[]
  /** Parcel base names (parcel id without the _l/_r side suffix). A trailing * matches a prefix. */
  parcels: string[]
  /** 'L' = left hemisphere only. Default: both. */
  side?: 'L' | 'R'
  /** Deep structure: notes fill the volume instead of lying under the surface. */
  deep?: boolean
}

// Order matters ("premotor" before "motor", "prefrontal" before "frontal").
export const REGION_RULES: RegionRule[] = [
  { anatomy: 'Superior and middle frontal gyri', family: 'Frontal', keys: ['prefrontal', 'executive'], parcels: ['superior_frontal_gyrus', 'middle_frontal_gyrus', 'superior_frontal_sulcus', 'inferior_frontal_sulcus', 'transverse_frontopolar_gyrus_and_sulcus'] },
  { anatomy: 'Premotor strip (precentral sulcus)', family: 'Frontal', keys: ['premotor', 'supplementary motor'], parcels: ['precentral_sulcus_superior_part', 'precentral_sulcus_inferior_part'] },
  { anatomy: 'Precentral gyrus', family: 'Frontal', keys: ['motor cortex', 'motor'], parcels: ['precentral_gyrus', 'paracentral_gyrus_and_sulcus', 'central_sulcus'] },
  { anatomy: 'Orbitofrontal and medial frontal cortex', family: 'Frontal', keys: ['social', 'orbitofrontal'], parcels: ['orbital_gyri*', 'straight_gyrus_gyrus_rectus', 'olfactory_sulcus', 'orbital_sulci*'] },
  { anatomy: 'Postcentral gyrus', family: 'Parietal', keys: ['sensory', 'somatosensory'], parcels: ['postcentral_gyrus', 'postcentral_sulcus'] },
  { anatomy: 'Superior parietal lobule and precuneus', family: 'Parietal', keys: ['parietal'], parcels: ['superior_parietal_lobule', 'intraparietal_sulcus', 'precuneus', 'subparietal_sulcus'] },
  { anatomy: 'Angular and supramarginal gyri', family: 'Parietal', keys: ['association'], parcels: ['angular_gyrus', 'supramarginal_gyrus', 'sulcus_interm_prim_jensen'] },
  { anatomy: 'Middle occipital gyrus (V5/MT)', family: 'Occipital', keys: ['v5', '/mt', 'motion perception'], parcels: ['lateral_occipital_gyrus_middle_occipital_gyrus', 'anterior_occipital_sulcus', 'inferior_occipital_gyrus_and_sulcus'] },
  { anatomy: 'Cuneus, lingual gyrus and occipital pole', family: 'Occipital', keys: ['visual', 'occipital'], parcels: ['cuneus', 'lingual_gyrus', 'occipital_pole', 'calcarine_sulcus', 'superior_occipital_gyri', 'parieto_occipital_sulcus', 'transverse_occipital_sulcus', 'lunate_sulcus'] },
  { anatomy: 'Fusiform gyrus', family: 'Temporal', keys: ['fusiform', 'face area'], parcels: ['lateral_occipitotemporal_gyrus', 'occipitotemporal_sulcus_lateral_part', 'collateral_sulcus', 'posterior_transverse_collateral_sulcus'] },
  { anatomy: "Broca's and Wernicke's areas (left)", family: 'Temporal', keys: ['language', 'broca', 'wernicke'], side: 'L', parcels: ['opercular_part_of_inferior_frontal_gyrus', 'triangular_part_of_inferior_frontal_gyrus', 'orbital_part_of_inferior_frontal_gyrus', 'superior_temporal_gyrus_lateral_part', 'temporal_plane', 'transverse_temporal_gyri'] },
  { anatomy: 'Hippocampus and fornix', family: 'Limbic and memory', keys: ['hippocamp'], deep: true, parcels: ['hippocampus', 'fornix', 'mamillary_body', 'hippocampal_commissure'] },
  { anatomy: 'Parahippocampal and posterior cingulate cortex', family: 'Limbic and memory', keys: ['episodic'], parcels: ['medial_occipitotemporal_gyrus_parahippocampal', 'cingulate_gyrus_posteroventral_part', 'cingulate_gyrus_and_sulcus_posterior_dorsal_part'] },
  { anatomy: 'Putamen', family: 'Deep nuclei', keys: ['procedural'], deep: true, parcels: ['putamen'] },
  { anatomy: 'Middle and inferior temporal gyri', family: 'Temporal', keys: ['semantic', 'temporal'], parcels: ['middle_temporal_gyrus', 'inferior_temporal_gyrus', 'temporal_pole', 'superior_temporal_sulcus', 'inferior_temporal_sulcus'] },
  { anatomy: 'Amygdala', family: 'Limbic and memory', keys: ['amygdala'], deep: true, parcels: ['amygdaloid_body'] },
  { anatomy: 'Hypothalamus and stria terminalis', family: 'Deep nuclei', keys: ['reward', 'dopamine', 'accumbens'], deep: true, parcels: ['hypothalamus', 'stria_terminalis'] },
  { anatomy: 'Caudate nucleus and globus pallidus', family: 'Deep nuclei', keys: ['basal ganglia', 'striatum'], deep: true, parcels: ['caudate_nucleus', 'globus_pallidus'] },
  { anatomy: 'Cingulate gyrus and insula', family: 'Limbic and memory', keys: ['limbic', 'cingulate', 'insula'], parcels: ['cingulate_gyrus_and_sulcus_middle_anterior_part', 'cingulate_gyrus_and_sulcus_middle_posterior_part', 'cingulate_sulcus_marginal_part', 'insula*', 'circular_sulcus_of_insula'] },
  { anatomy: 'Corpus callosum', family: 'Deep nuclei', keys: ['corpus callosum', 'callosum'], deep: true, parcels: ['corpus_callosum', 'anterior_commissure', 'septum_pellucidum'] },
  { anatomy: 'Thalamus', family: 'Deep nuclei', keys: ['thalamus'], deep: true, parcels: ['thalamus', 'lateral_geniculate_body', 'medial_geniculate_body'] },
  { anatomy: 'Cerebellum', family: 'Cerebellum', keys: ['cerebell'], parcels: ['cerebellum'] },
  { anatomy: 'Midbrain, pons and medulla', family: 'Brainstem', keys: ['brainstem', 'brain stem', 'medulla', 'pons', 'midbrain'], deep: true, parcels: ['pons', 'medulla_oblongata', 'midbrain', 'base_of_peduncle'] },
  { anatomy: 'Right perisylvian cortex', family: 'Temporal', keys: ['neocortex'], side: 'R', parcels: ['opercular_part_of_inferior_frontal_gyrus', 'triangular_part_of_inferior_frontal_gyrus', 'orbital_part_of_inferior_frontal_gyrus', 'superior_temporal_gyrus_lateral_part', 'temporal_plane', 'transverse_temporal_gyri'] },
]

/** Where a region value that matches no rule goes (the brief: parietal or association cortex). */
export const UNMAPPED_RULE: RegionRule = { anatomy: 'Angular and supramarginal gyri', family: 'Parietal', keys: [], parcels: ['angular_gyrus', 'supramarginal_gyrus', 'sulcus_interm_prim_jensen'] }

export function ruleFor(region: string | undefined): RegionRule | null {
  if (!region) return null
  const r = region.toLowerCase()
  for (const rule of REGION_RULES) if (rule.keys.some((k) => r.includes(k))) return rule
  return UNMAPPED_RULE
}

/** Parcel id without its side suffix, and the side. */
export function splitParcel(id: string): { base: string; side: 'L' | 'R' | null } {
  const m = /^(.*)_([lr])$/.exec(id)
  return m ? { base: m[1], side: m[2] === 'l' ? 'L' : 'R' } : { base: id, side: null }
}

export function parcelMatches(rule: RegionRule, id: string): boolean {
  const { base, side } = splitParcel(id)
  if (rule.side && side && side !== rule.side) return false
  return rule.parcels.some((p) => (p.endsWith('*') ? base.startsWith(p.slice(0, -1)) : base === p))
}

/** The parcels a region occupies, from the parcels that exist in the asset. */
export function parcelsFor(region: string | undefined, allParcelIds: string[]): string[] {
  const rule = ruleFor(region)
  if (!rule) return []
  const hit = allParcelIds.filter((id) => parcelMatches(rule, id))
  return hit.length ? hit : allParcelIds.filter((id) => parcelMatches(UNMAPPED_RULE, id))
}

/** Every parcel of a lobe family: inferred notes spread over the whole family, not one region. */
export function parcelsOfFamily(family: Family, allParcelIds: string[]): string[] {
  const rules = REGION_RULES.filter((r) => r.family === family)
  return allParcelIds.filter((id) => rules.some((r) => parcelMatches(r, id)))
}

/** Cortex surface parcels (gyri and sulci of the cerebrum): notes without a region lie deep under these. */
export function isCortex(id: string): boolean {
  const { base } = splitParcel(id)
  return /gyrus|gyri|sulcus|sulci|lobule$|precuneus|cuneus|pole|temporal_plane|insula|lat_fis|jensen/.test(base) && !isCerebellum(id)
}

const CEREBELLUM = new Set(REGION_RULES.find((r) => r.family === 'Cerebellum')!.parcels)
export function isCerebellum(id: string): boolean {
  return CEREBELLUM.has(splitParcel(id).base)
}

/** Outer parcels are drawn as the brain's surface; everything else is a deep structure seen through it. */
export function isOuter(id: string): boolean {
  const { base } = splitParcel(id)
  return isCortex(id) || isCerebellum(id) || /^(pons|medulla_oblongata|midbrain|base_of_peduncle)$/.test(base)
}

/**
 * The lobe a parcel is coloured as on the surface: its anatomical lobe, which is not always the family of
 * the region rule that uses it. The inferior frontal gyrus holds Broca's area (a "language" region, shown
 * with the temporal family in the legend) but it is frontal cortex, so the surface colours it frontal and
 * the temporal colour stays below the lateral sulcus. The insula lies inside that sulcus and takes no colour.
 */
export function surfaceFamily(id: string): Family | null {
  const { base } = splitParcel(id)
  if (/inferior_frontal_gyrus|^lat_fis_ant/.test(base)) return 'Frontal'
  if (/insula|^lat_fis_post/.test(base)) return null
  return REGION_RULES.find((r) => parcelMatches(r, id))?.family ?? null
}

/** Sulci are drawn a little darker than gyri, which makes the folds read. */
export function isSulcus(id: string): boolean {
  return /sulcus|sulci|lat_fis|fossa/.test(splitParcel(id).base) && !/gyrus_and_sulcus|gyri/.test(splitParcel(id).base)
}

// ── colour ──────────────────────────────────────────────────────────────────────────────────────

export const FAMILY_ORDER: Family[] = ['Frontal', 'Parietal', 'Temporal', 'Occipital', 'Limbic and memory', 'Deep nuclei', 'Cerebellum', 'Brainstem', 'Unassigned']

/** One hue per family (degrees), chosen to stay apart on a dark canvas. */
export const FAMILY_HUE: Record<Family, number> = {
  Frontal: 18,
  Parietal: 48,
  Temporal: 135,
  Occipital: 195,
  'Limbic and memory': 275,
  'Deep nuclei': 328,
  Cerebellum: 165,
  Brainstem: 232,
  Unassigned: 220,
}

export type RGB = [number, number, number]

function hsl(h: number, s: number, l: number): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x]
  const m = l - c / 2
  return [r + m, g + m, b + m]
}

export function familyOf(region: string | undefined): Family {
  return ruleFor(region)?.family ?? 'Unassigned'
}

/**
 * Colour per region: the family's hue, with the members of one family spread a little in hue and
 * lightness so they can still be told apart. `regions` must be in a stable order (most notes first).
 */
export function regionColours(regions: string[]): Map<string, RGB> {
  const out = new Map<string, RGB>()
  const seen = new Map<Family, number>()
  for (const r of regions) {
    const fam = familyOf(r)
    const k = seen.get(fam) ?? 0
    seen.set(fam, k + 1)
    const spread = [0, 14, -14, 26, -26]
    const light = [0.56, 0.66, 0.48, 0.61, 0.52]
    out.set(r, hsl(FAMILY_HUE[fam] + spread[k % 5], 0.95, light[k % 5]))
  }
  return out
}

/** The colour that stands for a whole family (its first member's colour). */
export function familyColour(f: Family): RGB {
  return f === 'Unassigned' ? UNASSIGNED_COLOUR : hsl(FAMILY_HUE[f], 0.95, 0.56)
}

export const UNASSIGNED_COLOUR: RGB = [0.5, 0.56, 0.68]
export const MISSING_COLOUR: RGB = [0.42, 0.42, 0.45]
