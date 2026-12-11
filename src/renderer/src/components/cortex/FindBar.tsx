// Find in a note (Ctrl+F), and find and replace while editing (Ctrl+H). One small bar for both ways of
// looking at a note: while reading it marks the matches in the page itself; while editing it drives the
// editor's own search (@codemirror/search, through the handle Editor.tsx gives). Replace only ever
// changes the note being edited, and goes through the editor, so it can be undone with Ctrl+Z.
import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CaseSensitive, X } from 'lucide-react'
import { cn } from '@/lib/util'
import { Button, IconButton, inputClass } from '../ui'
import type { EditorFind } from './Editor'
import { findInRuns, type Run } from './findText'

const MOST = 2000

type Highlights = { set(name: string, value: unknown): void; delete(name: string): void }
const highlights = (): Highlights | null => (typeof CSS !== 'undefined' && 'highlights' in CSS ? (CSS as unknown as { highlights: Highlights }).highlights : null)
const makeHighlight = (ranges: Range[]): unknown => new (window as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight(...ranges)

// The elements that start a new block of text: a match may cross formatting inside one, never go from one to the next.
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, summary, caption, div, section, article, aside, header, footer, table, tr, ul, ol, dl, details'

/** Every place the words occur in what is shown of a note, also where they cross bold, italics, a link or inline code. */
export function findInPage(root: HTMLElement, text: string, caseSensitive: boolean): Range[] {
  if (!text.trim()) return []
  const nodes: Text[] = []
  const runs: Run[] = []
  const blocks = new Map<string, number>()
  const elements = new Map<Element, number>()
  // A line break (<br>, <hr>) also ends a block, so a match does not run from one line into the next.
  let breaks = 0
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.nodeName === 'BR' || node.nodeName === 'HR') breaks++
      continue
    }
    const parent = node.parentElement
    if (!node.nodeValue || !parent || parent.closest('[aria-hidden="true"], script, style')) continue
    const el = parent.closest(BLOCK) || root
    if (!elements.has(el)) elements.set(el, elements.size)
    const key = `${elements.get(el)}/${breaks}`
    if (!blocks.has(key)) blocks.set(key, blocks.size)
    nodes.push(node as Text)
    runs.push({ text: node.nodeValue, block: blocks.get(key)! })
  }
  return findInRuns(runs, text, caseSensitive, MOST).map((m) => {
    const r = document.createRange()
    r.setStart(nodes[m.start.run], m.start.offset)
    r.setEnd(nodes[m.end.run], m.end.offset)
    return r
  })
}

const STYLE = `::highlight(cortex-find){background-color:color-mix(in oklab,var(--warn) 34%,transparent)}::highlight(cortex-find-here){background-color:var(--warn);color:#17140d}`

