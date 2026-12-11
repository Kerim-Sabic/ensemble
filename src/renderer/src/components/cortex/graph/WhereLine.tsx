// Where a note sits in the brain, in plain words: a coloured dot, the region's name and what it holds. On the full card a
// second line says why the note is there.
import { familyColour } from './brain/parcels'
import { rgbCss, whereOf } from './regions'

export function WhereLine({ n, full = false }: { n: { region?: string; regionInferred?: boolean; regionSorted?: boolean; ghost?: boolean }; full?: boolean }) {
  const w = whereOf(n)
  return (
    <>
      <div className="cg-muted cb-where-line">
        <i style={{ background: rgbCss(familyColour(w.family)) }} aria-hidden="true" />
        <span>{w.name}{w.plain ? ` · ${w.plain.toLowerCase()}` : ''}</span>
      </div>
      {full && <div className="cg-muted cb-where-why">{w.why}</div>}
    </>
  )
}
