import { create } from 'zustand'

export type CortexTab = 'notes' | 'review' | 'graph' | 'learned'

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
  open(path: string, o?: { line?: number; edit?: boolean }): void
  back(): void
  setEdit(on: boolean): void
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

export const useCortex = create<CortexState>((set, get) => ({
  tab: 'notes',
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
  today: () => set({ tab: 'notes', note: null, line: null, edit: false, trail: [] }),
  setTab: (tab) => set({ tab }),
  diagnoseOpen: false,
  diagnoseSymptom: '',
  openDiagnose: (symptom) => set({ tab: 'graph', diagnoseOpen: true, diagnoseSymptom: symptom ?? '' }),
  closeDiagnose: () => set({ diagnoseOpen: false }),
  graphFocus: null,
  showInGraph: (path) => set({ tab: 'graph', graphFocus: path }),
  open: (path, o) =>
    set((s) => ({ tab: 'notes', note: path, line: o?.line ?? null, edit: !!o?.edit, trail: s.note && s.note !== path ? [...s.trail.slice(-40), s.note] : s.trail, searchOpen: false })),
  back: () => {
    const { trail } = get()
    if (!trail.length) return
    set({ note: trail[trail.length - 1], trail: trail.slice(0, -1), edit: false, line: null })
  },
  setEdit: (edit) => set({ edit }),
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
