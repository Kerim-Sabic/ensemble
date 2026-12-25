// When a report or a teammate's note may be read inside the turn its reader is in, instead of after it.

/** What a waiting report or note is about, as far as joining a turn goes. */
export interface Joins {
  /** Words that ask for nothing: they come along with whatever the reader is on. Absent: a report, which is work of its own. */
  note?: boolean
  /** The task the reported work was handed out from, if any. */
  work?: string
  /** The requests of the person's the reported work was handed out for. */
  cause?: string[]
}

/** The turn under way, as far as this is concerned. */
export interface JoinTurn {
  kind: string
  taskId?: string
  cause?: string[]
  /** Told that it runs light: a report deserves the agent's full effort. */
  eased?: string
  liveEffort?: string
  run?: { quick?: boolean; briefReply?: boolean } | null
}

/** Said ahead of what is put into a turn under way. */
export const JOIN_NOTE =
  '(From Ensemble, not from the person: this came in while you were working. Take it into account from here on. If it changes nothing, carry on with what you were doing without a word about it. If you had just finished, add only what it changes.)'

/**
 * A question is answered on its own, and a light reply stays light. A report joins only a turn on the very work it was
 * handed out from, and for the same request: inside the reply to another one it would be read and never answered. It gets
 * a turn of its own after that. A note joins any other turn.
 */
export function mayJoin(j: Joins, turn: JoinTurn): boolean {
  if (turn.kind === 'ask' || turn.eased || turn.liveEffort || turn.run?.quick || turn.run?.briefReply) return false
  return !!j.note || ((j.work || '') === (turn.taskId || '') && sameRequest(j.cause, turn.cause))
}

/** Everything it was for is what the turn is there for. */
export const sameRequest = (of: string[] | undefined, turn: string[] | undefined): boolean => !!of?.length && of.every((c) => turn?.includes(c))
