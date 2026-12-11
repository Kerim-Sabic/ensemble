// Rewire: goes through every note of a library and makes the brain better organised.
//
//   1. Places every note in a lobe, from what it says (the embedding vectors the index already has),
//      smoothed by what it links to, the folder it sits in and its type and tags. Without vectors
//      the same is done from words.
//   2. Groups notes into topics (clusters of meaning and links), names each from the notes' own
//      words and gives it a colour that stays the same from one Rewire to the next.
//   3. Finds better connections: the closest notes a note does not link to yet, with a reason;
//      near-identical notes; links that point at notes nobody wrote.
//   4. Keeps each note's strongest neighbours (the "wiring") so search can use them.
//
// Nothing here edits a note, except acceptLinks and undoLinks at the end of the file: those append
// [[links]] after the person said yes, and take exactly those lines back out.
// No model is called and nothing leaves the computer.

import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  CortexAcceptResult,
  CortexResortOptions,
  CortexResortPlacement,
  CortexResortProgress,
  CortexResortRegion,
  CortexResortReport,
  CortexResortSuggestion,
  CortexResortTopic,
  CortexUndoResult,
} from '../shared/cortex-types'
import { Resolver } from './links'
import { noExt, parseNote } from './parse'
import { SqliteDb } from './sqlite'
import { hashBytes, isStop, plain } from './text'

// ───────────── colours ─────────────

function hslHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x]
  const m = l - c / 2
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v + m)) * 255).toString(16).padStart(2, '0')).join('')
}

/** Relative luminance of a hex colour (WCAG). */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const lin = (v: number): number => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
}

/** Contrast ratio of two hex colours (WCAG). */
export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/**
 * A colour of one hue that reads on a white page and on a near-black one alike: its luminance is
 * set between the two (at 0.2 it has more than 4:1 against both), so the same hex serves both themes.
 */
export function tone(hue: number, sat = 0.62, lum = 0.2): string {
  let lo = 0.08
  let hi = 0.92
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2
    if (luminance(hslHex(hue, sat, mid)) < lum) lo = mid
    else hi = mid
  }
  return hslHex(hue, sat, (lo + hi) / 2)
}

/** Topic colours: one ring of sixteen hues, then a quieter ring between them. */
export const TOPIC_COLOURS: { hex: string; hue: number }[] = [
  ...Array.from({ length: 16 }, (_, i) => ({ hue: (8 + i * 22.5) % 360, hex: tone((8 + i * 22.5) % 360, 0.66, 0.2) })),
  ...Array.from({ length: 16 }, (_, i) => ({ hue: (19.25 + i * 22.5) % 360, hex: tone((19.25 + i * 22.5) % 360, 0.4, 0.15) })),
]
const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

// ───────────── the lobes ─────────────

export interface Lobe {
  key: string
  /** The name the brain view places by (graph/brain/anatomy.ts finds the lobe from a word in it). */
  region: string
  /** What goes there, in plain words. */
  meaning: string
  color: string
  /** A note's own brain_region that has one of these words is this lobe. */
  match: string[]
  /** What notes of this lobe sound like: compared with a note's meaning. */
  phrases: string[]
  /** Words that point to this lobe when they are in a note. */
  words: string[]
  /** Folder names and tags that point to it. */
  folders: string[]
  /** Values of a note's `type` that point to it. */
  types: string[]
}

const list = (s: string): string[] => s.split(/\s+/).filter(Boolean)

export const LOBES: Lobe[] = [
  {
    key: 'prefrontal',
    region: 'Prefrontal cortex (plans, decisions and projects)',
    meaning: 'Plans, decisions and projects',
    color: tone(222, 0.7),
    match: ['prefrontal', 'frontal', 'executive'],
    phrases: [
      'A project plan with goals, milestones, owners and next steps.',
      'A decision record: the options that were considered, what was decided and why.',
      'The roadmap and the priorities for the next quarter.',
      'Strategy, objectives and key results for the business.',
      'Tasks, to-dos and deadlines for a project that is under way.',
      'A launch plan with its scope, timeline and risks.',
      'Goal: ship by the end of the quarter. Milestones: 1) scope agreed, 2) first version, 3) launch. An owner and next steps for each.',
      'Decision: we will go with option B. Options considered: A, B and C. Why: lower risk and lower cost. Revisit in six months.',
    ],
    words: list('project plan planning roadmap milestone goal decision decide decided strategy priority objective deadline launch scope backlog sprint task quarter risk option tradeoff proposal initiative timeline deliverable okr owner'),
    folders: list('project plan planning roadmap goal okr decision strategy initiative backlog task todo sprint launch idea'),
    types: list('project plan decision goal roadmap strategy task idea okr initiative proposal'),
  },
  {
    key: 'temporal',
    region: 'Temporal lobe (knowledge, sources and reference)',
    meaning: 'Knowledge, sources and reference',
    color: tone(152, 0.6),
    match: ['temporal', 'semantic'],
    phrases: [
      'A summary of a book, an article or a research paper, and what its author found.',
      'Reference notes: facts, definitions and the explanation of a concept.',
      'A source, with its citations, its evidence and the date it was read.',
      'Background knowledge and theory about a subject.',
      'An encyclopedia-style overview of a topic and its history.',
      'The key ideas and quotes from a lecture, a course or a podcast.',
      'Summary. The author argues that this is so. Key ideas: first, second, third. Evidence: a study found it. My takeaways.',
      'Definition: the term means this. It was first described long ago. Related concepts, and examples of each.',
    ],
    words: list('source reference research study paper book article author published citation evidence according finding summary definition concept theory fact history overview glossary chapter quote researcher experiment'),
    folders: list('knowledge source reference research reading book article paper literature wiki concept glossary library learning course study resource clipping highlight zettelkasten encyclopedia fact'),
    types: list('source reference research book article paper concept definition literature quote fact summary wiki neuron clipping'),
  },
  {
    key: 'parietal',
    region: 'Parietal lobe (data, systems and how things work)',
    meaning: 'Data, systems and how things work',
    color: tone(188, 0.7),
    match: ['parietal'],
    phrases: [
      'Technical architecture: how the components of the system, its database and its API fit together.',
      'Metrics, numbers and measurements in a table, and what they show.',
      'A specification of how a feature or a mechanism works under the hood.',
      'An analysis of data, with figures, percentages and benchmarks.',
      'The configuration, infrastructure and deployment of software.',
      'Financial figures: revenue, costs and unit economics.',
      'Architecture. The service reads from the queue, writes to the database and exposes an API endpoint. Schema: id, created_at, status.',
      'Metric, January, February, March. Conversion 3.1%, 3.4%, 3.9%. Median latency 120 ms. Revenue and cost per unit.',
    ],
    words: list('data system architecture database api server schema metric measure benchmark latency pipeline code function config deploy infrastructure table query index percent revenue cost spreadsheet integration component module version performance algorithm cache endpoint throughput'),
    folders: list('data system architecture engineering tech technical code dev development infrastructure infra api database metric analytics spec devops software stack integration finance number'),
    types: list('system spec architecture data metric dataset api schema technical analysis report benchmark'),
  },
  {
    key: 'language',
    region: 'Language areas (writing and communication)',
    meaning: 'Writing and communication',
    color: tone(272, 0.6),
    match: ['language', 'broca', 'wernicke'],
    phrases: [
      'The draft of a blog post or an essay, with a headline and an opening hook.',
      'An email or a message written to a customer or to an audience.',
      'Marketing copy, taglines and messaging in the tone of voice of the brand.',
      'The script for a video, a talk or a podcast.',
      'An issue of the newsletter, or social media posts that are ready to publish.',
      'Notes on how to word an announcement or a pitch.',
      'Subject: a quick update. Hi everyone, I am writing to share some news with you. Thank you for reading. Best regards.',
      'Headline options. Draft: the opening paragraph hooks the reader, then comes the story, then the call to action.',
    ],
    words: list('draft write writing wrote post essay email newsletter headline copy tone voice audience message script story pitch announce announcement publish blog wording paragraph subject hook caption reply outreach tagline press reader'),
    folders: list('writing draft blog post content copy newsletter email essay marketing messaging script social outreach communication press publishing story speech'),
    types: list('draft post essay email newsletter script copy content announcement pitch letter story blog'),
  },
  {
    key: 'hippocampus',
    region: 'Hippocampus (journals, meetings and events)',
    meaning: 'Journals, meetings and events',
    color: tone(38, 0.8),
    match: ['hippocamp', 'episodic'],
    phrases: [
      'A daily journal entry about what happened today and how it went.',
      'Meeting notes: who attended, the agenda, what was discussed and the action items.',
      'A log of events in the order they happened, with dates.',
      'A weekly review: what went well, what did not, and what comes next.',
      'Notes from a call or a conversation on a particular day.',
      'A diary entry with personal reflections on the day.',
      'Attendees: three of us. Agenda: two points. Notes: we discussed both. Action items: one each. Next meeting on Tuesday.',
      'Today I woke up early and worked all morning. In the afternoon I met a friend. I felt tired but glad. Tomorrow I want to rest.',
    ],
    words: list('today yesterday tomorrow meeting attendee agenda minutes discussed call standup retro retrospective journal diary morning evening week happened felt action monday tuesday wednesday thursday friday saturday sunday recap'),
    folders: list('journal daily diary log meeting minutes event calendar weekly monthly standup retro retrospective chat conversation history timeline periodic'),
    types: list('journal daily meeting log event diary minutes standup retro retrospective weekly call session chat conversation'),
  },
  {
    key: 'limbic',
    region: 'Limbic system (people and relationships)',
    meaning: 'People and relationships',
    color: tone(342, 0.66),
    match: ['limbic', 'cingulate'],
    phrases: [
      'The profile of a person: who they are, their role and how we know them.',
      'Notes about a customer or a client and the relationship with them.',
      'Contact details and the background of a colleague, a friend or a partner.',
      'A persona that describes a typical user, what they need and how they feel.',
      'The team: who does what, and how people work together.',
      'Notes about a company or an organisation we deal with, and who is there.',
      'Role: head of operations at the company. We met at a conference. Prefers short emails. Has two children. We last spoke in March.',
      'Who they are, what they care about, what frustrates them, and how best to work with them.',
    ],
    words: list('person people team customer client contact friend family colleague manager founder investor partner relationship birthday met role works phone persona stakeholder interview profile likes prefers hired teammate'),
    folders: list('people person contact team customer client crm family friend partner investor stakeholder company org organization relationship network persona user candidate hiring'),
    types: list('person people contact customer client company organization team persona stakeholder investor partner lead profile'),
  },
  {
    key: 'visual',
    region: 'Visual cortex (design and media)',
    meaning: 'Design and media',
    color: tone(302, 0.58),
    match: ['visual', 'occipital'],
    phrases: [
      'Visual design: the layout, colours, typography and spacing of a screen.',
      'A brand identity with a logo, a colour palette and fonts.',
      'A storyboard or a shot list for a video or a film.',
      'Mockups and wireframes of a user interface.',
      'Notes on images, illustrations, animation and other media assets.',
      'Sound design, music and audio for a production.',
      'Palette: deep blue, warm sand and a coral accent. Typeface: a geometric sans for headings. Grid, spacing and icon style.',
      'Shot 1: wide, sunrise over the water. Shot 2: close-up of the hands. The music swells. Cut to the logo.',
    ],
    words: list('design layout colour color typography font logo brand visual image video film photo illustration animation mockup wireframe screen interface icon palette composition frame shot camera render storyboard sound music audio'),
    folders: list('design media image video photo brand branding ui ux art asset film graphic visual mockup wireframe creative animation audio music sound illustration moodboard typography'),
    types: list('design media video film image mockup wireframe brand moodboard asset storyboard animation photo audio'),
  },
  {
    key: 'cerebellum',
    region: 'Cerebellum (skills, playbooks and how-tos)',
    meaning: 'Skills, playbooks and how-tos',
    color: tone(98, 0.62),
    match: ['cerebell'],
    phrases: [
      'A step-by-step guide on how to do something.',
      'A playbook: the repeatable method to follow, with its rules and examples.',
      'A checklist to run through every time.',
      'A tutorial that teaches a skill or a technique.',
      'A standard operating procedure, or a runbook for a recurring job.',
      'Lessons learned, and tips for doing this better next time.',
      'Step 1: open the settings. Step 2: choose the option. Step 3: confirm. If it fails, try again. Tips and common mistakes.',
      'Checklist before you start: this is ready, that is checked, the last thing is done.',
    ],
    words: list('step how guide tutorial playbook checklist procedure process method technique practice workflow instruction first then finally tip rule principle framework exercise drill recipe runbook lesson'),
    folders: list('playbook howto guide skill tutorial procedure process sop runbook checklist recipe method framework practice workflow manual lesson tip technique instruction'),
    types: list('playbook howto guide skill tutorial procedure process sop runbook checklist recipe method framework workflow lesson technique'),
  },
  {
    key: 'brainstem',
    region: 'Brainstem (admin, templates and routines)',
    meaning: 'Admin, templates and routines',
    color: tone(18, 0.6),
    match: ['brainstem', 'brain stem'],
    phrases: [
      'A template to copy when starting a new note.',
      'Administration: accounts, subscriptions, invoices and renewals.',
      'An index, or a table of contents, that links to other notes.',
      'A daily or weekly routine, and the chores that come round again.',
      'The setup, the settings and the housekeeping of the workspace.',
      'Policies, legal paperwork and the records to keep.',
      'Template. Title, date, summary: fill in each field, then delete this line.',
      'Renewal dates and amounts: the domain renews in May, the insurance in June. Invoice number, paid on, receipt kept in the folder.',
    ],
    words: list('template placeholder routine recurring renewal invoice receipt password account license licence subscription policy settings setup install backup maintenance admin paperwork tax insurance bill billing contents'),
    folders: list('template admin meta archive config setting setup attachment index moc home dashboard routine habit housekeeping legal account billing invoice receipt policy utility misc'),
    types: list('template admin index moc dashboard routine config policy invoice receipt form home hub archive meta'),
  },
  {
    key: 'association',
    region: 'Association cortex (cross-cutting, everything else)',
    meaning: 'Cross-cutting, everything else',
    color: tone(215, 0.14),
    match: ['association'],
    phrases: [],
    words: [],
    folders: [],
    types: [],
  },
]
const ASSOCIATION = LOBES.length - 1

