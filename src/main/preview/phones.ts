// The one result that is open for a phone in the same network, as the window sees it. What opens it (phone.ts) and what
// reads Windows' rules (firewall.ts) are loaded when somebody first presses "On my phone".
import type { PhoneBefore, PhoneEnd, PhoneState, PhoneWall } from '@shared/phone'
import type { Shown } from '@shared/preview'
import { nearby, wayOut } from '../near'
import type { PhoneDoor } from './phone'
import { typeOf } from './site'

/** Shown as words, not as a file. */
export const TEXT = /\.(md|markdown|csv|tsv|txt)$/i

export interface PhonesHost {
  shown(chatId: string, shownId: string): { shown: Shown; bound: string | null; online: boolean } | null
  used(shownId: string): Iterable<string>
  tell(phone: PhoneState | null, ended?: { shownId: string; why: PhoneEnd }): void
}

/** The kinds a phone's browser shows by itself. */
const fits = (s: Shown): boolean => s.kind === 'page' || (!!s.full && (TEXT.test(s.full) || (s.kind !== 'table' && !!typeOf(s.full))))

/** The one that is on, for the window. */
export class Phones {
  private door: PhoneDoor | null = null
  private is: { chatId: string; shownId: string; title: string; network: string } | null = null
  private telling: NodeJS.Timeout | undefined
  private turn = 0

  constructor(private host: PhonesHost) {}

  now(): PhoneState | null {
    const d = this.door
    return d && this.is ? { ...this.is, url: d.url, since: d.since, visits: d.visits, seen: d.seen, looking: d.looking } : null
  }

  /** What there is to say before anything is opened. Nothing listens for this. */
  async before(chatId: string, shownId: string): Promise<PhoneBefore> {
    const it = this.host.shown(chatId, shownId)
    if (!it) return { can: false, why: 'gone' }
    if (it.shown.kind === 'app' || !it.shown.full) return { can: false, why: 'program' }
    if (!fits(it.shown)) return { can: false, why: 'kind' }
    const all = await networks()
    if (!all.length) return { can: false, why: 'no-network' }
    const w = said() || (await (await import('./firewall')).wall(all[0].name))
    return { can: true, networks: all, wall: w.wall, open: w.open, windows: process.platform === 'win32' }
  }

  async on(chatId: string, shownId: string, address?: string): Promise<PhoneState | { error: string }> {
    const turn = ++this.turn
    const it = this.host.shown(chatId, shownId)
    const net = (await networks()).find((n) => !address || n.address === address)
    if (!it?.shown.full || !fits(it.shown)) return { error: 'This cannot be opened on a phone.' }
    if (!net) return { error: 'This computer is not in that network any more.' }
    const { shown, bound, online } = it
    if (shown.kind === 'page' && !bound) return { error: 'The page is not there any more. It may have been moved or deleted.' }
    const over = (why: PhoneEnd): void => {
      if (this.door !== door || !door) return
      this.door = null
      this.is = null
      clearTimeout(this.telling)
      this.telling = undefined
      this.host.tell(null, { shownId, why })
    }
    let door: PhoneDoor | null = null
    try {
      const { PhoneDoor } = await import('./phone')
      door = await PhoneDoor.open(net.address, { kind: shown.kind, title: shown.title, full: shown.full!, bound: bound || '', online, used: () => this.host.used(shownId) }, () => this.soon(), over)
    } catch {
      return { error: 'This computer did not let it open. Try again in a moment.' }
    }
    if (!door) return { error: 'It is not there any more. It may have been moved or deleted.' }
    // Stopped, or another one asked for, while this one was being opened.
    if (turn !== this.turn || !this.host.shown(chatId, shownId)) { door.end('other'); return { error: 'It was stopped before it was open.' } }
    this.door?.end('other')
    this.door = door
    this.is = { chatId, shownId, title: shown.title, network: net.name }
    const now = this.now()!
    this.host.tell(now)
    return now
  }

  off(why: PhoneEnd = 'stop'): void {
    this.turn++
    this.door?.end(why)
  }

  /** The person allowed the web for this page, or took that back. */
  online(shownId: string, on: boolean): void {
    if (this.is?.shownId === shownId) this.door?.online(on)
  }

  /** The chat is gone, or the result is no longer on its list. */
  check(chatId: string): void {
    if (this.is?.chatId === chatId && !this.host.shown(chatId, this.is.shownId)) this.off('gone')
  }

  private soon(): void {
    this.telling ??= setTimeout(() => {
      this.telling = undefined
      const now = this.now()
      if (now) this.host.tell(now)
    }, 250)
  }
}

/** For pictures of what the panel says on another computer: "asks", "blocked public". */
function said(): { wall: PhoneWall; open: boolean } | null {
  const [is, net] = (process.env.ENSEMBLE_PHONE_WALL || '').split(' ')
  return is === 'asks' || is === 'blocked' || is === 'open' || is === 'unknown' ? { wall: is, open: net === 'public' } : null
}

/** Where a phone could reach this computer. The checks and the demo stay at an address of their own. */
async function networks(): Promise<{ address: string; name: string; far: boolean }[]> {
  const fixed = process.env.ENSEMBLE_PHONE_BIND
  if (fixed) return [{ address: fixed, name: 'Wi-Fi', far: false }]
  return nearby(await wayOut()).filter((n) => !n.inside).map(({ address, name, far }) => ({ address, name, far }))
}
