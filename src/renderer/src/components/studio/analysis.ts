// What a local scan of a cut measured, put in words and on a timeline: where the cuts are, where the
// picture goes black or freezes, where the sound drops out, and a note a person can start from. Pure:
// scripts/checks/cutui58.ts holds it. Nothing here guesses: it only says what the scan measured.

import type { FilmMoment, FilmScan } from '@shared/film-scan'
import { timecode } from './review'

export const MOMENT_LABEL: Record<FilmMoment['kind'], string> = { cut: 'Cut', black: 'Black frames', freeze: 'Frozen picture', silence: 'Silence' }

export interface Mark {
  kind: FilmMoment['kind']
  at: number
  end?: number
  /** Position and width on the timeline, in percent of the cut's length. */
  left: number
  width: number
  label: string
  /** "00:03.200 to 00:03.900 · 0.70 s" or "00:12.400". */
  when: string
}

const seconds = (s: number): string => `${s < 10 ? s.toFixed(2) : s.toFixed(1)} s`

export function timeline(scan: FilmScan): Mark[] {
  const d = scan.duration > 0 ? scan.duration : 1
  return scan.moments
    .filter((m) => Number.isFinite(m.at) && m.at >= 0 && m.at <= d + 0.05)
    .map((m) => {
      const end = m.end !== undefined && m.end > m.at ? Math.min(m.end, d) : undefined
      return {
        kind: m.kind,
        at: m.at,
        end,
        left: (100 * m.at) / d,
        width: end !== undefined ? Math.max(0.6, (100 * (end - m.at)) / d) : 0,
        label: MOMENT_LABEL[m.kind],
        when: end !== undefined ? `${timecode(m.at)} to ${timecode(end)} · ${seconds(end - m.at)}` : timecode(m.at),
      }
    })
    .sort((a, b) => a.at - b.at)
}

/** The moments worth a person's look: black, frozen and silent stretches. Cuts are the edit itself. */
export const issuesOf = (marks: Mark[]): Mark[] => marks.filter((m) => m.kind !== 'cut')

/** A note to start from, at the moment's start. The person edits or deletes it before it counts. */
export function issueNote(m: Pick<Mark, 'kind' | 'at' | 'end'>): string {
  const span = m.end !== undefined ? ` for ${seconds(m.end - m.at)}` : ''
  switch (m.kind) {
    case 'black':
      return `Black frames${span}. Intended, or a gap to close?`
    case 'freeze':
      return `The picture freezes${span}. Hold on purpose, or a stalled render?`
    case 'silence':
      return `No sound${span}. Add room tone or music, or keep the silence?`
    case 'cut':
      return 'Check the timing of this cut.'
  }
}

/** The measured facts in a few rows, nothing estimated. */
export function summary(scan: FilmScan): { label: string; value: string }[] {
  const rows = [
    { label: 'Length', value: timecode(scan.duration) },
    { label: 'Picture', value: `${scan.width} × ${scan.height}${scan.fps > 0 ? ` · ${Math.round(scan.fps * 100) / 100} fps` : ''}` },
  ]
  if (!scan.hasAudio) rows.push({ label: 'Sound', value: 'No sound track' })
  else {
    const parts = [scan.loudnessLufs !== undefined ? `${scan.loudnessLufs.toFixed(1)} LUFS` : '', scan.peakDb !== undefined ? `peak ${scan.peakDb.toFixed(1)} dB` : ''].filter(Boolean)
    rows.push({ label: 'Sound', value: parts.join(' · ') || 'Sound track present' })
  }
  const shots = scan.cuts + 1
  rows.push({ label: 'Cuts', value: scan.partial ? 'Incomplete scan' : scan.cuts ? `${scan.cuts} · a shot every ${seconds(scan.duration / shots)} on average` : 'No cuts detected' })
  return rows
}

/** "12 cuts, 2 black, 1 silence" for the line under the timeline. */
export function countsLine(marks: Mark[], cuts: number): string {
  const n = (k: FilmMoment['kind']): number => marks.filter((m) => m.kind === k).length
  return [
    `${cuts} ${cuts === 1 ? 'cut' : 'cuts'}`,
    n('black') ? `${n('black')} black` : '',
    n('freeze') ? `${n('freeze')} frozen` : '',
    n('silence') ? `${n('silence')} silent` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A request id no other scan in this window shares. */
let counter = 0
export const scanId = (): string => `scan-${Date.now().toString(36)}-${(++counter).toString(36)}-${Math.random().toString(36).slice(2, 7)}`
