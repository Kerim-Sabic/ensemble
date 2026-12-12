/** Local, measured evidence. Times are in seconds from the start of playback. */
export interface FilmMoment {
  kind: 'cut' | 'black' | 'freeze' | 'silence'
  at: number
  end?: number
}

export interface FilmScan {
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  peakDb?: number
  loudnessLufs?: number
  moments: FilmMoment[]
  /** Count before limiting the number of moment rows. */
  cuts: number
  /** Timing statistics cover only part of the clip, or probing was the only step. */
  partial?: boolean
  warnings: string[]
}

export type FilmScanResult = { ok: true; scan: FilmScan } | { ok: false; error: string }

/** Shared blind review questions. Keep technical checks separate from viewer preference. */
export const filmCriteria = {
  opening: 'Opening',
  clarity: 'Story and product clarity',
  motion: 'Motion and transitions',
  legibility: 'Legibility',
  sound: 'Sound and timing',
  ending: 'Ending',
} as const
