// Cortex's note editor: CodeMirror 6 with an Obsidian-style live preview. The file stays plain Markdown with
// Obsidian syntax; lines without the cursor show the result, the cursor's line shows its source.
import { useEffect, useRef, useState, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { Annotation, EditorState, Prec, Transaction } from '@codemirror/state'
import { EditorView, keymap, type KeyBinding, type ViewUpdate } from '@codemirror/view'
import { history } from '@codemirror/commands'
import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, searchPanelOpen, setSearchQuery } from '@codemirror/search'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { FileText } from 'lucide-react'
import { cn } from '@/lib/util'
import { baseKeymap, shiftTabKey, tabKey, toggleBold, toggleItalic } from './editor/commands'
import { frontmatterRange, isExternalUrl, matchSpans, minimalEdit, toggleTask, wikiInsertEnd, wikiQueryAt } from './editor/helpers'
import { backspaceIntoFrontmatter, frontmatterField, livePreview } from './editor/livePreview'
import { obsidianSyntax } from './editor/syntax'
import { cortexTheme } from './editor/theme'
import { cachedLoader } from './editor/widgets'

export interface EditorProps {
  value: string // the whole file, including frontmatter
  onChange(next: string): void // every edit
  onSave(): void // Ctrl+S
  onOpenLink(target: string): void // click on a [[wikilink]] (Ctrl/Cmd not required) with the target text
  suggest(query: string): Promise<{ title: string; path: string; folder: string }[]> // for [[ autocomplete
  asset(ref: string): Promise<string | null> // data URL of an embedded picture, or null
  autoFocus?: boolean
  className?: string
  /** Hands over the editor's search once it is there (and null when it goes), for the find bar (FindBar.tsx). */
  onFind?(find: EditorFind | null): void
}

/** How many matches there are, and which one is selected (1-based; 0 when none is). */
export interface FindState {
  count: number
  index: number
}

/** The editor's own search (@codemirror/search), driven from outside: the find bar has the fields, the editor the matches. */
export interface EditorFind {
  /** Looks for the words and selects the first match at or after the cursor. */
  query(text: string, o: { caseSensitive: boolean; replace?: string }): FindState
  next(): FindState
  previous(): FindState
  /** Replaces the selected match (or selects the next one first) with the words given to `query`. One Ctrl+Z undoes it. */
  replace(): FindState
  replaceAll(): FindState
  close(): void
}

const FIND_MOST = 2000

function findState(view: EditorView): FindState {
  const q = getSearchQuery(view.state)
  if (!q.search || !q.valid) return { count: 0, index: 0 }
  const sel = view.state.selection.main
  let count = 0
  let index = 0
  const cursor = q.getCursor(view.state)
  for (let m = cursor.next(); !m.done && count < FIND_MOST; m = cursor.next()) {
    count++
    if (m.value.from === sel.from && m.value.to === sel.to) index = count
  }
  return { count, index }
}

function editorFind(view: EditorView): EditorFind {
  return {
    query(text, o) {
      // The matches are only marked while the search panel is open; ours is an empty one, the fields are in the find bar.
      if (!searchPanelOpen(view.state)) openSearchPanel(view)
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: text, caseSensitive: o.caseSensitive, literal: true, replace: o.replace ?? '' })) })
      const q = getSearchQuery(view.state)
      if (text && q.valid) {
        // The first match at or after the cursor, or the first of all: typing a longer word stays on the same match.
        const from = view.state.selection.main.from
        let first: { from: number; to: number } | null = null
        let here: { from: number; to: number } | null = null
        const cursor = q.getCursor(view.state)
        let seen = 0
        for (let m = cursor.next(); !m.done && seen < FIND_MOST; m = cursor.next(), seen++) {
          first ??= m.value
          if (m.value.from >= from) {
            here = m.value
            break
          }
        }
        const pick = here || first
        if (pick) view.dispatch({ selection: { anchor: pick.from, head: pick.to }, effects: EditorView.scrollIntoView(pick.from, { y: 'center' }) })
      }
      return findState(view)
    },
    next() {
      findNext(view)
      return findState(view)
    },
    previous() {
      findPrevious(view)
      return findState(view)
    },
    replace() {
      replaceNext(view)
      return findState(view)
    },
    replaceAll() {
      replaceAll(view)
      return findState(view)
    },
    close() {
      closeSearchPanel(view)
    },
  }
}

type Suggestion = { title: string; path: string; folder: string }

