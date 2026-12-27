// What lifts a thing of one kind from right to the one a person keeps: a page, slides, a document to send, a report, a
// letter, a small tool, a plan, advice that rests on facts. Told once, ahead of the first request of that kind in a
// conversation, in place of the software method, and never in the briefing. Each line is here because it won a blind
// comparison of made-up jobs; what won nothing went out again.
import type { TaskProfile } from './taskfit'

export type CraftKind = 'page' | 'deck' | 'paper' | 'report' | 'letter' | 'tool' | 'plan' | 'advice'

/** Words of somebody who works on a program: an "invoice parser" is no invoice. */
const CODE = /\b(?:unit tests?|tests? (?:for|that)|parser|endpoint|api|module|refactor\w*|repo|repository|pull request|typescript|javascript|python|rust|database|migration|backend|frontend|component|function|class|regex|validation|queue|schema)\b|\.(?:tsx?|jsx?|py|rs|go|java|cs|php|rb|sql)\b/i
const MAKE = /\b(?:make|plan|build|create|write|design|draft|prepare|put together|need|want|do|help|get|give|have to|set up|turn|convert|napravi\w*|izradi\w*|napiši\w*|treba\w*|naredi\w*|mach\w*|erstell\w*|schreib\w*|brauch\w*|bau\w*|gestalt\w*)\b/i
const IS: [CraftKind, RegExp][] = [
  ['deck', /\b(?:pitch ?decks?|decks?|slides?|slideshow|presentation|powerpoint|pptx|keynote|folien|präsentation\w*|prezentacij\w*|predstavitev)\b/i],
  ['tool', /\b(?:calculator|converter|quiz|timer|tracker|generator|configurator|planner app|(?:little|small|simple|tiny) (?:app|tool|game)|mini ?app|(?:kalkulator|rechner|kalkulator)\w*)\b/i],
  ['page', /\b(?:(?:invitation|event|wedding|party|menu|order|booking|sign-?up) pages?|web ?sites?|web ?pages?|landing ?pages?|home ?pages?|one[- ]pager? (?:web|site)|online shop page|webseite\w*|internetseite\w*|web ?stranic\w*|spletn\w+ stran\w*)\b/i],
  ['report', /\b(?:reports?|evaluation|bericht\w*|auswertung\w*|izvje[šs]taj\w*|izve[šs]taj\w*|poro[čc]il\w*)\b/i],
  ['letter', /\b(?:letters?|e-?mails?|reply to|answer to (?:him|her|them)|complaint|apolog\w+|cover letter|resignation|brief(?: an)?\b(?= an| zu| f)|schreiben an|pismo|dopis)\b/i],
  ['paper', /\b(?:offers?|quotes?|quotation|estimate|invoices?|flyers?|leaflets?|brochures?|posters?|menus?|cvs?|résumés?|resumes?|certificates?|invitations?|handouts?|fact ?sheets?|one[- ]pagers?|one page (?:pdf|document|description)|(?:as|a) (?:a )?(?:pdf|word (?:file|document|doc))|docx|angebot\w*|rechnung\w*|lebenslauf|ponud\w*|letak|predra[čc]un\w*)\b/i],
  ['plan', /\b(?:(?:make|create|write|need|want|give|help)\b[^.?!\n]{0,40}\b(?:plan|checklist|itinerary|to-?do list|schedule)\b|plan (?:my|our|a|the)\b[^.?!\n]{0,60}\b(?:party|wedding|trip|move|holiday|birthday|event|visit|festival|weekend))\b/i],
]
const ADVICE = /\b(?:worth (?:it|the)|should (?:i|we)|is it (?:better|worth|cheaper|sensible)|which (?:one|is better|should)|what would (?:it|that|you)|with sources|lohnt|isplati|se splača)\b/i

