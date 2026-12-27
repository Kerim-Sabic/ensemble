// What the window says about a kept button. Plain rules, checked in scripts/checks/button100.ts.
import type { ButtonCard, ButtonRun } from '@shared/button'

const base = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() || p

/** "3 s", "2 min". */
export const took = (ms: number): string => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`)

/** The one line under its name on Home. */
export function cardLine(b: ButtonCard, ago: (at: number) => string): string {
  if (b.running) return `${b.running.says}…`
  const last = b.runs[0]
  if (!last) return 'Not used yet'
  if (last.state === 'handed') return `Did not fit ${ago(last.at)}`
  return `Last ${last.bySchedule ? 'by itself' : 'used'} ${ago(last.at)}`
}

/** What a run took. Allowance is only spoken of when it is known: steps without a model use none. */
export function runLine(b: ButtonCard, r: ButtonRun): string {
  const model = b.steps.some((s) => s.who === 'model')
  const part = r.usd && b.firstUsd && r.usd < b.firstUsd ? `, about ${Math.max(1, Math.round((r.usd / b.firstUsd) * 100))}% of the allowance of the first time` : ''
  return `Done in ${took(r.ms)}${model ? part : ', without any allowance'}`
}

export const shown = (kind: string, v: string): string => (kind === 'file' || kind === 'folder' ? base(v) : v)
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
