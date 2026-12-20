// Video and animation work, told in a few lines that fit the request: reviewing a video someone has,
// editing one, or making one (a launch film, an ad, an explainer, an animation). Pure: the words
// only, no I/O. Returns '' for anything else, including code that merely mentions video or
// animation (a video player bug, a CSS animation). It never says that a tool is available: whether
// the model can watch a video is the host's to know, so the words say what to do either way.
//
// The method follows a house film playbook: intent, beats, visual direction, a real render, a
// review of motion, sound, cuts and readability, fixes, a final export check, and an honest report.

/** English and Bosnian/Croatian/Serbian words for the medium itself. */
const MEDIUM = /\b(videos?|video ?clips?|clips?|footage|films?|movies?|reels?|shorts|tiktoks?|trailers?|teasers?|promos?|commercials?|ads?|explainers?|launch (?:film|video)|motion graphics|animations?|animated|animate|snim(?:ak|ka|ku|ci|ke)|filmi[cć]|filmov[ia]|reklam[aeu]|animacij[aeiu]|animiran[aiou]?|kratk[io] (?:video|film)|isje[cč]a?k)\b/i

/** Reviewing a video that exists. */
const REVIEW = /\b(watch|review|critique|analy[sz]e|assess|evaluate|rate|score|feedback|what(?:'s| is) wrong|break (?:it )?down|study|look at|tell me (?:about|what)|transcribe|summari[sz]e|pogledaj|pregledaj|analiziraj|ocijeni|ocjeni|procijeni|sta (?:fali|ne valja)|šta (?:fali|ne valja)|komentari[sš]i)\b/i
/** Changing a video that exists. */
const EDIT = /\b(edit|trim|cut(?:down)?s?|shorten|re-?cut|recut|crop|reframe|resize|caption|subtitle|color ?grade|colou?r[- ]correct|stabili[sz]e|speed up|slow down|add (?:music|sound|voice ?over|captions|subtitles)|remove (?:the )?(?:silence|audio|background)|export|montaž[aeu]?|montiraj|izre[zž]i|skrati|titlov[ie]|titluj|prevedi titlove|dodaj (?:muziku|zvuk|titlove))\b/i
/** Making a new one. */
const MAKE = /\b(make|create|produce|build|render|design|direct|storyboard|script|write|generate|animate|shoot|napravi|kreiraj|izradi|snimi|animiraj|osmisli|uradi)\b/i

/** Code that is about a player, a component or a CSS animation, not about a film. */
const CODE = /\b(component|css|scss|keyframes?|transition|react|vue|svelte|hook|props?|state|endpoint|api|bug|stack ?trace|exception|unit tests?|typescript|javascript|npm|pnpm|codec bug|video player|player component|<video|\.tsx?|\.jsx?|\.css|framer[- ]motion|lottie file)\b/i
/** The video is not the subject: a call, a game, a card, a stream to set up. */
const NOT_FILM = /\b(video ?calls?|video ?chat|video ?conferenc\w*|zoom call|video ?games?|graphics card|video card|video ?driver|video ?memory|vram|video ?editor (?:install|crash)|video ?poziv\w*|video ?igr\w*)\b/i
/** A film word in the code sense of the request outweighs it only when nothing film-specific is asked. */
const FILM_SPECIFIC = /\b(launch (?:film|video)|motion graphics|storyboard|voice ?over|b-?roll|hook|beats?|cutdowns?|aspect ratio|9:16|16:9|1:1|captions?|subtitles?|music|soundtrack|render the (?:film|video)|explainer|trailer|teaser|reel|short|ad\b|commercial|promo|montaž\w*|titlov\w*|reklam\w*|kratk\w* video)\b/i

/** Offline or private handling asked for in so many words. */
const PRIVATE = /\b(offline|local(?:ly)? only|on (?:this|my) (?:pc|computer|machine)|(?:don'?t|do not|never) upload|no upload|without upload\w*|private|confidential|bez (?:slanja|uploada|interneta)|ne (?:šalji|salji|uploaduj)|lokalno|privatn\w*)\b/i
const BOSNIAN = /\b(napravi|pogledaj|snimak|snimka|animacij\w*|montaž\w*|skrati|titlov\w*|reklam\w*|molim|treba|može|moze|kako|šta|sta je|da li|hoću|hocu)\b/i

export type FilmTask = 'review' | 'edit' | 'make'

/** What kind of video work the request is, or null when it is not video work at all. */
export function filmTask(text: string, hasVideo: boolean): FilmTask | null {
  const t = String(text || '')
  if (!t.trim() && !hasVideo) return null
  // Production guidance tells the model to render a file. Don't attach it to
  // requests for advice, explanations, or instructions on editing a clip.
  const advice = /^\s*(?:how (?:do (?:i|we)|can (?:i|we)|would (?:you|i|we)|should (?:i|we)|to)|what (?:would|should|can) (?:i|we|you)|(?:could you |can you |please )?(?:explain|tell me|show me) how|kako (?:da|bih|bi))\b/i
  const action = /(?:[,;.!?]\s*|\b(?:and|then|also)\s+)(?:(?:then|please|also)\s+)*(?:make|build|create|render|produce|animate|export|edit|trim|napravi|izvezi)\b/i
  if (advice.test(t) && !action.test(t)) return hasVideo ? 'review' : null
  if (NOT_FILM.test(t) && !FILM_SPECIFIC.test(t)) return null
  // "Short", "hook", "music" or an aspect ratio alone are common in unrelated requests.
  const medium = MEDIUM.test(t) || /\b(?:mp4|webm|mov|mkv|b-?roll|cutdown|snimku)\b/i.test(t)
  if (!medium && !hasVideo) return null
  // Distinguish "build an app for making launch videos" from "make a launch video for our app".
  const product = /\b(?:make|build|create|design|develop|improve|update|upgrade|fix)\s+(?:(?:a|an|the|our|my|this|new|better|web|desktop|mobile|online|video|movie|film|animation|editing|native)\s+){0,6}(?:apps?|applications?|websites?|sites?|editors?|platforms?|tools?|software|players?|libraries|plugins?|dashboards?)\b/i
  if ((product.test(t) || /\b(?:design|build|develop|improve|fix|create|make)\s+(?:[\w-]+\s+){0,4}(?:video|film|movie)\s+editors?\b/i.test(t))
      && !/\b(?:and|then|also) (?:create|make|render|produce|animate|shoot)\b/i.test(t)) return null
  if (!hasVideo && !REVIEW.test(t) && /\b(?:write|draft|plan|outline|storyboard|script|describe|ideas? for)\b/i.test(t)
      && !/\b(?:render|produce|export|shoot|animate|generate the video)\b/i.test(t)) return null
  if (!hasVideo && /\b(?:static|print|banner|text|search|image) ads?\b/i.test(t)) return null
  // Code that mentions video or animation (a player bug, a CSS transition) is code work.
  if (CODE.test(t) && !FILM_SPECIFIC.test(t)) return null
  // An existing video is being changed when one is attached, or the words point at one ("this clip", "my reel").
  const existing = hasVideo || /\b(this|my|ovaj|ovo|ovu|moj\w*)\b/i.test(t)
  // “Render a first cut” uses cut as a noun. It asks for a new film.
  if (!hasVideo && /\b(?:render|make|produce|create) (?:a |the )?(?:first|rough|initial) cut\b/i.test(t)) return 'make'
  if (REVIEW.test(t) && /\b(?:cuts|edits)\b/i.test(t) && !/\b(?:trim|edit|recut|shorten)\b/i.test(t)) return 'review'
  if (existing && (EDIT.test(t) || /\b(?:make|generate|create) (?:subtitles|captions)\b/i.test(t))) return 'edit'
  if (MAKE.test(t) && !(hasVideo && REVIEW.test(t))) return 'make'
  if (REVIEW.test(t) || hasVideo) return hasVideo || medium ? 'review' : null
  return medium && EDIT.test(t) ? 'edit' : null
}

const PRIVACY = 'Keep the video on this computer: no upload and no online service unless the user has said so explicitly; if a step would need one, ask first.'
const CANT_SEE = 'If you cannot watch or hear the video itself, say so plainly and work only from what you can inspect (frames, length, metadata, a transcript); never describe what you did not see or hear.'

const REVIEW_STEPS = [
  'Video review: watch it end to end at full speed first, then step through the moments that matter. Give timestamps.',
  'Judge, in order of impact: the first seconds (does it hook, does the first frame work as a thumbnail), story clarity, pacing and cuts, motion (smooth, no stutter or dropped frames), on-screen text (size, safe zones, held long enough to read twice, works with sound off), sound (voice clarity, music against voice, levels, sync, cuts on the beat), the ending (a clear action or a clean loop).',
  'Rank fixes by impact, each with its timestamp and the concrete change. Keep what you saw and heard apart from what you infer.',
]
const EDIT_STEPS = [
  'Video edit: pin down the target from the request (length, aspect ratio and platform, captions and language, what must stay) and ask only for what you cannot infer.',
  'Work on a copy; never overwrite the original. Cut on motion or on the beat, keep text up long enough to read twice, and check levels and sync after each change.',
  'Render, then watch the whole export at full speed. Report the output path, length, resolution and what changed.',
]
const MAKE_STEPS = [
  'Intent: audience, takeaway, format and length. Beats with timings: open with proof, build tension, land the payoff. Visual direction: original staging, typography, motion and sound. For ambitious work, compare two short opening renders and carry the stronger idea through the cut.',
  'Build editable scenes and actually render the film. Review the render at full speed and frame by frame at cuts. Check motion continuity, phone legibility, sound and sync. Fix and render again. Check the final export against the brief, including decode, duration, size, frame rate and intended audio.',
  'Report paths, checks, licences and honest gaps in what you could watch or hear.',
]

/** Notes for the kind of film the request names. Only those that apply are added. */
function extras(t: string, task: FilmTask): string[] {
  const out: string[] = []
  if (/\b(launch|product|app|demo|saas|feature|lansir\w*|proizvod\w*|aplikacij\w*)\b/i.test(t) && task !== 'review') out.push('Show the real product: real screens or faithful rebuilds of them, never invented features or made-up numbers.')
  if (/\b(animation|animated|animate|motion graphics|animacij\w*|animiran\w*|animiraj)\b/i.test(t)) out.push('Animation: deliberate easing and timing, one consistent frame rate, no flicker or popping; hold each idea long enough to land.')
  if (/\b(9:16|vertical|reels?|shorts|tiktoks?|vertikal\w*)\b/i.test(t)) out.push('Vertical: keep text and faces inside the safe zone, away from the platform buttons at the edges.')
  if (/\b(captions?|subtitles?|titlov\w*|titluj)\b/i.test(t)) out.push('Captions: check every line against the audio for spelling, timing and reading speed.')
  if (/\b(music|soundtrack|song|voice ?over|narrat\w*|muzik\w*|glas\w*)\b/i.test(t)) out.push('Sound: voice stays clearly above the music; name the source and licence of every track and voice.')
  return out
}

/**
 * Guidance for a video request, or '' for anything else. `hasVideo`: the message carries a video
 * file. Compact by design: only what this kind of task needs, plus privacy and honesty lines.
 */
export function filmDirection(text: string, hasVideo: boolean, nativeReview = false, requested?: FilmTask | null): string {
  const task = requested === undefined ? filmTask(text, hasVideo) : requested
  if (!task) return ''
  const t = String(text || '')
  const lines = ['Follow the requested scope. For a script, plan or review alone, stop there. Never spend credits without permission.',
    ...(task === 'review' ? nativeReview
      ? ['Video review: follow the approved scope below. Give timestamps. Separate returned media from inference.', ...REVIEW_STEPS.slice(1)]
      : REVIEW_STEPS : task === 'edit' ? EDIT_STEPS : MAKE_STEPS), ...extras(t, task)]
  if (task !== 'review') lines.push('If available, use the film-production skill and its local export check. Inspect flagged moments before delivery.')
  if (task !== 'make' || hasVideo) lines.push(CANT_SEE)
  if (hasVideo || task !== 'make' || PRIVATE.test(t)) lines.push(PRIVACY)
  if (PRIVATE.test(t)) lines.push('The user asked for private, offline handling: keep every step local.')
  if (BOSNIAN.test(t)) lines.push('The user wrote in Bosnian: answer in Bosnian.')
  return lines.join('\n')
}
