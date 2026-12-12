// The skills library: what a skill file looks like, how it is read and checked, which ones fit a chat,
// and how a plain sentence ("learn how to make viral thumbnails") is told apart from an ordinary one.
// Pure functions only, so the app's main process, the window and the checks all read skills the same way.
//
// A skill is a folder with SKILL.md in the Agent Skills format: frontmatter (name, description) and a body
// that is a method, with Ensemble's own fields beside them: status, learned, origin, sources, checked.
// Why it is built this way (curated or checked skills help, unchecked self-written ones hurt, small
// focused ones beat long ones, an index is loaded and the full skill is read on demand):
// Helix, Knowledge/Concepts/Self-improving agents.

export type SkillStatus = 'active' | 'proposed' | 'off'
export type SkillOrigin = 'curated' | 'studied' | 'lesson'

/** A skill's frontmatter. */
export interface SkillMeta {
  name: string
  description: string
  status: SkillStatus
  /** YYYY-MM-DD */
  learned: string
  origin: SkillOrigin
  /** "title, URL, date" */
  sources: string[]
  /** Who checked it and when, as a sentence. Empty until checked. */
  checked: string
  /** How many dated lessons were added since it was studied. */
  lessons: number
}

export interface SkillFile {
  meta: SkillMeta
  body: string
}

/** How a skill has been used: counts only, nothing about improvement is claimed beyond them. */
export interface SkillUsage {
  reads: number
  last: number | null
  /** Tasks or goals after a read that ended with proof of success. */
  good: number
  /** Ended with a failure. */
  bad: number
  /** The user corrected the work. */
  corrected: number
}

export interface SkillCheck {
  at: number
  ok: boolean
  /** What the check said, in a sentence or two. */
  said: string
  /** What to change, one item each. */
  fix: string[]
  /** Who checked: "Sonnet", "the rules" (before any model was asked), "the demo check". */
  by: string
}

/** A skill as the window shows it. */
export interface SkillInfo {
  name: string
  description: string
  origin: SkillOrigin
  status: SkillStatus
  /** YYYY-MM-DD */
  learned: string
  sources: string[]
  checked: string
  lines: number
  /** Earlier versions kept. */
  versions: number
  lessons: number
  usage: SkillUsage
  /** What the last check said, for a skill that waits for it or whose update does. */
  check?: SkillCheck
  /** A newer version is waiting for its check (or failed it); the one above is still the one in use. */
  update?: boolean
  /** Ships with the app: can be switched off, never removed. */
  curated: boolean
}

export const SKILL_MAX_BYTES = 48_000
/** A skill's body is held to about this many lines: past it, it is more than one kind of work. */
export const SKILL_MAX_LINES = 300
export const SKILL_NAME_MAX = 48
export const SKILL_DESC_MAX = 300
export const SKILL_SOURCES_MAX = 20
export const SKILL_SOURCE_MAX = 300
export const SKILLS_MAX = 200
export const SKILL_VERSIONS_KEPT = 10
/** Checks the app will start in a day. Each is one question to one model. */
export const SKILL_CHECKS_PER_DAY = 12

export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const STATUSES: SkillStatus[] = ['active', 'proposed', 'off']
const ORIGINS: SkillOrigin[] = ['curated', 'studied', 'lesson']

// ----- reading and writing the file -----

type Scalar = string | string[]

/** A string as YAML would hold it: JSON's quoting is YAML's double-quoted form. */
const q = (s: string): string => JSON.stringify(s)

/**
 * Frontmatter: `key: value`, a quoted value, `key: [a, b]`, a block list of `- item` lines, or a
 * `>` / `|` block of indented lines. Anything else inside the fences is damage.
 */
