import type { Ctx } from './ctx'
import type { Settings } from '../../src/shared/types'
import { Hands } from '../../src/main/hands/hands'
import type { BrowserHooks, BrowserSurface } from '../../src/main/hands/types'

// The agents' browsers close when they are not used: how an unused browser is told from one that is wanted.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same, pause } = c

  const made: { surface: BrowserSurface; hooks: BrowserHooks; closes: number; levels: number[] }[] = []
  const factory = {
    create(hooks: BrowserHooks): BrowserSurface {
      const rec = { hooks, closes: 0, levels: [] as number[], surface: null as unknown as BrowserSurface }
      rec.surface = {
        width: 1280,
        height: 800,
        navigate: async () => undefined,
        history: async () => true,
        state: () => ({ url: 'https://example.com/', title: 'Example', loading: false, canGoBack: false, canGoForward: false }),
        watch: (level: 0 | 1 | 2) => void rec.levels.push(level),
        close: () => {
          if (rec.closes++ === 0) hooks.closed()
        },
      } as unknown as BrowserSurface
      made.push(rec)
      return rec.surface as never
    },
  }
  const emitted: string[] = []
  const host = {
    dataDir: '.',
    settings: () => ({ browser: true, computer: 'off' }) as unknown as Settings,
    updateSettings: () => undefined,
    emit: (ev: { type: string }) => void emitted.push(ev.type),
    frame: () => undefined,
    stop: () => undefined,
  }
  const IDLE = 120
  const hands = new Hands(host, { browser: factory }, IDLE)
  const key = (chat: string): string => `${chat}:acc:browser`
  const closed = (i: number): boolean => made[i].closes > 0

  // 1. A browser nobody uses and nobody watches closes once the idle time has passed.
  await hands.open('chatA', 'acc')
  check('a browser is opened for a chat and a teammate', made.length === 1 && !closed(0))
  await pause(IDLE + 150)
  check('an unused browser nobody watches is closed after the idle time', closed(0))
  check('and its screen is dropped, so the window shows nothing of it', emitted.includes('screen-closed'))

  // 2. A viewer keeps it open while it is watched; once the viewer leaves, it closes.
  await hands.open('chatB', 'acc')
  hands.watch(key('chatB'), true)
  await pause(IDLE * 2 + 150)
  check('a browser someone is watching stays open', !closed(1))
  hands.watch(key('chatB'), false)
  await pause(IDLE + 150)
  check('and closes once the viewer has gone and the idle time has passed', closed(1))

  // 3. The page that watched was reloaded or died: its viewer could never leave, and must not hold the browser.
  await hands.open('chatC', 'acc')
  hands.watch(key('chatC'), true)
  hands.watch(key('chatC'), true, true)
  await pause(IDLE + 150)
  check('before the page is gone, a watched browser is still open', !closed(2))
  hands.viewersGone()
  check('a page that is gone takes its viewers off the browser, which drops to the lowest level', made[2].levels.at(-1) === 0)
  await pause(IDLE * 2 + 150)
  check('and a browser that nobody is left watching is then closed (it was held open for good before)', closed(2))

  // 4. A viewer that comes back after the reload counts itself in again, and holds it as before.
  await hands.open('chatD', 'acc')
  hands.watch(key('chatD'), true)
  hands.viewersGone()
  hands.watch(key('chatD'), true)
  await pause(IDLE * 2 + 150)
  check('a viewer that mounted again after the reload keeps the browser open', !closed(3))
  hands.watch(key('chatD'), false)
  await pause(IDLE + 150)
  check('and when it leaves, the count is right: the browser closes', closed(3))

  // 5. Clearing viewers where there are none changes nothing.
  const before = made.length
  hands.viewersGone()
  same('clearing viewers with none to clear opens and closes nothing', made.length, before)

  hands.dispose()
  check('quitting closes every browser still open', made.every((m) => m.closes > 0))
}
