// A page or a running program in the stage, and pointing at it. The page lives in a frame of its own; the outline,
// the pins and the bubble are drawn here, above it, and never inside it. What is under the mouse is asked of the
// page once per frame at most, and drawn without a new pass of the whole view.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowDown, ArrowUp, Check, Equal, RotateCw } from 'lucide-react'
import { MARK_LIMITS, pointedWords, type Box, type OpenPreview, type PointedAt, type Shown } from '@shared/preview'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Spinner } from '../ui'
import { Bubble } from './Bubble'
import { CropBox } from './CropBox'
import { LinkCard } from './LinkCard'
import { SaidNote, useSpeaking } from './Speak'
import { Tray } from './Tray'
import { Divider, Sides } from './Views'
import { NONE, engine, onPage, usePins } from './engine'
import { guardPages } from './guard'
import {
  PIN, areaNow, boxOf, cap, cropOf, cropStyle, cropped, gathered, dragged, empty, fit, labelSpot, linkParts, noteOf, outlineOf, palette, pinSpot, renumber, said, sameBox, seen, toMarks, toStage, whatChanged,
  type Area, type LinkParts, type Pin, type SizeKey,
} from './logic'

export interface Reveal { n: number; selector: string; area?: Box }

/** How it was at another moment, laid over the one of now: the page itself where its files were kept, else a picture of it. */
export interface Other { key: string; name: string; open: OpenPreview | null; /** It is still being looked up. */ opens: boolean; /** It was not there yet. */ none?: boolean; picture?: string }

/** The strip under the page while there is something to point at or to send. */
export const DOCK = 48

let seq = 0
const uid = (): string => `p${Date.now().toString(36)}${(++seq).toString(36)}`
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const frames = (n: number): Promise<void> => new Promise((r) => { const go = (k: number): void => { if (k <= 0) r(); else requestAnimationFrame(() => go(k - 1)) }; go(n) })

