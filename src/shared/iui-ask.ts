// Questions an agent asks in an ordinary list, read so each can be answered where it stands, in any model's reply.
// Pure functions only, checked by scripts/checks/live97.ts. A list that only holds questions (for an interview, a
// quiz, a landlord, a help page, a letter, or quoted from somebody) is not a list the agent wants answered: it stays
// as it is. So does one that asks for a password or a key, which nobody should be led to type. In doubt it stays too.

export interface Question {
  /** Which item of the list it is. */
  at: number
  /** How the answer names it: the item's own bold words, or the question. */
  name: string
  /** Answers one click away, where the question itself says what they are. */
  picks: string[]
  /** An example the question gave, for the empty field. */
  hint?: string
}

export interface ListItem {
  /** Its own words, without what is in a list inside it. */
  text: string
  /** The bold words it starts with, if it does. */
  lead?: string
  /** The items of a list inside it. */
  options: string[]
}

/** The reader may say so to any question. */
export const YOU_DECIDE = 'You decide'

const MARK = /[?？؟]/
const OPEN = /^["“”„«»‘’‚‹›「『]/
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** What may follow a question without answering it: an example, a default, what happens otherwise. */
const AFTER = /^(?:\(|\[|e\.?g\.?|for (?:example|instance)|like |such as|if (?:not|so|you|yes|no|unsure)|otherwise|default|i(?:['’]d| would| suggest| recommend|['’]ll| will| can| assume)|my (?:guess|suggestion|default|recommendation)|ideally|a rough|rough|even a|(?:just )?(?:a )?ballpark|optional|this (?:helps|decides|affects|matters)|it (?:helps|decides|affects|matters)|that (?:helps|decides|affects|matters))/i

/** The question in an item: its last sentence with a question mark, when nothing after it is an answer. */
function questionIn(text: string): { ask: string; after: string } | null {
  const t = flat(text)
  const end = Math.max(t.lastIndexOf('?'), t.lastIndexOf('？'), t.lastIndexOf('؟'))
  if (end < 3 || (OPEN.test(t) && /["”“»«’』」]$/.test(t))) return null
  const after = t.slice(end + 1).replace(/^[\s*_)\]"”»]+/, '').trim()
  // A question and its answer is a page of answers, not a question to the reader.
  if (after && (after.length > 170 || !AFTER.test(after))) return null
  const head = t.slice(0, end + 1)
  // What is in brackets, and the full stop of "e.g.", end no sentence.
  const plain = head.slice(0, -1).replace(/[([][^()[\]]*[)\]]/g, (m) => '_'.repeat(m.length)).replace(/\b(?:e\.\s?g|i\.\s?e|z\.\s?B|approx|ca|etc|vs|incl|max|min|no|nr|dr|mrs?|ms|st)\./gi, (m) => '_'.repeat(m.length))
  const from = Math.max(...[...plain.matchAll(/[.!?？؟:;–—]\s+/g)].map((m) => m.index! + m[0].length), 0)
  return { ask: head.slice(from), after }
}

const YES_NO = /^(?:(?:and|also|or|so|ok|okay|finally|lastly|then)[,\s]+)*(?:is|are|am|was|were|do|does|did|should|shall|can|could|would|will|has|have|had|may|must|any)\b/i
const OPEN_ENDED = /\b(?:what|which|when|where|who|whom|whose|how|why)\b/i
const WORD = "[\\p{L}\\p{N}][\\p{L}\\p{N}’'.+#/&-]*"
/** "… A or B?", with A in one word if that makes sense, then in two, then in three. */
const EITHER = [0, 1, 2].map((n) => new RegExp(`(?:^|\\b(prefer|want|like|use|using|choose|pick|be|need|go with|have|in|on|by|for|with|as|to|is it|is this|is that|are you|are they|are we),?\\s+)(?:an? |the )?(${WORD}(?: ${WORD}){${n}}),? or (?:an? |the )?(${WORD}(?: ${WORD}){0,2})\\?$`, 'iu'))
const NOT_A_PICK = /^(?:more|less|fewer|so|not|no|yes|other|others|another|something else|anything else|similar|two|three|four|later|both|neither|any|it|them|that|this|maybe|else|should|is|are|do|does|would|can|will)\b/i

/** In brackets, but no answers: a condition, a remark, or how to write the answer. */
const REMARK = /^(?:if|when|unless|optional|please|with|without|incl\w*|excl\w*|and|or|but|so|as|since|because|we|i|you|your|it|this|that|these|those|the|an?|no|not|just|only|roughly|approx\w*|about|max\w*|min\w*|up to|at least|in|on|at|by|per|from|to|of|also|even|both|see|based|assuming|leave|say|skip)\b/i
const WRITTEN_AS = /^(?=.*[/.:-])(?:(?:[DTMJYAhms]{1,4}|dd|mm|yyyy|yy)[/.: -]{0,2}){2,6}$/

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const short = (l: string[]): boolean => l.length >= 2 && l.length <= 6 && l.every((x) => x.length > 0 && x.length <= 44) && new Set(l.map((x) => x.toLowerCase())).size === l.length

function picksOf(item: ListItem, q: { ask: string; after: string }): Pick<Question, 'picks' | 'hint'> {
  // The options are written under it.
  const under = item.options.map((o) => flat(o).replace(/[.;,]$/, ''))
  if (short(under) && !under.some((o) => MARK.test(o))) return { picks: under.map((o) => o.replace(/^(?:\(?[a-z0-9]\)|[A-Z]\.)\s+/, '')) }
  const inside = /[([]([^()[\]]{2,120})[)\]]/.exec(`${q.ask} ${q.after}`)?.[1]?.trim()
  const example = inside && /^(?:e\.?g\.?|for example|like|such as|ex\.|i\.e\.)[,:]?\s*(.+)$/i.exec(inside)?.[1]
  const eg = example || /^(?:e\.?g\.?|for example|for instance|like|such as)[,:]?\s*(.+?)[.)]?$/i.exec(q.after)?.[1]
  if (inside && WRITTEN_AS.test(inside)) return { picks: [], hint: `As ${inside}` }
  if (inside && !example && !REMARK.test(inside) && /\/|\bor\b|,/.test(inside)) {
    const parts = inside.split(/\s*\/\s*|\s*,\s*(?:or\s+)?|\s+or\s+/).map((x) => x.trim())
    if (short(parts) && parts.every((x) => x.split(' ').length <= 4)) return { picks: parts.map(upper) }
  }
  const hint = eg && eg.length <= 70 ? { hint: `For example ${eg.replace(/[.?!]$/, '')}` } : {}
  const ask = q.ask.replace(/\s*[([][^()[\]]*[)\]]\s*(?=\?|$)/g, '').trim()
  for (const re of EITHER) {
    const [, by, one, other] = re.exec(ask) || []
    if (!one || OPEN_ENDED.test(one) || NOT_A_PICK.test(one) || NOT_A_PICK.test(other)) continue
    // "for work or for fun"
    const two = by && other.toLowerCase().startsWith(`${by.toLowerCase()} `) ? other.slice(by.length + 1) : other
    return { picks: [upper(one), upper(two)], ...hint }
  }
  // "Do you know which …" asks for more than a yes, and "is it this, or are we …" for more than a yes or a no.
  if (YES_NO.test(ask) && !OPEN_ENDED.test(ask) && !/\bor\b(?! not\b)/i.test(ask)) return { picks: ['Yes', 'No'], ...hint }
  return { picks: [], ...hint }
}

/** The agent says it wants to know: around the list, or in it. */
const WANTS = new RegExp(
  [
    // English
    "\\bI(?:['’]?(?:ll|d)| will| would)?(?: just| only| still| also)? need\\b|\\bI have (?:a few|a couple|some|two|three|four|five|one|\\d+)\\b|\\bbefore (?:I|we)\\b|\\bso (?:that )?(?:I|we) can\\b|\\blet me know\\b|\\btell me\\b",
    "\\b(?:could|can|would) you (?:please |just |quickly )?(?:tell|share|confirm|answer|clarify|let|give)\\b|\\bplease (?:confirm|answer|tell|share|clarify|let)\\b|\\bclarif(?:y|ying|ications?)\\b|\\bfrom you\\b|\\bquestions? (?:for you|before|first|so I)\\b|\\bmy questions\\b",
    "\\bhelp me\\b|\\bonce (?:I|you)\\b|\\bneed to know\\b|\\bI(?:['’]m| am) not sure (?:about|of|which|what|how)\\b|\\bopen (?:questions|points) (?:for|before|from)\\b",
    // German, French, Spanish, Italian, Portuguese, Dutch
    "\\b(?:bevor|damit|sobald) ich\\b|\\b(?:sag|sagen Sie|verrat) (?:e )?mir\\b|\\bbrauche ich\\b|\\bich (?:brauche|habe) (?:\\p{L}+ ){0,3}(?:fragen|angaben|antworten|infos?|informationen)\\b|\\bfragen an (?:dich|sie)\\b",
    "\\bavant (?:de|que je)\\b|\\b(?:dis|dites)-moi\\b|\\bj['’]ai (?:besoin|(?:\\p{L}+ ){1,3}questions)\\b|\\bil me (?:faut|manque)\\b",
    "\\bantes de\\b|\\b(?:dime|d[ií]game)\\b|\\bnecesito\\b|\\btengo (?:\\p{L}+ ){1,3}preguntas\\b|\\bprima di\\b|\\b(?:dimmi|mi dica)\\b|\\bho (?:bisogno|(?:\\p{L}+ ){1,3}domande)\\b|\\bmi serv(?:e|ono)\\b",
    "\\bpreciso\\b|\\bme (?:diga|diz)\\b|\\btenho (?:\\p{L}+ ){1,3}perguntas\\b|\\bvoordat ik\\b|\\bik heb (?:\\p{L}+ ){0,3}(?:vragen|nodig)\\b|\\blaat (?:me|het me) weten\\b",
    // Bosnian, Croatian, Serbian, Slovenian, Polish, Czech
    "(?<!\\p{L})(?:prije nego|(?:reci|recite|javi|javite) mi|treba(?:m|ju)?(?: mi)?|imam (?:\\p{L}+ ){0,3}pitanj\\p{L}*|preden|(?:povej|povejte|sporoči|sporočite) mi|potrebujem|imam (?:\\p{L}+ ){0,3}vprašanj\\p{L}*)(?!\\p{L})",
    // Japanese, Chinese, Korean
    "教えて|確認させて|お聞き|いくつか(?:の)?(?:質問|確認)|请(?:告诉|确认|提供|回答)|需要(?:确认|了解|知道|您|你)|(?:几个|两个|三个)问题|알려\\s?주|확인이? 필요|가지 (?:질문|확인)",
    "(?<!\\p{L})(?:zanim|potrzebuję|(?:daj|dajcie) (?:mi )?znać|(?:powiedz|napisz) mi|mam (?:\\p{L}+ ){0,4}pyta(?:nia|nie|ń)|než začnu|potřebuji|mám (?:\\p{L}+ ){0,3}otáz\\p{L}+)(?!\\p{L})",
  ].join('|'),
  'iu',
)
/** A question about what the agent itself should do. "Can I cancel?" and "When should I pay?" are what anybody asks. */
const ABOUT_ME = /\b(?:want|like|need|prefer|expect|rather have) me to\b|\bfor me to\b|\bshall (?:I|we)\b|\bsoll ich\b|\bdois-je\b|\bvoulez-vous que je\b|\bveux-tu que je\b|\bquieres que\b|\bvuoi che\b|\bda li da\b|\bali naj\b/i

/** "Should I tip?" is what anybody asks too. It is about the agent's work when the agent has just spoken of itself. */
const SHOULD_I = /^(?:(?:and|also|or|so)[,\s]+)*should I\b/i
const MYSELF = /\bI(?:['’](?:m|ve|ll|d))?\b/

/** Nobody should be led to type these into a message. */
const SECRET = /\bpass(?:words?|codes?|phrases?|keys?)\b|\b(?:one-?time|verification|security|log-?in|sign-?in|access|recovery|backup|2fa|mfa|sms) (?:codes?|pins?|pass\w*|phrases?|keys?)\b|\b(?:otp|cvv|cvc|ssn)\b|\bseed phrases?\b|\b(?:private|secret|api|licen[cs]e|encryption|ssh)[- ]?keys?\b|\b(?:access|auth\w*|bearer|api|refresh|session) tokens?\b|\b(?:client|api|app) secrets?\b|\bcredentials?\b|\bcard (?:numbers?|details)\b|\bsocial security\b|\bpassport number\b|(?<!\p{L})(?:passwort|kennwort|mot de passe|contrase[nñ]a|senha|wachtwoord|lozink\p{L}*|šifr\p{L}*|gesl[oa]|hasł\p{L}*|hesl[oa])(?!\p{L})/iu
const PIN = /\bPIN\b/
/** "What is the code they texted you?" */
const SENT_CODE = /\bcodes?\b[^.?!]{0,40}\b(?:texted|text message|sms|authenticator|(?:sent|e-?mailed) (?:to )?you|you (?:just )?(?:got|get|received|receive)|(?:on|to) your phone)\b|\b(?:texted|text message|sms|authenticator|(?:4|6|8|four|six|eight)-?\s?digit)\b[^.?!]{0,40}\bcodes?\b/i

/** The questions are the thing itself: for somebody else, for practice, or already answered. */
const FOR_OTHERS =
  /\binterview|\bFAQs?\b|frequently asked|\bquiz|\bsurvey|\bquestionnaire|\btrivia|\bexam(?:s|ination)?\b|(?<!\bI(?:['’]ll|['’]d|['’]m| will| can| could| would| am| have)?(?: also| now| then| going to)? )\bask(?:ing)? (?:the|them|your|him|her|each|every|everyone|yourself|yourselves|ourselves|other|others|about|any|an?|potential|prospective|candidates?|customers?|users?|people|for)\b|\b(?:questions?|things|ones|points|what) (?:\w+ ){0,2}to ask\b|\b(?:you|they|he|she|we|one|people|buyers|users|customers|candidates|readers|visitors|guests) (?:\w+ )?(?:can|could|might|may|should|want to|would|will|often|usually|also|always) (?:\w+ )?ask\b(?! me)|\bquestions? (?:to|for|from|about|that|on|in) (?!you\b|me\b|before\b)|\bdiscussion|\bice-?breakers?|\bconversation starters?|\b(?:example|sample|practice|typical|common|good|great|useful|key|classic|usual|possible|important) (?:\w+ )?(?:questions|prompts)\b|\bprompts?\b|\bjournal|\breflect|\bthings to (?:check|consider|ask|think)|\bchecklist\b|\briddle|\bhomework|\bworksheet|\bself-?check|\bquote[sd]?\b|\b(?:asked|wrote|writes|says|said|asks)\s*:?\s*$|vorstellungsgespr|\bentretien\b|\bentrevista\b|\bcolloquio\b|\bintervju|\brazgovor za\b/i
/** The last words before the list say that it is a text for somebody else, or examples. */
const A_TEXT = /\b(?:here(?:['’]s| is| are)|this is|below is|i(?:['’]d| would) (?:send|write|say|ask|reply)|you (?:can|could) (?:send|write|say))\b.{0,60}\b(?:reply|repl(?:y|ies)|e-?mails?|messages?|letters?|notes?|drafts?|texts?|posts?|templates?|scripts?|send|write)\b|(?<!\bfor )\bexamples?\b/i
/** A letter or a mail: its greeting, its subject, or its end. */
const LETTER = /^[*_>\s]*(?:dear|to whom|subject:|re:|betreff:|objet\s?:|asunto:|oggetto:|sehr geehrte\p{L}?|liebe[rs]?|cher|chère|estimad[oa]s?|gentile|egregio|poštovan[ia]|dragi|draga|spoštovan[ia]|szanown[iya])(?!\p{L})/imu
const SIGNED = /^[*_>\s]*(?:(?:best|kind|warm|many)(?: (?:regards|wishes|thanks))?|regards|sincerely|yours(?: \p{L}+)?|thanks|thank you|cheers|mit freundlichen grüßen|viele grüße|cordialement|saludos|cordiali saluti|srdačan pozdrav|lijep pozdrav|lep pozdrav|pozdrawiam),?[*_\s]*$/imu
/** "Hi Marta," opens a letter when a letter is what the person wanted. */
const HELLO = /^[*_>\s]*(?:hi|hello|hey|hallo|bonjour|hola|ciao|bok|zdravo|živjo|cześć|dzień dobry|good (?:morning|afternoon|evening))(?!\p{L})[^\n?]{0,40}[,!][*_\s]*$/imu
const WRITING = /(?<!\p{L})(?:draft|write|compose|reply|respond|answer to|e-?mail|mail|letter|message|note|text|post|invit\p{L}+|schreib\p{L}*|écri\p{L}+|escrib\p{L}+|scriv\p{L}+|napi[sš]\p{L}*)(?!\p{L})/iu
/** The person asked for questions, so that is what they got. "Any questions?" asks for something else. */
const ASKED_FOR = /\b(?:questions?|quiz|interview|survey|faq|riddles?|prompts?|ice-?breakers?|fragen|domande|preguntas|pitanja|vpra[sš]anja)\b/i
const INVITED = /\b(?:any|your|have|got|more|ask me|clarifying|with) (?:\w+ )?questions?\b|\bask me\b|\bquestions first\b/i

/**
 * The questions in a list that its writer wants answered, or null. `around`: the message before and after the list.
 * `asked`: what the person had written, which says whether questions are what they wanted.
 */
export function readQuestions(items: readonly ListItem[], around: { before: string; after: string }, asked = ''): Question[] | null {
  if (items.length < 2 || items.length > 16) return null
  const found = items.map((item, at) => ({ item, at, q: questionIn(item.text) })).filter((x) => x.q)
  if (found.length < 2 || found.length * 5 < items.length * 3) return null
  // The line that leads up to the list says whom it is for; so does the heading above that line.
  const before = around.before.trimEnd()
  const near = `${/^#{1,6} .*$/gm.test(before.slice(-400)) ? before.slice(-400).match(/^#{1,6} .*$/gm)!.pop() : ''} ${before.split(/\n\s*\n/).pop()!.slice(-260)}`
  if (FOR_OTHERS.test(near) || (ASKED_FOR.test(asked) && !INVITED.test(asked))) return null
  if (A_TEXT.test(near.trim().split(/[.!?]\s+/).pop()!) || LETTER.test(before.slice(-700)) || SIGNED.test(around.after.slice(0, 400)) || (WRITING.test(asked) && HELLO.test(before.slice(-700)))) return null
  if (items.some((i) => SECRET.test(i.text) || PIN.test(i.text) || SENT_CODE.test(i.text))) return null
  const around500 = `${near} ${before.slice(-500)} ${around.after.trimStart().slice(0, 320)}`
  const wanted = WANTS.test(around500) || INVITED.test(asked) || found.some((x) => ABOUT_ME.test(x.q!.ask) || (SHOULD_I.test(x.q!.ask) && MYSELF.test(around500)))
  if (!wanted) return null
  return found.map(({ item, at, q }) => {
    const lead = item.lead && !MARK.test(item.lead) ? flat(item.lead).replace(/\s*[:.–—-]$/, '') : ''
    const ask = upper(q!.ask.replace(/\s*[([](?:e\.?g|for example|such as|like)[^()[\]]*[)\]]\s*(?=\?|$)/i, ''))
    return { at, name: lead && lead.length <= 48 ? lead : ask.length > 150 ? `${ask.slice(0, 146).replace(/\s+\S*$/, '')}…?` : ask, ...picksOf(item, q!) }
  })
}

export interface Reply {
  pick?: string
  more?: string
}

/** One answer in words. Something added to a pick follows it: "Yes, except on Friday". */
export function replyWords(r: Reply | undefined): string {
  const more = (r?.more || '').trim()
  if (!r?.pick) return more
  return more ? `${r.pick}${/^[,.;:!)]/.test(more) ? '' : ', '}${more}` : r.pick
}

/** All answers so far, each under the number and the name of its question. What is not answered is left out. */
export function repliesText(questions: readonly Question[], replies: Record<number, Reply>, o: { ordered: boolean; start?: number }): string {
  return questions
    .map((q) => ({ q, said: replyWords(replies[q.at]) }))
    .filter((x) => x.said)
    .map(({ q, said }) => `${o.ordered ? `${q.at + (o.start ?? 1)}.` : '-'} ${q.name}${MARK.test(q.name.slice(-1)) ? '' : ':'} ${said.replace(/\n+/g, '\n   ')}`)
    .join('\n')
}
