import type { Ctx } from './ctx'
import { filmTask } from '../../src/shared/film-direction'
import { emptyIdea, formats } from '../../src/shared/director'
import type { FilmScan } from '../../src/shared/film-scan'
import { exportFit } from '../../src/shared/export-fit'

export default async function checks({ check, same }: Ctx) {
  const original: FilmScan = { width: 1920, height: 1080, duration: 20, fps: 30, hasAudio: true, cuts: 2, moments: [], warnings: [] }
  const fit = (change: Partial<FilmScan>) => exportFit(emptyIdea, { ...original, ...change })
  for (const format of Object.keys(formats) as Array<keyof typeof formats>) {
    const [width, height] = formats[format]
    for (const fps of [24, 30, 60] as const) {
      const scan = { ...original, width, height, fps, duration: 20 + 1 / fps }
      const match = exportFit({ ...emptyIdea, fps, format }, scan)
      same(format + ' at ' + fps + ' allows one frame of padding', [match.status, match.note], ['All four specs match',''])
    }
  }
  const mismatch = fit({ width: 1280, height: 720, duration: 19.8, hasAudio: false })
  same('only actual differences enter the note', [mismatch.status, mismatch.note.includes('Frame rate'), mismatch.note.includes('1280')], ['3 differences',false,true])
  same('fractional rate is different from requested rate', fit({fps:29.97}).status, '1 difference')
  same('unknown length and incomplete scans cannot clear a file', [fit({duration:0}).status,fit({partial:true}).status], ['Incomplete scan','Incomplete scan'])
  check('silent export must omit the audio track', exportFit({...emptyIdea,sound:'silent'},original).note.includes('Absent'))
  same('asking how to make or edit is not an instruction to produce footage', [
    filmTask('How would you design a cinematic video editor?',false),
    filmTask('Can you explain how to make a launch film?',false),
    filmTask('Design a cinematic video editor',false),
    filmTask('How should I trim this clip?',true),
    filmTask('Could you make a launch film?',false),
    filmTask('How would you make this video? Then render a first cut.',false),
  ], [null,null,null,'review','make','make'])
}
