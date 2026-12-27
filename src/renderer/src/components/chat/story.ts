// While a team is at work its lead mostly waits: it looks at the tasks, ticks off the plan and says that it is still
// waiting, once for every report that comes in. One line stands for all of that and rewrites itself; pressed, it opens
// to every row it stands for (10.0).
//
// Only what is surely nothing but waiting goes into it. The rule is a list of what may go, never a list of what may
// not: a reply goes in when each of its words is a word of waiting, a teammate's name or the title of a task. Words the
// list does not know, a question mark, code, a link or another language: the reply stays where it is. So does a report
// that did not end well, a question, a note and every step that did something.
// Pure, so scripts/checks/calm10.ts can check it.

import type { Item } from '../../../../shared/types'
import { teamPart } from '../../../../shared/tools'
import { incompleteReport } from '../../../../shared/outcome'
import type { ActivityItem, Block } from './blocks'

/** The lead's waiting, in one line. */
export interface StoryBlock {
  type: 'story'
  key: string
  open: boolean
  /** The tasks this piece of work handed out: how many are back, and who is still at it, is said from them. */
  tasks: string[]
  /** The rows it stands for, so a jump to one of them can open it. */
  ids: string[]
  /** The work it belongs to is over. */
  over: boolean
}

// ───────────── a reply that says nothing but that it waits ─────────────

const WORDS = new Set((
  'got it ok okay good great thanks thank noted fine both all each every other others another rest remaining last final first second third next now then still yet just only ' +
  'waiting wait waits for on to until till while once when as soon before after so far meanwhile ' +
  'the a an and or of in is are was were has have had been be am will im ill ive were well weve i we he she it its they them that thats this these those there here ' +
  'come comes coming came back report reports reported reporting result results reply replies answer answers angle angles piece pieces part parts task tasks job jobs stage stages ' +
  'done finished complete completed ready arrived landed out going keep keeps continue continues carry carries ' +
  'work works working at under way underway running runs review reviews reviewer research draft drafts version versions builder builders scouts scout judges judge images image pictures picture ' +
  'teammate teammates agent agents helper helpers team more remain remains ' +
  'plan updated checked look looking read reading put putting together them everything handed by from with'
).split(' '))
/** Without one of these it is no word about waiting at all. */
const ANCHOR = /\b(?:wait(?:ing|s)?|still|until|once|when|got it|are in|is in|noted|back|next)\b/i
/** Longer than this it says more than that. */
const MOST = 280