interface Popup {
  /** Where "[[" starts in the document. */
  from: number
  query: string
  /** null while the first answer is on its way. */
  items: Suggestion[] | null
  index: number
  /** Viewport position (the popup is fixed). */
  left: number
  top: number | null
  bottom: number | null
}

/** Marks a change that came in through `value`, so it is not sent back through onChange. */
const External = Annotation.define<boolean>()

const POPUP_WIDTH = 340
const POPUP_ROOM = 330
const SUGGEST_DELAY = 60

function bodyStart(text: string): number {
  const fm = frontmatterRange(text)
  if (!fm) return 0
  return Math.min(text.length, fm.to + (text[fm.to] === '\r' ? 2 : 1))
}

function Highlighted({ text, query }: { text: string; query: string }): JSX.Element {
  const spans = matchSpans(text, query)
  if (!spans.length) return <>{text}</>
  const out: JSX.Element[] = []
  let at = 0
  spans.forEach(([a, b], i) => {
    if (a > at) out.push(<span key={`t${i}`}>{text.slice(at, a)}</span>)
    out.push(
      <span key={`m${i}`} className="font-semibold text-ink">
        {text.slice(a, b)}
      </span>,
    )
    at = b
  })
  if (at < text.length) out.push(<span key="end">{text.slice(at)}</span>)
  return <>{out}</>
}

