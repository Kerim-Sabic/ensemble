import { useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { Button } from '../ui'
import { decisionFor, exactTime, gaps, matchesPlayback, observe, overlaps, rangeLabel, sameRange, tracks, validRange, type Decision, type Inspection, type Range } from './inspection'
import type { Inspector } from './useInspection'

type Props = {
  inspector: Inspector
  duration: number
  records: Inspection[]
  save(record: Inspection): boolean
  jump(t: number): void
}

const verdicts = { accept: 'Accepted', 'needs changes': 'Needs changes', unverified: 'Unverified' }

export function InspectionReport({ inspector, duration, records, save, jump }: Props) {
  const { cut, span, choose, playback, running, verify, busy } = inspector
  const { reviewer: by, identify } = inspector
  const [writtenFor, setWrittenFor] = useState<Range>()
  const [picture, seen] = useState('')
  const [sound, heard] = useState('')
  const [cue, sync] = useState('')
  const [reason, explain] = useState('')
  const [verdict, decide] = useState<Decision['verdict']>('unverified')
  const [status, say] = useState('')
  if (!cut) return null
  const { timing, sha256 } = cut
  const existing = records.find(r => r.sha256 === sha256)
  const record: Inspection = existing ?? { sha256, observations: [] }
  const previous = decisionFor(record, cut, duration)
  const viewer = by.trim() || previous?.by || record.observations.at(-1)?.by || ''
  const missing = gaps(record, viewer, cut, duration)
  const expected = tracks(timing, duration)
  const valid = validRange(span, duration)
  const pictureHere = valid && overlaps(expected.picture, span)
  const soundHere = valid && !!expected.sound && overlaps(expected.sound, span)
  const canPair = !!timing?.hasAudio && !!expected.paired && overlaps(expected.paired, span) && matchesPlayback(playback, sha256, span, by)
  const draft = !!(picture.trim() || sound.trim() || cue.trim())
  const moved = draft && writtenFor && !sameRange(writtenFor, span)
  const observation = {
    by: by.trim(), at: Date.now(), span, picture: picture.trim(), sound: sound.trim(),
    ...(cue.trim() && canPair && playback ? { paired: { cue: cue.trim(), playback } } : {}),
  }
  const next = !moved && (!cue.trim() || canPair) ? observe(record, observation, cut, duration) : undefined
  const allowed = !!by.trim() && missing.complete
  const noStorage = 'Local storage is unavailable or full. Changes were not saved.'

  function clear() {
    setWrittenFor(undefined)
    seen('')
    heard('')
    sync('')
    say('')
  }

  function edit(set: (value: string) => void, value: string) {
    if (!draft) setWrittenFor(span)
    set(value)
    say('')
  }

  function select(range: Range) {
    choose(range)
    jump(range[0])
  }

  function addObservation() {
    if (!next) return
    void verify(() => {
      if (!save(next)) return say(noStorage)
      clear()
      choose(span)
      decide('unverified')
      say('Observation saved on this device.')
    })
  }

  function saveDecision() {
    const decision = { by: by.trim(), at: Date.now(), verdict, reason: reason.trim() }
    const proposed = { ...record, decision }
    if (!cut || draft || !decisionFor(proposed, cut, duration)) return
    void verify(() => {
      if (!save(proposed)) return say(noStorage)
      explain('')
      decide('unverified')
      say('Decision saved for this version.')
    })
  }

  return (
    <div className="cut-report min-h-0 overflow-y-auto px-4 pb-4 text-xs leading-relaxed text-ink-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold text-ink">Technical checks</h3>
        <span className="font-mono" title={'SHA-256 · ' + sha256}>SHA-256 · {sha256.slice(0, 12)}</span>
      </div>
      {!existing && !!records.length && <p className="mt-1 text-warn">Earlier feedback belongs to a different version of this file.</p>}
      <p className="mt-1 tabular-nums">Picture · {rangeLabel(expected.picture)}{timing?.presentation && ' · ' + timing.presentation.length + ' frames'}</p>
      <p className="tabular-nums">Sound · {!timing ? 'Track unknown' : expected.sound ? rangeLabel(expected.sound) : 'No track'}</p>
      {!timing ? <p className="mt-1 text-warn">Track details unavailable. Check local ffprobe support before accepting.</p>
        : <p className="mt-1">{!timing.presentation && 'Frame stepping unavailable. '}
          {(!timing.videoEnd || (timing.hasAudio && !timing.audioEnd)) && 'Unknown track ends use the player duration. '}
          Playback alone never confirms review.</p>}
      <fieldset className="mt-3 min-w-0 border-t border-line pt-3" disabled={busy || running}>
        <label className="block font-medium text-ink">Reviewer
          <input className="cut-field mt-1" value={by} disabled={draft} maxLength={80} placeholder="Your name" onChange={e => { identify(e.target.value); decide('unverified'); explain(''); say('') }} />
        </label>
        <div className="mt-3">
          <h3 className="break-words font-medium text-ink">Review gaps{viewer && ' · ' + viewer}</h3>
          {(['picture', 'sound', 'paired'] as const).map(k => {
            const ranges = missing[k]
            if (!expected[k]) return null
            return <div key={k} className="mt-1 flex flex-wrap items-center gap-x-2">
              <span>{k === 'paired' ? 'Together' : k === 'picture' ? 'Picture' : 'Sound'}</span>
              {!ranges.length ? <span className="text-ok">Covered</span> :
                <button type="button" className="inline-flex items-center text-[var(--link)] tabular-nums hover:underline"
                  disabled={!validRange(ranges[0], duration)} onClick={() => select(ranges[0])}>
                  {rangeLabel(ranges[0])}{ranges.length > 1 && ' + ' + (ranges.length - 1) + ' more'}<ChevronRight className="size-3" />
                </button>}
            </div>
          })}
        </div>
        <h3 className="mt-3 border-t border-line pt-3 font-semibold text-ink">Direct observations</h3>
        <p className="mb-2">{valid ? rangeLabel(span) : 'Invalid selection'} · {by.trim() ? 'Leave unchecked parts blank.' : 'Enter your name before reviewing.'}</p>
        {moved && <button className="mb-2 text-[var(--link)] underline" onClick={() => select(writtenFor)}>Return to your draft at {rangeLabel(writtenFor)}</button>}
        <label>What you saw
          <textarea className="cut-field" rows={2} maxLength={1000} value={picture} disabled={!by.trim() || moved || !pictureHere} onChange={e => edit(seen, e.target.value)} />
        </label>
        {expected.sound && <label>What you heard
          <textarea className="cut-field" rows={2} maxLength={1000} value={sound} disabled={!by.trim() || moved || !soundHere} onChange={e => edit(heard, e.target.value)} />
        </label>}
        {timing?.hasAudio && expected.paired && (canPair || cue ? <label>Sync evidence · describe a shared cue
          <textarea className="cut-field" rows={2} maxLength={1000} value={cue} disabled={moved} onChange={e => edit(sync, e.target.value)} />
        </label> : <p>For a paired observation, play the selection at 1× with sound and describe a shared cue.</p>)}
        {cue && !canPair && <p className="text-warn">Replay this range or clear the sync evidence.</p>}
        {cue && (!picture.trim() || !sound.trim()) && <p className="text-warn">Include both picture and sound observations for this cue.</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="soft" disabled={!next} onClick={addObservation}>Save observation</Button>
          {draft && <Button size="sm" variant="ghost" onClick={clear}>Clear</Button>}
        </div>
        {!!record.observations.length && <details className="mt-3">
          <summary className="cursor-pointer font-medium text-ink">Saved observations ({record.observations.length})</summary>
          {record.observations.map((o, i) => <div key={i} className="mt-2 break-words border-l-2 border-line pl-2">
            <button className="text-[var(--link)] hover:underline" onClick={() => select(o.span)}>{rangeLabel(o.span)}</button> · {o.by}
            {o.picture && <p>Picture · {o.picture}</p>}
            {o.sound && <p>Sound · {o.sound}</p>}
            {o.paired && <>
              <p>Paired at 1× · {o.paired.cue}</p>
              <p>Playback stopped at {exactTime(o.paired.playback.stoppedAt)} s · no frames dropped</p>
            </>}
          </div>)}
        </details>}
        <div className="mt-3 border-t border-line pt-3">
          <h3 className="font-semibold text-ink">Editorial decision</h3>
          {previous && !busy ? <p className="mt-1 break-words">
            <strong className="text-ink">{verdicts[previous.verdict]}{previous.verdict === 'accept' && !expected.sound && ' · picture only'}</strong> · {previous.by} · {previous.reason}
          </p> : <p>{busy ? 'Verifying file…' : 'No verified decision for this version.'}</p>}
          <select aria-label="Editorial decision" className="cut-field mt-2" value={verdict} onChange={e => decide(e.target.value as Decision['verdict'])}>
            <option value="unverified">Unverified</option>
            <option value="needs changes">Needs changes</option>
            <option disabled={!allowed} value="accept">{expected.sound ? 'Accept cut' : 'Accept picture only'}</option>
          </select>
          <label>Reason
            <textarea className="cut-field" rows={2} maxLength={1000} value={reason} onChange={e => explain(e.target.value)} />
          </label>
          {!allowed && <p>Acceptance needs a named reviewer and no remaining review gaps.</p>}
          {draft && <p>Save or clear your observation first.</p>}
          <Button className="mt-2" size="sm" variant="primary" disabled={!by.trim() || !reason.trim() || draft || (verdict === 'accept' && !allowed)} onClick={saveDecision}>Save decision</Button>
        </div>
      </fieldset>
      <p className="mt-2 flex items-center gap-1.5">
        <button className="inline-flex items-center gap-1 text-[var(--link)] hover:underline" disabled={busy || running} onClick={() => void verify(() => say('File version verified.'))}>
          <RotateCcw className="size-3" /> Recheck file
        </button> · Local only
      </p>
      <p>Editorial decisions never authorize release.</p>
      <p role="status" className="mt-1 font-medium text-ink">{busy ? 'Verifying current file…' : status}</p>
    </div>
  )
}
