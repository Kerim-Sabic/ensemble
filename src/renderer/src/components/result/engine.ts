// The window's side of the engine that runs pages beside the chat (src/main/preview, shapes in src/shared/preview.ts).
// Everything the result view asks of it goes through here, so the view itself never knows whether the page is the
// real thing or the stand-in used for pictures of the demo (fake.ts).
import { create } from 'zustand'
import type { BackResult, Box, DevRun, OpenPreview, PageMarks, PointedAt, ResultState } from '@shared/preview'
import { PREVIEW_SANDBOX, cleanBox } from '@shared/preview'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import type { FakeSetup } from './fake'
import type { Pin } from './logic'

export interface Engine {
  /** The chat's result as it is and as it changes. */
  watch(chatId: string, cb: (r: ResultState) => void): () => void
  /** `v`: an older version of it. */
  open(chatId: string, shownId: string, v?: number): Promise<OpenPreview | { error: string }>
  /** Puts an older version's files back. Without `go` it only says what that would write. */
  back(chatId: string, shownId: string, v: number, go: boolean): Promise<BackResult>
  close(id: string): void
  online(id: string, on: boolean): Promise<OpenPreview>
  /** The element at a spot, or `up` parents above it. With `selector`: that one, wherever it is. */
  point(id: string, at: { x: number; y: number; up?: number; selector?: string }): Promise<PointedAt | null>
  /** Where these elements are now. Null when the engine cannot say. */
  where(id: string, selectors: string[]): Promise<(Box | null)[] | null>
  scroll(id: string, by: { x: number; y: number }): Promise<void>
  attempt(id: string, selector: string, change: { styles?: Record<string, string>; words?: string; picture?: string } | null): Promise<void>
  shot(id: string, box?: Box): Promise<string | null>
  devStart(chatId: string, script: string): Promise<DevRun>
  devStop(chatId: string): Promise<void>
  /** What the frame is allowed. */
  sandbox: string
}

type Where = (id: string, selectors: string[]) => Promise<(Box | null)[]>

const real: Engine = {
  // The store holds each chat's result and keeps it fresh; there is no second copy here.
  watch: (chatId, cb) => {
    const now = useStore.getState().results[chatId]
    if (now) cb(now)
    // A chat that was just made was never opened, so the store has no result for it yet: it is put there once.
    else void api.result(chatId).then((r) => useStore.setState((s) => (s.results[chatId] ? {} : { results: { ...s.results, [chatId]: r } })), () => cb({ chatId, shown: [], scripts: [] }))
    return useStore.subscribe((s, was) => { const r = s.results[chatId]; if (r && r !== was.results[chatId]) cb(r) })
  },
  open: (chatId, shownId, v) => api.previewOpen(chatId, shownId, v),
  back: (chatId, shownId, v, go) => api.previewBack(chatId, shownId, v, go).catch(() => ({ ok: false, why: 'failed' as const, files: [] })),
  close: (id) => void api.previewClose(id).catch(() => undefined),
  online: (id, on) => api.previewOnline(id, on),
  point: (id, at) => api.previewPoint(id, at).catch(() => null),
  where: async (id, selectors) => {
    const ask = (api as unknown as { previewWhere?: Where }).previewWhere
    if (!ask) return null
    try {
      const got = await ask(id, selectors)
      return Array.isArray(got) ? selectors.map((_, i) => (got[i] ? cleanBox(got[i]) : null)) : null
    } catch {
      return null
    }
  },
  scroll: (id, by) => api.previewScroll(id, by).catch(() => undefined),
  attempt: (id, selector, change) => api.previewTry(id, selector, change).catch(() => undefined),
  shot: (id, box) => api.previewShot(id, box).catch(() => null),
  devStart: (chatId, script) => api.devStart(chatId, script),
  devStop: (chatId) => api.devStop(chatId),
  sandbox: PREVIEW_SANDBOX,
}

