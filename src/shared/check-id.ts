// Which check a command runs, whatever is written around it: "cd app && npx tsc --noEmit -p x.json 2>&1 | tail -5" and
// "pnpm exec tsc -p x.json --pretty false" are the same check. Agents rarely write a command twice the same way, so a
// failure that was repaired and seen to pass used to stand as "failed" for good. Pure.

export interface CheckId {
  /** The folder it was started in, when the command says so. */
  dir: string
  /** The program, or `script:<name>` for one of the project's own scripts. */
  prog: string
  /** Settings that make it a different check: a project file, a config, a package. */
  picks: string[]
  /** What narrows it: a name to match. */
  only: string[]
  /** The files and folders it is about. None: all of it. */
  targets: string[]
}

const PMS = /^(?:npm|pnpm|yarn|bun)$/
/** Programs a package manager can start directly, so "pnpm vitest" is vitest and not a script. */
const TOOLS = /^(?:tsc|vitest|jest|mocha|ava|playwright|cypress|eslint|biome|stylelint|vite|next|webpack|rollup|turbo|nx)$/
/** How it is shown or how fast it goes: the check is the same with or without. */
const LOOKS = /^(?:--(?:reporters?|silent|pretty|colou?r|no-colou?r|verbose|quiet|noemit|run|watch|no-watch|watchall|bail|ci|cache|no-cache|incremental|threads|no-threads|pool|poolOptions\S*|maxworkers|max-workers|minworkers|workers|testtimeout|test-timeout|timeout|hooktimeout|forceexit|detectopenhandles|tb|no-header|maxfail|passwithnotests|if-present|no-file-parallelism|fileparallelism|runinband|logheapusage|disable-warning|max-warnings|format|extendeddiagnostics|diagnostics|durations|show-capture|no-cov|coverage|retry|retries|no-error-on-unmatched-pattern)|-(?:v|vv|q|qq|s|x|i|w|ra|rf|rA|n))$/i
/** Of those, the ones whose value may stand as a word of its own. */
const LOOKS_VALUE = /^--(?:reporters?|colou?r|pretty|bail|pool|maxworkers|max-workers|minworkers|workers|testtimeout|test-timeout|timeout|hooktimeout|tb|maxfail|max-warnings|format|durations|retry|retries)$|^-n$/i
const PICKS = /^(?:-p|--project|--config|-c|--filter|-F|--prefix|-C|--dir|--workspace|--root|-w|--package|--manifest-path|--browser|--env|--mode)$/
const ONLY = /^(?:-t|-k|-m|-g|--grep|--testnamepattern|--grep-invert|-run|--shard|--changed|--only-changed|--onlychanged|--related|--lf|--last-failed)$/i

const flat = (s: string): string => s.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase()

/** A folder as one spelling: /c/work, C:\work and "C:/work/" are one. */
const folder = (s: string): string => flat(s.replace(/^["']|["']$/g, '')).replace(/^\/([a-z])(?=\/|$)/, '$1:')

const CD = /(?:^|[;&|\n({]\s*)(?:cd|pushd|set-location|sl)\s+(?:\/d\s+|-(?:literal)?path\s+)?("[^"]+"|'[^']+'|[^\s;&|)]+)/i

/** The same as it was written, for the disk: "/c/work" as "C:/work" (Git Bash). '' when it does not say. */
export function goesTo(command: string, windows: boolean): string {
  const to = (CD.exec(command)?.[1] || '').replace(/^["']|["']$/g, '')
  return windows ? to.replace(/^\/([a-zA-Z])(?=\/|$)/, '$1:') : to
}

/** The folder a command line goes to first, or '' when it does not say. */
export function folderOf(command: string): string {
  const m = CD.exec(command)
  return m ? folder(m[1]) : ''
}

/** `words`: the program that runs and its words, wrappers peeled off. `line`: the whole command. */
export function checkId(words: string[], line: string): CheckId {
  const id: CheckId = { dir: folderOf(line), prog: '', picks: [], only: [], targets: [] }
  let ws = words.filter((w) => w)
  // Where output goes is not part of the check.
  ws = ws.filter((w, i) => !/^\d?>/.test(w) && !/^&>/.test(w) && !(i && /^(?:\d?>{1,2}|&>)$/.test(ws[i - 1])))
  const first = (ws[0] || '').toLowerCase()
  if (PMS.test(first)) {
    ws = ws.slice(1)
    // Its own flags in front of the script pick a package.
    while (ws.length && /^-/.test(ws[0])) {
      const [flag, value] = ws[0].split('=')
      if (PICKS.test(flag)) {
        id.picks.push(`${flag}=${flat(value ?? ws[1] ?? '')}`)
        ws = ws.slice(value === undefined ? 2 : 1)
      } else ws = ws.slice(1)
    }
    if (/^run(?:-script)?$/.test(ws[0] || '')) ws = ws.slice(1)
    id.prog = TOOLS.test((ws[0] || '').toLowerCase()) ? ws[0].toLowerCase() : `script:${(ws[0] || '').toLowerCase()}`
  } else id.prog = first
  ws = ws.slice(1)
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]
    if (w === '--') continue
    if (!/^-/.test(w)) {
      // "vitest run", "node --test": how the program is started, not what it checks.
      if (i === 0 && /^(?:run|test|check|lint|build)$/i.test(w) && !/^script:/.test(id.prog)) {
        if (!/^(?:run|test)$/i.test(w)) id.prog += ` ${w.toLowerCase()}`
        continue
      }
      id.targets.push(flat(w))
      continue
    }
    const eq = w.indexOf('=')
    const flag = eq > 0 ? w.slice(0, eq) : w
    const next = ws[i + 1]
    const value = eq > 0 ? w.slice(eq + 1) : undefined
    if (LOOKS.test(flag)) {
      if (value === undefined && next !== undefined && (LOOKS_VALUE.test(flag) || /^(?:true|false)$/i.test(next)) && !/^-/.test(next)) i++
    } else if (PICKS.test(flag) || ONLY.test(flag)) {
      const v = value ?? (next !== undefined && !/^-/.test(next) ? ws[++i] : '')
      if (PICKS.test(flag)) id.picks.push(`${flag.replace(/^--project$/, '-p').replace(/^--config$/, '-c')}=${flat(v)}`)
      else id.only.push(`${flag.toLowerCase()}=${v.toLowerCase()}`)
    } else id.picks.push(w.toLowerCase())
  }
  id.picks.sort()
  id.only.sort()
  id.targets = [...new Set(id.targets)].sort()
  return id
}

/** One name for the same check. */
export const checkKey = (c: CheckId): string => [c.dir, c.prog, c.picks.join(' '), c.only.join(' '), c.targets.join(' ')].join('|')

/** Whether a run of `wide` says all that a run of `narrow` said: the same program and settings over the same files or more. */
export function coversCheck(wide: CheckId, narrow: CheckId): boolean {
  if (wide.prog !== narrow.prog || wide.picks.join(' ') !== narrow.picks.join(' ')) return false
  // Where one does not say its folder, only the files it names tell that it is the same place.
  if (wide.dir !== narrow.dir && ((wide.dir && narrow.dir) || !wide.targets.length)) return false
  if (!wide.only.every((o) => narrow.only.includes(o))) return false
  if (!wide.targets.length) return true
  return narrow.targets.length > 0 && narrow.targets.every((t) => wide.targets.some((w) => w === t || t.startsWith(`${w}/`)))
}
