// What kind of work a request is, read from its words alone, and the way of working that fits it.
//
// Auto (an ordinary message to the lead) and Max use this to say, ahead of the user's own words, what
// the request looks like and which check matches it, so a routine bug is not split across the team and
// a hard problem with a test is not settled by opinion. Pure and deterministic: the same words always
// give the same reading, no model is asked, and nothing of the request is rewritten. The reading is a
// suggestion the lead may overrule; when the words say too little, there is no reading at all.

import { isSmallTalk } from './auto'

export type TaskKind = 'talk' | 'question' | 'resume' | 'analysis' | 'bug' | 'build' | 'design' | 'research' | 'technical' | 'writing' | 'review' | 'other'
export type TaskSize = 'small' | 'medium' | 'large'
/** The check that proves this kind of work: run its tests, look at it rendered, go to the primary source, have someone who did not do it challenge it. */
export type TaskCheck = 'none' | 'recalculate' | 'tests' | 'render' | 'sources' | 'challenge' | 'reread'

export interface TaskProfile {
  kind: TaskKind
  size: TaskSize
  /** How many parts the request itself lists that could be done side by side (1 when it is one thing). */
  parts: number
  /** It names something that can be run to tell right from wrong: a test, a build, an error, a benchmark. */
  objective: boolean
  /** The user explicitly reserved execution or testing. */
  skipRun?: boolean
  /** Plain implementation work without a presentation, research or automation request. */
  coding?: boolean
  /** Its own words say it is hard: intermittent, a race, performance, "still fails", root cause. */
  hard: boolean
  /** Getting it wrong is costly: production, money, sign-in, a migration, deleting, a release. */
  risky: boolean
  check: TaskCheck
  /** The words that decided it, for the checks and for saying why. */
  signals: string[]
}

/** How the lead should go about it. */
export type TaskRoute =
  /** Answer it. No note is sent. */
  | 'answer'
  /** One head: do it, and run the check that fits. */
  | 'solo'
  /** One head for the work, and someone who did not do it for the check. */
  | 'solo-review'
  /** Parts that do not depend on each other, handed out at once, integrated and checked by the lead. */
  | 'split'
  /** Max only: independent first attempts at the same problem, chosen by the same objective check. */
  | 'attempts'

/** The first signal of a message that is only a short reply (isSmallTalk in auto.ts). */
export const SMALL_TALK = 'small talk'

const count = (text: string, re: RegExp): string[] => [...new Set([...text.matchAll(re)].map((m) => m[0].toLowerCase()))]

