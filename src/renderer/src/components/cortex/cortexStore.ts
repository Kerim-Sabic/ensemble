import { create } from 'zustand'
import { clearLine, closePane, closeTab, current, cycleTab, emptyLayout, focusPane, goBack, goToday, loadLayout, openNote, saveLayout, selectTab, setEdit as setTabEdit, setScroll, type Layout, type Where } from './tabsState'

export type CortexTab = 'notes' | 'review' | 'graph' | 'learned' | 'studies'

const PINS = 'cortex.pins'
const loadPins = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PINS) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 30) : []
  } catch {
    return []
  }
}

interface CortexState {
  tab: CortexTab
  /**
   * Tabs and the split view of the Notes page (tabsState.ts): one or two panes, each with its tabs. `note`, `line`,
   * `edit` and `trail` below are those of the tab in front of the focused pane, so everything written before tabs
   * existed (the lists, the rail, the switcher) reads and opens notes as it always did.
   */
  layout: Layout
  /** The library the layout belongs to (its path); tabs are kept per library between starts. */
  library: string | null
  setLibrary(path: string): void
  closeTab(pane?: number, index?: number): void
  cycleTab(by: 1 | -1): void
  selectTab(pane: number, index: number): void
  focusPane(pane: number): void
  closePane(pane: number): void
  /** Remembers how far a tab was scrolled, by its id. */
  setScroll(id: string, top: number): void
  /** The line a tab was opened at has been used. */
  clearLine(pane: number): void
  /** Find in the note of the focused pane (Ctrl+F), or find and replace (Ctrl+H, while editing); null when the bar is closed. */
  find: 'find' | 'replace' | null
  setFind(v: 'find' | 'replace' | null): void
  /** The note on screen, relative to the library. */
  note: string | null
  /** Where to scroll or put the cursor when the note opens (0-based line). */
  line: number | null
  edit: boolean
  /** Notes visited, newest last, for Back. */
  trail: string[]
  pins: string[]
  searchOpen: boolean
  importOpen: boolean
  /** Bumped when something outside changed the library (a save, an import), so lists refetch. */
  rev: number
  resortRequested: boolean
  openResort(): void
  clearResortRequest(): void
  reviewFocus: string | null
  today(): void
  setTab(t: CortexTab): void
  studyName: string | null
  study(name: string | null): void
  /** The study being watched as it happens, or again: 'off' when the person went to the other studies while one runs. */
  liveId: string | null
  watch(id: string): void
  /**
   * The Diagnose panel ("What is going wrong?"), which lives in the Graph tab. Anything in Cortex can open it:
   * openDiagnose() switches to the Graph tab and opens it, with the person's words filled in when given;
   * the Graph tab reads these and calls closeDiagnose() when the panel is closed.
   */
  diagnoseOpen: boolean
  diagnoseSymptom: string
  openDiagnose(symptom?: string): void
  closeDiagnose(): void
  /** A note to show selected in the graph (a tumor's note, a suggestion's note); the Graph tab reads it and clears it. */
  graphFocus: string | null
  showInGraph(path: string): void
  /** A day ("2026-11-02") to show in the graph as it was then; the Graph tab reads it and clears it. */
  travelTo: string | null
  travel(day: string): void
  /** Opens a note: in the tab in front, or with `where` in a new tab or in the pane to the right. Ctrl+click and Alt+click on anything that opens a note choose those two by themselves (openIn). */
  open(path: string, o?: { line?: number; edit?: boolean; where?: Where; pane?: number }): void
  back(pane?: number): void
  setEdit(on: boolean, pane?: number): void
  togglePin(path: string): void
  setSearch(on: boolean): void
  setImport(on: boolean): void
  /**
   * The quick switcher (Ctrl+O: notes by name and meaning) and the command palette (Ctrl+P, or ">" in the switcher),
   * one box. `query` pre-fills it, for example with the name of a link that points at no note yet.
   */
  switcher: { mode: SwitcherMode; query?: string; make?: boolean } | null
  setSwitcher(v: { mode: SwitcherMode; query?: string; make?: boolean } | null): void
  /** The heading to land on after a [[note#heading]] link opens the note; Notes reads it and clears it. */
  heading: string | null
  bump(): void
}

export type SwitcherMode = 'notes' | 'commands' | 'template'

const TABS = 'cortex.tabs.'
/** What the rest of the window reads: the tab in front of the focused pane. */
const front = (layout: Layout): Pick<CortexState, 'layout' | 'note' | 'line' | 'edit' | 'trail'> => {
  const t = current(layout)
  return { layout, note: t.note, line: t.line, edit: t.edit, trail: t.trail }
}
const keep = (library: string | null, layout: Layout): void => {
  if (!library) return
  try {
    localStorage.setItem(TABS + library, saveLayout(layout))
  } catch {
    /* private mode */
  }
}

