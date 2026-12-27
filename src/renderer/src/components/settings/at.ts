// Asking for a page of Settings, for everything that points there. Settings itself (Dialogs.tsx) is read when it is opened.
import { useStore } from '@/store'

const PAGES = ['General', 'Team', 'Permissions', 'Operator', 'Models and allowance', 'Video review', 'Goals', 'Browser and computer', 'Knowledge', 'Phone and remote', 'On this computer', 'About'] as const
export type SettingsPage = (typeof PAGES)[number]

/** What Settings finds when it opens. */
export const asked: {
  page: string | null
  /** The page whose "Advanced" the same link wants open, because what it points at is in there. */
  advanced: string | null
  /** Set while Settings is open: shows one of its pages there and then. */
  show: ((page: string) => void) | null
} = { page: null, advanced: null, show: null }

/** Opens Settings on one of its pages ("Operator", "Browser and computer", "Phone and remote"…). Any other name opens it where it was. `advanced`: also that section's Advanced, or the page's own. */
export function openSettingsAt(page: string, advanced: boolean | string = false): void {
  const known = (PAGES as readonly string[]).includes(page)
  asked.advanced = known && advanced ? (advanced === true ? page : advanced) : null
  // Already open: go there now, so the request is not left over for the next time Settings opens.
  if (known && asked.show && useStore.getState().modal?.kind === 'settings') return asked.show(page)
  if (known) asked.page = page
  useStore.getState().setModal({ kind: 'settings' })
}
