// The words the blind comparison's revision check puts in the message box (RevisionCheck.tsx). With no
// example added it is exactly what it always was; examples the person ticked, and may have edited, come
// after it, set apart by a blank line. Nothing here sends anything: the composer only receives a draft.
// Pure: scripts/checks/studio-examples.ts holds it.

export function revisionDraft(chosen: string, other: string, reason: string, measured: string, examples = ''): string {
  const text = [
    'Preferred file: ' + JSON.stringify(chosen),
    'Comparison only: ' + JSON.stringify(other),
    reason.trim() && 'Viewer note: ' + JSON.stringify(reason.trim()),
    measured,
  ]
    .filter(Boolean)
    .join('\n')
  const added = examples.trim()
  return added ? text + '\n\n' + added : text
}
