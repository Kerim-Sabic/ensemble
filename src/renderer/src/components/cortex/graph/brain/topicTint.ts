// Colour by topic, on the brain's surface: each region (lobe family) is washed with the colour of the topic most of its notes are
// about, so "colour it" shows on the brain itself and not only on tiny dots. The dots keep each note's own topic colour.
import type { GraphNode } from '../types'
import { hslToRgb } from './palette'
import { familyOf, type Family } from './parcels'

/** The topic with the most notes in each family. Ties go to the topic whose id sorts first, so the colours do not flicker. */
export function dominantTopics(nodes: Pick<GraphNode, 'region' | 'topic' | 'ghost'>[]): Map<Family, string> {
  const per = new Map<Family, Map<string, number>>()
  for (const n of nodes) {
    if (n.ghost || !n.region || !n.topic) continue
    const fam = familyOf(n.region)
    const m = per.get(fam) ?? new Map<string, number>()
    m.set(n.topic, (m.get(n.topic) ?? 0) + 1)
    per.set(fam, m)
  }
  const out = new Map<Family, string>()
  for (const [fam, m] of per) {
    const best = [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]
    if (best) out.set(fam, best[0])
  }
  return out
}

/** Hue of a colour in degrees, or null for a grey. */
function hueOf([r, g, b]: [number, number, number]): number | null {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d < 0.04) return null
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}

/**
 * A topic's colour as a wash for the brain's surface: the same hue, lifted to the saturation and lightness the region colours use, so a
 * region reads as its topic's colour on the dark canvas. A grey topic stays grey.
 */
export function surfaceWash(c: [number, number, number]): [number, number, number] {
  const h = hueOf(c)
  return h === null ? [0.62, 0.64, 0.7] : hslToRgb(h, 0.8, 0.56)
}
