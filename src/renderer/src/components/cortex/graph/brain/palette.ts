// Colours for the brain view. Regions get distinct hues spaced by the golden angle, so neighbouring
// indices never look alike; the lightness is raised for a dark canvas. Other colour modes reuse the
// 2D palette (the app's teammate colours).

import { colorKey, PALETTE } from '../ops'
import type { ColorBy, GraphNode } from '../types'

export type RGB = [number, number, number]

export function hslToRgb(h: number, s: number, l: number): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0
  let g = 0
  let b = 0
  if (hp < 1) [r, g, b] = [c, x, 0]
  else if (hp < 2) [r, g, b] = [x, c, 0]
  else if (hp < 3) [r, g, b] = [0, c, x]
  else if (hp < 4) [r, g, b] = [0, x, c]
  else if (hp < 5) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const m = l - c / 2
  return [r + m, g + m, b + m]
}

/** The n-th distinct region colour. Deterministic: the same region always gets the same hue. */
// Hand-picked distinct hues for a dark canvas (spaced around the wheel, alternating light and deep).
const DISTINCT = ['#ff6b6b', '#4dabf7', '#ffd43b', '#b197fc', '#69db7c', '#ff922b', '#3bc9db', '#f783ac', '#a9e34b', '#748ffc', '#ffa8a8', '#20c997', '#e599f7', '#fab005', '#66d9e8', '#ff8787', '#8ce99a', '#91a7ff', '#ffc078', '#d0bfff', '#c0eb75', '#99e9f2', '#fcc2d7', '#ced4da']
export function regionHue(i: number): RGB {
  if (i < DISTINCT.length) {
    const n = parseInt(DISTINCT[i].slice(1), 16)
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  }
  // Alternate lightness as well as hue, so near neighbours in the legend differ more.
  return hslToRgb((i * 137.508) % 360, 0.8, i % 2 ? 0.7 : 0.58)
}

/** '#rrggbb' to 0..1 channels. */
export function hexToRgb01(h: string): RGB {
  const n = parseInt(h.replace('#', '').padEnd(6, '0').slice(0, 6), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

export function hex(rgb: RGB): string {
  return '#' + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
}

/** Colour of every category for one colour mode, most frequent first. */
export function categoryColours(nodes: GraphNode[], by: ColorBy): Map<string, RGB> {
  const counts = new Map<string, number>()
  for (const n of nodes) {
    const k = colorKey(n, by)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const keys = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k)
  const out = new Map<string, RGB>()
  if (by === 'region') {
    let j = 0
    keys.forEach((k) => out.set(k, k === '(no region)' || k === 'ghost' ? [0.45, 0.46, 0.5] : regionHue(j++)))
    return out
  }
  keys.forEach((k, i) => {
    const hexStr = i < PALETTE.length - 1 ? PALETTE[i] : PALETTE[PALETTE.length - 1]
    const n = parseInt(hexStr.slice(1), 16)
    out.set(k, [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255])
  })
  return out
}
