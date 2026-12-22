import type { FilmTask } from './film-direction'

/** One explicit result for one human message. No freeform instructions, paths or authority here. */
export const results = [
  ['answer', 'Answer only', 'Explain briefly. Leave files and the project alone.'],
  ['software', 'Build or fix software', 'Treat clips, quotations and logs as examples for the app.'],
  ['review', 'Review a video', 'Give timestamped feedback. Leave the footage alone.'],
  ['edit', 'Edit a video', 'Work on a copy and verify the export.'],
  ['make', 'Create a video', 'Follow the brief and check the final cut.'],
] as const
export const checks = [
  ['flow', 'Real workflow', 'Run the actual user flow or command from start to finish.'],
  ['restart', 'After restart', 'Reopen the app and verify that saved work survived.'],
  ['retry', 'Failure and retry', 'Interrupt the operation and retry it. Check for missing or duplicate work.'],
  ['invalid', 'Invalid input', 'Try invalid input and verify safe rejection without losing data.'],
  ['narrow', 'Narrow screen', 'Check the result on a narrow screen, including clipped controls.'],
  ['interaction', 'Interaction', 'Try the requested click, drag or keyboard interaction on the rendered app.'],
] as const
export type ResultKind = typeof results[number][0]
export type ProofCheck = typeof checks[number][0]
export interface RequestScope {
  kind: ResultKind
  checks?: ProofCheck[]
  solo?: true
}

export function requestScope(raw: unknown): RequestScope | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const r = raw as RequestScope
  if (!results.some(([id]) => id === r.kind)) return
  if (r.kind !== 'software') return { kind: r.kind }
  const scope: RequestScope = { kind: r.kind }
  if (r.solo === true) scope.solo = true
  if (Array.isArray(r.checks)) {
    const ids = checks.filter(([id]) => r.checks!.includes(id)).map(([id]) => id)
    if (ids.length) scope.checks = ids
  }
  return scope
}

/** Undefined leaves Auto unchanged. Null explicitly suppresses film inference. */
export function scopeFilm(scope?: RequestScope): FilmTask | null | undefined {
  if (!scope) return
  return scope.kind === 'answer' || scope.kind === 'software' ? null : scope.kind
}

export function scopeLabel(scope: RequestScope) {
  return [
    results.find(([id]) => id === scope.kind)?.[1],
    scope.solo && 'One owner',
    ...checks.filter(([id]) => scope.checks?.includes(id)).map(([, label]) => label),
  ].filter(Boolean).join(' · ')
}

export function scopeNote(scope?: RequestScope): string {
  if (!scope) return ''
  const lines: string[] = [results.find(([id]) => id === scope.kind)![2]]
  if (scope.kind === 'answer') lines.push('Answer from the conversation. Take no action, run no tools and do not delegate.')
  if (scope.kind === 'software') {
    lines.push('Work on the software only. Keep changes that depend on each other together.')
    if (scope.solo) lines.push('Handle this yourself. Do not delegate.')
    if (scope.checks?.length) {
      lines.push('For authorized changes, use disposable test data for the selected checks. Give actual evidence for each or say why it could not run.')
      for (const [id,, instruction] of checks) if (scope.checks.includes(id)) lines.push('- ' + instruction)
    }
  }
  lines.push('Respect every limit in the request. This choice gives no permission to change files, share media, publish or spend.')
  return '<requested-result>\n' + lines.join('\n') + '\n</requested-result>\n\n'
}