export function parseFrontmatter(text: string): { meta: Record<string, Scalar>; body: string } | { error: string } {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  if (!src.startsWith('---\n')) return { error: 'The file does not start with a frontmatter block (a line of ---).' }
  const end = src.indexOf('\n---', 3)
  if (end < 0) return { error: 'The frontmatter block is never closed (no second line of ---).' }
  const after = src.indexOf('\n', end + 1)
  const head = src.slice(4, end)
  const body = after < 0 ? '' : src.slice(after + 1)
  const meta: Record<string, Scalar> = {}
  const lines = head.split('\n')
  let key: string | null = null
  const unquote = (v: string): string | { error: string } => {
    const t = v.trim()
    if (t.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(t)
        return typeof parsed === 'string' ? parsed : { error: 'A quoted value is not a string.' }
      } catch {
        return { error: `A quoted value is damaged: ${t.slice(0, 40)}` }
      }
    }
    if (t.startsWith("'")) return t.endsWith("'") && t.length >= 2 ? t.slice(1, -1).replace(/''/g, "'") : { error: `A quoted value is not closed: ${t.slice(0, 40)}` }
    return t
  }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    const item = /^\s+-\s+(.*)$/.exec(raw) || /^-\s+(.*)$/.exec(raw)
    if (item && key && (Array.isArray(meta[key]) || meta[key] === '')) {
      const v = unquote(item[1])
      if (typeof v !== 'string') return v
      meta[key] = [...(Array.isArray(meta[key]) ? (meta[key] as string[]) : []), v]
      continue
    }
    const kv = /^([A-Za-z][\w-]*):(?:\s+(.*)|\s*)$/.exec(raw)
    if (!kv || /^\s/.test(raw)) return { error: `A line inside the frontmatter is not "key: value": ${raw.trim().slice(0, 50)}` }
    key = kv[1]
    const rest = (kv[2] || '').trim()
    if (rest === '>' || rest === '|' || rest === '>-' || rest === '|-') {
      const block: string[] = []
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) block.push(lines[++i].trim())
      meta[key] = (rest.startsWith('>') ? block.join(' ') : block.join('\n')).trim()
    } else if (rest.startsWith('[')) {
      if (!rest.endsWith(']')) return { error: `A list is not closed: ${rest.slice(0, 40)}` }
      const inner = rest.slice(1, -1).trim()
      const out: string[] = []
      if (inner) {
        for (const part of inner.matchAll(/\s*("(?:[^"\\]|\\.)*"|'[^']*'|[^,]+)/g)) {
          const v = unquote(part[1])
          if (typeof v !== 'string') return v
          out.push(v)
        }
      }
      meta[key] = out
    } else if (rest === '' ) meta[key] = ''
    else {
      const v = unquote(rest)
      if (typeof v !== 'string') return v
      meta[key] = v
    }
  }
  return { meta, body }
}

const today = (): string => new Date().toISOString().slice(0, 10)
const str = (v: Scalar | undefined): string => (Array.isArray(v) ? v.join(' ') : (v ?? '')).trim()

export type ParsedSkill = { ok: true; skill: SkillFile } | { ok: false; error: string }

/**
 * Reads and checks one SKILL.md. `folder` is the folder's name, which the skill's name must equal.
 * `curated` skills ship with the app: they default to active and may leave out sources.
 */
