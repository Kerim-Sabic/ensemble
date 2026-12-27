import type { Rows } from './data'
import type { Served } from './git'

// What the rehearsal found, in one plain sentence. Numbers first, no names of programs, and "only you have" only where
// neither a Git still has it nor a program makes it again.

export interface Loss {
  moved: number
  deleted: number
  /** Written over by a file, or set back by Git. */
  over: number
  thrown: number
  /** Of these three: what nothing else has. */
  only: number
  /** Every one of these three comes back: from Git, or from the copies the app keeps. */
  back: boolean
  /** Changed by Git from one saved state to another. */
  quiet: number
  /** Only counted when no file goes. */
  empty: number
  links: number
  /** Whole histories: their commits, and how many of them are on no server. */
  history: { projects: number; commits: number; nowhere: number }
  served: Served[]
  /** Commits deleted for good, and commits to which nothing leads any more. */
  gone: { n: number; others: number }
  loose: { n: number; others: number }
  rows: Rows[]
  /** The command was about a server. */
  push: boolean
}

const num = (n: number): string => n.toLocaleString('en-US')
const some = (n: number, what: string, more = `${what}s`): string => `${num(n)} ${n === 1 ? what : more}`
const name = (s: string): string => { const t = s.replace(/[\p{C}“”]+/gu, ' ').trim(); return `“${t.length > 60 ? `${t.slice(0, 57)}…` : t}”` }
const list = (of: string[]): string => (of.length < 2 ? of.join('') : `${of.slice(0, -1).join(', ')} and ${of.at(-1)}`)
const big = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const others = (n: number, of: number): string => (n && n < of ? `, ${num(n)} of them by somebody else` : '')

function branch(s: Served): string {
  const n = s.commits.length
  const of = s.commits.filter((c) => c.other).length
  const what = `${some(n, 'commit')}${of && of === n ? ' of somebody else' : ''}`
  if (s.gone) return n ? `deletes the branch ${name(s.branch)} with ${what}${others(of, n)}` : `deletes the branch ${name(s.branch)}`
  return `takes ${what} away from ${name(s.branch)}${others(of, n)}`
}

function files(l: Loss): string {
  const risky = [l.deleted ? `deletes ${some(l.deleted, 'file')}` : '', l.over ? `overwrites ${some(l.over, 'file')}` : '', l.thrown ? `throws away changes in ${some(l.thrown, 'file')}` : ''].filter(Boolean)
  const n = l.deleted + l.over + l.thrown
  const parts = [l.moved ? `moves ${some(l.moved, 'file')}` : '', ...risky, l.moved && !n ? 'overwrites nothing' : ''].filter(Boolean)
  const tail = !n ? '' : l.only === n ? (risky.length > 1 ? ', all of which only you have' : ' that only you have') : l.only ? `, ${num(l.only)} of them only you have` : l.back ? '' : n === 1 ? ', but not only you have it' : ', none of them only yours'
  return list(parts) + tail
}

function rows(of: Rows[]): string {
  const gone = of.filter((r) => r.gone)
  const less = of.filter((r) => !r.gone && r.deleted)
  const other = of.filter((r) => r.changed)
  const sum = (r: Rows[], k: 'deleted' | 'changed'): number => r.reduce((n, x) => n + x[k], 0)
  const deletes = gone.length + less.length > 4
    ? [gone.length ? `${some(gone.length, 'table')} with ${some(sum(gone, 'deleted'), 'row')} in all` : '', less.length ? `${some(sum(less, 'deleted'), 'row')} from ${some(less.length, 'table')}` : ''].filter(Boolean)
    : [...gone.map((r) => `the table ${name(r.table)} with its ${some(r.deleted, 'row')}`), ...less.map((r) => `${some(r.deleted, 'row')} from ${name(r.table)}`)]
  const changes = other.length > 4 ? [`${some(sum(other, 'changed'), 'row')} in ${some(other.length, 'table')}`] : other.map((r) => `${some(r.changed, 'row')} in ${name(r.table)}`)
  return [deletes.length ? `deletes ${list(deletes)}` : '', changes.length ? `changes ${list(changes)}` : ''].filter(Boolean).join(' and ')
}

export function words(l: Loss): string {
  const out: string[] = []
  const say = (s: string): void => { if (s) out.push(`${big(s)}.`) }
  const lost = l.deleted + l.over + l.thrown
  const taken = l.served.filter((s) => s.gone || s.commits.length)
  // What a branch loses and what the files lose is one step of Git's: one sentence.
  const off = list(taken.map(branch))
  const then = l.push ? '' : files(l)
  say(off && then ? `${off}${off.includes(',') ? ',' : ''} and ${then}` : off || then)
  if (l.push) say(files(l))
  if (l.gone.n) say(`deletes ${some(l.gone.n, 'commit')} for good${others(l.gone.others, l.gone.n)}`)
  if (l.loose.n) say(`leaves ${some(l.loose.n, 'commit')} that nobody can find again${others(l.loose.others, l.loose.n)}`)
  if (l.history.projects) {
    const { projects: p, commits: c, nowhere: w } = l.history
    const what = `${some(c, 'commit')}${!w ? ', all of them on a server too' : w === c ? ` that ${c === 1 ? 'is' : 'are'} on no server` : `, ${num(w)} of them on no server`}`
    say(`${lost || l.moved ? 'also ' : ''}deletes the ${p === 1 ? 'project’s whole history' : `whole history of ${num(p)} projects`}: ${what}`)
  }
  say(rows(l.rows))
  if (l.links) say(`${out.length ? 'also ' : ''}deletes ${some(l.links, 'link')}, not what ${l.links === 1 ? 'it leads' : 'they lead'} to`)
  if (!out.length && l.empty) say(`deletes ${some(l.empty, 'empty folder')}`)
  if (!out.length && l.quiet) say(`changes ${some(l.quiet, 'file')}`)
  if (!out.length) return l.push ? 'Takes nothing away from the server.' : 'Changes nothing that is there.'
  const whole = (lost > 0 || taken.length > 0 || l.quiet > 0) && l.back && taken.every((s) => s.here) && !l.gone.n && !l.loose.n && !l.history.projects && !l.rows.length && !l.links
  return `${out.join(' ')}${whole ? ' Nothing is lost: all of it can be put back.' : ''}`
}
