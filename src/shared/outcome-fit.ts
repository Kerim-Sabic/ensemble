// What a result has to be seen doing before it is called done, and whether the parts a request
// lists can be built apart. Read from the request's words alone, like taskfit.ts and verify-fit.ts:
// pure, deterministic, and silent about anything the request did not name.
//
// A build that compiles is not an app that works. The proof is the thing used the way its user
// will use it: the main flow from a fresh start, the state that must still be there after a reload,
// the failure it has to recover from, the input it must refuse, the phone it must work on. Only
// the states the request names are returned, so simple work gains nothing.
//
// And parts that call each other, share the same data or are layers of one change are one piece of
// work however they are listed: handed out separately they cost more to put together than they save.

/** A state the result must be seen in. */
export type AcceptStep =
  /** The main flow, done for real from a fresh start. */
  | 'flow'
  /** What was entered is still there after a reload, a restart or a new session. */
  | 'persist'
  /** The failure the request names is forced, and the thing recovers with nothing lost or doubled. */
  | 'recover'
  /** The input it must refuse is tried, and what the user then sees is right. */
  | 'refuse'
  /** The same on a phone: narrow, with touch. */
  | 'mobile'
  /** The interaction itself is done (a click, a drag, a key), not only the code behind it called. */
  | 'interact'

/** How what is built gets used. */
export type Surface = 'screen' | 'cli' | 'api' | 'library'

const PERSIST = /\b(?:persist(?:s|ed|ence|ent|ing)?|auto-?sav\w+|sav(?:e|es|ed|ing) (?:to|in|into|across|between|automatically|locally|on (?:the )?(?:server|device|disk))|surviv(?:e|es|ing) (?:a |an |the )?(?:[\w-]+ )?(?:refresh|reload|restart|reboot|relaunch|crash|page load)|after (?:a |an |the |i |you |we )?(?:refresh|reload|restart|reopen|re-open|reboot|relaunch)\w*|(?:when|if|once|after|every time) (?:i|you|they|we|the user|users|someone) (?:refresh|reload|restart|reopen|re-open|come back|return|close and reopen)\w*|remember(?:s|ed|ing)? (?:me|my|the|their|your|which|what|where|who|last|that)|still (?:there|here|saved)|local ?storage|indexeddb|across (?:sessions|devices|tabs|reloads|restarts|browsers)|between (?:sessions|visits|launches)|keeps? (?:my|the|their|your|its) (?:data|state|progress|place|draft|settings|session)|loses? (?:my|the|their|its|all|your)|forgets? (?:my|the|their|its|your|what|which|who|where)|after (?:i |you |we |they )?(?:log|sign)(?:ging|ged|s)? (?:out|in|back in)|(?:is|are|was|were|gets?|got) (?:gone|lost|reset|wiped|cleared))\b/i
const RECOVER = /\b(?:recover(?:s|ed|y|ing)?|restor(?:e|es|ed|ing)|resum(?:e|es|ed|ing)|reconnect(?:s|ed|ing)?|retr(?:y|ies|ied|ying)|roll ?backs?|offline[- ](?:mode|support|first|use|usage|cache|queue|sync|access)|(?:works?|working|runs?|usable|available|function\w*) without (?:a |an |the |any )?(?:connection|network|internet|signal|wi-?fi)|without (?:a |an |any )?(?:connection|signal)|(?:works|working|available|usable|goes|going|while|when|runs) offline|(?:should|must|can|could|to|will|would|needs? to|has to|have to|still) (?:work|run|function|load) offline|(?:network|connection|wi-?fi|internet|server|back-?end|api|database|db) (?:drops?|dies|goes (?:down|away|offline)|is (?:down|lost|flaky|offline)|fails?|errors?|times? out|outage)|loses? (?:the |its |their )?connection|after (?:a |an |the )?(?:crash|failure|outage|timeout|disconnect\w*|power (?:cut|loss))|crash(?:es|ed)? (?:mid|half|during|while)|interrupted|mid-?way|half-?way|partial(?:ly)? (?:upload|download|write|save)\w*|idempoten\w+|(?:not|never|no|without|avoid\w*|prevent\w*) (?:\w+ ){0,2}duplicat\w+|duplicat\w+ (?:orders?|messages?|requests?|payments?|charges?|entries|rows?|records?|submissions?|emails?)|exactly once)\b/i
const REFUSE = /\b(?:invalid|malformed|wrong (?:password|email|code|pin|input|format|credentials?)|bad (?:input|request|data)|empty (?:state|list|input|field|form|cart|file|results?|search)s?|no results|required fields?|validat(?:e|es|ed|ion|ing)|rejects?|rejected|refus(?:e|es|ed)|den(?:y|ies|ied)|unauthori[sz]ed|forbidden|expired|rate[- ]?limit\w*|errors? (?:messages?|states?|handling)|(?:show|shows|showing|display|displays|return|returns) (?:an? |the )?(?:clear |friendly |helpful |inline |validation )?errors?|already (?:exists|taken|registered|in use)|edge cases?)\b/i
const MOBILE = /\b(?:mobile|phones?|iphones?|ipads?|android|ios|tablets?|touch(?:screen)?|small screens?|narrow (?:screens?|windows?|viewports?)|responsive|portrait)\b/i
const INTERACT = /\b(?:click(?:s|ed|ing)?|tap(?:s|ped|ping)?|press(?:es|ed|ing)?|drag(?:s|ged|ging)?(?: and drop)?|swip(?:e|es|ed|ing)|hover(?:s|ed|ing)?|typ(?:e|es|ed|ing) (?:in|into)|keyboard|shortcuts?|loses? focus|submit(?:s|ted|ting)?|scroll(?:s|ed|ing)?|double[- ]click|right[- ]click|pinch|does nothing|nothing happens|(?:doesn['’]?t|does not|won['’]?t) (?:open|close|respond|submit|scroll))\b/i

