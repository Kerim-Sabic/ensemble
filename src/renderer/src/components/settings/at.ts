// Asking for a page of Settings, for everything that points there. Settings itself (Dialogs.tsx) is read when it is opened.
import { useStore } from '@/store'
import type { Setting } from './list'
import { settingsAt } from './pages'

/** Opens Settings on a page, or at a part of one, by its name now or the one it had before 10.0 (settings/pages.ts). */
export function openSettingsAt(name: string): void {
  useStore.getState().setModal({ kind: 'settings', at: settingsAt(name) })
}

/** Opens Settings where one setting stands, with that row in view. */
export function openSetting(s: Setting): void {
  useStore.getState().setModal({ kind: 'settings', at: { ...settingsAt(s.part), page: s.page, part: s.part, row: s.label } })
}
