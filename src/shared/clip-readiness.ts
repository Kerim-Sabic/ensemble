// Native video readiness: before a long native review starts, what the message box can say about each attached clip
// from its size alone (read locally from files already attached, never by decoding or scanning). Advice only: it never
// changes an approval, the reviewer, or what is sent, and it invents no limit of its own.

/**
 * The per-video size OpenAI publishes for video understanding of uploaded videos: "512 MB" (OpenAI Help article
 * 20001708, read 20 Dec 2026). Taken as written, in decimal megabytes; a file above it is flagged, not refused. How a
 * local path reaches the service through Codex may differ, so this is a warning about likely failure, never a cap.
 */
export const NATIVE_VIDEO_MB = 512
export const NATIVE_VIDEO_BYTES = NATIVE_VIDEO_MB * 1_000_000

/** A full timeline pass over this much, or this many clips, in one message is long and costly: said once, as advice. */
export const BATCH_ADVICE_BYTES = 2_000_000_000
export const BATCH_ADVICE_CLIPS = 6

/** What the engine could read of one attached file (Hub.clipSizes): its size, or why not. Never its path. */
export interface ClipSize {
  size?: number
  why?: 'not local' | 'missing' | 'not a file' | 'unreadable'
}

/** An absolute path on this computer: no network share (UNC), no URL, no relative path. */
export function localFilePath(p: string): boolean {
  if (typeof p !== 'string' || !p || p.length > 4096 || /[\0]/.test(p)) return false
  if (/^[\\/]{2}/.test(p) || /^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return false
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('/')
}

/**
 * Names for a list of attached files that tell them apart: the file name, and for files that share one, as much of
 * the folder above it as it takes ("intro.mp4 · set-a"). Display only; nothing is matched by these.
 */
export function distinctNames(files: readonly { name: string; path: string }[]): string[] {
  const parts = files.map((f) => f.path.split(/[\\/]+/).filter(Boolean).slice(0, -1))
  const label = (i: number, depth: number): string => (depth ? `${files[i].name} · ${parts[i].slice(-depth).join('/')}` : files[i].name)
  return files.map((f, i) => {
    const twins = files.map((g, j) => j).filter((j) => j !== i && files[j].name.toLowerCase() === f.name.toLowerCase() && files[j].path !== f.path)
    if (!twins.length) return f.name
    for (let depth = 1; depth <= parts[i].length; depth++) {
      const mine = label(i, depth).toLowerCase()
      if (twins.every((j) => label(j, Math.min(depth, parts[j].length)).toLowerCase() !== mine)) return label(i, depth)
    }
    return label(i, parts[i].length)
  })
}

/** Sizes as people read them in file lists: decimal, one decimal place from GB. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`
  return `${bytes} B`
}

export interface Readiness {
  /** Clips above the published size, by name, with their size. */
  over: { name: string; size: number }[]
  /** Clips whose size could not be read: native review cannot be judged for them. */
  unknown: { name: string; why: NonNullable<ClipSize['why']> }[]
  /** All clips with a known size, together. */
  total: number
  count: number
  /** A long, costly batch for one full timeline message (advice, not a limit). */
  heavy: boolean
}

/**
 * Readiness of the clips that could go to native review, from their sizes. `sizes` is in the same order as `clips`;
 * undefined means not read yet (nothing is said about it until it is).
 */
export function readiness(clips: { name: string }[], sizes: (ClipSize | undefined)[], fullTimeline: boolean): Readiness {
  const out: Readiness = { over: [], unknown: [], total: 0, count: clips.length, heavy: false }
  clips.forEach((c, i) => {
    const s = sizes[i]
    if (!s) return
    if (typeof s.size === 'number' && Number.isFinite(s.size) && s.size >= 0) {
      out.total += s.size
      if (s.size > NATIVE_VIDEO_BYTES) out.over.push({ name: c.name, size: s.size })
    } else out.unknown.push({ name: c.name, why: s.why || 'unreadable' })
  })
  out.heavy = fullTimeline && (clips.length >= BATCH_ADVICE_CLIPS || out.total >= BATCH_ADVICE_BYTES)
  return out
}

const names = (xs: { name: string }[], max = 3): string => {
  const shown = xs.slice(0, max).map((x) => x.name)
  return xs.length > max ? `${shown.join(', ')} and ${xs.length - max} more` : shown.join(xs.length === 2 ? ' and ' : ', ')
}

/** The few lines the box shows, in plain words. Empty when there is nothing worth saying. */
export function readinessLines(r: Readiness): { tone: 'warn' | 'info'; text: string }[] {
  const lines: { tone: 'warn' | 'info'; text: string }[] = []
  if (r.over.length) {
    const one = r.over.length === 1
    lines.push({
      tone: 'warn',
      text: `${one ? `${r.over[0].name} (${sizeLabel(r.over[0].size)}) is` : `${r.over.length} clips are`} above the ${NATIVE_VIDEO_MB} MB per video that OpenAI lists for video understanding${one ? '' : `: ${names(r.over.map((o) => ({ name: `${o.name} (${sizeLabel(o.size)})` })))}`}, so native review may not accept ${one ? 'it' : 'them'}. A shorter export, or a cut of just the part you need, is more likely to work.`,
    })
  }
  if (r.unknown.length) {
    const one = r.unknown.length === 1
    const why = r.unknown.every((u) => u.why === 'not local') ? ' (not on this computer)' : r.unknown.every((u) => u.why === 'missing') ? ' (no longer there)' : ''
    lines.push({ tone: 'warn', text: `The size of ${names(r.unknown)} could not be read${why}, so Ensemble cannot tell whether native review can take ${one ? 'it' : 'them'}.` })
  }
  if (r.heavy) {
    lines.push({
      tone: 'info',
      text: `${r.count} clips, ${sizeLabel(r.total)} in all, for a full timeline pass: that is long and uses much allowance. A specific question about the moments you care about, or fewer clips per message, may save a pass.`,
    })
  }
  return lines
}
