// What a transcript looks like once work is over: the answer first. What the person said, the answers and the
// pictures stay where they are; the steps between them fold into one line that opens in place. Work under way is
// never folded, and neither is work that ended while the person was watching, until something new begins.
// Pure, so scripts/checks/settle90.ts can check it.

import type { Item } from '../../../../shared/types'
import { autoTurn, type Block } from './blocks'
import { factsIn, type Facts } from './recap'
import { tellStory, type StoryBlock } from './story'

/** Finished work, folded into one line. */
export interface FoldBlock {
  type: 'fold'
  key: string
  open: boolean
  held: Facts
  /** The accounts its facts mention, so the view knows whose names to look up. */
  agents: string[]
  /** The rows it stands for, so a jump to one of them can open it. */
  ids: string[]
}
export type ViewBlock = Block | FoldBlock | StoryBlock

/** A turn that ended, seen from the piece of work it belongs to. */
export interface TurnEnd {
  /** The same work went on after it, or is still going on: it was not the end of anything. */
  interim: boolean
  /** When that work began: when the message or the task that set it off was taken up. 0 when the rows do not reach back to it. */
  from: number
  /** When the person wanted it ready, where they gave a time. */
  due?: number
}

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>

const early = (it: Item): it is Of<'user'> | Of<'peer'> => (it.kind === 'user' ? !it.steered && !it.withdrawn && !it.unsent && !it.inputOnly : it.kind === 'peer' && it.tag === 'task')

/**
 * The rows in the order they read best. A message typed while an earlier one was still being worked on was written
 * down then, in the middle of that work; it belongs after the reply that ended before it was read. One that joined
 * the running work (steered) stays where it was said.
 */
export function inOrder(items: Item[]): Item[] {
  const turns: number[] = []
  /** Which turn answered a message, by the message. */
  const by = new Map<string, number>()
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.kind !== 'turn') continue
    turns.push(i)
    for (const id of it.inputIds || []) by.set(id, i)
  }
  if (!by.size) return items
  // The last message that was answered. Later ones wait or are being answered now; an earlier one without an answer
  // (from before this was kept) is left where it is.
  let known = -1
  for (let i = items.length - 1; i >= 0 && known < 0; i--) if (early(items[i]) && by.has(items[i].id)) known = i
  const after = new Map<number, Item[]>()
  const moved = new Set<number>()
  let next = 0 // the first turn row after the row being looked at
  for (let i = 0; i < items.length; i++) {
    while (next < turns.length && turns[next] < i) next++
    if (next >= turns.length) break
    const it = items[i]
    if (!early(it)) continue
    const own = by.get(it.id)
    const to = own !== undefined ? turns.indexOf(own, next) : i > known && (items[turns[next]] as Of<'turn'>).inputIds?.length ? turns.length : next
    if (to <= next) continue
    const at = turns[to - 1]
    moved.add(i)
    const list = after.get(at)
    if (list) list.push(it)
    else after.set(at, [it])
  }
  if (!moved.size) return items
  const out: Item[] = []
  for (let i = 0; i < items.length; i++) {
    if (!moved.has(i)) out.push(items[i])
    const more = after.get(i)
    if (more) out.push(...more)
  }
  return out
}

// ───────────── a transcript → its pieces of work ─────────────

interface Piece {
  /** The message or task that set it off, by its id. */
  key: string
  begin: Item | null
  /** Its blocks, without that message. */
  start: number
  end: number
}

/** `idle`: nothing was under way when it came. */
export function begins(it: Item, now: Item | null, idle: boolean): boolean {
  if (it.kind === 'user') return !it.steered && !it.withdrawn && !it.unsent && !it.inputOnly && (!it.queued || idle)
  if (it.kind === 'auto') return autoTurn(it)
  if (it.kind !== 'peer' || !idle || it.tag === 'result') return false
  // What teammates say to whoever leads belongs to the work the person asked for. To anyone else, a question or a
  // note that comes when the last work is over is something new.
  return it.tag === 'task' || now === null || now.kind === 'peer'
}

function piecesOf(blocks: Block[]): Piece[] {
  const out: Piece[] = []
  let cur: Piece = { key: 'top', begin: null, start: 0, end: 0 }
  let idle = true
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    const it = b.type === 'item' ? b.item : null
    if (it && begins(it, cur.begin, idle)) {
      cur.end = i
      if (cur.begin || cur.end > cur.start) out.push(cur)
      cur = { key: it.id, begin: it, start: i + 1, end: 0 }
      idle = false
    } else if (it?.kind === 'turn') idle = true
    else if (b.type !== 'label' && !(it && (it.kind === 'peer' || it.kind === 'notice'))) idle = false
  }
  cur.end = blocks.length
  out.push(cur)
  return out
}

// ───────────── what stays, what folds ─────────────

