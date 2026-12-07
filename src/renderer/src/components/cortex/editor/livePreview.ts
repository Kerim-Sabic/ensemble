// Live preview: every line without the cursor shows the rendered result; the cursor's line shows its source
// with the marks dimmed. Decorations are built only for the visible ranges and never throw: a failure
// leaves the text plain.
import { syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNode, SyntaxNodeRef } from '@lezer/common'
import {
  calloutHeaderEnd,
  embedKind,
  embedWidth,
  fileName,
  frontmatterEntries,
  frontmatterRange,
  parseCallout,
  parseWikilink,
  tablePads,
  taskDone,
  type FrontmatterRange,
} from './helpers'
import { BulletWidget, CheckboxWidget, ChipWidget, ImageWidget, PadWidget, PropertiesWidget, TextWidget, type AssetLoader } from './widgets'

// ───────────── focus ─────────────

const setFocused = StateEffect.define<boolean>()

/** Whether the editor has focus. Without focus no line is "active", so the whole note reads as rendered. */
export const focusField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) value = e.value
    return value
  },
})

const focusTracker = EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing))

function selectionTouches(state: EditorState, from: number, to: number): boolean {
  if (!state.field(focusField, false)) return false
  for (const r of state.selection.ranges) if (r.from <= to && r.to >= from) return true
  return false
}

// ───────────── frontmatter ─────────────

interface FrontmatterState {
  range: FrontmatterRange | null
  open: boolean
  deco: DecorationSet
}

function readFrontmatter(state: EditorState): FrontmatterRange | null {
  const doc = state.doc
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== '---') return null
  return frontmatterRange(doc.sliceString(0, Math.min(doc.length, 64_000)))
}

const rawFmLine = Decoration.line({ class: 'cm-fm-raw' })
const rawFmFirst = Decoration.line({ class: 'cm-fm-raw cm-fm-edge cm-fm-first' })
const rawFmLast = Decoration.line({ class: 'cm-fm-raw cm-fm-edge cm-fm-last' })

function frontmatterDeco(state: EditorState, range: FrontmatterRange | null, open: boolean): DecorationSet {
  if (!range) return Decoration.none
  try {
    if (open) {
      const out: Range<Decoration>[] = []
      const first = state.doc.lineAt(range.from).number
      const last = state.doc.lineAt(range.to).number
      for (let n = first; n <= last; n++) out.push((n === first ? rawFmFirst : n === last ? rawFmLast : rawFmLine).range(state.doc.line(n).from))
      return Decoration.set(out)
    }
    // cssclasses only styles a note in Obsidian; it stays in the YAML but is not a pill.
    const props = frontmatterEntries(state.doc.sliceString(range.yamlFrom, range.yamlTo)).filter((p) => !/^cssclass(es)?$/i.test(p.key))
    return Decoration.set([Decoration.replace({ widget: new PropertiesWidget(props), block: true }).range(range.from, range.to)])
  } catch {
    return Decoration.none
  }
}

function computeFrontmatter(state: EditorState): FrontmatterState {
  const range = readFrontmatter(state)
  const open = !!range && selectionTouches(state, range.from, range.to)
  return { range, open, deco: frontmatterDeco(state, range, open) }
}

