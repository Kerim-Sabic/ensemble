// Settings has five pages (10.0; twelve before). This says where each page and part of it is, by its name now and by the
// one it had, so a link, a notice or a habit from before still leads to the right place. Pure: scripts/checks/four10.ts
// and docs/four-places.md hold it.

export type SettingsPage = 'General' | 'Team and usage' | 'Permissions' | 'Connected apps' | 'Memory and storage'

/** A page of Settings, or a part of one, or one row in it. `more`: it waits behind the page's "More". */
export interface SettingsSpot {
  page: SettingsPage
  part?: string
  row?: string
  more?: boolean
}

export const SETTINGS_PAGES: readonly { id: SettingsPage; lede: string }[] = [
  { id: 'General', lede: 'How Ensemble looks, how it talks to you, and how it runs on this computer.' },
  { id: 'Team and usage', lede: 'Who is on the team, what each has left, what it cost, and how they share the work.' },
  { id: 'Permissions', lede: 'How much the team may do without checking with you, and what it may use.' },
  { id: 'Connected apps', lede: 'GitHub, databases, search and more, for the accounts you choose. And your phone.' },
  { id: 'Memory and storage', lede: 'What the team keeps from one chat to the next, and the room it takes.' },
]

/** The parts of each page, in the order they stand. */
export const PARTS: Record<SettingsPage, { part: string; more?: boolean }[]> = {
  General: [{ part: 'Look and chats' }, { part: 'Notices and voice' }, { part: 'On this computer' }, { part: 'Extras', more: true }, { part: 'About', more: true }],
  'Team and usage': [{ part: 'Accounts' }, { part: 'What it cost' }, { part: 'Team', more: true }, { part: 'Models and allowance', more: true }, { part: 'Operator', more: true }, { part: 'Goals', more: true }, { part: 'How the team works', more: true }, { part: 'Limits on one task', more: true }],
  Permissions: [{ part: 'Permissions' }, { part: 'Browser and computer' }, { part: 'Keys' }],
  'Connected apps': [{ part: 'Connectors' }, { part: 'Phone and remote' }, { part: 'Video review', more: true }],
  'Memory and storage': [{ part: 'Knowledge' }, { part: 'Storage' }, { part: 'A way back' }, { part: 'Work copies', more: true }, { part: 'Other apps', more: true }],
}

/** Pages of before whose name is neither a page nor a part any more. */
const WAS: Record<string, string> = { Usage: 'What it cost' }

/** Where a page or part is, by its name now or before. A name nobody knows leads to where Settings was left: undefined. */
export function settingsAt(name: string): SettingsSpot | undefined {
  const asked = WAS[name] || name
  for (const { id } of SETTINGS_PAGES) {
    if (id === asked) return { page: id }
    const p = PARTS[id].find((x) => x.part === asked)
    if (p) return { page: id, part: p.part, ...(p.more ? { more: true } : {}) }
  }
  return undefined
}