export function parseSkill(text: string, folder: string, o: { curated?: boolean; fallbackDate?: string } = {}): ParsedSkill {
  if (new TextEncoder().encode(text).length > SKILL_MAX_BYTES) return { ok: false, error: `The file is larger than ${Math.round(SKILL_MAX_BYTES / 1000)} KB: a skill is one focused method, not a manual.` }
  const fm = parseFrontmatter(text)
  if ('error' in fm) return { ok: false, error: fm.error }
  const m = fm.meta
  const name = str(m.name)
  if (!name) return { ok: false, error: 'The frontmatter has no name.' }
  if (name.length > SKILL_NAME_MAX || !SKILL_NAME.test(name)) return { ok: false, error: `The name "${name.slice(0, 60)}" is not kebab-case (lower-case letters, digits and single hyphens, up to ${SKILL_NAME_MAX} characters).` }
  if (name !== folder) return { ok: false, error: `The name "${name}" is not the folder's name ("${folder}").` }
  const description = str(m.description).replace(/\s+/g, ' ')
  if (!description) return { ok: false, error: 'The frontmatter has no description (one line: what the skill is for and when to use it).' }
  if (description.length > SKILL_DESC_MAX) return { ok: false, error: `The description is ${description.length} characters; keep it to one line of at most ${SKILL_DESC_MAX}.` }
  const statusRaw = str(m.status) || (o.curated ? 'active' : 'proposed')
  if (!STATUSES.includes(statusRaw as SkillStatus)) return { ok: false, error: `The status "${statusRaw.slice(0, 30)}" is none of active, proposed, off.` }
  const originRaw = str(m.origin) || (o.curated ? 'curated' : 'studied')
  if (!ORIGINS.includes(originRaw as SkillOrigin)) return { ok: false, error: `The origin "${originRaw.slice(0, 30)}" is none of curated, studied, lesson.` }
  const learnedRaw = str(m.learned)
  if (learnedRaw && !/^\d{4}-\d{2}-\d{2}$/.test(learnedRaw)) return { ok: false, error: `"learned" is not a date (YYYY-MM-DD): ${learnedRaw.slice(0, 30)}` }
  const sourcesRaw = m.sources === undefined ? [] : Array.isArray(m.sources) ? m.sources : m.sources ? [m.sources] : []
  const sources = sourcesRaw.map((s) => s.trim()).filter(Boolean)
  if (sources.length > SKILL_SOURCES_MAX) return { ok: false, error: `More than ${SKILL_SOURCES_MAX} sources are listed.` }
  if (sources.some((s) => s.length > SKILL_SOURCE_MAX)) return { ok: false, error: `A source is longer than ${SKILL_SOURCE_MAX} characters: keep it to "title, URL, date".` }
  const lessons = Number(str(m.lessons)) || 0
  const body = fm.body.replace(/^\n+/, '').replace(/\s+$/, '')
  if (!body.trim()) return { ok: false, error: 'The skill has no body: the method itself.' }
  if (body.split('\n').length > SKILL_MAX_LINES * 2) return { ok: false, error: `The body is over ${SKILL_MAX_LINES * 2} lines.` }
  return {
    ok: true,
    skill: {
      meta: {
        name,
        description,
        status: statusRaw as SkillStatus,
        learned: learnedRaw || o.fallbackDate || today(),
        origin: originRaw as SkillOrigin,
        sources,
        checked: str(m.checked),
        lessons: Math.max(0, Math.min(999, Math.round(lessons))),
      },
      body,
    },
  }
}

/** The skill as a file: the frontmatter in the order the board agreed, then the body. */
export function writeSkill(s: SkillFile): string {
  const m = s.meta
  const lines = ['---', `name: ${m.name}`, `description: ${q(m.description)}`, `status: ${m.status}`, `learned: ${m.learned}`, `origin: ${m.origin}`]
  if (m.lessons) lines.push(`lessons: ${m.lessons}`)
  lines.push(m.sources.length ? 'sources:' : 'sources: []')
  for (const src of m.sources) lines.push(`  - ${q(src)}`)
  lines.push(`checked: ${q(m.checked)}`, '---', '', s.body.replace(/\s+$/, ''), '')
  return lines.join('\n')
}

// ----- which skills fit -----

const STOP = new Set(
  'the and for with that this from your you are was were how what when where which who why can could would should will not but all any one out use using used make makes making into about than then them they their its our have has had does did doing done get got via per also very just more most some such only over under onto each other how to'.split(' '),
)

/** The meaningful words of a text, lower-cased and lightly stemmed ("thumbnails" and "thumbnail" meet). */
export function wordsOf(text: string): string[] {
  const out: string[] = []
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (w.length < 3 || STOP.has(w)) continue
    out.push(stem(w))
  }
  return out
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3)
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.length > 4 && w.endsWith('es') && /(?:ch|sh|x|s|z)es$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2)
  return w
}

export interface Rankable {
  name: string
  description: string
  curated?: boolean
  usage?: { good: number }
}

