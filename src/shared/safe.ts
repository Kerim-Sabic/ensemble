/** A copy made before something was changed that the chat's own way back does not cover (src/main/safe/kept.ts). */
export interface KeptCopy { id: string; chatId: string; path: string; at: number; bytes: number; hash: string }

/** Whether what happens in a folder can be put back, and if not, why, in words for the person. */
export interface WayBack { back: boolean; why?: string }

/** Said before the first step in a folder without a way back. */
export const noWayBackWords = (why: string, off = false): string =>
  off
    ? 'Going back is switched off in Settings, so changes here cannot be put back all at once. Before an agent edits a file itself, Ensemble still keeps a copy of that file. What programs change while they run is not kept.'
    : `${why} So there is no way back for this folder as a whole. Before an agent edits or deletes a file itself, Ensemble keeps a copy of it first, and deleting a whole folder asks you. What programs change while they run is not kept.`

/** What a step names that it would change, for the kinds of steps that change files. */
export function changedBy(tool: string, input: unknown): string[] {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const text = [i.command, i.patch, i.input].find((x): x is string => typeof x === 'string' && x.trimStart().startsWith('*** Begin Patch'))
  if (text) return [...text.matchAll(/^\*\*\* (?:(?:Update|Delete|Add) File|Move to): (.+?)\s*$/gm)].map((m) => m[1])
  if (!/^(?:Edit|Write|MultiEdit|NotebookEdit|FileChange|Delete|Move|apply_patch|replace|write_file|search_replace)$/i.test(tool)) return []
  const list = Array.isArray(i.changes) ? i.changes.map((c) => (c && typeof c === 'object' ? (c as { path?: unknown }).path : null)) : []
  return [i.file_path, i.notebook_path, i.path, i.absolute_path, i.target_file, ...list].filter((x): x is string => typeof x === 'string' && !!x)
}
