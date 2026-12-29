/** Local timing facts only. A header is not evidence that anyone saw or heard a clip. */
export interface ClipTiming {
  duration: number
  fps: number
  frames?: number
  /** Track boundaries are on the file's clock. Older probes did not record starts. */
  videoStart?: number
  audioStart?: number
  videoEnd?: number
  audioEnd?: number
  hasAudio: boolean
}

export const REPLY_PAGES = 4096
export const PLAN_CLIPS = 64
export const EXAMPLE_FRAMES = 12
export const EXAMPLE_SOUND = 30

/** The exact stop policy used in a full native pass. Kept separate from example page sizes. */
export function timelineBudget(facts?: ClipTiming): number {
  if (!facts || (!facts.frames && !facts.fps)) return 512
  const frames = facts.frames ?? Math.ceil(facts.fps * facts.duration)
  return Math.min(2048, Math.max(32, Math.ceil(frames / 6) + Math.ceil(facts.duration / 30) * 3 + 12))
}

export type ClipTimingResult =
  | { facts: ClipTiming }
  | { issue: 'unavailable' | 'local' | 'probe' | 'timeout' | 'too many' }

export interface PageEstimate {
  frames: number
  approximate: boolean
  pictures: number
  sound: number
  together: number
  separate: number
  limit: number
}

const positive = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n > 0

/** Example workload for one pass from the start. No allowance, wall time or upload assumptions. */
export function clipWork(facts: ClipTiming, perPage = EXAMPLE_FRAMES): PageEstimate | undefined {
  if (!positive(facts.duration) || !Number.isSafeInteger(perPage) || perPage < 1) return
  const counted = positive(facts.frames) && Number.isSafeInteger(facts.frames)
  if (!counted && !positive(facts.fps)) return
  const length = (positive(facts.videoEnd) ? facts.videoEnd : facts.duration) - (facts.videoStart ?? 0)
  const frames = counted ? facts.frames! : Math.ceil(length * facts.fps)
  const pictures = Math.ceil(frames / perPage)
  const soundLength = (positive(facts.audioEnd) ? facts.audioEnd : facts.duration) - (facts.audioStart ?? 0)
  const sound = facts.hasAudio ? Math.ceil(soundLength / EXAMPLE_SOUND) : 0
  const limit = timelineBudget(facts)
  if (![frames, pictures, sound, limit].every(n => Number.isSafeInteger(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER / (PLAN_CLIPS * 2))) return
  return {
    frames, pictures, sound, limit,
    approximate: !counted || (facts.hasAudio && !positive(facts.audioEnd)),
    together: Math.max(pictures, sound),
    separate: pictures + sound
  }
}

export function reviewWork(rows: ClipTimingResult[], perPage = EXAMPLE_FRAMES) {
  const clips = rows.map(row => 'facts' in row ? clipWork(row.facts, perPage) : undefined)
  const known = clips.filter((item): item is PageEstimate => !!item)
  const sum = (key: 'together' | 'separate' | 'frames') => known.reduce((total, item) => total + item[key], 0)
  // Hitting the limit exactly also ends this reply. Do not imply that it finishes the review.
  const pressure = (key: 'together' | 'separate') => {
    const total = sum(key)
    if (total > REPLY_PAGES || known.some(item => item[key] > item.limit)) return 'over'
    if (total === REPLY_PAGES || known.some(item => item[key] === item.limit)) return 'at'
    return 'below'
  }
  return {
    clips, known: known.length, approximate: known.some(clip => clip.approximate),
    frames: sum('frames'), together: sum('together'), separate: sum('separate'),
    sharedLimit: pressure('together'), splitLimit: pressure('separate')
  }
}
