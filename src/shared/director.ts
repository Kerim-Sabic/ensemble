import type { FilmScan } from './film-scan'

export const formats = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] } as const
export const directions = {
  focus: { name: 'In focus', line: 'Follow one detail from close-up to payoff.', accent: '#ff7048' },
  layers: { name: 'Coming together', line: 'Cut between separate parts, then see them lock together.', accent: '#7b86ff' },
} as const
export type FilmIdea = {
  title: string
  brief: string
  seconds: number
  format: keyof typeof formats
  fps: 24 | 30 | 60
  sound: 'design' | 'silent'
  direction: keyof typeof directions
  shots?: string[]
  reference?: { duration: number; cuts: number; first?: number; hasAudio: boolean }
}
export const emptyIdea: FilmIdea = { title: '', brief: '', seconds: 20, format: '16:9', fps: 30, sound: 'design', direction: 'focus' }
export const ideaKey = (id: string) => 'ensemble.director.v1.' + id

/** Only timing measurements cross from the reference into a brief. */
export function referenceRhythm(scan: FilmScan): FilmIdea['reference'] {
  return { duration: scan.duration, cuts: scan.cuts, first: scan.moments.find(m => m.kind === 'cut')?.at, hasAudio: scan.hasAudio }
}

export function parseIdea(input: unknown): FilmIdea | null {
  if (!input || typeof input !== 'object') return null
  const { title, brief, seconds, format, fps, sound, direction, reference: r, shots } = input as FilmIdea
  if (typeof title !== 'string' || title.length > 64 || /[\x00-\x1f]/.test(title) ||
    typeof brief !== 'string' || brief.length > 2400 || !Number.isInteger(seconds) || seconds < 6 || seconds > 180 ||
    ![24, 30, 60].includes(fps) || typeof format !== 'string' || !Object.hasOwn(formats, format) ||
    !['design', 'silent'].includes(sound) || typeof direction !== 'string' || !Object.hasOwn(directions, direction)) return null
  const idea: FilmIdea = { title, brief, seconds, format, fps, sound, direction }
  if (shots !== undefined) {
    if (!Array.isArray(shots) || shots.length !== 5 || !Array.from(shots).every(s => typeof s === 'string' && s.length <= 300)) return null
    idea.shots = [...shots]
  }
  if (r && Number.isFinite(r.duration) && r.duration > 0 && Number.isSafeInteger(r.cuts) && r.cuts >= 0 && typeof r.hasAudio === 'boolean') {
    idea.reference = { duration: r.duration, cuts: r.cuts, hasAudio: r.hasAudio }
    if (r.first !== undefined && Number.isFinite(r.first) && r.first > 0 && r.first < r.duration) idea.reference.first = r.first
  }
  return idea
}

/** Editorial beats, not a cut detector. Match the first transition to the reference
 * when it leaves enough time to read the idea. All boundaries are whole frames. */
export function storyboard(idea: FilmIdea) {
  const { seconds, fps, reference, direction } = idea
  const total = seconds * fps
  const layered = direction === 'layers'
  const interval = reference && reference.cuts ? reference.duration / (reference.cuts + 1) : undefined
  const first = Math.min(4, seconds * 0.24, Math.max(1, reference?.first ?? interval ?? seconds * (layered ? 0.095 : 0.16)))
  // Use the nearest natural beat without moving the proof or payoff by more than 4% of the runtime.
  const snap = (fraction: number) => {
    const at = seconds * fraction
    if (!interval || interval < 0.2) return at
    const candidate = Math.round(at / interval) * interval
    return Math.abs(candidate - at) <= seconds * 0.04 ? candidate : at
  }
  const subject = idea.title.trim() || 'the subject'
  const proof = idea.brief.trim().split(/(?:\n|[.!?]\s)/)[0]
  const match = proof.length > 116 ? 'the change described in the brief' : proof
  const beats = [
    [0, 'Open', layered ? 'Start with two separate elements in motion. Keep their meeting point fixed.' : 'Start close enough to see one detail change. Hold the point of contact.', 'A single close, dry sound.'],
    [first, 'Reveal', layered ? 'Match the cut on the movement. Introduce the third element.' : 'Pull back along the same axis to reveal ' + subject + '.', 'Let the first pulse open into a wider sound.'],
    [snap(0.36), 'Prove it', match || 'Show the action and its consequence in the same shot.', 'Sync the strongest transient to the result.'],
    [snap(0.68), 'Payoff', layered ? 'Lock the parts into one readable composition. Pause on the result.' : 'Return to the opening detail so the difference is clear.', 'Leave room for the result to register.'],
    [seconds - Math.min(3, seconds * 0.18), 'Land', 'Resolve on ' + subject + '. Leave the final frame readable.', 'Resolve the motif and let its tail decay.'],
  ] as const
  return beats.map(([at, name, visual, audio], i) => ({
    from: Math.round(at * fps), to: i === beats.length - 1 ? total : Math.round(beats[i + 1][0] * fps),
    name, visual: idea.shots?.[i]?.trim() || visual, audio: idea.sound === 'silent' ? '' : audio,
  }))
}

export function filmBrief(idea: FilmIdea): string {
  const { direction, reference: ref, seconds, fps, format } = idea
  const d = directions[direction]
  const time = (frame: number) => (frame / fps).toFixed(2)
  return [
    'Make an original film for ' + idea.title.trim() + '.',
    idea.brief,
    '', seconds + 's · ' + format + ' · ' + formats[format].join('×') + ' · ' + fps + ' fps · ' +
      (idea.sound === 'silent' ? 'Silent. No audio track.' : 'Design the sound using original or cleared material.'),
    d.name + ' — ' + d.line,
    ref && 'Reference rhythm only. ' + ref.cuts + ' detected cuts in ' + ref.duration.toFixed(2) + 's' +
      (ref.first !== undefined ? ', first cut at ' + ref.first.toFixed(2) + 's.' : '.') + ' No reference media supplied.',
    'Suggested beats, adjustable to the brief',
    ...storyboard(idea).map(b => time(b.from) + '–' + time(b.to) + 's · ' + b.name + ' — ' + b.visual + (b.audio ? ' ' + b.audio : '')),
    'Test two different openings. Keep named versions and the editable source. Render the stronger direction, inspect the actual export, repair problems and compare with the previous cut before replacing anything.',
    'Use locally available tools. No uploads, publishing or paid generation without permission. Report the playable file, source, checks and any gaps.',
  ].filter(line => line !== undefined).join('\n')
}
