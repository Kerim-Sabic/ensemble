// The space bar over a thing: it stands large, and the same key puts it back. The rule is in lib/look-key.ts; this only
// finds out what is pointed at. A page is shown as the still picture the app took of it, never as the live page.
import { mediaKind } from '@shared/tools'
import { lookDo } from '@/lib/look-key'
import { useStore } from '@/store'
import { useStage } from '../stage/state'
import { viewFrom, viewLooks } from '../Viewer'

const THING = '[data-look-thing], [data-view-path]'
/** What stands around a picture and is about nothing else. */
const CARD = 'button, a, [data-lead], [data-look-card]'
const WRITING = 'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"]'
const CONTROL = 'button, a, summary, video, audio, iframe, webview, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="treeitem"], [role="switch"], [role="checkbox"], [role="separator"], [role="slider"], [tabindex="0"]'
const BUSY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-rv-point][aria-pressed="true"]'

function thingAt(el: Element | null | undefined): HTMLElement | null {
  const it = el?.closest<HTMLElement>(THING) || el?.closest(CARD)?.querySelector<HTMLElement>(THING) || null
  if (!it || it.dataset.lookThing) return it
  const kind = mediaKind(it.dataset.viewPath || '')
  return kind === 'image' || kind === 'video' ? it : null
}

export function installLook(): () => void {
  let mine = false
  const down = (e: KeyboardEvent): void => {
    if (e.key !== ' ' || e.defaultPrevented) return
    const s = useStore.getState()
    const stage = useStage.getState()
    const focus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null
    const under = [...document.querySelectorAll(':hover')].at(-1)
    const inFocus = thingAt(focus)
    const thing = inFocus || thingAt(under)
    const on = (under || focus)?.closest('.ws-stage, [data-give-window]')
    // Pressed with the mouse a moment ago, a button keeps the focus without anybody meaning it: what is pointed at counts.
    const meant = !!focus?.matches(CONTROL) && !inFocus && (focus.matches(':focus-visible') || !(thing || on))
    if (!stage.full) mine = false
    const what = lookDo({
      key: e.key, held: e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat || e.isComposing,
      writing: !!(e.target as Element | null)?.closest?.(WRITING), busy: !!s.modal || !!s.viewer || !!document.querySelector(BUSY),
      live: s.view === 'live' || s.view === 'team', control: meant, thing: !!thing,
      stage: !!on && s.view === 'result' && !!document.querySelector('.ws-stage [data-rv-stage]'), both: stage.both, full: stage.full && s.view === 'result', mine,
    })
    if (!what) return
    e.preventDefault()
    if (what === 'back') return stage.set({ full: false })
    if (what === 'stage') {
      mine = true
      return stage.set({ full: true })
    }
    const path = thing!.dataset.lookThing
    if (path) viewLooks(thing!, path)
    else viewFrom(thing, thing!.dataset.viewPath!)
  }
  window.addEventListener('keydown', down)
  return () => window.removeEventListener('keydown', down)
}
