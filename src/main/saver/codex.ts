// What the saver adds to a ChatGPT agent's program. It takes an earlier point for its summary and words while it works.
// It cannot be given long output in short form: that needs a hook, and the person would have to approve that hook in the
// program itself first (its rule, and not one to go round). It cuts long output on its own.
import fs from 'node:fs'
import path from 'node:path'

/**
 * When a conversation is summarised: at 180,000 tokens instead of the program's own 244,000.
 * From 57,436 real steps in 112 conversations (13 to 27 Dec 2026, token counts only): about 14 % less where a summary
 * leaves what it leaves today (76,000), about 2 % more where it leaves half as much again. An earlier point saves up to
 * 21 % in the first case, but doubles or quadruples the summaries, and each one forgets something.
 */
export const SUMMARY_AT = 180_000

/** Settings for the program. Nothing when the person chose a point of their own. */
export function summaryPoint(home: string): Record<string, number> {
  let own = ''
  try {
    own = fs.readFileSync(path.join(home, 'config.toml'), 'utf8')
  } catch {
    /* no settings of its own */
  }
  return /^\s*model_auto_compact_token_limit(?:_scope)?\s*=/m.test(own) ? {} : { model_auto_compact_token_limit: SUMMARY_AT }
}

export const HAND_BACK_WORDS = 'From Ensemble, not from the person: this conversation was just shortened to a summary. What follows is from the app’s own record, so that nothing is lost (where the two differ, this is right). Do not answer it, go on with your work.'