export function FindBar({ mode, editing, page, editor, stamp, onMode, onClose }: {
  mode: 'find' | 'replace'
  editing: boolean
  /** The scrolling element the note is read in. */
  page: HTMLElement | null
  /** The editor's search, while the note is being edited. */
  editor: EditorFind | null
  /** Changes when the note shown changes, so the matches are looked for again. */
  stamp: string
  onMode(m: 'find' | 'replace'): void
  onClose(): void
}) {
  const [text, setText] = useState('')
  const [replace, setReplace] = useState('')
  const [strict, setStrict] = useState(false)
  const [at, setAt] = useState({ count: 0, index: 0 })
  const ranges = useRef<Range[]>([])
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [mode])

  const show = (index: number): void => {
    const h = highlights()
    const r = ranges.current[index - 1]
    if (!h) return
    if (!r) return void h.delete('cortex-find-here')
    h.set('cortex-find-here', makeHighlight([r]))
    const box = r.getBoundingClientRect()
    const frame = page?.getBoundingClientRect()
    if (page && frame && (box.top < frame.top + 20 || box.bottom > frame.bottom - 30)) page.scrollBy({ top: box.top - frame.top - frame.height / 3 })
  }

  // Look for the words whenever they, the note, or the way of looking at it change.
  useEffect(() => {
    const h = highlights()
    if (editing) {
      ranges.current = []
      h?.delete('cortex-find')
      h?.delete('cortex-find-here')
      setAt(editor ? editor.query(text, { caseSensitive: strict, replace }) : { count: 0, index: 0 })
      return
    }
    const t = setTimeout(() => {
      ranges.current = page && text ? findInPage(page, text, strict) : []
      if (ranges.current.length) h?.set('cortex-find', makeHighlight(ranges.current))
      else h?.delete('cortex-find')
      const index = ranges.current.length ? 1 : 0
      setAt({ count: ranges.current.length, index })
      show(index)
    }, 60)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, strict, editing, editor, stamp, page])
  useEffect(() => {
    if (editing && editor) editor.query(text, { caseSensitive: strict, replace })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replace])
  // Closing the bar takes the marks away.
  useEffect(
    () => () => {
      highlights()?.delete('cortex-find')
      highlights()?.delete('cortex-find-here')
    },
    [],
  )
  useEffect(() => () => editor?.close(), [editor])

  const step = (by: 1 | -1): void => {
    if (editing) return void (editor && setAt(by > 0 ? editor.next() : editor.previous()))
    const count = ranges.current.length
    if (!count) return
    const index = ((at.index - 1 + by + count) % count) + 1
    setAt({ count, index })
    show(index)
  }

  const canReplace = editing && !!editor && at.count > 0
  const label = !text ? '' : at.count ? `${at.index || '–'} of ${at.count >= MOST ? `${MOST}+` : at.count}` : 'No matches'
  return (
    <div
      role="search"
      aria-label={mode === 'replace' ? 'Find and replace in this note' : 'Find in this note'}
      data-findbar
      className="shrink-0 border-b border-line bg-surface px-3 py-2"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <style>{STYLE}</style>
      <div className="mx-auto flex max-w-[560px] items-center gap-1">
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.preventDefault(), step(e.shiftKey ? -1 : 1))
          }}
          placeholder="Find in this note"
          aria-label="Find in this note"
          spellCheck={false}
          className={cn(inputClass, 'h-8 min-w-0 flex-1 text-[12.5px]')}
        />
        <span className={cn('tabular w-[74px] shrink-0 text-center text-[11.5px]', text && !at.count ? 'text-bad' : 'text-ink-3')} aria-live="polite">{label}</span>
        <IconButton label="Match capital letters" onClick={() => setStrict(!strict)} className={cn(strict && 'bg-active text-ink')}>
          <CaseSensitive className="size-[15px]" />
        </IconButton>
        <IconButton label="Previous" kbd="Shift Enter" onClick={() => step(-1)}>
          <ArrowUp className="size-[14px]" />
        </IconButton>
        <IconButton label="Next" kbd="Enter" onClick={() => step(1)}>
          <ArrowDown className="size-[14px]" />
        </IconButton>
        <IconButton label="Close" kbd="Esc" onClick={onClose}>
          <X className="size-[14px]" />
        </IconButton>
      </div>
      {mode === 'replace' && (
        <div className="mx-auto mt-1.5 flex max-w-[560px] items-center gap-1">
          <input
            value={replace}
            onChange={(e) => setReplace(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canReplace) (e.preventDefault(), setAt(editor!.replace()))
            }}
            placeholder={editing ? 'Replace with' : 'Replacing needs the note open for editing'}
            aria-label="Replace with"
            disabled={!editing}
            spellCheck={false}
            className={cn(inputClass, 'h-8 min-w-0 flex-1 text-[12.5px]')}
          />
          <Button size="sm" disabled={!canReplace} onClick={() => setAt(editor!.replace())}>
            Replace
          </Button>
          <Button size="sm" disabled={!canReplace} onClick={() => setAt(editor!.replaceAll())}>
            All
          </Button>
        </div>
      )}
      {mode === 'find' && editing && (
        <button onClick={() => onMode('replace')} className="mx-auto mt-1 block w-full max-w-[560px] pl-1 text-left text-[11.5px] text-ink-3 hover:text-ink">
          Replace… <span className="text-ink-4">Ctrl H</span>
        </button>
      )}
    </div>
  )
}
