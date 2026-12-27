// Where everything is (10.0). There are four places: Home, the work, Memory and Settings. What was a place of its own in
// 9.0 is a page of one of them now, and its old address, key or link still leads there. docs/four-places.md is the whole
// list, line by line: scripts/checks/four10.ts holds this file to it, scripts/visual/four10.mjs opens every line. Pure.
import type { View } from '@/store'

export type Place = 'home' | 'work' | 'memory' | 'settings'
export const PLACES: Record<Place, string> = { home: 'Home', work: 'The work', memory: 'Memory', settings: 'Settings' }

interface Page<P extends string> {
  value: P
  label: string
  what: string
}

// ───────────── Home ─────────────

export type HomePage = 'today' | 'running' | 'made'
/** The pages of Home. Each keeps the address it had, so whatever led there still does. */
export const HOME_PAGES: readonly (Page<HomePage> & { view: View; key?: string })[] = [
  { value: 'today', label: 'Today', view: 'chat', what: 'What needs you, and what was made last' },
  { value: 'running', label: 'Running', view: 'now', key: '0', what: 'Every chat at work, and what runs by itself' },
  { value: 'made', label: 'Made', view: 'library', what: 'Everything the team has made for you' },
]

/** Views that are about one chat. Without a chat they lead nowhere, and the window shows Home. */
const OF_A_CHAT = new Set<View>(['chat', 'live', 'team', 'flow', 'result', 'sources'])

/** Which page of Home an address is, or null where it is another place. */
export function homePage(view: View, chatId: string | null): HomePage | null {
  if (view === 'now' || view === 'inbox') return 'running'
  if (view === 'library') return 'made'
  // While you were away opens from Home and goes back to it.
  if (view === 'away') return 'today'
  return !chatId && OF_A_CHAT.has(view) ? 'today' : null
}

export function placeOf(view: View, chatId: string | null): Place {
  return view === 'memory' ? 'memory' : homePage(view, chatId) ? 'home' : 'work'
}

// ───────────── the work ─────────────

export type WorkPage = 'result' | 'live' | 'sources'
/** What stands beside a chat, on the stage: the thing, how it is made and by whom, and what it stands on. */
export const WORK_PAGES: readonly (Page<WorkPage> & { key: string })[] = [
  { value: 'result', label: 'Result', key: '3', what: 'What the team made' },
  { value: 'live', label: 'Live', key: '2', what: 'Watch the work, and who does what' },
  { value: 'sources', label: 'Sources', key: '5', what: 'What the answer stands on' },
]

/** The page of the work a view belongs to. Who talks to whom, and everyone side by side, are pages of Live. */
export const workPage = (view: View): WorkPage | null => (view === 'live' || view === 'team' || view === 'flow' ? 'live' : view === 'result' || view === 'sources' ? view : null)

/**
 * The one button beside a chat that has the window to itself: it says what there is to see, and leads there. Null while
 * there is nothing.
 */
export function workStep(f: { working: boolean; result: boolean; sources: boolean; worked: boolean }): { view: WorkPage; label: string } | null {
  if (f.working) return { view: 'live', label: 'Watch the work' }
  if (f.result) return { view: 'result', label: 'See the result' }
  if (f.sources) return { view: 'sources', label: 'See the sources' }
  return f.worked ? { view: 'live', label: 'See how it went' } : null
}

// ───────────── Memory ─────────────

export type MemoryPage = 'remembered' | 'notes' | 'map'
/** The tabs Cortex had, by their old names: a link to one of them opens the page it is on now. */
export type CortexTab = 'notes' | 'review' | 'graph' | 'learned' | 'studies'
export const MEMORY_PAGES: readonly (Page<MemoryPage> & { tab: CortexTab })[] = [
  { value: 'remembered', label: 'Remembered', tab: 'learned', what: 'What the team keeps from one chat to the next' },
  { value: 'notes', label: 'Notes', tab: 'notes', what: 'Your notes and what the team wrote down' },
  { value: 'map', label: 'Map', tab: 'graph', what: 'How the notes hang together, and what was studied' },
]
export const memoryPage = (tab: CortexTab): MemoryPage => (tab === 'learned' ? 'remembered' : tab === 'notes' || tab === 'review' ? 'notes' : 'map')
