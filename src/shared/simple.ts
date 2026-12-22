// Which messages need no long thinking: a greeting, a short general question, a small follow-up to the
// last reply. Such a message goes to one agent with light effort and no team ceremony (hub send).
//
// It is an allow list of whole messages, not a guess about length. "yes, do it", "fix it" and
// "release it" are short and carry heavy work, so nothing matches by being short. Anything not listed
// takes the full route, which costs a little time; the other mistake costs the work.

export type SimpleKind = 'talk' | 'question' | 'followup'

/** Thanks, greetings and goodbyes. "ok", "great", "yes" are not here: each can be a go-ahead. */
const TALK = new RegExp('^(?:' + [
  // English
  '(?:hi|hey|hello|hiya|yo)(?: there| all| team| claude)?', 'good (?:morning|afternoon|evening|night)', 'morning', 'how are you(?: doing)?(?: today)?', 'are (?:you|u) there', '(?:you|u) there',
  '(?:got it,? )?(?:thank you|thanks|thank u|thx|tnx|ty)(?: so much| a lot| very much| again| claude| team| all)?', 'many thanks', 'cheers', 'bye', 'goodbye', 'see (?:you|ya)(?: later| tomorrow)?',
  // Croatian, Bosnian, Serbian
  'bok', 'ćao', 'cao', 'zdravo', 'pozdrav', 'dobro jutro', 'dobar dan', 'dobra večer', 'dobro veče', 'laku noć', 'kako si', '(?:hvala|fala)(?: ti| vam)?(?: puno| lijepa| najljepša)?',
  // German, Spanish, French, Italian, Portuguese
  'hallo', 'servus', 'guten (?:morgen|tag|abend)', 'gute nacht', 'danke(?: schön| sehr| dir)?', 'vielen dank', 'tschüss', "wie geht(?:'s| es dir)",
  'hola', 'buenos días', 'buenas (?:tardes|noches)', '(?:muchas )?gracias', 'adiós', 'qué tal',
  'bonjour', 'salut', 'bonsoir', 'merci(?: beaucoup)?', 'au revoir',
  'ciao', 'buongiorno', 'buonasera', 'grazie(?: mille)?', 'arrivederci',
  'olá', 'oi', 'bom dia', 'boa (?:tarde|noite)', '(?:muito )?obrigad[oa]', 'tchau',
  // Dutch, Polish, Turkish, Russian, Japanese, Chinese
  'hoi', 'goedemorgen', 'dank je(?: wel)?', 'bedankt', 'cześć', 'dzień dobry', 'dzięki', 'dziękuję', 'merhaba', 'teşekkürler', 'привет', 'спасибо', 'здравствуйте', 'こんにちは', 'ありがとう(?:ございます)?', '你好', '谢谢',
].join('|') + ')$', 'u')

const LANG = '(?:english|german|croatian|bosnian|serbian|spanish|french|italian|portuguese|dutch|polish)'

/** About the reply just given. They mean nothing without one (lightTurn). */
const FOLLOWUP = new RegExp('^(?:' + [
  // English
  'what do (?:you|u) mean(?: by that)?', 'what (?:does|did) (?:that|this|it) mean', "what(?:'s| is| was) that(?: supposed to mean)?",
  '(?:(?:can|could) (?:you|u) )?(?:explain|clarify)(?: that| this| it)?(?: (?:more )?simply| in (?:simple|simpler|plain) (?:words|terms|english)| again| like i\'?m (?:five|5)| briefly| a bit more)?',
  '(?:(?:can|could) (?:you|u) )?(?:say|repeat|rephrase|simplify|shorten|summari[sz]e) (?:that|this|it)(?: again| more simply| in one (?:sentence|line))?',
  'shorter', 'simpler', 'briefly', 'more simply', 'in short', 'in brief', 'tl;?dr', 'eli5', 'in one (?:sentence|line)', 'in plain (?:english|words)',
  '(?:(?:can|could) (?:you|u) )?(?:give (?:me )?)?(?:an?|one|another) example', 'for example', 'like what', 'such as', 'why', 'why is that', 'why so', 'how so', 'how come',
  `(?:(?:(?:can|could) (?:you|u) )?(?:say|translate) (?:that|this|it) )?(?:in|into|to) ${LANG}`,
  // Croatian, Bosnian, Serbian
  '(?:što|šta|sto|sta) (?:to )?(?:znači|znaci)', 'kako to misliš', 'na (?:što|šta) misliš', '(?:objasni|pojasni)(?: mi)?(?: to)?(?: jednostavnije| kraće| ponovo| opet)?', 'kraće', 'jednostavnije', 'ukratko', 'na (?:hrvatskom|bosanskom|srpskom|engleskom|njemačkom)', '(?:daj(?: mi)? )?primjer', 'ponovi(?: to)?', 'zašto',
  // German
  'was (?:bedeutet|heißt|heisst|ist) das', '(?:wie|was) meinst du(?: das| damit)?', 'erklär(?:e)?(?: mir)?(?: das)?(?: einfacher| nochmal| noch mal| kurz)?', 'kürzer', 'einfacher', 'kurz gesagt', 'auf (?:deutsch|englisch)', '(?:gib mir )?ein beispiel', 'warum',
  // Spanish, French, Italian, Portuguese, Dutch, Polish
  'qué significa (?:eso|esto)', 'a qué te refieres', 'explícalo(?: más (?:simple|corto))?(?: otra vez)?', 'más (?:corto|simple|breve)', '(?:dame )?un ejemplo', 'por qué',
  "(?:qu'est-ce que )?(?:ça|cela) veut dire(?: quoi)?", "qu'est-ce que tu veux dire", 'explique(?: ça)?(?: plus simplement)?', 'plus (?:court|simple)', '(?:donne[- ]moi )?un exemple', 'pourquoi',
  'cosa (?:significa|vuol dire)(?: questo)?', 'cosa intendi', 'spiegalo(?: più semplicemente)?', 'più (?:breve|semplice)', '(?:fammi )?un esempio', 'perché',
  'o que (?:significa|quer dizer) (?:isso|isto)', 'como assim', 'mais (?:curto|simples)', '(?:me dê )?um exemplo', 'por quê',
  'wat betekent dat', 'wat bedoel je', 'korter', 'co to znaczy', 'krócej',
].join('|') + ')$', 'u')

