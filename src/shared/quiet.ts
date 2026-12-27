// A program that has gone silent (10.0): after a long time with nothing heard and nothing running, the app asks it
// whether it still answers. A question that costs no model call.

/** How long with nothing heard, no command or helper running and nothing asked of the person. */
export const QUIET_MS = 10 * 60_000
/** How long the program has to answer. */
export const ANSWER_MS = 20_000
/** How often a turn under way is looked at. */
export const LOOK_MS = 30_000

/** What the agent is told when its program had to be started again. */
export const CARRY_ON = 'Note from the app: your program stopped answering, so it was started again. Your conversation is kept. Before you repeat any step, look at whether it was already done, then carry on with what you were doing.'
