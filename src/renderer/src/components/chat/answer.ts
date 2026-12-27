// The answer at the end of a job whose result stands on the stage (10.0). What it says first, and everything a person
// has to decide or be warned of, stays word for word; what only says how it was done (which files, the code, the
// checks) goes behind the one line under it, which says what is there.
//
// Only what is surely such detail goes: a block of program code, a list in which every line is about a file, a sentence
// about a check that passed, and the heading that stands over nothing else. A block that asks, decides, warns or tells
// the reader to do something is never detail, and neither is one the rules do not know. In another language than English
// a warning cannot be told apart, so there only program code goes.
// Pure, so scripts/checks/calm10.ts can check it.

export interface Split {
  /** What stays, in the order it was written. */
  first: string
  /** What stands behind the line. Empty: nothing was moved, the answer is as it was. */
  rest: string
  /** There is program code in it. */
  code: boolean
}

interface Part { kind: 'text' | 'heading' | 'list' | 'code' | 'other'; text: string; level?: number; lang?: string }

/** Something the reader has to know, decide or do. In doubt it is one. */
const ATTENTION = new RegExp(
  [
    '[?⚠]',
    '\\b(?:decide[sd]?|decision|choos(?:e|ing)|choice|chose|picked|prefer|opinion|agree|confirm|approv\\w*|permission|allow(?:ed)?|sign[- ]?(?:in|up)|log ?in)\\b',
    '\\b(?:you|your|yours|yourself|please|let me know|say the word|tell me|up to|want|should|must|need(?:s|ed)?|have to|has to|ought)\\b',
    '\\b(?:warn\\w*|caution|careful\\w*|note|attention|important|risk\\w*|danger\\w*|beware|heads[- ]up|caveat\\w*|limit\\w*|assum\\w*|guess\\w*|unsure|uncertain|unclear|probably|maybe|might|may)\\b',
    "\\b(?:not|no|never|none|nothing|nobody|without|cannot|can['’]?t|couldn['’]?t|didn['’]?t|doesn['’]?t|don['’]?t|won['’]?t|isn['’]?t|aren['’]?t|wasn['’]?t|haven['’]?t|hasn['’]?t|unable|un(?:tested|verified|finished|checked|done|resolved|solved))\\b",
    '\\b(?:but|however|although|though|except|unless|instead|only|still(?! (?:water|life|images?|frames?|pictures?|photos?)\\b)|yet|until|todo|to do|left (?:out|open)|open (?:point|question|issue)s?|skipp?ed|remain\\w*|missing|incomplete|partial\\w*|temporar\\w*|placeholder\\w*|stub\\w*|fake|mock\\w*|hard-?coded)\\b',
    '\\b(?:fail\\w*|error\\w*|bug\\w*|broke\\w*|problem\\w*|issue\\w*|wrong\\w*|crash\\w*|vulnerab\\w*|insecure|unsafe|leak\\w*|secret\\w*|password\\w*|token\\w*|api key\\w*|credential\\w*|expos\\w*|lost|loss|delet\\w*|remov\\w*|drop(?:s|ped)?|overwr\\w*|replac\\w*|disabl\\w*|breaking|incompatib\\w*|deprecat\\w*|migrat\\w*|manual\\w*|restart\\w*|install\\w*|deploy\\w*|publish\\w*|sent|send|paid|pay|cost\\w*|charge\\w*|expire\\w*)\\b',
    '\\b(?:run this|run the following|to (?:start|try|use|open|run|see) it|open (?:it|the)|paste|copy (?:it|this))\\b',
  ].join('|'),
  'i',
)
export const wantsReading = (text: string): boolean => ATTENTION.test(text.replace(/`[^`\n]*`/g, ' '))

/** Languages of programs. A shell command is something to run, and words without a language can be a letter to send. */
const PROGRAM = /^(?:tsx?|jsx?|javascript|typescript|mjs|cjs|json[5c]?|css|scss|less|html?|xml|svg|vue|svelte|astro|py(?:thon)?|rb|ruby|go|golang|rs|rust|java|kt|kotlin|swift|c|h|cc|cpp|c\+\+|cs|csharp|php|sql|graphql|gql|prisma|ya?ml|toml|ini|diff|patch|lua|dart|scala|r|jl|ex|exs|elixir)$/i
/** A name of a file, a path, or a name out of the code. */
const FILEISH = /`(?:[\w@.~-]*[\\/][\w@.\\/~ -]*|[\w@.-]+\.[A-Za-z][A-Za-z0-9]{0,7}|[A-Za-z_$][\w$.]*\([^`]*\)|--?[\w-]+)`|(?:^|[\s(])(?:[\w@.-]+[\\/])+[\w@.-]+\.[A-Za-z0-9]{1,8}\b/
/** A sentence about a check that passed or about files, and nothing else. */
const CHECKED = /^(?:(?:all|both|the|i|we|every|\d[\d,. ]*)\b[^.!\n]{0,60})?\b(?:tests?|type ?checks?|type-?check|build|builds|lint|linter|checks?|suite|files?|commit|branch|diff)\b/i
const PASSED = /\b(?:pass(?:es|ed)?|clean|green|succeed(?:s|ed)|changed|touched|committed|ran)\b/i

/** A heading that says itself that what follows is how it was done. */
const DETAILS = /^(?:what (?:changed|i (?:did|changed|built)|was (?:done|built|changed))|(?:changed |new )?files?(?: changed| touched)?|changes?|checks?|tests?|testing|technical details?|details?|implementation|the code|code|how it (?:works|was (?:done|built|made)))$/i

const COMMON = new Set('the a an and of to in is are it its with for on that this as by from at all has have now both each'.split(' '))
/** Whether it is written in English: one word in eight is one of the smallest ones. */
export function english(text: string): boolean {
  const words = text.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ').toLowerCase().match(/\p{L}+/gu) || []
  return words.length > 0 && words.filter((w) => COMMON.has(w)).length * 8 >= words.length
}

const LIST = /^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+/

/** The answer in its blocks, as Markdown sees them. */
export function partsOf(text: string): Part[] {
  const out: Part[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = /^(\s{0,3})(`{3,}|~{3,})\s*([^\s`]*)/.exec(line)
    if (fence) {
      let j = i + 1
      while (j < lines.length && !new RegExp(`^\\s{0,3}${fence[2][0]}{${fence[2].length},}\\s*$`).test(lines[j])) j++
      out.push({ kind: 'code', text: lines.slice(i, j + 1).join('\n'), lang: fence[3].toLowerCase() })
      i = j + 1
      continue
    }
    const head = /^\s{0,3}(#{1,6})\s+\S/.exec(line)
    if (head) {
      out.push({ kind: 'heading', text: line, level: head[1].length })
      i++
      continue
    }
    if (/^\s*[|>]/.test(line) || /^\s{0,3}(?:[-*_]\s*){3,}$/.test(line) || /^\s*</.test(line)) {
      const quote = /^\s*[|>]/.test(line)
      let j = i + 1
      if (quote) while (j < lines.length && lines[j].trim() && /^\s*[|>]/.test(lines[j])) j++
      out.push({ kind: 'other', text: lines.slice(i, j).join('\n') })
      i = j
      continue
    }
    if (LIST.test(line)) {
      let j = i + 1
      // It goes on over an empty line when what follows is indented or one more point of it.
      while (j < lines.length && (lines[j].trim() ? !/^\s{0,3}(?:#{1,6}\s|`{3,}|~{3,})/.test(lines[j]) || /^\s{2,}/.test(lines[j]) : j + 1 < lines.length && (/^\s{2,}\S/.test(lines[j + 1]) || LIST.test(lines[j + 1])))) j++
      out.push({ kind: 'list', text: lines.slice(i, j).join('\n') })
      i = j
      continue
    }
    let j = i + 1
    while (j < lines.length && lines[j].trim() && !LIST.test(lines[j]) && !/^\s{0,3}(?:#{1,6}\s|`{3,}|~{3,}|[|>])/.test(lines[j])) j++
    const t = lines.slice(i, j).join('\n')
    // A line in bold with nothing after it is a heading, whatever it is made of.
    out.push(/^\s*(\*\*|__)[^*_\n]{1,80}\1:?\s*$/.test(t) ? { kind: 'heading', text: t, level: 9 } : { kind: 'text', text: t })
    i = j
  }
  return out
}

/** Every point of a list with the lines that belong to it. */
const points = (text: string): string[] => text.split(/\n(?=\s*(?:[-*+]|\d{1,3}[.)])\s+)/).map((x) => x.replace(LIST, ''))

function detail(p: Part, say: boolean): boolean {
  if (p.kind === 'code') return PROGRAM.test(p.lang || '')
  if (!say || wantsReading(p.text)) return false
  if (p.kind === 'list') return points(p.text).every((x) => FILEISH.test(x) || (CHECKED.test(x) && PASSED.test(x)))
  if (p.kind === 'text') return p.text.length <= 320 && CHECKED.test(p.text.trim()) && PASSED.test(p.text)
  return false
}

/** Less than this is not worth a line of its own. */
const WORTH = 60

const kept = new Map<string, Split>()

export function splitAnswer(text: string): Split {
  const had = kept.get(text)
  if (had) return had
  const parts = partsOf(text)
  const say = english(text)
  const away = parts.map((p) => detail(p, say))
  // The first thing it says is never detail, not even when it is about a test. A heading over it is no first thing.
  const lead = parts.findIndex((p) => p.kind !== 'heading')
  if (lead >= 0 && parts[lead].kind !== 'code') away[lead] = false
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]
    // A heading goes with what stands under it, up to the next one of its kind. A line in bold, or one that says itself
    // that the details follow, is a heading over the block after it only: what comes later stands on its own.
    if (p.kind === 'heading' && !wantsReading(p.text)) {
      let j = i + 1
      if (p.level === 9 || DETAILS.test(p.text.replace(/^[\s#*_]+|[\s#*_:]+$/g, ''))) away[i] = j < parts.length && away[j]
      else {
        while (j < parts.length && !(parts[j].kind === 'heading' && (parts[j].level || 9) <= (p.level || 9))) j++
        away[i] = j > i + 1 && away.slice(i + 1, j).every(Boolean)
      }
    }
    // "Here is the endpoint:" goes with the endpoint, unless it says what to do with it.
    if (p.kind === 'text' && i !== lead && i + 1 < parts.length && away[i + 1] && /:\s*$/.test(p.text) && !wantsReading(p.text) && say) away[i] = true
    // Code that the words before it ask the reader to use is not behind anything.
    if (p.kind === 'code' && away[i] && i > 0 && parts[i - 1].kind === 'text' && /:\s*$/.test(parts[i - 1].text) && (wantsReading(parts[i - 1].text) || !say)) away[i] = false
  }
  const join = (on: boolean): string => parts.filter((_, i) => away[i] === on).map((p) => p.text).join('\n\n')
  const rest = join(true)
  const out: Split = rest.length < WORTH || !join(false) ? { first: text, rest: '', code: false } : { first: join(false), rest, code: parts.some((p, i) => away[i] && p.kind === 'code') }
  kept.set(text, out)
  if (kept.size > 200) kept.delete(kept.keys().next().value as string)
  return out
}

/** What stands behind the line, in a few words: "8 files, tests passed, reviewed by Ada". `facts` are the record's own. */
export function behindWords(facts: readonly string[], split: Pick<Split, 'rest' | 'code'>): string {
  const out: string[] = []
  const files = facts.map((f) => /^(\d+) files? changed$/.exec(f)?.[1]).find(Boolean)
  if (files) out.push(files === '1' ? '1 file' : `${files} files`)
  const passed = facts.filter((f) => / passed$/.test(f))
  if (passed.length) out.push(passed.length === 1 ? passed[0] : 'checks passed')
  const by = facts.find((f) => f.startsWith('reviewed by '))
  if (by) out.push(by)
  if (split.code) out.push('the code')
  if (!out.length && facts.length) out.push(facts[0])
  const t = out.length ? out.join(', ') : split.rest ? 'How it was done' : ''
  return t.charAt(0).toUpperCase() + t.slice(1)
}