/** The lobe a region name belongs to ('prefrontal', 'temporal'…), or null for a region of the library's own. */
export function lobeKeyOf(region: string): string | null {
  const r = region.toLowerCase()
  return LOBES.find((l) => l.match.some((k) => r.includes(k)))?.key ?? null
}

/** Every phrase the lobes are recognised by, in a fixed order: embed these, then hand the vectors to prototypesFrom. */
export function lobePhrases(): string[] {
  return LOBES.flatMap((l) => l.phrases)
}

/** The vectors of lobePhrases(), grouped by lobe. */
export function prototypesFrom(vectors: Float32Array[]): Float32Array[][] {
  const out: Float32Array[][] = []
  let at = 0
  for (const l of LOBES) {
    out.push(vectors.slice(at, at + l.phrases.length))
    at += l.phrases.length
  }
  return out
}

// ───────────── the notes ─────────────

export interface OrgNote {
  /** Relative to the library, forward slashes. */
  path: string
  /** The file name without .md: what a [[link]] to it says. */
  title: string
  folder: string
  type?: string
  tags: string[]
  /** The note's own brain_region, when it has one. */
  region?: string
  headings: string[]
  aliases: string[]
  /** The text without frontmatter and without Markdown marks, cut to a few thousand characters. */
  body: string
  /** What its [[links]] say (the titles it points to), kept apart from the running text. */
  linkText: string
  /** Notes this one links to (paths), each once, never itself. */
  links: string[]
  /** Link targets that match no note, as written. */
  missing: string[]
  /** Hash of the file's bytes. */
  hash: string
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.obsidian', '.cortex', '.trash'])
const NOT_A_NOTE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|mp3|wav|m4a|ogg|flac|mp4|webm|mov|mkv|pdf|canvas|base|excalidraw|zip|csv|json)$/i

/** Every note file of a library, as paths relative to it. Folders that start with a dot are the library's own. */
export function notePaths(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string, rel: string): void => {
    let ents: fs.Dirent[]
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name)
      } else if (e.name.toLowerCase().endsWith('.md')) out.push(rel ? `${rel}/${e.name}` : e.name)
    }
  }
  walk(root, '')
  return out.sort()
}

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v) || undefined

