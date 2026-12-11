// What a person can set for Rewire and for Diagnose, kept on this computer. Plain words in the window, engine options here.
import type { CortexResortOptions } from '@shared/cortex-types'

export interface RewireOptions {
  /** How strong a link must be before Rewire suggests it. */
  strength: 'loose' | 'balanced' | 'strict'
  /** At most this many links are suggested. */
  most: 50 | 100 | 200
  /** Keep the result, so the graph and the reader use it. Off: a look only, nothing is kept. */
  keep: boolean
}

export const DEFAULT_REWIRE: RewireOptions = { strength: 'balanced', most: 100, keep: true }

export const STRENGTH_WORDS: Record<RewireOptions['strength'], { label: string; detail: string }> = {
  loose: { label: 'Loose', detail: 'More links, some of them only roughly related.' },
  balanced: { label: 'Balanced', detail: 'Links that look likely, not only the surest.' },
  strict: { label: 'Strict', detail: 'Only links that are very clearly right.' },
}

/** The engine's options for the person's choices. Balanced leaves the engine's own default alone. */
export function toEngine(o: RewireOptions): CortexResortOptions {
  return { keep: o.keep, maxSuggestions: o.most, ...(o.strength === 'loose' ? { minScore: 0.5 } : o.strength === 'strict' ? { minScore: 0.8 } : {}) }
}

export interface DiagnoseOptions {
  /** How many days of chats to look through. */
  days: 7 | 30 | 90 | 365
}

export const DEFAULT_DIAGNOSE: DiagnoseOptions = { days: 90 }

export const DAYS_WORDS: Record<DiagnoseOptions['days'], string> = { 7: 'Week', 30: 'Month', 90: '3 months', 365: 'Year' }

const KEY_R = 'cortex.rewire.options'
const KEY_D = 'cortex.diagnose.options'

const read = <T,>(key: string, fallback: T, ok: (v: unknown) => v is T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return ok(v) ? v : fallback
  } catch {
    return fallback
  }
}
const save = (key: string, v: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* private mode */
  }
}

const isRewire = (v: unknown): v is RewireOptions => {
  const o = v as RewireOptions | null
  return !!o && ['loose', 'balanced', 'strict'].includes(o.strength) && [50, 100, 200].includes(o.most) && typeof o.keep === 'boolean'
}
const isDiagnose = (v: unknown): v is DiagnoseOptions => !!v && [7, 30, 90, 365].includes((v as DiagnoseOptions).days)

export const loadRewire = (): RewireOptions => read(KEY_R, DEFAULT_REWIRE, isRewire)
export const saveRewire = (o: RewireOptions): void => save(KEY_R, o)
export const loadDiagnose = (): DiagnoseOptions => read(KEY_D, DEFAULT_DIAGNOSE, isDiagnose)
export const saveDiagnose = (o: DiagnoseOptions): void => save(KEY_D, o)