/**
 * Words that tie a question to this work, this folder or this moment, or that ask for something to be
 * done. A question holding one is not general knowledge, so it takes the full route.
 */
const TIED = new RegExp('(?<![\\p{L}\\p{N}])(?:' + [
  // Pointing at something
  'this', 'that', 'these', 'those', 'it', 'its', 'my', 'our', 'your', 'his', 'her', 'their', 'here', 'there', 'above', 'below', 'same', 'other', 'next', 'previous', 'last', 'we', 'you', 'i',
  'ovo', 'to', 'taj', 'ova', 'ovaj', 'moj', 'moja', 'naš', 'naša', 'tvoj', 'dies', 'diese[rs]?', 'mein[e]?', 'unser[e]?', 'dein[e]?', 'esto', 'eso', 'este', 'esta', 'mi', 'nuestr[oa]', 'ça', 'cela', 'ce', 'cette', 'mon', 'ma', 'notre', 'questo', 'quello', 'mio', 'nostro', 'isto', 'isso', 'meu', 'minha', 'nosso',
  // Changes with time
  'latest', 'current', 'currently', 'today', 'tonight', 'tomorrow', 'yesterday', 'now', 'news', 'price', 'prices', 'cost', 'weather', 'forecast', 'score', 'stock', 'rate', 'recent', 'newest', 'president', 'minister', 'ceo', 'winner', 'champion', 'danas', 'sada', 'trenutno', 'zadnj\\p{L}*', 'heute', 'jetzt', 'aktuell\\p{L}*', 'hoy', 'ahora', "aujourd'hui", 'maintenant', 'oggi', 'adesso', 'hoje', 'agora',
  // The work itself
  'file', 'files', 'folder', 'project', 'code', 'build', 'app', 'test', 'tests', 'branch', 'repo', 'repository', 'log', 'logs', 'error', 'errors', 'bug', 'server', 'page', 'site', 'screen', 'button', 'commit', 'diff', 'change', 'changes', 'task', 'plan', 'status', 'progress', 'version', 'deploy', 'database', 'config', 'setting', 'settings', 'key', 'password', 'token', 'result', 'results', 'output', 'report', 'agent', 'team', 'chat', 'message', 'email', 'invoice', 'draft', 'document', 'doc', 'spreadsheet', 'deck', 'video', 'image', 'photo', 'problem', 'issue', 'wrong', 'happening', 'going', 'kod', 'datoteka', 'projekt', 'greška', 'datei', 'fehler', 'archivo', 'proyecto', 'fichier', 'projet', 'erreur', 'progetto', 'errore', 'arquivo', 'projeto', 'erro',
  // Asking for work
  'make', 'fix', 'add', 'write', 'create', 'run', 'check', 'release', 'delete', 'remove', 'send', 'post', 'publish', 'install', 'refactor', 'review', 'search', 'find', 'look', 'open', 'read', 'download', 'upload', 'push', 'merge', 'book', 'buy', 'pay', 'cancel', 'implement', 'design', 'generate', 'please', 'and then', 'then',
].join('|') + ')(?![\\p{L}\\p{N}])', 'u')