/** The frontmatter block: pills when the cursor is elsewhere, raw YAML when it is inside. Block decorations must come from state. */
export const frontmatterField = StateField.define<FrontmatterState>({
  create: computeFrontmatter,
  update(value, tr) {
    const focusMoved = tr.effects.some((e) => e.is(setFocused))
    if (!tr.docChanged && !tr.selection && !focusMoved) return value
    if (!tr.docChanged && !value.range) return value
    const next = computeFrontmatter(tr.state)
    if (!tr.docChanged && next.open === value.open && next.range?.to === value.range?.to) return value
    return next
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
})

/** Backspace at the start of the first line after collapsed frontmatter moves into it instead of joining it to "---". */
export function backspaceIntoFrontmatter(view: EditorView): boolean {
  const fm = view.state.field(frontmatterField, false)
  const sel = view.state.selection.main
  if (!fm?.range || fm.open || !sel.empty || view.state.selection.ranges.length > 1) return false
  const after = view.state.doc.lineAt(Math.min(view.state.doc.length, fm.range.to + 1))
  if (after.from <= fm.range.to || sel.head !== after.from) return false
  view.dispatch({ selection: { anchor: fm.range.to }, scrollIntoView: true })
  return true
}

// ───────────── decorations ─────────────

const hidden = Decoration.replace({})
const dim = Decoration.mark({ class: 'cm-md-mark' })
const strong = Decoration.mark({ class: 'cm-strong' })
const em = Decoration.mark({ class: 'cm-em' })
const strike = Decoration.mark({ class: 'cm-strike' })
const highlight = Decoration.mark({ class: 'cm-hl' })
const code = Decoration.mark({ class: 'cm-code' })
const tag = Decoration.mark({ class: 'cm-tag' })
const listNum = Decoration.mark({ class: 'cm-list-num' })
const indentMono = Decoration.mark({ class: 'cm-indent' })
const taskDoneMark = Decoration.mark({ class: 'cm-task-done' })
const tablePipe = Decoration.mark({ class: 'cm-table-pipe' })
const codeInfo = Decoration.mark({ class: 'cm-code-info' })
const calloutTitle = Decoration.mark({ class: 'cm-callout-title' })
const linkText = Decoration.mark({ class: 'cm-link' })
const bullet = Decoration.replace({ widget: new BulletWidget() })
const lineCache = new Map<string, Decoration>()
const lineDecos = new WeakSet<Decoration>()
const lineDeco = (cls: string): Decoration => {
  let d = lineCache.get(cls)
  if (!d) {
    d = Decoration.line({ class: cls })
    lineCache.set(cls, d)
    lineDecos.add(d)
  }
  return d
}
const linkMark = (href: string): Decoration => Decoration.mark({ class: 'cm-link', attributes: { 'data-href': href } })
/** A link on the line being edited: coloured, opened only with Ctrl/Cmd-click. */
const linkSource = (href: string): Decoration => Decoration.mark({ class: 'cm-link', attributes: { 'data-href-source': href } })
const wikiMark = (target: string): Decoration => Decoration.mark({ class: 'cm-link cm-wikilink', attributes: { 'data-wikilink': target } })
/** A wikilink on the line being edited: coloured, opened only with Ctrl/Cmd-click. */
const wikiSource = (target: string): Decoration => Decoration.mark({ class: 'cm-link', attributes: { 'data-wikilink-source': target } })

const HEADINGS: Record<string, number> = { ATXHeading1: 1, ATXHeading2: 2, ATXHeading3: 3, ATXHeading4: 4, ATXHeading5: 5, ATXHeading6: 6, SetextHeading1: 1, SetextHeading2: 2 }
const MAX_TABLE_ROWS = 2000

interface Ctx {
  state: EditorState
  out: Range<Decoration>[]
  seen: Set<string>
  /** Line numbers that hold a cursor or selection. */
  active: Set<number>
  load: AssetLoader
  /** Lines that start a callout (their "> [!type]" is drawn by the callout, not as a quote mark). */
  calloutHeads: Set<number>
}

function activeLines(state: EditorState): Set<number> {
  const set = new Set<number>()
  if (!state.field(focusField, false)) return set
  const doc = state.doc
  for (const r of state.selection.ranges) {
    const a = doc.lineAt(r.from).number
    const b = doc.lineAt(r.to).number
    if (b - a > 5000) {
      // A huge selection: everything in it shows its source; cap the work.
      for (let n = a; n <= Math.min(b, a + 5000); n++) set.add(n)
      continue
    }
    for (let n = a; n <= b; n++) set.add(n)
  }
  return set
}

function push(cx: Ctx, from: number, to: number, deco: Decoration, key: string): void {
  if (from > to) return
  // A mark or a plain hide over nothing draws nothing; only line decorations and widgets sit on a point.
  if (from === to && !deco.spec.widget && !lineDecos.has(deco)) return
  const k = `${key}:${from}:${to}`
  if (cx.seen.has(k)) return
  cx.seen.add(k)
  cx.out.push(deco.range(from, to))
}

/** Hides [from, to) on an inactive line, dims it on an active one. Never hides across a line break. */
function syntaxMark(cx: Ctx, from: number, to: number, activeLine: boolean): void {
  if (to <= from) return
  if (activeLine) return push(cx, from, to, dim, 'dim')
  const doc = cx.state.doc
  if (doc.lineAt(from).number !== doc.lineAt(to).number) return push(cx, from, to, dim, 'dim')
  push(cx, from, to, hidden, 'hide')
}

const isActive = (cx: Ctx, pos: number): boolean => cx.active.size > 0 && cx.active.has(cx.state.doc.lineAt(pos).number)

function lineClasses(cx: Ctx, from: number, to: number, vFrom: number, vTo: number, cls: (n: number, first: number, last: number) => string): void {
  const doc = cx.state.doc
  const first = doc.lineAt(from).number
  const last = doc.lineAt(Math.max(from, to)).number
  const a = Math.max(first, doc.lineAt(Math.max(vFrom, from)).number)
  const b = Math.min(last, doc.lineAt(Math.min(vTo, to)).number)
  for (let n = a; n <= b; n++) {
    const c = cls(n, first, last)
    if (c) push(cx, doc.line(n).from, doc.line(n).from, lineDeco(c), `line-${c}`)
  }
}

type NodeRef = SyntaxNodeRef & { node: SyntaxNode }

function heading(cx: Ctx, node: NodeRef, level: number, vFrom: number, vTo: number): void {
  const doc = cx.state.doc
  const setext = node.name.startsWith('Setext')
  const cls = `cm-h cm-h${Math.min(level, 4)}`
  const marks = node.node.getChildren('HeaderMark')
  if (setext) {
    const under = marks[marks.length - 1]
    const textEnd = under ? under.from - 1 : node.to
    lineClasses(cx, node.from, Math.max(node.from, textEnd), vFrom, vTo, () => cls)
    if (under) {
      const ul = doc.lineAt(under.from)
      push(cx, ul.from, ul.from, lineDeco('cm-setext-under'), 'line-setext')
      syntaxMark(cx, ul.from, ul.to, isActive(cx, ul.from))
    }
    return
  }
  const line = doc.lineAt(node.from)
  push(cx, line.from, line.from, lineDeco(cls), 'line-h')
  const activeLine = isActive(cx, node.from)
  marks.forEach((m, i) => {
    let from = m.from
    let to = m.to
    if (i === 0) {
      // Opening "# ": hide the space after it too.
      if (doc.sliceString(to, to + 1) === ' ') to++
    } else {
      // Closing "##": hide the space before it.
      while (from > line.from && doc.sliceString(from - 1, from) === ' ') from--
    }
    syntaxMark(cx, from, to, activeLine)
  })
}

function link(cx: Ctx, node: NodeRef): void {
  const marks = node.node.getChildren('LinkMark')
  const url = node.node.getChild('URL')
  if (marks.length < 2) return
  const open = marks[0]
  const close = marks[1]
  const doc = cx.state.doc
  if (!url) {
    // [text][ref] is a link; a lone [text] is just brackets.
    if (!node.node.getChild('LinkLabel')) return
  }
  const href = url ? doc.sliceString(url.from, url.to) : ''
  const activeLine = isActive(cx, node.from)
  if (close.from > open.to) push(cx, open.to, close.from, !href ? linkText : activeLine ? linkSource(href) : linkMark(href), activeLine ? 'link-a' : 'link')
  syntaxMark(cx, open.from, open.to, activeLine)
  if (activeLine) push(cx, close.from, node.to, dim, 'dim')
  else syntaxMark(cx, close.from, node.to, false)
}

function image(cx: Ctx, node: NodeRef): void {
  const url = node.node.getChild('URL')
  if (!url) return
  const doc = cx.state.doc
  const ref = doc.sliceString(url.from, url.to).replace(/^<|>$/g, '')
  const marks = node.node.getChildren('LinkMark')
  const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : ''
  embed(cx, node.from, node.to, ref, alt, embedWidth(alt.split('|').pop()), 'image')
}

function embed(cx: Ctx, from: number, to: number, ref: string, alt: string, width: number | undefined, kindHint?: 'image', display?: string): void {
  const kind = kindHint === 'image' && /^(https?:|data:)/i.test(ref) ? 'image' : embedKind(ref)
  const activeLine = isActive(cx, from)
  const doc = cx.state.doc
  if (doc.lineAt(from).number !== doc.lineAt(to).number) return
  const widget =
    kind === 'image'
      ? new ImageWidget(ref, alt, width, cx.load)
      : kind === 'note'
        ? new ChipWidget(`Embedded note: ${display || ref}`, 'note', ref)
        : new ChipWidget(fileName(ref), 'file')
  if (activeLine) {
    push(cx, from, to, dim, 'dim')
    // The picture stays under its source while the line is edited, so the page does not jump.
    if (kind === 'image') push(cx, to, to, Decoration.widget({ widget, side: 1 }), 'embed-after')
    return
  }
  push(cx, from, to, Decoration.replace({ widget }), 'embed')
}

function wikilink(cx: Ctx, node: NodeRef): void {
  const doc = cx.state.doc
  const raw = doc.sliceString(node.from, node.to)
  const w = parseWikilink(raw)
  if (!w) return
  if (w.embed) {
    const kind = embedKind(w.target)
    const width = kind === 'image' ? embedWidth(w.alias) : undefined
    embed(cx, node.from, node.to, w.target, width ? '' : w.alias || '', width, undefined, w.display)
    return
  }
  const target = w.target || (w.heading ? `#${w.heading}` : w.block ? `#^${w.block}` : '')
  const activeLine = isActive(cx, node.from)
  const innerFrom = node.from + 2
  const innerTo = node.to - 2
  const bar = raw.indexOf('|')
  if (activeLine) {
    push(cx, node.from, innerFrom, dim, 'dim')
    push(cx, innerTo, node.to, dim, 'dim')
    if (bar >= 0) {
      push(cx, innerFrom, node.from + bar + 1, dim, 'dim')
      push(cx, node.from + bar + 1, innerTo, wikiSource(target), 'wl-a')
    } else push(cx, innerFrom, innerTo, wikiSource(target), 'wl-a')
    return
  }
  if (doc.lineAt(node.from).number !== doc.lineAt(node.to).number) return
  if (bar >= 0) {
    push(cx, node.from, node.from + bar + 1, hidden, 'hide')
    push(cx, node.from + bar + 1, innerTo, wikiMark(target), 'wl')
    push(cx, innerTo, node.to, hidden, 'hide')
    return
  }
  const hash = raw.indexOf('#')
  push(cx, node.from, innerFrom, hidden, 'hide')
  push(cx, innerTo, node.to, hidden, 'hide')
  if (hash >= 0 && w.target) {
    // [[Note#Part]] reads "Note › Part".
    const hashEnd = node.from + hash + (raw[hash + 1] === '^' ? 2 : 1)
    push(cx, innerFrom, node.from + hash, wikiMark(target), 'wl')
    push(cx, node.from + hash, hashEnd, Decoration.replace({ widget: new TextWidget(' › ', 'cm-link cm-wikilink-sep') }), 'wl-sep')
    push(cx, hashEnd, innerTo, wikiMark(target), 'wl')
  } else if (hash >= 0) {
    // [[#Part]]: a heading in this note.
    const hashEnd = node.from + hash + (raw[hash + 1] === '^' ? 2 : 1)
    push(cx, innerFrom, hashEnd, hidden, 'hide')
    push(cx, hashEnd, innerTo, wikiMark(target), 'wl')
  } else push(cx, innerFrom, innerTo, wikiMark(target), 'wl')
}

function blockquote(cx: Ctx, node: NodeRef, vFrom: number, vTo: number): void {
  const doc = cx.state.doc
  const first = doc.lineAt(node.from)
  const callout = parseCallout(first.text)
  if (!callout) {
    lineClasses(cx, node.from, node.to, vFrom, vTo, () => 'cm-quote')
    return
  }
  const tone = `cm-callout cm-callout-${callout.tone}`
  lineClasses(cx, node.from, node.to, vFrom, vTo, (n, a, b) => `${tone}${n === a ? ' cm-callout-first' : ''}${n === b ? ' cm-callout-last' : ''}`)
  cx.calloutHeads.add(first.number)
  const headEnd = calloutHeaderEnd(first.text)
  if (headEnd < 0 || first.from > vTo || first.to < vFrom) return
  const activeLine = isActive(cx, first.from)
  const titleFrom = first.from + headEnd
  if (activeLine) {
    push(cx, first.from, titleFrom, dim, 'dim')
    if (first.to > titleFrom) push(cx, titleFrom, first.to, calloutTitle, 'ct')
    return
  }
  push(cx, first.from, titleFrom, hidden, 'hide')
  if (first.to > titleFrom) push(cx, titleFrom, first.to, calloutTitle, 'ct')
  else push(cx, titleFrom, titleFrom, Decoration.widget({ widget: new TextWidget(callout.title, 'cm-callout-title'), side: 1 }), 'ct-w')
}

function fencedCode(cx: Ctx, node: NodeRef, vFrom: number, vTo: number, fenced: boolean): void {
  const doc = cx.state.doc
  const firstLine = doc.lineAt(node.from).number
  const marks = fenced ? node.node.getChildren('CodeMark') : []
  const closed = marks.length >= 2
  lineClasses(cx, node.from, node.to, vFrom, vTo, (n, a, b) => {
    let c = 'cm-codeblock'
    if (n === a) c += ' cm-codeblock-first'
    if (n === b) c += ' cm-codeblock-last'
    if (fenced && (n === a || (n === b && closed))) c += ' cm-codeblock-fence'
    return c
  })
  if (!fenced) return
  const blockActive = selectionTouches(cx.state, node.from, node.to)
  for (const m of marks) syntaxMark(cx, m.from, m.to, blockActive)
  const info = node.node.getChild('CodeInfo')
  if (info) push(cx, info.from, info.to, codeInfo, 'ci')
}

function table(cx: Ctx, node: NodeRef, vFrom: number, vTo: number): void {
  const doc = cx.state.doc
  const first = doc.lineAt(node.from).number
  const last = doc.lineAt(node.to).number
  lineClasses(cx, node.from, node.to, vFrom, vTo, (n, a) => (n === a ? 'cm-table cm-table-head' : n === a + 1 ? 'cm-table cm-table-delim' : 'cm-table'))
  if (last - first + 1 > MAX_TABLE_ROWS) return
  const rows: string[] = []
  const starts: number[] = []
  for (let n = first; n <= last; n++) {
    const l = doc.line(n)
    rows.push(l.text)
    starts.push(l.from)
  }
  for (const pad of tablePads(rows)) {
    const at = starts[pad.row] + pad.at
    if (at < vFrom || at > vTo) continue
    push(cx, at, at, Decoration.widget({ widget: new PadWidget(pad.width, pad.dash), side: -1 }), 'pad')
  }
  // Pipes are drawn faint.
  for (let i = 0; i < rows.length; i++) {
    const from = starts[i]
    if (from > vTo || from + rows[i].length < vFrom) continue
    let codeTicks = 0
    for (let j = 0; j < rows[i].length; j++) {
      const ch = rows[i][j]
      if (ch === '\\') {
        j++
        continue
      }
      if (ch === '`') codeTicks ^= 1
      else if (ch === '|' && !codeTicks) push(cx, from + j, from + j + 1, tablePipe, 'pipe')
    }
  }
}

function listMark(cx: Ctx, node: NodeRef): void {
  const doc = cx.state.doc
  const line = doc.lineAt(node.from)
  const lead = node.from - line.from
  if (lead > 0 && /^[ \t>]*$/.test(line.text.slice(0, lead))) {
    const ws = /^[ \t]+/.exec(line.text.slice(0, lead))
    if (ws && line.text.slice(0, lead) === ws[0]) push(cx, line.from, line.from + ws[0].length, indentMono, 'indent')
  }
  const item = node.node.parent
  const task = item?.getChild('Task')
  if (task) return
  const parentList = item?.parent?.name
  if (parentList === 'OrderedList') return push(cx, node.from, node.to, listNum, 'num')
  if (isActive(cx, node.from)) return push(cx, node.from, node.to, listNum, 'num')
  push(cx, node.from, node.to, bullet, 'bullet')
}

function task(cx: Ctx, node: NodeRef): void {
  const doc = cx.state.doc
  const marker = node.node.getChild('TaskMarker')
  if (!marker) return
  const item = node.node.parent
  const lm = item?.getChild('ListMark')
  const line = doc.lineAt(node.from)
  const done = taskDone(line.text) ?? false
  if (done) push(cx, Math.min(marker.to + 1, node.to), node.to, taskDoneMark, 'done')
  if (isActive(cx, node.from)) {
    push(cx, marker.from, marker.to, dim, 'dim')
    if (lm) push(cx, lm.from, lm.to, listNum, 'num')
    return
  }
  const from = lm && doc.lineAt(lm.from).number === line.number ? lm.from : marker.from
  const to = doc.sliceString(marker.to, marker.to + 1) === ' ' ? marker.to + 1 : marker.to
  push(cx, from, to, Decoration.replace({ widget: new CheckboxWidget(done) }), 'task')
}

function inlineCode(cx: Ctx, node: NodeRef): void {
  const marks = node.node.getChildren('CodeMark')
  const activeLine = isActive(cx, node.from)
  if (marks.length < 2 || activeLine) {
    push(cx, node.from, node.to, code, 'code')
    for (const m of marks) push(cx, m.from, m.to, dim, 'dim')
    return
  }
  const open = marks[0]
  const close = marks[marks.length - 1]
  if (close.from > open.to) push(cx, open.to, close.from, code, 'code')
  syntaxMark(cx, open.from, open.to, false)
  syntaxMark(cx, close.from, close.to, false)
}

function build(view: EditorView, load: AssetLoader): DecorationSet {
  const state = view.state
  const fm = state.field(frontmatterField, false)?.range ?? null
  const fmEnd = fm ? fm.to : -1
  const cx: Ctx = {
    state,
    out: [],
    seen: new Set(),
    active: activeLines(state),
    load,
    calloutHeads: new Set(),
  }
  const tree = syntaxTree(state)
  for (const { from: vFrom, to: vTo } of view.visibleRanges) {
    tree.iterate({
      from: vFrom,
      to: vTo,
      enter: (ref) => {
        try {
          const node = ref as NodeRef
          // The frontmatter is drawn by frontmatterField; whatever the Markdown parser made of the YAML is skipped.
          if (fmEnd >= 0 && node.from <= fmEnd) return node.name === 'Document' ? undefined : false
          return visit(cx, node, vFrom, vTo)
        } catch {
          return false
        }
      },
    })
  }
  try {
    return Decoration.set(cx.out, true)
  } catch {
    return Decoration.none
  }
}

function visit(cx: Ctx, node: NodeRef, vFrom: number, vTo: number): boolean | void {
  const name = node.name
  const level = HEADINGS[name]
  if (level) return heading(cx, node, level, vFrom, vTo)
  switch (name) {
    case 'Emphasis':
      push(cx, node.from, node.to, em, 'em')
      return
    case 'StrongEmphasis':
      push(cx, node.from, node.to, strong, 'strong')
      return
    case 'Strikethrough':
    case 'Highlight': {
      // Only the words are struck or highlighted, not the "~~" / "==" shown on the cursor's line.
      const marks = node.node.getChildren(name === 'Highlight' ? 'HighlightMark' : 'StrikethroughMark')
      const from = marks.length >= 2 ? marks[0].to : node.from
      const to = marks.length >= 2 ? marks[marks.length - 1].from : node.to
      push(cx, from, to, name === 'Highlight' ? highlight : strike, name)
      return
    }
    case 'EmphasisMark':
    case 'StrikethroughMark':
    case 'HighlightMark':
      syntaxMark(cx, node.from, node.to, isActive(cx, node.from))
      return
    case 'InlineCode':
      inlineCode(cx, node)
      return false
    case 'Link':
      link(cx, node)
      return
    case 'Image':
      image(cx, node)
      return false
    case 'Autolink': {
      const url = node.node.getChild('URL')
      if (!url) return false
      const href = cx.state.doc.sliceString(url.from, url.to)
      const activeLine = isActive(cx, node.from)
      push(cx, url.from, url.to, activeLine ? linkText : linkMark(href), 'auto')
      syntaxMark(cx, node.from, url.from, activeLine)
      syntaxMark(cx, url.to, node.to, activeLine)
      return false
    }
    case 'URL': {
      // A bare URL (GFM autolink). URLs inside links and images are handled by their parent.
      const parent = node.node.parent?.name
      if (parent === 'Link' || parent === 'Image' || parent === 'Autolink' || parent === 'LinkReference') return
      const href = cx.state.doc.sliceString(node.from, node.to)
      push(cx, node.from, node.to, isActive(cx, node.from) ? linkText : linkMark(/^www\./i.test(href) ? `https://${href}` : href), 'url')
      return
    }
    case 'WikiLink':
      wikilink(cx, node)
      return false
    case 'Tag':
      push(cx, node.from, node.to, tag, 'tag')
      return
    case 'Escape':
      if (!isActive(cx, node.from)) syntaxMark(cx, node.from, node.from + 1, false)
      return
    case 'Blockquote':
      blockquote(cx, node, vFrom, vTo)
      return
    case 'QuoteMark': {
      const doc = cx.state.doc
      const line = doc.lineAt(node.from)
      if (cx.calloutHeads.has(line.number)) return
      const to = doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to
      syntaxMark(cx, node.from, to, isActive(cx, node.from))
      return
    }
    case 'FencedCode':
      fencedCode(cx, node, vFrom, vTo, true)
      return false
    case 'CodeBlock':
      fencedCode(cx, node, vFrom, vTo, false)
      return false
    case 'HorizontalRule': {
      const doc = cx.state.doc
      const line = doc.lineAt(node.from)
      if (isActive(cx, node.from)) {
        push(cx, node.from, node.to, dim, 'dim')
        return
      }
      push(cx, line.from, line.from, lineDeco('cm-hr'), 'line-hr')
      syntaxMark(cx, node.from, node.to, false)
      return
    }
    case 'Table':
      table(cx, node, vFrom, vTo)
      return
    case 'ListMark':
      listMark(cx, node)
      return
    case 'Task':
      task(cx, node)
      return
    case 'HTMLBlock':
    case 'CommentBlock':
    case 'HTMLTag':
    case 'Comment':
      return false
  }
}

/** The live-preview decorations, rebuilt for the visible ranges when the text, viewport, selection, focus or parse changes. */
function livePreviewPlugin(load: AssetLoader): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = safeBuild(view, load)
      }
      update(u: ViewUpdate): void {
        if (
          u.docChanged ||
          u.viewportChanged ||
          u.selectionSet ||
          u.focusChanged ||
          u.startState.field(focusField, false) !== u.state.field(focusField, false) ||
          syntaxTree(u.startState) !== syntaxTree(u.state)
        )
          this.decorations = safeBuild(u.view, load)
      }
    },
    { decorations: (v) => v.decorations },
  )
}

function safeBuild(view: EditorView, load: AssetLoader): DecorationSet {
  try {
    return build(view, load)
  } catch (err) {
    console.warn('[cortex editor] live preview skipped', err)
    return Decoration.none
  }
}

export function livePreview(load: AssetLoader): Extension {
  return [focusField, focusTracker, frontmatterField, livePreviewPlugin(load)]
}