/** An earlier reply this long was an answer in itself, not a word on the way. */
const LONG = 600
/** Pictures stay on show, up to this many: they are what was asked for more often than not. */
const PICTURES = 4
/** Below this there is nothing to gain from folding. */
const MIN = 4

function weigh(b: Block): number {
  switch (b.type) {
    case 'label': return 0
    case 'screen': return MIN
    case 'delegates': return 2
    case 'item': return b.item.kind === 'turn' ? 0 : b.item.kind === 'assistant' ? 1 + Math.floor(b.item.text.length / 500) : 1
    default: return 1
  }
}

const kindOf = (b: Block): Item['kind'] | '' => (b.type === 'item' ? b.item.kind : '')
const idsOf = (b: Block): string[] => (b.type === 'item' ? [b.item.id] : b.type === 'label' ? [] : (b.items as { id: string }[]).map((i) => i.id))

/** Something in it still waits for the person, or for a task that is under way. */
function open(blocks: Block[], from: number, to: number, going: ReadonlySet<string>): boolean {
  for (let i = from; i < to; i++) {
    const b = blocks[i]
    if (b.type === 'delegates' && b.items.some((d) => going.has(d.taskId))) return true
    if (b.type === 'item' && (b.item.kind === 'permission' || b.item.kind === 'question' || b.item.kind === 'signin') && b.item.status === 'pending') return true
  }
  return false
}

/** Which of these blocks stay in view, by their index. */
/** `shown`: what was asked for stands on the stage, so pictures made on the way there fold too. */
function staying(blocks: Block[], from: number, to: number, shown = false): Set<number> {
  const keep = new Set<number>()
  // The last words of each turn, and which of them was the last of all.
  let last = -1
  let words = -1
  const said: number[] = []
  let turn = -1
  for (let i = from; i <= to; i++) {
    const kind = i < to ? kindOf(blocks[i]) : 'turn'
    if (kind === 'assistant') words = i
    if (kind !== 'turn') continue
    if (i < to) turn = i
    if (words >= 0) said.push((last = words))
    words = -1
  }
  if (turn >= 0) {
    keep.add(turn)
    // Why it ended the way it did, and what was said about it since.
    for (let i = turn - 1; i >= from && kindOf(blocks[i]) === 'notice'; i--) keep.add(i)
    for (let i = turn + 1; i < to; i++) if (kindOf(blocks[i]) === 'notice') keep.add(i)
  }
  // An answer given before the app sent the lead back to a failure is given again in full after it.
  let mended = -1
  for (let i = from; i < to; i++) if (blocks[i].type === 'item' && (blocks[i] as { item: Item }).item.kind === 'auto' && ((blocks[i] as { item: Item }).item as { of?: string }).of === 'repair') mended = i
  for (const i of said) {
    if (i < mended && last > mended) continue
    const b = blocks[i]
    if (i !== last && !(b.type === 'item' && b.item.kind === 'assistant' && b.item.text.length >= LONG)) continue
    // An answer in several parts, with nothing done between them, stays whole.
    for (let j = i; j >= from && (j === i || ['assistant', 'image', 'notice'].includes(kindOf(blocks[j]))); j--) keep.add(j)
  }
  const pictures: number[] = []
  for (let i = from; i < to; i++) {
    const b = blocks[i]
    if (b.type !== 'item') continue
    const it = b.item
    if (it.kind === 'image') pictures.push(i)
    // The person's own words, what the app did for a goal, a change of lead, and anything that still offers a way on:
    // what was noted from the person's words can be taken back there.
    else if (it.kind === 'user' || it.kind === 'auto' || (it.kind === 'fork' && !it.own) || (it.kind === 'notice' && (it.handover || it.review || (it.action && !it.action.done) || (it as { noted?: string[] }).noted?.length))) keep.add(i)
  }
  if (!shown) for (const i of pictures.slice(-PICTURES)) keep.add(i)
  return keep
}

const sameFacts = (a: Facts, b: Facts): boolean => a.problems === b.problems && a.reports === b.reports && a.facts.length === b.facts.length && a.facts.every((f, i) => f === b.facts[i])

export interface Settled {
  blocks: ViewBlock[]
  /** Every turn row, by its id. */
  ends: Map<string, TurnEnd>
  kept: Map<string, FoldBlock>
  /** The lines that stand for the lead's waiting (story.ts), and the replies held back while they say nothing else. */
  stories: Map<string, StoryBlock>
  hold: Map<string, string>
  /** Work whose result stands on the stage: the replies that are its answer, by the turn that ended it (answer.ts). */
  answers: Map<string, string[]>
}

/**
 * The transcript as it is shown. `may` is kept by the caller from one call to the next: the pieces of work that have
 * been folded. A finished one is added when the transcript is `fresh` (just opened), or, once something new has begun
 * after it, when `free` (nobody is reading further up, so nothing moves under their eyes). Work that left something to
 * look at folds as soon as it ends: `made` is when the thing on the stage came to be, 0 without one. `calm` remembers
 * which pieces those were.
 */
