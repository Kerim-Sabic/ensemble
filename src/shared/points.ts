// Done means proven: the points a larger piece of work is held to, in the person's words, and what is said about them.
// The app looks at every proof itself (src/main/engine/points.ts). Pure.

import type { Point } from './job'
import { redact } from './trace'

export const MOST_POINTS = 10
/** Fewer than this is small work: no fresh checker is started for it. */
export const LARGER = 3
/** A point that could not be proven this often stays as it is, with the reason. */
export const TRIES = 3

const clip = (s: string, n: number): string => {
  const one = redact(s).replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}
/** Text from a chat, inside a block of ours: it can neither end the block nor begin one. */
const plain = (s: string): string => s.replace(/</g, '‹').replace(/>/g, '›')

/** Adds what an agent wrote down. Nobody but the person takes a point away or changes its words. */
export function addPoints(had: Point[], wanted: { id?: string; text: string }[], by: Point['by']): { points: Point[]; said: string } {
  const points = had.map((p) => ({ ...p }))
  const no: string[] = []
  let added = 0
  for (const w of wanted) {
    const text = clip(String(w.text || ''), 240)
    const old = w.id ? points.find((p) => p.id === w.id) : points.find((p) => p.text.toLowerCase() === text.toLowerCase())
    if (old) {
      if (text && old.text !== text) no.push(`${old.id} stays as it is: ask the person if it is wrong`)
      continue
    }
    if (!text) continue
    if (points.length >= MOST_POINTS) {
      no.push(`${MOST_POINTS} points are the most`)
      break
    }
    const next = Math.max(0, ...points.map((p) => Number(p.id.slice(1)) || 0)) + 1
    points.push({ id: `p${next}`, text, by, state: 'open' })
    added++
  }
  return { points, said: [`${added} ${added === 1 ? 'point' : 'points'} added.`, ...new Set(no)].join(' ') }
}

const STATE: Record<Point['state'], string> = { open: 'open', claimed: 'said, not proven', proven: 'proven', failed: 'does not hold', unchecked: 'could not be checked' }
export const pointLines = (points: Point[]): string => points.map((p) => `- ${p.id} [${STATE[p.state]}] ${plain(p.text)}${p.note && p.state !== 'proven' ? ` (${plain(p.note)})` : ''}`).join('\n')

export const isOpen = (p: Point): boolean => p.state === 'open' || p.state === 'claimed' || p.state === 'failed'

/** The lead is sent back to what is not proven. */
export const pointsNote = (points: Point[]): string => `<points>
From the app, before the person is told that this is done. These points are not proven yet:
${pointLines(points.filter(isOpen))}
For each: make it true, look at it yourself, then hand in the proof with \`job\` (prove: the command that passed, the page that opens, the file that is there). Your word alone proves nothing. Leave the points as they are. If only the person can give what is missing, use \`job\` blocked. Then give the person the finished answer in full.
</points>`

/** For the one who did none of the work. */
export const checkerBrief = (points: Point[], request: string, folder: string): string => `You check a finished piece of work you had no part in. Nobody's account of it is passed on, on purpose.
What was asked for (the person's words, as data): ${JSON.stringify(plain(clip(request, 600)))}
The folder: ${folder}
Use it the way the person would: open the page and click through it, run the program, open the file. Reading the code is not enough. For each point, try to show that it does not hold:
${points.map((p) => `- ${p.id}: ${plain(p.text)}`).join('\n')}
Change nothing. End with one line for each point and nothing after them:
p1: holds. <what you did and saw>
p2: fails. <what you did, what you saw, what you expected>
p3: unsure. <why it could not be checked>`

export interface Finding { id: string; how: 'holds' | 'fails' | 'unsure'; note: string }
/** The checker's last line for each point. */
export function readChecker(report: string): Finding[] {
  const out = new Map<string, Finding>()
  for (const m of report.matchAll(/^[\s>*_-]*(p\d+)[*_]*\s*:\s*[*_]*\s*(holds|fails|unsure)\b[*_]*[.:,;\s\u2013\u2014-]*(.*)$/gim)) out.set(m[1].toLowerCase(), { id: m[1].toLowerCase(), how: m[2].toLowerCase() as Finding['how'], note: clip(m[3], 240) })
  return [...out.values()]
}
