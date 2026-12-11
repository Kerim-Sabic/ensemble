// Tabs and the split view of the Notes page, as plain data and pure functions: one or two panes, each
// with its own tabs; every tab remembers its note, where Back leads, whether it is being edited and
// how far it was scrolled. The store (cortexStore.ts) holds a Layout and the window draws it; nothing
// here touches the screen or the disk, so the rules are tested on their own (test/tabsState.test.ts).

export interface NoteTab {
  id: string
  /** The note in the tab, relative to the library; null is the Today page. */
  note: string | null
  /** Notes visited in this tab, newest last, for Back. */
  trail: string[]
  edit: boolean
  /** Where to land when the note opens (0-based line); cleared once used. */
  line: number | null
  /** How far the tab was scrolled when it was last left. */
  scroll: number
}

export interface Pane {
  tabs: NoteTab[]
  active: number
}

export interface Layout {
  /** One pane, or two side by side. */
  panes: Pane[]
  /** The pane the keyboard and the side rail follow. */
  focus: number
  /** For tab ids. */
  seq: number
}

/** Where a note opens: in the tab in front (as before tabs existed), in a new tab, or in the pane to the right. */
export type Where = 'here' | 'tab' | 'right'

const TRAIL = 40
export const MAX_TABS = 12

const tab = (l: Layout, note: string | null, o: { line?: number | null; edit?: boolean } = {}): [Layout, NoteTab] => {
  const seq = l.seq + 1
  return [{ ...l, seq }, { id: `t${seq}`, note, trail: [], edit: !!o.edit, line: o.line ?? null, scroll: 0 }]
}

export function emptyLayout(): Layout {
  return { panes: [{ tabs: [{ id: 't1', note: null, trail: [], edit: false, line: null, scroll: 0 }], active: 0 }], focus: 0, seq: 1 }
}

export const paneOf = (l: Layout, pane = l.focus): Pane => l.panes[Math.min(Math.max(0, pane), l.panes.length - 1)]
/** The tab in front in a pane (the focused pane when none is named). */
export const current = (l: Layout, pane = l.focus): NoteTab => {
  const p = paneOf(l, pane)
  return p.tabs[Math.min(Math.max(0, p.active), p.tabs.length - 1)]
}

const withPane = (l: Layout, index: number, pane: Pane): Layout => ({ ...l, panes: l.panes.map((p, i) => (i === index ? pane : p)) })
const withTab = (l: Layout, index: number, change: (t: NoteTab) => NoteTab): Layout => {
  const p = paneOf(l, index)
  return withPane(l, index, { ...p, tabs: p.tabs.map((t, i) => (i === p.active ? change(t) : t)) })
}

/** Opens a note. 'here' replaces the tab in front and remembers where it came from; 'tab' adds a tab beside it; 'right' opens it in the second pane, making that pane if there is none. */
export function openNote(l: Layout, path: string, o: { where?: Where; line?: number | null; edit?: boolean; pane?: number } = {}): Layout {
  const where = o.where ?? 'here'
  const at = o.pane ?? l.focus
  if (where === 'right') {
    const [next, t] = tab(l, path, o)
    if (next.panes.length < 2) return { ...next, panes: [next.panes[0], { tabs: [t], active: 0 }], focus: 1 }
    // There is a pane to the right already: the note joins it as a tab (or comes to the front if it is there).
    const right = next.panes[1]
    const have = right.tabs.findIndex((x) => x.note === path)
    if (have >= 0) return { ...l, panes: [l.panes[0], { tabs: right.tabs.map((x, i) => (i === have ? { ...x, line: o.line ?? null, edit: o.edit ?? x.edit } : x)), active: have }], focus: 1 }
    const tabs = [...right.tabs.slice(0, right.active + 1), t, ...right.tabs.slice(right.active + 1)].slice(-MAX_TABS)
    return { ...next, panes: [next.panes[0], { tabs, active: tabs.indexOf(t) }], focus: 1 }
  }
  if (where === 'tab') {
    const [next, t] = tab(l, path, o)
    const p = paneOf(next, at)
    let tabs = [...p.tabs.slice(0, p.active + 1), t, ...p.tabs.slice(p.active + 1)]
    // Over the limit, the tab furthest to the left that is not the new one goes.
    if (tabs.length > MAX_TABS) tabs = tabs.filter((x, i) => i !== tabs.findIndex((y) => y !== t))
    return { ...withPane(next, at, { tabs, active: tabs.indexOf(t) }), focus: Math.min(at, next.panes.length - 1) }
  }
  const focused = { ...l, focus: Math.min(at, l.panes.length - 1) }
  return withTab(focused, at, (t) => ({
    ...t,
    note: path,
    line: o.line ?? null,
    edit: !!o.edit,
    scroll: t.note === path ? t.scroll : 0,
    trail: t.note && t.note !== path ? [...t.trail.slice(-TRAIL), t.note] : t.trail,
  }))
}

/** Back in the tab in front: the note it came from. */
export function goBack(l: Layout, pane = l.focus): Layout {
  const t = current(l, pane)
  if (!t.trail.length) return l
  return withTab(l, pane, (x) => ({ ...x, note: x.trail[x.trail.length - 1], trail: x.trail.slice(0, -1), edit: false, line: null, scroll: 0 }))
}

/** The Today page in the tab in front. */
export function goToday(l: Layout): Layout {
  return withTab(l, l.focus, (t) => ({ ...t, note: null, trail: [], edit: false, line: null, scroll: 0 }))
}

