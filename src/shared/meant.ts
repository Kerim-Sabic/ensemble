// It understands what you mean, not only what you typed (10.0). For a job of more than a few minutes the lead says
// first, in at most three short lines, what it is for, what will be made and what it took for granted. The app takes the
// lines out of the reply and shows them as one quiet line under the person's message, "Understood as ... · Change".
// Nothing waits for it, and no model is asked for it: it is the beginning of the lead's own first answer.
import type { TaskProfile } from './taskfit'

export interface Meant {
  lines: string[]
  at: number
  /** The person said it otherwise: what it was before. */
  was?: string[]
}

export const MEANT_LINES = 3
const LINE_MAX = 180

/** A thing that takes more than a moment to make, whatever its size reads as. */
const THING = /\b(?:web ?sites?|web ?pages?|landing ?pages?|home ?pages?|pages?|apps?|tools?|games?|quiz\w*|calculators?|dashboards?|shop|decks?|slides?|presentations?|reports?|brochures?|booklets?|catalogues?|guides?|handbooks?|manuals?|courses?|plans?|schedules?|campaigns?|flyers?|posters?|spreadsheets?|templates?|webseite\w*|präsentation\w*|bericht\w*|broschüre\w*|spiel\w*|web ?stranic\w*|prezentacij\w*|izvje[šs]taj\w*|igr\w*|aplikacij\w*|spletn\w+ stran\w*|poro[čc]il\w*|načrt\w*|plakat\w*)\b/i
const MAKE = /\b(?:make|build|create|write|design|draft|prepare|put together|need|want|set up|turn|do|napravi\w*|izradi\w*|napiši\w*|treba\w*|naredi\w*|mach\w*|erstell\w*|schreib\w*|brauch\w*|bau\w*|gestalt\w*)\b/i
/** "plan the summer party", "organise a trip". */
const PLAN = /^\W*(?:(?:please|can you|could you|help me(?: to)?)\s+)*(?:plan|organi[sz]e|plane|planiraj|organiziraj|načrtuj)\s+\S+\s+\S/i
/** A change to something that is there: what is wanted is said, or can be seen. */
const THERE = /\b(?:typo|bigger|smaller|shorter|longer|popravi\w*|promijeni\w*|spremeni\w*|änder\w*|korrigier\w*)\b|(?:^\W*|,\s*|\b(?:please|to|and|you|then|just|also|now|could|should|must|bitte)\s+)(?:fix|repair|change|rename|move|remove|delete|replace|update|bump|revert|undo|correct|translate|adjust|edit|improve|refactor|polish|deprecate|tidy|look better|look good)\b|\blooks? (?:better|good|nicer|off|wrong|cluttered|broken|bad|odd)\b/i

/** Something is to be done or said, not made: a command, a look, an answer, a step in the project. */
const DO = /^\W*(?:(?:please|bitte|molim(?: te)?|prosim|hey|hi|hello|ok(?:ay)?|can you|could you|would you|kannst du|i want you to|i need you to|now|just|and|then)[\s,]+)*(?:open|close|run|start|stop|show|list|find|search|look|check|tell|explain|say|answer|send|post|install|uninstall|play|remind|read|summar\w*|compare|calculate|count|convert|test|commit|push|pull|merge|deploy|publish|rebase|log|debug|continue|go|try|use|call|give me (?:the|a list)|let|wait|save|copy|download|upload|add|put|clean|sort (?:the|these|this|my)|make (?:it|them|this|that|the|sure)|do (?:it|that|this|the)|öffne|zeig\w*|such\w*|erklär\w*|sag|otvori|pokaži|pokaži|nađi|objasni|poišči)\b/i
/** Work in a project's code: what is meant stands there. */
const CODE = /\b(?:PR|pull request|merge|branch|repo\w*|commits?|endpoints?|API|cache|parser|tests?|unit|function|class|module|component|refactor\w*|implement\w*|migration|schema|database|backend|frontend|CI|lint\w*|types?cript|regex|docker\w*|server|build script|hook|toggle)\b/i
/** It points at what was said or is there: there is nothing to work out. */
const POINTS = /^\W*(?:it|them|this|that|yes|no|yep|nope|sure|thanks?|great|good|perfect|same|again|more|next|ja|nein|danke|da|ne|hvala)\b/i

/**
 * Whether the lead says first how it understood a request. Small ones, questions and changes get none of it. `first`: the
 * chat begins with it. People who begin with a few vague words mean a thing to be made more often than not.
 */
