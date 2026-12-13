import { formats, type FilmIdea } from './director'
import type { FilmScan } from './film-scan'

export type FitRow = { label: string; target: string; actual: string; state: 'match' | 'different' | 'unknown' }

/** Compare metadata only. A matched specification says nothing about the creative result. */
export function exportFit(idea: FilmIdea, scan: FilmScan) {
  const rows: FitRow[] = []
  const valid = (n: number) => Number.isFinite(n) && n > 0
  function row(label: string, target: string, actual: string, known: boolean, match: boolean) {
    rows.push({ label, target, actual: known ? actual : 'Unknown', state: !known ? 'unknown' : match ? 'match' : 'different' })
  }
  const [width, height] = formats[idea.format]
  row('Picture', width + ' × ' + height, scan.width + ' × ' + scan.height,
    valid(scan.width) && valid(scan.height), width === scan.width && height === scan.height)
  // The container can end a fraction of a frame after the picture due to audio padding.
  row('Length', idea.seconds + ' s', Number(scan.duration).toFixed(3) + ' s',
    valid(scan.duration), Math.abs(scan.duration - idea.seconds) * idea.fps <= 1 + 1e-7)
  // Do not silently treat fractional broadcast rates as the requested integer rate.
  row('Frame rate', idea.fps + ' fps', Number(Number(scan.fps).toFixed(3)) + ' fps',
    valid(scan.fps), Math.abs(scan.fps - idea.fps) < 0.001)
  const expected = idea.sound !== 'silent'
  row('Audio track', expected ? 'Present' : 'Absent', scan.hasAudio ? 'Present' : 'Absent',
    typeof scan.hasAudio === 'boolean', scan.hasAudio === expected)
  const differences = rows.filter(r => r.state === 'different')
  const incomplete = !!scan.partial || rows.some(r => r.state === 'unknown')
  const count = differences.length
  const status = [count ? count + (count === 1 ? ' difference' : ' differences') : '', incomplete ? 'Incomplete scan' : ''].filter(Boolean).join(' · ') || 'All four specs match'
  const note = differences.map(r => r.label + ' should be ' + r.target + ' (found ' + r.actual + ').').join(' ')
  return { rows, status, incomplete, note: note && 'Check the export against the plan. ' + note + (incomplete ? ' Repeat the full scan before delivery.' : '') }
}