/**
 * The states the request names that the result must be seen in, in the order they are checked.
 * `product`: something whole is being made (an app, a site, a tool), so its main flow comes first
 * and stands for the single interactions inside it.
 */
export function acceptSteps(said: string, o: { product: boolean }): AcceptStep[] {
  const t = String(said || '').slice(0, 20_000)
  const out: AcceptStep[] = []
  if (o.product) out.push('flow')
  if (PERSIST.test(t)) out.push('persist')
  if (RECOVER.test(t)) out.push('recover')
  if (REFUSE.test(t)) out.push('refuse')
  if (MOBILE.test(t)) out.push('mobile')
  if (!o.product && INTERACT.test(t)) out.push('interact')
  return out.slice(0, 4)
}

/** How the thing is used: on a screen, from a terminal, over HTTP, or from other code. Unknown when the words do not say. */
export function surfaceOf(said: string): Surface | undefined {
  const t = String(said || '').slice(0, 20_000)
  if (/\b(?:cli|command[- ]line|terminal (?:tool|app|program)|shell (?:script|tool)|console (?:app|tool))\b/i.test(t)) return 'cli'
  if (/\b(?:web ?apps?|apps?|websites?|sites?|pages?|dashboards?|ui|front[- ]?end|browser|games?|forms?|screens?|shops?|blogs?|portfolios?|trackers?|planners?|calculators?|boards?|chat|quiz(?:zes)?|landing|pwa|extensions?|editors?|players?|viewers?)\b/i.test(t)) return 'screen'
  if (/\b(?:rest(?:ful)?|graphql|apis?|endpoints?|back[- ]?end|servers?|microservices?|webhooks?|services?)\b/i.test(t)) return 'api'
  if (/\b(?:librar(?:y|ies)|sdks?|packages?|modules?|crates?)\b/i.test(t)) return 'library'
  return undefined
}

/**
 * In a request to build something, the words that ask for a failure to be handled rather than report
 * one: "shows an error when the server rejects it", "retry on failure", "error handling". Global, to
 * blank them out before the request is read for a reported failure.
 */