export function settle(
  blocks: Block[],
  o: { busy: boolean; going: ReadonlySet<string>; hand: ReadonlyMap<string, boolean>; may: Set<string>; fresh: boolean; free: boolean; prev: Map<string, FoldBlock>; made?: number; calm?: Set<string>; pictures?: boolean; known?: readonly string[]; stories?: Map<string, StoryBlock> },
): Settled {
  const ends: Settled['ends'] = new Map()
  const kept: Settled['kept'] = new Map()
  const stories: Settled['stories'] = new Map()
  const hold: Settled['hold'] = new Map()
  const answers: Settled['answers'] = new Map()
  const pieces = piecesOf(blocks)
  const out: ViewBlock[] = []
  let before = 0 // when the work before this one ended: a message that waited for it was taken up then
  pieces.forEach((p, n) => {
    const latest = n === pieces.length - 1
    const over = !(latest && o.busy) && !open(blocks, p.start, p.end, o.going)
    let closed = p.start // one past its last turn row
    let end = ''
    const from = p.begin ? Math.max(p.begin.ts, before) : 0
    const due = p.begin?.kind === 'user' && p.begin.readyBy ? { due: p.begin.readyBy } : undefined
    for (let i = p.start; i < p.end; i++) {
      const b = blocks[i]
      if (b.type !== 'item' || b.item.kind !== 'turn') continue
      closed = i + 1
      if (end) ends.set(end, { interim: true, from, ...due })
      end = b.item.id
      before = b.item.ts
    }
    if (end) ends.set(end, { interim: !over, from, ...due })
    if (p.begin) out.push(blocks[p.start - 1])
    // The lead's waiting is one line while the work goes on, and after it until the work itself is folded.
    const told = (a: number, b: number): Block[] | ViewBlock[] => {
      const t = tellStory(blocks, a, b, { key: p.key, over, known: o.known || [], hand: o.hand, prev: o.stories, kept: stories })
      t.hold.forEach((id, key) => hold.set(key, id))
      return t.blocks
    }
    if (latest && over && end && o.made && p.begin && o.made >= p.begin.ts && (o.fresh || o.free)) o.calm?.add(p.key)
    const calm = over && !!o.calm?.has(p.key)
    if (calm) o.may.add(p.key)
    // A message whose first reply has not even ended is not finished work, though nobody is at it for a moment.
    if (over && (o.fresh ? !latest || closed > p.start : o.free && !latest)) o.may.add(p.key)
    if (!o.may.has(p.key)) {
      out.push(...told(p.start, p.end))
      return
    }
    // Folded before and at it again (a late report): what was folded stays folded, what is new is shown.
    const to = over ? p.end : closed
    const keep = staying(blocks, p.start, to, calm && !o.pictures)
    let label: Block | null = null
    let run: Block[] = []
    let labelled = false
    const flush = (): void => {
      if (!run.length) return
      if (run.reduce((w, b) => w + weigh(b), 0) < MIN) {
        out.push(...run)
        labelled ||= run.some((b) => b.type === 'label')
      } else {
        const first = run.find((b) => b.type !== 'label') as Block
        if (!labelled && label) out.push(label)
        labelled = true
        const key = `fold-${first.key}`
        const held = factsIn(run)
        const isOpen = o.hand.get(key) ?? false
        const old = o.prev.get(key)
        const ids = run.flatMap(idsOf)
        const fold: FoldBlock = old && old.open === isOpen && old.ids.length === ids.length && sameFacts(old.held, held) ? old
          : { type: 'fold', key, open: isOpen, held, agents: [...new Set(held.facts.flatMap((f) => (f.agent ? [f.agent] : [])))].slice(0, 40), ids }
        kept.set(key, fold)
        out.push(fold)
        if (isOpen) out.push(...run.filter((b) => b !== label))
      }
      run = []
    }
    for (let i = p.start; i < to; i++) {
      const b = blocks[i]
      if (b.type === 'label' && !label) label = b
      if (!keep.has(i)) {
        run.push(b)
        continue
      }
      flush()
      // After the person's own words the next reply says again whose it is.
      if (kindOf(b) === 'user' || kindOf(b) === 'auto') {
        label = null
        labelled = false
      }
      out.push(b)
    }
    flush()
    if (calm && end) {
      let i = p.end - 1
      while (i >= p.start && !(kindOf(blocks[i]) === 'turn' && (blocks[i] as { item: Item }).item.id === end)) i--
      const said: string[] = []
      for (i--; i >= p.start && ['assistant', 'image', 'notice'].includes(kindOf(blocks[i])); i--) if (kindOf(blocks[i]) === 'assistant') said.unshift((blocks[i] as { item: Item }).item.id)
      answers.set(end, said)
    }
    out.push(...told(to, p.end))
  })
  return { blocks: out, ends, kept, stories, hold, answers }
}
