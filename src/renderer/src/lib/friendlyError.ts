// Errors written for programs or agents, said the way a person would say them. The raw text is never thrown
// away: it comes back as `details` for the one who wants it. Text that nothing here recognises is left as it is.

export interface Friendly {
  /** What to show first. */
  text: string
  /** The original words, when `text` is not them. */
  details?: string
}

const RULES: [RegExp, string][] = [
  // The vault's own refusals (written for the agent that made the call).
  [/does not exist yet\.\s*Use mode "create"/i, 'The team tried to add to a note that is not in the vault yet, so nothing was written.'],
  [/already exists\.\s*Read it, then add to it/i, 'That note is already in the vault, so the team did not overwrite it.'],
  [/outside the vault/i, 'The team tried to write outside your vault, which is not allowed.'],
  [/Folders that start with a dot/i, "The team tried to write into a hidden folder that holds the vault's own settings, which is not allowed."],
  [/characters Windows does not allow/i, 'The note name has characters Windows does not allow, so nothing was written.'],
  [/Give a path inside the vault|There is nothing to write|Say which heading/i, 'A note could not be saved because its name or its text was missing.'],
  // The AI service.
  [/prompt is too long|context[ _-]?length|maximum context|too many tokens|exceeds the (model'?s )?context/i, 'This chat has grown too long for the model. Start a new chat, or ask the lead to sum up first.'],
  [/credit balance|insufficient[ _](funds|quota)|billing|payment required|\b402\b/i, 'This account has no credit left. Add some, or hand the work to another account.'],
  [/\b429\b|rate[ _-]?limit|too many requests/i, 'The AI service says there were too many requests at once. Wait a moment and try again.'],
  [/overloaded|\b529\b|\b503\b|service unavailable|temporarily unavailable/i, 'The AI service is busy right now. Try again in a minute.'],
  [/\b401\b|unauthori[sz]ed|invalid[ _-]?(x-)?api[ _-]?key|invalid (authentication|token)|not (logged|signed) in|please run \/login|authentication[ _](failed|error)/i, "This account's sign-in has lapsed. Sign in again from the team panel, then resend."],
  [/ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|network (error|request failed)|request timed out|timed out/i, 'Could not reach the AI service. Check the internet connection and try again.'],
  // This computer.
  [/ENOSPC|no space left/i, 'The disk is full. Free some space and try again.'],
  [/EACCES|EPERM|permission denied|access is denied/i, 'Windows did not allow that. A file may be open in another program, or the folder is protected.'],
  [/EBUSY|resource busy|being used by another process/i, 'A file was in use by another program. Close it and try again.'],
  [/ENOENT|no such file or directory|cannot find the (file|path)/i, 'A file or folder it needed was not found. It may have been moved or deleted.'],
  [/process exited with code|exited with code \d+|spawn \S+ (ENOENT|EACCES|failed)|Claude Code process/i, 'The agent program stopped unexpectedly. Try again; if it keeps happening, restart Ensemble.'],
]

/** An error as plain words. `details` holds the original when it was changed. */
export function friendlyError(raw: string | undefined | null): Friendly {
  const text = (raw || '').trim()
  if (!text) return { text: '' }
  for (const [re, say] of RULES) if (re.test(text)) return { text: say, details: text }
  // A bare JSON body from a service is not for reading.
  if (/^[{[]/.test(text) && text.length > 40) return { text: 'The AI service sent back an error it did not explain.', details: text }
  return { text }
}