/** The kind of thing asked for, or undefined: work on code, a question about the app itself, a thing to be changed only. */
export function craftOf(text: string, p?: Pick<TaskProfile, 'kind' | 'coding' | 'noEdit' | 'film' | 'size' | 'visual'>): CraftKind | undefined {
  const t = String(text || '').replace(/```[\s\S]*?```/g, ' ').slice(0, 6_000)
  if (p && (p.coding || p.noEdit || p.film || p.kind === 'bug' || p.kind === 'technical' || p.kind === 'review' || p.kind === 'talk' || p.kind === 'resume' || p.visual === 'fault' || p.visual === 'match')) return undefined
  if (t.trim().split(/\s+/).length < 4) return undefined
  const makes = MAKE.test(t)
  // What comes first in the request is what is wanted: "a report as a PDF" is a report, "a calculator for my website" a tool.
  let best: CraftKind | undefined, at = Infinity
  if (makes) for (const [k, re] of IS) { const m = re.exec(t); if (m && m.index < at - (k === 'page' && best === 'tool' ? 40 : 0)) { best = k; at = m.index } }
  if (best && !(CODE.test(t) && best !== 'page' && best !== 'deck' && best !== 'tool')) return best
  if (best || CODE.test(t)) return undefined
  return p?.kind === 'research' || ADVICE.test(t) ? 'advice' : undefined
}

const START = 'A first version of this is usually right and ordinary. What makes it the one a person keeps:'

