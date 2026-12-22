// Video and animation work, told in a few lines that fit the request: reviewing a video someone has,
// editing one, or making one (a launch film, an ad, an explainer, an animation). Pure: the words
// only, no I/O. Returns '' for anything else, including software whose subject is video: a player
// bug, a CSS animation, "fix the native video review", "build a film analysis app", or a failure
// someone quoted. It never says that a tool is available: whether the model can watch a video is the
// host's to know, so the words say what to do either way.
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

// ───────────── a film, or software that handles film ─────────────
// "Fix the native video review", "add video upload" and "build a film analysis app" are software
// whose subject happens to be video. What tells them from film work is what the instruction acts
// on: the film itself ("make a launch video", "trim this clip", "fix the pacing of my reel") or
// something built around it ("the video player", "a clip trimming feature"). Read clause by clause
// from the request's own words: a failure someone quoted is evidence, not the request.

/** The film itself, as a thing to make, change or watch. English puts it before what it describes ("video player"); Bosnian puts it first ("snimak aplikacije"). */
const FILM_EN = String.raw`(?:video ?clips?|videos?|clips?|footage|films?|movies?|reels?|shorts|tiktoks?|trailers?|teasers?|promos?|commercials?|ads?|explainers?|montages?|cutdowns?|animatics?|screencasts?|screen ?(?:recordings?|captures?)|b-?roll)`
const FILM_BCS = String.raw`(?:snim(?:ak|ka|ku|ci|ke)|filmi[cć]\w*|filmov[ia]|reklam[aeu]|isje[cč]a?k\w*)`
const FILM = String.raw`(?:${FILM_EN}|${FILM_BCS})`
/** A state of a film. It counts with a film named beside it, or with one attached. */
const VERSION = String.raw`(?:cuts?|edits?|drafts?|renders?|exports?|versions?|takes?|sequences?|scenes?|shots?|intros?|outros?|recordings?)`
/** Motion that is a film unless the words place it in an interface. */
const MOTION = String.raw`(?:animations?|animacij[aeiu]|motion graphics)`
/** What an edit changes in a film that exists. */
const PART = String.raw`(?:pacing|timing|cuts?|edits?|transitions?|captions?|subtitles?|titlov[ie]|voice ?overs?|narration|music|muzik\w+|soundtrack|audio|sound|zvuk\w*|sync|levels|mix|colou?rs?|grad(?:e|ing)|framing|aspect ratio|thumbnails?|title cards?|lower thirds?|flicker|stutter|jump cuts?|frame rate|hook)`
/** Things software is made of, and the words that report it failing. */
const SOFT = String.raw`(?:web ?apps?|apps?|applications?|web ?sites?|features?|code(?:base)?|repos?|repositor(?:y|ies)|components?|endpoints?|apis?|sdks?|pipelines?|back[- ]?end|front[- ]?end|servers?|functions?|modules?|librar(?:y|ies)|plugins?|extensions?|players?|editors?|uploaders?|transcod\w+|encoders?|decoders?|codecs?|autoplay|pages?|routes?|buttons?|dashboards?|databases?|schemas?|migrations?|tests?|prs?|pull requests?|commits?|branch(?:es)?|bugs?|crash(?:es|ed|ing)?|exceptions?|errors?|stack ?traces?|regressions?|timeouts?|memory leaks?|safari|chrome|firefox|ios|android|iphones?|browsers?|electron|sidebar|modal|dialog|toolbar|queues?|cache|cdn|webhooks?|connectors?|installers?|tools?|services?|platforms?|clones?|software|generators?|renderers?|parsers?|converters?|exporters?|importers?|recorders?|handlers?|workers?|loaders?|wrappers?|validators?|aplikacij\w*|stranic\w*|sajt\w*|softver\w*|gre[sš]k\w*)`
/** What a film word becomes part of when it only says what the software is about: "video player", "clip trimming", "ad campaign". */
const AROUND = String.raw`(?:${SOFT}|uploads?|uploading|downloads?|playback|processing|streaming|trimming|trimmer|analy[sz]er|analytics|attachments?|handling|pickers?|recorder|viewer|galler(?:y|ies)|embeds?|elements?|storage|feeds?|tabs?|generation|generators?|calls?|chat|conferenc\w+|games?|cards?|drivers?|campaigns?|accounts?|budgets?|targeting|managers?|networks?)`
/** An activity around a film: "a video review" is asked for, "fix the video review" names a feature. */
const ACTIVITY = String.raw`(?:reviews?|analysis|understanding|critique|feedback|breakdown|audit)`
/** Words that put motion inside an interface. */
const UI_MOTION = /\b(?:css|fade|hover|loading|scroll|transitions?|keyframes?|react|svg|lottie|spinner|skeleton|buttons?|pages?|modal|menu|ui|micro|entrance|exit|slide-?(?:in|out)|toast|drawer|dropdown|tooltip|progress)\b/i
const UI_PART = new RegExp(String.raw`^\s*(?:to|on|in|for|when|while|between|across)\s+(?:the\s+|a\s+|an\s+|our\s+|my\s+|this\s+)?(?:(?!(?:for|of|about|to|in|on|with|from|at)\b)[\w'’-]+\s+){0,3}(?:buttons?|pages?|sections?|modal|menu|components?|screens?|cards?|header|footer|nav(?:bar)?|sidebar|hero|lists?|charts?|icons?|forms?|inputs?|hover|scroll|load|click|tap|dropdown|tooltip|tabs?|dialog|toast|drawer)(?=\s*(?:$|[.,;:!?]))`, 'i')
/** Where a film word lands when it is put into software: "add a video to the page". */
const UI_PLACE = new RegExp(String.raw`^\s*(?:to|on|in|into|onto|from|for|at)\s+(?:the\s+|a\s+|an\s+|our\s+|my\s+|this\s+|that\s+)?(?:(?!(?:for|of|about|to|in|on|with|from|at)\b)[\w'’-]+\s+){0,3}(?:pages?|sections?|modal|menu|sites?|websites?|apps?|components?|screens?|cards?|header|footer|nav(?:bar)?|sidebar|hero|lists?|charts?|forms?|inputs?|dropdown|tooltip|tabs?|dialog|drawer|buttons?|dashboard|homepage|landing|readme|docs|repo|database|bucket|player|feed|gallery|carousel|slider|background|html|css)\b`, 'i')
/** A recording that shows a fault is evidence of it, not a film to critique. */
const OF_FAULT = /^\s*(?:of|showing|about|where|with)\s+(?:the\s+|a\s+|an\s+|this\s+|that\s+|our\s+|my\s+)?(?:[\w'’-]+\s+){0,2}(?:bugs?|crash(?:es)?|issues?|problems?|errors?|glitch(?:es)?|failures?|regressions?|repro(?:duction)?)\b(?!\s+(?:fix|fixes|fixed)\b)/i

type Verb = 'soft' | 'make' | 'edit' | 'add' | 'fix' | 'review' | 'other'
/** What an instruction can open with, by what it does to its object. */
const VERBS: [Verb, string][] = [
  ['soft', String.raw`refactor|debug|implement|deploy|migrate|profile|benchmark|lint|compile|install|configure|merge|commit|rebase|reproduce|troubleshoot|diagnose|investigate|scaffold|integrate|wire up|hook up|test|implementiraj(?:te)?`],
  ['make', String.raw`make|create|produce|render|generate|shoot|record|film|direct|design|build|develop|put together|prepare|do|animate|napravi(?:te)?|kreiraj(?:te)?|izradi(?:te)?|snimi(?:te)?|animiraj(?:te)?|osmisli(?:te)?|uradi(?:te)?`],
  ['edit', String.raw`edit|trim|cut|shorten|re-?cut|crop|reframe|resize|caption|subtitle|stabili[sz]e|colou?r[- ]?(?:grade|correct)|grade|speed up|slow down|export|tighten|polish|convert|montiraj(?:te)?|izre[zž]i(?:te)?|skrati(?:te)?|titluj(?:te)?`],
  ['add', String.raw`add|put|insert|remove|replace|swap|change|dodaj(?:te)?|ukloni(?:te)?`],
  ['fix', String.raw`fix|repair|correct|clean up|improve|popravi(?:te)?`],
  ['review', String.raw`give (?:me |us )?(?:some |your |a )?(?:feedback|notes|thoughts|critique|opinion|take) (?:on|about)|what do you think (?:of|about)|tell me what you think (?:of|about)|watch|review|critique|analy[sz]e|assess|evaluate|rate|score|study|look at|look over|go through|check|inspect|transcribe|summari[sz]e|pogledaj(?:te)?|pregledaj(?:te)?|analiziraj(?:te)?|ocijeni(?:te)?|ocjeni(?:te)?|procijeni(?:te)?`],
  ['other', String.raw`update|upgrade|extend|support|enable|write|rewrite|rework|restructure|set up|optimi[sz]e|rename|move|delete`],
]
const KINDS = VERBS.map(([kind, body]) => [kind, new RegExp(`^(?:${body})$`, 'i')] as const)
const LEAD = String.raw`(?:(?:please|pls|kindly|just|now|ok(?:ay)?|so|then|and|also|plus|next|first|finally|after that|afterwards|hey|hi|hello|well|yes|great|thanks|can you|could you|would you|will you|can we|could we|i need you to|i want you to|i['’]?d like you to|we need you to|i need to|we need to|i want to|we want to|let['’]?s|let us|help me(?: to)?|go ahead and|try to|you should|you need to|molim(?: te| vas)?|mo[zž]e[sš] li|h?ajde)[,:!]?\s+)*`
const OPENS = new RegExp(String.raw`^\s*(${LEAD})(${VERBS.map(([, body]) => body).join('|')})\b(?!['’-])\s*([\s\S]*)$`, 'i')
/** Verbs that really produce footage, as against planning or designing it. */
const PRODUCES = /^(?:make|create|produce|render|generate|shoot|record|film|build|animate|napravi(?:te)?|kreiraj(?:te)?|izradi(?:te)?|snimi(?:te)?|animiraj(?:te)?|uradi(?:te)?)$/i
/** Where an instruction's object ends. */
const STOP = /\s(?:to|for|of|about|with|without|in|on|at|from|into|onto|as|by|using|via|so|that|which|who|when|where|while|because|if|until|before|after|like|showing|featuring|explaining|describing|demonstrating|covering|introducing|announcing|highlighting|promoting|how|why|what|whether|za|na|sa|od|iz|koji|koja|koje|da)\s|[,.;:!?()\n—–]|\s-\s/i
const ends = (body: string): RegExp => new RegExp(String.raw`(?:^|\s)${body}$`, 'i')
const has = (body: string): RegExp => new RegExp(String.raw`\b${body}\b`, 'i')
const ENDS_FILM = ends(FILM)
const ENDS_MOTION = ends(MOTION)
const ENDS_VERSION = ends(VERSION)
const ENDS_PART = ends(PART)
const ENDS_SOFT = ends(SOFT)
const ENDS_ACTIVITY = ends(ACTIVITY)
const HAS_FILM = has(FILM)
/** Words that make a version a film: "an animated intro", "a cinematic opening". */
const FILMIC = /\b(?:animated|animiran\w*|cinematic|motion)\b/i
const HAS_SOFT = has(SOFT)
const HAS_PART = has(PART)
/** A film word with one or two words after it to the end of the object: "video review", "film analysis app". */
const MODIFIES = new RegExp(String.raw`\b${FILM_EN}\s+([\w'’-]+(?:\s+[\w'’-]+)?)$`, 'i')
const IS_AROUND = has(AROUND)
/** Bosnian puts the film first: "animaciju logotipa", "snimak ekrana". */
const BCS_FIRST = /^(?:(?:ovaj|ovu|ovo|taj|tu|moj\w*|na[sš]\w*|kratk\w+|nov\w+)\s+)*(?:snim(?:ak|ka|ku|ci|ke)|filmi[cć]\w*|filmov[ia]|reklam[aeu]|animacij[aeiu]|isje[cč]a?k\w*)\b/i
const DET = String.raw`(?:this|that|these|those|my|our|the attached|attached|ovaj|ovu|ovo|taj|tu|moj\w*|na[sš]\w*)`
/** One more describing word between a film word and what it is part of: "clip timeline component". Never a preposition. */
const NEXT = String.raw`(?:(?!(?:for|of|about|to|in|on|with|from|at|and|or|is|are|was|that|which)\b)[\w-]+\s+)`
/** Footage the words point at: "this clip", "my reel", "the rough cut", a media file. */
const STRONG_REF = new RegExp(String.raw`\b${DET}\s+(?:[\w:'’-]+\s+){0,3}(?:(?:${FILM_EN}|cut)\b(?!\s+${NEXT}?${AROUND}\b)|${FILM_BCS}\b)|[\w-]\.(?:mp4|mov|webm|mkv|avi|m4v)\b`, 'i')
/** Footage named at all: "the trailer", "a promo". Enough for a review or an edit when nothing says software. */
const FILM_REF = new RegExp(String.raw`\b(?:the|a|an|${DET})\s+(?:[\w:'’-]+\s+){0,3}(?:(?:${FILM_EN}|${MOTION}|cut)\b(?!\s+${NEXT}?(?:${AROUND}|${ACTIVITY})\b)|${FILM_BCS}\b)|[\w-]\.(?:mp4|mov|webm|mkv|avi|m4v)\b`, 'i')
/** A film word that only names what the software handles, anywhere in the request. */
const COMPOUND = new RegExp(String.raw`\b${FILM_EN}\s+${AROUND}\b`, 'i')
/** A person describing what they did in an app when it went wrong. */
const APP_BEHAVIOUR = /\b(?:when|whenever|after|every time|each time|once|if|as soon as)\s+(?:i|we|you|they|users?|someone|a user|the user)\s+(?:re-?)?(?:attach|upload|click|tap|press|open|close|drag|drop|select|import|seek|scrub|refresh|reload|restart|install|sign in|log in|submit|paste|send|scroll|switch|resize|launch)|\bhad to (?:re-?(?:attach|upload|start|load|install|open)|retry|restart|reload|reinstall)\b/i
const FAILS = /\b(?:crash(?:es|ed|ing)?|freez(?:es|ing)|froze|hangs?|fails?|failed|failing|errors? out|(?:is|are) broken|(?:doesn['’]?t|does not|won['’]?t|will not|can['’]?t|cannot) (?:work|load|open|play|start|upload|save|show|render|autoplay)|not (?:working|loading|playing|showing)|does nothing|404s?|times? out|timed out|stopped working|(?:is|are|too) slow|laggy)\b/i
/** What software prints when it fails. Read from everything said, quoted or not. */
const ERROR_SIG = /\b[A-Z][A-Za-z]*(?:Error|Exception)\b|Traceback \(most recent call last\)|stack ?trace|\bexit(?:ed)?(?: with)? code \d|\bnpm ERR|segmentation fault|panicked at|\bE[A-Z]{4,}\b|cannot read propert|is not a function|\bat \S+:\d+:\d+/
const INTO_FILM = new RegExp(String.raw`\binto\s+(?:an?\s+|the\s+)?(?:[\w:'’-]+\s+){0,3}${FILM_EN}\b(?!\s+${AROUND}\b)`, 'i')
const NEED_FILM = new RegExp(String.raw`\b(?:i|we)\s*(?:need|want|would like|['’]d like)\s+(?:an?|the|some|another)\s+(?:[\w:'’-]+\s+){0,4}(?:${FILM}|${MOTION})\b(?!\s+(?:${AROUND}|${ACTIVITY})\b)`, 'i')
const REPAIRS = /\b(?:fix|repair|correct|clean up|improve|tighten|popravi(?:te)?)\b/i
/** A review asked for with a noun: "notes on the rough cut", "your take on the trailer". It counts where footage is named. */
const NOTES_ON = /\b(?:notes|thoughts|comments|opinions?|impressions|(?:a|your) take) (?:on|about|of)\b/i
const SEQUENCE = /\b(?:then|also|plus|after that|afterwards|finally|next)\b/i
const STARTS_DET = /^(?:an?|the|our|my|this|that|another|some|\d)/i
const PART_OF_FILM = new RegExp(String.raw`^\s*(?:to|into|in|of|on|for|from|at|over|under)\s+(?:the\s+(?:start|beginning|end|middle)\s+of\s+)?(?:an?|the|${DET})\s+(?:[\w:'’-]+\s+){0,2}(?:(?:${FILM_EN}|${MOTION}|cut)\b(?!\s+${AROUND}\b)|${FILM_BCS}\b)`, 'i')
const INTO_FOOTAGE = new RegExp(String.raw`^\s*(?:to|into|onto|in|from|at|on|over|under)\s+(?:the\s+(?:start|beginning|end|middle|top|bottom)\s+of\s+)?${DET}\s+(?:[\w:'’-]+\s+){0,2}(?:${FILM_EN}|cut)\b(?!\s+${AROUND}\b)`, 'i')
/** Words that describe what software lets people do, as against telling the assistant to do it. */
const FEATURES = /\b(?:users?|people|customers?|visitors?|viewers?|they|you) (?:can|could|should be able to|will be able to|must be able to|get to)\b|\b(?:lets?|allows?|enables?) (?:users?|people|customers?|visitors?|you|them|anyone)\b|\bability to\b/i

/** A quoted or pasted span that reports what went wrong, as against a relayed request or a line of copy. */
const QUOTED = /"[^"\n]{8,400}"|“[^”\n]{8,400}”|«[^»\n]{8,400}»|^\s*>.*$|^\s*at\s+\S.*:\d+(?::\d+)?\)?\s*$|^.*\b[A-Z][A-Za-z]*(?:Error|Exception)\b:.*$/gm
const FAILURE_SAID = /\b(?:can['’]?t|cannot|couldn['’]?t|won['’]?t|doesn['’]?t|does not|didn['’]?t|isn['’]?t|not working|fail(?:s|ed|ing|ure)?|crash(?:es|ed|ing)?|errors?|exception|broken|freez(?:es|ing)|froze|hangs?|stuck|bug|nothing happens|exited with|timed? out|unable to)\b/i
const RELAYED_ASK = /^["“«>\s]*(?:please\s+)?(?:make|create|produce|render|edit|trim|cut|shoot|animate|build|design|write|napravi|kreiraj|snimi)\b/i

/**
 * The request without what it quotes. `own`: without the failures it quotes or pastes, which are
 * evidence. `bare`: without anything quoted, since a caption's or a title's words say nothing about
 * the work. When nothing else was said, the whole text.
 */
function ownWords(text: string): { own: string; bare: string; quoted: boolean } {
  let quoted = false
  const said = text.replace(/```[\s\S]*?(?:```|$)/g, ' ')
  const own = said.replace(QUOTED, (span) => {
    if (!FAILURE_SAID.test(span) || RELAYED_ASK.test(span)) return span
    quoted = true
    return ' '
  })
  const enough = (t: string): boolean => t.split(/\s+/).filter(Boolean).length >= 2
  if (!enough(own)) return { own: text, bare: text, quoted: false }
  const bare = said.replace(QUOTED, ' ')
  return { own, bare: enough(bare) ? bare : own, quoted }
}

/** The request cut where one instruction may end and the next begin. `fresh`: a new sentence, or "then", "also". */
function clauses(text: string): { text: string; fresh: boolean; and: boolean }[] {
  const out: { text: string; fresh: boolean; and: boolean }[] = []
  let last = 0
  let joint = ''
  const push = (end: number): void => {
    out.push({ text: text.slice(last, end), fresh: !out.length || /[.!?;\n]/.test(joint) || SEQUENCE.test(joint), and: /\band\b/i.test(joint) })
  }
  for (const m of text.matchAll(/[.!?;\n]+\s*|:\s+|,\s*|\s+[—–]\s+|\s+(?:and then|and also|then|also|plus|and|but|after that|afterwards|finally)\s+/gi)) {
    if (out.length >= 60) break
    push(m.index)
    joint = m[0]
    last = m.index + m[0].length
  }
  push(text.length)
  return out
}

/** The thing an instruction names, and what follows it: "a 30 second launch video" | " for the Northwind app". */
function objectOf(rest: string): { o: string; after: string } {
  const said = ' ' + rest.replace(/^(?:(?:me|us)\s+|for (?:me|us)\s+)/i, '')
  const cut = said.search(STOP)
  return { o: (cut < 0 ? said : said.slice(0, cut)).trim().split(/\s+/).slice(0, 8).join(' '), after: cut < 0 ? '' : said.slice(cut) }
}

/** What an instruction acts on: the film, software around it, or something the words do not settle. */
function objectRole(kind: Verb, verb: string, o: string, after: string, footage: boolean): 'film' | 'software' | null {
  if (/^(?:animate|animiraj(?:te)?)$/i.test(verb)) return !o ? null : ENDS_SOFT.test(o) || UI_MOTION.test(o) || UI_PART.test(after) ? 'software' : 'film'
  // "Why the video stutters", "how to trim": a clause, not a thing acted on.
  if (!o || /^(?:why|how|what|whether|where|when|if)\b/i.test(o)) return null
  // "The video player", "a film analysis app", "video upload speed": the film word says what the software is about.
  const around = MODIFIES.exec(o)
  if ((around && IS_AROUND.test(around[1])) || COMPOUND.test(o)) return 'software'
  if (ENDS_FILM.test(o)) {
    // "Add a video to the page" puts one into software; "review this video of the crash" looks at evidence.
    if (kind === 'add' && UI_PLACE.test(after)) return 'software'
    return kind === 'review' && OF_FAULT.test(after) ? 'software' : 'film'
  }
  if (ENDS_MOTION.test(o)) {
    // Motion inside an interface is software: "a CSS fade-in animation", "an animation on the pricing page".
    if (UI_MOTION.test(o) || UI_PART.test(after)) return 'software'
    if (kind === 'make') return 'film'
    // Trimming or watching an animation acts on footage: nothing in an interface is trimmed.
    if (kind === 'review' || kind === 'edit') return 'film'
    return UI_PLACE.test(after) ? 'software' : null
  }
  if (ENDS_VERSION.test(o) && (HAS_FILM.test(o) || FILMIC.test(o) || footage)) return kind === 'review' && OF_FAULT.test(after) ? 'software' : 'film'
  // "Add our logo sting to the end of this video": whatever is added, it goes into the film.
  if (kind === 'add' && !ENDS_SOFT.test(o) && INTO_FOOTAGE.test(after)) return 'film'
  // "Fix the audio sync in this clip" repairs the film; "fix the sound in the player" repairs software.
  if (ENDS_PART.test(o) && kind !== 'other' && (footage || PART_OF_FILM.test(after))) return UI_PLACE.test(after) ? 'software' : 'film'
  // "A video essay" is a film to make; "a video review" is an activity, and a feature when it is to be fixed.
  if (around) return ENDS_ACTIVITY.test(o) ? ((kind === 'make' && !/^(?:build|develop)$/i.test(verb)) || kind === 'review' ? null : 'software') : kind === 'make' ? 'film' : null
  if (BCS_FIRST.test(o)) return 'film'
  // "A short video explaining how the checkout page works": the film is the thing, the rest describes it.
  if (HAS_FILM.test(o)) return kind === 'make' ? 'film' : null
  return ENDS_SOFT.test(o) ? 'software' : null
}

/** "This cut", "the rough cut": a cut as a thing, not an instruction to cut. */
const NOUN_CUT = /\b(?:this|that|the|my|our|a|first|rough|final|new|latest|current|launch|intro|long|short|director['’]?s) (?:cut|edit)\b/gi

interface Subject {
  /** The request acts on a film: making, changing or watching one. */
  film: boolean
  /** The request is software work whose subject happens to be video. */
  software: boolean
  /** A verb that produces footage has a film as its object: more than a script or a plan is asked. */
  produced: boolean
  /** A film that exists is to be changed: repaired (its pacing, sound, captions), cut, added to. */
  changed: boolean
  /** An instruction acts on the film itself, as against a film being named near a word like "review" or "trim". */
  acts: boolean
}

/** Whether a request with a film word in it is about the film or about software. */
function subjectOf(bare: string, full: string, hasVideo: boolean): Subject {
  const text = bare.slice(0, 6000)
  const footage = hasVideo || STRONG_REF.test(text)
  let first: 'film' | 'software' | undefined
  let asked = false
  let reviewed = false
  let later = false
  let produced = false
  let softVerb = false
  let repair = false
  let changed = false
  // "Users can record a video, edit a clip and share it" lists what the software does: those are not instructions.
  const features = FEATURES.test(text)
  for (const c of clauses(text)) {
    const m = OPENS.exec(c.text)
    // "Do you think …", "do we need …" ask; they do not instruct.
    if (!m || (/^do$/i.test(m[2]) && /^(?:you|we|i|they|it|he|she|not|n['’]?t)\b/i.test(m[3]))) continue
    const kind = KINDS.find(([, re]) => re.test(m[2]))?.[0] ?? 'other'
    const { o, after } = objectOf(m[3])
    const role = kind === 'soft' ? 'software' : objectRole(kind, m[2], o, after, footage)
    const fresh = c.fresh || SEQUENCE.test(m[1])
    if (kind === 'soft' && fresh) softVerb = true
    if (kind === 'fix' && role !== 'film') repair = true
    if (!role) continue
    const opener = first === undefined
    // A film clause counts when it opens the request or starts a new instruction; "record a clip, trim it" in a list of features does not.
    if (role === 'film' && !fresh && !(opener && !features) && !(c.and && kind === 'make' && STARTS_DET.test(o))) continue
    if (opener) first = role
    if (role !== 'film') continue
    if (kind === 'review') reviewed = true
    else asked = true
    if (kind === 'edit' || kind === 'add' || kind === 'fix') changed = true
    if (!opener) later = true
    if (PRODUCES.test(m[2]) && (ENDS_FILM.test(o) || ENDS_MOTION.test(o) || BCS_FIRST.test(o))) produced = true
  }
  const needed = NEED_FILM.test(text) || INTO_FILM.test(text)
  const strongSoft = softVerb || COMPOUND.test(text) || APP_BEHAVIOUR.test(text) || ERROR_SIG.test(full.slice(0, 6000)) ||
    text.split(/(?<=[.!?;])\s+|\n+/).slice(0, 80).some((s) => HAS_SOFT.test(s) && FAILS.test(s))
  // "Fix the pacing of this clip": a repair of the film itself.
  const repaired = !strongSoft && REPAIRS.test(text) && HAS_PART.test(text) && STRONG_REF.test(text)
  const none: Subject = { film: false, software: true, produced: false, changed: false, acts: false }
  if (first === 'software' && !later && !needed) return none
  // "Watch this recording, the app freezes when I attach clips, fix it": the watching serves the fix.
  if (asked || needed || repaired || (reviewed && !(strongSoft && repair))) return { film: true, software: false, produced: produced || needed, changed: changed || repaired, acts: true }
  // "Give me feedback on the trailer for our app": footage is named and looked at, and nothing reports software failing.
  if (!strongSoft && !features && FILM_REF.test(text) && (REVIEW.test(text) || NOTES_ON.test(text) || EDIT.test(text.replace(NOUN_CUT, ' ')))) return { film: true, software: false, produced: false, changed: false, acts: footage }
  if (strongSoft || (!hasVideo && HAS_SOFT.test(text))) return none
  return { film: false, software: false, produced: false, changed: false, acts: false }
}

// ───────────── software or repair work beside a film word ─────────────

/** A film asked for on its own inside a longer request: "…, and a 30 second promo video for it". */
const FILM_NOUN = String.raw`(?:videos?|films?|movies?|trailers?|teasers?|promos?|commercials?|ads?|explainers?|reels?)\b(?!\s+${NEXT}?${AROUND}\b)`
const JOINED = String.raw`(?:\b(?:and|then|also|plus)\b,?|[.!?;])\s+(?:(?:and|then|also|please|after that)\s+)*`
/** With its verb and an article any film counts; otherwise only one that says what it is for or how long it runs. */
const WORDS_BEFORE = String.raw`(?:[\w'’]+[\s-]+)`
const SAYS_WHAT = String.raw`(?=${WORDS_BEFORE}{0,3}?(?:promo|launch|teaser|trailer|demo|explainer|marketing|announcement|\d+[- ]?(?:second|sec|minute|min)))`
const SEPARATE_FILM = new RegExp(
  JOINED + String.raw`(?:(?:make|create|produce|render|shoot|record|animate)\s+(?:(?:me|us)\s+)?(?:(?:an?|the|another|some)\s+|${SAYS_WHAT})|(?:an?|another)\s+${SAYS_WHAT})` + `${WORDS_BEFORE}{0,4}?${FILM_NOUN}`,
  'i',
)
/** Things that get built, as the whole object of the instruction: "a video editing web app", "a tool". */
const BUILT = String.raw`(?:web ?apps?|apps?|applications?|web ?sites?|tools?|services?|pipelines?|platforms?|extensions?|plugins?|editors?|generators?|converters?|programs?|bots?|clis?|software|librar(?:y|ies)|dashboards?|servers?)`
const ENDS_BUILT = ends(BUILT)
const BUILDING = /^(?:make|create|build|develop|design|put together|do|set up|write|napravi(?:te)?|kreiraj(?:te)?|izradi(?:te)?|uradi(?:te)?)$/i
const NEED_BUILT = new RegExp(String.raw`^\s*(?:i|we)\s*(?:need|want|would like|['’]d like)\s+(?:an?\s+)?(?:[\w'’-]+\s+){0,4}?${BUILT}\s+(?:that|which|to|where|for)\b`, 'i')
/** A recording that shows a fault is evidence: "record a video of the crash". Promo, demo or a length in between and it is a film. */
const RECORDING = String.raw`(?:(?:me|us)\s+)?(?:(?:a|an|the)\s+)?(?:(?:short|quick|small|little|screen|video)[\s-]+){0,3}(?:video|recording|clip|screencast|capture)\s+`
const OF_A_FAULT = new RegExp(String.raw`\b(?:record|capture|screen[- ]?record|make|take|send|attach|get)\s+${RECORDING}(?:of|showing|that shows)\s+(?:(?:the|a|an|this|that|our|my)\s+)?(?:[\w'’-]+\s+){0,2}?(?:bugs?|crash(?:es)?|errors?|issues?|problems?|glitch(?:es)?|failures?|regressions?)\b(?!\s+(?:fix(?:es|ed)?|tracker|tracking)\b)`, 'gi')
/** The same for something shown working or failing: "record a video showing it works". */
const AS_PROOF = new RegExp(String.raw`\b(?:record|capture|screen[- ]?record)\s+${RECORDING}(?:(?:that\s+)?show(?:ing|s)?|of)\s+[^.!?;\n]{0,60}?\b(?:works?|working|fails?|failing|fixed|broken|crash(?:es|ing)|freez(?:es|ing))\b`, 'gi')

/** Narrower than UI_PLACE: "on screen" or "to the background" can as well be said of a film. */
const IN_SOFTWARE = /^\s*(?:to|on|in|into)\s+(?:the|our|my|this)\s+(?:[\w-]+\s+){0,2}?(?:apps?|web ?apps?|sites?|websites?|dashboard|homepage|landing page|settings|repo|codebase)\b(?!\s+(?:video|clip|reel|trailer|demo|film|ad)\b)/i

/** Whether what is asked opens by building software, whatever that software does with video. */
function buildsSoftware(bare: string): boolean {
  if (NEED_BUILT.test(bare)) return true
  const m = OPENS.exec(clauses(bare.slice(0, 2000))[0]?.text ?? '')
  return !!m && BUILDING.test(m[2]) && ENDS_BUILT.test(objectOf(m[3]).o)
}

/** Whether the request also holds software or repair work: something to build, change or fix that is not the film. */
function softwareWork(bare: string): boolean {
  const text = bare.slice(0, 6000)
  let building = false
  for (const c of clauses(text)) {
    const m = OPENS.exec(c.text)
    if (!m) {
      // "…a launch video and a launch page": the second thing shares the first one's verb.
      const o = c.and ? objectOf(c.text.trim()).o : ''
      if (building && STARTS_DET.test(o) && ENDS_SOFT.test(o)) return true
      continue
    }
    const kind = KINDS.find(([, re]) => re.test(m[2]))?.[0] ?? 'other'
    const { o, after } = objectOf(m[3])
    if (kind === 'make') building = true
    if (BUILDING.test(m[2]) && ENDS_BUILT.test(o)) return true
    if (HAS_FILM.test(o) && !ENDS_SOFT.test(o)) continue
    // "Add dark mode to the app" changes software, whatever is added.
    if ((kind === 'add' || kind === 'fix') && IN_SOFTWARE.test(after)) return true
    const role = kind === 'soft' ? 'software' : objectRole(kind, m[2], o, after, false)
    if (role === 'software' && (ENDS_SOFT.test(o) || HAS_SOFT.test(o))) return true
    if (kind === 'fix' && role !== 'film' && (FAILS.test(text) || /\b(?:bugs?|crash(?:es)?|errors?|broken)\b/i.test(text))) return true
  }
  return false
}

export type FilmTask = 'review' | 'edit' | 'make'

/** What kind of video work the request is, and whether it is software about video instead. */
function readFilm(text: string, hasVideo: boolean): { task: FilmTask | null; software: boolean } {
  const full = String(text || '')
  const no = { task: null, software: false }
  if (!full.trim() && !hasVideo) return no
  // A quoted failure is evidence: what the person says around it is the request.
  const { own, bare, quoted } = ownWords(full.slice(0, 20_000))
  const t = quoted ? own : full
  // Production guidance tells the model to render a file. Don't attach it to
  // requests for advice, explanations, or instructions on editing a clip.
  const advice = /^\s*(?:how (?:do (?:i|we)|can (?:i|we)|would (?:you|i|we)|should (?:i|we)|to)|what (?:would|should|can) (?:i|we|you)|(?:could you |can you |please )?(?:explain|tell me|show me) how|kako (?:da|bih|bi))\b/i
  const action = /(?:[,;.!?]\s*|\b(?:and|then|also)\s+)(?:(?:then|please|also)\s+)*(?:make|build|create|render|produce|animate|export|edit|trim|napravi|izvezi)\b/i
  if (advice.test(t) && !action.test(t)) return { task: hasVideo ? 'review' : null, software: false }
  if (NOT_FILM.test(t) && !FILM_SPECIFIC.test(t)) return no
  // "Short", "hook", "music" or an aspect ratio alone are common in unrelated requests.
  const medium = MEDIUM.test(t) || /\b(?:mp4|webm|mov|mkv|b-?roll|cutdown|snimku)\b/i.test(t)
  if (!medium && !hasVideo) return no
  // A recording asked for as evidence is part of the software work, not a film.
  const rest = t.replace(OF_A_FAULT, ' ').replace(AS_PROOF, ' ')
  if (rest !== t && !hasVideo && !MEDIUM.test(rest)) return { task: null, software: true }
  const separate = SEPARATE_FILM.test(bare)
  // "Make a tool that turns posts into short videos": the video is what the tool does.
  if (!hasVideo && !separate && buildsSoftware(bare)) return { task: null, software: true }
  let subject = subjectOf(bare, full, hasVideo)
  // "A launch page for the app, and a 30 second promo video for it": the film is asked for in its own words.
  if (separate && subject.software) subject = { film: true, software: false, produced: true, changed: false, acts: true }
  if (subject.software) return { task: null, software: true }
  // Distinguish "build an app for making launch videos" from "make a launch video for our app".
  const product = /\b(?:make|build|create|design|develop|improve|update|upgrade|fix)\s+(?:(?:a|an|the|our|my|this|new|better|web|desktop|mobile|online|video|movie|film|animation|editing|native)\s+){0,6}(?:apps?|applications?|websites?|sites?|editors?|platforms?|tools?|software|players?|libraries|plugins?|dashboards?)\b/i
  if ((product.test(t) || /\b(?:design|build|develop|improve|fix|create|make)\s+(?:[\w-]+\s+){0,4}(?:video|film|movie)\s+editors?\b/i.test(t))
      && !subject.film && !/\b(?:and|then|also) (?:create|make|render|produce|animate|shoot)\b/i.test(t)) return { task: null, software: true }
  // A script or a plan alone is writing. "Make a launch video and write me its script" is a film to make.
  if (!hasVideo && !subject.produced && !REVIEW.test(t) && /\b(?:write|draft|plan|outline|storyboard|script|describe|ideas? for)\b/i.test(t)
      && !/\b(?:render|produce|export|shoot|animate|generate the video)\b/i.test(t)) return no
  if (!hasVideo && /\b(?:static|print|banner|text|search|image) ads?\b/i.test(t)) return no
  // Code that mentions video or animation (a player bug, a CSS transition) is code work, unless the
  // instruction acts on the film itself ("review this clip showing the bug fix").
  if (CODE.test(t) && !FILM_SPECIFIC.test(t) && !subject.acts) return { task: null, software: true }
  // An existing video is being changed when one is attached, or the words point at one ("this clip", "my reel").
  const existing = hasVideo || /\b(this|my|ovaj|ovo|ovu|moj\w*)\b/i.test(t)
  const task = ((): FilmTask | null => {
    // “Render a first cut” uses cut as a noun. It asks for a new film.
    if (!hasVideo && /\b(?:render|make|produce|create) (?:a |the )?(?:first|rough|initial) cut\b/i.test(t)) return 'make'
    if (REVIEW.test(t) && /\b(?:cuts|edits)\b/i.test(t) && !/\b(?:trim|edit|recut|shorten)\b/i.test(t)) return 'review'
    // "Review this cut" looks at one; "cut this" changes one.
    const changes = EDIT.test(t.replace(NOUN_CUT, ' ')) || /\b(?:make|generate|create) (?:subtitles|captions)\b/i.test(t)
    if (existing && (changes || subject.changed)) return 'edit'
    if (MAKE.test(t) && !(hasVideo && REVIEW.test(t))) return 'make'
    if (subject.produced) return 'make'
    if (REVIEW.test(t) || hasVideo || (NOTES_ON.test(t) && FILM_REF.test(t))) return hasVideo || medium ? 'review' : null
    return medium && (changes || subject.changed) ? 'edit' : null
  })()
  return { task, software: false }
}

/** What kind of video work the request is, or null when it is not video work at all. */
export function filmTask(text: string, hasVideo: boolean): FilmTask | null {
  return readFilm(text, hasVideo).task
}

/** A film is asked for and there is software or repair work too: the software keeps its own method and tests. */
export function filmBeside(text: string, hasVideo: boolean): boolean {
  if (!readFilm(text, hasVideo).task) return false
  return softwareWork(ownWords(String(text || '').slice(0, 20_000)).bare)
}

const BESIDE = 'This request has software work too: do that the usual way, with its tests. What follows is for the film part only.'

const PRIVACY = 'Keep the video on this computer: no upload and no online service unless the user has said so explicitly; if a step would need one, ask first.'
const CANT_SEE = 'If you cannot watch or hear the video itself, say so plainly and work only from what you can inspect (frames, length, metadata, a transcript); never describe what you did not see or hear.'
/** A video attached to software work: a recording of the behaviour, or a file the software must handle. */
const MATERIAL = 'This request is about software, not about making, editing or critiquing a film. Treat the attached video as material for that work (a recording of the behaviour, or a file the software must handle): take from it what the task needs, and give a timestamp for anything you cite.'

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
 * A video attached to software work gets those two lines and what it is there for, not a film brief.
 */
export function filmDirection(text: string, hasVideo: boolean, nativeReview = false, requested?: FilmTask | null): string {
  // What the person picked for this message wins over what its words look like.
  if (requested === null) return ''
  const read = readFilm(text, hasVideo)
  const task = requested ?? read.task
  const software = read.software
  const t = String(text || '')
  if (!task) {
    if (!hasVideo || !software) return ''
    const kept = [MATERIAL, CANT_SEE, PRIVACY]
    if (PRIVATE.test(t)) kept.push('The user asked for private, offline handling: keep every step local.')
    if (BOSNIAN.test(t)) kept.push('The user wrote in Bosnian: answer in Bosnian.')
    return kept.join('\n')
  }
  const lines = [...(filmBeside(t, hasVideo) ? [BESIDE] : []),
    'Follow the requested scope. For a script, plan or review alone, stop there. Never spend credits without permission.',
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