/** What makes it more than waiting, whatever its words: a question, code, a link, a list, a sum of money, a sign of danger, or something the reader is told to do. */
const MORE = /[?`#|<>[\]{}*_~$€£%@⚠]|https?:|\n\s*\n|\n\s*(?:[-+]|\d+\.)\s|(?:^|[.;:!]\s+)(?:please|look|read|check|review|keep|put|wait)\b/i
/** How many are back or left. Any other number could be what was found out. */
const N = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)'
const COUNT = new RegExp(`\\b${N} of (?:the )?${N}\\b|\\b(?:other|last|remaining) ${N}\\b|\\b${N}(?= (?:more|parts?|tasks?|reports?|pieces?|others?|agents?|teammates?|helpers?|jobs?|(?:are|is) (?:back|in|out|left|done|still)|left|to go)\\b)`, 'gi')

const letters = (s: string): string[] => s.toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || []

/** A name in bold is still a name. */
const plain = (s: string): string => s.replace(/\*\*([^*\n]+)\*\*/g, '$1')

function bare(text: string, known: readonly string[]): string {
  let t = ` ${text.trim()} `
  // The longest first: "Claude 3" before "Claude".
  for (const k of [...known].filter((x) => x.trim().length > 1).sort((a, b) => b.length - a.length)) t = t.split(k).join(' \u0002 ')
  return t.replace(COUNT, ' ')
}

/** `known`: the names of the teammates and the titles of the tasks, which may stand in it as they are. */
export function onlyWaits(text: string, known: readonly string[]): boolean {
  const t = plain(text).trim()
  return !!t && t.length <= MOST && !MORE.test(t) && ANCHOR.test(t) && letters(bare(t, known)).every((w) => WORDS.has(w))
}

/** The same of a reply that is still being written: its last word may be half there, and a name of two words too. */
export function waitsSoFar(text: string, known: readonly string[]): boolean {
  // A name in bold may not be closed yet.
  const t = text.replace(/\*\*(?=\p{L}|[\s.,;:]|$)|\*$/gu, '').trimStart()
  // "Wait" may still become "Waiting": what a word tells one to do is looked at once the word is whole.
  if (t.length > MOST || MORE.test(t.replace(/[\p{L}\p{N}]+$/u, ''))) return false
  const words = letters(bare(t, known))
  if (words.length && !/[\s.,;:]$/.test(t)) words.pop()
  const parts = new Set(known.flatMap(letters))
  // A number stands before the word that says what it counts: the next word settles it.
  return words.every((w, i) => WORDS.has(w) || parts.has(w) || (i >= words.length - 2 && new RegExp(`^${N}$`, 'i').test(w)))
}

// ───────────── steps that keep house ─────────────

const HOUSE = new Set(['task_status', 'roster', 'board_read', 'rate_work', 'watch_list', 'skill_list'])
/** A step that looks after the work instead of doing any of it. One that went wrong is worth seeing. */
export function keepsHouse(it: ActivityItem): boolean {
  if (it.kind !== 'tool' || it.status === 'error') return false
  if (/^(?:TodoWrite|Todo|update_plan|Plan|ToolSearch)$/i.test(it.name)) return true
  const input = it.input && typeof it.input === 'object' ? (it.input as Record<string, unknown>) : {}
  return it.name.startsWith('mcp__team__') && HOUSE.has(teamPart(it.name.slice('mcp__team__'.length), input))
}

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>
const itemOf = (b: Block): Item | null => (b.type === 'item' ? b.item : null)
/** A report that is in and says nothing went wrong: its row is only its title and a tick. */
export const cameBack = (it: Item): it is Of<'peer'> => it.kind === 'peer' && it.tag === 'result' && it.status === 'done' && !!it.title && !incompleteReport(it.text)

export interface Told {
  blocks: (Block | StoryBlock)[]
  /** Replies being written that so far say nothing but that they wait, by the block that must hold still: the name over it, and itself. */
  hold: Map<string, string>
}

/**
 * One piece of work, from the block after the message that set it off. `over`: nothing of it is under way. Before the
 * first task was handed out there is nothing to wait for, and nothing changes.
 */
export function tellStory(blocks: Block[], from: number, to: number, o: { key: string; over: boolean; known: readonly string[]; hand: ReadonlyMap<string, boolean>; prev?: ReadonlyMap<string, StoryBlock>; kept?: Map<string, StoryBlock> }): Told {
  const hold: Told['hold'] = new Map()
  let first = -1
  const tasks: string[] = []
  const known = [...o.known]
  for (let i = from; i < to; i++) {
    const b = blocks[i]
    if (b.type !== 'delegates') continue
    if (first < 0) first = i
    for (const d of b.items) {
      tasks.push(d.taskId)
      known.push(d.title)
    }
  }
  if (first < 0) return { blocks: blocks.slice(from, to), hold }

  // The last words of finished work are its answer, whatever they say.
  let answer = -1
  if (o.over) for (let i = to - 1; i > first && answer < 0; i--) if (itemOf(blocks[i])?.kind === 'assistant') answer = i

  const away = new Set<number>()
  let start = first + 1
  for (let i = first + 1; i <= to; i++) {
    const it = i < to ? itemOf(blocks[i]) : null
    if (i < to && it?.kind !== 'turn') continue
    // One reply, with what came in before it: [start, i).
    const last = i === to
    let label = -1
    let says = 0
    let writing = -1
    const soft: number[] = []
    for (let j = start; j < i; j++) {
      const b = blocks[j]
      const row = itemOf(b)
      if (b.type === 'label') label = j
      else if (row?.kind === 'peer') {
        if (cameBack(row)) away.add(j)
      } else if (b.type === 'activity' && b.items.every((x) => x.kind === 'thinking' || keepsHouse(x))) {
        if (b.items.some((x) => x.kind === 'tool')) away.add(j)
        else soft.push(j)
      } else if (row?.kind === 'assistant' && row.streaming && last && !o.over) writing = j
      else if (row?.kind === 'assistant' && j !== answer && onlyWaits(row.text, known)) away.add(j)
      else says++
    }
    // What was thought over nothing but waiting goes with it.
    if (!says) for (const j of soft) away.add(j)
    if (writing >= 0) {
      hold.set(blocks[writing].key, (blocks[writing] as { item: Item }).item.id)
      if (!says && label >= 0) hold.set(blocks[label].key, (blocks[writing] as { item: Item }).item.id)
    } else if (!says && i > start) {
      if (label >= 0) away.add(label)
      // The turn row of a reply that only waited. The last one of finished work says what came of it, and stays.
      if (!last && !(o.over && blocks.slice(i + 1, to).every((b) => itemOf(b)?.kind !== 'turn'))) away.add(i)
    }
    start = i + 1
  }
  // A name alone, or the end of a reply, is no line's worth.
  const rows = [...away].filter((i) => blocks[i].type !== 'label' && itemOf(blocks[i])?.kind !== 'turn')
  if (!rows.length) return { blocks: blocks.slice(from, to), hold }

  const at = Math.max(...away)
  const run = [...away].sort((a, b) => a - b).map((i) => blocks[i])
  const key = `story-${o.key}`
  const open = o.hand.get(key) ?? false
  const ids = run.flatMap((b) => (b.type === 'item' ? [b.item.id] : b.type === 'label' ? [] : (b.items as { id: string }[]).map((x) => x.id)))
  const old = o.prev?.get(key)
  const story: StoryBlock = old && old.open === open && old.over === o.over && old.ids.length === ids.length && old.tasks.length === tasks.length ? old : { type: 'story', key, open, tasks, ids, over: o.over }
  o.kept?.set(key, story)
  const out: Told['blocks'] = []
  for (let i = from; i < to; i++) {
    if (!away.has(i)) out.push(blocks[i])
    if (i !== at) continue
    out.push(story)
    if (open) out.push(...run)
  }
  return { blocks: out, hold }
}

// ───────────── what the line says ─────────────

export const listed = (names: string[], most = 3): string => {
  const shown = names.length > most ? names.slice(0, most - 1) : names
  const more = names.length - shown.length
  const all = more ? [...shown, `${more} more`] : shown
  return all.length < 2 ? all[0] || '' : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`
}

/**
 * "3 of 5 parts are back, waiting for Hello and Claude 3". From the state of the tasks, never from what the lead wrote
 * about them. `out`: who still has one. `lead`: named while it goes on with what came back.
 */
export function storyWords(s: { total: number; back: number; out: string[]; over: boolean; lead?: string }): string {
  const { total, back, out } = s
  if (!total) return s.over ? 'Waited for the team' : 'Waiting for the team'
  const parts = `${back} of ${total} parts`
  const are = back === 1 ? 'is' : 'are'
  if (s.over) return total === 1 ? (back ? 'The part that was handed out came back' : 'The part that was handed out did not come back') : back === total ? `All ${total} parts came back` : `${parts} came back`
  if (out.length) return back ? `${parts} ${are} back, waiting for ${listed(out)}` : `Waiting for ${listed(out)}`
  const goes = s.lead ? `, ${s.lead} ${total === 1 ? 'goes on with it' : 'is putting them together'}` : ''
  return total === 1 ? `The part is back${goes}` : back === total ? `All ${total} parts are back${goes}` : `${parts} ${are} back${goes}`
}