export const REQUESTED_STATE = new RegExp([
  String.raw`\b(?:show|shows|showing|display|displays|return|returns|surface|surfaces|render|renders|give|gives|raise|raises|throw|throws|log|logs|report|reports|with|and)\s+(?:an?\s+|the\s+)?(?:(?:clear|friendly|helpful|inline|proper|meaningful|useful|validation|human[- ]readable)\s+)*errors?(?:\s+(?:messages?|states?|pages?|toasts?|banners?|codes?|responses?|text))?`,
  String.raw`\berror[- ](?:handling|messages?|states?|pages?|boundar(?:y|ies)|codes?|toasts?|banners?|responses?|reporting|logging|recovery)`,
  String.raw`\b(?:handle|handles|handling|catch|catches|recover from|recovers from|survive|survives|tolerate|tolerates)\s+(?:the\s+|any\s+|all\s+)?(?:[\w-]+\s+)?(?:errors?|failures?|exceptions?|crash(?:es)?)`,
  String.raw`\b(?:on|upon|after|in case of)\s+(?:an?\s+)?(?:error|failure|crash)s?\b`,
  String.raw`\b(?:retry|retries|retrying|back-?off|fallback|fall back|roll ?back)\b[^.;\n]{0,30}\b(?:fail(?:s|ed|ure|ures)?|errors?)`,
  String.raw`\b(?:if|when|whenever|unless|until|once|in case)\b[^.;,\n]{0,50}\b(?:fail(?:s|ed|ing)?|errors?(?: out)?|crash(?:es|ed)?|breaks?|is broken|rejects?|times? out)`,
  String.raw`\bfail(?:s|ing)?\s+(?:gracefully|safely|closed|open|fast|loudly|silently)`,
  String.raw`\b(?:must|should|shall|needs? to|has to|have to)\s+(?:not|never)\s+(?:fail|crash|break|error|hang|freeze)`,
  String.raw`\bwithout\s+(?:crashing|failing|breaking|errors?|freezing|hanging)`,
  String.raw`\bfailed\s+(?:attempts?|logins?|payments?|requests?|uploads?|jobs?|state)`,
  String.raw`\b(?:fix|repair|update)\s+(?:the\s+|any\s+|all\s+|every\s+)?[\w-]+(?:\s+[\w-]+)?\s+that\s+(?:break|breaks|fail|fails|stops? working)\b`,
  String.raw`\b(?:rows?|items?|records?|entries|files?|jobs?|requests?|uploads?|payments?|messages?|ones?|those|any)\s+that\s+(?:fail|fails|failed|error|errors|errored)\b`,
].join('|'), 'gi')

// ───────────── parts that cannot be built apart ─────────────

/** One part says it uses another: "the form that calls the route", "the repository that reads it". */
const USES = /\b(?:that|which)\s+(?:calls?|uses?|reads?|writes?|consumes?|depends? on|talks? to|imports?|lists?|returns?|feeds?|wraps?|extends?|triggers?|handles?|validates?|loads?|saves?|stores?|sends?|receives?|shows?|renders?|updates?|queries|fetch(?:es)?|posts? to|hits?|points? to|links? to)\s+(?:it|them|that|this|those|these|the\s+\w+)\b|\b(?:calls?|uses?|using|reads?|consumes?|from|into|for|to|with|on top of|based on|against)\s+(?:it|them|that one|those|the (?:same|above|former|latter|first|previous))\b|\bthat (?:break|breaks|fail|fails|no longer (?:compile|pass|work)s?)\b|\b(?:every|all|each|its|their) (?:callers?|usages?|references?|call sites?|consumers?|dependents?)\b|\beach other\b|\bthe same\b|\bshared\b/i
/** A part that states what must hold, not something to build: "the existing suite must stay green". */
const REQUIRES = /\b(?:must|should|shall|needs? to|has to|have to|(?:is|are) expected to|make sure|ensure)\b/i
const OPENS_WORK = /^(?:please\s+|then\s+|and\s+)*(?:add|build|create|implement|write|fix|update|change|remove|set up|design|test|document|refactor|migrate|deploy)\b/i
/** The layers one change runs through. Parts that sit in different layers meet at an interface. */
const LAYERS: RegExp[] = [
  /\b(?:forms?|pages?|screens?|views?|components?|clients?|front[- ]?end|ui|modal|dialog|widgets?)\b/i,
  /\b(?:apis?|endpoints?|routes?|servers?|back[- ]?end|handlers?|controllers?|webhooks?|resolvers?)\b/i,
  /\b(?:databases?|db|schemas?|migrations?|tables?|models?|repositor(?:y|ies)|storage|sessions?|cookies?|cache|queues?)\b/i,
]
/** Words that say nothing about what a part is about: function words, common verbs, and the nouns every request uses. */
const PLAIN = new Set(('one two how who why out off end top per via yet now too way box bar key row tab the and but with without for from into onto over under about after before when while each every some any all this that these those its their your our his her new old also plus then than more most less very just only still not must should shall will would can could may might need needs have has had does did done are was were been being they them you ' +
  'add adds adding added fix fixes fixed fixing make makes making made build builds built create creates created update updates updated change changes changed remove removes removed delete deletes deleted show shows shown showing display displays render renders handle handles handled support supports use uses used using get gets set sets run runs load loads loading save saves saved open opens close closes click clicks send sends work works working look looks crash crashes crashed fail fails failed failing break breaks broken lose loses lost wrong right ' +
  'page pages button buttons test tests docs documentation app apps feature features user users data file files code thing things part parts item items list lists screen view section return returns implement implements write writes read reads call calls ' +
  'api apis csv pdf url urls log logs sql css html json form forms endpoint endpoints table tables chart charts report reports email emails error errors component components service services module modules field fields setting settings option options').split(/\s+/))

