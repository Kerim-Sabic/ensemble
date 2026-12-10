// A failed call across the window's bridge arrives as "Error invoking remote method 'ensemble': Error: <the sentence>".
// The person should read only the sentence.

/** The engine's own sentence, without Electron's prefix. */
export function plainError(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  const text = raw.replace(/^Error invoking remote method '[^']*':\s*/i, '').replace(/^(?:Type)?Error:\s*/i, '').trim()
  return text || fallback
}

/** A run the person stopped (or another window did): not an error to show. */
export const wasStopped = (e: unknown): boolean => /(?:was|were) stopped/i.test(e instanceof Error ? e.message : String(e ?? ''))
