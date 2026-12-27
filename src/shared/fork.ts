// Choices while the work goes on: at a real fork in a job the team goes on with its favourite, the person sees the
// other ways as a small card, and a pick made late still counts. Never a question that holds the work, and never
// anything that cannot be changed afterwards: those stay with the question and permission cards.

export interface ForkOption {
  label: string
  detail?: string
  /** A picture or a page of its own, by its full path: shown on the card. */
  look?: string
  /** Of a version (shared/ways.ts): the still picture of its page, and what is not right on it after all. */
  picture?: string
  flaw?: string
}
export interface Fork {
  question: string
  options: ForkOption[]
  /** What the work goes on with. */
  favourite: number
  /** What the person picked, and when. Absent: they have not said. */
  picked?: number
  pickedAt?: number
  /** Chosen without a card, because the person said "You decide". */
  own?: true
  /** Versions to choose from by looking (shared/ways.ts). The work waits for no pick and goes on with none: `favourite` is -1.
   *  `at`: when the last one came. `name`: the file name the taken one gets. `file`: where it went. */
  ways?: { at: number; name: string; file?: string }
}

export const FORK_LIMITS = { options: 4, least: 2, open: 3, label: 60, detail: 160, question: 200 }

/** Things that cannot be changed afterwards, or need the person's yes. They are asked, never offered on the side. */
const FINAL = /\b(allow|permission|permit|approv\w*|password|passcode|sign[- ]?in|log[- ]?in|credential\w*|api key|pay(ing|ment)?|buy|purchase|order now|subscri\w*|delet\w*|erase|wipe|publish\w*|deploy to prod\w*|send (it|the|an?) |post (it|publicly)|transfer)\b/i

const line = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** A fork as an agent gave it, or a sentence for the agent saying why it is not shown. */
export function readFork(a: { question?: unknown; options?: unknown; favourite?: unknown }): Fork | string {
  const question = line(a.question, FORK_LIMITS.question)
  const options = (Array.isArray(a.options) ? a.options : [])
    .map((o): ForkOption => (o && typeof o === 'object' ? { label: line((o as ForkOption).label, FORK_LIMITS.label), detail: line((o as ForkOption).detail, FORK_LIMITS.detail) || undefined, look: line((o as ForkOption).look, 500) || undefined } : { label: line(o, FORK_LIMITS.label) }))
    .filter((o, i, all) => o.label && all.findIndex((q) => q.label.toLowerCase() === o.label.toLowerCase()) === i)
    .slice(0, FORK_LIMITS.options)
  if (!question || options.length < FORK_LIMITS.least) return 'Not shown. Give a question and two to four different options.'
  if (FINAL.test([question, ...options.flatMap((o) => [o.label, o.detail || ''])].join('\n'))) return 'Not shown. This cannot be changed afterwards, or needs the person’s yes. Ask them with your question tool and wait.'
  const f = a.favourite
  const said = typeof f === 'number' ? (f >= 1 && f <= options.length ? f - 1 : -1) : options.findIndex((o) => o.label.toLowerCase() === line(f, FORK_LIMITS.label).toLowerCase())
  return { question, options, favourite: Math.max(0, said) }
}

/** What is being worked with now: the person's pick, else the team's own. */
export const forkNow = (f: Fork): ForkOption => f.options[f.picked ?? f.favourite] || f.options[0]

/** What the agent is told of a pick, or null when it changes nothing. `was`: what it was working with until now. */
export function forkNews(f: Fork, was: number, now: number, esc: (s: string) => string): string | null {
  if (was === now || !f.options[now]) return null
  const to = f.options[now]
  return `<choice>\nThe person has now picked, for “${esc(f.question)}”: “${esc(to.label)}”${to.look ? ` (${esc(to.look)})` : ''}, not “${esc(f.options[was].label)}”, which you went on with.\nChange what rests on that choice, and only that. Everything else stays. Say in your next reply that it is done.\n</choice>`
}

/** One line for lists and the phone: which way it went. */
export const forkLine = (f: Fork): string => (f.ways && f.picked == null ? `${f.options.length} versions to choose from: ${f.question}` : f.picked == null ? `Going on with “${forkNow(f).label}” for: ${f.question}` : `You picked “${forkNow(f).label}” for: ${f.question}`)