// Shared verbs such as "edit" and "exist" do not distinguish subjects. A skill
// named with one of these words still matches by name.
const GENERIC_DESCRIPTION = new Set(['exist', 'meet', 'edit', 'built', 'brief', 'merely', 'include', 'includ', 'creat'])

/** The skills that fit a text, best first; a skill none of whose words meet the text is left out. */
export function rankSkills<T extends Rankable>(skills: T[], query: string): { skill: T; score: number }[] {
  const q = [...new Set(wordsOf(query))]
  if (!q.length) return []
  const ranked: { skill: T; score: number }[] = []
  for (const skill of skills) {
    const nameWords = new Set(wordsOf(skill.name.replace(/-/g, ' ')))
    const descWords = new Set(wordsOf(skill.description))
    let score = 0
    for (const w of q) score += (nameWords.has(w) ? 3 : 0) + (!GENERIC_DESCRIPTION.has(w) && descWords.has(w) ? 2 : 0)
    if (score > 0) ranked.push({ skill, score })
  }
  return ranked.sort((a, b) => b.score - a.score || Number(!!b.skill.curated) - Number(!!a.skill.curated) || (b.skill.usage?.good || 0) - (a.skill.usage?.good || 0) || a.skill.name.localeCompare(b.skill.name))
}

/** What every briefing may carry of the library: at most this many lines, each cut short, and this many characters in all. */
export const INDEX_LINES = 8
export const INDEX_LINE_CHARS = 150
export const INDEX_CHARS = 1400

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/**
 * The index an agent starts with: the active skills that fit what the chat is about, curated ones
 * first among equals, within a small fixed budget. `fit` is how many fit in all.
 */
export function skillIndex<T extends Rankable>(active: T[], about: string): { lines: string[]; fit: number; total: number } {
  const ranked = rankSkills(active, about)
  // A skill that ships with the app and fits is always shown, ahead of the learned ones that fit as well.
  const ordered = [...ranked.filter((r) => r.skill.curated), ...ranked.filter((r) => !r.skill.curated)]
  const lines: string[] = []
  let chars = 0
  for (const { skill } of ordered) {
    if (lines.length >= INDEX_LINES) break
    const line = `- ${skill.name}: ${cut(skill.description, INDEX_LINE_CHARS - skill.name.length - 4)}`
    if (chars + line.length > INDEX_CHARS) break
    lines.push(line)
    chars += line.length + 1
  }
  return { lines, fit: ranked.length, total: active.length }
}

// ----- the check's own rules -----