// Ctrl+click (a new tab) and Alt+click (to the right) work on anything that opens a note, wherever it is drawn:
// the click is seen here first, and the next open() within a moment takes its place from it.
let nextWhere: { where: Where; until: number } | null = null
/** The next note opened within a moment goes to a new tab or to the right. */
export function openIn(where: Where): void {
  nextWhere = where === 'here' ? null : { where, until: Date.now() + 900 }
}
/** Where a note opened right now would go, from the last click or key (used up by asking). */
export function takeWhere(): Where {
  const w = nextWhere && nextWhere.until >= Date.now() ? nextWhere.where : 'here'
  nextWhere = null
  return w
}
if (typeof window !== 'undefined') {
  const mark = (e: MouseEvent): void => {
    if (e.button !== 0 && e.button !== 1) return
    if (e.button === 1 || e.ctrlKey || e.metaKey) openIn('tab')
    else if (e.altKey) openIn('right')
    else nextWhere = null
  }
  window.addEventListener('click', mark, true)
  window.addEventListener('auxclick', mark, true)
}

export const useCortex = create<CortexState>((set, get) => ({
  tab: 'notes',
  layout: emptyLayout(),
  library: null,
  setLibrary: (path) => {
    if (get().library === path) return
    let saved: string | null = null
    try {
      saved = localStorage.getItem(TABS + path)
    } catch {
      /* private mode */
    }
    // A note opened before the library was known (a link from a chat) stays in front.
    const had = get().library === null ? get().note : null
    let layout = loadLayout(saved)
    if (had) layout = openNote(layout, had, { where: current(layout).note && current(layout).note !== had ? 'tab' : 'here', line: get().line, edit: get().edit })
    set({ library: path, ...front(layout) })
  },
  closeTab: (pane, index) => {
    const layout = closeTab(get().layout, pane, index)
    keep(get().library, layout)
    set(front(layout))
  },
  cycleTab: (by) => {
    const layout = cycleTab(get().layout, by)
    keep(get().library, layout)
    set(front(layout))
  },
  selectTab: (pane, index) => {
    const layout = selectTab(get().layout, pane, index)
    keep(get().library, layout)
    set(front(layout))
  },
  focusPane: (pane) => {
    const layout = focusPane(get().layout, pane)
    if (layout !== get().layout) set(front(layout))
  },
  closePane: (pane) => {
    const layout = closePane(get().layout, pane)
    keep(get().library, layout)
    set(front(layout))
  },
  setScroll: (id, top) => {
    const layout = setScroll(get().layout, id, top)
    if (layout === get().layout) return
    keep(get().library, layout)
    set({ layout })
  },
  find: null,
  setFind: (find) => set({ find }),
  clearLine: (pane) => {

    const layout = clearLine(get().layout, pane)
    if (layout !== get().layout) set(front(layout))
  },
  note: null,
  line: null,
  edit: false,
  trail: [],
  pins: loadPins(),
  searchOpen: false,
  importOpen: false,
  rev: 0,
  resortRequested: false,
  openResort: () => set({ tab: 'graph', resortRequested: true }),
  clearResortRequest: () => set({ resortRequested: false }),
  reviewFocus: null,
  today: () => {
    const layout = goToday(get().layout)
    keep(get().library, layout)
    set({ tab: 'notes', ...front(layout) })
  },
  setTab: (tab) => set({ tab }),
  studyName: null,
  study: (studyName) => set({ tab: 'studies', studyName, liveId: 'off' }),
  liveId: null,
  watch: (liveId) => set({ tab: 'studies', liveId }),
  diagnoseOpen: false,
  diagnoseSymptom: '',
  openDiagnose: (symptom) => set({ tab: 'graph', diagnoseOpen: true, diagnoseSymptom: symptom ?? '' }),
  closeDiagnose: () => set({ diagnoseOpen: false }),
  graphFocus: null,
  showInGraph: (path) => set({ tab: 'graph', graphFocus: path }),
  travelTo: null,
  travel: (travelTo) => set({ tab: 'graph', travelTo }),
  open: (path, o) => {
    const asked = takeWhere()
    const layout = openNote(get().layout, path, { where: o?.where ?? asked, line: o?.line ?? null, edit: !!o?.edit, pane: o?.pane })
    keep(get().library, layout)
    set({ tab: 'notes', ...front(layout), searchOpen: false })
  },
  back: (pane) => {
    const layout = goBack(get().layout, pane)
    if (layout === get().layout) return
    keep(get().library, layout)
    set(front(layout))
  },
  setEdit: (edit, pane) => {
    const layout = setTabEdit(get().layout, edit, pane)
    if (layout !== get().layout) set(front(layout))
  },

  togglePin: (path) => {
    const pins = get().pins.includes(path) ? get().pins.filter((p) => p !== path) : [path, ...get().pins].slice(0, 30)
    try {
      localStorage.setItem(PINS, JSON.stringify(pins))
    } catch {
      /* private mode */
    }
    set({ pins })
  },
  setSearch: (searchOpen) => set({ searchOpen }),
  setImport: (importOpen) => set({ importOpen }),
  switcher: null,
  setSwitcher: (switcher) => set({ switcher }),
  heading: null,
  bump: () => set((s) => ({ rev: s.rev + 1 })),
}))

export const titleOf = (p: string): string => p.replace(/\.md$/i, '').split('/').pop() || p
export const folderOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

// Visual and scripted checks drive the view through this handle (the app already exposes its own store as window.__ensemble).
if (typeof window !== 'undefined') (window as unknown as { __cortex?: unknown }).__cortex = useCortex
