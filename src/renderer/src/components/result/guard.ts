// Who has the keyboard while a page is on show, and which of its links the person really pressed.
//
// A page may call focus() whenever it likes: when it loads, or when it is read again because a file of it changed.
// The words the person is typing would then go into the page. So the keyboard goes back to what had it, unless the
// person pressed inside the page or went there with Tab. A press is something only the page's own side can see, and
// it says so (src/main/preview/point.ts, LINKS and PRESS) just before or just after the focus moves.
//
// One function that needs nothing from outside it: scripts/preview-frame.ts puts this very text into its own window.

/** A link to another website the person pressed: not opened, only told, with the spot of the press in the page. */
export interface PageLink { frame: HTMLIFrameElement; url: string; x: number; y: number }

export function guardPages(on: { link(l: PageLink): void; press?(frame: HTMLIFrameElement): void }): { off(): void; lend(frame: HTMLIFrameElement): void } {
  /**
   * The word of a press comes within a millisecond of the focus, so this is enough to tell the two apart, and too short
   * for more than a letter now and then to go into the page. One that comes later still gives the page the keyboard.
   */
  const WAIT = 5
  const LATE = 600
  /** For this long after a press the page may take the keyboard. Tab moves it at once. */
  const PRESSED = 1_000
  const TABBED = 300
  /** Nobody presses a key here and the mouse there at once: a press claimed that soon is the page's own idea. */
  const TYPING = 150
  let had: HTMLElement | null = null
  let press: { frame: HTMLIFrameElement; at: number } | null = null
  let gave: { frame: HTMLIFrameElement; at: number } | null = null
  let key = -1e9
  let tab = -1e9
  let wait: ReturnType<typeof setTimeout> | undefined
  const now = (): number => performance.now()
  const pages = (): HTMLIFrameElement[] => [...document.querySelectorAll<HTMLIFrameElement>('iframe[data-preview]')]
  const holder = (): HTMLIFrameElement | null => pages().find((f) => f === document.activeElement) || null
  const theirs = (f: HTMLIFrameElement): boolean => (press?.frame === f && now() - press.at < PRESSED) || now() - tab < TABBED

  const focused = (e: FocusEvent): void => {
    if (!(e.target instanceof HTMLElement) || e.target instanceof HTMLIFrameElement) return
    had = e.target
    press = null
  }
  // Focus that was let go of on purpose is not brought back. When a page takes it, the page is there a moment later.
  const left = (): void => void setTimeout(() => { if (document.hasFocus() && document.activeElement === document.body) had = null }, 0)
  const blurred = (): void => {
    const f = holder()
    if (!f) return
    clearTimeout(wait)
    if (theirs(f)) { had = null; return }
    // Never from inside the event itself: the browser is still moving the focus, and would have the last word.
    wait = setTimeout(() => {
      if (holder() !== f) return
      if (theirs(f)) { had = null; return }
      gave = { frame: f, at: now() }
      f.blur()
      if (had?.isConnected) had.focus({ preventScroll: true })
    }, WAIT)
  }
  const typed = (e: KeyboardEvent): void => {
    key = now()
    if (e.key === 'Tab' || e.key === 'F6') tab = key
  }

  const hear = (e: MessageEvent): void => {
    const d = e.data as { ensemblePreview?: unknown; kind?: unknown; url?: unknown; x?: unknown; y?: unknown } | null
    if (!d || d.ensemblePreview !== 1 || (d.kind !== 'press' && d.kind !== 'link')) return
    // From the page itself, or for a press from a frame somewhere inside it.
    let from = e.source as Window | null
    let f: HTMLIFrameElement | undefined
    for (let i = 0; i < 8 && from && from !== window; i++) {
      f = pages().find((x) => x.contentWindow === from)
      if (f) break
      from = from.parent
    }
    if (!f || now() - key < TYPING) return
    if (d.kind === 'press') {
      press = { frame: f, at: now() }
      if (gave?.frame === f && now() - gave.at < LATE && holder() !== f) { had = null; f.focus({ preventScroll: true }) }
      gave = null
      on.press?.(f)
      return
    }
    // The browser itself keeps count of real presses and keys, here and in every frame: without one nothing is said.
    if (e.source !== f.contentWindow || !navigator.userActivation?.isActive || (holder() !== f && !theirs(f))) return
    const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    if (typeof d.url === 'string' && d.url.length < 8_000) on.link({ frame: f, url: d.url, x: n(d.x), y: n(d.y) })
  }

  const a = document.activeElement
  if (a instanceof HTMLElement && a !== document.body && !(a instanceof HTMLIFrameElement)) had = a
  document.addEventListener('focusin', focused, true)
  document.addEventListener('focusout', left, true)
  window.addEventListener('keydown', typed, true)
  window.addEventListener('blur', blurred)
  window.addEventListener('message', hear)
  return {
    off: () => {
      clearTimeout(wait)
      document.removeEventListener('focusin', focused, true)
      document.removeEventListener('focusout', left, true)
      window.removeEventListener('keydown', typed, true)
      window.removeEventListener('blur', blurred)
      window.removeEventListener('message', hear)
    },
    /** The window itself puts the person back into a page they were in. */
    lend: (f) => {
      press = { frame: f, at: now() }
      f.focus({ preventScroll: true })
    },
  }
}
