// Shot planning for a film idea: each of the five editorial beats (storyboard() in director.ts)
// split into shots with a framing, a camera move, the transition into the shot and a sound cue.
// Pure and deterministic: the same idea always gives the same plan. Frames cover 0 to the last
// frame exactly once, and no shot crosses a beat. A shot the person wrote themselves keeps its
// words and its beat to itself. No product claims and no borrowed footage: only how to shoot it.
import { storyboard, type FilmIdea } from './director'

export interface CinemaShot {
  /** First frame, inclusive. */
  from: number
  /** Last frame, exclusive. */
  to: number
  /** Which of the five beats (0 Open, 1 Reveal, 2 Prove it, 3 Payoff, 4 Land). */
  beat: number
  framing: string
  motion: string
  /** How this shot begins: from black, or out of the shot before. */
  transition: string
  /** Empty when the film is silent. */
  audio: string
}

export type Topic = 'software' | 'physical' | 'motion' | 'general'

/** At most this many shots per beat, so a plan stays editable. */
export const MAX_SHOTS_PER_BEAT = 3
/** No shot is shorter than this, in seconds. */
export const MIN_SHOT_S = 0.5

const SOFTWARE = /\b(app|apps|software|saas|dashboard|screen|screens|ui|interface|website|web app|browser|login|sign[- ]?up|onboarding|checkout|api|code|editor|inbox|notification|aplikacij\w*|ekran\w*)\b/i
const PHYSICAL = /\b(device|hardware|headphones?|earbuds?|speaker|bottle|can|packag\w*|box|shoe|sneaker|watch|phone case|chair|lamp|kitchen|coffee|bag|product shot|material|fabric|wood|metal|glass|uređaj\w*|proizvod\w*)\b/i
const MOTION = /\b(animation|animated|motion graphics|logo|typograph\w*|kinetic|abstract|shapes?|explainer|illustrat\w*|animacij\w*)\b/i

/** What the film is mostly of, from the title and brief: an interface, an object, or pure motion graphics. */
export function topicOf(idea: Pick<FilmIdea, 'title' | 'brief'>): Topic {
  const t = `${idea.title || ''}\n${idea.brief || ''}`
  const score = (re: RegExp): number => (t.match(new RegExp(re.source, 'gi')) || []).length
  const s = { software: score(SOFTWARE), physical: score(PHYSICAL), motion: score(MOTION) }
  const best = (Object.keys(s) as (keyof typeof s)[]).sort((a, b) => s[b] - s[a] || 0)[0]
  return s[best] ? best : 'general'
}

// ----- the vocabulary: per topic, per beat, two or three distinct framings -----

const FRAMING: Record<Topic, string[][]> = {
  software: [
    ['Macro on one control at about 2× scale: the cursor or finger at the moment of contact', 'Extreme close-up of the changing value, everything else soft'],
    ['Pull out to the full window; the interface fills about 80% of the frame', 'Medium on the working area, sidebar cropped out', 'Three-quarter angle of the screen in a calm, unbranded setting'],
    ['Tight on the result state, the step that caused it still visible', 'Split frame: the action on one side, its consequence on the other', 'Insert on the one number or label that changed'],
    ['The opening detail again, now in its new state, same scale as the first shot', 'Medium on the finished screen, nothing moving but the result'],
    ['Centred final screen with generous margins; space left for a title', 'Clean wide of the interface at rest'],
  ],
  physical: [
    ['Macro on texture or a moving part, shallow focus, the point of contact sharp', 'Extreme close-up of a hand at the moment of touch'],
    ['Hero three-quarter view of the whole object on a clean surface', 'Medium of the object in use, hands in frame', 'Low angle so the object holds the frame'],
    ['Medium on the action and its result in one frame', 'Insert on the detail that proves the result', 'Over-the-shoulder of the person using it'],
    ['Return to the opening macro, the detail now changed', 'Profile of the object at rest after the action'],
    ['Centred hero shot on a seamless background, space left for a title', 'Slightly high wide of the object in its setting'],
  ],
  motion: [
    ['One shape large in frame, its edge crossing the centre', 'Tight on a single moving element against an empty field'],
    ['Pull out to reveal the full composition and the grid it sits on', 'Medium with two layers at different depths', 'Wide with the elements arranged along one line'],
    ['The key element transforms in place, held in the centre', 'Split screen: the state before and the state after', 'Insert on the type or symbol that carries the idea'],
    ['All elements settle into one composition', 'Close on the element that started the film, now resolved'],
    ['Centred mark or final word on a calm background, generous margins', 'Clean wide of the final composition'],
  ],
  general: [
    ['Close-up of one detail at the moment it changes', 'Extreme close-up, shallow focus, one point sharp'],
    ['Wide that shows the subject and where it is', 'Medium on the subject with context at the edges', 'Three-quarter view at eye level'],
    ['Medium on the action and its result in the same frame', 'Insert on the detail that shows the change', 'Over-the-shoulder of whoever acts'],
    ['The opening detail again, now changed', 'Medium on the result, held still'],
    ['Centred final frame with space left for a title', 'Calm wide that lets the subject rest'],
  ],
}

