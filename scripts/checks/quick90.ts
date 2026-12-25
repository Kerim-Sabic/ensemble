// The quick ask bar (9.0): what it is told, what it may look at, and how its window opens, closes and goes away.
// Electron is stood in for; nothing is put on screen and the real clipboard and screen are never read.
import { QuickBar, type QuickDeps } from '../../src/main/quick'
import { addRecent, barHeight, clipInline, clipName, concerns, endingOf, giveBack, IDLE_MS, placement, progressLine, quickWay, readRecent, readUnsent, RESUME_MS, screenAllowed, startsAnew, walk, withClip, writeUnsent, type Ending, type Unsent } from '../../src/shared/quick'
import type { Chat, HubEvent, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Fn = (...a: unknown[]) => unknown

function stand() {
  const windows: FakeWindow[] = []
  const handlers = new Map<string, Fn>()
  const read = { clipboard: 0, screen: 0 }
  class FakeWindow {
    on_: Record<string, Fn[]> = {}
    sent: [string, unknown][] = []
    shown = false
    destroyed = false
    focused = false
    bounds = { x: 0, y: 0, width: 0, height: 0 }
    webContents = {
      send: (c: string, v: unknown) => this.sent.push([c, v]),
      on: () => undefined,
      setWindowOpenHandler: () => undefined,
      getURL: () => 'file:///quick.html',
      focus: () => undefined,
      getOSProcessId: () => 1,
      mainFrame: {},
      isDestroyed: () => this.destroyed,
    }
    constructor() { windows.push(this) }
    on(e: string, f: Fn) { (this.on_[e] ||= []).push(f) }
    fire(e: string, ...a: unknown[]) { for (const f of this.on_[e] || []) f(...a) }
    show() { this.shown = true }
    hide() { this.shown = false }
    focus() { this.focused = true }
    isFocused() { return this.focused }
    isDestroyed() { return this.destroyed }
    destroy() { this.destroyed = true; this.fire('closed') }
    setBounds(b: typeof this.bounds) { this.bounds = b }
    getBounds() { return this.bounds }
    setAlwaysOnTop() {}
    setOpacity() {}
    setBackgroundColor() {}
  }
  const display = { id: 1, scaleFactor: 1.5, size: { width: 1280, height: 720 }, workArea: { x: 0, y: 0, width: 1280, height: 680 } }
  const electron = {
    app: { getAppMetrics: () => [] },
    BrowserWindow: FakeWindow,
    clipboard: { read: async () => { read.clipboard++; return [] }, readText: async () => 'copied words' },
    desktopCapturer: { getSources: async () => { read.screen++; return [] } },
    ipcMain: { handle: (c: string, f: Fn) => void handlers.set(c, f) },
    nativeImage: { createFromBitmap: () => ({ toPNG: () => Buffer.from([1, 2, 3]) }) },
    nativeTheme: { shouldUseDarkColors: false },
    screen: { getCursorScreenPoint: () => ({ x: 1, y: 1 }), getDisplayNearestPoint: () => display, getPrimaryDisplay: () => display },
    shell: { openExternal: async () => undefined },
  }
  const chats = new Map<string, Chat>()
  const told: string[] = []
  const saved: string[] = []
  const state = { busy: false, ended: 'done' as Ending }
  const bodies: string[] = []
  const deps: QuickDeps = {
    electron: electron as unknown as QuickDeps['electron'],
    guard: () => undefined,
    preload: 'preload', icon: 'icon', load: () => undefined, hidden: false, testing: true,
    chat: (id) => chats.get(id),
    busy: () => state.busy,
    ended: async () => state.ended,
    saveImage: (_b, mime) => { saved.push(mime); return { path: 'x.png', name: 'x.png', kind: 'image' } },
    // As the app does it: whatever is said about a chat comes by the bar first.
    notify: (title, body, target) => { if (!bar.told(target.chatId)) { told.push(title); bodies.push(body) } },
    showMain: (id) => void told.push(`main:${id}`),
    log: () => undefined,
  }
  const bar: QuickBar = new QuickBar(deps)
  bar.register((e) => (e as unknown as { sender: string }).sender === 'main')
  const call = (channel: string, ...args: unknown[]): unknown => {
    const w = windows.at(-1)!
    return handlers.get(channel)!({ sender: w.webContents, senderFrame: w.webContents.mainFrame }, ...args)
  }
  return { bar, windows, handlers, call, read, chats, told, bodies, saved, state, deps }
}

const tick = (ms = 20): Promise<unknown> => new Promise((r) => setTimeout(r, ms))

export default async function checks(c: Ctx): Promise<void> {
  // ---- what the bar is told ----
  const item = (chatId: string): HubEvent => ({ type: 'item', chatId, accountId: 'a', item: { id: 'i' } } as unknown as HubEvent)
  c.same('quick: its chat, never another, and nothing of a chat before it has one', [concerns(item('one'), 'one'), concerns(item('two'), 'one'), concerns(item('one'), null)], [true, false, false])
  c.same('quick: what is about the whole app comes always', [concerns({ type: 'theme', dark: true }, null), concerns({ type: 'accounts', accounts: [] }, 'one')], [true, true])
  c.same('quick: never what moves the main window', [concerns({ type: 'summon' }, 'one'), concerns({ type: 'focus-chat', chatId: 'one' }, 'one')], [false, false])
  c.same('quick: a task and an agent by their chat', [concerns({ type: 'task', task: { chatId: 'one' } } as unknown as HubEvent, 'one'), concerns({ type: 'agent', state: { chatId: 'two' } } as unknown as HubEvent, 'one')], [true, false])

  // ---- what may be looked at, and what is offered ----
  c.same('quick: no picture of the screen for an offline chat or offline words', [screenAllowed(null, 'what is this'), screenAllowed({ videoOffline: true }, 'what is this'), screenAllowed(null, 'keep it offline, no internet')], [true, false, false])
  c.same('quick: what was copied is named, never quoted, and only a short piece goes into the box', [clipName('my secret words here'), clipName('one'), clipInline('a line'), clipInline('x'.repeat(300)), clipInline('a\nb\nc\nd\ne')], ['What you copied, 4 words', 'What you copied, 1 word', true, false, false])
  c.same('quick: a question goes the quick way, a piece of work, files or a command the usual one', [quickWay('What is the capital of Norway?', 0), quickWay('Build a checkout page with tests and deploy it', 0), quickWay('What is this?', 1), quickWay('/goal ship it', 0), quickWay('', 0)], ['quick', undefined, undefined, undefined, undefined])
  c.same('quick: copied words go along only when asked, fenced past their own fences', [withClip('why', ''), withClip('why', 'x ``` y').includes('````text')], ['why', true])
  c.same('quick: upper third, inside the screen, never past about 60%', [placement({ x: 100, y: 0, width: 600, height: 1000 }, 100), barHeight(5000, 1000)], [{ x: 112, y: 180, width: 576, height: 100 }, 620])
  let list = readRecent('not json')
  for (let i = 0; i < 7; i++) list = addRecent(list, { chatId: `c${i}`, question: `q${i}`, at: i })
  list = addRecent(list, { chatId: 'c4', question: 'a follow-up', at: 9 })
  c.same('quick: five recent, the newest first, a chat once under its first question', [list.length, list[0].chatId, list[0].question, new Set(list.map((r) => r.chatId)).size], [5, 'c4', 'q4', 5])
  c.same('quick: walking stops at both ends', [walk(-1, 1, 2), walk(1, 1, 2), walk(0, -1, 2), walk(-1, -1, 2)], [0, 1, -1, -1])
  c.same('quick: the progress line', [progressLine([], [], true), progressLine([{ status: 'completed' }, { status: 'pending' }], [], true), progressLine([], [{ status: 'done' }, { status: 'cancelled' }], false)], ['', 'Working on it: 1 of 2 steps', 'Done: 1 of 1 step'])

  // ---- what was written and not sent ----
  const file = { path: 'C:\\demo\\list.csv', name: 'list.csv', kind: 'file' } as Unsent['files'][number]
  const shot = { path: 'C:\\demo\\screen.png', name: 'screen.png', kind: 'image' } as Unsent['files'][number]
  const away = (ms: number, unsent: boolean, chatId: string | null = 'one', atWork = false): boolean => startsAnew({ away: ms, chatId, atWork, unsent })
  c.same('quick: unsent words keep their chat however long the bar was away; an empty box starts anew after two minutes',
    [away(RESUME_MS - 1, true), away(RESUME_MS + 1, true), away(IDLE_MS * 60, true), away(-1, true), away(RESUME_MS - 1, false), away(RESUME_MS + 1, false), away(RESUME_MS + 1, false, 'one', true), away(5, false, null)],
    [false, false, false, false, false, true, false, true])
  const kept: Unsent = { chatId: 'one', cwd: null, lead: null, text: 'and what about Ålesund?\n', clip: 'a longer copied text', files: [file, shot], screens: [shot.path] }
  c.same('quick: what is not sent comes back whole, with its chat', readUnsent(writeUnsent(kept)), kept)
  c.same('quick: a file or a copied text alone is worth keeping, an empty box is not', [!!writeUnsent({ ...kept, text: '', clip: '' }), !!writeUnsent({ ...kept, text: ' ', files: [] }), writeUnsent({ ...kept, text: ' \n', clip: '', files: [] })], [true, true, null])
  c.same('quick: a damaged record is no record', [readUnsent(null), readUnsent('{"text":'), readUnsent('[]'), readUnsent('{"text":5,"files":[{}]}')], [null, null, null, null])
  c.same('quick: a message that did not go comes back in front of what was typed since, nothing twice',
    [giveBack({ text: 'x', clip: '', files: [file] }, { text: 'Where is it?', clip: 'copied', files: [file, shot] }), giveBack({ text: '', clip: '', files: [] }, { text: 'Where is it? ', clip: '', files: [] })],
    [{ text: 'Where is it?\nx', clip: 'copied', files: [file, shot] }, { text: 'Where is it? ', clip: '', files: [] }])
  const turn = (status: string): Item => ({ id: status, kind: 'turn', ts: 1, status, durationMs: 1 }) as Item
  const words = { id: 'w', kind: 'assistant', ts: 1, text: 'Done!' } as Item
  c.same('quick: how it ended is the last closing row, not the words before it', [endingOf([turn('done'), words, turn('error')]), endingOf([turn('error'), turn('interrupted'), words]), endingOf([words, turn('done')]), endingOf([words]), endingOf(null)], ['error', 'stopped', 'done', 'unknown', 'unknown'])

  // ---- the window ----
  const s = stand()
  c.same('quick: no window until it is asked for', s.windows.length, 0)
  s.bar.toggle()
  await tick()
  const w = s.windows[0]
  c.same('quick: not shown before its page is ready', w.shown, false)
  s.call('quick-ready')
  c.same('quick: then shown, and nothing of what was copied comes with it', [w.shown, w.sent.map((x) => x[0]), Object.keys(w.sent[0][1] as object).sort()], [true, ['quick-show'], ['away', 'max', 'seq']])
  const clip = await (s.call('quick-clip') as Promise<string>)
  c.same('quick: what was copied is given only when asked, and a test run never reads the real clipboard', [clip.length > 0, s.read.clipboard], [true, 0])
  s.bar.toggle()
  c.same('quick: the same keys close it', [w.shown, s.bar.open], [false, false])
  s.bar.show()
  s.bar.show()
  await tick()
  c.same('quick: opened twice, one window and one opening told', [s.windows.length, w.sent.filter((x) => x[0] === 'quick-show').length], [1, 2])

  // While an answer arrives, a click elsewhere leaves it; otherwise it goes.
  s.call('quick-watch', 'one', true)
  w.fire('blur')
  c.same('quick: a click elsewhere while answering keeps it', [s.bar.open, w.sent.at(-1)![0]], [true, 'quick-blur'])
  s.call('quick-watch', 'one', false)
  w.fire('blur')
  c.same('quick: with nothing on its way it hides', s.bar.open, false)

  w.sent = []
  s.bar.event(item('one'))
  c.same('quick: put away, it is told nothing', w.sent.length, 0)
  s.bar.show()
  await tick()
  w.sent = []
  s.bar.event(item('one'))
  s.bar.event(item('two'))
  c.same('quick: open, it gets its own chat only', w.sent.length, 1)

  // Closed while the answer arrives: the events stop, nothing breaks.
  s.call('quick-watch', 'one', true)
  s.call('quick-hide')
  w.sent = []
  s.bar.event(item('one'))
  c.same('quick: closed while an answer arrives', [s.bar.open, w.sent.length], [false, 0])

  // The screen: only the bar asks, only after a click, never offline.
  s.bar.show()
  await tick()
  s.chats.set('one', { id: 'one', title: 'Northwind' } as Chat)
  const got = await (s.call('quick-screen', 'what is this') as Promise<unknown>)
  c.same('quick: a picture when asked, a made-up one in a test', [!!got, s.saved, s.read.screen], [true, ['image/png'], 0])
  s.chats.get('one')!.videoOffline = true
  c.same('quick: never in a chat set to work offline', [await (s.call('quick-screen', 'look') as Promise<unknown>), s.saved.length], [null, 1])
  let refused = ''
  try { s.handlers.get('quick-screen')!({ sender: 'someone', senderFrame: null }, '') } catch (e) { refused = (e as Error).message }
  c.same('quick: nobody else can ask for it', refused, 'Only the quick ask bar can do that.')

  // Tell me when it is done.
  s.state.busy = true
  s.call('quick-watch', 'one', true)
  s.call('quick-tell', 'one')
  c.same('quick: asking to be told closes the bar', s.bar.open, false)
  await tick(2700)
  c.same('quick: nothing said while still at work', s.told, [])
  s.state.busy = false
  s.bar.event({ type: 'agent', state: { chatId: 'one', phase: 'idle' } } as unknown as HubEvent)
  await tick(2700)
  c.same('quick: told once when done', [s.told, s.bodies], [['Northwind'], ['Done. Click to see it.']])
  const idle = { type: 'agent', state: { chatId: 'one', phase: 'idle' } } as unknown as HubEvent
  const again = async (): Promise<void> => {
    s.told.length = s.bodies.length = 0
    s.state.busy = true
    s.bar.show()
    await tick()
    s.call('quick-tell', 'one')
  }
  await again()
  s.state.busy = false
  c.same('quick: when the app says the end itself the bar stays quiet', s.bar.told('one'), false)
  s.bar.event(idle)
  await tick(2700)
  c.same('quick: and does not say it twice', s.told, [])

  // The app asks for an OK in between; the end is still told, and as what it was.
  await again()
  s.bar.told('one')
  s.state.busy = false
  s.state.ended = 'error'
  s.bar.event(idle)
  await tick(2700)
  c.same('quick: an OK asked for in between is not the end, and a problem is not "Done"', s.bodies, ['Stopped with a problem. Click to see what happened.'])
  await again()
  s.state.busy = false
  s.state.ended = 'stopped'
  s.bar.event({ type: 'chat', chat: { id: 'one' } } as unknown as HubEvent)
  await tick(2700)
  c.same('quick: stopped is said as stopped, also when only the chat changed', s.bodies, ['Stopped before it was done. Click to see how far it came.'])

  // A chat deleted while the bar shows it.
  s.bar.show()
  await tick()
  s.call('quick-watch', 'one', false)
  w.sent = []
  s.bar.event({ type: 'chat-removed', chatId: 'one' })
  c.same('quick: a deleted chat is said to the page', w.sent.map((x) => x[0]), ['hub'])
  s.chats.delete('one')
  s.told.length = 0
  s.call('quick-tell', 'one')
  c.same('quick: a chat that is gone is not waited for', s.bar.open, true)

  // Quitting.
  s.bar.dispose()
  c.same('quick: quitting takes the window with it', [w.destroyed, s.bar.window, s.bar.open], [true, null, false])
  s.bar.event(item('one'))
  s.bar.toggle()
  await tick()
  c.same('quick: opened again after that, a new window', s.windows.length, 2)
  s.bar.dispose()
}
