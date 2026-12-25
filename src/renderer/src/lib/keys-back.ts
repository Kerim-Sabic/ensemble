import { useCallback, useMemo, useRef } from 'react'
import { uiBus } from '@/store'

// What opens over the work takes the keys, and gives them back when it closes to where they were.

const DIALOG = '[role="dialog"], [role="alertdialog"]'

/** Where the keys are now. In a menu it is the button the menu hangs from: the menu itself is gone by the time they return. */
export function keysAt(): HTMLElement | null {
  let at = document.activeElement as HTMLElement | null
  for (let menu = at?.closest('[role="menu"]'); at && menu; menu = at?.closest('[role="menu"]')) {
    at = document.getElementById(menu.getAttribute('aria-labelledby') || '')
  }
  return at && at !== document.body ? at : null
}

/** To the first of these that is still on screen, else to the message box. */
export function giveKeys(...to: (HTMLElement | null | undefined)[]): void {
  const el = to.find((x) => x?.isConnected && x.getClientRects().length)
  if (el) el.focus({ preventScroll: true })
  else uiBus.dispatchEvent(new Event('focus-composer'))
}

/** Where the keys were before the first of several dialogs that follow each other. */
let first: HTMLElement | null = null

/** For a dialog that opens without a button of its own: what to do as it closes. */
export function useKeysBack(open: boolean): (e: Event) => void {
  const was = useRef<(HTMLElement | null)[]>([])
  // Read before it is drawn: a field in it that takes the keys at once has them by the time it is there.
  useMemo(() => {
    if (!open) return
    const at = keysAt()
    if (at && !at.closest(DIALOG)) first = at
    was.current = [at, first]
  }, [open])
  return useCallback((e) => {
    e.preventDefault()
    first = null
    // What was chosen in it already put them somewhere.
    if (document.activeElement && document.activeElement !== document.body) return
    giveKeys(...was.current)
  }, [])
}
