// One vocabulary for where a note sits in the brain, used by the legend, the Rewire result and the note cards:
// the region's name is its family name (Frontal, Limbic and memory, ...), its colour is the family's colour, and
// each region has an everyday description. The finer lobe names an engine may write ("Prefrontal cortex") are
// folded into their family, so the same note never carries two names or two colours.
import { familyColour, familyOf, type Family, type RGB } from './brain/parcels'

/** What each region is for, in everyday words. */
export const FAMILY_PLAIN: Record<Family, string> = {
  Frontal: 'Plans, decisions and projects',
  Parietal: 'Connecting ideas and context',
  Temporal: 'Language, knowledge and sources',
  Occipital: 'Design and visuals',
  'Limbic and memory': 'People, feelings and memory',
  'Deep nuclei': 'Habits and rewards',
  Cerebellum: 'Practice, checklists and routines',
  Brainstem: 'Basics that keep things running',
  Unassigned: 'Not placed yet',
}

export const rgbCss = (c: RGB): string => `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`

/** The region's colour as CSS, the same one the legend and the brain's surface use. */
export const familyCss = (f: Family): string => rgbCss(familyColour(f))

/** The region (family) a lobe or region name belongs to. */
export const regionOf = (name: string | undefined): Family => familyOf(name)

export interface Where {
  family: Family
  /** "Frontal region": the one name. */
  name: string
  /** Everyday description of what that region holds. */
  plain: string
  /** Why this note is there, in a sentence. */
  why: string
}

/** Where a note is and why, in plain words. `regionInferred`: placed from its links; `regionSorted`: placed by a Rewire. */
export function whereOf(n: { region?: string; regionInferred?: boolean; regionSorted?: boolean; ghost?: boolean }): Where {
  if (n.ghost) return { family: 'Unassigned', name: 'Not written yet', plain: '', why: 'Other notes link to it, but it does not exist yet.' }
  if (!n.region) return { family: 'Unassigned', name: 'Not placed yet', plain: '', why: 'Rewire can place it from what it links to.' }
  const family = familyOf(n.region)
  const why = n.regionInferred ? 'Placed here because of the notes it links to.' : n.regionSorted ? 'Placed here by the last Rewire.' : 'The note says so itself.'
  return { family, name: `${family} region`, plain: FAMILY_PLAIN[family], why }
}

const baseOf = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/i, '')

/**
 * A name for a note that tells two notes of the same name apart: "Overview" alone when it is the only one, "Overview · Projects/Tide"
 * when another note is also called Overview. Ids are paths. Notes that are not in the list are named by their file.
 */
export function labeller(nodes: { id: string; title: string }[]): (id: string) => string {
  const count = new Map<string, number>()
  const title = new Map<string, string>()
  for (const n of nodes) {
    title.set(n.id, n.title)
    const k = n.title.toLowerCase()
    count.set(k, (count.get(k) ?? 0) + 1)
  }
  return (id) => {
    const t = title.get(id) ?? baseOf(id)
    if ((count.get(t.toLowerCase()) ?? 0) < 2) return t
    const folder = id.split('/').slice(0, -1).slice(-2).join('/')
    return folder ? `${t} · ${folder}` : t
  }
}