/** The stand-in is no part of what the app loads: it is fetched when a demo's picture script asks for it, and what is asked of it waits so long. */
function standIn(setup: FakeSetup): Engine {
  const it = import('./fake').then((m) => m.fakeEngine(setup))
  const late = <K extends keyof Engine>(k: K): Engine[K] => ((...a: unknown[]) => it.then((e) => (e[k] as (...x: unknown[]) => unknown)(...a))) as unknown as Engine[K]
  return {
    watch: (chatId, cb) => {
      let off: (() => void) | null = null
      let gone = false
      void it.then((e) => { if (!gone) off = e.watch(chatId, cb) })
      return () => { gone = true; off?.() }
    },
    open: late('open'), back: late('back'), close: late('close'), online: late('online'), point: late('point'), where: late('where'), scroll: late('scroll'),
    attempt: late('attempt'), shot: late('shot'), devStart: late('devStart'), devStop: late('devStop'), sandbox: 'allow-scripts',
  }
}

let chosen: Engine | null = null
/** The engine in use. A demo's picture script may put a stand-in page in its place before the view first opens. */
export function engine(): Engine {
  if (chosen) return chosen
  const setup = (window as unknown as { __resultFake?: FakeSetup }).__resultFake
  chosen = setup && useStore.getState().env.demo ? standIn(setup) : real
  return chosen
}

export interface PageNote { kind: 'moved' | 'ready'; scroll: { x: number; y: number }; page: { w: number; h: number } }

/**
 * What the page in a frame says about itself: that it has loaded, and that something in it moved. Only words from
 * this very frame are heard, and they are a reason to ask again, never a fact to act on.
 */
export function onPage(frame: () => HTMLIFrameElement | null, cb: (n: PageNote) => void): () => void {
  const hear = (e: MessageEvent): void => {
    const f = frame()
    const d = e.data as { ensemblePreview?: unknown; kind?: unknown; scroll?: unknown; page?: unknown } | null
    if (!f || e.source !== f.contentWindow || !d || d.ensemblePreview !== 1 || (d.kind !== 'moved' && d.kind !== 'ready')) return
    const s = cleanBox(d.scroll)
    const p = cleanBox(d.page)
    cb({ kind: d.kind, scroll: { x: s.x, y: s.y }, page: { w: p.w, h: p.h } })
  }
  window.addEventListener('message', hear)
  return () => window.removeEventListener('message', hear)
}

// ───────────── what is pinned, per chat ─────────────
// Kept outside the view so that leaving it and coming back loses nothing. Never written to disk: a pin is a thought
// in progress until it is sent, and then the message has it.

/** A picture of one version of a program as it was shown. Pages and pictures have their kept files instead. */
export interface Was { version: number; path: string }

interface PinState {
  pins: Record<string, Pin[]>
  /** A spot from a sent message that the person wants to see again. */
  spot: { chatId: string; marks: PageMarks; n: number; at: number } | null
  /** The thing on show the person asked for from elsewhere (the card under an answer). */
  want: { chatId: string; shownId: string; point?: boolean; /** An older version of it. */ v?: number } | null
  /** A picture of each version of a program as it was shown, newest last, for holding it against now. Per thing on show. */
  shots: Record<string, Was[]>
  setPins(chatId: string, change: (pins: Pin[]) => Pin[]): void
  addShot(shownId: string, version: number, path: string): void
  clearSpot(): void
}

export const usePins = create<PinState>((set) => ({
  pins: {},
  spot: null,
  want: null,
  shots: {},
  setPins: (chatId, change) =>
    set((s) => {
      const was = s.pins[chatId] || NONE
      const next = change(was)
      return next === was ? s : { pins: { ...s.pins, [chatId]: next } }
    }),
  addShot: (shownId, version, path) =>
    set((s) => ({ shots: { ...s.shots, [shownId]: [...(s.shots[shownId] || []).filter((x) => x.version !== version), { version, path }].sort((x, y) => x.version - y.version).slice(-6) } })),
  clearSpot: () => set({ spot: null }),
}))

export const NONE: Pin[] = []

/** From the card under an answer: the view shows this thing as soon as it is open. `point`: and pointing is on once its page is there. */
export const showThing = (chatId: string, shownId: string, opts: { point?: boolean; v?: number } = {}): void => usePins.setState({ want: { chatId, shownId, point: opts.point, v: opts.v } })

/** From the row of a sent message: opens the result and shows the spot it was about. */
export function showSpot(chatId: string, marks: PageMarks, n: number): void {
  usePins.setState({ spot: { chatId, marks, n, at: Date.now() } })
  const s = useStore.getState()
  if (s.chatId === chatId) s.setView('result')
}