export default function Editor(props: EditorProps): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const propsRef = useRef(props)
  propsRef.current = props
  const lastValue = useRef(props.value)
  const [popup, setPopupState] = useState<Popup | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const fetchSeq = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  const setPopup = (next: Popup | null): void => {
    popupRef.current = next
    setPopupState(next)
  }

  const closePopup = (): void => {
    window.clearTimeout(timer.current)
    fetchSeq.current++
    if (popupRef.current) setPopup(null)
  }

  const placePopup = (view: EditorView, from: number): void => {
    view.requestMeasure({
      key: 'cortex-wikilink-popup',
      read: (v) => v.coordsAtPos(from),
      write: (c) => {
        const cur = popupRef.current
        if (!cur || cur.from !== from) return
        if (!c) return closePopup()
        const left = Math.max(8, Math.min(c.left - 10, window.innerWidth - POPUP_WIDTH - 8))
        const below = c.bottom + 6 + POPUP_ROOM <= window.innerHeight || c.top < POPUP_ROOM
        setPopup({ ...cur, left, top: below ? c.bottom + 6 : null, bottom: below ? null : window.innerHeight - c.top + 6 })
      },
    })
  }

  const fetchSuggestions = (query: string): void => {
    window.clearTimeout(timer.current)
    const seq = ++fetchSeq.current
    timer.current = window.setTimeout(() => {
      Promise.resolve()
        .then(() => propsRef.current.suggest(query))
        .then(
          (items) => {
            const cur = popupRef.current
            if (seq !== fetchSeq.current || !cur) return
            setPopup({ ...cur, items: (Array.isArray(items) ? items : []).slice(0, 8), index: 0 })
          },
          () => {
            const cur = popupRef.current
            if (seq === fetchSeq.current && cur) setPopup({ ...cur, items: [], index: 0 })
          },
        )
    }, SUGGEST_DELAY)
  }

  /** Opens, moves, refreshes or closes the [[ popup after an edit or a cursor move. */
  const syncPopup = (u: ViewUpdate): void => {
    const view = u.view
    const state = u.state
    const sel = state.selection.main
    const cur = popupRef.current
    if (!sel.empty || !view.hasFocus || state.selection.ranges.length > 1) {
      if (cur) closePopup()
      return
    }
    const line = state.doc.lineAt(sel.head)
    const q = wikiQueryAt(line.text, sel.head - line.from)
    if (!q) {
      if (cur) closePopup()
      return
    }
    const from = line.from + q.start
    if (!cur || cur.from !== from) {
      // Opens only when "[[" was typed, not when the caret wanders into an old link.
      if (!u.docChanged || !u.transactions.some((t) => t.isUserEvent('input.type'))) {
        if (cur) closePopup()
        return
      }
      setPopup({ from, query: q.query, items: null, index: 0, left: -9999, top: -9999, bottom: null })
      fetchSuggestions(q.query)
      placePopup(view, from)
      return
    }
    if (cur.query !== q.query) {
      setPopup({ ...cur, query: q.query })
      fetchSuggestions(q.query)
    }
    if (u.docChanged || u.geometryChanged) placePopup(view, from)
  }

  const insertLink = (item: Suggestion): void => {
    const view = viewRef.current
    const cur = popupRef.current
    if (!view || !cur) return
    const state = view.state
    const head = state.selection.main.head
    const line = state.doc.lineAt(head)
    closePopup()
    if (cur.from < line.from || cur.from > head) return
    const end = line.from + wikiInsertEnd(line.text, head - line.from)
    const text = `[[${item.title}]]`
    view.dispatch({
      changes: { from: cur.from, to: end, insert: text },
      selection: { anchor: cur.from + text.length },
      userEvent: 'input.complete',
      scrollIntoView: true,
    })
    view.focus()
  }

  const openHref = (href: string): void => {
    if (!href) return
    if (isExternalUrl(href)) {
      window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    let target = href
    try {
      target = decodeURIComponent(href)
    } catch {
      // keep it as written
    }
    propsRef.current.onOpenLink(target)
  }

  // The view is made once; props are read through propsRef so the editor is never rebuilt on a keystroke.
  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const loader = cachedLoader(() => (ref) => propsRef.current.asset(ref))

    const popupKeys: KeyBinding[] = [
      {
        key: 'ArrowDown',
        run: () => {
          const cur = popupRef.current
          if (!cur?.items?.length) return false
          setPopup({ ...cur, index: (cur.index + 1) % cur.items.length })
          return true
        },
      },
      {
        key: 'ArrowUp',
        run: () => {
          const cur = popupRef.current
          if (!cur?.items?.length) return false
          setPopup({ ...cur, index: (cur.index - 1 + cur.items.length) % cur.items.length })
          return true
        },
      },
      ...['Enter', 'Tab'].map(
        (key): KeyBinding => ({
          key,
          run: () => {
            const cur = popupRef.current
            const item = cur?.items?.[cur.index]
            if (!item) return false
            insertLink(item)
            return true
          },
        }),
      ),
    ]

    const appKeys: KeyBinding[] = [
      {
        key: 'Mod-s',
        preventDefault: true,
        run: () => {
          propsRef.current.onSave()
          return true
        },
      },
      { key: 'Backspace', run: backspaceIntoFrontmatter },
      { key: 'Mod-b', preventDefault: true, run: toggleBold },
      { key: 'Mod-i', preventDefault: true, run: toggleItalic },
      { key: 'Tab', run: tabKey },
      { key: 'Shift-Tab', run: shiftTabKey },
    ]

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: propsRef.current.value,
        selection: { anchor: bodyStart(propsRef.current.value) },
        extensions: [
          history(),
          EditorView.lineWrapping,
          EditorState.tabSize.of(4),
          markdown({ base: markdownLanguage, extensions: [obsidianSyntax], completeHTMLTags: false }),
          livePreview(loader),
          cortexTheme,
          // Find and replace: the editor's search with no panel of its own (the bar is drawn by FindBar.tsx).
          search({
            createPanel: () => {
              const dom = document.createElement('div')
              dom.style.display = 'none'
              return { dom }
            },
          }),
          EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences', 'aria-label': 'Note text', 'aria-multiline': 'true' }),
          // Esc that closes the popup stops there, so it does not also leave edit mode in the app.
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (e) => {
                if (e.key !== 'Escape' || !popupRef.current) return false
                closePopup()
                e.preventDefault()
                e.stopPropagation()
                return true
              },
            }),
          ),
          Prec.highest(keymap.of(popupKeys)),
          Prec.high(keymap.of(appKeys)),
          keymap.of(baseKeymap),
          EditorView.updateListener.of((u) => {
            try {
              if (u.docChanged && !u.transactions.some((t) => t.annotation(External))) {
                const next = u.state.doc.toString()
                lastValue.current = next
                propsRef.current.onChange(next)
              }
              if (u.docChanged || u.selectionSet || u.focusChanged || (popupRef.current && u.geometryChanged)) syncPopup(u)
            } catch (err) {
              console.warn('[cortex editor] update', err)
            }
          }),
          EditorView.domEventHandlers({
            mousedown: (e, v) => {
              try {
                const t = e.target instanceof Element ? e.target : null
                if (!t || e.button !== 0) return false
                const box = t.closest('.cm-task-box')
                if (box) {
                  e.preventDefault()
                  const pos = v.posAtDOM(box)
                  const line = v.state.doc.lineAt(pos)
                  const edit = toggleTask(line.text)
                  if (edit) v.dispatch({ changes: { from: line.from + edit.from, to: line.from + edit.to, insert: edit.insert }, userEvent: 'input.toggle' })
                  return true
                }
                if (t.closest('.cm-props')) {
                  e.preventDefault()
                  const fm = v.state.field(frontmatterField, false)?.range
                  if (fm) v.dispatch({ selection: { anchor: Math.min(fm.yamlTo, v.state.doc.line(2).to) }, scrollIntoView: true })
                  v.focus()
                  return true
                }
                const wiki = t.closest<HTMLElement>('[data-wikilink]')
                if (wiki) {
                  e.preventDefault()
                  propsRef.current.onOpenLink(wiki.dataset.wikilink || '')
                  return true
                }
                const link = t.closest<HTMLElement>('[data-href]')
                if (link) {
                  e.preventDefault()
                  openHref(link.dataset.href || '')
                  return true
                }
                if (e.ctrlKey || e.metaKey) {
                  const source = t.closest<HTMLElement>('[data-wikilink-source]')
                  if (source) {
                    e.preventDefault()
                    propsRef.current.onOpenLink(source.dataset.wikilinkSource || '')
                    return true
                  }
                  const hrefSource = t.closest<HTMLElement>('[data-href-source]')
                  if (hrefSource) {
                    e.preventDefault()
                    openHref(hrefSource.dataset.hrefSource || '')
                    return true
                  }
                }
              } catch (err) {
                console.warn('[cortex editor] click', err)
              }
              return false
            },
          }),
        ],
      }),
    })
    viewRef.current = view
    lastValue.current = propsRef.current.value
    if (propsRef.current.autoFocus) view.focus()
    propsRef.current.onFind?.(editorFind(view))
    return () => {
      propsRef.current.onFind?.(null)
      window.clearTimeout(timer.current)
      fetchSeq.current++
      popupRef.current = null
      viewRef.current = null
      view.destroy()
    }
    // The view lives as long as the component; later props arrive through propsRef and the value effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // An outside change to the file (an agent wrote it, a reload) is applied as the smallest edit, so the cursor stays put.
  useEffect(() => {
    const view = viewRef.current
    if (!view || props.value === lastValue.current) return
    lastValue.current = props.value
    const edit = minimalEdit(view.state.doc.toString(), props.value)
    if (!edit) return
    view.dispatch({ changes: edit, annotations: [External.of(true), Transaction.addToHistory.of(false)] })
  }, [props.value])

  // While the popup is open it follows the caret when anything scrolls or the window resizes.
  const open = !!popup
  useEffect(() => {
    if (!open) return
    const follow = (): void => {
      const view = viewRef.current
      const cur = popupRef.current
      if (view && cur) placePopup(view, cur.from)
    }
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    return () => {
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
    }
    // placePopup only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <>
      <div ref={host} className={cn('cortex-editor min-w-0', props.className)} />
      {popup?.items &&
        createPortal(
          <div
            role="listbox"
            aria-label="Link to a note"
            onMouseDown={(e) => e.preventDefault()}
            style={{ position: 'fixed', left: popup.left, top: popup.top ?? undefined, bottom: popup.bottom ?? undefined, width: POPUP_WIDTH }}
            className="z-50 max-w-[calc(100vw-16px)] animate-pop rounded-[12px] bg-raised p-1 shadow-pop"
          >
            <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-wide text-ink-3">Link to a note</div>
            {popup.items.length === 0 ? (
              <div className="flex min-h-8 items-center rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink-3">
                {popup.query ? `No note matches “${popup.query}”` : 'No notes yet'}
              </div>
            ) : (
              popup.items.map((item, i) => (
                <div
                  key={`${item.path}:${i}`}
                  role="option"
                  aria-selected={i === popup.index}
                  onMouseMove={() => {
                    const cur = popupRef.current
                    if (cur && cur.index !== i) setPopup({ ...cur, index: i })
                  }}
                  onClick={() => insertLink(item)}
                  className={cn('flex min-h-8 items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink', i === popup.index && 'bg-hover')}
                >
                  <FileText className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.9} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    <Highlighted text={item.title} query={popup.query} />
                  </span>
                  {item.folder && <span className="max-w-[45%] shrink-0 truncate text-[11.5px] text-ink-3">{item.folder.split(/[\\/]/).filter(Boolean).join(' › ')}</span>}
                </div>
              ))
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
