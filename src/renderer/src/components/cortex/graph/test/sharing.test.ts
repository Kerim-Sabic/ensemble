import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'

// That a chat is shared now reaches an open day at once: the name is out of what is drawn before the news has been
// handed on, not with the store's next frame. React itself draws here, into a page that is only as real as it needs.
type Chat = { id: string; shared?: boolean; everShared?: boolean }
const page = vi.hoisted(() => {
  const node = (nodeType: number, nodeName: string): Record<string, unknown> => ({ nodeType, nodeName, tagName: nodeName, namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '', childNodes: [], firstChild: null, addEventListener: () => {}, removeEventListener: () => {} })
  const document = Object.assign(node(9, '#document'), { activeElement: null, body: null, defaultView: null as unknown })
  const container = Object.assign(node(1, 'DIV'), { ownerDocument: document })
  const window = { document, addEventListener: () => {}, removeEventListener: () => {}, HTMLIFrameElement: class {}, event: undefined }
  document.defaultView = window
  Object.assign(globalThis, { window, document })
  return { container, tell: [] as ((ev: unknown) => void)[], chats: [] as Chat[] }
})
vi.mock('@/lib/util', () => ({ api: { onEvent: (f: (ev: unknown) => void) => (page.tell.push(f), () => page.tell.splice(page.tell.indexOf(f), 1)) } }))
vi.mock('@/store', async () => {
  const { useSyncExternalStore } = await import('react')
  const get = () => ({ chats: page.chats })
  // The app's store takes news in with the next frame. Here that frame never comes, so only what goes at once is seen.
  return { useStore: Object.assign((pick: (s: ReturnType<typeof get>) => unknown) => useSyncExternalStore(() => () => {}, () => pick(get())), { getState: get }) }
})
vi.mock('../graphApi', () => ({ G: {} }))

let root: { render(x: unknown): void; unmount(): void }
const drawn: string[] = []
beforeEach(async () => {
  page.chats = [{ id: 'pricing', everShared: false }, { id: 'open', shared: true, everShared: true }]
  drawn.length = page.tell.length = 0
  const [{ createRoot }, { flushSync }, { useSharing }] = await Promise.all([import('react-dom/client'), import('react-dom'), import('../time/useTime')])
  root = createRoot(page.container as unknown as Element)
  flushSync(() => root.render(createElement(() => (drawn.push(useSharing()), null))))
  await vi.waitFor(() => expect(page.tell.length).toBe(1))
})
afterEach(() => root.unmount())
const news = (chat: Chat): string => (page.tell[0]({ type: 'chat', chat }), drawn.at(-1)!)

it('a chat that is shared now is known in the same moment, before any other frame', () => {
  const before = drawn.at(-1)
  expect(news({ id: 'pricing', shared: true, everShared: true })).not.toBe(before)
})
it('a chat that was shared once counts too, and one nobody kept that of', () => {
  const before = drawn.at(-1)
  const once = news({ id: 'pricing', everShared: true })
  expect(once).not.toBe(before)
  expect(news({ id: 'pricing' })).not.toBe(once)
})
it('other news about a chat draws nothing again', () => {
  const times = drawn.length
  news({ id: 'pricing', everShared: false })
  news({ id: 'open', shared: true, everShared: true })
  page.tell[0]({ type: 'update', state: 'current' })
  expect(drawn.length).toBe(times)
})