const TEXT: Record<CraftKind, string> = {
  page: `- Decide first, in one sentence each: who opens it and where (mostly a phone), what they want to know in the first five seconds, and what would make them want to come. The first screen, on the phone too, answers all three: what it is, when and where, what it costs, and one button that does the thing (a call, a mail with subject and text already filled in). A picture never pushes any of that out: it stands beside or behind it, or comes after.
- One large picture of this very business or occasion, drawn by you in SVG: a real scene with depth and light from one side, made of few large shapes and one detail that is theirs alone, not of hundreds of small parts, not an icon and not a grey stand-in. It sets the palette; the page is warm or bold where the business is.
- As long as the matter is. An invitation, a notice or a thank-you is one or two screens: what the person said, in their voice, the way to answer, and nothing made up around it. For a business comes after the facts what the visitor asks next: how it goes, what is included, who it is for, how to get there, what happens after they write. Answer from what the person told you and what is true of the thing anywhere; never invent a promise, a name, a review or a rule. What only the owner knows goes into your message, not on the page.
- Write like the owner talks to a guest, in whole short sentences that make one want to go; not a list of data repeated twice.
- Marks of machine-made pages: three equal cards, small capitals above every heading, numbered sections, pills and badges, a cream page with a serif and terracotta, a dark one with neon, emoji as icons, large empty bands.
- Look at the first screen at 1280 and at 390 wide, then at the whole. Is anything empty, cut, cold or said twice? Repair that.`,
  deck: `- It is spoken, not read. One slide, one thing the listener shall believe, said in the title as a full claim; the picture or figure under it proves it. Text from 18 points up, figures large, nothing a person at the back has to guess.
- Order by the listener's doubts, not by the notes: what it is in one plain sentence, why it hurts now, how it works, proof that it works already, what one unit earns, who else tries, how big, who you are, what you want and what it buys. The strongest proof comes early. As many slides as minutes, at most; the hard question they always ask gets a slide behind the end.
- The first slide says in one line what you do, the last one stays on the screen: what you ask for, what it brings by when, and how to reach you.
- Show real things: the process drawn as it is, a chart with the point marked in it, a quote large. Vary the layout from slide to slide within one look; fill the slide, no lower half left empty, no boxes with a single word in them.
- What to say stands in the notes of each slide, in spoken sentences, with the time.
- Reconcile every figure with the others and say in your message which one a sharp listener will attack, with the answer.
- Look at every slide as a picture at the size of a thumbnail: can the claim still be read? A slide has one size and one theme: nothing to check for phones or dark mode.`,
  paper: `- It goes out in the person's name, so it looks like a house with taste made it: one typeface in few sizes, one colour, a letterhead worth keeping, wide margins, figures lined up, the amount or the date that matters largest. It fits the page asked for with air left, and nothing sits alone at the bottom.
- Written for the one who gets it: they see at once what they get, what it costs or means, when, and what to do to say yes. Each item in words a layman understands, with what is included.
- It binds the person, so it says only what they said: no term, date until which it holds, way of paying, number or promise that they did not give, not even the usual one. What such a paper mostly has and theirs lacks goes into your message, as a line or two ready to paste in. Never a gap or a bracket in the paper itself.
- In the language the reader speaks; when that is not sure, the language of the request, and the other one beside it.
- Bring what is needed to send it: two or three sentences to go with it, ready to paste.
- Print it to PDF, look at the page as a picture, and read every figure once more against the request.`,
  report: `- The first page alone is enough: the finding as the headline, three or four figures that matter, the one chart that shows it, and what to do. Everything after it is there for the one who asks why.
- Say what it means, not what the table says: what changed, since when, what it is worth in money a year, what is likely behind it and how sure that is. Check the tempting wrong reading (a season, a missing week, an average that hides two opposite things) and say so in one line where it matters.
- Each recommendation has a doer, a date, what it brings in figures, and how to see that it worked. Two or three, the first one first. What must be decided or found out is a short list to go through together.
- Charts carry the point: a title that says it, direct labels, the moment that matters marked, the other lines quiet, colours that stay the same for the same thing. Small ones side by side instead of one crowded one.
- Made to be looked at: a clear grid, a colour with a meaning, figures large, short paragraphs; no page half empty, no table of everything unless it is at the back.
- Recalculate each figure in the text from the file, by a program. Then look at every page as a picture.`,
  letter: `- Settle first what the reader has to feel and do after reading, and what they will answer to each sentence. Begin with what matters to them, not with the writer.
- A hard letter names the mistake plainly and once, without an excuse, and says what happens now with day and hour. An offer is concrete and complete, and the no to the rest comes with its true reason in one sentence, without "unfortunately" and without a threat. Nothing that can be used against the writer: no admission beyond the facts, no promise the writer did not give you.
- In the writer's own voice, as a decent person speaks: short, warm where it is due, no phrases that fit every letter ("we apologise for any inconvenience", "your satisfaction is important to us"). Shorter than you think; read it once aloud.
- Ready to go: as a letter with sender, date, subject and room to sign, in a file that opens in Word, and the same text for a mail. No brackets to fill where a sentence can do without.
- In your message, short: the one or two things to know before sending, what to say when he calls, and how far to go if he says no.`,
  tool: `- The answer is there before anything is touched: sensible starting values, a result at once, and it changes while the person moves. No button to calculate, no form to get through.
- Ask what people know about themselves in their words ("about twice a week, for half a year"), not what the formula needs. Say the result as advice in one sentence with the money saved, then show the others beside it so that they believe it, and where it tips over.
- Think through the odd cases before writing: never, daily, a break, the edge of a validity, a discount that does not count for one of them. A program checks a table of cases against a second calculation of your own.
- It looks like it belongs to that place: one bold idea from its world, large touch areas, the result in sight while the thumb moves the control, nothing below it that nobody asked for.
- Works with a finger, a keyboard and in 360 pixels; opened by itself and set into another page.
- Look at it on the phone with three different answers.`,
  plan: `- A plan is used standing in a kitchen: what to do, by whom, by when, to tick off. Make it a file to print or to open on the phone, one look at the top (day, guests, money, who knows), then the weeks before, then the day by the hour with names, then shopping with amounts worked out for the number of guests, then the money adding up to the budget with something left over.
- Think of what goes wrong with this very thing: rain, the secret getting out, who fetches the guest of honour and under what pretext, toilets, shade, power, neighbours, what has to be kept apart in the kitchen, how somebody in a wheelchair gets in. Put the answer where it belongs in the plan, not in a list of warnings.
- Take decisions, so that the person only has to change what does not fit; mark the two or three only they can take, at the top, with a day.
- Real amounts and real prices, looked up where they matter and marked as estimates.
- Bring what is needed next: the text of the invitation, ready to send.
- It fits on two pages and looks like something one hangs on the fridge. Look at it as a picture.`,
  advice: `- The first two sentences are the answer for this very case: yes, no or it depends on what, with the figure that decides it. Then the few figures as a table: what it costs, what comes back, what is left each year, best and worst case.
- Calculate with the person's own numbers, show the way in one line each, and say which assumption moves the result most. Try the opposite once: when would it be wrong?
- Rules, prices and support as they are today, at the authority itself, with the date and the deadline; say what has ended. A link stands right at the claim, and it leads to the page that says it.
- What a decent adviser would add: what to do first because it is cheap or cannot wait, what to ask the tradesman, what to have in hand before signing.
- As long as one screen and a half. What was checked and what could not be found: one line.`,
}

/** The note itself, without the frame round it. */
export const craftNote = (kind: CraftKind): string => `${START}\n${TEXT[kind]}`