/** The parts a request lists itself, as text: bullets or numbered lines, or things joined with "also" and "plus". */
export function listedParts(text: string): string[] {
  const t = String(text || '').slice(0, 20_000)
  const bullets = t.split('\n').filter((l) => /^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/.test(l)).map((l) => l.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, ''))
  if (bullets.length >= 2) return bullets.slice(0, 9)
  // Steps numbered inside one line, counting from 1: "1) the endpoint 2) the client that uses it".
  const numbered = /(?:^|\s)\d{1,2}[.)]\s+(?=\S)/
  const inline = /(?:^|\s)1[.)]\s+\S/.test(t) ? t.split(numbered).slice(1) : []
  if (inline.length >= 2) return inline.slice(0, 9)
  return t.split(/;\s*(?:and\s+)?(?:also\b|plus\b)?|\b(?:and also|as well as|plus|additionally|also)\b/i).map((p) => p.trim()).filter(Boolean).slice(0, 9)
}

/** How many of the listed parts state a requirement on the work rather than more work. Never the first. */
export function requirements(parts: readonly string[]): number {
  return parts.slice(1).filter((p) => REQUIRES.test(p) && !OPENS_WORK.test(p.trim())).length
}

const subjects = (part: string): Set<string> => {
  const out = new Set<string>()
  for (const w of part.toLowerCase().match(/[a-zčćšžđ][a-zčćšžđ0-9]{2,}/g) || []) {
    const one = w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w
    if (!PLAIN.has(w) && !PLAIN.has(one)) out.add(one)
  }
  return out
}

/**
 * What ties the listed parts together, or null when they read as independent: one part uses
 * another, two parts are about the same thing ("the cart total", "the wrong total"), or they are
 * layers of one change (a form, the endpoint behind it, the table under that).
 */
export function coupling(parts: readonly string[]): 'uses' | 'shares' | 'layers' | null {
  if (parts.length < 2) return null
  // What comes before a colon introduces the list; only the first item after it is a part.
  const items = parts.map((p, i) => (i === 0 && /:\s*\S/.test(p) ? p.slice(p.indexOf(':') + 1) : p))
  if (parts.slice(1).some((p) => USES.test(p))) return 'uses'
  const seen = new Map<string, number>()
  for (const item of items) for (const w of subjects(item)) seen.set(w, (seen.get(w) || 0) + 1)
  if ([...seen.values()].some((n) => n >= 2)) return 'shares'
  const layers = parts.map((p) => LAYERS.map((re, i) => (re.test(p) ? String(i) : '')).join(''))
  const named = layers.filter(Boolean)
  return named.length >= 2 && new Set(named).size >= 2 ? 'layers' : null
}