const MOTION_CHOICES: Record<FilmIdea['direction'], string[][]> = {
  focus: [
    ['Slow push-in toward the point of contact, ease in', 'Locked-off; only the detail moves'],
    ['Pull back along the same axis as the opening push', 'Slow lateral track revealing the rest of the frame', 'Rack focus from the detail to the whole'],
    ['Steady follow of the action at its own speed', 'Locked-off so the change reads clearly', 'Short push-in on the result, ease out'],
    ['Push back in along the opening axis to the same distance', 'Locked-off hold on the result'],
    ['Settle to a stop and hold still', 'Very slow push-in, almost static'],
  ],
  layers: [
    ['Two elements slide in on opposite paths; their meeting point stays fixed', 'Parallax pan across two depths'],
    ['Match-move: carry the first element\'s motion into the new shot', 'Third element enters from the edge on the same rhythm', 'Lateral slide between layers'],
    ['Layers converge on the meeting point in one move', 'Locked-off while the parts join', 'Short whip on the action, landing on the result'],
    ['Parts lock together with a small settle, no more than a few frames of overshoot', 'Locked-off hold on the joined composition'],
    ['Settle to a stop and hold still', 'Slow pull-out from the joined composition'],
  ],
}

/** What composing for each frame shape means. */
const FORMAT_NOTE: Record<FilmIdea['format'], string> = {
  '16:9': 'subject on a third',
  '9:16': 'vertical: subject in the centre third, clear of the top and bottom fifth',
  '1:1': 'square: centred, even margins',
}

const SOUND: Record<Topic, string> = {
  software: 'a soft interface tick',
  physical: 'the object\'s own material sound, recorded close',
  motion: 'a short synthetic tone',
  general: 'a close, dry sound from the subject',
}

