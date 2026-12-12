export type Cue = { at: number; note: string }
export type Review = { cues: Cue[]; draft: Cue | null; editing: Cue | null }
const prefix = 'ensemble.studio.v1.'
export const reviewKey = (chat: string, path: string) => prefix + JSON.stringify([chat, path])

export function reviewPaths(chat: string, keys: string[]): string[] {
  const paths: string[] = []
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue
    try {
      const pair = JSON.parse(key.slice(prefix.length))
      if (Array.isArray(pair) && pair.length === 2 && pair[0] === chat && typeof pair[1] === 'string' && pair[1]) paths.push(pair[1])
    } catch { /* Ignore damaged keys. */ }
  }
  return paths
}

/** Round once at the display precision so 59.9999 rolls over to the next minute. */
export function timecode(seconds: number): string {
  const ms = Number.isFinite(seconds) ? Math.round(Math.max(0, seconds) * 1000) : 0
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(ms / 3600000)
  return (hours ? two(hours) + ':' : '') + two(Math.floor(ms / 60000) % 60) + ':' +
    two(Math.floor(ms / 1000) % 60) + '.' + String(ms % 1000).padStart(3, '0')
}

function valid(c: unknown): c is Cue {
  if (typeof c !== 'object' || c === null) return false
  const { at, note } = c as Cue
  return Number.isFinite(at) && at >= 0 && typeof note === 'string' && !!note.trim()
}

export function readReview(raw: string | null): Review {
  try {
    const data = JSON.parse(raw || '{}')
    const rows: unknown[] = Array.isArray(data.cues) ? data.cues : []
    const original = Number.isInteger(data.editIndex) ? rows[data.editIndex] : null
    const draft = valid(data.draft) ? data.draft : null
    const editing = draft && valid(original) && original.at === draft.at ? original : null
    return { cues: rows.filter(valid).sort((a, b) => a.at - b.at), draft, editing }
  } catch {
    return { cues: [], draft: null, editing: null }
  }
}

export function writeReview({ cues, draft, editing }: Review): string {
  return JSON.stringify({ cues, draft, editIndex: editing ? cues.indexOf(editing) : -1 })
}

export function markerWindow(at: number, duration: number): [number, number] {
  return [Math.max(0, at - 1.5), Math.min(duration, at + 1.5)]
}

export function revisionBrief(name: string, cues: Cue[]): string {
  const clip = JSON.stringify(name)
  if (!cues.length) return `Review the attached video ${clip}. Check pacing, motion, text readability, sound and sync. Prioritize specific fixes with timestamps. Report any parts you couldn't inspect. Leave the original unchanged.`
  return [
    `Edit a copy of the attached video ${clip}. Follow these notes at the original timestamps and preserve the source.`,
    ...cues.map(c => '- ' + timecode(c.at) + '  ' + c.note.trim()),
    'Review the export for timing, image quality and sound. Give me the new file and say what you could verify.',
  ].join('\n')
}