export function PageStage({
  chatId, shown, open, size, stage, dock, tiny, pointing, setPointing, other, compare, nonce, lead, teamBusy, anyBusy, reveal, onRevealed, say,
}: {
  chatId: string
  shown: Shown
  open: OpenPreview
  size: SizeKey
  /** The room for the page: the stage without the strip under it. */
  stage: Area
  dock: number
  tiny: boolean
  pointing: boolean
  setPointing(on: boolean): void
  /** The version laid over this one, whole or up to the divider. */
  other: Other | null
  /** The divider between then and now is out. */
  compare: boolean
  /** Goes up when the person asks for a fresh load. */
  nonce: number
  lead: string
  teamBusy: boolean
  /** Somebody is at work in this chat: what was asked for may still come. */
  anyBusy: boolean
  reveal: Reveal | null
  onRevealed(): void
  /** One line above the page. */
  say(line: string): void
}) {
  const f = useMemo(() => fit(size, stage), [size, stage.w, stage.h])
  const fRef = useRef(f)
  fRef.current = f
  const id = open.id
  const frame = useRef<HTMLIFrameElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const catcher = useRef<HTMLDivElement>(null)
  const outline = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLDivElement>(null)
  const live = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [slow, setSlow] = useState(false)
  const all = usePins((s) => s.pins[chatId] || NONE)
  const setPins = usePins((s) => s.setPins)
  const mine = useMemo(() => all.filter((p) => p.shownId === shown.id), [all, shown.id])
  const [sel, setSel] = useState<string[]>([])
  const [drag, setDrag] = useState<Box | null>(null)
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [flash, setFlash] = useState<{ box: Box; n: number } | null>(null)
  const [cutAt, setCutAt] = useState(0.5)
  /** The picture whose kept part is being drawn. */
  const [cropping, setCropping] = useState<string | null>(null)
  const cropRef = useRef(cropping)
  cropRef.current = cropping
  const colors = useRef<string[]>([])
  const selRef = useRef(sel)
  selRef.current = sel
  const drafts = mine.filter((p) => p.state === 'draft')
  const speaking = useSpeaking({
    chatId, pointing, setPointing,
    picked: () => selRef.current,
    held: () => (boxedRef.current ? selRef.current : []),
    type: () => {
      if (!selRef.current.length || boxedRef.current) return false
      flushSync(() => setBoxed(true))
      return true
    },
    send: () => void keys.current.send(),
    say: (words) => { if (live.current) live.current.textContent = words },
  })
  const { talk } = speaking
  /**
   * The picked thing has its box open. While somebody talks it does not: what they say stands at the thing, the page
   * stays free for the next one, and the box opens with the first letter that is typed or a press on the number.
   */
  const [boxed, setBoxed] = useState(true)
  const boxedRef = useRef(boxed)
  boxedRef.current = boxed
  /** When the hand went down, on the microphone's clock: what is there is known a moment later. */
  const when = useRef<number | null>(null)
  // Whatever way a thing was picked, what is said from then on is about it.
  useEffect(() => {
    const at = when.current ?? talk.moment()
    when.current = null
    talk.point(sel, at)
  }, [sel, talk])
  // What was picked left by itself: nothing was said about it.
  useEffect(() => { if (sel.length && !boxed && !mine.some((p) => sel.includes(p.id))) setSel([]) }, [sel, boxed, mine])

  // ───────────── the page's life ─────────────

  const key = `${id}|${open.src}|${nonce}`
  useEffect(() => {
    setLoaded(false)
    setSlow(false)
    const t = setTimeout(() => setSlow(true), 7000)
    return () => clearTimeout(t)
  }, [key])

  // Where the pinned elements are now: asked once per frame at most, and only what moved is drawn again.
  const tracking = useRef(0)
  const track = useCallback(() => {
    if (tracking.current) return
    tracking.current = requestAnimationFrame(() => {
      tracking.current = 0
      const list = (usePins.getState().pins[chatId] || NONE).filter((p) => p.shownId === shown.id && p.at?.selector)
      if (!list.length) return
      void engine().where(id, list.map((p) => p.at!.selector)).then((got) => {
        if (!got) return
        const by = new Map(list.map((p, i) => [p.id, got[i]]))
        usePins.getState().setPins(chatId, (pins) => {
          let any = false
          const next = pins.map((p) => {
            if (!by.has(p.id)) return p
            const b = by.get(p.id) ?? null
            if (sameBox(p.box, b)) return p
            any = true
            return { ...p, box: b }
          })
          return any ? next : pins
        })
      })
    })
  }, [chatId, shown.id, id])

  const tryOn = useCallback((p: Pin) => {
    if (!p.at?.selector || p.area) return
    // While its part is being drawn the whole picture is there to draw on.
    const styles = { ...p.tried, ...(p.crop && cropped(p.crop) && cropRef.current !== p.id ? cropStyle(p.crop, p.at.tag) : {}) }
    const has = Object.keys(styles).length > 0 || p.words !== undefined || !!p.swap
    void engine().attempt(id, p.at.selector, has ? { styles, ...(p.words !== undefined ? { words: p.words } : {}), ...(p.swap ? { picture: p.swap.path } : {}) } : null).then(track)
  }, [id, track])

  const ready = useCallback(() => {
    setLoaded(true)
    // A fresh load has forgotten what was tried on it: a draft shows it again, and so does what was asked for and is not here yet.
    for (const p of usePins.getState().pins[chatId] || NONE) if (p.shownId === shown.id && (p.state === 'draft' ? !empty(p) : p.state === 'sent' && p.sentVersion === shown.version)) tryOn(p)
    track()
  }, [chatId, shown.id, shown.version, track, tryOn])

  const scrolled = useRef({ x: 0, y: 0 })
  useEffect(track, [f.w, f.h, track])

  // A newer version comes in calmly.
  const version = useRef(shown.version)
  useEffect(() => {
    if (version.current === shown.version) return
    version.current = shown.version
    if (!reduced()) sheet.current?.animate([{ opacity: 0.55, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
  }, [shown.version])

  // A program has no files of its own that could be kept: a picture of this version as it is shown is all there is to
  // hold against the next one. Taken once things are still, and only while nothing of ours is drawn over it.
  const quiet = shown.kind === 'app' && loaded && !pointing && !mine.length && !other
  useEffect(() => {
    if (!quiet) return
    const t = setTimeout(() => {
      if (useStore.getState().modal || document.hidden) return
      void engine().shot(id).then((path) => { if (path) usePins.getState().addShot(shown.id, shown.version, path) })
    }, 900)
    return () => clearTimeout(t)
  }, [quiet, id, shown.id, shown.version, f.w, f.h, f.scale])

  // ───────────── another version over it ─────────────

  const thenFrame = useRef<HTMLIFrameElement>(null)
  const thenId = other?.open?.id || ''
  const [thenOn, setThenOn] = useState(false)
  useEffect(() => setThenOn(false), [thenId])
  // It stands where the page of now stands, and while they are compared one scrolls with the other. What the app moved
  // itself comes back as a word of the page a moment later: that is not the person scrolling.
  const at = useRef({ now: { x: 0, y: 0 }, then: { x: 0, y: 0 }, held: { now: 0, then: 0 } })
  const follow = useCallback((who: 'now' | 'then') => {
    const s = at.current
    const to = who === 'now' ? 'then' : 'now'
    if (!thenId || Date.now() < s.held[who]) return
    const by = { x: s[who].x - s[to].x, y: s[who].y - s[to].y }
    if (Math.abs(by.x) + Math.abs(by.y) < 1) return
    s.held[to] = Date.now() + 250
    void engine().scroll(to === 'then' ? thenId : id, by)
  }, [thenId, id])
  useEffect(() => {
    if (!thenId) return
    at.current.then = { x: 0, y: 0 }
    at.current.held = { now: 0, then: 0 }
    return onPage(() => thenFrame.current, (n) => {
      at.current.then = n.scroll
      if (n.kind === 'ready') {
        at.current.now = { ...scrolled.current }
        follow('now')
        void frames(2).then(() => setThenOn(true))
      } else if (comparing.current) follow('then')
    })
  }, [thenId, follow])
  const comparing = useRef(compare)
  comparing.current = compare
  useEffect(() => { if (compare) follow('then') }, [compare, follow])

  useEffect(() => onPage(() => frame.current, (n) => {
    scrolled.current = n.scroll
    at.current.now = n.scroll
    if (comparing.current && n.kind === 'moved') follow('now')
    if (n.kind === 'ready') ready()
    else track()
    queueHover()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ready, track, follow])

  // ───────────── the keyboard, and links to elsewhere ─────────────

  // The page has the keyboard only after a press in it, and a link to another website shows its address first.
  const [link, setLink] = useState<{ to: LinkParts; at: { x: number; y: number }; frame: HTMLIFrameElement; n: number } | null>(null)
  const linkRef = useRef(link)
  linkRef.current = link
  const guard = useRef<ReturnType<typeof guardPages> | null>(null)
  useEffect(() => {
    const g = guardPages({
      press: () => setLink(null),
      link: (l) => {
        const to = linkParts(l.url)
        const fit = fRef.current
        // What is being read is never swapped for something else.
        if (!to || linkRef.current) return
        setLink({ to, frame: l.frame, n: ++seq, at: { x: fit.x + Math.max(0, Math.min(fit.w, l.x)) * fit.scale, y: fit.y + Math.max(0, Math.min(fit.h, l.y)) * fit.scale } })
      },
    })
    guard.current = g
    return () => { g.off(); guard.current = null }
  }, [])
  useEffect(() => setLink(null), [key, pointing, thenId, f])

  // ───────────── what is under the mouse ─────────────

  const probe = useRef<{ x: number; y: number; up: number } | null>(null)
  const hover = useRef<{ at: PointedAt | null; x: number; y: number; up: number } | null>(null)
  const flying = useRef(false)
  const again = useRef(false)
  const queued = useRef(0)

  const learn = (at: PointedAt | null): void => {
    if (!at) return
    for (const k of ['color', 'background-color']) if (at.styles[k]) colors.current.push(at.styles[k])
    if (colors.current.length > 400) colors.current.splice(0, 100)
  }
  // The page's own colours, for the bubble: a handful of spots are asked once per load, one per frame.
  const sampled = useRef('')
  useEffect(() => {
    if (!pointing || !loaded || sampled.current === key) return
    sampled.current = key
    let off = false
    void (async () => {
      for (const [fx, fy, up] of [[0.5, 0.5, 40], [0.12, 0.08, 0], [0.5, 0.08, 0], [0.88, 0.08, 0], [0.2, 0.3, 0], [0.5, 0.3, 0], [0.8, 0.3, 0], [0.2, 0.55, 0], [0.5, 0.55, 0], [0.8, 0.55, 0], [0.25, 0.8, 0], [0.75, 0.8, 0], [0.5, 0.92, 1]]) {
        if (off) return
        learn(await engine().point(id, { x: fRef.current.w * fx, y: fRef.current.h * fy, up }))
        await frames(1)
      }
    })()
    return () => { off = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointing, loaded, key, id])

  const drawHover = (at: PointedAt | null, spoken = false): void => {
    const o = outline.current
    const l = label.current
    if (!o || !l) return
    const fit = fRef.current
    const b = at && seen(at.box, fit)
    // The thing the open bubble is about already has its outline and number.
    const same = at?.selector ? (usePins.getState().pins[chatId] || NONE).filter((p) => !p.area && p.at?.selector === at.selector) : NONE
    const held = same.some((p) => selRef.current.includes(p.id))
    if (!at || !b || held) {
      o.style.display = 'none'
      l.style.display = 'none'
      return
    }
    const s = toStage(b, fit)
    o.style.display = 'block'
    o.style.transform = `translate(${s.x}px, ${s.y}px)`
    o.style.width = `${s.w}px`
    o.style.height = `${s.h}px`
    const at2 = labelSpot(b, fit)
    l.style.display = 'block'
    // An element that already has a number keeps it readable: its name moves clear of it.
    l.style.transform = `translate(${at2.x + (same.length ? PIN / 2 + 3 : 0)}px, ${at2.y}px)`
    const name = cap(at.name)
    if (l.textContent !== name) l.textContent = name
    if (spoken && live.current) live.current.textContent = `${name}${at.text ? `: ${at.text.slice(0, 80)}` : ''}`
  }

  const askHover = (spoken = false): void => {
    const q = probe.current
    if (!q) return drawHover(null)
    if (flying.current) { again.current = true; return }
    flying.current = true
    again.current = false
    void engine().point(id, q).then((at) => {
      flying.current = false
      learn(at)
      if (probe.current) {
        hover.current = { at, ...q }
        drawHover(at, spoken)
      }
      // The mouse went on while the page was answering: the newest spot is asked, the ones between are skipped.
      if (again.current) queueHover()
    })
  }
  function queueHover(spoken = false): void {
    if (queued.current) return
    queued.current = requestAnimationFrame(() => { queued.current = 0; askHover(spoken) })
  }
  useEffect(() => () => { cancelAnimationFrame(queued.current); cancelAnimationFrame(tracking.current) }, [])
  useEffect(() => {
    if (!pointing) { probe.current = null; hover.current = null; drawHover(null) }
  }, [pointing])

  const pagePoint = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = catcher.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / fRef.current.scale, y: (e.clientY - r.top) / fRef.current.scale }
  }

  // ───────────── pins ─────────────

  const closeBubble = useCallback((focus = true) => {
    const ids = selRef.current
    if (!ids.length) return
    setSel([])
    const drawn = cropRef.current
    if (drawn) {
      cropRef.current = null
      setCropping(null)
      const p = (usePins.getState().pins[chatId] || NONE).find((x) => x.id === drawn)
      if (p && !empty(p)) tryOn(p)
    }
    const gone = (usePins.getState().pins[chatId] || NONE).filter((p) => ids.includes(p.id) && p.state === 'draft' && empty(p) && !talk.awaits(p.id))
    for (const p of gone) if (p.at?.selector) void engine().attempt(id, p.at.selector, null)
    setPins(chatId, (pins) => renumber(pins.filter((p) => !gone.includes(p))))
    void shoot(ids.filter((x) => !gone.some((g) => g.id === x)))
    if (focus) catcher.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, id, setPins, tryOn, talk])

  /** A picture of each spot, with its outline and number: what the row in the chat shows. */
  async function shoot(ids: string[]): Promise<void> {
    if (!ids.length) return
    await frames(3)
    const el = frame.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const fit = fRef.current
    await Promise.all((usePins.getState().pins[chatId] || NONE).filter((p) => ids.includes(p.id)).map(async (p) => {
      const b = outlineOf(p)
      const v = b && seen(b, fit)
      if (!v) return
      const c = cropOf(v, fit, p.hit && !p.area ? { x: (b.x + b.w * p.hit.x - v.x) / (v.w || 1), y: (b.y + b.h * p.hit.y - v.y) / (v.h || 1) } : undefined)
      const path = await engine().shot(id, { x: r.left + c.x - fit.x, y: r.top + c.y - fit.y, w: c.w, h: c.h })
      if (path) usePins.getState().setPins(chatId, (pins) => pins.map((x) => (x.id === p.id ? { ...x, shot: path } : x)))
    }))
  }

  const addPin = (at: PointedAt, more: boolean, area?: Box, spot?: { x: number; y: number }): void => {
    // The hover outline steps aside: the chosen element gets its own outline and number.
    drawHover(null)
    const pins = usePins.getState().pins[chatId] || NONE
    const same = !area && at.selector ? pins.find((p) => p.shownId === shown.id && p.state === 'draft' && !p.area && p.at?.selector === at.selector) : undefined
    const talks = talk.state.mic !== 'off'
    if (same) {
      // Picked once more: its box, to change what it says.
      setBoxed(!talks || selRef.current.includes(same.id))
      if (!more) closeBubble(false)
      setSel(more ? [...new Set([...selRef.current, same.id])] : [same.id])
      return
    }
    if (pins.filter((p) => p.shownId === shown.id && p.state === 'draft').length >= MARK_LIMITS.marks) return say(`${MARK_LIMITS.marks} changes is the most for one message. Send these first.`)
    const lead0 = more ? pins.find((p) => p.id === selRef.current[0]) : undefined
    const pin: Pin = { id: uid(), n: 0, shownId: shown.id, at, text: lead0?.text || '', ...(lead0?.spoken ? { spoken: true } : {}), tried: lead0 && !area ? { ...lead0.tried } : {}, box: at.box, state: 'draft', ...(spot && at.box.w && at.box.h ? { hit: { x: (spot.x - at.box.x) / at.box.w, y: (spot.y - at.box.y) / at.box.h } } : {}), ...(area ? { area: { x: area.x - at.box.x, y: area.y - at.box.y, w: area.w, h: area.h } } : {}) }
    if (!more) closeBubble(false)
    setPins(chatId, (list) => renumber([...list.filter((p) => !(p.shownId === shown.id && p.state === 'done')), pin]))
    setSel(more ? [...selRef.current, pin.id] : [pin.id])
    if (!more || !talks) setBoxed(!talks)
    if (Object.keys(pin.tried).length) tryOn(pin)
  }

  const place = async (p: { x: number; y: number }, more: boolean, heard = talk.moment()): Promise<void> => {
    const up = probe.current?.up || 0
    const h = hover.current
    const at = h?.at && Math.abs(h.x - p.x) < 1.5 && Math.abs(h.y - p.y) < 1.5 && h.up === up ? h.at : await engine().point(id, { ...p, up })
    if (!at) return
    when.current = heard
    addPin(at, more, undefined, p)
  }

  const change = (patch: { text?: string; tried?: Record<string, string | null>; words?: string; swap?: Pin['swap'] | null; crop?: Box | null }): void => {
    const ids = selRef.current
    setPins(chatId, (pins) => pins.map((p) => {
      if (!ids.includes(p.id)) return p
      const next: Pin = { ...p }
      if (patch.text !== undefined) { next.text = patch.text; delete next.hearing }
      if (patch.tried) {
        next.tried = { ...p.tried }
        for (const [k, v] of Object.entries(patch.tried)) { if (v === null) delete next.tried[k]; else next.tried[k] = v }
      }
      if (patch.words !== undefined && !p.area && p.at) next.words = patch.words === p.at.text ? undefined : patch.words
      if (patch.swap !== undefined) next.swap = patch.swap || undefined
      if (patch.crop !== undefined) next.crop = patch.crop || undefined
      return next
    }))
    // What stood there while it was still being said is the person's now.
    if (patch.text !== undefined) talk.typed(ids)
    if (patch.tried || patch.words !== undefined || patch.swap !== undefined || (patch.crop !== undefined && !cropRef.current)) for (const p of usePins.getState().pins[chatId] || NONE) if (ids.includes(p.id)) tryOn(p)
  }

  /** The part of a picture that stays is drawn on the picture itself. Pressed again, the page shows how that looks. */
  const crop = (p: Pin): void => {
    const on = cropRef.current !== p.id
    cropRef.current = on ? p.id : null
    setCropping(cropRef.current)
    if (on && !p.crop) change({ crop: { x: 10, y: 10, w: 80, h: 80 } })
    const now = (usePins.getState().pins[chatId] || NONE).find((x) => x.id === p.id)
    if (now) tryOn(now)
  }

  const remove = (ids: string[]): void => {
    if (cropRef.current && ids.includes(cropRef.current)) { cropRef.current = null; setCropping(null) }
    for (const p of usePins.getState().pins[chatId] || NONE) if (ids.includes(p.id) && p.at?.selector && !p.area) void engine().attempt(id, p.at.selector, null).then(track)
    setSel((s) => s.filter((x) => !ids.includes(x)))
    setPins(chatId, (pins) => renumber(pins.filter((p) => !ids.includes(p.id))))
    talk.drop(ids)
  }

  const jump = (pinId: string): void => {
    const p = (usePins.getState().pins[chatId] || NONE).find((x) => x.id === pinId)
    const b = p && outlineOf(p)
    if (!b) return
    if (!seen(b, fRef.current) || b.y < 0 || b.y + Math.min(b.h, 80) > fRef.current.h) void engine().scroll(id, { x: 0, y: b.y - fRef.current.h / 3 }).then(track)
  }

  const send = async (): Promise<void> => {
    if (sendingRef.current) return
    sendingRef.current = true
    try { await sendAll() } finally { sendingRef.current = false; setSending(false) }
  }
  const sendAll = async (): Promise<void> => {
    // The last words are still on their way: they go along.
    if (talk.busy()) {
      setSending(true)
      await talk.finish()
      // The person went to another chat meanwhile: nothing is sent there, and the points wait here.
      if (useStore.getState().chatId !== chatId) return
    }
    closeBubble(false)
    const mineNow = (): Pin[] => (usePins.getState().pins[chatId] || NONE).filter((p) => p.shownId === shown.id && p.state === 'draft' && !empty(p))
    if (!mineNow().length) return
    setSending(true)
    await shoot(mineNow().filter((p) => !p.shot).map((p) => p.id))
    const going = mineNow()
    const marks = toMarks(shown, { w: fRef.current.w, h: fRef.current.h }, going)
    const ok = await useStore.getState().send(pointedWords(marks.marks.length), undefined, undefined, { marks, ...(teamBusy ? { steer: true } : {}) })
    if (!ok) return
    const ids = new Set(going.map((p) => p.id))
    setPins(chatId, (pins) => pins.filter((p) => ids.has(p.id) || !(p.shownId === shown.id && p.state === 'draft')).map((p) => (ids.has(p.id) ? { ...p, state: 'sent' as const, sentVersion: shown.version, view: { w: fRef.current.w, h: fRef.current.h } } : p)))
    setPointing(false)
  }

  // A newer version is here: each spot is looked at again, and what is different there is said beside its number. When
  // nothing is and somebody is still at work, the change may be on its way: it goes on waiting.
  const arrived = mine.filter((p) => p.state === 'done' && !p.changed).map((p) => p.id).join()
  const working = useRef(anyBusy)
  working.current = anyBusy
  const shownRef = useRef(shown)
  shownRef.current = shown
  useEffect(() => {
    if (!arrived || !loaded) return
    let off = false
    void (async () => {
      const ids = arrived.split(',')
      const pinsNow = (): Pin[] => (usePins.getState().pins[chatId] || NONE).filter((p) => ids.includes(p.id))
      // From here on the page speaks for itself, without what was tried on it.
      for (const p of pinsNow()) if (p.at?.selector && !p.area) void engine().attempt(id, p.at.selector, null)
      // The page is read again, or only its styles are: both take a moment, and the copies of its files come after that.
      for (const wait of [350, 700, 1_500, 2_500]) {
        await new Promise((r) => setTimeout(r, wait))
        if (off) return
        const list = pinsNow().filter((p) => !p.changed)
        const boxes = list.length ? await engine().where(id, list.map((p) => p.at?.selector || '')) : []
        if (off || !boxes) continue
        const found = new Map<string, string[]>()
        for (const [i, p] of list.entries()) {
          if (!p.at?.selector) { found.set(p.id, []); continue }
          const there = boxes[i] ? await engine().point(id, { x: 0, y: 0, selector: p.at.selector }) : null
          if (boxes[i] && !there) continue
          found.set(p.id, whatChanged(p.at, there, { sameSize: !!p.view && p.view.w === fRef.current.w, picture: newFile(shownRef.current, p) }))
        }
        if (off) return
        const done = [...found].filter(([, c]) => c.length)
        if (done.length) setPins(chatId, (pins) => pins.map((p) => { const c = done.find(([x]) => x === p.id)?.[1]; return c ? { ...p, changed: c, box: p.box } : p }))
      }
      const rest = new Set(pinsNow().filter((p) => !p.changed).map((p) => p.id))
      if (off || !rest.size) return
      const wait = working.current
      setPins(chatId, (pins) => pins.map((p) => (!rest.has(p.id) ? p : wait ? { ...p, state: 'sent' as const, sentVersion: shownRef.current.version } : { ...p, changed: [] })))
    })()
    return () => { off = true }
  }, [arrived, loaded, chatId, id, setPins])
  // What became of it was read: the numbers leave.
  const read = mine.some((p) => p.state === 'done') && mine.every((p) => p.state !== 'done' || !!p.changed)
  useEffect(() => {
    if (!read) return
    const t = setTimeout(() => setPins(chatId, (pins) => pins.filter((p) => !(p.shownId === shown.id && p.state === 'done'))), 9000)
    return () => clearTimeout(t)
  }, [read, chatId, shown.id, setPins])

  // A spot from a sent message: found again, brought into view, and shown for a moment.
  useEffect(() => {
    if (!reveal || !loaded) return
    let off = false
    void (async () => {
      const find = async (): Promise<Box | null> => (reveal.selector ? (await engine().where(id, [reveal.selector]))?.[0] ?? null : null)
      let b = await find()
      if (off) return
      if (!b) { say('That spot is no longer on this page.'); return onRevealed() }
      if (b.y < 0 || b.y + Math.min(b.h, 120) > fRef.current.h) {
        await engine().scroll(id, { x: 0, y: b.y - fRef.current.h / 3 })
        b = (await find()) || b
      }
      if (off) return
      setFlash({ box: reveal.area ? { x: b.x + reveal.area.x, y: b.y + reveal.area.y, w: reveal.area.w, h: reveal.area.h } : b, n: reveal.n })
      onRevealed()
    })()
    return () => { off = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, loaded, id])
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 2600)
    return () => clearTimeout(t)
  }, [flash])

  // ───────────── keys ─────────────

  const keys = useRef({ pointing, covered: !!other, send, closeBubble, place, hasDrafts: drafts.length > 0 })
  keys.current = { pointing, covered: !!other, send, closeBubble, place, hasDrafts: drafts.length > 0 }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const k = keys.current
      const t = e.target as HTMLElement | null
      if (useStore.getState().modal || e.defaultPrevented) return
      const typing = !!t?.closest?.('input, textarea, select, [contenteditable="true"]')
      if (e.key === 'Escape') {
        if (linkRef.current) { e.preventDefault(); setLink(null) } else if (cropRef.current) { e.preventDefault(); const p = (usePins.getState().pins[chatId] || NONE).find((x) => x.id === cropRef.current); if (p) crop(p) } else if (selRef.current.length) { e.preventDefault(); k.closeBubble() } else if (k.pointing && !typing) { e.preventDefault(); setPointing(false) }
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && k.hasDrafts && (!typing || !!t?.closest('[data-rv-bubble]'))) { e.preventDefault(); void k.send(); return }
      if (typing || e.ctrlKey || e.metaKey) return
      if ((e.key === 'p' || e.key === 'P') && !e.altKey && !k.covered) { e.preventDefault(); setPointing(!k.pointing); return }
      if (!k.pointing || t !== catcher.current) return
      const fit = fRef.current
      const p = probe.current || { x: fit.w / 2, y: Math.min(fit.h / 3, 240), up: 0 }
      const b = hover.current?.at?.box
      let nextP: { x: number; y: number; up: number } | null = null
      if (e.key === 'ArrowUp' && !e.altKey) nextP = { ...p, up: Math.min(40, p.up + 1) }
      else if (e.key === 'ArrowDown' && !e.altKey) nextP = { ...p, up: Math.max(0, p.up - 1) }
      else if (e.key === 'ArrowRight') nextP = { x: Math.min(fit.w - 2, b ? b.x + b.w + 6 : p.x + 40), y: b ? b.y + Math.min(b.h / 2, 20) : p.y, up: 0 }
      else if (e.key === 'ArrowLeft') nextP = { x: Math.max(2, b ? b.x - 6 : p.x - 40), y: b ? b.y + Math.min(b.h / 2, 20) : p.y, up: 0 }
      else if (e.key === 'ArrowDown') nextP = { x: b ? b.x + Math.min(b.w / 2, 40) : p.x, y: Math.min(fit.h - 2, b ? b.y + b.h + 6 : p.y + 40), up: 0 }
      else if (e.key === 'ArrowUp') nextP = { x: b ? b.x + Math.min(b.w / 2, 40) : p.x, y: Math.max(2, b ? b.y - 6 : p.y - 40), up: 0 }
      else if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault()
        void engine().scroll(id, { x: 0, y: (e.key === 'PageDown' ? 1 : -1) * fit.h * 0.8 }).then(() => { track(); queueHover(true) })
        return
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        void k.place(p, e.shiftKey)
        return
      }
      if (!nextP) return
      e.preventDefault()
      probe.current = nextP
      queueHover(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, setPointing, track])

  useEffect(() => {
    if (pointing && loaded) catcher.current?.focus({ preventScroll: true })
  }, [pointing, loaded])

  // ───────────── the mouse ─────────────

  const down = useRef<{ x: number; y: number; cx: number; cy: number; shift: boolean; area: boolean; heard: number } | null>(null)
  const wheel = useRef({ x: 0, y: 0, q: 0 })
  const stageBox = (): DOMRect => sheet.current!.parentElement!.getBoundingClientRect()

  const held = mine.filter((p) => sel.includes(p.id))
  const anchor = useMemo(() => {
    const boxes = held.map((p) => outlineOf(p)).filter((b): b is Box => !!b).map((b) => toStage(seen(b, f) || { x: Math.max(0, Math.min(f.w, b.x)), y: Math.max(0, Math.min(f.h, b.y)), w: 0, h: 0 }, f))
    const last = boxes[boxes.length - 1]
    return last || { x: f.x + (f.w * f.scale) / 2, y: f.y + 40, w: 0, h: 0 }
  }, [held, f])
  const swatches = useMemo(() => palette([...held.flatMap((p) => (p.at ? [p.at.styles.color, p.at.styles['background-color']] : [])), ...colors.current].filter(Boolean)), [sel.join()])
  const cut = compare ? cutAt : 1
  const cropPin = cropping ? held.find((p) => p.id === cropping) : undefined
  const asked = mine.filter((p) => p.state !== 'draft')
  const sw = f.w * f.scale
  const sh = f.h * f.scale

  return (
    <>
      <div
        ref={sheet}
        className={cn('rv-sheet absolute overflow-hidden bg-white', f.framed && 'rounded-[10px] shadow-float')}
        style={{ left: f.x, top: f.y, width: sw, height: sh }}
      >
        <iframe
          key={key}
          ref={frame}
          data-preview={id}
          src={open.src}
          title={shown.title}
          sandbox={engine().sandbox}
          referrerPolicy="no-referrer"
          onLoad={ready}
          className="block border-0 bg-white"
          style={{ width: f.w, height: f.h, transform: f.scale === 1 ? undefined : `scale(${f.scale})`, transformOrigin: '0 0' }}
        />
        {!loaded && (
          <div className="absolute inset-0 grid place-items-center bg-surface text-[13px] text-ink-3" role="status">
            {slow ? (
              <div className="flex max-w-[280px] flex-col items-center gap-3 px-4 text-center">
                <span>This is taking longer than a page should. It may still be starting.</span>
                <Button size="sm" onClick={() => frame.current && (frame.current.src = open.src)}><RotateCw className="size-3.5" /> Load again</Button>
              </div>
            ) : <span className="flex items-center gap-2"><Spinner /> Opening {shown.title}</span>}
          </div>
        )}
        {other && (
          <div className="absolute inset-0" data-rv-then={other.key} style={{ clipPath: `inset(0 ${(1 - cut) * 100}% 0 0)` }}>
            {other.open ? (
              <iframe
                key={other.open.src}
                ref={thenFrame}
                data-preview={other.open.id}
                src={other.open.src}
                title={`${shown.title}, ${other.name}`}
                sandbox={engine().sandbox}
                referrerPolicy="no-referrer"
                onLoad={() => setThenOn(true)}
                className={cn('block border-0 bg-white', !thenOn && 'invisible')}
                style={{ width: f.w, height: f.h, transform: f.scale === 1 ? undefined : `scale(${f.scale})`, transformOrigin: '0 0' }}
              />
            ) : !other.opens && (
              <div className="absolute inset-0 overflow-hidden bg-surface-2">
                {other.picture && !other.none ? <img src={api.fileUrl(other.picture)} alt={other.name} draggable={false} className="block w-full" /> : <p className="grid h-full place-items-center px-6 text-center text-[13px] text-ink-3">{other.none ? 'This page was not there yet.' : 'How this looked then was not kept.'}</p>}
              </div>
            )}
          </div>
        )}
        {other && compare && <Sides at={cut} before={other.name} />}
      </div>

      <div className="pointer-events-none absolute inset-0 z-10" data-rv-overlay>
        {compare && other && <Divider at={cutAt} onMove={setCutAt} style={{ left: f.x, top: f.y, width: sw, height: sh }} />}

        {pointing && loaded && !other && (
          <div
            ref={catcher}
            tabIndex={0}
            role="application"
            aria-label="Pointing at the page. Move the mouse, or use the arrow keys: left and right go to the next thing, up to what it sits in, down back into it. Enter marks it. Alt and V: say what should change instead of typing it."
            data-rv-catch
            className="pointer-events-auto absolute cursor-crosshair touch-none outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--rv-mark)]"
            style={{ left: f.x, top: f.y, width: sw, height: sh, borderRadius: f.framed ? 10 : 0 }}
            onPointerEnter={(e) => { if (!document.activeElement?.closest('[data-rv-bubble]')) e.currentTarget.focus({ preventScroll: true }) }}
            onPointerMove={(e) => {
              const p = pagePoint(e)
              const d = down.current
              if (d) {
                if (d.area || dragged({ x: d.cx, y: d.cy }, { x: e.clientX, y: e.clientY })) {
                  d.area = true
                  const r = stageBox()
                  setDrag(boxOf({ x: d.cx - r.left, y: d.cy - r.top }, { x: e.clientX - r.left, y: e.clientY - r.top }))
                  probe.current = null
                  drawHover(null)
                }
                return
              }
              probe.current = { ...p, up: 0 }
              queueHover()
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer that is already gone */ }
              const p = pagePoint(e)
              down.current = { ...p, cx: e.clientX, cy: e.clientY, shift: e.shiftKey, area: false, heard: talk.moment() }
            }}
            onPointerUp={(e) => {
              const d = down.current
              down.current = null
              if (!d) return
              if (!d.area) return void place({ x: d.x, y: d.y }, d.shift, d.heard)
              setDrag(null)
              const end = pagePoint(e)
              const fit = fRef.current
              const area = boxOf({ x: Math.max(0, Math.min(fit.w, d.x)), y: Math.max(0, Math.min(fit.h, d.y)) }, { x: Math.max(0, Math.min(fit.w, end.x)), y: Math.max(0, Math.min(fit.h, end.y)) })
              if (area.w < 8 || area.h < 8) return
              void engine().point(id, { x: area.x + area.w / 2, y: area.y + area.h / 2, up: 0 }).then((at) => { if (at) { when.current = d.heard; addPin(at, false, area) } })
            }}
            onPointerCancel={() => { down.current = null; setDrag(null) }}
            onPointerLeave={() => { if (down.current) return; probe.current = null; drawHover(null) }}
            onWheel={(e) => {
              const w = wheel.current
              const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? fRef.current.h : 1
              w.x += (e.deltaX * unit) / fRef.current.scale
              w.y += (e.deltaY * unit) / fRef.current.scale
              if (w.q) return
              w.q = requestAnimationFrame(() => {
                const by = { x: w.x, y: w.y }
                w.x = 0; w.y = 0; w.q = 0
                void engine().scroll(id, by).then(() => { track(); queueHover() })
              })
            }}
          />
        )}

        <div ref={outline} className="rv-outline" style={{ display: 'none' }} />
        <div ref={label} className="rv-label" style={{ display: 'none' }} />
        {drag && <div className="rv-outline" data-kind="area" style={{ transform: `translate(${drag.x}px, ${drag.y}px)`, width: drag.w, height: drag.h }} />}

        {!other && mine.map((p) => {
          const b = outlineOf(p)
          const v = b && seen(b, f)
          if (!v || p.id === cropping || !(sel.includes(p.id) || p.area || p.state !== 'draft')) return null
          const s = toStage(v, f)
          return <div key={`o${p.id}`} className="rv-outline" data-kind={p.state !== 'draft' ? p.state : p.area ? 'area' : 'held'} data-same={p.changed && !p.changed.length ? '' : undefined} style={{ transform: `translate(${s.x}px, ${s.y}px)`, width: s.w, height: s.h }} />
        })}
        {flash && seen(flash.box, f) && (() => {
          const s = toStage(seen(flash.box, f)!, f)
          return <div className="rv-outline" data-kind="flash" style={{ transform: `translate(${s.x}px, ${s.y}px)`, width: s.w, height: s.h }}><span className="rv-pin" style={{ pointerEvents: 'none' }}>{flash.n}</span></div>
        })()}

        {!other && mine.map((p) => {
          const b = areaNow(p) || p.box
          if (!b) return null
          const at = pinSpot(b, f)
          // Out of view: it waits in the count at that edge, below. While its picture is cropped the corner is for the hand.
          if (at.off || p.id === cropping) return null
          const title = p.state === 'draft' ? `Change ${p.n}. Edit` : `Change ${p.n}, ${p.state === 'sent' ? 'asked for: ' : ''}${noteOf(p)}`
          // What was asked for stands beside its number until it is here, and then what is different.
          if (p.state !== 'draft') {
            const words = asked.length <= 6 && f.x + sw - at.x > 90
            return (
              <div key={p.id} className="rv-note" data-state={p.state} data-same={p.changed && !p.changed.length ? '' : undefined} data-rv-pin={p.n} title={noteOf(p)} aria-label={title} role="note" style={{ transform: `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`, maxWidth: Math.min(280, f.x + sw - at.x + 6) }}>
                <span className="rv-pin" data-state={p.state}>{p.state === 'done' && p.changed ? (p.changed.length ? <Check className="size-3" strokeWidth={3.5} /> : <Equal className="size-3" strokeWidth={3} />) : p.n}</span>
                {words && <span className="rv-note-words">{noteOf(p)}</span>}
              </div>
            )
          }
          const mineNow = sel.includes(p.id) && !boxed
          const words = mineNow || ((p.spoken || p.due) && !sel.includes(p.id))
          const number = (
            <button
              key={p.id}
              className="rv-pin"
              data-state={p.state}
              data-rv-pin={p.n}
              aria-label={said(p) ? `Change ${p.n}: ${said(p)}. Edit` : title}
              style={words ? undefined : { transform: `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                if (!sel.includes(p.id)) { closeBubble(false); setSel([p.id]) }
                setBoxed(true)
                if (!pointing) setPointing(true)
              }}
            >
              {p.n}
            </button>
          )
          return words ? <SaidNote key={p.id} pin={p} now={mineNow} box={toStage(seen(b, f) || { ...b, w: 0, h: 0 }, f)} page={{ x: f.x, y: f.y, w: sw, h: sh }} is={speaking}>{number}</SaidNote> : number
        })}
        {!other && gathered(mine.flatMap((p) => { const box = areaNow(p) || p.box; return box ? [{ p, box }] : [] }), f).map((g) => {
          const at = pinSpot(g.near.box, f)
          const where = g.off === 'above' ? 'above' : g.off === 'below' ? 'below' : `to the ${g.off}`
          return (
            <button
              key={g.off}
              className="rv-pin"
              data-state={g.count === 1 ? g.near.p.state : 'draft'}
              data-off={g.off}
              aria-label={g.count === 1 ? `Change ${g.near.p.n} is ${where}. Go to it` : `${g.count} changes are ${where}. Go to the nearest`}
              style={{ transform: `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => jump(g.near.p.id)}
            >
              {g.off === 'above' && <ArrowUp className="size-2.5" strokeWidth={3} />}
              {g.off === 'below' && <ArrowDown className="size-2.5" strokeWidth={3} />}
              {g.count === 1 ? g.near.p.n : `${g.count} ${g.off === 'above' || g.off === 'below' ? g.off : 'more'}`}
            </button>
          )
        })}

        {cropPin?.crop && cropPin.box && (
          <CropBox box={toStage(cropPin.box, f)} within={{ x: f.x, y: f.y, w: sw, h: sh }} value={cropPin.crop} onChange={(c) => change({ crop: c })} onDone={() => crop(cropPin)} />
        )}

        {held.length > 0 && boxed && !other && (
          <Bubble
            key={held[0].id}
            chatId={chatId}
            file={shown.kind === 'page' ? shown.path : undefined}
            pins={held}
            cropping={!!cropPin}
            onCrop={() => held[0] && crop(held[0])}
            anchor={anchor}
            stage={stage}
            keepBottom={8}
            colors={swatches}
            speaking={speaking}
            onChange={change}
            onKeep={() => closeBubble()}
            onSend={() => void send()}
            onRemove={() => { remove(sel); catcher.current?.focus({ preventScroll: true }) }}
            onClose={() => closeBubble()}
          />
        )}

        {link && <LinkCard key={link.n} to={link.to} at={link.at} stage={stage} keepBottom={8} onClose={() => { setLink(null); if (link.frame.isConnected) guard.current?.lend(link.frame) }} />}

        {dock > 0 && (
          <Tray
            pins={mine}
            height={dock}
            style={{ top: stage.h, height: dock }}
            width={stage.w}
            most={stage.h}
            tiny={tiny}
            lead={lead}
            busy={teamBusy}
            sending={sending}
            speaking={speaking}
            pointing={pointing}
            active={sel}
            onJump={jump}
            onEdit={(pid) => { closeBubble(false); jump(pid); setSel([pid]); setBoxed(true); if (!pointing) setPointing(true) }}
            onRemove={(pid) => remove([pid])}
            onSend={() => void send()}
            onStop={() => setPointing(false)}
            onClear={() => setPins(chatId, (pins) => pins.filter((p) => !(p.shownId === shown.id && p.state !== 'draft')))}
          />
        )}
        <div ref={live} aria-live="polite" className="sr-only" />
      </div>
    </>
  )
}

/** The picture file itself is another one now, by the copies kept of both versions. */
function newFile(shown: Shown, p: Pin): boolean {
  const src = /\bsrc\s*=\s*"([^"?#]*)/.exec(p.at?.html || '')?.[1]?.split('/').pop()
  if (!src) return false
  const of = (v: number | undefined): string | undefined => shown.versions?.find((x) => x.v === v)?.files?.find((x) => x.p.split('/').pop() === src)?.h
  const was = of(p.sentVersion)
  const now = of(shown.version)
  return !!was && !!now && was !== now
}

/** The stage's own size, read without a pass of the view per pixel: one update per frame while it is dragged. */
export function useArea(): [React.RefObject<HTMLDivElement | null>, Area] {
  const ref = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<Area>({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let q = 0
    const read = (): void => {
      q = 0
      const w = el.clientWidth
      const h = el.clientHeight
      setArea((was) => (was.w === w && was.h === h ? was : { w, h }))
    }
    read()
    const ro = new ResizeObserver(() => { if (!q) q = requestAnimationFrame(read) })
    ro.observe(el)
    return () => { ro.disconnect(); cancelAnimationFrame(q) }
  }, [])
  return [ref, area]
}