const clip = (s: string, n: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** A camera move named in the person's own words, if they wrote one. */
function movedAs(text: string): string | null {
  const t = text.toLowerCase()
  if (/\b(push(?:es|ing)?[- ]?in|dolly[- ]?in|move in|zoom in)\b/.test(t)) return 'Push in, as written'
  if (/\b(pull(?:s|ing)?[- ]?(?:back|out)|dolly[- ]?out|zoom out)\b/.test(t)) return 'Pull back, as written'
  if (/\b(pan|pans|panning)\b/.test(t)) return 'Pan, as written'
  if (/\b(tilt|tilts|tilting)\b/.test(t)) return 'Tilt, as written'
  if (/\b(orbit|arc|circle around)\b/.test(t)) return 'Orbit, as written'
  if (/\b(track|tracking|follow)\b/.test(t)) return 'Track, as written'
  if (/\b(handheld|hand-held)\b/.test(t)) return 'Handheld, as written'
  if (/\b(static|locked[- ]?off|still|hold)\b/.test(t)) return 'Locked-off, as written'
  return null
}

/**
 * The shots of a film idea. Each storyboard beat becomes one to three shots, from the pace of the
 * reference (when there is one), the format and the direction; a beat whose shot the person wrote
 * stays one shot with their words. Empty when the idea has no playable length.
 */
export function cinemaPlan(idea: FilmIdea): CinemaShot[] {
  const fps = Number(idea?.fps)
  const seconds = Number(idea?.seconds)
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(seconds) || seconds <= 0) return []
  const total = Math.round(seconds * fps)
  if (total < 1) return []
  let beats: { from: number; to: number }[]
  try {
    beats = storyboard(idea).map((b) => ({ from: b.from, to: b.to }))
  } catch {
    return []
  }
  // Beat edges made safe: whole frames, in order, from 0 to the last frame.
  const edges = [0]
  for (let i = 1; i < beats.length; i++) edges.push(Math.min(total, Math.max(edges[i - 1], Math.round(Number(beats[i].from) || 0))))
  edges.push(total)

  const topic = topicOf(idea)
  const silent = idea.sound === 'silent'
  const layered = idea.direction === 'layers'
  const ref = idea.reference
  // The length a shot tends to be: the reference's pace when known, else what suits the format.
  const refPace = ref && ref.cuts > 0 && ref.duration > 0 ? ref.duration / (ref.cuts + 1) : undefined
  const pace = Math.min(6, Math.max(0.6, refPace ?? ({ '16:9': 2.6, '9:16': 1.6, '1:1': 2 } as const)[idea.format] ?? 2.4)) * (layered && !refPace ? 0.8 : 1)
  const minFrames = Math.max(1, Math.round(MIN_SHOT_S * fps))
  const fade = Math.max(1, Math.round(0.33 * fps))
  const frameNote = FORMAT_NOTE[idea.format] || FORMAT_NOTE['16:9']
  const motions = MOTION_CHOICES[layered ? 'layers' : 'focus']
  const shots: CinemaShot[] = []

  for (let beat = 0; beat < 5; beat++) {
    const from = edges[beat]
    const to = edges[beat + 1]
    const len = to - from
    if (len <= 0) continue
    const written = idea.shots?.[beat]?.trim()
    // How many shots: one for a written shot and for the landing; otherwise from the pace, each at least MIN_SHOT_S.
    const wanted = written || beat === 4 ? 1 : Math.round(len / fps / pace)
    const n = Math.max(1, Math.min(MAX_SHOTS_PER_BEAT, wanted, Math.floor(len / minFrames)))
    for (let k = 0; k < n; k++) {
      const a = from + Math.floor((len * k) / n)
      const b = k === n - 1 ? to : from + Math.floor((len * (k + 1)) / n)
      const first = shots.length === 0
      const framings = FRAMING[topic][beat]
      const framing = written
        ? `As written: ${clip(written, 160)}`
        : `${framings[k % framings.length]}; ${frameNote}`
      const motion = written ? movedAs(written) || 'As written; keep any move motivated by the action' : motions[beat][k % motions[beat].length]
      shots.push({ from: a, to: b, beat, framing, motion, transition: transitionInto(beat, k, first, layered, idea.format, fade, fps), audio: silent ? '' : cue(beat, k, a, b, topic, fps, idea.reference?.hasAudio) })
    }
  }
  return shots
}

export function cameraNotes(idea: FilmIdea): string {
  const beats = storyboard(idea)
  return ['Camera notes (suggestions, end frame excluded)', ...cinemaPlan(idea).map((s, index) =>
    [String(index + 1) + '. ' + beats[s.beat].name + ' · frames ' + s.from + '–' + s.to,
      s.framing, s.motion, s.transition, s.audio].filter(Boolean).join(' · ')
  )].join('\n')
}

/** How a shot begins, motivated by what happens across the cut. */
function transitionInto(beat: number, k: number, first: boolean, layered: boolean, format: FilmIdea['format'], fade: number, fps: number): string {
  if (first) return format === '9:16' ? 'Open on the first frame, no fade: the first image is the hook' : `Fade up from black over ${fade} frames`
  if (k > 0) return beat === 2 ? 'Cut on the action, mid-movement' : 'Cut to the next angle as the movement continues'
  switch (beat) {
    case 1:
      return layered ? 'Match cut on the shared movement' : 'Continuous move: the pull-back carries across the cut'
    case 2:
      return 'Cut on the action as it starts'
    case 3:
      return layered ? 'Match cut on shape as the parts join' : 'Match cut back to the opening framing'
    default:
      return `Dissolve over ${Math.max(2, Math.round(0.25 * fps))} frames into the resolve`
  }
}

/** A sound cue tied to the frames of the shot. */
function cue(beat: number, k: number, from: number, to: number, topic: Topic, fps: number, refHasAudio?: boolean): string {
  const sound = SOUND[topic]
  const mid = from + Math.floor((to - from) / 2)
  const tail = Math.max(1, Math.round(0.5 * fps))
  if (k > 0) return `Carry the bed through; accent the cut at frame ${from} with ${sound}`
  switch (beat) {
    case 0:
      return `Start dry with ${sound} at frame ${from}; no music bed yet${refHasAudio === false ? ' (the reference is silent; the pace comes from its cuts)' : ''}`
    case 1:
      return `Let the opening sound open into a wider bed, peaking on the cut at frame ${from}`
    case 2:
      return `Put the strongest hit on the result, around frame ${mid}; keep everything else under it`
    case 3:
      return 'Drop the bed about 6 dB so the result can register'
    default:
      return `Resolve the motif and let its tail decay over the last ${tail} frames, ending clean at frame ${to}`
  }
}
