// What a chat made, running beside the conversation: the engine's side (shapes in src/shared/preview.ts).
// The window's calls, tied to the hub's list (results.ts) and to the frame (frame.ts).
import { protocol } from 'electron'
import type { Results } from './results'
import { firstBytes, serveSite, SITE_PRIVILEGES, SITE_SCHEME } from './site'
import { PreviewFrames, type FrameHost } from './frame'

export { SITE_PRIVILEGES, SITE_SCHEME }

/** The calls only the window's own page may make: never a frame inside it. */
export const PREVIEW_CALLS = new Set(['result', 'previewOpen', 'previewBack', 'previewClose', 'previewOnline', 'previewPoint', 'previewWhere', 'previewScroll', 'previewTry', 'previewShot', 'devStart', 'devStop', 'phoneNow', 'phoneBefore', 'phoneOn', 'phoneOff'])

let frames: PreviewFrames | null = null

/** Serves the pages and guards their frames. Call once, when the app is ready and the hub is there. */
export function startPreviews(results: () => Results | undefined, host: FrameHost): PreviewFrames {
  frames = new PreviewFrames(results, host)
  protocol.handle(SITE_SCHEME, async (req) => {
    const id = new URL(req.url).hostname
    const open = results()?.open.get(id)
    if (!open?.site) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Content-Security-Policy': "default-src 'none'" } })
    return serveSite(open.site, { url: req.url, method: req.method, range: req.headers.get('range'), body: (most) => firstBytes(req, most), onAsked: () => results()?.asked(id), onServed: (f) => (open.used ??= new Set()).add(f) })
  })
  return frames
}

/** The window's calls. */
export function previewHandlers(results: () => Results): Record<string, (...args: never[]) => unknown> {
  const frame = (): PreviewFrames => {
    if (!frames) throw new Error('Not ready yet.')
    return frames
  }
  return {
    result: (chatId: string) => results().state(String(chatId)),
    previewOpen: (chatId: string, shownId: string, v?: number) => results().openPreview(String(chatId), String(shownId), typeof v === 'number' ? v : undefined),
    previewBack: (chatId: string, shownId: string, v: number, go: boolean) => results().bringBack(String(chatId), String(shownId), Number(v), go === true),
    previewClose: (id: string) => results().closePreview(String(id)),
    previewOnline: (id: string, on: boolean) => results().online(String(id), on === true),
    previewPoint: (id: string, at: { x: number; y: number; up?: number; selector?: string }) => frame().point(String(id), at),
    previewWhere: (id: string, selectors: string[]) => frame().where(String(id), selectors),
    previewScroll: (id: string, by: { x: number; y: number }) => frame().scroll(String(id), by),
    previewTry: (id: string, selector: string, change: { styles?: Record<string, string>; words?: string; picture?: string } | null) => frame().attempt(String(id), String(selector), change),
    previewShot: (id: string, box?: { x: number; y: number; w: number; h: number }) => frame().shot(String(id), box),
    devStart: (chatId: string, script: string) => results().devStart(String(chatId), String(script)),
    devStop: (chatId: string) => results().dev.stop(String(chatId)),
    phoneNow: () => results().phones.now(),
    phoneBefore: (chatId: string, shownId: string) => results().phones.before(String(chatId), String(shownId)),
    phoneOn: (chatId: string, shownId: string, address?: string) => results().phones.on(String(chatId), String(shownId), address ? String(address) : undefined),
    phoneOff: () => results().phones.off(),
  }
}
