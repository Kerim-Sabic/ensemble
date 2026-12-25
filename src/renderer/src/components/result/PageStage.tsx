// A page or a running program in the stage, and pointing at it. The page lives in a frame of its own; the outline,
// the pins and the bubble are drawn here, above it, and never inside it. What is under the mouse is asked of the
// page once per frame at most, and drawn without a new pass of the whole view.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, RotateCw } from 'lucide-react'
import { MARK_LIMITS, type Box, type OpenPreview, type PointedAt, type Shown } from '@shared/preview'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Spinner } from '../ui'
import { Bubble } from './Bubble'
import { Tray } from './Tray'
import { Divider, Sides } from './Views'
import { NONE, engine, onPage, usePins } from './engine'
import {
  PIN, areaNow, boxOf, cap, cropOf, gathered, dragged, empty, fit, labelSpot, outlineOf, palette, pinSpot, renumber, sameBox, sayMarks, seen, toMarks, toStage,
  type Area, type Pin, type SizeKey,
} from './logic'

export interface Reveal { n: number; selector: string; area?: Box }

let seq = 0
const uid = (): string => `p${Date.now().toString(36)}${(++seq).toString(36)}`
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const frames = (n: number): Promise<void> => new Promise((r) => { const go = (k: number): void => { if (k <= 0) r(); else requestAnimationFrame(() => go(k - 1)) }; go(n) })