// Each kind's telling words. English first, with the commonest Bosnian/Croatian/Serbian verbs, since people write in both.
const WORDS: Record<Exclude<TaskKind, 'talk' | 'question' | 'other' | 'resume'>, RegExp> = {
  analysis: /\b(analy[sz]e (?:the |this |these |our )?(?:data|csv|spreadsheet|sales|metrics|numbers|records|dataset)|data analysis|calculate (?:the |our )?(?:average|mean|median|percentile|conversion rate|growth|revenue)|analiziraj podatke)\b/gi,
  bug: /\b(bugs?|fix(?:es|ed|ing)?|broken|breaks?|crash(?:es|ed|ing)?|errors?|exceptions?|fail(?:s|ed|ing|ure)?|regress(?:ion|ed)?|not working|doesn'?t work|does not work|stopped working|stack ?trace|wrong (?:result|output|value|number)s?|flaky|freez(?:es|ing)|hangs?|popravi|ne radi|gre[sš]k[aeu])\b/gi,
  research: /\b(research|investigate (?:the|which|whether|how)|compare|comparison|find out|look up|look into|what (?:is|are) the (?:best|latest|current|cheapest)|sources?|state of the art|competitors?|market|pric(?:e|es|ing) of|literature|survey|alternatives|which (?:is|are) (?:better|best)|istra[zž]i|uporedi|usporedi)\b/gi,
  technical: /\b(architecture (?:for|of|decision)|data model for|system design|api design|trade-?offs?|should we use|which (?:approach|database|framework|library|pattern)|how should (?:we|i)|design (?:the|a|an|our) (?:api|schema|architecture|system|protocol|database|data model|algorithm|pipeline|cache|queue|index)|scal(?:e|ing|ability)|consistency model|migration plan)\b/gi,
  design: /\b(design|redesign|ui|ux|landing page|logo|brand(?:ing)?|layout|mock-?ups?|wireframes?|theme|typography|illustrations?|hero|look and feel|colou?r scheme|palette|icons?|animation|poster|slides?|deck|dizajn(?:iraj)?)\b/gi,
  build: /\b(build|create|implement|add|make|develop|optimi[sz]e|speed up|set up|scaffold|integrate|refactor|migrate|port|wire up|hook up|extend|support for|new (?:feature|page|screen|endpoint|command|component|tool|script|app)|napravi|dodaj|implementiraj|izgradi)\b/gi,
  writing: /\b(write (?:a|an|the|up|me)|draft|rewrite|reword|proofread|summari[sz]e|translate|e-?mail|blog post|article|readme|documentation|release notes|announcement|copy for|napi[sš]i|prevedi|sa[zž]mi)\b/gi,
  review: /\b(review|audit|critique|second opinion|look over|check (?:my|this|the) (?:code|pr|change|work|plan|design|draft)|pregledaj|provjeri)\b/gi,
}

const OBJECTIVE = /\b(tests?|test suite|specs?|ci|pipeline is red|build (?:fails|is failing|breaks)|compil(?:e|es|ing)|type-?check|lint|benchmarks?|failing|passes|pass(?:ing)?|green|reproduc(?:e|es|ible|tion)|repro|assert(?:ion)?s?|expected\b[^.\n]{0,60}\b(?:but|got|actual)|exit code)\b/gi
const TRACE = /(?:^\s*at\s+\S+.*:\d+(?::\d+)?\)?\s*$)|Traceback \(most recent call last\)|\b[A-Z][A-Za-z]*(?:Error|Exception)\b:|panicked at|segmentation fault|\bE[A-Z]{3,}\b: /m
const HARD = /\b(hard|tricky|subtle|intermittent(?:ly)?|flaky|sometimes|race(?: condition)?|deadlock|concurren(?:t|cy)|performance|slow|optimi[sz]e|memory leak|algorithm|complex|difficult|root cause|nobody knows|no idea why|tried everything|still (?:fails|failing|broken|wrong|happens)|keeps (?:failing|happening|crashing)|again and again|can'?t figure)\b/gi
const RISKY = /\b(production|prod|live site|customers?|payments?|billing|invoice|money|security|auth(?:entication|orization)?|sign-?in|passwords?|credentials?|secrets?|migrat(?:e|ion)|data loss|delete|drop (?:the )?table|irreversible|release|deploy(?:ment)?|legal|compliance|medical|patients?|privacy|backup)\b/gi
const LARGE = /\b(entire|whole|all of|every|across the|end-to-end|end to end|from scratch|complete|full|overhaul|rewrite|multi-?step|several|many|platform|product|system)\b/gi
const SMALL = /\b(typo|rename|one[- ]line|tiny|small|quick(?:ly)?|just|only|minor|simple|trivial)\b/gi
const WHOLE_THING = /\b(app|application|website|site|dashboard|service|pipeline|platform|product|plugin|extension|game|library|sdk|cli|backend|frontend)\b/gi
const QUESTION = /^(?:what|why|how|which|who|when|where|is|are|was|were|can|could|does|do|did|should|would|will|explain|tell me|što|sta|šta|zašto|kako|koji|koja|koje|da li|je li)\b/i

/** The parts a request lists itself: bullets or numbered lines, or things joined with "also". */
function partsOf(text: string): number {
  const bullets = text.split('\n').filter((l) => /^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/.test(l)).length
  if (bullets >= 2) return Math.min(bullets, 9)
  // "; plus" is one joint, not two.
  const joined = (text.match(/;\s*(?:and\s+)?(?:also\b|plus\b)?|\b(?:and also|as well as|plus|additionally|also)\b/gi) || []).length
  return Math.min(1 + joined, 9)
}

/** Code fences and long pasted output say what happened; they are not the request's own words. */
const ownWords = (text: string): string => text.replace(/```[\s\S]*?```/g, ' ').replace(/^(?:\s{4,}|\t).*$/gm, ' ')

/** Reads a request. Never throws, and reads an empty or tiny message as talk. */
export function taskProfile(text: string): TaskProfile {
  const raw = String(text || '')
  const said = ownWords(raw).trim()
  const words = said.split(/\s+/).filter(Boolean).length
  const none = (kind: TaskKind, signals: string[] = []): TaskProfile => ({ kind, size: 'small', parts: 1, objective: false, hard: false, risky: false, check: 'none', signals })
  // A thank-you, a clicked choice, a short question about how things stand: marked, so a note can say just that.
  if (!raw.trim() || isSmallTalk(raw)) return none('talk', [SMALL_TALK])
  if (raw.trim().startsWith('/')) return none('talk')

  if (/^(?:please\s+)?(?:pick up where (?:we|you) left off|(?:resume|continue) (?:from |with )?(?:yesterday['’]s work|where (?:we|you) left off|the last (?:task|session)|the previous (?:task|session))|nastavi gdje smo stali)[.!?]*$/i.test(said)) return none('resume', ['resume'])

  const hits = Object.fromEntries(Object.entries(WORDS).map(([k, re]) => [k, count(said, re)])) as Record<keyof typeof WORDS, string[]>
  const trace = TRACE.test(raw)
  const objectiveWords = count(said, OBJECTIVE)
  const hardWords = count(said, HARD)
  const riskyWords = count(said, RISKY)

  // "Design the schema" is a technical decision, not a visual design.
  if (hits.technical.length) hits.design = hits.design.filter((w) => w !== 'design' && w !== 'redesign')
  // "Implement the layout engine", "refactor the theme code": a verb of code makes it building, whatever it is about.
  if (hits.build.some((w) => /^(?:implement|refactor|migrate|port|integrate|wire up|hook up|implementiraj)/.test(w))) hits.design = []
  // "Write tests", "write a script": building, not prose.
  const codeish = /\b(code|function|class|component|endpoint|api|script|tests?|module|package|repo(?:sitory)?|branch|commit|pr|pull request|bug|typescript|javascript|python|rust|sql|css|html)\b/i.test(said) || /[\w-]+\.(?:ts|tsx|js|jsx|py|rs|go|java|cs|cpp|c|h|rb|php|sql|css|html|json|ya?ml|toml|md)\b/.test(said)
  if (codeish) hits.writing = hits.writing.filter((w) => !/^write/.test(w))

  // The kind with the most telling words; ties go to the order below (a failure beats a wish, evidence beats making).
  const order: (keyof typeof WORDS)[] = ['bug', 'analysis', 'research', 'technical', 'design', 'build', 'writing', 'review']
  const score = (k: keyof typeof WORDS): number => hits[k].length + (k === 'bug' && trace ? 2 : 0)
  let kind: TaskKind = 'other'
  let best = 0
  for (const k of order) {
    if (score(k) > best) {
      best = score(k)
      kind = k
    }
  }
  // A listed illustration or market chart is a component of the requested product.
  // Read the opening instruction before counting signals from the list.
  const opening = said.split(/[:\n]/, 1)[0]
  if (!trace && /^(?:(?:please|can you|could you)\s+)*(?:build|create|implement|develop|napravi|izgradi)\b/i.test(opening)
    && count(opening, WHOLE_THING).length && partsOf(said) > 1) kind = 'build'
  // "Fix the typo": a small change, not a failure to track down.
  if (kind === 'bug' && !trace && hits.bug.every((w) => /^fix/.test(w)) && /\b(typo|spelling|wording|rename|label|caption|comment)\b/i.test(said)) kind = 'other'
  // A review that names nothing to make stays a review even when it mentions a bug or a design.
  if (hits.review.length && /^(?:please\s+)?(?:review|audit|critique|look over|pregledaj)\b/i.test(said)) kind = 'review'
  // A question with no work in it is a question: "why does the build fail?" is still a bug to look into.
  const asks = QUESTION.test(said) || /\?\s*$/.test(said)
  if (kind === 'other') kind = asks ? 'question' : 'other'
  else if (asks && kind !== 'bug' && kind !== 'research' && kind !== 'technical' && words <= 30 && !/\b(please|can you|could you|make|build|create|add|fix|write|design|implement)\b/i.test(said.replace(QUESTION, ''))) kind = kind === 'design' || kind === 'build' || kind === 'writing' || kind === 'review' ? 'question' : kind

  const parts = partsOf(said)
  const largeWords = count(said, LARGE)
  const smallWords = count(said, SMALL)
  const whole = count(said, WHOLE_THING)
  let size: TaskSize = 'medium'
  if (parts >= 3 || words > 160 || largeWords.length >= 2 || (largeWords.length >= 1 && whole.length >= 1) || (kind === 'build' && whole.length >= 1 && /\b(build|create|make|develop|napravi|izgradi)\b/i.test(said))) size = 'large'
  else if ((words <= 28 && parts <= 1 && !largeWords.length && (kind !== 'build' || !whole.length)) || (smallWords.length >= 1 && words <= 60 && parts <= 1)) size = 'small'
  if (kind === 'question') size = words > 60 ? 'medium' : 'small'
  // A design or a piece of research is small only when its own words say so: a short request for a landing page is not a small job.
  else if ((kind === 'design' || kind === 'research') && size === 'small' && !smallWords.length) size = 'medium'

  // A named test can be a deliverable without permission to run it.
  const skipRun = /(?:^|[.!?,:\n]\s*)(?:please\s+)?(?:do not|don['’]t|never)\s+(?:use (?:any )?external (?:services|tools)\s+(?:or|and)\s+)?(?:run|execute)\s+(?:(?:any|the|this|your)\s+)?(?:code|commands?|scripts?|tests?|test suite|anything)\b/i.test(said)
  const objective = trace || objectiveWords.length > 0
  const hard = hardWords.length > 0
  const risky = riskyWords.length > 0
  const check: TaskCheck =
    kind === 'analysis' ? 'recalculate' :
    kind === 'bug' || kind === 'build' ? 'tests' : kind === 'design' ? 'render' : kind === 'research' ? 'sources' : kind === 'technical' || kind === 'review' ? 'challenge' : kind === 'writing' ? 'reread' : objective ? 'tests' : 'none'
  const signals = [...new Set([
    ...(kind in hits ? hits[kind as keyof typeof WORDS] : []).slice(0, 4),
    ...(trace ? ['an error trace'] : []),
    ...objectiveWords.slice(0, 2),
    ...hardWords.slice(0, 2),
    ...riskyWords.slice(0, 2),
    ...(parts > 1 ? [`${parts} parts`] : []),
  ])]
  // Deliberately conservative. A coding verb may have masked a design request above.
  const coding = (kind === 'bug' || kind === 'build') && (codeish || trace) &&
    !count(said, WORDS.design).length && !hits.research.length &&
    !/\b(?:visual|render|images?|pictures?|screens?|screenshots?|website|web ?app|front[ -]?end|videos?|media|audio|photos?|charts?|graphs?|forms?|mockups?|css|html|jsx|tsx|benchmark report|research|goal|loop|schedule|monitor|overnight|until|interactive|plots?|diagrams?|presentations?|3d|webgl|canvas|landing page)\b/i.test(said) &&
    !/\.(?:tsx|jsx|html|css|svg|png|jpe?g|webp)\b/i.test(said)
  return { kind, size, parts, objective, hard, risky, check, signals, ...(skipRun ? { skipRun } : {}), ...(coding ? { coding } : {}) }
}

/**
 * The way of working that fits a reading. `hands`: there is someone to hand work to (a teammate, or
 * an agent that can be started). `max`: the user chose Max, so independent first attempts are allowed.
 */
export function taskRoute(p: TaskProfile, o: { hands: boolean; max?: boolean }): TaskRoute {
  if (p.kind === 'talk' || p.kind === 'question') return 'answer'
  if (p.kind === 'resume') return 'solo'
  if (p.kind === 'analysis') return o.hands && (p.hard || p.risky || p.size === 'large') ? 'solo-review' : 'solo'
  const makes = p.kind === 'bug' || p.kind === 'build' || p.kind === 'technical'
  // Max: a hard or large problem that a run can judge gets independent first attempts, chosen by that run.
  if (o.max && makes && !p.skipRun && p.objective && (p.hard || p.size === 'large')) return 'attempts'
  if (p.kind === 'other' || p.kind === 'writing' || p.kind === 'review') return p.size === 'small' ? 'answer' : p.size === 'large' && p.parts >= 3 && o.hands ? 'split' : p.risky && o.hands ? 'solo-review' : 'solo'
  if (p.kind === 'bug') {
    // A routine bug is one chain of steps: finding it, fixing it and proving it belong in one head.
    if (p.parts >= 3 && p.size === 'large' && o.hands) return 'split'
    return (p.hard || p.risky) && o.hands ? 'solo-review' : 'solo'
  }
  // Research: a lookup stays in one head; a real question is cross-checked by someone else; only a large one, or one in several parts, is split by angle.
  if (p.kind === 'research') return !o.hands || p.size === 'small' ? 'solo' : p.size === 'large' || p.parts >= 2 ? 'split' : 'solo-review'
  if (p.kind === 'design' || p.kind === 'technical') return p.size === 'small' && !p.risky ? 'solo' : o.hands ? 'solo-review' : 'solo'
  // Building: split only what the request itself lists as separate; size alone is no reason.
  if (p.size === 'large' && p.parts >= 2 && o.hands) return 'split'
  if (p.size === 'small' && !p.risky && !p.hard) return 'solo'
  return (p.risky || p.hard || p.size === 'large') && o.hands ? 'solo-review' : 'solo'
}

/** In plain words, for the note: "a routine bug", "a large build in 4 parts". */
export function taskWords(p: TaskProfile): string {
  const size = p.size === 'small' ? 'small' : p.size === 'large' ? 'large' : ''
  const name: Record<TaskKind, string> = {
    talk: 'a short reply',
    analysis: 'data analysis',
    resume: 'a request to resume work',
    question: 'a question',
    bug: p.hard ? 'a hard bug' : 'a routine bug',
    build: `${size ? `a ${size} ` : 'a '}piece of building`,
    design: `${size ? `a ${size} ` : 'a '}design task`,
    research: 'research',
    technical: 'a technical decision',
    writing: 'writing',
    review: 'a review',
    other: `${size ? `a ${size} ` : 'a '}task`,
  }
  const extra = [p.parts > 1 ? `in ${p.parts} parts` : '', p.risky ? 'costly to get wrong' : '', p.objective && p.kind !== 'bug' ? 'with something to run as the check' : ''].filter(Boolean)
  return `${name[p.kind]}${extra.length ? `, ${extra.join(', ')}` : ''}`
}
