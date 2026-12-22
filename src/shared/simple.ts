// Which messages need no long thinking: a greeting, a short general question, a small follow-up to the
// last reply. Such a message goes to one agent with light effort and no team ceremony (hub send).
//
// It is an allow list of whole messages, not a guess about length. "yes, do it", "fix it" and
// "release it" are short and carry heavy work, so nothing matches by being short. Anything not listed
// takes the full route, which costs a little time; the other mistake costs the work.

export type SimpleKind = 'talk' | 'question' | 'followup'

/** A word of praise ahead of thanks: "nice, thank you", "super, hvala". */
const PRAISE = '(?:nice|awesome|great|ok(?:ay)?|cool|super|perfect|perfekt|brilliant|amazing|klasse|toll|odlično)'
/** Thanks that could also be a go-ahead when the last reply asked something. */
const COULD_APPROVE = /(?<![\p{L}])(?:ok|okay|super|perfect|perfekt|nice|great|good|awesome|cool|klasse|toll|odlično|brilliant|amazing|works|helps|worries)(?![\p{L}])/u

/** Thanks, greetings and goodbyes. "ok", "great", "yes" are not here: each can be a go-ahead. */
const TALK = new RegExp('^(?:' + [
  // English
  '(?:hi|hey|hello|hiya|yo)(?: there| all| team| claude)?', 'good (?:morning|afternoon|evening|night)', 'morning', 'how are you(?: doing)?(?: today)?', 'are (?:you|u) there', '(?:you|u) there',
  `(?:got it,? |${PRAISE},? )?(?:thank you|thanks|thank u|thx|tnx|ty)(?: so much| a lot| very much| again| claude| team| all)?(?:,? (?:that|it) (?:helps|helped|worked))?`, 'many thanks', 'cheers', 'bye', 'goodbye', 'see (?:you|ya)(?: later| tomorrow)?',
  '(?:good|great|nice) (?:job|work)', 'well done', 'no worries', 'lol', '(?:ha){2,4}',
  // Croatian, Bosnian, Serbian
  'bok', 'ćao', 'cao', 'zdravo', 'pozdrav', 'dobro jutro', 'dobar dan', 'dobra večer', 'dobro veče', 'laku noć', 'kako si', `(?:${PRAISE},? )?(?:hvala|fala)(?: ti| vam)?(?: puno| lijepa| najljepša)?`,
  // German, Spanish, French, Italian, Portuguese
  'hallo', 'servus', 'guten (?:morgen|tag|abend)', 'gute nacht', `(?:${PRAISE},? )?danke(?: schön| sehr| dir)?`, 'vielen dank', 'tschüss', "wie geht(?:'s| es dir)",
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

/**
 * Questions with a closed form: what is a or an X, what does X mean, define, the difference between
 * two things. "What is broken", "what was deleted" and "ko je obrisao bazu" have none: a question that
 * could be about the work takes the full route. So does one about anything that is not in TECH below.
 */
const TERMS: RegExp[] = [
  /^what(?:'s| is) an? (.+)$/u,
  /^what does (.+?) (?:mean|stand for)$/u,
  /^define (?:an? )?(?!the )(.+)$/u,
  /^what(?:'s| is) the difference between (.+?) and (.+)$/u,
  /^(?:što|šta|sto|sta) (?:znači|znaci) (.+)$/u,
  /^koja je razlika između (.+?) i (.+)$/u,
  /^was ist eine? (.+)$/u,
  /^was (?:bedeutet|heißt|heisst) (?:ein(?:e)? |der |die |das )?(.+)$/u,
  /^was ist der unterschied zwischen (.+?) und (.+)$/u,
  /^(?:qué|que) es un[a]? (.+)$/u,
  /^(?:qué|que) significa (?:un[a]? |el |la )?(.+)$/u,
  /^(?:qu'est-ce qu'une? |c'est quoi une? )(.+)$/u,
  /^que signifie (?:une? |le |la |l')?(.+)$/u,
  /^(?:che )?(?:cos'è|cosa è) (?:un[a]? |un')(.+)$/u,
  /^(?:che )?cosa significa (?:una? |il |la )?(.+)$/u,
  /^o que é uma? (.+)$/u,
  /^o que significa (?:uma? |o |a )?(.+)$/u,
]
/** How to say or spell something, and how many of one unit are in another: up to four words. */
const PHRASES: RegExp[] = [
  /^how (?:do (?:you|i)|would you) (?:say|spell) (.+?)(?: in \p{L}+)?$/u,
  /^how many (seconds|minutes|hours|days|weeks|months|bytes|meters|metres|feet|inches|grams|ounces) (?:are (?:there )?)?in (?:an? |one )?((?:leap )?(?:minute|hour|day|week|month|year|decade|century|kilobyte|megabyte|gigabyte|meter|metre|kilometer|mile|foot|yard|kilogram|pound))$/u,
  /^kako se (?:kaže|kaze) (.+?)(?: na \p{L}+)?$/u,
  /^wie sagt man (.+?)(?: auf \p{L}+)?$/u,
]
/**
 * The only things a definition is quick for. A list of dangers always misses the next symptom or legal
 * term, so this lists what is safe instead: programming and computing words with no health, law or money
 * sense of their own (not "port of entry", "terminal", "injection", "lease", "IP" or "TIA"). Not listed
 * means the full route, which only costs a little time.
 */
const TECH = new Set([
  'abstraction', 'algorithm', 'annotation', 'api', 'array', 'ascii', 'assembler', 'async', 'asynchronous', 'await', 'bandwidth', 'bash', 'binary', 'binary search', 'binary tree', 'bit', 'boilerplate', 'boolean', 'breakpoint', 'browser', 'buffer', 'bundler', 'byte', 'bytecode',
  'cache', 'caching', 'callback', 'cdn', 'checksum', 'cli', 'closure', 'compiler', 'concurrency', 'constant', 'cookie', 'coroutine', 'cors', 'cpu', 'cron', 'crud', 'csrf', 'css', 'csv', 'currying', 'daemon', 'deadlock', 'debugger', 'decorator', 'dependency', 'deque', 'design pattern', 'devops', 'dictionary', 'dns', 'docker', 'dom', 'encapsulation', 'encryption', 'endpoint', 'enum',
  'firewall', 'flexbox', 'framework', 'ftp', 'function', 'functor', 'garbage collection', 'garbage collector', 'gateway', 'generator', 'generics', 'git', 'gpu', 'graphql', 'grpc', 'gui', 'hash', 'hash table', 'hashing', 'hashmap', 'heap', 'heuristic', 'hexadecimal', 'html', 'http', 'https', 'hypervisor', 'ide', 'idempotency', 'idempotent', 'immutability', 'imap', 'integer', 'interface', 'iterator',
  'java', 'javascript', 'jit', 'json', 'jwt', 'kernel', 'kubernetes', 'lambda', 'latency', 'library', 'linked list', 'linker', 'linter', 'linux', 'load balancer', 'lockfile', 'markdown', 'memoization', 'microservice', 'microservices', 'middleware', 'monad', 'monoid', 'monolith', 'monorepo', 'mutex', 'mvc', 'namespace', 'nginx', 'nosql', 'oauth', 'oop', 'operating system', 'orm',
  'parser', 'pipeline', 'pixel', 'pointer', 'polyfill', 'polymorphism', 'postgres', 'promise', 'python', 'queue', 'race condition', 'ram', 'raster', 'rebase', 'recursion', 'redis', 'refactoring', 'regex', 'regexp', 'rest', 'router', 'runtime', 'rust', 'sdk', 'semaphore', 'semver', 'serverless', 'shader', 'singleton', 'smtp', 'socket', 'sql', 'sqlite', 'ssd', 'ssh', 'ssl', 'stack', 'state machine', 'struct', 'subnet', 'svg', 'syscall',
  'tcp', 'tdd', 'template', 'tensor', 'thread', 'throughput', 'tls', 'toml', 'transpiler', 'tree', 'trie', 'tuple', 'typescript', 'udp', 'ui', 'unicode', 'uri', 'url', 'uuid', 'ux', 'variable', 'vector', 'viewport', 'virtual machine', 'vpn', 'wasm', 'webassembly', 'webhook', 'websocket', 'wifi', 'xml', 'xss', 'yaml',
  // The same things as Bosnian, German, Spanish, French, Italian and Portuguese speakers write them.
  'algoritam', 'algoritmo', 'algorithme', 'algorithmus', 'kompajler', 'compilador', 'compilateur', 'compilatore', 'varijabla', 'funkcija', 'funktion', 'función', 'fonction', 'funzione', 'função', 'petlja', 'schleife', 'bucle', 'boucle', 'rekurzija', 'rekursion', 'recursión', 'pokazivač', 'zeiger', 'puntero', 'puntatore', 'ponteiro', 'pointeur', 'preglednik', 'datenbank', 'betriebssystem', 'verschlüsselung', 'schnittstelle',
])
/** An article ahead of a term, as in "the difference between a stack and a queue". */
const ARTICLE = /^(?:an?|the|ein(?:e[mnr]?)?|der|die|das|une?|una|uma?|le|la|el|il) /

/** "What is DNS": an abbreviation needs no article. Read from the words as typed, in capitals. */
const ACRONYM = /^[Ww](?:hat(?:'s| is)|HAT IS) (?!(?:UP|DOWN|LEFT|DUE|NEW|ON|OFF|OUT|OPEN|DONE|PROD)\b)([A-Z]{2,6})\s*\??$/

/**
 * Health, law, money and safety. A message holding one is never light, and neither is a short word about
 * a reply that did. It is a second net: it cannot name everything, and definitions do not rely on it (TECH).
 */
const GRAVE = new RegExp('(?<![\\p{L}])(?:' + [
  // Health
  'dos(?:e|es|age|ing|is)(?![\\p{L}])', 'doz[aeiu]', 'medic', 'medik', 'drugs?(?![\\p{L}])', 'symptom', 'simptom', 'diagnos', 'dijagnoz', 'disease', 'illness', 'treatment', 'therap', 'terap', 'antidot', 'overdos', 'lethal', 'letal', 'toxic', 'poison', 'pregnan', 'trudno', 'schwanger', 'ibuprofen', 'paracetamol', 'aspirin', 'warfarin', 'insulin', 'vaccin', 'vakcin', 'cjepiv', 'impf', 'potassium', 'kalium', 'blood', 'krv', 'blut', 'pain', 'fever', 'cancer', 'stroke', 'udar', 'heart(?![\\p{L}])', 'surgery', 'allerg', 'suicid', 'infection', 'seizure', 'sepsis', 'anaesth', 'anesth', 'health', 'zdravlj', 'gesundheit', 'krankheit', 'bolest', 'lijek', 'liječ', 'lijec', 'doctor', 'doktor', 'arzt', 'mg(?![\\p{L}])',
  // Symptoms, conditions and body, as people name them
  'ljekar', 'lekar', 'pharmacist', 'apotheker',
  'biops', 'benign', 'malign', 'metasta', 'tumou?r', 'lesion', 'lump', 'rash(?:es)?(?![\\p{L}])', 'stool', 'urin', 'chest(?![\\p{L}])', 'breast', 'breath', 'bleed', 'nause', 'vomit', 'diarr', 'constipat', 'dizz', 'faint', 'headache', 'migraine', 'ache[sd]?(?![\\p{L}])', 'stomach', 'swell', 'swollen', 'numb(?:ness)?(?![\\p{L}])', 'cough', 'itch(?:y|ing)?(?![\\p{L}])', 'cyst(?![\\p{L}])', 'ulcer', 'hernia', 'fractur', 'concussion', 'paraly', 'tremor', 'palpit', 'hypertens', 'hypotens', 'hypoglyc', 'hypotherm', 'diabet', 'asthma', 'covid', 'hiv(?![\\p{L}])', 'mri(?![\\p{L}])', 'ecg(?![\\p{L}])', 'inr(?![\\p{L}])', 'an(?:a)?emi', 'dementia', 'alzheimer', 'parkinson', 'epilep', 'autis', 'adhd', 'depress(?:ion|ive)', 'anxi(?:ety|ous)', 'bipolar', 'schizo', 'abortion', 'miscarr', 'contracep', 'menstru', 'menopaus', 'kidney', 'liver(?![\\p{L}])', 'lungs?(?![\\p{L}])', 'thyroid', 'cholester', 'glucose', 'troponin', 'platelet', 'ha?emoglobin', 'opioid', 'antibiot', 'antidepress', 'steroid', 'amoxicillin', 'pills?(?![\\p{L}])', 'vitamin', 'thromb', 'pneumon', 'mening', 'melena',
  'bol(?:i|e|ovi|ova|ove|u|om)?(?![\\p{L}])', 'grud', 'prs(?:a|im|ima)(?![\\p{L}])', 'stolic', 'mokra', 'krvar', 'mučnin', 'mucnin', 'povraća', 'povraca', 'proljev', 'proliv', 'dijare', 'osip', 'svrb', 'kašalj', 'kasalj', 'kašlj', 'temperatur(?:a|u|om)(?![\\p{L}])', 'groznic', 'vrtoglav', 'nesvjest', 'nesvest', 'otek', 'otok(?![\\p{L}])', 'glavobolj', 'stomak', 'želud', 'zelud', 'jetr', 'bubre', 'pluć', 'pluc', 'mozak', 'mozg', 'srce', 'srca', 'srčan', 'srcan', 'pritisak', 'tlak', 'šećer', 'rak(?![\\p{L}])', 'astm', 'alerg', 'trnj', 'utrnu', 'grč(?:evi)?(?![\\p{L}])', 'upal', 'pr(?:i)?jelom', 'aritm', 'bruf', 'andol',
  'stuhl', 'druck', 'brust', 'schmerz', 'übelkeit', 'erbrechen', 'durchfall', 'ausschlag', 'juck', 'husten', 'fieber', 'schwindel', 'ohnmacht', 'atem', 'atmen', 'atmung', 'herz(?!lich)', 'leber', 'niere', 'lunge', 'gehirn', 'magen', 'bauch', 'krebs', 'geschwür', 'schlaganfall', 'entzünd', 'schwell', 'taubheit', 'krampf', 'lähm', 'zucker',
  'dolor', 'dolore', 'douleur', 'sangr', 'sangue', 'fiebre', 'febbre', 'fièvre', 'febre', 'embaraz', 'enceinte', 'incinta', 'grávid',
  // Law
  'attorney', 'solicitor', 'accountant',
  'evict', 'custod', 'probate', 'alimony', 'bail(?![\\p{L}])', 'felony', 'misdemean', 'subpoena', 'affidavit', 'indict', 'injunction', 'defam', 'libel', 'slander', 'negligen', 'tort(?![\\p{L}])', 'foreclos', 'bankrupt', 'insolven', 'inheritance', 'divorc', 'deport', 'asylum', 'arraign', 'perjur', 'fraud', 'theft', 'assault', 'parole(?![\\p{L}])', 'probation', 'summons', 'warrant', 'indemni', 'arbitrat', 'trespass', 'easement', 'intestate', 'escrow', 'garnish', 'repossess', 'sue[sd]?(?![\\p{L}])', 'suing', 'severance', 'murder', 'manslaughter', 'homicide',
  'ovrh', 'deložacij', 'iseljenj', 'presud', 'optužnic', 'krivič', 'nasljed', 'naslijed', 'razvod', 'alimentacij', 'skrbni', 'starateljst', 'stečaj', 'stecaj', 'uhićen', 'hapšen', 'pritvor', 'sudsk', 'sud(?:u|a|om)?(?![\\p{L}])', 'odvjetni', 'advokat', 'punomoć', 'otpremnin',
  'klage', 'räumung', 'mahn', 'haftung', 'haftbefehl', 'anwalt', 'gericht', 'urteil', 'bußgeld', 'scheidung', 'erbschaft', 'insolvenz', 'pfändung', 'abmahnung', 'einspruch', 'widerruf', 'vollmacht', 'unterhalt', 'zwangs', 'abfindung',
  'desahucio', 'desalojo', 'sfratto', 'despejo', 'avocat', 'abogad', 'avvocat', 'advogad',
  'law', 'legal', 'illegal', 'statute', 'contract', 'notice', 'penalt', 'fines?(?![\\p{L}])', 'tax', 'vat(?![\\p{L}])', 'lien(?![\\p{L}])', 'liabil', 'copyright', 'gdpr', 'court', 'lawsuit', 'visa', 'permit', 'regulat', 'complian', 'zakon', 'ugovor', 'kazn', 'porez', 'pdv', 'otkaz', 'tužb', 'tuzb', 'kündig', 'frist', 'steuer', 'gesetz', 'vertrag', 'strafe', 'recht', 'délai', 'impôt', 'impuesto', 'imposta', 'imposto',
  // Money
  'money', 'loan', 'mortgage', 'interest', 'invest', 'insur', 'refund', 'salar', 'wage', 'bank', 'pay(?:s|ment|ments|roll|able)?(?![\\p{L}])', 'fees?(?![\\p{L}])', 'deposit', 'credit', 'debit', 'debt', 'pric', 'cost', 'budget', 'stocks?(?![\\p{L}])', 'crypto', 'bitcoin', 'pension', 'kredit', 'kamat', 'plać', 'novac', 'novca', 'cijen', 'geld', 'zins', 'gehalt', 'miete', 'usd', 'eur(?:o|os)?(?![\\p{L}])', 'gbp', 'chf', 'bam(?![\\p{L}])', 'dollar',
  // Safety
  'safe(?:ty|ly)?(?![\\p{L}])', 'unsafe', 'danger', 'hazard', 'weapon', 'guns?(?![\\p{L}])', 'explos', 'fire(?![\\p{L}])', 'electric', 'voltage', 'chemical', 'siguran', 'sigurn', 'opasn', 'sicher', 'gefahr', 'gefähr',
].join('|') + ')|[€$£]', 'u')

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
  if (SUMS.test(bare) && QUESTION_WORD.test(bare)) return GRAVE.test(bare) ? null : 'question'
  // Paths, code, links, names of files and mentions point at something to open: never a general question.
  if (/[\\/`<>{}[\]@#$=|~;:]|\p{L}\.\p{L}|www\./u.test(said)) return null
  if (GRAVE.test(said)) return null
  const short = ACRONYM.exec(raw)
  if (short) return TECH.has(short[1].toLowerCase()) ? 'question' : null
  for (const shape of PHRASES) {
    const m = shape.exec(said)
    if (m) return m.slice(1).filter(Boolean).every((t) => t.split(' ').length <= 4 && !TIED.test(t) && !/[,!?]|\d{3,}/.test(t)) ? 'question' : null
  }
  for (const shape of TERMS) {
    const m = shape.exec(said)
    if (m) return m.slice(1).filter(Boolean).every((t) => TECH.has(t.replace(ARTICLE, ''))) ? 'question' : null
  }
  return null
}

/** Code in a reply: backticks, a source file's name, or words only programming uses. */
const CODE = /`|[\p{L}\p{N}_-]\.(?:tsx?|[cm]?jsx?|py|rs|go|java|kt|rb|php|cpp|cs|swift|json|ya?ml|toml|s?css|html|vue|svelte|sql|sh|ps1)(?![\p{L}\p{N}])|(?<![\p{L}])(?:compiler|codebase|repository|typecheck|stack trace|exit code|endpoint|pnpm|npm|pull request|null pointer|typescript|javascript|python)(?![\p{L}])/iu

/**
 * Whether a short follow-up may be quick. Advice can be worded endlessly, so this does not look for the
 * words that would make it unsafe (graveTalk does, as a second net): it asks that the reply is about code,
 * or that what it answered was itself a quick question. Anything else takes the full route.
 */
export const mayFollow = (reply: string, asked: string): boolean => CODE.test(reply.slice(-4000)) || simpleKind(asked) === 'question'

/** Past this many characters, reading a conversation again costs more than a short briefing saves. */
export const LONG_TALK = 16_000

/**
 * How a simple message runs. 'brief': the short briefing and no tools, for a conversation that is still
 * short and has no program waiting. 'follow': the program that is there (or the long conversation)
 * carries it, only lighter, because starting another would be slower. Null: the full route.
 */
export function lightTurn(text: string, at: { replied: boolean; ready: boolean; size: number; asked?: boolean; grave?: boolean; follows?: boolean }): 'brief' | 'follow' | null {
  const kind = simpleKind(text)
  if (!kind || (kind === 'followup' && (!at.replied || at.grave || !at.follows))) return null
  // "Ok thanks" after "Shall I delete it?" may be the go-ahead, and after advice it may be more than thanks.
  if (kind === 'talk' && (at.asked || at.grave) && COULD_APPROVE.test(text.toLowerCase())) return null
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

/** Whether words are about health, law, money or safety. */
export const graveSubject = (text: string): boolean => GRAVE.test(text.slice(-4000).toLowerCase())

/** A reply that tells the person to see someone, or warns them off something. */
const ADVISES = /(?<![\p{L}])(?:(?:see|visit|consult|contact|call|ask|tell|speak (?:to|with)|talk (?:to|with)|check with) (?:a |an |your |the )?(?:[\p{L}-]+ ){0,2}?(?:someone|somebody|gp|physician|nurse|vet|dentist|therapist|specialist|professional|advis[eo]r|expert|electrician|mechanic|helpline|hotline|ambulance|police)(?![\p{L}])|(?:seek|get) (?:urgent |immediate |emergency |professional )?(?:help|advice|care|attention)|call (?:999|911|112|an ambulance)|go to (?:the |an? )?(?:er|a&e|hospital|emergency)|get (?:it|that|this|them) (?:checked|looked at|seen)|(?:would not|wouldn't|should not|shouldn't|do not|don't|never|avoid) (?:tak(?:e|ing)|mix(?:ing)?|combin(?:e|ing)|driv(?:e|ing)|touch(?:ing)?|sign(?:ing)?|wait(?:ing)?)|javi se|obrati se|potraži (?:pomoć|savjet)|zovi (?:hitnu|112|194)|idi (?:odmah )?(?:kod|u bolnicu)|nemoj (?:uzimati|miješati|potpisivati|čekati)|geh(?:e|en sie)? (?:damit )?(?:sofort )?(?:zum|zur|zu einem|zu einer|ins krankenhaus)|wende(?:n sie)? (?:dich|sich) an|such(?:e|en sie)? (?:dir |sich )?(?:hilfe|rat)|lass (?:das|es|dich)(?: \p{L}+){0,4}? (?:untersuchen|prüfen|anschauen|checken)|nicht (?:zusammen )?(?:einnehmen|unterschreiben))(?![\p{L}])/iu

/** A reply that waits for a yes before it acts. */
const ASKS_GO = /(?<![\p{L}])(?:(?:reply|say|type|write|answer)(?: with)? ["'“*`]*(?:ok|okay|yes|go|confirm)|say the word|(?:your|the) (?:ok|okay|go-ahead|approval|confirmation)|(?:shall|should) i|(?:want|would you like) me to|soll ich|(?:da li|želiš li|hoćeš li|hoćete li) da|(?:reci|napiši|javi) (?:da|ok)|sag(?: einfach| mir)? (?:ja|ok|bescheid))(?![\p{L}])/iu

/** A reply after which nothing short goes light: a grave subject, advice to see someone, or a request for a go-ahead. */
export const graveTalk = (reply: string): boolean => {
  const end = reply.slice(-4000)
  return graveSubject(end) || ADVISES.test(end) || ASKS_GO.test(end)
}

/** Goes ahead of a message asked again with "Think longer", after its quick reply. */
export const THINK_NOTE = '(The person asked you to think longer about this. Answer it again, afresh and with care, and correct your quick reply above where it was wrong or thin.)\n\n'

/** Goes ahead of a simple message carried by the full program, in place of the usual notes. */
export const LIGHT_NOTE = '(A short one. Answer it directly, at the length it needs: a translation or a repeat is given whole. No teammates, tools or checks are needed unless the answer truly depends on them.)\n\n'