/** The text as plain words, and apart from it the words of its [[links]]: those are titles, and titles say nothing about what is a name. */
function plainBody(body: string): { text: string; linked: string } {
  const linked: string[] = []
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\\?\|([^\]]*))?\]\]/g, (_m, target: string, alias?: string) => {
      linked.push(alias || target.split('/').pop() || target)
      return ' '
    })
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_`>#|~=]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 6000)
  return { text, linked: linked.join(' ').slice(0, 2000) }
}

/** Reads notes into what Rewire needs. Pure: the files are given, nothing is read from disk. */
export function notesOf(files: { path: string; raw: string | Buffer }[]): OrgNote[] {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const resolver = new Resolver(sorted.map((f, id) => ({ id, lpath: noExt(f.path).toLowerCase() })))
  return sorted.map((f, id) => {
    const buf = typeof f.raw === 'string' ? Buffer.from(f.raw, 'utf8') : f.raw
    const p = parseNote(f.path, buf.toString('utf8'))
    const lpath = noExt(f.path).toLowerCase()
    const links = new Set<string>()
    const missing = new Set<string>()
    for (const l of p.links) {
      if (NOT_A_NOTE.test(l.target)) continue
      const hit = resolver.resolve(l.target, lpath)
      if (hit === null) missing.add(l.target.replace(/\.md$/i, ''))
      else if (hit !== id) links.add(sorted[hit].path)
    }
    const tagProp = p.props.tags ?? p.props.tag
    const tags = new Set<string>()
    for (const t of Array.isArray(tagProp) ? tagProp : tagProp ? tagProp.split(/[,\s]+/) : []) {
      const clean = t.replace(/^#/, '').trim()
      if (clean) tags.add(clean)
    }
    for (const m of p.body.matchAll(/(?:^|\s)#([\p{L}][\p{L}\p{N}_/-]{1,40})/gu)) tags.add(m[1])
    const base = f.path.slice(f.path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
    return {
      path: f.path,
      title: base,
      folder: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '',
      type: one(p.props.type)?.toLowerCase(),
      tags: [...tags],
      region: one(p.props.brain_region)?.trim() || undefined,
      headings: p.headings,
      aliases: p.aliases,
      ...((b) => ({ body: b.text, linkText: b.linked }))(plainBody(p.body)),
      links: [...links],
      missing: [...missing],
      hash: hashBytes(buf),
    }
  })
}

// ───────────── giving way, and stopping ─────────────

export class RewireCancelled extends Error {
  constructor() {
    super('Rewire was stopped.')
    this.name = 'RewireCancelled'
  }
}

export interface RewireHooks {
  progress?: (p: CortexResortProgress) => void
  /** True once the person stopped it: the work ends at the next pause and nothing is returned. */
  cancelled?: () => boolean
  /** Longest stretch of work before other things get a turn, in ms. Default 12. */
  sliceMs?: number
  /** For measuring: called as each step ends, with what it took. */
  timing?: (step: string, ms: number) => void
}

/** Lets other work run when a slice of time is used up, and ends the job when it was stopped. */
function pacer(hooks: RewireHooks): () => Promise<void> | void {
  const slice = hooks.sliceMs ?? 12
  let last = performance.now()
  return () => {
    if (performance.now() - last < slice) return
    return new Promise<void>((resolve, reject) =>
      setImmediate(() => {
        last = performance.now()
        if (hooks.cancelled?.()) reject(new RewireCancelled())
        else resolve()
      }),
    )
  }
}

/** Reads every note of a library from disk, giving way as it goes. */
export async function readLibrary(root: string, hooks: RewireHooks = {}): Promise<OrgNote[]> {
  const pause = pacer(hooks)
  const paths = notePaths(root)
  const files: { path: string; raw: Buffer }[] = []
  for (let i = 0; i < paths.length; i++) {
    try {
      files.push({ path: paths[i], raw: fs.readFileSync(path.join(root, paths[i])) })
    } catch {
      /* gone while reading */
    }
    if (i % 25 === 0) {
      hooks.progress?.({ phase: 'reading', done: i, total: paths.length, message: 'Reading your notes' })
      await pause()
    }
  }
  if (hooks.cancelled?.()) throw new RewireCancelled()
  return notesOf(files)
}

// ───────────── words ─────────────

const NOISE = new Set(
  list(
    // The commonest little words of German, Spanish, French, Italian, Portuguese and Dutch: notes are not all in English.
    'der die das und ist nicht mit den dem des ein eine einer eines auch auf fur für von sich wie wir sie ich aber oder wenn dass nach bei noch nur zum zur uber über wird sind war hat haben kann mehr als aus ' +
      'los las una uno del que por para con sin sobre pero como más mas este esta estos estas son fue hay muy tambien también entre cuando donde desde hasta sus nos qué ' +
      'les des une dans pour avec sur pas plus que qui est sont cette ces aux mais ou où donc car par nous vous ils elles leur être avoir fait très ' +
      'gli della delle dello degli nel nella con per che non sono come anche più questo questa quello essere ' +
      'uma dos das não nao com por para que mais como mas foi são sao tem pelo pela isso esta este ' +
      'het een van en dat niet met voor zijn aan ook als bij maar naar dan nog wel deze dit door over ' +
      // Inflected German ("neuen", "allen", "diesem"), more Spanish, and Bosnian/Croatian/Serbian: a word like these linking two notes says nothing.
      'neu neue neuen neuer neues neuem alle allen aller alles andere anderen anderer anderes diese diesen dieser dieses diesem jede jeden jeder jedes jedem einen einem einer sein seine seinen seiner ihre ihren ihrer ihr euch werden wurde wurden worden wird sein sind waren ware kein keine keinen keiner sowie bereits zwischen unter gegen ohne durch dann damit weil doch schon immer wieder jetzt hier dort sehr viel viele vielen gibt geht gehen geben machen mussen mussen konnen sollen soll muss kann ganz gut gute guten erste ersten letzte letzten naechste ' +
      'nuevo nueva nuevos nuevas todo toda todos todas otro otra otros otras cada esto eso ese esa esos esas ser estar esta estan tiene tienen hacer hace puede pueden asi aqui ahora siempre nunca hay segun durante antes despues mismo misma mismos otro primer primera ultimo ultima ' +
      'nov nova novo novi nove novih ovaj ova ovo ovi ove ovih taj ta ti te tih ovdje ovde tamo tu mora moraju moram trebaju trebati mogu mozes moze mozemo biti bio bila bili bile bilo budu bude jesu jeste nije nisu nismo niste smo ste sam sa preko poslije nakon prije izmedu zbog jer ali ili ako kada dok nego vec jos samo svi sve svaki svaka svako svakog drugi druga drugo druge nekoliko bez kroz medu protiv prema oko uz uvijek nikad nikada sada onda koji koja koje kojih kojim kojeg ciji sto sta nesto nista netko niko svatko dobro dobra dobar prvi prva prvo zadnji zadnja ' +
      'note notes md http https www com org net todo tbd etc also new one two three like may much many via per yes see day time thing things way lot really still even well back good first next last without within around another every each either rather quite maybe never always often might must shall let lets going done doing put take taken come came say says said look looks set kind sort part number example',
  ),
)

/** A word cut to the form that counts: plurals folded, nothing clever. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 4 && /(?:[sxz]|ch|sh)es$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1)
  return w
}

// Each spelling is worked out once: notes repeat their words.
const spelt = new Map<string, string | null>()

/** The words of a text that carry meaning, as [the form that counts, the word as written]. */
function tokens(text: string): [string, string][] {
  const out: [string, string][] = []
  for (const raw of text.split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || raw.length > 32) continue
    let s = spelt.get(raw)
    if (s === undefined) {
      // Numbers, dates and colour codes are not words.
      const w = /^\d/.test(raw) || (/^[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(raw) && (/\d/.test(raw) || new Set(raw.toLowerCase()).size <= 2)) ? '' : plain(raw)
      s = !w || isStop(w) || NOISE.has(w) ? null : stem(w)
      if (spelt.size > 200_000) spelt.clear()
      spelt.set(raw, s)
    }
    if (s !== null) out.push([s, raw])
  }
  return out
}

interface Terms {
  /** Weight of each word in the note, title words counting most. */
  w: Map<string, number>
  /** Pairs of words that stand side by side in the title, for two-word names. */
  pairs: string[]
  /** Words of the title, aliases and tags: what the note is called. */
  head: Set<string>
}

function termsOf(n: OrgNote, display: Map<string, Map<string, number>>): Terms {
  const count = new Map<string, number>()
  const head = new Set<string>()
  const add = (text: string, weight: number, isHead: boolean, running: boolean): string[] => {
    const seq: string[] = []
    for (const [s, raw] of tokens(text)) {
      count.set(s, (count.get(s) || 0) + weight)
      if (isHead) head.add(s)
      seq.push(s)
      // Only running text says whether a word is a name: titles and headings capitalise everything.
      if (!running) continue
      let d = display.get(s)
      if (!d) display.set(s, (d = new Map()))
      d.set(raw, (d.get(raw) || 0) + 1)
    }
    return seq
  }
  add(n.title, 3, true, false)
  const pairs: string[] = []
  let before: string | null = null
  for (const raw of n.title.split(/[^\p{L}\p{N}]+/u)) {
    if (!raw) continue
    const now = tokens(raw)[0]?.[0] ?? null
    if (before && now && before !== now) pairs.push(`${before} ${now}`)
    before = now
  }
  const leaf = n.folder.slice(n.folder.lastIndexOf('/') + 1)
  before = null
  for (const raw of leaf.split(/[^\p{L}\p{N}]+/u)) {
    if (!raw) continue
    const now = tokens(raw)[0]?.[0] ?? null
    if (before && now && before !== now) pairs.push(`${before} ${now}`)
    before = now
  }
  for (const a of n.aliases) add(a, 2, true, false)
  for (const t of n.tags) add(t.replace(/[/_-]+/g, ' '), 2, true, false)
  for (const h of n.headings) add(h, 1.5, false, false)
  add(n.folder.replace(/[/_-]+/g, ' '), 1, false, false)
  add(n.body, 1, false, true)
  add(n.linkText, 1, false, false)
  const w = new Map<string, number>()
  for (const [s, c] of count) w.set(s, 1 + Math.log(c))
  return { w, pairs, head }
}

/** A word the way people write it most: "Northwind" keeps its capital, "pricing" stays small. */
function shown(s: string, display: Map<string, Map<string, number>>): string {
  const forms = display.get(s)
  if (!forms) return s
  // Count each spelling; a capital that only ever opens a title or a sentence does not make a name.
  const lower = new Map<string, { n: number; caps: number; raw: string }>()
  for (const [raw, n] of forms) {
    const k = raw.toLowerCase()
    const had = lower.get(k) || { n: 0, caps: 0, raw: k }
    had.n += n
    if (raw !== k) {
      had.caps += n
      had.raw = raw
    }
    lower.set(k, had)
  }
  const best = [...lower.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))[0]
  if (best[1].caps / best[1].n < 0.8 || best[1].n < 2) return best[0]
  // SHOUTED words are shown as a name, not shouted.
  return best[1].raw.length > 4 && best[1].raw === best[1].raw.toUpperCase() ? best[1].raw.charAt(0) + best[1].raw.slice(1).toLowerCase() : best[1].raw
}

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

// ───────────── who is close to whom ─────────────

const K = 12

interface Near {
  /** For note i, its K closest notes: idx[i*K + r], or -1. */
  idx: Int32Array
  /** How close, 0 to 1. */
  sim: Float32Array
}

const emptyNear = (n: number): Near => ({ idx: new Int32Array(n * K).fill(-1), sim: new Float32Array(n * K) })

function keep(near: Near, i: number, j: number, s: number): void {
  // Insert into i's list, which is kept best first.
  const base = i * K
  if (s <= near.sim[base + K - 1] && near.idx[base + K - 1] >= 0) return
  let r = K - 1
  while (r > 0 && (near.idx[base + r - 1] < 0 || near.sim[base + r - 1] < s)) {
    near.idx[base + r] = near.idx[base + r - 1]
    near.sim[base + r] = near.sim[base + r - 1]
    r--
  }
  near.idx[base + r] = j
  near.sim[base + r] = s
}

/**
 * Vectors with what every note of the library shares taken out (the mean), then made unit length.
 * e5 vectors all point much the same way; without the shared part, a cosine says how alike two notes
 * are compared with any two notes of this library, which is the question here.
 */
function centred(vectors: (Float32Array | undefined)[], dim: number): { m: Float32Array; has: Uint8Array; mean: Float32Array } {
  const n = vectors.length
  const mean = new Float32Array(dim)
  let got = 0
  for (const v of vectors) {
    if (!v) continue
    got++
    for (let d = 0; d < dim; d++) mean[d] += v[d]
  }
  if (got) for (let d = 0; d < dim; d++) mean[d] /= got
  // In a tiny library the mean is the notes themselves: leave it in.
  if (got < 8) mean.fill(0)
  const m = new Float32Array(n * dim)
  const has = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const v = vectors[i]
    if (!v) continue
    let norm = 0
    for (let d = 0; d < dim; d++) {
      const x = v[d] - mean[d]
      m[i * dim + d] = x
      norm += x * x
    }
    norm = Math.sqrt(norm)
    if (norm < 1e-6) continue
    for (let d = 0; d < dim; d++) m[i * dim + d] /= norm
    has[i] = 1
  }
  return { m, has, mean }
}

/** The closest notes by meaning. Every pair is compared up to a few thousand notes; past that, only notes in the nearest groups. */
async function nearByMeaning(m: Float32Array, has: Uint8Array, n: number, dim: number, pause: () => Promise<void> | void): Promise<Near> {
  const near = emptyNear(n)
  const dot = (a: number, b: number): number => {
    let s = 0
    const ao = a * dim
    const bo = b * dim
    for (let d = 0; d < dim; d++) s += m[ao + d] * m[bo + d]
    return s
  }
  if (n <= 3500) {
    for (let i = 0; i < n; i++) {
      if (!has[i]) continue
      for (let j = i + 1; j < n; j++) {
        if (!has[j]) continue
        const s = dot(i, j)
        if (s > 0) {
          keep(near, i, j, s)
          keep(near, j, i, s)
        }
      }
      if (i % 8 === 0) await pause()
    }
    return near
  }
  // Large libraries: group the notes coarsely, then compare each note with the notes of its nearest groups.
  const groups = Math.round(Math.sqrt(n))
  const cent = new Float32Array(groups * dim)
  const ids = [...Array(n).keys()].filter((i) => has[i])
  for (let g = 0; g < groups; g++) cent.set(m.subarray(ids[Math.floor((g * ids.length) / groups)] * dim, ids[Math.floor((g * ids.length) / groups)] * dim + dim), g * dim)
  const of = new Int32Array(n).fill(-1)
  const toCent = (i: number, g: number): number => {
    let s = 0
    for (let d = 0; d < dim; d++) s += m[i * dim + d] * cent[g * dim + d]
    return s
  }
  for (let round = 0; round < 5; round++) {
    for (const i of ids) {
      let best = 0
      let bs = -2
      for (let g = 0; g < groups; g++) {
        const s = toCent(i, g)
        if (s > bs) {
          bs = s
          best = g
        }
      }
      of[i] = best
      if (i % 64 === 0) await pause()
    }
    cent.fill(0)
    for (const i of ids) for (let d = 0; d < dim; d++) cent[of[i] * dim + d] += m[i * dim + d]
    for (let g = 0; g < groups; g++) {
      let norm = 0
      for (let d = 0; d < dim; d++) norm += cent[g * dim + d] ** 2
      norm = Math.sqrt(norm) || 1
      for (let d = 0; d < dim; d++) cent[g * dim + d] /= norm
    }
  }
  const members: number[][] = Array.from({ length: groups }, () => [])
  for (const i of ids) members[of[i]].push(i)
  for (const i of ids) {
    const order = [...Array(groups).keys()].map((g) => [g, toCent(i, g)] as const).sort((a, b) => b[1] - a[1])
    for (const [g] of order.slice(0, 4)) {
      for (const j of members[g]) {
        if (j === i) continue
        const s = dot(i, j)
        if (s > 0) keep(near, i, j, s)
      }
    }
    if (i % 4 === 0) await pause()
  }
  return near
}

/**
 * The closest notes by the words they share (TF-IDF cosine), for when there are no vectors.
 * Each note is compared on its forty most telling words, which is what keeps this quick.
 * `only`: work out these notes' neighbours and no others.
 */
async function nearByWords(terms: Terms[], pause: () => Promise<void> | void, only?: number[]): Promise<{ near: Near; idf: Map<string, number> }> {
  const n = terms.length
  const df = new Map<string, number>()
  for (const t of terms) for (const s of t.w.keys()) df.set(s, (df.get(s) || 0) + 1)
  const idf = new Map<string, number>()
  for (const [s, c] of df) idf.set(s, Math.log((n + 1) / (c + 1)) + 1)
  const near = emptyNear(n)
  if (only && !only.length) return { near, idf }
  // A word in a tenth of all notes says nothing about which two belong together.
  const cap = Math.max(12, Math.floor(n * 0.1))
  const vecs: Map<string, number>[] = []
  const postings = new Map<string, number[]>()
  terms.forEach((t, i) => {
    const kept: [string, number][] = []
    for (const [s, w] of t.w) {
      const c = df.get(s) || 0
      if (c >= 2 && c <= cap) kept.push([s, w * idf.get(s)!])
    }
    kept.sort((a, b) => b[1] - a[1] || byPath(a[0], b[0]))
    const v = new Map<string, number>()
    let norm = 0
    for (const [s, x] of kept.slice(0, 40)) {
      v.set(s, x)
      norm += x * x
      const p = postings.get(s)
      if (p) p.push(i)
      else postings.set(s, [i])
    }
    norm = Math.sqrt(norm) || 1
    for (const [s, x] of v) v.set(s, x / norm)
    vecs.push(v)
  })
  const acc = new Float32Array(n)
  const rows = only ?? [...Array(n).keys()]
  for (const i of rows) {
    const touched: number[] = []
    for (const [s, x] of vecs[i]) {
      for (const j of postings.get(s)!) {
        if (j === i) continue
        if (!acc[j]) touched.push(j)
        acc[j] += x * vecs[j].get(s)!
      }
    }
    for (const j of touched) {
      // Compared on forty words a side, notes that clearly belong together score about 0.3: the scale is opened up.
      if (acc[j] > 0.05) keep(near, i, j, Math.min(1, acc[j] ** 0.75))
      acc[j] = 0
    }
    if (i % 16 === 0) await pause()
  }
  return { near, idf }
}

// ───────────── topics: communities of the graph of closeness and links ─────────────

/** Louvain: groups where the notes inside are tied to each other more than chance would tie them. Always the same answer for the same graph. */
function communities(n: number, adj: Map<number, number>[], resolution: number): Int32Array {
  let node2c = new Int32Array(n)
  for (let i = 0; i < n; i++) node2c[i] = i
  let graph = adj
  let size = n
  let total = 0
  for (const a of adj) for (const w of a.values()) total += w
  if (!total) return node2c
  for (let level = 0; level < 12; level++) {
    const deg = new Float64Array(size)
    for (let i = 0; i < size; i++) for (const w of graph[i].values()) deg[i] += w
    const comm = new Int32Array(size)
    for (let i = 0; i < size; i++) comm[i] = i
    const tot = Float64Array.from(deg)
    let moved = false
    for (let pass = 0; pass < 24; pass++) {
      let changes = 0
      for (let i = 0; i < size; i++) {
        const own = comm[i]
        const to = new Map<number, number>()
        for (const [j, w] of graph[i]) if (j !== i) to.set(comm[j], (to.get(comm[j]) || 0) + w)
        tot[own] -= deg[i]
        let best = own
        let bestGain = (to.get(own) || 0) - (resolution * tot[own] * deg[i]) / total
        for (const [c, w] of to) {
          const gain = w - (resolution * tot[c] * deg[i]) / total
          if (gain > bestGain + 1e-12 || (Math.abs(gain - bestGain) <= 1e-12 && c < best)) {
            best = c
            bestGain = gain
          }
        }
        tot[best] += deg[i]
        if (best !== own) {
          comm[i] = best
          changes++
        }
      }
      if (!changes) break
      moved = true
    }
    if (!moved) break
    // Number the groups 0, 1, 2… in the order they are met, and make each one node of the next round.
    const renum = new Map<number, number>()
    for (let i = 0; i < size; i++) if (!renum.has(comm[i])) renum.set(comm[i], renum.size)
    const next: Map<number, number>[] = Array.from({ length: renum.size }, () => new Map())
    for (let i = 0; i < size; i++) {
      const a = renum.get(comm[i])!
      for (const [j, w] of graph[i]) {
        const b = renum.get(comm[j])!
        next[a].set(b, (next[a].get(b) || 0) + w)
      }
    }
    for (let i = 0; i < n; i++) node2c[i] = renum.get(comm[node2c[i]])!
    if (renum.size === size) break
    graph = next
    size = renum.size
  }
  return node2c
}

// ───────────── the whole thing ─────────────

/** What search and the reader use afterwards: each note's strongest neighbours, its lobe and its topic. */
export interface Wiring {
  v: 1
  at: number
  mode: 'meaning' | 'words'
  paths: string[]
  /** For note i: [index of a neighbour, strength in thousandths, …], strongest first. */
  near: number[][]
  /** For note i: index into `topics`. */
  topic: number[]
  topics: string[]
  /** For note i: index into `regions`. */
  region: number[]
  regions: string[]
}

export interface OrganizeInput {
  notes: OrgNote[]
  /** A vector per note path, all of one model. Missing or too few: Rewire works from words. */
  vectors?: Map<string, Float32Array> | null
  /** The vectors of lobePhrases(), from the same model (see prototypesFrom). Without them the lobes are found from words, folders and links. */
  prototypes?: Float32Array[][] | null
  /** The last kept report: topics that keep most of their notes keep their id and colour. */
  previous?: CortexResortReport | null
  opts?: CortexResortOptions
  now?: number
}

export interface OrganizeResult {
  report: CortexResortReport
  wiring: Wiring
}

const round2 = (x: number): number => Math.round(x * 100) / 100
const round3 = (x: number): number => Math.round(x * 1000) / 1000
const DATED = /^(?:\d{4}[-_.]\d{2}[-_.]\d{2}|\d{4}[-_ ]?W\d{2}|\d{8}\b)|\b\d{4}-\d{2}-\d{2}\b/

function fnv(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** The group id of notes that are tied to nothing. */
const LOOSE = -7

/** How much each kind of evidence counts when a note is placed. Tuned on the fixture library (src/cortex/test/rewire-fixture.ts). */
export const W = {
  /** How much of what a note's closest notes share is taken out before it is compared with the lobes (0 to 1). */
  subject: 0.8,
  /** How many of a lobe's phrases a note is measured against: its closest one, two or three. */
  top: 3,
  /** How close the note is to what a lobe's notes sound like (in standard deviations). */
  meaning: 1.0,
  /** The share of the note's telling words that belong to a lobe, when there is no meaning to go by. */
  lexicon: 6,
  /** The same, when meaning is there too. */
  lexiconWithMeaning: 1.5,
  folder: 1.6,
  type: 2.2,
  tag: 0.7,
  title: 1.3,
  /** What the notes it links to say (0 to 1 per lobe). */
  links: 0.7,
  /** What its closest notes say. */
  near: 0.5,
  /** What the other notes of its folder say. */
  folderMates: 0.8,
  /** What every note has towards "everything else": a note must show more than this to go into a lobe. */
  association: 0.75,
  temperature: 0.8,
  /** A written link, in the graph the topics are found in (closeness counts 0 to 1). */
  linkTie: 0.45,
}

export async function organize(input: OrganizeInput, hooks: RewireHooks = {}): Promise<OrganizeResult> {
  const t0 = performance.now()
  const pause = pacer(hooks)
  const tell = (phase: CortexResortProgress['phase'], done: number, total: number, message: string): void => hooks.progress?.({ phase, done, total, message })
  let lap = t0
  const mark = (step: string): void => {
    const now = performance.now()
    hooks.timing?.(step, now - lap)
    lap = now
  }
  const notes = [...input.notes].sort((a, b) => byPath(a.path, b.path))
  const n = notes.length
  const at = new Map(notes.map((x, i) => [x.path, i]))
  const opts = input.opts || {}

  // ── what each note says, in words
  tell('placing', 0, n, 'Reading what each note is about')
  const display = new Map<string, Map<string, number>>()
  const terms: Terms[] = []
  for (let i = 0; i < n; i++) {
    terms.push(termsOf(notes[i], display))
    if (i % 20 === 0) await pause()
  }

  mark('words')
  // ── links, both ways
  const out: Set<number>[] = notes.map((x) => new Set(x.links.map((p) => at.get(p)).filter((j): j is number => j !== undefined)))
  const linked: Set<number>[] = notes.map(() => new Set())
  out.forEach((s, i) => {
    for (const j of s) {
      linked[i].add(j)
      linked[j].add(i)
    }
  })

  // ── who is close to whom
  const vecs = notes.map((x) => input.vectors?.get(x.path))
  const withVec = vecs.filter(Boolean).length
  const dim = vecs.find(Boolean)?.length || 0
  const mode: 'meaning' | 'words' = n > 0 && dim > 0 && withVec >= Math.max(2, n * 0.6) ? 'meaning' : 'words'
  tell('linking', 0, n, mode === 'meaning' ? 'Comparing every note with every other, by meaning' : 'Comparing notes by the words they share')
  let space: { m: Float32Array; has: Uint8Array; mean: Float32Array } | null = null
  let near: Near
  let idf: Map<string, number>
  if (mode === 'meaning') {
    space = centred(vecs, dim)
    near = await nearByMeaning(space.m, space.has, n, dim, pause)
    mark('near by meaning')
    // A note the index has no vector for yet is still placed among the others, by its words.
    const without = [...Array(n).keys()].filter((i) => !space!.has[i])
    const byWords = await nearByWords(terms, pause, without)
    idf = byWords.idf
    for (const i of without) {
      for (let r = 0; r < K; r++) {
        near.idx[i * K + r] = byWords.near.idx[i * K + r]
        near.sim[i * K + r] = byWords.near.sim[i * K + r]
      }
    }
  } else {
    const byWords = await nearByWords(terms, pause)
    near = byWords.near
    idf = byWords.idf
  }
  // How close "close" is depends on the library: in a small or mixed one even notes that belong together sit
  // further apart. Strengths are set against the closest pairs this library has, so the same bar means the same thing.
  const rawNear = Float32Array.from(near.sim)
  if (mode === 'meaning' && n >= 8) {
    const firsts: number[] = []
    for (let i = 0; i < n; i++) if (near.idx[i * K] >= 0) firsts.push(near.sim[i * K])
    firsts.sort((a, b) => a - b)
    const p90 = firsts[Math.min(firsts.length - 1, Math.floor(firsts.length * 0.9))] || 0
    const open = p90 > 0 ? Math.max(1, Math.min(1.35, 0.82 / p90)) : 1
    if (open > 1) for (let k = 0; k < near.sim.length; k++) near.sim[k] = Math.min(0.99, near.sim[k] * open)
  }
  mark('near by words')
  const isNear = (i: number, j: number): number => {
    for (let r = 0; r < K; r++) if (near.idx[i * K + r] === j) return near.sim[i * K + r]
    return 0
  }

  // ── lobes
  tell('placing', 0, n, 'Placing every note in a region')
  // The names in use: a library that already calls its plans "Prefrontal cortex (decisions)" keeps that name.
  const ownCount = new Map<string, number>()
  for (const x of notes) if (x.region) ownCount.set(x.region, (ownCount.get(x.region) || 0) + 1)
  const lobeOf = (region: string): number => {
    const r = region.toLowerCase()
    for (let l = 0; l < LOBES.length; l++) if (LOBES[l].match.some((k) => r.includes(k))) return l
    return -1
  }
  const cols: { region: string; meaning: string; color: string; lobe: number }[] = LOBES.map((l, i) => {
    const mine = [...ownCount.entries()].filter(([r]) => lobeOf(r) === i).sort((a, b) => b[1] - a[1] || byPath(a[0], b[0]))
    return { region: mine[0]?.[0] || l.region, meaning: l.meaning, color: l.color, lobe: i }
  })
  const colOfRegion = new Map<string, number>()
  for (const r of [...ownCount.keys()].sort()) {
    const l = lobeOf(r)
    if (l >= 0) colOfRegion.set(r, l)
    else {
      colOfRegion.set(r, cols.length)
      cols.push({ region: r, meaning: r.replace(/^.*\(([^)]+)\).*$/, '$1'), color: tone((parseInt(fnv(r), 16) % 360) + 0.5, 0.3, 0.24), lobe: -1 })
    }
  }
  const C = cols.length
  const fixed = new Int32Array(n).fill(-1)
  notes.forEach((x, i) => {
    if (x.region) fixed[i] = colOfRegion.get(x.region)!
  })

  // Meaning: how close each note is to what notes of each lobe sound like.
  const base = new Float32Array(n * C)
  const protos = mode === 'meaning' && space && input.prototypes && input.prototypes.length === LOBES.length && input.prototypes.some((p) => p.length) ? input.prototypes : null
  if (protos && space) {
    const sims = new Float32Array(n * LOBES.length)
    // Meaning says first what a note is about, and a lobe is the kind of note it is. Taking away what its
    // closest notes share (the subject) leaves more of the kind: a plan among plans, journal entries, people.
    const kind = Float32Array.from(space.m)
    if (W.subject > 0) {
      for (let i = 0; i < n; i++) {
        if (!space.has[i]) continue
        const about = new Float32Array(dim)
        let cnt = 0
        for (let r = 0; r < 6; r++) {
          const j = near.idx[i * K + r]
          if (j < 0 || !space.has[j]) continue
          cnt++
          for (let d = 0; d < dim; d++) about[d] += space.m[j * dim + d]
        }
        if (!cnt) continue
        let norm = 0
        for (let d = 0; d < dim; d++) {
          kind[i * dim + d] -= (W.subject * about[d]) / cnt
          norm += kind[i * dim + d] ** 2
        }
        norm = Math.sqrt(norm) || 1
        for (let d = 0; d < dim; d++) kind[i * dim + d] /= norm
      }
      await pause()
    }
    for (let l = 0; l < LOBES.length; l++) {
      const ps = protos[l].map((p) => {
        const v = new Float32Array(dim)
        let norm = 0
        for (let d = 0; d < dim; d++) {
          v[d] = p[d] - space!.mean[d]
          norm += v[d] * v[d]
        }
        norm = Math.sqrt(norm) || 1
        for (let d = 0; d < dim; d++) v[d] /= norm
        return v
      })
      if (!ps.length) continue
      for (let i = 0; i < n; i++) {
        if (!space.has[i]) continue
        const got: number[] = []
        for (const p of ps) {
          let s = 0
          for (let d = 0; d < dim; d++) s += kind[i * dim + d] * p[d]
          got.push(s)
        }
        got.sort((a, b) => b - a)
        // The two phrases it is closest to: a note need not sound like all of them.
        sims[i * LOBES.length + l] = W.top >= 3 ? (got[0] + (got[1] ?? got[0]) + (got[2] ?? got[1] ?? got[0])) / 3 : W.top === 1 ? got[0] : (got[0] + (got[1] ?? got[0])) / 2
      }
      await pause()
    }
    // Each lobe on its own scale (some phrases sit closer to everything), then each note against its own average.
    for (let l = 0; l < ASSOCIATION; l++) {
      let mean = 0
      let cnt = 0
      for (let i = 0; i < n; i++) if (space.has[i]) { mean += sims[i * LOBES.length + l]; cnt++ }
      mean /= cnt || 1
      let sd = 0
      for (let i = 0; i < n; i++) if (space.has[i]) sd += (sims[i * LOBES.length + l] - mean) ** 2
      sd = Math.sqrt(sd / (cnt || 1)) || 1
      for (let i = 0; i < n; i++) if (space.has[i]) sims[i * LOBES.length + l] = (sims[i * LOBES.length + l] - mean) / sd
    }
    for (let i = 0; i < n; i++) {
      if (!space.has[i]) continue
      let mean = 0
      for (let l = 0; l < ASSOCIATION; l++) mean += sims[i * LOBES.length + l]
      mean /= ASSOCIATION
      for (let l = 0; l < ASSOCIATION; l++) base[i * C + l] += W.meaning * (sims[i * LOBES.length + l] - mean)
    }
  }

  // Words, folders, type, tags and the title.
  const lobeWords = LOBES.map((l) => new Set(l.words.map(stem)))
  const lobeFolders = LOBES.map((l) => new Set(l.folders.map(stem)))
  const lobeTypes = LOBES.map((l) => new Set(l.types))
  // "Projects", "01 Projects" and "Meeting notes" are folders of a kind; "Harbor Audio" is a name that happens to hold a word.
  const folderSeen = new Map<string, Float32Array | null>()
  const folderVotes = (seg: string): Float32Array | null => {
    const had = folderSeen.get(seg)
    if (had !== undefined) return had
    const whole = stem(plain(seg).replace(/[^\p{L}\p{N}]+/gu, ''))
    const toks = plain(seg).split(/[^\p{L}\p{N}]+/u).filter((t) => t && !/^\d+$/.test(t) && !isStop(t) && !NOISE.has(t)).map(stem)
    const votes = new Float32Array(LOBES.length)
    let known = 0
    for (const t of toks.length ? toks : [whole]) {
      const ls = [...Array(ASSOCIATION).keys()].filter((l) => lobeFolders[l].has(t))
      if (ls.length) known++
      for (const l of ls) votes[l] += 1 / ls.length
    }
    for (let l = 0; l < ASSOCIATION; l++) if (!known && lobeFolders[l].has(whole)) { votes[l] = 1; known = toks.length || 1 }
    const out = known && known === (toks.length || 1) ? votes.map((v) => v / known) : null
    folderSeen.set(seg, out)
    return out
  }
  const col = (key: string): number => LOBES.findIndex((l) => l.key === key)
  for (let i = 0; i < n; i++) {
    const x = notes[i]
    const b = base.subarray(i * C, i * C + C)
    b[ASSOCIATION] += W.association
    let mass = 0
    const hit = new Float32Array(LOBES.length)
    for (const [s, w] of terms[i].w) {
      const weight = terms[i].head.has(s) ? w * 2 : w
      for (let l = 0; l < ASSOCIATION; l++) if (lobeWords[l].has(s)) { hit[l] += weight; mass += weight }
    }
    if (mass > 0) for (let l = 0; l < ASSOCIATION; l++) b[l] += (protos ? W.lexiconWithMeaning : W.lexicon) * (hit[l] / (mass + 6)) * Math.min(1, mass / 8)
    const segs = x.folder ? x.folder.split('/') : []
    segs.forEach((seg, depth) => {
      const votes = folderVotes(seg)
      if (votes) for (let l = 0; l < ASSOCIATION; l++) b[l] += votes[l] * (depth === segs.length - 1 ? W.folder : W.folder * 0.6)
    })
    if (x.type) for (let l = 0; l < ASSOCIATION; l++) if (lobeTypes[l].has(x.type) || lobeTypes[l].has(stem(x.type))) b[l] += W.type
    const tagged = new Float32Array(LOBES.length)
    for (const t of x.tags) {
      const toks = plain(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem)
      for (let l = 0; l < ASSOCIATION; l++) if (toks.some((k) => lobeFolders[l].has(k) || lobeTypes[l].has(k))) tagged[l] = Math.min(2, tagged[l] + 1)
    }
    for (let l = 0; l < ASSOCIATION; l++) b[l] += tagged[l] * W.tag
    const title = plain(x.title)
    // What the title calls the note, the first that fits: a template for a weekly review is a template,
    // and "how to run a weekly review" is a how-to.
    if (/(template|boilerplate)/.test(title)) b[col('brainstem')] += W.title * 1.3
    else if (/(how to|howto|guide|playbook|checklist|runbook|tutorial|sop)/.test(title)) b[col('cerebellum')] += W.title
    else if (DATED.test(x.title) || /(meeting|standup|stand-up|retro|1:1|journal|diary|weekly review|minutes)/.test(title)) b[col('hippocampus')] += W.title
    else if (/(plan|roadmap|decision|strategy|okr|proposal)/.test(title)) b[col('prefrontal')] += W.title * 0.8
    else if (/(draft|newsletter|email|blog post|press release|script)/.test(title)) b[col('language')] += W.title * 0.8
    if (i % 50 === 0) await pause()
  }

  // Neighbours: a note leans towards where the notes it links to, the notes it is close to and its folder are.
  const folderOf = new Map<string, number[]>()
  notes.forEach((x, i) => {
    if (!x.folder) return
    const l = folderOf.get(x.folder)
    if (l) l.push(i)
    else folderOf.set(x.folder, [i])
  })
  const score = Float32Array.from(base)
  const prob = new Float32Array(n * C)
  const linkVote = new Float32Array(n * C)
  const soften = (): void => {
    for (let i = 0; i < n; i++) {
      const p = prob.subarray(i * C, i * C + C)
      if (fixed[i] >= 0) {
        p.fill(0)
        p[fixed[i]] = 1
        continue
      }
      let max = -Infinity
      for (let c = 0; c < C; c++) max = Math.max(max, score[i * C + c])
      let sum = 0
      for (let c = 0; c < C; c++) {
        p[c] = Math.exp((score[i * C + c] - max) / W.temperature)
        sum += p[c]
      }
      for (let c = 0; c < C; c++) p[c] /= sum
    }
  }
  for (let roundNo = 0; roundNo < 2; roundNo++) {
    soften()
    const folderMean = new Map<string, Float32Array>()
    for (const [f, ids] of folderOf) {
      if (ids.length < 3) continue
      const m = new Float32Array(C)
      for (const i of ids) for (let c = 0; c < C; c++) m[c] += prob[i * C + c] / ids.length
      folderMean.set(f, m)
    }
    linkVote.fill(0)
    for (let i = 0; i < n; i++) {
      if (fixed[i] >= 0) continue
      const s = score.subarray(i * C, i * C + C)
      s.set(base.subarray(i * C, i * C + C))
      if (linked[i].size) {
        // A linked note that carries its own region counts double, as in the brain view's own guess.
        let weight = 0
        for (const j of linked[i]) {
          const w = fixed[j] >= 0 ? 2 : 1
          weight += w
          for (let c = 0; c < C; c++) linkVote[i * C + c] += w * prob[j * C + c]
        }
        for (let c = 0; c < C; c++) {
          linkVote[i * C + c] = (W.links * linkVote[i * C + c]) / weight
          s[c] += linkVote[i * C + c]
        }
      }
      let wsum = 0
      const vote = new Float32Array(C)
      for (let r = 0; r < 6; r++) {
        const j = near.idx[i * K + r]
        if (j < 0) break
        const w = near.sim[i * K + r]
        wsum += w
        for (let c = 0; c < C; c++) vote[c] += w * prob[j * C + c]
      }
      if (wsum > 0) for (let c = 0; c < C; c++) s[c] += (W.near * vote[c]) / wsum
      const fm = folderMean.get(notes[i].folder)
      if (fm) for (let c = 0; c < C; c++) s[c] += W.folderMates * fm[c]
    }
    await pause()
  }
  soften()
  const place = new Int32Array(n)
  const conf = new Float32Array(n)
  const source: CortexResortPlacement['source'][] = []
  const placed = { total: n, wasUnplaced: 0, byNote: 0, byLinks: 0, byMeaning: 0 }
  for (let i = 0; i < n; i++) {
    if (fixed[i] >= 0) {
      place[i] = fixed[i]
      conf[i] = 1
      source.push('note')
      placed.byNote++
      continue
    }
    placed.wasUnplaced++
    let win = 0
    let own = 0
    for (let c = 1; c < C; c++) {
      if (score[i * C + c] > score[i * C + win]) win = c
      if (base[i * C + c] > base[i * C + own]) own = c
    }
    place[i] = win
    conf[i] = prob[i * C + win]
    // By its links when they are what decided it: on its own the note would have gone elsewhere, or nowhere.
    const byLinks = win !== ASSOCIATION && linked[i].size > 0 && linkVote[i * C + win] > 0.25 && (own !== win || base[i * C + win] <= W.association)
    source.push(byLinks ? 'links' : mode === 'meaning' ? 'meaning' : 'words')
    if (byLinks) placed.byLinks++
    else placed.byMeaning++
  }

  mark('lobes')
  // ── topics
  tell('naming', 0, n, 'Finding the topics')
  const adj: Map<number, number>[] = notes.map(() => new Map())
  const tie = (i: number, j: number, w: number): void => {
    adj[i].set(j, (adj[i].get(j) || 0) + w)
    adj[j].set(i, (adj[j].get(i) || 0) + w)
  }
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < 8; r++) {
      const j = near.idx[i * K + r]
      if (j < 0) break
      tie(i, j, near.sim[i * K + r])
    }
    for (const j of out[i]) tie(i, j, W.linkTie)
  }
  const want = Math.max(1, Math.min(28, Math.round(Math.sqrt(n) * 0.9)))
  // A handful of notes is one topic: there is nothing to tell apart yet.
  let group = n < 8 ? new Int32Array(n) : communities(n, adj, 1)
  const countOf = (g: Int32Array): number => new Set(g).size
  if (n >= 12 && countOf(group) < want * 0.6) {
    const finer = communities(n, adj, 1.8)
    if (countOf(finer) > countOf(group)) group = finer
  }
  await pause()
  // Too small to be a topic, or more topics than a legend can hold: fold into the group it is tied to most.
  const minSize = Math.max(2, Math.round(n / 70))
  const maxTopics = Math.ceil(want * 1.3)
  for (;;) {
    const members = new Map<number, number[]>()
    for (let i = 0; i < n; i++) {
      const l = members.get(group[i])
      if (l) l.push(i)
      else members.set(group[i], [i])
    }
    const real = [...members.entries()].filter(([g]) => g !== LOOSE).sort((a, b) => a[1].length - b[1].length || a[1][0] - b[1][0])
    if (real.length <= 1) break
    const [gid, ids] = real[0]
    const tooSmall = ids.length < minSize
    if (!tooSmall && real.length <= maxTopics) break
    const pull = new Map<number, number>()
    for (const i of ids) for (const [j, w] of adj[i]) if (group[j] !== gid && group[j] !== LOOSE) pull.set(group[j], (pull.get(group[j]) || 0) + w)
    const target = [...pull.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
    // Tied to no other group: notes with nothing in common with the rest become one loose group.
    if (target === undefined && !tooSmall) break
    for (const i of ids) group[i] = target ?? LOOSE
  }
  const clusters = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const l = clusters.get(group[i])
    if (l) l.push(i)
    else clusters.set(group[i], [i])
  }
  const found = [...clusters.entries()].sort((a, b) => b[1].length - a[1].length || a[1][0] - b[1][0])

  mark('topics')
  // Names, from the notes' own words: the words most of a topic's notes carry and other topics do not.
  const inNotes = new Map<string, number>()
  const inHeads = new Map<string, number>()
  for (const t of terms) {
    for (const s of t.w.keys()) inNotes.set(s, (inNotes.get(s) || 0) + 1)
    for (const s of t.head) inHeads.set(s, (inHeads.get(s) || 0) + 1)
  }
  const named: { name: string; said: string; real: boolean; terms: string[] }[] = []
  const taken = new Set<string>()
  for (const [gid, ids] of found) {
    const cover = new Map<string, number>()
    const headCover = new Map<string, number>()
    const pairs = new Map<string, number>()
    for (const i of ids) {
      const t = terms[i]
      // What the note is called always counts; of its body, only its most telling words.
      const body = [...t.w.entries()].filter(([s]) => !t.head.has(s)).sort((a, b) => b[1] * (idf.get(b[0]) || 1) - a[1] * (idf.get(a[0]) || 1) || byPath(a[0], b[0])).slice(0, 10)
      for (const s of t.head) { cover.set(s, (cover.get(s) || 0) + 1); headCover.set(s, (headCover.get(s) || 0) + 1) }
      for (const [s] of body) cover.set(s, (cover.get(s) || 0) + 1)
      for (const key of new Set(t.pairs)) pairs.set(key, (pairs.get(key) || 0) + 1)
    }
    // A word counts for how much of the topic carries it against how much of everything else does.
    // What the notes are called (titles, tags) counts most; words of the text only when most of the topic has them.
    const size = ids.length
    const rest = Math.max(1, n - size)
    const lift = (inside: number, everywhere: number): number => inside / size / Math.max((everywhere - inside) / rest, 0.5 / n)
    const cands: { term: string; parts: string[]; score: number }[] = []
    // When the notes of a topic share few words, the bar drops until two words clear it.
    for (const [called, said] of [[0.08, 0.3], [0.04, 0.15], [0, 0.06]]) {
      cands.length = 0
      for (const [s, c] of cover) {
        const h = headCover.get(s) || 0
        let score = 0
        if (h >= Math.min(size, Math.max(2, Math.ceil(size * called)))) score = (h / size) * Math.log2(1 + lift(h, inHeads.get(s) || h))
        if (c >= Math.min(size, Math.max(2, Math.ceil(size * said)))) score = Math.max(score, 0.4 * (c / size) * Math.log2(1 + lift(c, inNotes.get(s) || c)))
        if (score > 0) cands.push({ term: s, parts: [s], score })
      }
      if (cands.length >= 2) break
    }
    for (const [key, c] of pairs) {
      if (c < Math.min(size, Math.max(2, Math.ceil(size * 0.08)))) continue
      const parts = key.split(' ')
      cands.push({ term: key, parts, score: 1.7 * (c / size) * Math.log2(1 + lift(c, Math.min(inHeads.get(parts[0]) || c, inHeads.get(parts[1]) || c))) })
    }
    cands.sort((a, b) => b.score - a.score || byPath(a.term, b.term))
    const show = (c: { parts: string[] }): string => c.parts.map((p) => shown(p, display)).join(' ')
    const picked: typeof cands = []
    for (const c of cands) {
      if (picked.some((p) => p.parts.some((x) => c.parts.some((y) => x === y || (x.length > 3 && y.length > 3 && x.slice(0, 4) === y.slice(0, 4)))))) continue
      if (picked.length && c.score < picked[0].score * 0.35) break
      picked.push(c)
      if (picked.reduce((k, p) => k + p.parts.length, 0) >= 3 || picked.length >= 2) break
    }
    let name = gid === LOOSE ? 'Loose notes' : picked.length >= 2 ? `${show(picked[0])} and ${show(picked[1])}` : picked.length === 1 ? (picked[0].parts.length > 1 ? show(picked[0]) : `${show(picked[0])} notes`) : found.length === 1 ? 'All notes' : 'Mixed notes'
    // Two topics never share a name: the next telling word is added, then a number.
    for (const extra of cands) {
      if (!taken.has(name.toLowerCase())) break
      if (picked.some((p) => p.parts.some((x) => extra.parts.includes(x)))) continue
      name = `${name.split(' and ')[0]} and ${show(extra)}`
    }
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${name.replace(/ \d+$/, '')} ${k}`
    taken.add(name.toLowerCase())
    const words: string[] = []
    for (const c of cands) {
      for (const p of c.parts) if (!words.includes(shown(p, display).toLowerCase())) words.push(shown(p, display).toLowerCase())
      if (words.length >= 5) break
    }
    // `said` is the name inside a sentence: only a real name keeps its capital there.
    named.push({ name: name.charAt(0).toUpperCase() + name.slice(1), real: gid !== LOOSE && picked.length > 0, said: gid === LOOSE || !picked.length ? name.charAt(0).toLowerCase() + name.slice(1) : name, terms: words.slice(0, 5) })
    await pause()
  }

  // Ids and colours: a topic that still holds most of the notes of an earlier one is that topic.
  const prevTopics = new Map<string, { color: string; notes: Set<string> }>()
  if (input.previous) {
    for (const t of input.previous.topics) prevTopics.set(t.id, { color: t.color, notes: new Set() })
    for (const p of input.previous.placements) prevTopics.get(p.topic)?.notes.add(p.path)
  }
  const ids: string[] = new Array(found.length)
  const colour: (string | null)[] = new Array(found.length).fill(null)
  const claims: { k: number; id: string; share: number }[] = []
  found.forEach(([, members], k) => {
    const votes = new Map<string, number>()
    for (const i of members) for (const [id, t] of prevTopics) if (t.notes.has(notes[i].path)) votes.set(id, (votes.get(id) || 0) + 1)
    for (const [id, c] of votes) {
      const before = prevTopics.get(id)!.notes.size
      // Most of the old topic is here, and it is most of this one.
      if (c / before > 0.5 && c / members.length > 0.5) claims.push({ k, id, share: c / before + c / members.length })
    }
  })
  claims.sort((a, b) => b.share - a.share || a.k - b.k)
  const usedIds = new Set<string>()
  for (const c of claims) {
    if (ids[c.k] || usedIds.has(c.id)) continue
    ids[c.k] = c.id
    colour[c.k] = prevTopics.get(c.id)!.color
    usedIds.add(c.id)
  }
  found.forEach(([gid, members], k) => {
    if (ids[k]) return
    // A new topic is named after the note in the middle of it, so the same notes give the same id.
    let mid = members[0]
    let best = -1
    for (const i of members) {
      let w = 0
      for (const [j, x] of adj[i]) if (group[j] === gid) w += x
      if (w > best) { best = w; mid = i }
    }
    let id = gid === LOOSE ? 't-loose' : `t-${fnv(notes[mid].path)}`
    // Never the id of an earlier topic this one is not: that id's colour and meaning belong to the old one.
    while (usedIds.has(id) || prevTopics.has(id)) id = `t-${fnv(id)}`
    usedIds.add(id)
    ids[k] = id
  })
  // Colours: topics that are tied to each other get hues far apart.
  const kOf = new Map(found.map(([gid], k) => [gid, k]))
  const between: Map<number, number>[] = found.map(() => new Map())
  for (let i = 0; i < n; i++) for (const [j, w] of adj[i]) {
    const a = kOf.get(group[i])!
    const b = kOf.get(group[j])!
    if (a !== b) between[a].set(b, (between[a].get(b) || 0) + w)
  }
  const hueOf = (hex: string | null): number | null => TOPIC_COLOURS.find((c) => c.hex === hex)?.hue ?? null
  const usedColours = new Map<string, number>()
  for (const c of colour) if (c) usedColours.set(c, (usedColours.get(c) || 0) + 1)
  for (let k = 0; k < found.length; k++) {
    if (colour[k]) continue
    const neighbours = [...between[k].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([j]) => hueOf(colour[j])).filter((h): h is number => h !== null)
    const all = colour.map(hueOf).filter((h): h is number => h !== null)
    let pick = TOPIC_COLOURS[0]
    let bestScore = -Infinity
    TOPIC_COLOURS.forEach((c, order) => {
      const nearGap = neighbours.length ? Math.min(...neighbours.map((h) => hueGap(h, c.hue))) : 180
      const anyGap = all.length ? Math.min(...all.map((h) => hueGap(h, c.hue))) : 180
      // Unused first, then far from the topics next to it, then far from every topic; the first ring before the second.
      const s = -(usedColours.get(c.hex) || 0) * 1000 + nearGap * 2 + anyGap - (order >= 16 ? 40 : 0) - order * 0.01
      if (s > bestScore) { bestScore = s; pick = c }
    })
    colour[k] = pick.hex
    usedColours.set(pick.hex, (usedColours.get(pick.hex) || 0) + 1)
  }
  const topicOf = new Int32Array(n)
  const topics: CortexResortTopic[] = found.map(([, members], k) => {
    const votes = new Map<number, number>()
    for (const i of members) {
      topicOf[i] = k
      votes.set(place[i], (votes.get(place[i]) || 0) + 1)
    }
    const region = [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
    return { id: ids[k], name: named[k].name, notes: members.length, region: cols[region].region, color: colour[k]!, terms: named[k].terms }
  })

  mark('names and colours')
  // ── better connections
  tell('linking', 0, n, 'Looking for links your notes do not have yet')
  const minScore = Math.max(0, Math.min(1, opts.minScore ?? (mode === 'meaning' ? 0.62 : 0.35)))
  const maxSuggestions = Math.max(0, Math.round(opts.maxSuggestions ?? 200))
  const termSet = terms.map((t) => new Set(t.w.keys()))
  const jaccard = (i: number, j: number): number => {
    const a = termSet[i]
    const b = termSet[j]
    if (a.size < 6 || b.size < 6) return 0
    let both = 0
    for (const s of a) if (b.has(s)) both++
    return both / (a.size + b.size - both)
  }
  const sharedWords = (i: number, j: number): string[] => {
    const outWords: [string, number][] = []
    for (const [s, w] of terms[i].w) {
      const o = terms[j].w.get(s)
      if (o === undefined) continue
      const rare = idf.get(s) || 1
      // A word nearly every note has is not what two notes have in common.
      if ((inNotes.get(s) || 0) > Math.max(6, n * 0.25)) continue
      outWords.push([s, Math.min(w, o) * rare * (terms[i].head.has(s) || terms[j].head.has(s) ? 1.5 : 1)])
    }
    return outWords.sort((a, b) => b[1] - a[1] || byPath(a[0], b[0])).slice(0, 3).map(([s]) => shown(s, display))
  }
  const why = (i: number, j: number): string => {
    const shared = sharedWords(i, j)
    // A topic that could not be named from its notes is not a reason.
    const same = topicOf[i] === topicOf[j] && named[topicOf[i]].real
    if (same && shared.length) return `Both are about ${named[topicOf[i]].said}; they share: ${shared.join(', ')}.`
    if (shared.length >= 2) return `Both are about ${shared[0]}; they share: ${shared.slice(1).join(', ')}.`
    if (shared.length === 1) return `Both are about ${shared[0]}.`
    if (same) return `Both are about ${named[topicOf[i]].said}, in different words.`
    return 'They say much the same in different words.'
  }
  const duplicates: CortexResortReport['duplicates'] = []
  const dupKey = new Set<string>()
  const cands: { a: number; b: number; score: number }[] = []
  const seenPair = new Set<number>()
  const strength = (i: number, j: number, s: number): number => {
    let x = s
    const back = isNear(j, i)
    // Each has the other among its closest: that is worth more than one-sided closeness.
    if (back > 0) x += 0.05
    if (topicOf[i] === topicOf[j]) x += 0.02
    let common = 0
    for (const k of linked[i]) if (linked[j].has(k)) common++
    x += Math.min(0.06, common * 0.02)
    return Math.min(0.99, x)
  }
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < K; r++) {
      const j = near.idx[i * K + r]
      if (j < 0) break
      const a = Math.min(i, j)
      const b = Math.max(i, j)
      const key = a * n + b
      if (seenPair.has(key)) continue
      seenPair.add(key)
      const s = near.sim[i * K + r]
      const jac = jaccard(i, j)
      if (notes[i].hash === notes[j].hash || jac >= 0.8 || (mode === 'meaning' && rawNear[i * K + r] >= 0.965 && jac >= 0.5)) {
        if (!dupKey.has(`${a}:${b}`)) {
          dupKey.add(`${a}:${b}`)
          duplicates.push({ a: notes[a].path, b: notes[b].path, score: round2(Math.max(jac, notes[i].hash === notes[j].hash ? 1 : Math.min(0.99, s))) })
        }
        continue
      }
      if (linked[i].has(j)) continue
      cands.push({ a, b, score: strength(i, j, Math.max(s, isNear(j, i))) })
    }
    if (i % 40 === 0) await pause()
  }
  duplicates.sort((x, y) => y.score - x.score || byPath(x.a, y.a) || byPath(x.b, y.b))
  cands.sort((x, y) => y.score - x.score || x.a - y.a || x.b - y.b)
  const degree = (i: number): number => linked[i].size
  const asSuggestion = (a: number, b: number, s: number, from?: number): CortexResortSuggestion => {
    // The link is written into the note with fewer links: that is the one that gains a way in.
    const src = from ?? (degree(a) < degree(b) || (degree(a) === degree(b) && a < b) ? a : b)
    const dst = src === a ? b : a
    return { source: notes[src].path, target: notes[dst].path, score: round2(s), why: why(src, dst) }
  }
  const suggestions: CortexResortSuggestion[] = []
  const perNote = new Int32Array(n)
  for (const c of cands) {
    if (suggestions.length >= maxSuggestions) break
    if (c.score < minScore) break
    // No note takes over the list: at most four suggestions touch it.
    if (perNote[c.a] >= 4 || perNote[c.b] >= 4) continue
    perNote[c.a]++
    perNote[c.b]++
    suggestions.push(asSuggestion(c.a, c.b, c.score))
  }
  const orphans: CortexResortReport['orphans'] = []
  for (let i = 0; i < n; i++) {
    if (linked[i].size) continue
    const best: CortexResortSuggestion[] = []
    for (let r = 0; r < K && best.length < 3; r++) {
      const j = near.idx[i * K + r]
      if (j < 0) break
      if (dupKey.has(`${Math.min(i, j)}:${Math.max(i, j)}`)) continue
      const s = strength(i, j, near.sim[i * K + r])
      // An orphan gets its best link even when that is a little under the bar; further ones must clear it.
      if (s < (best.length ? minScore : minScore * 0.7)) break
      best.push(asSuggestion(i, j, s, i))
    }
    orphans.push({ path: notes[i].path, best })
  }
  const missingFrom = new Map<string, { target: string; from: Set<string> }>()
  for (const x of notes) {
    for (const m of x.missing) {
      const key = m.toLowerCase()
      const had = missingFrom.get(key) || { target: m, from: new Set<string>() }
      had.from.add(x.path)
      missingFrom.set(key, had)
    }
  }
  const missing = [...missingFrom.values()].map((m) => ({ target: m.target, from: [...m.from].sort() })).sort((a, b) => b.from.length - a.from.length || byPath(a.target.toLowerCase(), b.target.toLowerCase()))

  mark('connections')
  // ── the report
  const regionCount = new Int32Array(C)
  for (let i = 0; i < n; i++) regionCount[place[i]]++
  const regions: CortexResortRegion[] = cols.filter((c, k) => c.lobe >= 0 || regionCount[k] > 0).map((c) => ({ region: c.region, meaning: c.meaning, notes: regionCount[cols.indexOf(c)], color: c.color }))
  const placements: CortexResortPlacement[] = notes.map((x, i) => ({ path: x.path, region: cols[place[i]].region, confidence: round2(conf[i]), source: source[i], topic: ids[topicOf[i]] }))
  const wiring: Wiring = {
    v: 1,
    at: input.now ?? Date.now(),
    mode,
    paths: notes.map((x) => x.path),
    near: notes.map((_, i) => {
      const row: number[] = []
      for (let r = 0; r < 8; r++) {
        const j = near.idx[i * K + r]
        if (j < 0) break
        row.push(j, Math.round(near.sim[i * K + r] * 1000))
      }
      return row
    }),
    topic: [...topicOf],
    topics: ids,
    region: [...place],
    regions: cols.map((c) => c.region),
  }
  const report: CortexResortReport = {
    at: input.now ?? Date.now(),
    elapsedMs: Math.round(performance.now() - t0),
    notes: n,
    mode,
    placed,
    regions,
    topics,
    placements,
    suggestions,
    orphans,
    duplicates,
    missing,
  }
  if (hooks.cancelled?.()) throw new RewireCancelled()
  tell('done', n, n, `Rewired ${n} ${n === 1 ? 'note' : 'notes'}`)
  return { report, wiring }
}