export function PageStage({
  chatId, shown, open, size, stage, pointing, setPointing, compare, peek, nonce, lead, teamBusy, reveal, onRevealed, say,
}: {
  chatId: string
  shown: Shown
  open: OpenPreview
  size: SizeKey
  stage: Area
  pointing: boolean
  setPointing(on: boolean): void
  /** The divider between before and now is out. */
  compare: boolean
  /** The key for "before" is held down. */
  peek: boolean
  /** Goes up when the person asks for a fresh load. */
  nonce: number
  lead: string
  teamBusy: boolean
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
  const [flash, setFlash] = useState<{ box: Box; n: number } | null>(null)
  const [cutAt, setCutAt] = useState(0.5)
  const before = usePins((s) => (s.shots[shown.id] || []).filter((x) => x.version < shown.version && x.path).pop())
  const colors = useRef<string[]>([])
  const selRef = useRef(sel)
  selRef.current = sel
  const drafts = mine.filter((p) => p.state === 'draft')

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
    const has = Object.keys(p.tried).length > 0 || p.words !== undefined
    void engine().attempt(id, p.at.selector, has ? { styles: p.tried, ...(p.words !== undefined ? { words: p.words } : {}) } : null).then(track)
  }, [id, track])

  const ready = useCallback(() => {
    setLoaded(true)
    // A fresh load has forgotten what was tried on it.
    for (const p of usePins.getState().pins[chatId] || NONE) if (p.shownId === shown.id && p.state !== 'done' && (Object.keys(p.tried).length || p.words !== undefined)) tryOn(p)
    track()
  }, [chatId, shown.id, track, tryOn])

  const scrolled = useRef({ x: 0, y: 0 })
  useEffect(() => onPage(() => frame.current, (n) => {
    scrolled.current = n.scroll
    if (n.kind === 'ready') ready()
    else track()
    queueHover()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ready, track])

  useEffect(track, [f.w, f.h, track])

  // A newer version comes in calmly.
  const version = useRef(shown.version)
  useEffect(() => {
    if (version.current === shown.version) return
    version.current = shown.version
    if (!reduced()) sheet.current?.animate([{ opacity: 0.55, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
  }, [shown.version])

  // A picture of this version as it is shown, for "Before and now": taken once things are still, and only while
  // nothing of ours is drawn over the page.
  const quiet = loaded && !pointing && !mine.length && !compare && !peek
  useEffect(() => {
    if (!quiet) return
    const t = setTimeout(() => {
      if (useStore.getState().modal || document.hidden) return
      const scroll = { ...scrolled.current }
      void engine().shot(id).then((path) => { if (path) usePins.getState().addShot(shown.id, shown.version, { path, scroll }) })
    }, 900)
    return () => clearTimeout(t)
  }, [quiet, id, shown.id, shown.version, f.w, f.h, f.scale])

  // Before and now show the same part of the page: it goes to where the earlier picture was taken, and back after.
  const showing = !!before && (compare || peek)
  const back = useRef<{ x: number; y: number } | null>(null)
  const wasAt = before?.scroll
  useEffect(() => {
    if (!loaded) return
    const cur = scrolled.current
    if (showing && wasAt) {
      if (Math.abs(cur.x - wasAt.x) + Math.abs(cur.y - wasAt.y) < 1) return
      back.current = back.current || { ...cur }
      void engine().scroll(id, { x: wasAt.x - cur.x, y: wasAt.y - cur.y })
    } else if (!showing && back.current) {
      const to = back.current
      back.current = null
      void engine().scroll(id, { x: to.x - cur.x, y: to.y - cur.y })
    }
  }, [showing, wasAt?.x, wasAt?.y, loaded, id])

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
    const gone = (usePins.getState().pins[chatId] || NONE).filter((p) => ids.includes(p.id) && p.state === 'draft' && empty(p))
    for (const p of gone) if (p.at?.selector) void engine().attempt(id, p.at.selector, null)
    setPins(chatId, (pins) => renumber(pins.filter((p) => !gone.includes(p))))
    void shoot(ids.filter((x) => !gone.some((g) => g.id === x)))
    if (focus) catcher.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, id, setPins])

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
    if (same) {
      if (!more) closeBubble(false)
      setSel(more ? [...new Set([...selRef.current, same.id])] : [same.id])
      return
    }
    if (pins.filter((p) => p.shownId === shown.id && p.state === 'draft').length >= MARK_LIMITS.marks) return say(`${MARK_LIMITS.marks} changes is the most for one message. Send these first.`)
    const lead0 = more ? pins.find((p) => p.id === selRef.current[0]) : undefined
    const pin: Pin = { id: uid(), n: 0, shownId: shown.id, at, text: lead0?.text || '', tried: lead0 && !area ? { ...lead0.tried } : {}, box: at.box, state: 'draft', ...(spot && at.box.w && at.box.h ? { hit: { x: (spot.x - at.box.x) / at.box.w, y: (spot.y - at.box.y) / at.box.h } } : {}), ...(area ? { area: { x: area.x - at.box.x, y: area.y - at.box.y, w: area.w, h: area.h } } : {}) }
    if (!more) closeBubble(false)
    setPins(chatId, (list) => renumber([...list.filter((p) => !(p.shownId === shown.id && p.state === 'done')), pin]))
    setSel(more ? [...selRef.current, pin.id] : [pin.id])
    if (Object.keys(pin.tried).length) tryOn(pin)
  }

  const place = async (p: { x: number; y: number }, more: boolean): Promise<void> => {
    const up = probe.current?.up || 0
    const h = hover.current
    const at = h?.at && Math.abs(h.x - p.x) < 1.5 && Math.abs(h.y - p.y) < 1.5 && h.up === up ? h.at : await engine().point(id, { ...p, up })
    if (at) addPin(at, more, undefined, p)
  }

  const change = (patch: { text?: string; tried?: Record<string, string | null>; words?: string }): void => {
    const ids = selRef.current
    setPins(chatId, (pins) => pins.map((p) => {
      if (!ids.includes(p.id)) return p
      const next: Pin = { ...p }
      if (patch.text !== undefined) next.text = patch.text
      if (patch.tried) {
        next.tried = { ...p.tried }
        for (const [k, v] of Object.entries(patch.tried)) { if (v === null) delete next.tried[k]; else next.tried[k] = v }
      }
      if (patch.words !== undefined && !p.area && p.at) next.words = patch.words === p.at.text ? undefined : patch.words
      return next
    }))
    if (patch.tried || patch.words !== undefined) for (const p of usePins.getState().pins[chatId] || NONE) if (ids.includes(p.id)) tryOn(p)
  }

  const remove = (ids: string[]): void => {
    for (const p of usePins.getState().pins[chatId] || NONE) if (ids.includes(p.id) && p.at?.selector && !p.area) void engine().attempt(id, p.at.selector, null).then(track)
    setSel((s) => s.filter((x) => !ids.includes(x)))
    setPins(chatId, (pins) => renumber(pins.filter((p) => !ids.includes(p.id))))
  }

  const jump = (pinId: string): void => {
    const p = (usePins.getState().pins[chatId] || NONE).find((x) => x.id === pinId)
    const b = p && outlineOf(p)
    if (!b) return
    if (!seen(b, fRef.current) || b.y < 0 || b.y + Math.min(b.h, 80) > fRef.current.h) void engine().scroll(id, { x: 0, y: b.y - fRef.current.h / 3 }).then(track)
  }

  const send = async (): Promise<void> => {
    if (sending) return
    closeBubble(false)
    const mineNow = (): Pin[] => (usePins.getState().pins[chatId] || NONE).filter((p) => p.shownId === shown.id && p.state === 'draft' && !empty(p))
    if (!mineNow().length) return
    setSending(true)
    await shoot(mineNow().filter((p) => !p.shot).map((p) => p.id))
    const going = mineNow()
    const marks = toMarks(shown, { w: fRef.current.w, h: fRef.current.h }, going)
    const ok = await useStore.getState().send(sayMarks(marks), undefined, undefined, { marks, ...(teamBusy ? { steer: true } : {}) })
    setSending(false)
    if (!ok) return
    const ids = new Set(going.map((p) => p.id))
    setPins(chatId, (pins) => pins.filter((p) => ids.has(p.id) || !(p.shownId === shown.id && p.state === 'draft')).map((p) => (ids.has(p.id) ? { ...p, state: 'sent' as const, sentVersion: shown.version } : p)))
    setPointing(false)
  }

  // Ticked-off pins leave after a moment.
  const anyDone = mine.some((p) => p.state === 'done')
  useEffect(() => {
    if (!anyDone) return
    const t = setTimeout(() => setPins(chatId, (pins) => pins.filter((p) => !(p.shownId === shown.id && p.state === 'done'))), 9000)
    return () => clearTimeout(t)
  }, [anyDone, chatId, shown.id, setPins])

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

  const keys = useRef({ pointing, compare, send, closeBubble, place, hasDrafts: drafts.length > 0 })
  keys.current = { pointing, compare, send, closeBubble, place, hasDrafts: drafts.length > 0 }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const k = keys.current
      const t = e.target as HTMLElement | null
      if (useStore.getState().modal || e.defaultPrevented) return
      const typing = !!t?.closest?.('input, textarea, select, [contenteditable="true"]')
      if (e.key === 'Escape') {
        if (selRef.current.length) { e.preventDefault(); k.closeBubble() } else if (k.pointing && !typing) { e.preventDefault(); setPointing(false) }
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && k.hasDrafts && (!typing || !!t?.closest('[data-rv-bubble]'))) { e.preventDefault(); void k.send(); return }
      if (typing || e.ctrlKey || e.metaKey) return
      if ((e.key === 'p' || e.key === 'P') && !e.altKey && !k.compare) { e.preventDefault(); setPointing(!k.pointing); return }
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

  const down = useRef<{ x: number; y: number; cx: number; cy: number; shift: boolean; area: boolean } | null>(null)
  const wheel = useRef({ x: 0, y: 0, q: 0 })
  const stageBox = (): DOMRect => sheet.current!.parentElement!.getBoundingClientRect()

  const held = mine.filter((p) => sel.includes(p.id))
  const anchor = useMemo(() => {
    const boxes = held.map((p) => outlineOf(p)).filter((b): b is Box => !!b).map((b) => toStage(seen(b, f) || { x: Math.max(0, Math.min(f.w, b.x)), y: Math.max(0, Math.min(f.h, b.y)), w: 0, h: 0 }, f))
    const last = boxes[boxes.length - 1]
    return last || { x: f.x + (f.w * f.scale) / 2, y: f.y + 40, w: 0, h: 0 }
  }, [held, f])
  const swatches = useMemo(() => palette([...held.flatMap((p) => (p.at ? [p.at.styles.color, p.at.styles['background-color']] : [])), ...colors.current].filter(Boolean)), [sel.join()])
  const showBefore = !!before && (compare || peek)
  const cut = peek ? 1 : cutAt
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
        {showBefore && (
          <div className="absolute inset-0" data-rv-compare>
            <img src={api.fileUrl(before.path!)} alt={`Version ${before.version}`} draggable={false} className="absolute inset-0 size-full object-cover object-left-top" style={{ clipPath: `inset(0 ${(1 - cut) * 100}% 0 0)` }} />
            <Sides at={cut} before={before.version} now={shown.version} />
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-0 z-10" data-rv-overlay>
        {compare && before && !peek && <Divider at={cutAt} onMove={setCutAt} style={{ left: f.x, top: f.y, width: sw, height: sh }} />}

        {pointing && loaded && !compare && (
          <div
            ref={catcher}
            tabIndex={0}
            role="application"
            aria-label="Pointing at the page. Move the mouse, or use the arrow keys: left and right go to the next thing, up to what it sits in, down back into it. Enter marks it."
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
              down.current = { ...p, cx: e.clientX, cy: e.clientY, shift: e.shiftKey, area: false }
            }}
            onPointerUp={(e) => {
              const d = down.current
              down.current = null
              if (!d) return
              if (!d.area) return void place({ x: d.x, y: d.y }, d.shift)
              setDrag(null)
              const end = pagePoint(e)
              const fit = fRef.current
              const area = boxOf({ x: Math.max(0, Math.min(fit.w, d.x)), y: Math.max(0, Math.min(fit.h, d.y)) }, { x: Math.max(0, Math.min(fit.w, end.x)), y: Math.max(0, Math.min(fit.h, end.y)) })
              if (area.w < 8 || area.h < 8) return
              void engine().point(id, { x: area.x + area.w / 2, y: area.y + area.h / 2, up: 0 }).then((at) => { if (at) addPin(at, false, area) })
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

        {mine.map((p) => {
          const b = outlineOf(p)
          const v = b && seen(b, f)
          if (!v || !(sel.includes(p.id) || p.area)) return null
          const s = toStage(v, f)
          return <div key={`o${p.id}`} className="rv-outline" data-kind={p.area ? 'area' : 'held'} style={{ transform: `translate(${s.x}px, ${s.y}px)`, width: s.w, height: s.h }} />
        })}
        {flash && seen(flash.box, f) && (() => {
          const s = toStage(seen(flash.box, f)!, f)
          return <div className="rv-outline" data-kind="flash" style={{ transform: `translate(${s.x}px, ${s.y}px)`, width: s.w, height: s.h }}><span className="rv-pin" style={{ pointerEvents: 'none' }}>{flash.n}</span></div>
        })()}

        {!compare && !peek && mine.map((p) => {
          const b = areaNow(p) || p.box
          if (!b) return null
          const at = pinSpot(b, f)
          // Out of view: it waits in the count at that edge, below.
          if (at.off) return null
          const title = p.state === 'done' ? `Change ${p.n}: done` : p.state === 'sent' ? `Change ${p.n}: sent` : `Change ${p.n}`
          return (
            <button
              key={p.id}
              className="rv-pin"
              data-state={p.state}
              data-rv-pin={p.n}
              aria-label={`${title}. Edit`}
              style={{ transform: `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                if (p.state !== 'draft') return
                if (!sel.includes(p.id)) { closeBubble(false); setSel([p.id]) }
                if (!pointing) setPointing(true)
              }}
            >
              {p.state === 'done' ? <Check className="size-3" strokeWidth={3.5} /> : p.n}
            </button>
          )
        })}
        {!compare && !peek && gathered(mine.flatMap((p) => { const box = areaNow(p) || p.box; return box ? [{ p, box }] : [] }), f).map((g) => {
          const at = pinSpot(g.near.box, f)
          const where = g.off === 'above' ? 'above' : g.off === 'below' ? 'below' : `to the ${g.off}`
          // The count for what is below sits above the tray, never under it.
          const y = g.off === 'below' ? Math.max(f.y + PIN, at.y - 54) : at.y
          return (
            <button
              key={g.off}
              className="rv-pin"
              data-state={g.count === 1 ? g.near.p.state : 'draft'}
              data-off={g.off}
              aria-label={g.count === 1 ? `Change ${g.near.p.n} is ${where}. Go to it` : `${g.count} changes are ${where}. Go to the nearest`}
              style={{ transform: `translate(${Math.round(at.x)}px, ${Math.round(y)}px)` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => jump(g.near.p.id)}
            >
              {g.off === 'above' && <ArrowUp className="size-2.5" strokeWidth={3} />}
              {g.off === 'below' && <ArrowDown className="size-2.5" strokeWidth={3} />}
              {g.count === 1 ? g.near.p.n : `${g.count} ${g.off === 'above' || g.off === 'below' ? g.off : 'more'}`}
            </button>
          )
        })}

        {held.length > 0 && !compare && (
          <Bubble
            pins={held}
            anchor={anchor}
            stage={stage}
            keepBottom={mine.length ? 64 : 8}
            colors={swatches}
            onChange={change}
            onKeep={() => closeBubble()}
            onSend={() => void send()}
            onRemove={() => { remove(sel); catcher.current?.focus({ preventScroll: true }) }}
            onClose={() => closeBubble()}
          />
        )}

        <Tray
          pins={mine}
          width={stage.w}
          lead={lead}
          busy={teamBusy}
          sending={sending}
          active={sel}
          onJump={jump}
          onEdit={(pid) => { closeBubble(false); jump(pid); setSel([pid]); if (!pointing) setPointing(true) }}
          onRemove={(pid) => remove([pid])}
          onSend={() => void send()}
          onClear={() => setPins(chatId, (pins) => pins.filter((p) => !(p.shownId === shown.id && p.state !== 'draft')))}
        />
        <div ref={live} aria-live="polite" className="sr-only" />
      </div>
    </>
  )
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