/** General questions. Each captured term must be short and free of the words above. */
const QUESTIONS: RegExp[] = [
  /^what(?:'s| is| are| was| were) (?:an? |the )?(.+?)(?: mean| stand for)?$/u,
  /^what does (.+?) (?:mean|stand for)$/u,
  /^define (.+)$/u,
  /^what(?:'s| is) the difference between (.+?) and (.+)$/u,
  /^who (?:is|was|are|were) (.+)$/u,
  /^(?:when|where) (?:is|was|did) (.+)$/u,
  /^how do you (?:say|spell) (.+?)(?: in \p{L}+)?$/u,
  /^how (?:many|much) (.+?) (?:are |is )?(?:in|there in) (.+)$/u,
  /^(?:što|šta|sto|sta) (?:je|su|znači) (.+)$/u,
  /^koja je razlika između (.+?) i (.+)$/u,
  /^ko(?:ji)? je (.+)$/u,
  /^was (?:ist|sind|bedeutet|heißt|heisst) (?:ein(?:e)? |der |die |das )?(.+)$/u,
  /^was ist der unterschied zwischen (.+?) und (.+)$/u,
  /^wer (?:ist|war) (.+)$/u,
  /^¿?(?:qué|que) (?:es|significa) (?:un[a]? |el |la )?(.+)$/u,
  /^(?:qu'est-ce qu(?:'|e )|c'est quoi |que signifie )(?:une? |le |la |l')?(.+)$/u,
  /^(?:che )?(?:cos'è|cosa è|cosa significa) (?:una? |il |la )?(.+)$/u,
  /^o que (?:é|significa) (?:uma? |o |a )?(.+)$/u,
]

/** Sums and unit conversions, the numbers written out. */
const SUMS = /^(?:(?:what(?:'s| is)|how much is) )?-?\d{1,9}(?:\.\d{1,6})? *(?:\+|-|\*|×|÷|\/|% of) *-?\d{1,9}(?:\.\d{1,6})?$|^convert -?\d{1,9}(?:\.\d{1,6})? ?°?\p{L}{1,12} (?:to|into|in) °?\p{L}{1,12}$/u
const QUESTION_WORD = /^(?:what|how much|convert)/u

const POLITE = /^(?:please|pls|molim(?: te| vas)?|bitte|por favor|s'il (?:te|vous) plaît|per favore)[, ]+|[, ]+(?:please|pls|molim(?: te| vas)?|bitte|por favor|s'il (?:te|vous) plaît|svp|per favore)$/gu

export function simpleKind(text: string): SimpleKind | null {
  const raw = text.trim()
  if (!raw || raw.length > 120 || /[\r\n]/.test(raw)) return null
  const said = raw.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'").replace(/\p{Extended_Pictographic}|️/gu, ' ')
    .replace(/[.!?…。！？\s]+$/u, '').replace(/^[¿¡\s]+/u, '').replace(/\s+/g, ' ').trim()
  if (!said) return null
  if (TALK.test(said.replace(POLITE, ''))) return 'talk'
  const bare = said.replace(POLITE, '')
  if (FOLLOWUP.test(bare)) return 'followup'
  if (SUMS.test(bare) && QUESTION_WORD.test(bare)) return 'question'
  // Paths, code, links, names of files and mentions point at something to open: never a general question.
  if (/[\\/`<>{}[\]@#$=|~;:]|\p{L}\.\p{L}|www\./u.test(said)) return null
  for (const shape of QUESTIONS) {
    const m = shape.exec(said)
    if (!m) continue
    const terms = m.slice(1).filter(Boolean)
    if (terms.every((t) => t.split(' ').length <= 5 && !TIED.test(t) && !/[,!?]|\d{3,}/.test(t))) return 'question'
    return null
  }
  return null
}

/** Past this many characters, reading a conversation again costs more than a short briefing saves. */
export const LONG_TALK = 16_000

/**
 * How a simple message runs. 'brief': the short briefing and no tools, for a conversation that is still
 * short and has no program waiting. 'follow': the program that is there (or the long conversation)
 * carries it, only lighter, because starting another would be slower. Null: the full route.
 */
export function lightTurn(text: string, at: { replied: boolean; ready: boolean; size: number }): 'brief' | 'follow' | null {
  const kind = simpleKind(text)
  if (!kind || (kind === 'followup' && !at.replied)) return null
  return at.ready || at.size > LONG_TALK ? 'follow' : 'brief'
}

/**
 * Whether the provider keeps what it has cached when effort changes between two replies of one
 * conversation. Claude Code's docs: Fable 5.1 and later, and Opus, Sonnet and Haiku 5.5 and later
 * (code.claude.com/docs/en/prompt-caching, read 22 Dec 2026). Elsewhere a change means the whole
 * conversation is read again, which is slower than thinking a little long.
 */
export function keepsCacheAcrossEffort(model: string | null | undefined): boolean {
  const m = /claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/i.exec(model || '')
  if (!m) return false
  const major = Number(m[2])
  const minor = m[3] === undefined ? 0 : Number(m[3])
  return major > 5 || (major === 5 && minor >= (m[1].toLowerCase() === 'fable' ? 1 : 5))
}

/** Goes ahead of a simple message carried by the full program, in place of the usual notes. */
export const LIGHT_NOTE = '(A short one. Answer it directly and briefly. No teammates, tools or checks are needed unless the answer truly depends on them.)\n\n'