// ───────────── vectors from the index ─────────────

/**
 * One vector per note from the index Cortex keeps (the mean of its chunks' vectors, unit length).
 * `model` narrows to one model's vectors; without it the model with the most vectors is used.
 * Null when the index has none.
 */
export function noteVectors(indexDir: string, model?: string | null): { model: string; dim: number; byPath: Map<string, Float32Array> } | null {
  const file = path.join(indexDir, 'index.sqlite')
  if (!fs.existsSync(file)) return null
  let db: SqliteDb
  try {
    db = new SqliteDb(file)
  } catch {
    return null
  }
  try {
    db.pragma('busy_timeout = 3000')
    const kinds = db.prepare<[], { model: string; dim: number; c: number }>('select model, dim, count(*) as c from vectors group by model, dim order by c desc').all()
    const kind = (model && kinds.find((k) => k.model === model)) || kinds[0]
    if (!kind) return null
    const dim = kind.dim
    const sums = new Map<string, { v: Float32Array; n: number }>()
    const rows = db
      .prepare<[string, number], { path: string; vec: Uint8Array }>(
        `select n.path as path, v.vec as vec from chunks c join notes n on n.id = c.note_id
         join vectors v on v.thash = c.thash and v.model = ? and v.dim = ? where length(c.text) > 0`,
      )
      .iterate(kind.model, dim)
    for (const r of rows) {
      const vec = new Float32Array(r.vec.slice().buffer, 0, dim)
      let had = sums.get(r.path)
      if (!had) sums.set(r.path, (had = { v: new Float32Array(dim), n: 0 }))
      for (let d = 0; d < dim; d++) had.v[d] += vec[d]
      had.n++
    }
    const byPathMap = new Map<string, Float32Array>()
    for (const [p, s] of sums) {
      let norm = 0
      for (let d = 0; d < dim; d++) norm += s.v[d] * s.v[d]
      norm = Math.sqrt(norm) || 1
      for (let d = 0; d < dim; d++) s.v[d] /= norm
      byPathMap.set(p, s.v)
    }
    return byPathMap.size ? { model: kind.model, dim, byPath: byPathMap } : null
  } catch {
    return null
  } finally {
    try {
      db.close()
    } catch {
      /* closed */
    }
  }
}

