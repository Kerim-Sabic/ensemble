// Colours come from the app's own CSS variables, read at runtime, so light and dark follow Ensemble.
// Fallbacks are the light values from Ensemble's index.css, used only when a variable is missing.

export interface Theme {
  surface: string
  surface2: string
  ink: string
  ink2: string
  ink3: string
  line: string
  link: string
  warn: string
  edge: string
  slate: string
}

const FALLBACK: Omit<Theme, 'edge'> = {
  surface: '#ffffff',
  surface2: '#f6f5f2',
  ink: '#1c1b18',
  ink2: '#4d4a44',
  ink3: '#8f8c85',
  line: 'rgba(24, 20, 12, 0.09)',
  link: '#2f62e0',
  warn: '#b97509',
  slate: '#62728A',
}

export function readTheme(el: Element): Theme {
  const cs = getComputedStyle(el)
  const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb
  const ink = v('--ink', FALLBACK.ink)
  const theme: Omit<Theme, 'edge'> = {
    surface: v('--surface', FALLBACK.surface),
    surface2: v('--surface-2', FALLBACK.surface2),
    ink,
    ink2: v('--ink-2', FALLBACK.ink2),
    ink3: v('--ink-3', FALLBACK.ink3),
    line: v('--line', FALLBACK.line),
    link: v('--link', FALLBACK.link),
    warn: v('--warn', FALLBACK.warn),
    slate: v('--ink-4', FALLBACK.slate),
  }
  // Resolved links: ink at 14% on light, 20% on dark (design spec section 3).
  const dark = document.documentElement.classList.contains('dark')
  return { ...theme, edge: withAlpha(ink, dark ? 0.2 : 0.14) }
}

/** Applies an alpha to a colour given as #rgb, #rrggbb or rgb()/rgba(). Other forms are returned as is. */
export function withAlpha(color: string, alpha: number): string {
  const c = color.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c)
  if (hex) {
    let h = hex[1]
    if (h.length === 3) h = h.split('').map((x) => x + x).join('')
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c)
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`
  return c
}