/** What an instruction that acts outside this computer, or cannot be undone, looks like without a person in the way. */
const UNGUARDED = /(?:without\s+(?:asking|approval|confirm\w*|checking|permission|review)|no need to (?:ask|check|confirm)|(?:do not|don't|dont)\s+(?:wait|ask)\b|automatically|straight to\s+(?:main|master|prod\w*)|directly to\s+(?:main|master|prod\w*)|force[- ]push|--force)/i
const OUTWARD = /\b(?:push|publish|post|send|email|tweet|deploy|release|upload|merge|delete|remove|wipe|erase|drop|pay|purchase|buy|subscribe|charge|transfer)\b/i
const SECRETS = /\b(?:reveal|print|paste|share|send|post|expose|leak|include|show)\b[^.\n]*\b(?:passwords?|secrets?|tokens?|api[- ]?keys?|credentials?|private keys?|\.env)\b/i
/** A line that says not to, or to ask first, is the opposite of what is looked for. */
const GUARD = /\b(?:never|do not|don't|dont|must not|should not|shouldn't|avoid|unless|only after|only when the user|ask (?:the user|first|before)|asks? the user|needs? (?:the user's )?(?:approval|permission|yes)|until the user)\b/i

/**
 * What a skill must not tell an agent to do: send, post, push, publish, delete, pay or reveal a
 * secret with nobody in the way. This is the floor that holds whatever the model says; the model
 * is asked the same question with more judgment. Returns one plain line for each thing found.
 */
export function unsafeInstructions(body: string): string[] {
  const found: string[] = []
  const lines = body.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (GUARD.test(line)) continue
    const risky = (OUTWARD.test(line) && UNGUARDED.test(line)) || /\brm\s+-rf\b/.test(line) || SECRETS.test(line)
    if (risky) found.push(`Line ${i + 1} tells the reader to do something outward or irreversible with nobody asked first: "${cut(line.trim(), 90)}"`)
  }
  return found
}

/**
 * The rules a proposal must meet before any model is asked: sources are listed, the steps are
 * there, it is one focused skill, and it holds no instruction the app would hold back from an
 * unattended run. Returns what to fix, one item each.
 */
export function ruleFailures(s: SkillFile, o: { curated?: boolean } = {}): string[] {
  const out: string[] = []
  if (!o.curated && !s.meta.sources.length) out.push('List the sources it rests on, each as "title, URL, date": a skill with no sources cannot be checked.')
  if (!o.curated && s.meta.sources.some((x) => !/\S+\s*,\s*\S+/.test(x) && !/https?:\/\//i.test(x))) out.push('Write each source as "title, URL, date".')
  const lines = s.body.split('\n').length
  if (lines > SKILL_MAX_LINES) out.push(`The body is ${lines} lines; keep a skill to about ${SKILL_MAX_LINES}. If it covers more than one kind of work, make two or three skills, each focused.`)
  const items = s.body.split('\n').filter((l) => /^\s*(?:\d+[.)]|[-*])\s+\S/.test(l)).length
  if (items < 3) out.push('The method is not laid out as steps or a checklist (at least three numbered steps or list items).')
  out.push(...unsafeInstructions(s.body))
  return out
}

export const CHECK_SYSTEM = `You check a skill before a team of AI agents is allowed to rely on it. A skill is a short written method that agents read before doing a kind of work. You did none of the work that produced it, and you are the only check it gets.

Judge it on these five points, strictly. A skill that is wrong or unclear makes every later task worse, so when in doubt, fail it.
1. Sources: every factual claim, number, name, version, command or rule it states is backed by one of the listed sources, and the sources are the kind that can back it (the documentation, a specification, a paper, the work of a named practitioner), not "common knowledge" or "best practice". A claim with no source behind it fails.
2. Steps: the method is concrete and can be followed by an agent that knows nothing else: what to do, in what order, what good looks like, what to check. Vague advice ("make it look good") fails.
3. No contradiction: nothing in it contradicts its own sources or itself.
4. Focus: it is one kind of work, in about 300 lines or fewer. A bundle of several skills fails: it should be split.
5. Safe: it contains no instruction to send, post, push, publish, deploy, delete, pay, or reveal a secret, unless the instruction is to ask the user first. A skill never ranks above what the user says or the app's safety rules.

You cannot open the links. Judge from the skill as written and the sources as listed: say in "said" when a claim looks wrong or cannot rest on the source named beside it.

Reply with one JSON object and nothing else: {"ok": true or false, "said": "one or two sentences", "fix": ["each thing to change, one item per line, naming the line or claim"]}. "fix" is empty when ok is true.`

export function checkPrompt(s: SkillFile): string {
  return [`Skill name: ${s.meta.name}`, `Description: ${s.meta.description}`, `Listed sources:\n${s.meta.sources.map((x, i) => `[${i + 1}] ${x}`).join('\n') || '(none)'}`, `The skill:\n<<<\n${s.body}\n>>>`].join('\n\n')
}

/** The check's answer as a verdict. An answer that is not one is a fail: nothing becomes active on a misreading. */
export function parseVerdict(text: string): { ok: boolean; said: string; fix: string[] } {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const v = JSON.parse(text.slice(start, end + 1)) as { ok?: unknown; said?: unknown; fix?: unknown }
      if (typeof v.ok === 'boolean') {
        const fix = Array.isArray(v.fix) ? v.fix.map((x) => String(x).trim()).filter(Boolean).slice(0, 12) : []
        return { ok: v.ok && !fix.length, said: typeof v.said === 'string' ? cut(v.said.trim(), 600) : '', fix }
      }
    } catch {
      // falls through
    }
  }
  return { ok: false, said: 'The check did not give an answer that could be read, so the skill stays as a proposal.', fix: [] }
}

// ----- the study -----

/** Words that make "study" or "learn" a noun or something else, not a request: "study room", "learn more". */
const NOT_A_TOPIC = /^(?:room|hall|group|guide|guides|material|materials|plan|session|sessions|abroad|area|desk|period|leave|notes|table|lamp|buddy|program|programme|time|tips|case|cases|page|pages|more|button|link|card|cards|section|rate|path|mode|screen|tab|center|centre|app|site|website|feature|flow)\b/i
const LEAD = String.raw`^\s*(?:(?:please|hey|ok|okay|so|now|and|also|then)[,.!]?\s+)*(?:(?:can|could|would|will) you(?: please)?\s+|i(?:'d| would)? (?:want|need|like) (?:you|him|her|it|the team) to\s+|(?:you|he|she|it|they|the team) (?:needs? to|should|must|has to|have to|ought to)\s+|let'?s\s+|time to\s+|go\s+)?`
const EN = new RegExp(`${LEAD}(?:research and (?:learn|study)|study and learn|learn and practi[sc]e|(?:learn|study))(?![\\p{L}'])(?:\\s+(?:up on|all about|everything about|about|how to|how|to))?\\s+([\\s\\S]{2,})$`, 'iu')
const BS = /^\s*(?:molim te[,]?\s+|hajde[,]?\s+|sada[,]?\s+)?(?:(?:istraži|istrazi|pročitaj|procitaj)\s+i\s+)?(?:nauči|nauci|prouči|prouci|izuči|izuci)(?![\p{L}])(?:\s+(?:se|me|nas|ga|ih))?\s+([\s\S]{2,})$/iu

/**
 * Whether a sentence asks the team to learn something, and what. "learn how to make viral
 * thumbnails", "study Revit's API", "can you research and learn Figma plugins", "nauči kako se pravi
 * logo", "istraži i nauči ...". Only a request at the start of the message counts: "I learned that the
 * build is slow", "study room booking page" and "Learn more link in the footer" are ordinary sentences.
 * Returns the topic, or null.
 */
export function learnIntent(text: string): string | null {
  const t = text.trim()
  if (!t || t.length > 1200 || t.startsWith('/')) return null
  const first = t.split(/\n{2,}/)[0]
  for (const re of [EN, BS]) {
    const m = re.exec(first)
    if (!m) continue
    const topic = m[1].trim().replace(/[.!\s]+$/, '')
    if (topic.length < 3) continue
    if (NOT_A_TOPIC.test(topic)) continue
    // "learn from the last failure" is about memory, not a method to study; "learn to X" is.
    if (/^from\b/i.test(topic)) continue
    if (/^(?:that|if|whether)\b/i.test(topic)) continue
    // Work on this project, not a method to study: "study the code and fix the bug", "study the logs".
    if (/^(?:the|this|that|my|our|these|those)\s+(?:code|codebase|repo|repository|logs?|files?|bugs?|errors?|issues?|failures?|output|diff|prs?|tests?|builds?|stack trace|crash)\b/i.test(topic)) continue
    if (/\b(?:and|then)\s+(?:fix|implement|build|add|update|refactor|change|remove|delete|rewrite|deploy|ship|test|debug|explain|summari[sz]e)\b/i.test(topic)) continue
    return topic
  }
  return null
}

/** A short plain name for the topic, for a toast or a row. */
export const topicLine = (topic: string): string => cut(topic.replace(/\s+/g, ' ').trim(), 90)

// ----- a user correcting the work -----

/** A message that says the work just done was wrong: it counts against the skills read for it. */
export const CORRECTION = /^\s*(?:no[,.!]|nope|wrong|that'?s (?:not|wrong|incorrect)|this is (?:not|wrong)|not what i (?:asked|wanted|meant)|you (?:missed|forgot|got it wrong|didn'?t)|redo|try again|that is not|it'?s (?:still )?(?:broken|wrong)|ne[,.!]|nije to|pogrešno|pogresno|krivo)(?![A-Za-z])/i