// ───────────── one Rewire, from the folder to the report ─────────────

export interface RewireJob {
  root: string
  /** Where Cortex keeps its index of this library, when it has one: the vectors come from there. */
  indexDir?: string | null
  model?: string | null
  prototypes?: Float32Array[][] | null
  previous?: CortexResortReport | null
  opts?: CortexResortOptions
}

/** Reads the library, takes the vectors the index has, and organises. Edits nothing. */
export async function rewire(job: RewireJob, hooks: RewireHooks = {}): Promise<OrganizeResult> {
  const t0 = performance.now()
  hooks.progress?.({ phase: 'reading', done: 0, total: 0, message: 'Reading your notes' })
  const notes = await readLibrary(job.root, hooks)
  hooks.timing?.('reading the notes', performance.now() - t0)
  const t1 = performance.now()
  const vectors = job.indexDir ? noteVectors(job.indexDir, job.model) : null
  hooks.timing?.('reading the vectors', performance.now() - t1)
  const res = await organize({ notes, vectors: vectors?.byPath, prototypes: job.prototypes, previous: job.previous, opts: job.opts }, hooks)
  res.report.elapsedMs = Math.round(performance.now() - t0)
  return res
}

// ───────────── what is kept ─────────────

export interface Kept {
  v: 1
  report: CortexResortReport
  wiring: Wiring
}

