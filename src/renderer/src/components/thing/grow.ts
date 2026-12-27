// A thing goes where it went (10.0): opened from a card, its picture grows out of the card into the place where the thing
// will stand, and there the thing itself takes over. Only a picture moves, over everything and out of the way of the
// mouse, so nothing waits for it. Without a card in sight, or where less motion is asked for, the thing simply stands there.
import { ARRIVE, QUICK, still } from '@/lib/motion'
import { api } from '@/lib/util'

/** How long the place it goes to may take to be there. */
const SOON = 900
const box = (r: DOMRect): Record<string, string> => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
const stage = (): HTMLElement | null => document.querySelector<HTMLElement>('.ws-stage [data-rv-stage]')
const place = (): DOMRect | undefined => {
  const r = stage()?.getBoundingClientRect()
  return r && r.width >= 200 ? r : undefined
}

export function growOut(path: string | undefined): void {
  if (!path || still()) return
  const card = [...document.querySelectorAll<HTMLElement>('[data-look-thing]')].find((el) => el.dataset.lookThing === path && !el.closest('.ws-stage') && el.getBoundingClientRect().width > 8)
  if (!card) return
  const from = card.getBoundingClientRect()
  const last = performance.now() + SOON
  const go = (): void => {
    if (!place()) {
      if (performance.now() < last) requestAnimationFrame(go)
      return
    }
    const img = document.createElement('img')
    img.src = api.fileUrl(path)
    img.alt = ''
    img.dataset.grows = ''
    const how = `${ARRIVE}s cubic-bezier(0.22, 1, 0.36, 1)`
    Object.assign(img.style, { position: 'fixed', zIndex: '45', objectFit: 'contain', objectPosition: 'top', pointerEvents: 'none', borderRadius: '10px', transition: ['left', 'top', 'width', 'height'].map((x) => `${x} ${how}`).join(', '), ...box(from) })
    document.body.append(img)
    // Read once, so that it sets out from the card.
    img.getBoundingClientRect()
    // The thing itself comes when the picture has landed. Both animations end by themselves: nothing can stay hidden.
    const hidden = stage()?.animate([{ opacity: 0 }, { opacity: 0 }], ARRIVE * 1000 + 80)
    // The head over the stage may still be finding its height: the picture goes to where the place is, not where it was.
    let at = ''
    const end = performance.now() + ARRIVE * 1000 + 40
    const follow = (): void => {
      const to = place()
      if (to) {
        const b = box(to)
        const key = Object.values(b).join()
        if (key !== at) {
          at = key
          Object.assign(img.style, b)
        }
      }
      if (to && performance.now() < end) requestAnimationFrame(follow)
      else {
        // The thing stands under its picture at once and only the picture goes: two half-seen pages over each other read as a fault.
        hidden?.cancel()
        img.animate([{ opacity: 1 }, { opacity: 0 }], { duration: QUICK * 1000, fill: 'forwards' }).finished.catch(() => undefined).finally(() => img.remove())
      }
    }
    follow()
  }
  requestAnimationFrame(go)
}