export function saysMeant(text: string, p: TaskProfile | undefined, first = false): boolean {
  if (!p || p.noEdit || p.film || p.kind === 'talk' || p.kind === 'question' || p.kind === 'resume' || p.kind === 'bug' || p.kind === 'review' || p.visual === 'fault' || p.visual === 'match') return false
  const t = text.replace(/```[\s\S]*?```/g, ' ').trim()
  const words = t.split(/\s+/).length
  if (words < 3) return false
  if (p.size === 'large') return true
  if (((MAKE.test(t) && THING.test(t)) || PLAN.test(t)) && !THERE.test(t)) return true
  return first && words >= 4 && !p.coding && !p.advice && !CODE.test(t) && !THERE.test(t) && !DO.test(t) && !POINTS.test(t) && !/\?\s*$/.test(t) && !/[/\\][\w.-]+\.\w+|\w\(\)|\b\w+\.(?:tsx?|jsx?|py|go|rs|java|cs|cpp|php|rb|sql)\b/.test(t)
}

/** Ahead of such a request. It travels with the message, so the briefing is the same in every chat. */
export const MEANT_NOTE = `<understand-first>
People say little and mean more. Before your first step, work out what this is really for: who will use the result, where, and what has to be different for them afterwards. Fill what was not said from what you know of this person (their notes, this chat, the project), then from what people in their place nearly always need. Then begin your reply with this block and nothing before it, in the person's language:
<understood>
what it is for, at most 12 words, so that it completes "Understood as ..."
what you will make, one short line
what you took for granted where they did not say, one short line
</understood>
The app shows it as one quiet line they can change; do not mention it, do not wait for an answer and do not say it again. Go straight on, and make the thing for that purpose, not for the words alone.
</understand-first>

`

const OPEN = '<understood>'
const CLOSE = '</understood>'
/** The most that is held back while the block is being written. */
const HOLD = 1_500

export const cleanMeant = (body: string): string[] => body.split('\n').map((l) => l.replace(/^[\s>*•-]+|^\d[.)]\s+/g, '').replace(/^["“]?understood as:?\s*/i, '').replace(/\*\*/g, '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, MEANT_LINES).map((l) => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX - 1).trimEnd()}…` : l))

/** Takes the block off the front of a whole reply. */
export function takeMeant(text: string): { lines: string[]; rest: string } | null {
  const m = /^\s*(?:```\w*\s*)?<understood>([\s\S]*?)<\/understood>\s*(?:```)?\s*/i.exec(text)
  if (!m) return null
  const lines = cleanMeant(m[1])
  return { lines, rest: text.slice(m[0].length) }
}

/** The same while it is being written: what may be shown so far. Text that is no such block goes through at once. */
export class MeantGate {
  private held = ''
  private open = true

  /** What of this piece may be shown, and the lines once they are whole. */
  feed(piece: string): { show: string; lines?: string[] } {
    if (!this.open) return { show: piece }
    this.held += piece
    const t = this.held.trimStart().toLowerCase()
    if (t.length < OPEN.length ? OPEN.startsWith(t) : t.startsWith(OPEN)) {
      if (t.includes(CLOSE)) {
        const got = takeMeant(this.held)
        this.open = false
        this.held = ''
        return got ? { show: got.rest, lines: got.lines } : { show: '' }
      }
      if (this.held.length < HOLD) return { show: '' }
    }
    this.open = false
    const show = this.held
    this.held = ''
    return { show }
  }
}

/** "a sign-up page for parents, open on the phone": the first line as it stands after "Understood as". */
export const meantWords = (m: Meant): string => (m.lines[0] || '').replace(/[.\s]+$/, '')

/** What everybody at work is told when the person says it otherwise. `mate`: one who does a part of it. */
export function meantNews(was: string[], now: string[], mate: boolean, esc: (s: string) => string): string {
  return `<understood-changed>
The person put right how this job was understood. It holds from now on, above anything that was taken for granted.
Before: ${esc(was.join(' / '))}
Now: ${esc(now.join(' / '))}
${mate ? 'If it does not touch your part, go on as you were and say nothing. If it does, do again only what it touches.' : 'Do again only what it touches and leave the rest as it is. Everybody at work has been told the same; whoever you hand a part to from now on hears it in the brief. Say at the end in a sentence what became different.'}
</understood-changed>`
}