export const keptFile = (root: string): string => path.join(root, '.cortex', 'resort.json')

function putFile(file: string, text: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  fs.writeFileSync(tmp, text)
  try {
    fs.renameSync(tmp, file)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }
}

export function saveKept(root: string, res: OrganizeResult): void {
  putFile(keptFile(root), JSON.stringify({ v: 1, report: res.report, wiring: res.wiring } satisfies Kept))
}

export function loadKept(root: string): Kept | null {
  try {
    const k = JSON.parse(fs.readFileSync(keptFile(root), 'utf8')) as Kept
    return k && k.v === 1 && k.report && k.wiring ? k : null
  } catch {
    return null
  }
}

/** The notes wired to one note, strongest first: [path, strength 0 to 1]. */
export function wiredTo(w: Wiring, notePath: string, limit = 8): [string, number][] {
  const i = w.paths.indexOf(notePath)
  if (i < 0) return []
  const row = w.near[i] || []
  const out: [string, number][] = []
  for (let k = 0; k + 1 < row.length && out.length < limit; k += 2) out.push([w.paths[row[k]], row[k + 1] / 1000])
  return out
}

// ───────────── writing accepted links, and taking them back ─────────────

export interface LinkPair {
  source: string
  target: string
}

interface BatchEntry {
  source: string
  targets: string[]
  /** The lines that were added, as written. */
  lines: string[]
  /** Exactly what was put at the end of the file. */
  appended: string
  hashBefore: string
  hashAfter: string
}