export function setEdit(l: Layout, edit: boolean, pane = l.focus): Layout {
  return current(l, pane).edit === edit ? l : withTab(l, pane, (t) => ({ ...t, edit }))
}

/** The line to land on has been used. */
export function clearLine(l: Layout, pane = l.focus): Layout {
  return current(l, pane).line === null ? l : withTab(l, pane, (t) => ({ ...t, line: null }))
}

/** Remembers how far a tab was scrolled (by id: the tab may no longer be in front). */
export function setScroll(l: Layout, id: string, scroll: number): Layout {
  let hit = false
  const panes = l.panes.map((p) => ({ ...p, tabs: p.tabs.map((t) => (t.id === id && t.scroll !== scroll ? ((hit = true), { ...t, scroll }) : t)) }))
  return hit ? { ...l, panes } : l
}

export function selectTab(l: Layout, pane: number, index: number): Layout {
  const p = l.panes[pane]
  if (!p || index < 0 || index >= p.tabs.length) return l
  return { ...withPane(l, pane, { ...p, active: index }), focus: pane }
}

export function focusPane(l: Layout, pane: number): Layout {
  return pane === l.focus || pane < 0 || pane >= l.panes.length ? l : { ...l, focus: pane }
}

/** The next tab (or the one before) in the focused pane, going round. */
export function cycleTab(l: Layout, by: 1 | -1): Layout {
  const p = paneOf(l)
  if (p.tabs.length < 2) return l
  return withPane(l, l.focus, { ...p, active: (p.active + by + p.tabs.length) % p.tabs.length })
}

/**
 * Closes a tab (the one in front of the focused pane when none is named). The tab to its right comes
 * to the front, or the one to its left when it was the last. Closing a pane's last tab closes the
 * split; closing the only tab there is leaves the Today page.
 */
export function closeTab(l: Layout, pane = l.focus, index = paneOf(l, pane).active): Layout {
  const p = l.panes[pane]
  if (!p || index < 0 || index >= p.tabs.length) return l
  if (p.tabs.length === 1) {
    if (l.panes.length === 1) return goToday({ ...l, focus: 0 })
    return { ...l, panes: l.panes.filter((_, i) => i !== pane), focus: 0 }
  }
  const tabs = p.tabs.filter((_, i) => i !== index)
  const active = index < p.active ? p.active - 1 : Math.min(p.active, tabs.length - 1)
  return withPane(l, pane, { tabs, active })
}

/** Closes the split: the pane goes with its tabs, the other one fills the page. */
export function closePane(l: Layout, pane: number): Layout {
  return l.panes.length < 2 || pane < 0 || pane > 1 ? l : { ...l, panes: l.panes.filter((_, i) => i !== pane), focus: 0 }
}

/** A note was renamed or moved: every tab and trail that names it follows. */
export function renameNote(l: Layout, from: string, to: string): Layout {
  return { ...l, panes: l.panes.map((p) => ({ ...p, tabs: p.tabs.map((t) => ({ ...t, note: t.note === from ? to : t.note, trail: t.trail.map((x) => (x === from ? to : x)) })) })) }
}

/** Every note that is open in a tab, in front or not. */
export const openNotes = (l: Layout): string[] => [...new Set(l.panes.flatMap((p) => p.tabs.map((t) => t.note).filter((n): n is string => !!n)))]

// ───────────── kept between starts ─────────────

/** What is written to localStorage: which notes are open where. Never a note's text, never an unsaved edit. */
export function saveLayout(l: Layout): string {
  return JSON.stringify({ v: 1, focus: l.focus, panes: l.panes.map((p) => ({ active: p.active, tabs: p.tabs.map((t) => ({ note: t.note, trail: t.trail.slice(-10), scroll: Math.round(t.scroll) })) })) })
}

/** The layout a start of the app comes back to. Anything that does not look like one gives a single empty tab. */
export function loadLayout(text: string | null | undefined): Layout {
  try {
    const v = JSON.parse(text || 'null') as { v?: number; focus?: unknown; panes?: unknown } | null
    if (!v || v.v !== 1 || !Array.isArray(v.panes)) return emptyLayout()
    let seq = 0
    const str = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 600
    const panes: Pane[] = []
    for (const raw of v.panes.slice(0, 2) as { active?: unknown; tabs?: unknown }[]) {
      if (!raw || !Array.isArray(raw.tabs)) continue
      const tabs: NoteTab[] = []
      for (const t of raw.tabs.slice(0, MAX_TABS) as { note?: unknown; trail?: unknown; scroll?: unknown }[]) {
        if (!t || (t.note !== null && !str(t.note))) continue
        tabs.push({ id: `t${++seq}`, note: t.note as string | null, trail: Array.isArray(t.trail) ? t.trail.filter(str).slice(-10) : [], edit: false, line: null, scroll: typeof t.scroll === 'number' && t.scroll > 0 ? t.scroll : 0 })
      }
      if (!tabs.length) continue
      const active = typeof raw.active === 'number' && raw.active >= 0 && raw.active < tabs.length ? Math.floor(raw.active) : 0
      panes.push({ tabs, active })
    }
    if (!panes.length) return emptyLayout()
    // A second pane with nothing but the Today page is no split.
    if (panes.length === 2 && panes[1].tabs.every((t) => !t.note)) panes.pop()
    return { panes, focus: typeof v.focus === 'number' && v.focus >= 0 && v.focus < panes.length ? Math.floor(v.focus) : 0, seq }
  } catch {
    return emptyLayout()
  }
}
