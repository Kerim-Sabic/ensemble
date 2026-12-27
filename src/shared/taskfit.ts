// What kind of work a request is, read from its words alone, and the way of working that fits it.
//
// Auto (an ordinary message to the lead) and Max use this to say, ahead of the user's own words, what
// the request looks like and which check matches it, so a routine bug is not split across the team and
// a hard problem with a test is not settled by opinion. Pure and deterministic: the same words always
// give the same reading, no model is asked, and nothing of the request is rewritten. The reading is a
// suggestion the lead may overrule; when the words say too little, there is no reading at all.

import { isSmallTalk } from './auto'
import { filmBeside, filmTask, type FilmTask } from './film-direction'
import { acceptSteps, coupling, listedParts, requirements, surfaceOf, REQUESTED_STATE, type AcceptStep, type Surface } from './outcome-fit'
import { givenDesign, namesCode, seenFault, type VisualWork } from './verify-fit'

export type TaskKind = 'talk' | 'question' | 'resume' | 'analysis' | 'bug' | 'build' | 'design' | 'research' | 'technical' | 'writing' | 'review' | 'other'
export type TaskSize = 'small' | 'medium' | 'large'
/** The check that proves this kind of work: run its tests, look at it rendered, go to the primary source, have someone who did not do it challenge it. */
export type TaskCheck = 'none' | 'recalculate' | 'tests' | 'render' | 'sources' | 'challenge' | 'reread'

