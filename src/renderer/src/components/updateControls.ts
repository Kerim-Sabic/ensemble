import { useSyncExternalStore } from 'react'
import { api } from '@/lib/util'
import { useStore, workSummary } from '@/store'
import { ACTION_LABEL, updateView, type UpdateAction, type UpdateView } from './updateView'

export function openReleases(): void {
  void api.openExternal('https://github.com/Kerim-Sabic/ensemble/releases/latest')
}

// "Later" for a ready update, kept for that version in this window's storage, shared by every surface.
const LATER = 'ensemble.update.later'
const laterEvent = 'ensemble-update-later'
const readLater = (): string | null => {
  try {
    return localStorage.getItem(LATER)
  } catch {
    return null
  }
}
function setLater(version: string | null): void {
  try {
    if (version) localStorage.setItem(LATER, version)
    else localStorage.removeItem(LATER)
  } catch {
    /* Storage full: the card simply stays. */
  }
  window.dispatchEvent(new Event(laterEvent))
}
const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener(laterEvent, cb)
  return () => window.removeEventListener(laterEvent, cb)
}

/**
 * Everything the update surfaces need: the view of the current state, and its actions. Restarting checks
 * first for agents at work and Operator errands, and asks before interrupting them. While somebody works the first
 * choice is to restart once they are done (src/main/update-quiet.ts); installing when you quit is always another. In the demo nothing is checked or installed.
 */
export function useUpdate(): { view: UpdateView; run(a: UpdateAction): void; labelOf(a: UpdateAction): string; version?: string } {
  const update = useStore((s) => s.update)
  const demo = useStore((s) => s.env?.demo)
  const toast = useStore((s) => s.toast)
  const setModal = useStore((s) => s.setModal)
  // How many are at work only matters once an update is ready to install; until then nothing here redraws for it.
  const working = useStore((s) => (s.update?.state === 'ready' ? workSummary(s).working : 0))
  const later = useSyncExternalStore(subscribe, readLater, () => null)
  const view = demo && !update ? updateView({ state: 'unavailable' }) : updateView(update, { later, working })
  const version = update && 'version' in update ? update.version : undefined

  async function restart(): Promise<void> {
    if (demo) return toast('The demo does not install updates.', 'info')
    const operator = await api.operatorView().catch(() => null)
    const errand = operator?.errand
    const busy = !operator || operator.queue.length > 0 || (errand && !['done', 'failed', 'stopped'].includes(errand.status))
    const working = workSummary(useStore.getState()).working
    if (!working && !busy) return void api.installUpdate()
    setModal({
      kind: 'confirm',
      title: 'Restart to install the update?',
      body: (working ? working + (working === 1 ? ' agent is' : ' agents are') + ' working. ' : '') + (busy ? 'Restarting can interrupt Operator errands. ' : 'Restarting interrupts the work. ') + 'The team picks it up again after the restart. Or choose When the team is done.',
      action: 'Restart now',
      run: () => void api.installUpdate(),
    })
  }
  function run(a: UpdateAction): void {
    if (a === 'releases') return openReleases()
    if (a === 'later') return setLater(version || null)
    if (a === 'restart') return void restart()
    if (a === 'quiet' || a === 'stay') return void (demo ? toast('The demo does not install updates.', 'info') : api.installUpdate(a))
    if (demo) return toast('The demo does not check for updates.', 'info')
    setLater(null)
    void api.checkUpdates()
  }
  const labelOf = (a: UpdateAction): string => {
    if (a === 'releases' && view.releaseLabel) return view.releaseLabel
    return a === 'check' && view.tone !== 'problem' ? 'Check for updates' : ACTION_LABEL[a]
  }
  return { view, run, labelOf, version }
}

/** The older single-action shape, for the places that show one button and one line. */
export function useUpdateControls(): { label: string; action?: () => void; hint: string } {
  const { view, run, labelOf } = useUpdate()
  const main = view.actions[0]
  if (!main) return { label: view.title + (typeof view.percent === 'number' ? ` · ${view.percent}%` : ''), action: undefined, hint: view.detail }
  const label = main === 'restart' ? 'Restart to update' : main === 'quiet' ? 'Restart when the team is done' : main === 'releases' ? view.releaseLabel || 'View releases' : labelOf(main)
  return { label, action: () => run(main), hint: view.tone === 'quiet' ? (view.title === 'Ensemble is up to date' ? '' : view.detail || view.title) : `${view.title}. ${view.detail}` }
}
