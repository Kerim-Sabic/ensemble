// What a change to a screen or to code is proved by, read from the request's words alone.
//
// taskfit.ts gives each request one main check: its tests, or the rendered screen. Many requests need
// both. A misaligned button in a component whose tests pass is not fixed until the screen shows it, and
// a layout built to a mockup in a .tsx file is not done until the code that draws it still builds and
// passes its tests. This file reads three things the one check misses: whether something seen on screen
// is reported as wrong (a visual fault), whether a given design is to be matched, and whether code is
// named alongside the screen. Pure and deterministic, like taskfit.ts; it never reads code fences.

/** How the result of visual work is judged. */
export type VisualWork =
  /** Something that exists looks wrong on screen: misaligned, cut off, invisible in dark mode. */
  | 'fault'
  /** A given design (a mockup, a Figma frame, a screenshot) is to be matched, not reinterpreted. */
  | 'match'
  /** A new or better look, judged by eye against strong references. */
  | 'make'

/** Words that report a fault seen on screen. Taste ("looks dated", "cluttered") is a wish for a better look, not a fault. */
const FAULT = /\b(?:mis-?align(?:ed|ment)|not (?:aligned|cent(?:er|re)d|visible|showing)|overlap(?:s|ped|ping)?|cut off|clipped|cropped|truncated|(?<!(?:stack|buffer|integer|heap|arithmetic|numeric|call stack) )overflow(?:s|ed|ing)?|spill(?:s|ing)? (?:out|over)|off[- ]cent(?:er|re)(?:ed)?|invisible|unreadable|illegible|hard to (?:read|see)|(?:low|poor|bad|no) contrast|blurry|pixelated|flicker(?:s|ed|ing)?|jump(?:s|ing)? around|jitter(?:s|y)?|layout shift|squished|squashed|stretched|wraps? (?:onto|to|into) (?:two|2|a second|another|multiple) lines?|hidden (?:behind|under)|behind the (?:\w+ )?(?:header|modal|overlay|sidebar|nav(?:bar)?|footer|keyboard)|z-index|wrong colou?rs?|(?:white|black|grey|gray) (?:text )?on (?:a )?(?:white|black|grey|gray)|(?:doesn['’]?t|does not|won['’]?t|will not) (?:fit|scroll|line up|wrap)|(?:looks?|renders?|rendering|displays?|shows?) (?:\w+ )?(?:wrong|broken|off|garbled|squashed|weird|janky)|broken layout|layout (?:is |looks )?broken|too (?:small|big|large|wide|narrow|tall|cramped) (?:on|in|at|for)|janky)\b/i

/** Things that are on a screen. A fault needs one in the same sentence. */
const ON_SCREEN = /\b(?:buttons?|header|footer|sidebar|side bar|modal|dialog|popup|pop-?over|tooltip|menu|dropdown|drop-down|nav(?:bar|igation)?|tabs?|tab bar|cards?|icons?|logo|labels?|titles?|headings?|fonts?|charts?|legend|axis|page|screens?|layout|panel|toolbar|(?:input|text|search|form) (?:fields?|box(?:es)?|bars?)|form|images?|avatars?|banner|badges?|toasts?|spinner|scroll ?bar|window|viewport|mobile|phones?|tablets?|narrow|dark mode|light mode|dark theme|light theme|retina|hero|footer|checkbox|toggle|slider|placeholder|caption|ui|css|styles?|tsx|jsx|svg|canvas|components?|widget|dashboard|overlay|carousel|breadcrumbs?|chat|composer|editor|preview)\b|[\w-]\.(?:tsx|jsx|vue|svelte|css|scss|less|html)\b/i

/** A subject that is read, not seen: a truncated API response is not a screen fault. */
const READ_NOT_SEEN = /\b(?:api|query|sql|logs?|output|json|response|payload|data|csv|database|db|string|buffer|stream|stdout|stderr|terminal|console|commit|diff|request|message queue|queue|file name|filename|code|function|class|module|types?|tests?|numbers?|results?)\b/i

/** A given design to match. */
const MATCH = /\b(?:match(?:es|ed|ing)?|follow(?:s|ing)?|per|according to|same as|identical to|pixel[- ]perfect(?: to| with)?|recreate|reproduce)\s+(?:exactly\s+)?(?:the |our |this |that |my |a |his |her |their )?(?:attached |provided |new |given |approved |linked |final |figma )?(?:mock-?ups?|figma(?: file| frame| design| mock-?up)?|designs? (?:file|spec|comp)s?|design|wireframes?|comps?|screenshots?|visual spec|style ?guide|design system)\b|\bfrom (?:the |our |this )?(?:figma|mock-?ups?|design file|wireframes?|screenshot)\b|\bas (?:shown|designed) in (?:the )?(?:figma|mock-?up|design|screenshot)\b|\b(?:implement|build|code(?: up)?|turn|convert)\s+(?:the |this |our |my )?(?:attached |provided |approved |new )?(?:mock-?ups?|wireframes?|figma (?:designs?|files?|frames?|mock-?ups?))\b|\b(?:the|this|our) figma (?:designs?|files?|frames?|mock-?ups?)\b/i

/** Code that is named alongside the screen: a source file, a component, a test, a framework. */
const CODE = /[\w-]\.(?:ts|tsx|js|jsx|mjs|cjs|vue|svelte|css|scss|less|html|py|rs|go|java|kt|swift|cs|cpp|rb|php|dart)\b|\b(?:react|vue|svelte|angular|solid|next\.?js|tailwind|styled-components|css modules?|scss|typescript|javascript|component|hook|function|class name|selector|unit tests?|snapshot tests?|e2e|end-to-end tests?|playwright|cypress|storybook|vitest|jest|tests?|test suite|specs?|type-?check|lint)\b/i

/** The words that report a fault seen on screen, or null. Read sentence by sentence. */
export function seenFault(said: string): string | null {
  for (const sentence of String(said || '').slice(0, 20_000).split(/(?<=[.!?;])\s+|\n+/)) {
    const m = FAULT.exec(sentence)
    if (!m || !ON_SCREEN.test(sentence)) continue
    // The subject comes before the fault: "the API response is truncated" is about data.
    const before = sentence.slice(Math.max(0, m.index - 40), m.index)
    if (READ_NOT_SEEN.test(before) && !ON_SCREEN.test(before)) continue
    return m[0].toLowerCase()
  }
  return null
}

/** The words that ask for a given design to be matched, or null. */
export function givenDesign(said: string): string | null {
  const m = MATCH.exec(String(said || '').slice(0, 20_000))
  return m ? m[0].toLowerCase() : null
}

/** Whether code is named beside the screen, so what runs is part of the proof as well as what is seen. */
export function namesCode(said: string): boolean {
  return CODE.test(String(said || '').slice(0, 20_000))
}