export interface TaskProfile {
  kind: TaskKind
  size: TaskSize
  /** How many parts the request itself lists that could be done side by side (1 when it is one thing). A clause that only states a requirement ("; the suite must stay green") is not a part. */
  parts: number
  /** The listed parts depend on each other (one uses another, they share data, or they are layers of one change): one piece of work, not parts to hand out. */
  coupled?: boolean
  /** It names something that can be run to tell right from wrong: a test, a build, an error, a benchmark. */
  objective: boolean
  /** The user explicitly reserved execution or testing. */
  skipRun?: boolean
  /** Plain implementation work without a presentation, research or automation request. */
  coding?: boolean
  /** The words ask for an answer (an explanation, a recommendation, how to do it) and name nothing to be done. */
  advice?: boolean
  /** The user ruled out changes: "no code changes", "do not edit anything", "plan only". */
  noEdit?: boolean
  /** What a question is about, when its words would otherwise have read as that kind of work ("How do I fix…" is about a bug). */
  about?: TaskKind
  /** Its own words say it is hard: intermittent, a race, performance, "still fails", root cause. */
  hard: boolean
  /** Getting it wrong is costly: production, money, sign-in, a migration, deleting, a release. */
  risky: boolean
  check: TaskCheck
  /** Work whose result is seen on a screen (shared/verify-fit.ts): a fault to fix where it shows, a given design to match, or a look to make. */
  visual?: VisualWork
  /** Something new that stands on its own and is opened in a browser (newPage). */
  fresh?: boolean
  /** More than one page: what they share is written once, so none is simply written straight down. */
  several?: boolean
  /** A second check the result needs where the main one misses part of it: the rendered screen for visual work whose main check is its tests, the tests for code named beside a screen. */
  also?: 'render' | 'tests'
  /** Film work, when the words ask for a film to be made or edited (shared/film-direction.ts): its proof is the export watched, not tests. Never set for software whose subject is video. */
  film?: FilmTask
  /** What the result has to be seen doing before it is called done, from the states the request names (shared/outcome-fit.ts). Only for substantial building and for failures. */
  accept?: AcceptStep[]
  /** How what is built gets used (a screen, a terminal, HTTP, other code), when `accept` asks for its main flow. */
  surface?: Surface
  /** The user asked for the work itself to stay offline: no web, no downloads, no outside service. */
  offline?: boolean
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
const TRACE = /(?:^\s*at\s+\S.*:\d+(?::\d+)?\)?\s*$)|Traceback \(most recent call last\)|\b[A-Z][A-Za-z]*(?:Error|Exception)\b:|panicked at|segmentation fault|\bE[A-Z]{3,}\b: /m
const HARD = /\b(hard|tricky|subtle|intermittent(?:ly)?|flaky|sometimes|race(?: condition)?|deadlock|concurren(?:t|cy)|performance|slow|optimi[sz]e|memory leak|algorithm|complex|difficult|root cause|nobody knows|no idea why|tried everything|still (?:fails|failing|broken|wrong|happens)|keeps (?:failing|happening|crashing)|again and again|can'?t figure)\b/gi
const RISKY = /\b(production|prod|live site|customers?|payments?|billing|invoice|money|security|auth(?:entication|orization)?|sign-?in|passwords?|credentials?|secrets?|migrat(?:e|ion)|data loss|delete|drop (?:the )?table|irreversible|release|deploy(?:ment)?|legal|compliance|medical|patients?|privacy|backup)\b/gi
const LARGE = /\b(entire|whole|all of|every|across the|end-to-end|end to end|from scratch|complete|full|overhaul|rewrite|multi-?step|several|many|platform|product|system)\b/gi
const SMALL = /\b(typo|rename|one[- ]line|tiny|small|quick(?:ly)?|just|only|minor|simple|trivial)\b/gi
const WHOLE_THING = /\b(app|application|website|site|dashboard|service|pipeline|platform|product|plugin|extension|game|library|sdk|cli|backend|frontend)\b/gi
const QUESTION = /^(?:what|why|how|which|who|when|where|is|are|was|were|can|could|does|do|did|should|would|will|explain|tell me|što|sta|šta|zašto|kako|koji|koja|koje|da li|je li)\b/i

// ───────────── an answer, or a change ─────────────
// Whether the words ask for something to be done ("Fix the header", "Could you fix the header?") or
// for an answer about it ("How do I fix the header?", "Which model should I use to fix it?"), and
// what the user ruled out ("No code changes", "Do not edit or run anything"). Read sentence by
// sentence, so the action in a mixed request ("Why does it fail? Fix it.") is never dropped.

/** Words a sentence may open with before it says anything. */
const LEAD_IN = String.raw`(?:(?:please|pls|plz|kindly|just|now|ok(?:ay)?|so|then|and|also|next|first|second|finally|instead|actually|simply|quickly|again|maybe|go ahead and|let['’]?s|hey|hi|hello|well|right|sure|yes|yeah|yep|great|thanks|cool|alright|never ?mind|molim(?: te| vas)?|h?ajde)[,:!]?\s+)*`
/** Verbs that ask for work when a sentence opens with one, or a polite request carries one. */
const ACT = String.raw`(?:fix|repair|resolve|debug|patch|solve|address|add|append|insert|include|make|build|create|generate|scaffold|implement|develop|write|draft|rewrite|reword|proofread|summari[sz]e|translate|update|upgrade|bump|change|modify|edit|adjust|tweak|set up|setup|set|switch|swap|replace|remove|delete|drop|rename|move|copy|merge|split|extract|refactor|restructure|reorgani[sz]e|simplify|clean up|clean|tidy up|tidy|polish|restyle|style|redesign|design|beautify|improve|enhance|optimi[sz]e|speed up|migrate|port|integrate|wire up|wire|hook up|hook|connect|extend|convert|install|configure|deploy|release|ship|publish|rerun|run|execute|test|verify|validate|check|review|audit|critique|inspect|look (?:at|into|over)|take a (?:quick )?look|have a (?:quick )?look|investigate|research|compare|find|search|analy[sz]e|calculate|compute|measure|benchmark|profile|document|format|lint|revert|undo|roll ?back|restore|enable|disable|turn (?:on|off)|show|hide|align|cent(?:er|re)|resize|increase|decrease|reduce|use|try|finish|complete|continue|start|begin|open|close|prepare|plan|outline|propose|sketch|mock up|prototype|choose|pick|select|do (?:it|this|that|the|so)|popravi(?:te)?|dodaj(?:te)?|napravi(?:te)?|izgradi(?:te)?|implementiraj(?:te)?|napi[sš]i(?:te)?|prevedi(?:te)?|sa[zž]mi(?:te)?|pregledaj(?:te)?|provjeri(?:te)?|istra[zž]i(?:te)?|u[sp]oredi(?:te)?|analiziraj(?:te)?|promijeni(?:te)?|obri[sš]i(?:te)?|ukloni(?:te)?|dizajniraj(?:te)?|pokreni(?:te)?)`
/** Verbs that ask for words about something, not for the thing: "explain", "tell me", "recommend". */
const ADVISE = String.raw`(?:explain(?:ing)?|tell(?:ing)? (?:me|us)|describ(?:e|ing)|clarify(?:ing)?|elaborat(?:e|ing)|recommend(?:ing)?|suggest(?:ing)?|advis(?:e|ing)|walk(?:ing)? (?:me|us) through|help(?:ing)? (?:me|us) (?:to )?(?:understand|decide|choose|pick|figure out|think|see|weigh|learn|know)|show(?:ing)? (?:me|us) how|teach(?:ing)? (?:me|us)|let(?:ting)? (?:me|us) know|giv(?:e|ing) (?:me|us) (?:a |an |your |some |the )?(?:(?:quick|short|brief|rough|honest|high-level) )?(?:advice|opinion|thoughts|take|recommendations?|suggestions?|ideas?|sense|overview|rundown|explanation|estimate|pros and cons|hints?|pointers?|tips?|feedback|options|breakdown|answer|plan|outline)|shar(?:e|ing) your|say (?:why|how|what|whether|if)|objasni(?:te)?|reci(?:te)? mi|opi[sš]i(?:te)?|preporu[cč]i(?:te)?|predlo[zž]i(?:te)?)`
const OPENS_ACT = new RegExp(`^${LEAD_IN}(${ACT})\\b(?!['’-])\\s*(\\S*)`, 'i')
const OPENS_ADVISE = new RegExp(`^${LEAD_IN}${ADVISE}\\b`, 'i')
const ADVISE_FIRST = new RegExp(`^${ADVISE}\\b`, 'i')
/** "Don't fix it": a sentence that opens by ruling something out asks for nothing. */
const OPENS_NOT = new RegExp(`^${LEAD_IN}(?:do not|don['’]?t|dont|never|no need to|needn['’]?t|nemoj(?:te)?)\\b(?!\\s+you\\b)`, 'i')
/** "Could you …", "I need you to …", "would you mind …": a request, whatever its question mark says. */
const POLITE = /\b(?:(?:can|could|would|will|won['’]?t|can['’]?t)\s+(?:you|u|ya|someone|somebody|anyone)(?:\s+(?:guys|all))?|(?:if|whether|chance|way)\s+you\s+(?:could|can|would)|(?:i|we)\s*(?:need|want|would like|['’]d like|expect|am asking|['’]m asking)\s+(?:you|u)\s+to|(?:do|would)\s+you\s+mind|mo[zž]e[sš]\s+li|mo[zž]ete\s+li)\s+(?:(?:please|pls|kindly|just|maybe|quickly|also|possibly|perhaps|go ahead and|try to|try and|be able to|then|now|first|mind)\s+)*(.*)$/i
/** "I need this fixed today", "this has to be fixed": said as a fact, meant as a request. */
const NEEDED = /\b(?:i|we)\s+(?:need|want)\s+(?:to get\s+)?(?:this|that|it|these|them|the [\w-]+(?: [\w-]+)?)\s+(?:fixed|done|working|resolved|sorted|implemented|changed|added|removed|updated|shipped|deployed|merged|built|finished)\b|\b(?:needs?|has|have|got) to be (?:fixed|done|resolved|sorted|implemented|changed|added|removed|updated|shipped|deployed|merged|built|finished)\b/i
/** How a question opens. "Can you …" and "Could you …" were taken as requests before this is asked. */
const ASKS = new RegExp(
  `^${LEAD_IN}(?:what|what['’]?s|whats|why|how|which|who|whom|whose|when|where|is|isn['’]?t|are|aren['’]?t|was|were|does|doesn['’]?t|do|did|didn['’]?t|should|shouldn['’]?t|would|could|can|will|may|might|shall|have|has|am|any|anyone|anybody|thoughts|ideas?|opinions?|tips|advice|suggestions?|feedback on|wondering|curious|not sure|i wonder|i['’]?m wondering|i['’]?m curious|i['’]?m not sure|i was wondering|(?:i|we) (?:just )?(?:want|need|['’]d like|would like) to (?:know|understand|ask)|do you (?:know|think)|što|sta|šta|zašto|zasto|kako|koji|koja|koje|da li|je li|jel|gdje|kada|treba li|mogu li|može li)\\b`,
  'i',
)
/** After "build", "test", "release": words that show it was a noun ("Build fails on CI"), not an instruction. */
const NOT_OBJECT = /^(?:is|are|was|were|has|have|had|does|did|doesn['’]?t|isn['’]?t|aren['’]?t|wasn['’]?t|won['’]?t|can['’]?t|fails?|failed|failing|breaks?|broke|broken|crash(?:es|ed|ing)?|keeps?|seems?|looks?|takes?|took|returns?|throws?|times?|passes|passed|hangs?|shows?|results?|feedback|errors?|not|should|would|could|will|might|may|must|time|status|logs?|output)$/i
/** A question about what went wrong: answering it is real work (a diagnosis), though still not a fix. */
const DIAGNOSIS = /\b(?:why|how come|what(?:['’]?s| is| was| are| were| could be| might be| would be)?\s+(?:causing|wrong|going on|happening|the (?:cause|reason|problem|issue|matter))|what (?:causes|caused|went wrong|broke|happened|could cause|might cause)|root cause|where (?:does|is|did|do) (?:this|that|it|the)|zašto|zasto|u [cč]emu je problem)\b|^(?:any\s+)?(?:idea|ideas|clue|thoughts)\b[^.!?]{0,20}\??$/i
/** A question about how to do it, or which way to choose: an answer, not a diagnosis. */
const HOW_TO = /\bhow (?:do|can|could|should|would|might|to)\b|\bshould (?:i|we)\b|\bwhich\b|\bwhat(?:['’]?s| is)? the best\b|\bis there a way\b|\bkako da\b/i
const JOINTS = /(\s*,\s*(?:and then|then|and also|and|but|so|plus|or)?\s*|\s+[—–-]\s+|\s*:\s+|\s+(?:and then|then|and also|but|plus|and)\s+)/i

// What the user ruled out. Only a rule about everything counts ("do not edit anything", "no code
// changes"): "do not change the public API" is a constraint on the work, not a ban on doing it.
const RULED_OUT = /(?:^|[,;:—–(]\s*|\b(?:and|but|so|then|also|plus|or|please|just|hey|ok|okay|now|first|again)\s+)(?:please\s+)?(?:do not|don['’]?t|dont|never|no need to|needn['’]?t|skip|nemoj(?:te)?)\s+|\b(?:without|not asking (?:you )?to|don['’]?t want you to|do not want you to)\s+/gi
const EDIT_VERB = /^(?:edit(?:ing)?|change|changing|modify(?:ing)?|touch(?:ing)?|alter(?:ing)?|rewrite|rewriting|write|writing|fix(?:ing)?|implement(?:ing)?|apply(?:ing)?|patch(?:ing)?|refactor(?:ing)?|code|coding|make|making|do|doing|mijenjaj(?:te)?|diraj(?:te)?)$/i
const RUN_VERB = /^(?:run(?:ning)?|rerun|execute|executing|test(?:ing)?|build(?:ing)?|compil(?:e|ing)|launch(?:ing)?|pokre[cć]i(?:te)?)$/i
/** Verbs that may stand in the same list ("do not install, edit or run anything") without being either. */
const LISTED_VERB = /^(?:use|using|install(?:ing)?|commit(?:ting)?|push(?:ing)?|deploy(?:ing)?|open(?:ing)?|delete|deleting|remove|removing|create|creating|update|updating|call(?:ing)?|send(?:ing)?|publish(?:ing)?|upload(?:ing)?|download(?:ing)?)$/i
const TAIL = String.raw`(?:\s*(?:yet|for now|right now|at all|though|please|yourself|just yet|at this point|here|either|whatsoever))*\s*$`
const ANY_EDIT = new RegExp(String.raw`^(?:anything|any ?thing|a thing|nothing|(?:any|the|my|our|this|your|a single|any of the|any of my)?\s*(?:code|files?|source(?: code)?|repo(?:sitory)?|codebase|project|lines?|(?:code |file )?changes?|edits?|modifications?|stuff|things?))?` + TAIL, 'i')
const ANY_RUN = new RegExp(String.raw`^(?:anything|any ?thing|a thing|nothing|(?:any|the|my|our|this|your|any of the)?\s*(?:code|commands?|scripts?|tests?|test suite|suite|checks?|builds?|program|things?|stuff)|it|this|that|them)?` + TAIL, 'i')
const PRONOUN = new RegExp(String.raw`^(?:it|this|that|them|these|those)` + TAIL, 'i')
/** "Don't fix it": the thing asked about. "Don't delete it" is about one object and rules out nothing else. */
const WHOLE_JOB = /^(?:fix(?:ing)?|implement(?:ing)?|apply(?:ing)?|do(?:ing)?|code|coding|patch(?:ing)?|change|changing|edit(?:ing)?|modify(?:ing)?|touch(?:ing)?)$/i
const NO_CHANGES = /(?:^|[^a-z])(?<!not )no (?:code |file |source |further |more )?(?:changes?|edits?|modifications?|implementation|coding)(?:\s+to (?:the |any |my |our )?(?:code|files?|repo(?:sitory)?|codebase|source|project|anything))?\s*(?:please|yet|for now|at all|needed|required|necessary)?\s*(?:[.!?,;:)—–-]|$)/i
const ANSWER_ONLY = new RegExp(
  String.raw`\b(?<!not )(?:just|only|simply|merely)\s+(?:(?:want|need|asking for|looking for|after|give me)\s+)?(?:a |an |the |your |some )?(?:advice|explanation|analysis|diagnosis|answer|plan|opinion|estimate|outline|recommendations?|suggestions?|overview|feedback|thoughts|question)(?:\s*(?:[.!?,;:)]|$)|\s+(?:for|of|on|about|first|please|here)\b)` +
    String.raw`|\b(?:advice|explanation|analysis|diagnosis|answer|plan|planning|feedback|discussion|opinion|estimate|outline|question|review)[- ]only\s*(?:[.!?,;:)]|$)` +
    String.raw`|\b(?<!not )(?:just|only)\s+(?:explain|tell me|describe|advise|recommend|suggest|answer|asking|curious|wondering|want(?:ed)? to (?:know|understand|ask)|need to (?:know|understand)|trying to understand)\b` +
    String.raw`|\bread[- ]only\b|\bhands off\b|\bsamo (?:objasni|reci|plan|pitanje|pitam)\b`,
  'i',
)

/** "No code yet", "plan the redesign only", "research only": the work stays on paper, with nothing built. */
const PAPER_ONLY = new RegExp(
  String.raw`(?:^|[^a-z])(?<!not )no (?:code|coding|implementation|building)\s*(?:yet|for now|at this stage|please|at all)?\s*(?:[.!?,;:)—–-]|$)` +
    String.raw`|(?:^|[.!?;:\n]\s*)(?:please\s+)?(?:just\s+|only\s+)?(?:plan|research|investigate|outline|scope|estimate|spec|specify|propose|sketch|map out)\b[^.!?;,\n]{0,90}?\bonly\s*(?:[.!?,;:)—–-]|$)` +
    String.raw`|\b(?:research|investigation|proposal|spec|scoping|design doc|planning)(?: and (?:plan|planning|proposal))?[- ]only\b`,
  'i',
)
/**
 * The work itself is to stay offline: "work offline", "no network calls", "without the internet".
 * "It should work offline" and "offline mode" ask for a feature; they limit nothing.
 */
const OFFLINE_LIMIT = /(?:^|[.!?,;:\n(]\s*)(?:please\s+)?(?:work|stay|do (?:it|this|everything|all of it)|keep (?:it|this|everything|the work))\s+(?:fully |completely |strictly |entirely )?(?:offline|local(?:ly)?)\b|\boffline only\b|\bno (?:network|internet|web)(?: (?:calls?|access|requests?|use|usage|lookups?))?\b|(?<!\b(?:works?|working|runs?|running|usable|available|used?|functions?) )\bwithout (?:the |any )?(?:internet|network|web)(?: access)?\b|\b(?:do not|don['’]?t|never) (?:go online|use the (?:internet|web|network)|browse(?: the web)?|search the web|download anything|call (?:any )?(?:external|outside) (?:services?|apis?))\b|\bbez interneta\b/i

interface Intent {
  /** Sentences that ask for an answer, and how many of them ask what went wrong. */
  advice: number
  diagnostic: number
  /** Sentences and clauses that ask for something to be done. */
  acts: number
  noEdit: boolean
  skipRun: boolean
  /** The words that decided it. */
  words: string[]
}

/** What a sentence rules out, when it rules out everything of a kind. */
function limitsOf(s: string, out: Intent): void {
  for (const m of s.matchAll(RULED_OUT)) {
    let rest = s.slice(m.index + m[0].length)
    const verbs: string[] = []
    for (;;) {
      const v = /^(?:(?:actually|yet|even|ever|just|try to|go and|go|simply|directly)\s+)*([a-zčćšžđ]+)\b/i.exec(rest)
      if (!v) break
      const w = v[1].toLowerCase()
      if (!EDIT_VERB.test(w) && !RUN_VERB.test(w) && !LISTED_VERB.test(w)) break
      verbs.push(w)
      rest = rest.slice(v[0].length)
      const joint = /^\s*(?:,\s*(?:or|and|nor)?|\s(?:or|and|nor)\s|\/)\s*/i.exec(rest)
      if (!joint) break
      rest = rest.slice(joint[0].length)
    }
    if (!verbs.length) continue
    const object = rest.split(/[.!?;,]|\s+(?:but|just|only|until|unless|and|so)\s+|\s[—–-]\s/)[0].trim()
    const edits = verbs.filter((w) => EDIT_VERB.test(w))
    // "Don't make it blue" and "don't do the tests yet" rule out one thing; "don't make any changes" rules out all.
    if (edits.length && (ANY_EDIT.test(object) ? !(object === '' && edits.every((w) => /^(?:make|making|do|doing|write|writing)$/.test(w))) : PRONOUN.test(object) && edits.every((w) => WHOLE_JOB.test(w)))) {
      out.noEdit = true
      out.words.push(`${m[0].trim().toLowerCase()} ${verbs.join(' or ')}`.replace(/^[,;:—–(]\s*/, ''))
    }
    if (verbs.some((w) => RUN_VERB.test(w)) && ANY_RUN.test(object)) out.skipRun = true
  }
  const none = NO_CHANGES.exec(s) || ANSWER_ONLY.exec(s) || PAPER_ONLY.exec(s)
  if (none) {
    out.noEdit = true
    out.words.push(none[0].trim().replace(/^[^a-z]+|[^a-z]+$/gi, '').toLowerCase())
  }
}

/** Reads a request's sentences: which ask for an answer, which ask for work, and what is ruled out. */
function intentOf(said: string): Intent {
  const out: Intent = { advice: 0, diagnostic: 0, acts: 0, noEdit: false, skipRun: false, words: [] }
  const asked = (s: string): void => {
    out.advice++
    if (DIAGNOSIS.test(s) && !HOW_TO.test(s)) out.diagnostic++
  }
  for (const line of said.split(/(?<=[.!?;])\s+|\n+/)) {
    const s = line.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, '').trim()
    if (!s) continue
    limitsOf(s, out)
    const clauses = s.split(JOINTS)
    const first = clauses[0]
    const polite = POLITE.exec(s)
    // "How can you tell …" is a question about how, not a request to tell.
    const request = polite && !/\b(?:how|why|what|where|when|which|who)\s*$/i.test(s.slice(0, polite.index)) ? polite[1] : null
    let head: 'act' | 'advise' | 'ask' | 'not' | 'context'
    const opens = OPENS_ACT.exec(first)
    if (request !== null) head = ADVISE_FIRST.test(request) ? 'advise' : 'act'
    else if (NEEDED.test(s)) head = 'act'
    else if (OPENS_NOT.test(first)) head = 'not'
    else if (OPENS_ADVISE.test(first)) head = 'advise'
    // "Fix?" and "Deploy now?" ask whether to; "Add a toggle to the settings page?" asks for it.
    else if (opens && !NOT_OBJECT.test(opens[2].replace(/[^\w'’]+$/, ''))) head = /\?\s*$/.test(s) && s.split(/\s+/).length <= 2 ? 'ask' : 'act'
    else if (ASKS.test(first) || /\?\s*$/.test(s)) head = 'ask'
    else head = 'context'
    if (head === 'act') {
      out.acts++
      continue
    }
    if (head === 'advise' || head === 'ask') {
      asked(s)
      if (!out.words.length || out.acts) out.words.push(first.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase().replace(/[?.!,]+$/, ''))
    }
    // "Explain how to add and remove items" goes on asking; "explain the failure and add a test" asks for a test.
    const goesOn = head === 'advise' && /\b(?:how|whether|when|where|what|which|if)\s+(?:to|i|we|you|one|it)\b/i.test(first)
    for (let i = 2; i < clauses.length; i += 2) {
      const clause = clauses[i].trim()
      const joint = clauses[i - 1]
      if (!clause || OPENS_NOT.test(clause)) continue
      if (OPENS_ADVISE.test(clause)) {
        if (head === 'context' || head === 'not') asked(clause)
        continue
      }
      const verb = OPENS_ACT.exec(clause)
      if (!verb || NOT_OBJECT.test(verb[2].replace(/[^\w'’]+$/, ''))) continue
      const pointed = /^(?:it|this|that|them|these|those)\b/i.test(verb[2]) || /^(?:please|pls|just|go ahead and|then|now)\b/i.test(clause)
      const strong = /[,;:—–-]|then|but|also/i.test(joint) && !/\b(?:or|nor)\b/i.test(joint)
      if (pointed || (head === 'ask' ? /then/i.test(joint) : head === 'advise' ? strong || !goesOn : strong)) out.acts++
    }
  }
  return out
}

// ───────────── how it should look ─────────────
// Work whose result is judged by eye: "make the startup screen look good", "polish the header".
// The check that proves it is the rendered screen, whatever verb the request used.
const POLISH = /(?<!\b(?:to|into|in|from)\s)\bpolish(?:ed|ing)?\b(?!\s+(?:and|or|language|translation|version|speakers?|text)\b)|\b(?:restyl(?:e|ing)|beautify|prettify|spruce up|freshen up|moderni[sz]e the (?:look|ui|design|layout)|visual(?:ly)? (?:polish|appeal|hierarchy|refresh|overhaul)|facelift)\b/i
const LOOK_GOOD = /\b(?:make|making|get|want|need|needs|should|must|has to|have to)\b([^.!?\n]{0,60}?)\b(?:look|looks|feel|feels)\s+(?:(?:much|a lot|a bit|way|really|more|less|so|as|very)\s+)*(?:good|great|better|nice|nicer|amazing|awesome|beautiful|clean|cleaner|modern|polished|professional|premium|world[- ]class|stunning|sleek|pretty|prettier|right|perfect|consistent|finished|native|fresh|sharp|crisp|elegant|minimal|delightful|impressive|slick)\b/i
const LOOKS_OFF = /\b(?:look|looks|looking|feel|feels)\s+(?:(?:a bit|a little|kind of|kinda|really|very|so|too|pretty|quite|still)\s+)*(?:off|ugly|bad|dated|outdated|cheap|cluttered|cramped|unfinished|amateur(?:ish)?|wrong|weird|awful|terrible|boring|generic|messy|busy|squished|stretched|blurry|pixelated|misaligned|inconsistent)\b|\b(?:misaligned|overlap(?:s|ping)?|cut off|clipped|squished|blurry|pixelated|off[- ]cent(?:er|re))\b/i
/** Things that are read, not looked at: "make the code look cleaner" is not about a screen. */
const NOT_SEEN = /\b(?:code|function|class|module|api|query|sql|tests?|logs?|output|data|json|commit|diff|types?|naming|names?|numbers?|results?)\b/i
/** The words that say a request is about how something looks. */
function looksOf(said: string): string[] {
  const out: string[] = []
  const polish = POLISH.exec(said)
  if (polish) out.push(polish[0].toLowerCase())
  const good = LOOK_GOOD.exec(said)
  if (good && !NOT_SEEN.test(good[1])) out.push(good[0].slice(good[0].search(/\b(?:look|looks|feel|feels)\s/i)).toLowerCase())
  const off = LOOKS_OFF.exec(said)
  if (off && !NOT_SEEN.test(said.slice(Math.max(0, off.index - 40), off.index))) out.push(off[0].toLowerCase())
  return [...new Set(out)]
}
/** A change to one named property of something that exists ("change the logo colour to blue"), as against designing it. */
const TWEAK = new RegExp(`^${LEAD_IN}(?:(?:can|could|would|will) you\\s+(?:please\\s+)?)?(?:change|set|update|tweak|adjust|swap|replace|move|align|cent(?:er|re)|resize|increase|decrease|reduce|enlarge|shrink|bump|hide|show|remove|rename|recolou?r|nudge|tighten|loosen|use)\\b`, 'i')
const ASKS_FOR = /\b(?:make|build|create|write|design|need|want|would like|set up|put together|give me|napravi\w*|izradi\w*|treba\w*|erstell\w*|bau\w*|mach\w*|brauch\w*)\b/i
const A_PAGE = /\b(?:an?|one|another|new|simple|small|little|single|eine[nr]?|jedn[ua]|novu?)\s+(?:(?!the\b|our\b|existing\b)[\p{L}\p{N}-]+[,\s]+){0,4}?(?:web ?sites?|web ?pages?|home ?pages?|landing ?pages?|one-?pagers?|html[ -](?:file|page)s?|web ?tools?|stranic\p{L}*|web ?seiten?)(?![\p{L}-])/iu
/** Work inside a program that is there already, or on a server. */
const IN_A_PROGRAM = /\b(?:react|vue|svelte|angular|next\.?js|component|endpoint|api|backend|server|database|repo(?:sitory)?|codebase|refactor|migrat\w+|add (?:an?|the|another)\b[^.\n]{0,30}\bpage|(?:our|the|this|my) (?:existing|current|old) (?:web ?)?(?:site|page))\b/i
/** Something new that people open in a browser and that stands on its own: a site of a few pages, a tool in one file. */
export const newPage = (text: string): boolean => ASKS_FOR.test(text) && A_PAGE.test(text) && !IN_A_PROGRAM.test(text)
const SEVERAL = /\b(?:two|three|four|five|six|seven|eight|nine|ten|twelve|[2-9]|1\d|several|some|a few|multiple|many|zwei|drei|vier|fünf|sechs|mehrere\w*|dvije|tri|četiri|pet|nekoliko)\s+(?:[\p{L}-]+\s+){0,2}?(?:(?:web|sub|html)[ -]?)?(?:pages|seiten|stranic\p{L}*)(?!\p{L})|\bmulti-?page\b/iu
/** A site of more than one page. */
export const severalPages = (text: string): boolean => SEVERAL.test(text)
/** What is costly in such a page too. "As few payments as possible" is a sum for friends, "pay by card" is not. */
const COSTLY_PAGE = /\b(?:pay(?:ments?)? (?:by|with|online)|card|checkout|stripe|paypal|billing|invoices?|production|live site|security|auth(?:entication|orization)?|sign-?in|log-?in|passwords?|credentials?|secrets?|migrat\w+|data loss|irreversible|deploy(?:ment)?|legal|compliance|medical|medicine|patients?|privacy)\b/i
export const harmless = (text: string): boolean => newPage(text) && !COSTLY_PAGE.test(text)
const MAKES_NEW = /\b(?:design|redesign|create|build|mock-?ups?|wireframes?|landing page|from scratch|new|concepts?|directions?|brand(?:ing)?|identity|illustrations?)\b/i
/** Words that ask for a look to be made, as against a fault to be fixed in one that exists. */
const MAKES_LOOK = /\b(?:design|redesign|mock-?ups?|wireframes?|landing page|from scratch|concepts?|directions?|brand(?:ing)?|identity|illustrations?|restyl(?:e|ing)|polish(?:ed)?|beautify|look (?:good|great|better|nicer|premium|modern))\b/i

// ───────────── a failure reported, or a failure to handle ─────────────
// "Make a signup form that shows an error when the server rejects it" asks for a state to be built.
// "The Pay button does nothing on iPhone" reports one that went wrong, with none of the usual words.

/** Verbs that ask for something to be made, as against something broken to be repaired. */
const MAKING = /^(?:build|create|make|implement|add|develop|design|write|generate|scaffold|set up|setup|prototype|extend|integrate|refactor|restructure|rewrite|migrate|port|rename|napravi(?:te)?|dodaj(?:te)?|implementiraj(?:te)?|izgradi(?:te)?|napi[sš]i(?:te)?|dizajniraj(?:te)?)$/i
/** Whether the request opens by asking for something to be made. */
function opensMaking(said: string): boolean {
  const first = said.split(/(?<=[.!?;])\s+|\n+/, 1)[0] || ''
  const polite = POLITE.exec(first)
  const opens = OPENS_ACT.exec(polite?.[1] ? polite[1] : first)
  return !!opens && MAKING.test(opens[1]) && !(/^(?:build|design|make|port)$/i.test(opens[1]) && NOT_OBJECT.test(opens[2].replace(/[^\w'’]+$/, '')))
}
/** Something on a screen that fails without an error: it does nothing, will not open, loses what was typed. */
const FAILS_QUIETLY = /\b(?:does nothing|nothing happens|(?:doesn['’]?t|does not|won['’]?t|will not|can['’]?t|cannot)\s+(?:open|load|respond|save|submit|start|launch|close|play|scroll|sync|appear|show up|render|connect|go through|persist)\b(?!\s+(?:until|till|before|unless)\b)|(?:isn['’]?t|is not|aren['’]?t|are not|not)\s+(?:opening|loading|responding|saving|submitting|starting|closing|playing|scrolling|syncing|updating|appearing|showing up|rendering|connecting|sending|registering|persisting)|(?<!\b(?:he|she|i|we|they|you|who)\s)(?:is|are|was|were|gets?|got|goes|went)\s+(?:stuck (?:on|at) (?:the |a )?(?:loading|splash|login|spinner|white|blank|black|\d)|unresponsive|frozen|blank)|loses?\s+(?:my|the|its|all|every|your|our|their|focus|data|state)|disappear(?:s|ed|ing)?|blank (?:page|screen)|white screen|unresponsive|duplicate (?:entries|orders|rows|records|messages|emails|charges|payments|requests|submissions)|(?:sends?|sent|charges?|charged|creates?|created|saves?|saved|posts?|posted|submits?|submitted|fires?|fired|runs?|ran) twice|keeps? (?:spinning|loading|reloading|logging me out|resetting|closing))\b/gi
/** "Shows the wrong total": a wrong value, proved by its tests, not judged by eye. */
const WRONG_VALUE = /^(?:shows?|displays?|renders?) (?:the |a |an )?wrong\s+(?:total|amount|price|sum|count|number|value|date|time|name|balance|result|data|status|currency|quantity|tax|discount|percentage|score|unit)s?\b/i
/** "Settings looks broken": a fault that is seen, whatever it is said of. */
const LOOKS_BROKEN = /\b(?:looks?|looking|renders?|displays?)\s+(?:(?:a bit|a little|kind of|kinda|really|very|so|totally|completely|still|all)\s+)*(?:broken|garbled|messed up|glitchy)\b/i

/** Something whole being made: "build a habit tracker", "create a booking app", "make me a quiz". */
const MAKES_WHOLE = /\b(?:build|create|develop|make|write|scaffold|set up|napravi|izgradi)\s+(?:(?:me|us)\s+)?(?:an?|another|(?:our|my) own|a new|the new)\s+(?:[\w-]+\s+){0,4}?(?:web ?apps?|apps?|applications?|websites?|sites?|dashboards?|services?|pipelines?|platforms?|products?|plugins?|extensions?|games?|librar(?:y|ies)|sdks?|clis?|backends?|frontends?|trackers?|planners?|calculators?|chat ?bots?|blogs?|portfolios?|marketplaces?|crms?|cms|portals?|clones?|mvps?|prototypes?|quiz(?:zes)?|schedulers?|converters?|generators?|simulators?|shops?|online stores?|tools?|apis?|servers?)(?=\s*(?:$|[.,:;!?\n)])|\s+(?:for|that|which|with|to|in|on|where|so|and|who|using|like|called|named)\b)/im

/** One instruction that names one thing, then a colon and its parts: "Add X: a, also b; plus c". Not "fix these: …" or "build two modules: …". */
const ITEMISED = /^(?![^:\n]*\b(?:these|those|following|several|some|a few|both|two|three|four|five|six|\d+)\b)[^:\n.!?]{6,120}:\s+\S/i

/** The parts a request lists itself: bullets or numbered lines, steps numbered inside a line, or things joined with "also". */
function partsOf(text: string): number {
  const bullets = text.split('\n').filter((l) => /^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/.test(l)).length
  if (bullets >= 2) return Math.min(bullets, 9)
  // "1) the endpoint 2) the client that uses it 3) the progress bar": counted when they start at 1.
  const steps: string[] = text.slice(0, 20_000).match(/(?:^|\s)\d{1,2}[.)]\s+(?=\S)/g) || []
  if (steps.length >= 2 && /^\s*1[.)]/.test(steps[0] ?? '')) return Math.min(steps.length, 9)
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
  // "Make a signup form that shows an error when the server rejects it": a failure to handle, in something
  // to be built. Only a failure that happened makes it a bug.
  if (!trace && opensMaking(said)) hits.bug = count(said.replace(REQUESTED_STATE, ' '), WORDS.bug)
  // "The Pay button does nothing on iPhone": a failure reported with none of the usual words.
  else for (const w of count(said, FAILS_QUIETLY)) if (!hits.bug.includes(w)) hits.bug.push(w)
  // A film to make or edit is not software, whatever verb asks for it; software whose subject is video is.
  // With software work beside it, the request stays software here: the film's own direction is sent with the message.
  const film = (filmBeside(said.slice(0, 6000), false) ? null : filmTask(said.slice(0, 6000), false)) ?? undefined
  const objectiveWords = count(said, OBJECTIVE)
  const hardWords = count(said, HARD)
  const riskyWords = count(said, RISKY)

  // "Make the startup screen look good", "polish the header": judged by eye, so it is design work whatever verb asks for it.
  const looks = looksOf(said)
  // "The close button is invisible in dark mode": a fault seen on screen is judged there too.
  let fault = seenFault(said)
  // "Shows the wrong total" is a wrong value: its tests prove it, not the eye.
  if (fault && WRONG_VALUE.test(said.slice(Math.max(0, said.toLowerCase().indexOf(fault))))) fault = null
  // "Settings looks broken" is seen, whatever it is said of.
  const broken = fault ? null : LOOKS_BROKEN.exec(said)
  if (broken && !NOT_SEEN.test(said.slice(Math.max(0, broken.index - 40), broken.index))) fault = broken[0].toLowerCase()
  if (fault && !looks.includes(fault)) looks.push(fault)
  for (const w of looks) if (!hits.design.includes(w)) hits.design.push(w)
  // "Design the schema" is a technical decision, not a visual design.
  if (hits.technical.length) hits.design = hits.design.filter((w) => w !== 'design' && w !== 'redesign')
  // "Implement the layout engine", "refactor the theme code": a verb of code makes it building, whatever it is about.
  if (hits.build.some((w) => /^(?:implement|refactor|migrate|port|integrate|wire up|hook up|implementiraj)/.test(w))) hits.design = []
  // "Write tests", "write a script": building, not prose.
  // One character before the extension suffices. Scanning every suffix of a
  // pasted unbroken string here would block the desktop main thread.
  const codeish = /\b(code|function|class|component|endpoint|api|script|tests?|module|package|repo(?:sitory)?|branch|commit|pr|pull request|bug|typescript|javascript|python|rust|sql|css|html)\b/i.test(said) || /[\w-]\.(?:ts|tsx|js|jsx|py|rs|go|java|cs|cpp|c|h|rb|php|sql|css|html|json|ya?ml|toml|md)\b/.test(said)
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
  const listed = partsOf(said)
  const opening = said.split(/[:\n]/, 1)[0]
  if (!trace && /^(?:(?:please|can you|could you)\s+)*(?:build|create|implement|develop|napravi|izgradi)\b/i.test(opening)
    && count(opening, WHOLE_THING).length && listed > 1) kind = 'build'
  // "Fix the typo": a small change, not a failure to track down.
  if (kind === 'bug' && !trace && hits.bug.every((w) => /^fix/.test(w)) && /\b(typo|spelling|wording|rename|label|caption|comment)\b/i.test(said)) kind = 'other'
  // A review that names nothing to make stays a review even when it mentions a bug or a design.
  if (hits.review.length && /^(?:(?:please|can you|could you|would you)\s+)*(?:review|audit|critique|look over|pregledaj)\b/i.test(said)) kind = 'review'
  // A question with no work in it is a question: "why does the build fail?" is still a bug to look into.
  const asks = QUESTION.test(said) || /\?\s*$/.test(said)
  // An answer, or a change: "How do I fix this?" and "Which model should I use to fix it?" ask for an answer.
  // A request in the same message ("…? Fix it.") wins, so the action in a mixed request is kept.
  const intent = intentOf(said)
  const answerOnly = intent.advice > 0 && intent.acts === 0
  let about: TaskKind | undefined
  if (kind === 'other') kind = (asks || answerOnly) && !intent.acts ? 'question' : 'other'
  else if (kind === 'bug' || kind === 'build' || kind === 'design' || kind === 'writing' || kind === 'review') {
    // Asking what went wrong is a diagnosis: still work to do, and still not a fix. With a trace pasted, the failure is the subject.
    const diagnosis = kind === 'bug' && !intent.noEdit && (trace || intent.diagnostic === intent.advice)
    // Changes ruled out altogether leave nothing to implement, whatever verb the request used.
    if ((answerOnly && !diagnosis) || (intent.noEdit && (kind === 'bug' || kind === 'build'))) {
      about = kind
      kind = 'question'
    }
  }
  const advice = answerOnly || about !== undefined
  if (kind === 'question') {
    /* settled above */
  } else if (asks && kind !== 'bug' && kind !== 'research' && kind !== 'technical' && words <= 30 && !/\b(please|can you|could you|make|build|create|add|fix|write|design|implement)\b/i.test(said.replace(QUESTION, ''))) kind = kind === 'design' || kind === 'build' || kind === 'writing' || kind === 'review' ? 'question' : kind

  // A site for a choir, a calculator in one file: it is looked at, whatever words asked for it.
  const fresh = (kind === 'other' || kind === 'build' || kind === 'writing') && newPage(said)
  if (fresh && kind !== 'build') kind = 'design'
  // What the result is judged by on screen. A given design is matched, a fault is fixed where it shows, anything else is a look to make.
  const given = kind === 'bug' || kind === 'build' || kind === 'design' ? givenDesign(said) : null
  // A film is watched, not rendered as a screen: its direction comes from film-direction.ts.
  const filmed = film !== undefined && film !== 'review' && (kind === 'bug' || kind === 'build' || kind === 'design')
  const visual: VisualWork | undefined = filmed || (kind !== 'bug' && kind !== 'build' && kind !== 'design') ? undefined
    : given ? 'match' : fault ? 'fault' : kind === 'design' || looks.length || fresh ? 'make' : undefined

  // What the request lists. A clause that states a requirement ("; the suite must stay green") is not a part,
  // and parts that use each other, share their subject or are layers of one change are one piece of work.
  const pieces = listed > 1 ? listedParts(said) : []
  const parts = Math.max(1, listed - requirements(pieces))
  // A film's cutdowns, captions and sound all come from the one cut: listed deliverables are never separate work.
  const joined = parts > 1 && filmed ? 'uses' : parts > 1 && (kind === 'bug' || kind === 'build' || kind === 'other') ? coupling(pieces) : null
  const paper = kind === 'other' && /\b(?:docs?|documentation|changelog|guide|readme|articles?|posts?|notes|copy|translat\w+|write-?up)\b/i.test(said)
  // "Set up CI: lint, also unit tests, also a build step": one named thing and, after the colon, what it consists of.
  const itemised = parts > 1 && (kind === 'build' || kind === 'other') && ITEMISED.test(said) && !/\n\s*(?:[-*•]|\d{1,2}[.)])\s/.test(said)
  const tied = joined === 'layers' && paper ? null : joined ?? (itemised && !paper ? 'itemised' : null)
  const largeWords = count(said, LARGE)
  const smallWords = count(said, SMALL)
  const whole = count(said, WHOLE_THING)
  // Something whole is being made ("build a habit tracker"), whether or not it is called an app.
  const made = kind === 'build' ? MAKES_WHOLE.exec(said) : null
  const product = !!made
  // "A small tool", "a simple quiz" are modest by their own words; "on a small screen" says nothing of the size of the work.
  const modest = !!made && /\b(?:tiny|small|quick|minor|simple|trivial|little|basic|minimal)\b/i.test(made[0])
  let size: TaskSize = 'medium'
  if ((parts >= 3 && !tied) || words > 160 || largeWords.length >= 2 || (largeWords.length >= 1 && whole.length >= 1) || (product && !modest) || (kind === 'build' && whole.length >= 1 && /\b(build|create|make|develop|napravi|izgradi)\b/i.test(said))) size = 'large'
  else if ((words <= 28 && listed <= 1 && !largeWords.length && (kind !== 'build' || !whole.length)) || (smallWords.length >= 1 && words <= 60 && listed <= 1)) size = 'small'
  if (kind === 'question') size = words > 60 ? 'medium' : 'small'
  // A design or a piece of research is small only when its own words say so: a short request for a landing page is not a small job.
  // Two things do say so without the word: a change to one named property of something that exists
  // ("change the logo colour to blue"), and a short question that asks for an answer, not a study.
  else if ((kind === 'design' || kind === 'research') && size === 'small' && !smallWords.length
    && !(kind === 'design' && TWEAK.test(said) && !MAKES_NEW.test(said) && !looks.length) && !(kind === 'research' && answerOnly)) size = 'medium'
  // A fault in something that exists ("the save button is misaligned on narrow windows") is a fix, not a new design.
  if (visual === 'fault' && kind === 'design' && !largeWords.length && !MAKES_LOOK.test(said)) size = 'small'

  // A named test can be a deliverable without permission to run it.
  // "Skip the tests" rules running out; "don't skip the tests" asks for it.
  const skipRun = intent.skipRun || /(?<!\b(?:not|never|don['’]?t|dont|cannot|can['’]?t|shouldn['’]?t|mustn['’]?t)\s)\bskip (?:the |any |all )?(?:tests?|test suite|test run|checks)\b/i.test(said) || /(?:^|[.!?,:\n]\s*)(?:please\s+)?(?:do not|don['’]t|never)\s+(?:use (?:any )?external (?:services|tools)\s+(?:or|and)\s+)?(?:run|execute)\s+(?:(?:any|the|this|your)\s+)?(?:code|commands?|scripts?|tests?|test suite|anything)\b/i.test(said)
  const objective = trace || objectiveWords.length > 0
  const hard = hardWords.length > 0
  const risky = riskyWords.length > 0 && !harmless(said)
  const check: TaskCheck =
    kind === 'analysis' ? 'recalculate' : kind === 'question' ? 'none' : filmed ? 'render' :
    // A fault or a change that is seen, with no test named: the proof is the rendered screen.
    (kind === 'bug' || kind === 'build') && (looks.length || visual === 'match') && !objective ? 'render' :
    kind === 'bug' || kind === 'build' ? 'tests' : kind === 'design' ? 'render' : kind === 'research' ? 'sources' : kind === 'technical' || kind === 'review' ? 'challenge' : kind === 'writing' ? 'reread' : objective ? 'tests' : 'none'
  // Both checks where one misses part of it: a visual fault whose tests pass is not fixed until the screen shows it,
  // and a screen drawn by named code is not done until that code still builds and passes its tests.
  const also = visual && check === 'tests' ? 'render' : visual && check === 'render' && namesCode(said) ? 'tests' : undefined
  const signals = [...new Set([
    ...(kind in hits ? hits[kind as keyof typeof WORDS] : []).slice(0, 4),
    ...(given ? [given] : []),
    ...(trace ? ['an error trace'] : []),
    ...objectiveWords.slice(0, 2),
    ...hardWords.slice(0, 2),
    ...riskyWords.slice(0, 2),
    ...(parts > 1 ? [`${parts} parts`] : []),
    ...(tied ? [tied === 'uses' ? 'one part uses another' : tied === 'shares' ? 'parts share a subject' : tied === 'layers' ? 'layers of one change' : 'parts of one named thing'] : []),
    ...(advice || intent.noEdit ? intent.words.slice(0, 2) : []),
  ])]
  // What the result must be seen doing, for substantial building and for failures. A visual fault or a
  // design to match already says where to look; a film has its own direction.
  const steps = !filmed && visual !== 'fault' && visual !== 'match' && ((kind === 'bug' && !advice) || ((kind === 'build' || kind === 'design') && size !== 'small'))
    ? acceptSteps(said, { product }).filter((step) => !(step === 'mobile' && check === 'render')) : []
  const offline = OFFLINE_LIMIT.test(said)
  // Deliberately conservative. A coding verb may have masked a design request above.
  const coding = (kind === 'bug' || kind === 'build') && !film && (codeish || trace) &&
    !count(said, WORDS.design).length && !hits.research.length &&
    !/\b(?:visual|render|images?|pictures?|screens?|screenshots?|website|web ?app|front[ -]?end|videos?|media|audio|photos?|charts?|graphs?|forms?|mockups?|css|html|jsx|tsx|benchmark report|research|goal|loop|schedule|monitor|overnight|until|interactive|plots?|diagrams?|presentations?|3d|webgl|canvas|landing page)\b/i.test(said) &&
    !/\.(?:tsx|jsx|html|css|svg|png|jpe?g|webp)\b/i.test(said)
  return {
    kind, size, parts, objective, hard, risky, check, signals,
    ...(skipRun ? { skipRun } : {}), ...(coding ? { coding } : {}), ...(visual ? { visual } : {}), ...(newPage(said) && visual === 'make' ? { fresh: true, ...(severalPages(said) ? { several: true } : {}) } : {}), ...(also ? { also } : {}), ...(advice ? { advice } : {}), ...(intent.noEdit ? { noEdit: true } : {}), ...(about ? { about } : {}),
    ...(tied ? { coupled: true } : {}), ...(filmed ? { film } : {}), ...(steps.length ? { accept: steps, ...(steps.includes('flow') ? { surface: surfaceOf(said) } : {}) } : {}), ...(offline ? { offline } : {}),
  }
}

/**
 * The way of working that fits a reading. `hands`: there is someone to hand work to (a teammate, or
 * an agent that can be started). `max`: the user chose Max, so independent first attempts are allowed.
 *
 * A second pair of eyes costs a brief, a start from nothing, a report and the fixes after it, so Auto
 * asks for one only where a mistake is costly or the problem is hard. Size alone is no reason: the
 * recorded trials of docs/research/orchestration-8 gave no ground for more than that. Max pays for it
 * on anything sizeable.
 */
export function taskRoute(p: TaskProfile, o: { hands: boolean; max?: boolean }): TaskRoute {
  const eyes = (sizeable: boolean): TaskRoute => (o.hands && (p.risky || p.hard || (!!o.max && sizeable)) ? 'solo-review' : 'solo')
  if (p.kind === 'talk' || p.kind === 'question') return 'answer'
  if (p.kind === 'resume') return 'solo'
  if (p.kind === 'analysis') return eyes(p.size === 'large')
  const makes = p.kind === 'bug' || p.kind === 'build' || p.kind === 'technical'
  // Max: a hard or large problem that a run can judge gets independent first attempts, chosen by that run.
  // Not where only an answer was asked for, or changes were ruled out: there is nothing for attempts to make.
  if (o.max && makes && !p.skipRun && !p.advice && !p.noEdit && p.objective && (p.hard || p.size === 'large')) return 'attempts'
  // A question about what went wrong is a diagnosis: one head, and no reviewer for a fix nobody asked for.
  if (p.kind === 'bug' && p.advice) return 'solo'
  if (p.kind === 'other' || p.kind === 'writing' || p.kind === 'review') return p.size === 'small' ? 'answer' : p.size === 'large' && p.parts >= 3 && !p.coupled && o.hands ? 'split' : p.risky && o.hands ? 'solo-review' : 'solo'
  if (p.kind === 'bug') {
    // A routine bug is one chain of steps: finding it, fixing it and proving it belong in one head.
    if (p.parts >= 3 && p.size === 'large' && !p.coupled && o.hands) return 'split'
    return eyes(false)
  }
  // Research: a question stays in one head, checked against a second source; only a large one, or one in several parts, is split by angle.
  if (p.kind === 'research') return !o.hands || p.size === 'small' ? 'solo' : p.size === 'large' || p.parts >= 2 ? 'split' : eyes(true)
  if (p.kind === 'design' || p.kind === 'technical') return p.size === 'small' && !p.risky ? 'solo' : eyes(true)
  // Building: split only what the request itself lists as separate; size alone is no reason, and parts that depend on each other stay in one head.
  if (p.size === 'large' && p.parts >= 2 && !p.coupled && o.hands) return 'split'
  return eyes(p.size === 'large')
}

/** In plain words, for the note: "a routine bug", "a large build in 4 parts". */
export function taskWords(p: TaskProfile): string {
  const size = p.size === 'small' ? 'small' : p.size === 'large' ? 'large' : ''
  // One fault seen on screen; a large list that includes one is still named by its parts.
  const seenFault = p.visual === 'fault' && p.size !== 'large'
  // A film to make or edit is named as what it is, so nobody reads "a piece of building" into it.
  if (p.film) {
    const extra = [p.parts > 1 ? `in ${p.parts} parts` : '', p.risky ? 'costly to get wrong' : ''].filter(Boolean)
    return `${p.film === 'make' ? `${size ? `a ${size} ` : 'a '}film to make` : 'an edit of a film that exists'}${extra.length ? `, ${extra.join(', ')}` : ''}`
  }
  const name: Record<TaskKind, string> = {
    talk: 'a short reply',
    analysis: 'data analysis',
    resume: 'a request to resume work',
    question: 'a question',
    bug: p.advice ? 'a question about a failure (a diagnosis is asked for, not a fix)' : `${p.hard ? 'a hard' : seenFault ? 'a' : 'a routine'} ${seenFault ? 'visual bug' : 'bug'}`,
    build: `${size ? `a ${size} ` : 'a '}piece of building`,
    design: seenFault ? 'a visual fault in something that exists' : `${size ? `a ${size} ` : 'a '}design task`,
    research: 'research',
    technical: 'a technical decision',
    writing: 'writing',
    review: 'a review',
    other: `${size ? `a ${size} ` : 'a '}task`,
  }
  const extra = [p.parts > 1 && !seenFault ? `in ${p.parts} parts${p.coupled ? ' that depend on each other' : ''}` : '', p.visual === 'match' ? 'to a given design' : '', p.risky ? 'costly to get wrong' : '', p.noEdit ? 'with nothing to be edited' : '', p.objective && p.kind !== 'bug' ? 'with something to run as the check' : ''].filter(Boolean)
  return `${name[p.kind]}${extra.length ? `, ${extra.join(', ')}` : ''}`
}
