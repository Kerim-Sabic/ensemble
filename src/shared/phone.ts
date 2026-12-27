// "On my phone": a result opened for a phone in the same network, straight from this computer.

/** Why it is not on any more, when it was not the person who stopped it. */
export type PhoneEnd = 'stop' | 'idle' | 'long' | 'guessed' | 'network' | 'gone' | 'other' | 'app'

/** The one result that is on a phone now. There is never more than one. */
export interface PhoneState {
  chatId: string
  shownId: string
  title: string
  /** For the square to photograph. It holds the secret: whoever has it, in this network, can open the result. */
  url: string
  /** The network card it is reached by, as the computer's own settings call it. */
  network: string
  since: number
  /** How often it was opened, and when it was last looked at. */
  visits: number
  seen: number
  /** Phones that have it open this moment. */
  looking: number
}

/** What the computer's own firewall will make of it. Only ever read, never changed. */
export type PhoneWall =
  /** Nothing is in the way. */
  | 'open'
  /** Windows will ask, once. */
  | 'asks'
  /** Somebody said no before: Windows keeps phones out and does not ask again. */
  | 'blocked'
  /** Could not be read. */
  | 'unknown'

/** What can be said before anything is opened. */
export type PhoneBefore =
  | { can: false; why: 'program' | 'kind' | 'gone' | 'no-network' }
  | {
      can: true
      /** The networks to choose from, the likeliest first. */
      networks: { address: string; name: string; far: boolean }[]
      wall: PhoneWall
      /** Windows takes this network for a public one, such as a café's. */
      open: boolean
      windows: boolean
    }