interface Batch {
  v: 1
  id: string
  at: number
  entries: BatchEntry[]
  undoneAt?: number
}

const batchFile = (root: string, id: string): string => path.join(root, '.cortex', 'link-batches', `${id.replace(/[^\w-]/g, '')}.json`)

/** What a [[link]] to a note says: its file name, or its path without .md when two notes share that name. */
export function linkTextFor(target: string, all: Iterable<string>): string {
  const base = (p: string): string => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '').toLowerCase()
  const mine = base(target)
  let same = 0
  for (const p of all) if (base(p) === mine) same++
  return same > 1 ? target.replace(/\.md$/i, '') : target.slice(target.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

export interface AcceptOptions {
  /** The hash each source note had when the person looked at it (path → hash): a note that differs is refused. */
  expected?: Record<string, string>
  now?: number
}

/**
 * Appends [[target]] to each source note. Only ever adds lines at the end; a note that changed since
 * it was read (or since `expected`) is refused, never overwritten. What was written is recorded under
 * <library>/.cortex/link-batches/, so undoLinks can take exactly those lines back out.
 */
export function acceptLinks(root: string, pairs: LinkPair[], opts: AcceptOptions = {}): CortexAcceptResult {
  const id = `b-${(opts.now ?? Date.now()).toString(36)}-${randomBytes(3).toString('hex')}`
  const refused: CortexAcceptResult['refused'] = []
  const all = notePaths(root)
  const known = new Set(all)
  const resolver = new Resolver(all.map((p, i) => ({ id: i, lpath: noExt(p).toLowerCase() })))
  const bySource = new Map<string, string[]>()
  for (const p of pairs || []) {
    const source = String(p?.source ?? '')
    const target = String(p?.target ?? '')
    if (!known.has(source)) refused.push({ source, target, reason: 'This note is no longer in the library.' })
    else if (!known.has(target)) refused.push({ source, target, reason: 'The note to link to is no longer in the library.' })
    else if (source === target) refused.push({ source, target, reason: 'A note cannot link to itself.' })
    else if (bySource.get(source)?.includes(target)) continue
    else bySource.set(source, [...(bySource.get(source) || []), target])
  }
  const entries: BatchEntry[] = []
  let written = 0
  for (const [source, targets] of bySource) {
    const abs = path.join(root, source)
    const refuseAll = (reason: string): void => {
      for (const target of targets) refused.push({ source, target, reason })
    }
    let before: Buffer
    try {
      before = fs.readFileSync(abs)
    } catch {
      refuseAll('This note could not be read.')
      continue
    }
    const hashBefore = hashBytes(before)
    if (opts.expected && opts.expected[source] !== undefined && opts.expected[source] !== hashBefore) {
      refuseAll('This note changed since Rewire looked at it, so nothing was added. Run Rewire again.')
      continue
    }
    const text = before.toString('utf8')
    const has = new Set<string>()
    for (const l of parseNote(source, text).links) {
      const hit = resolver.resolve(l.target, noExt(source).toLowerCase())
      if (hit !== null) has.add(all[hit])
    }
    const lines: string[] = []
    const added: string[] = []
    for (const target of targets) {
      if (has.has(target)) refused.push({ source, target, reason: 'These notes are already linked.' })
      else {
        lines.push(`[[${linkTextFor(target, all)}]]`)
        added.push(target)
      }
    }
    if (!lines.length) continue
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    // A blank line, then one link per line. Nothing before it is touched, not even a missing final newline.
    const appended = `${text.length && !/\r?\n$/.test(text) ? eol : ''}${text.length ? eol : ''}${lines.join(eol)}${eol}`
    const after = Buffer.concat([before, Buffer.from(appended, 'utf8')])
    try {
      // The lock: the note must still be what was read a moment ago.
      if (hashBytes(fs.readFileSync(abs)) !== hashBefore) {
        for (const target of added) refused.push({ source, target, reason: 'This note changed while the links were being added, so it was left as it is.' })
        continue
      }
      putFile(abs, after)
    } catch {
      for (const target of added) refused.push({ source, target, reason: 'This note cannot be edited (it may be read-only or open elsewhere).' })
      continue
    }
    written += added.length
    entries.push({ source, targets: added, lines, appended, hashBefore, hashAfter: hashBytes(after) })
  }
  if (entries.length) putFile(batchFile(root, id), JSON.stringify({ v: 1, id, at: opts.now ?? Date.now(), entries } satisfies Batch, null, 1))
  return { batch: id, written, refused }
}

/** Takes a batch of written links back out: exactly the lines it added. A note that changed since is left alone and listed. */
export function undoLinks(root: string, batchId: string): CortexUndoResult {
  let batch: Batch
  try {
    batch = JSON.parse(fs.readFileSync(batchFile(root, String(batchId)), 'utf8')) as Batch
  } catch {
    return { undone: 0, refused: [] }
  }
  if (batch.undoneAt) return { undone: 0, refused: [] }
  let undone = 0
  const refused: CortexUndoResult['refused'] = []
  const left: BatchEntry[] = []
  for (const e of batch.entries) {
    const abs = path.join(root, e.source)
    let now: Buffer
    try {
      now = fs.readFileSync(abs)
    } catch {
      refused.push({ source: e.source, reason: 'This note is no longer in the library.' })
      left.push(e)
      continue
    }
    const tail = Buffer.from(e.appended, 'utf8')
    if (hashBytes(now) !== e.hashAfter || now.length < tail.length || !now.subarray(now.length - tail.length).equals(tail)) {
      refused.push({ source: e.source, reason: 'This note changed after the links were added, so it was left as it is.' })
      left.push(e)
      continue
    }
    const back = now.subarray(0, now.length - tail.length)
    if (hashBytes(back) !== e.hashBefore) {
      refused.push({ source: e.source, reason: 'This note changed after the links were added, so it was left as it is.' })
      left.push(e)
      continue
    }
    try {
      putFile(abs, back)
      undone += e.targets.length
    } catch {
      refused.push({ source: e.source, reason: 'This note cannot be edited (it may be read-only or open elsewhere).' })
      left.push(e)
    }
  }
  // What could not be taken back stays on record, so it can be tried again.
  putFile(batchFile(root, batch.id), JSON.stringify({ ...batch, entries: left, undoneAt: left.length ? undefined : Date.now() } satisfies Batch, null, 1))
  return { undone, refused }
}

/** The paths a batch wrote into, for telling the index. */
export function batchSources(root: string, batchId: string): string[] {
  try {
    return (JSON.parse(fs.readFileSync(batchFile(root, String(batchId)), 'utf8')) as Batch).entries.map((e) => e.source)
  } catch {
    return []
  }
}
