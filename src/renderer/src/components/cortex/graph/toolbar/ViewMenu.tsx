// The graph's one quiet "View" menu: the camera, how the brain is coloured, what is shown, and the few tools
// (a path between two notes, the growth replay, simulated activity). Everything that used to be a row of chips.
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import type { ColorBy } from '../types'
import { Pop } from './Pop'

export type CameraView = 'left' | 'right' | 'top' | 'front' | 'home'

interface Props {
  open: boolean
  onOpenChange(open: boolean): void
  colorBy: ColorBy
  onColorBy(c: ColorBy): void
  /** Colouring by topic needs a Rewire first. */
  hasTopics: boolean
  onCamera(v: CameraView): void
  folder: string
  folders: string[]
  onFolder(f: string): void
  tag: string
  tags: string[]
  onTag(t: string): void
  showImported: boolean
  onShowImported(v: boolean): void
  showMissing: boolean
  onShowMissing(v: boolean): void
  onlyOrphans: boolean
  onOnlyOrphans(v: boolean): void
  synapses: boolean
  onSynapses(v: boolean): void
  flat: boolean
  onFlat(v: boolean): void
  pathOn: boolean
  onPath(): void
  /** The timeline: whether it plays, whether it is shown. Absent where the view has none. */
  growth?: { playing: boolean; play(): void; shown: boolean; show(v: boolean): void }
  /** The simulated activity control, when the view has it. */
  firing?: { on: boolean; toggle(): void }
}

export function ViewMenu(p: Props) {
  const check = (label: string, checked: boolean, set: (v: boolean) => void, hint?: string) => (
    <label className="cp-check">
      <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  )
  return (
    <Pop
      label="View"
      width={304}
      open={p.open}
      onOpenChange={p.onOpenChange}
      trigger={({ open, toggle, ref }) => (
        <button ref={ref} className="cp-quiet" aria-haspopup="dialog" aria-expanded={open} onClick={toggle} title="Camera, colour and what is shown">
          <SlidersHorizontal aria-hidden="true" />
          <span>View</span>
          <ChevronDown aria-hidden="true" className="cp-down" />
        </button>
      )}
    >
      {({ close }) => (
        <div className="cp-form">
          <div className="cp-field">
            <span className="cp-lab" id="vw-camera">Camera</span>
            <div className="cg-seg" role="group" aria-labelledby="vw-camera">
              {(['left', 'right', 'top', 'front'] as const).map((v) => (
                <button key={v} onClick={() => p.onCamera(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
              ))}
              <button onClick={() => { p.onCamera('home'); close() }} aria-label="Reset the view">Reset</button>
            </div>
          </div>

          <label className="cp-field">
            <span className="cp-lab">Colour the notes by</span>
            <select aria-label="Colour by" value={p.colorBy} onChange={(e) => p.onColorBy(e.target.value as ColorBy)}>
              <option value="region">Brain region</option>
              <option value="topic" disabled={!p.hasTopics}>{p.hasTopics ? 'Topic' : 'Topic (after a Rewire)'}</option>
              <option value="folder">Folder</option>
              <option value="type">Type</option>
              <option value="tag">Tag</option>
            </select>
          </label>

          <div className="cp-sep" />
          <div className="cp-field">
            <span className="cp-lab">Show</span>
            {check('Suggested links', p.synapses, p.onSynapses, 'Soft dashes from the selected note')}
            {check('Missing notes', p.showMissing, p.onShowMissing, 'Linked to, but not written yet')}
            {check('Imported library', p.showImported, p.onShowImported)}
            {check('Only notes with no links', p.onlyOrphans, p.onOnlyOrphans)}
            {p.growth && check('Timeline', p.growth.shown, p.growth.show, 'The days your knowledge grew, along the bottom')}
            {check('Flat map instead of 3D', p.flat, p.onFlat)}
          </div>

          <div className="cp-sep" />
          <div className="cp-field two">
            <label>
              <span className="cp-lab">Folder</span>
              <select aria-label="Folder" value={p.folder} onChange={(e) => p.onFolder(e.target.value)}>
                <option value="">All folders</option>
                {p.folders.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
            <label>
              <span className="cp-lab">Tag</span>
              <select aria-label="Tag" value={p.tag} onChange={(e) => p.onTag(e.target.value)}>
                <option value="">All tags</option>
                {p.tags.map((t) => <option key={t} value={t}>#{t}</option>)}
              </select>
            </label>
          </div>

          <div className="cp-sep" />
          <div className="cp-btns">
            <button className="cp-btn" aria-pressed={p.pathOn} onClick={() => { p.onPath(); close() }}>{p.pathOn ? 'Stop the path' : 'Trace a path'}</button>
            {p.growth && <button className="cp-btn" aria-pressed={p.growth.playing} onClick={() => { p.growth!.play(); close() }}>{p.growth.playing ? 'Pause' : 'Play its growth'}</button>}
            {p.firing && <button className="cp-btn" aria-pressed={p.firing.on} onClick={p.firing.toggle}>Simulated activity</button>}
          </div>
        </div>
      )}
    </Pop>
  )
}
