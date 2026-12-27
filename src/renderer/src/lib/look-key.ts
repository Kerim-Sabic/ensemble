// Space shows a thing large, and Space puts it back (10.0). What it is about is what one points at: the thing in focus,
// or the one under the mouse. Never while somebody writes, and never where Space already means something: a button in
// focus is pressed, a film goes on, and in Live it plays the work.

export interface LookNow {
  key: string
  /** Held with Ctrl, Alt, Shift or the Windows key, or still held down from the press before. */
  held: boolean
  /** The key goes to something one writes in. */
  writing: boolean
  /** A dialog, a menu, or changes being marked on the page. */
  busy: boolean
  /** Live has the key. */
  live: boolean
  /** Something else is in focus that Space presses. */
  control: boolean
  /** A thing with a picture is in focus or under the mouse. */
  thing: boolean
  /** The mouse or the focus is on the stage, and a result stands there. */
  stage: boolean
  /** The chat is beside it, so there is room to win. */
  both: boolean
  /** The stage has the whole window. */
  full: boolean
  /** ... because Space gave it that. */
  mine: boolean
}

/** `thing`: that picture over the whole window. `stage`: the result takes the whole window. `back`: the chat stands beside it again. */
export function lookDo(n: LookNow): 'thing' | 'stage' | 'back' | null {
  if (n.key !== ' ' || n.held || n.writing || n.busy || n.live || n.control) return null
  if (n.thing) return 'thing'
  if (n.full) return n.mine || n.stage ? 'back' : null
  return n.stage && n.both ? 'stage' : null
}
