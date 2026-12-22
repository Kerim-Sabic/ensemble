// One day of the library: what was new and where it came from, what changed, what was linked, moved or deleted. How a
// day is known is said once, quietly, where it is less than certain.
import { useMemo, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { ChevronLeft, ChevronRight, Layers, X } from 'lucide-react'
import { bulkWords, fromWords, storyOf, type TimeEvent, type TimeNote } from '@shared/cortex-time'
import { folderOf, titleOf } from '../../cortexStore'
import { capital, dateOf, dayGroups, dayIndex, longDate, midDate, stepActive, sureness, thereBy, type TimeModel } from './model'
import { OriginLink, StoryList } from './NoteStory'
import type { TimeHandle } from './useTime'

const SOME = 40

interface Props {
  model: TimeModel
  day: number
  playing: boolean
  /** The note selected in the brain, whose story is told on top. */
  selected: string | null
  handle: RefObject<TimeHandle | null>
  onOpen(path: string): void
  onDay(d: number | null): void
  onDate(day: string): void
}

export function DayPanel({ model: m, day, playing, selected, handle, onOpen, onDay, onDate }: Props) {
  const notes = m.notesOn.get(day) ?? []
  const events = m.eventsOn.get(day) ?? []
  const groups = useMemo(() => dayGroups(notes), [notes])
  const fresh = m.per[day].fresh
  const imported = notes.filter((n) => n.bulk !== undefined)
  const of = (kind: TimeEvent['kind']): TimeEvent[] => events.filter((e) => e.kind === kind)
  const changed = of('changed')
  const linked = of('linked')
  const cut = of('unlinked')
  const moved = of('moved')
  const gone = of('gone')
  const quiet = !notes.length && !events.length
  const before = m.active.filter((d) => d < day).pop()
  const after = m.active.find((d) => d > day)
  const story = useMemo(() => (selected ? storyOf(m.time, selected) : []), [m, selected])
  const isNow = day === m.days

  const row = (key: string, path: string, title: string, sub?: ReactNode, tag?: string): ReactNode => (
    <li key={key} className="ct-row" onMouseEnter={() => handle.current?.point(path)} onMouseLeave={() => handle.current?.point(null)}>
      <button onClick={() => onOpen(path)} onFocus={() => handle.current?.point(path)} onBlur={() => handle.current?.point(null)} title={`Open ${path}`}>
        <b>{title}</b>
        {tag && <small>{tag}</small>}
      </button>
      {sub}
    </li>
  )
  /** A note that is gone since: what happened to it, with nothing to open. */
  const lost = (key: string, title: string): ReactNode => <li key={key} className="ct-row ct-dead"><span><b>{title}</b><small>deleted since</small></span></li>
  const ends = (e: TimeEvent): string => `${e.title} → ${titleOf(e.to || '')}`
  const section = (name: string, kind: string, count: number, body: ReactNode): ReactNode =>
    count > 0 && (
      <section className="ct-sec" data-kind={kind}>
        <h3><i aria-hidden="true" />{name} <em className="tabular">{count.toLocaleString('en-US')}</em></h3>
        {body}
      </section>
    )

  return (
    <aside className="cp-panel ct-panel" role="complementary" aria-label={`What happened on ${longDate(dateOf(m, day))}`} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}>
      <div className="cp-head">
        <h2>
          {isNow ? 'Today' : longDate(dateOf(m, day))}
          <span className="cp-sub tabular">{isNow && m.time.away ? `${m.notesBy[day].toLocaleString('en-US')} here, ${m.time.away.toLocaleString('en-US')} not found` : isNow ? `${m.notesBy[day].toLocaleString('en-US')} notes and ${m.linksBy[day].toLocaleString('en-US')} links` : `${capital(thereBy(m, day))} by then${m.goneBy[day] ? `, ${m.goneBy[day].toLocaleString('en-US')} ${m.time.away ? 'not here now' : 'deleted since'}` : ''}`}</span>
        </h2>
        <button className="cp-icon" disabled={before === undefined || playing} onClick={() => onDay(stepActive(m, day, -1))} aria-label="The day before on which something happened" title="Earlier"><ChevronLeft /></button>
        <button className="cp-icon" disabled={after === undefined || playing} onClick={() => onDay(stepActive(m, day, 1))} aria-label="The next day on which something happened" title="Later"><ChevronRight /></button>
        <button className="cp-icon" onClick={() => onDay(null)} aria-label="Back to today" title="Back to today"><X /></button>
      </div>
      <div className="cp-body">
        {!isNow && <p className="ct-drawn">Drawn from the notes and links that are still here.</p>}
        {m.time.away && <p className="ct-drawn" data-warn>{m.time.away.toLocaleString('en-US')} {m.time.away === 1 ? 'note' : 'notes'} of this library cannot be found right now. A drive or a folder is away, was moved or was deleted: Ensemble can’t tell which. {m.time.away === 1 ? 'It still counts' : 'They still count'} on the days before.</p>}
        {m.time.hurt && day <= dayIndex(m, m.time.hurt) && <p className="ct-drawn" data-warn>Ensemble’s record of this library was damaged, noticed on {midDate(m.time.hurt)}. Changes, renames and deletions from before then may be missing.</p>}
        {selected && story.length > 0 && !playing && (
          <section className="ct-picked">
            <div><b>{titleOf(selected)}</b><button className="cp-btn sm" onClick={() => onOpen(selected)}>Open</button></div>
            <StoryList steps={story} onDay={onDate} onNote={onOpen} />
          </section>
        )}
        {quiet && (
          <div className="ct-none">
            <p>Nothing new on this day.</p>
            {before !== undefined && <button className="cp-btn sm" onClick={() => onDay(before)}>Go to {midDate(dateOf(m, before))}</button>}
          </div>
        )}
        {section('New', 'new', fresh, groups.map((g) => (
          <div key={g.key} className="ct-group">
            {g.origin && <OriginLink origin={g.origin} />}
            <Rows list={g.notes} key={`${day}:${g.key}`}>{(n) => row(n.path, n.path, n.title, undefined, [folderOf(n.path), fromWords(n)].filter(Boolean).join(' · '))}</Rows>
          </div>
        )))}
        {imported.length > 0 && <Imported key={`i${day}`} notes={imported} m={m} row={(n) => row(n.path, n.path, n.title, undefined, folderOf(n.path))} />}
        {section('Changed', 'changed', changed.length, <Rows key={day} list={changed}>{(e, i) => e.dead ? lost(`c${i}`, e.title) : row(`c${i}`, e.path, e.title, <OriginLink origin={e.origin} />, e.from === 'by' ? 'last change of its file' : e.from === 'note' ? 'the note gives this day' : undefined)}</Rows>)}
        {section('Linked', 'link', linked.length, <Rows key={day} list={linked}>{(e, i) => e.dead ? lost(`l${i}`, ends(e)) : row(`l${i}`, e.path, ends(e), <OriginLink origin={e.origin} />, e.toDead ? 'the other note was deleted since' : undefined)}</Rows>)}
        {section('Links removed', 'gone', cut.length, <Rows key={day} list={cut}>{(e, i) => e.dead ? lost(`u${i}`, ends(e)) : row(`u${i}`, e.path, ends(e))}</Rows>)}
        {section('Moved or renamed', 'moved', moved.length, <Rows key={day} list={moved}>{(e, i) => row(`m${i}`, e.path, e.title, undefined, `was ${e.was}`)}</Rows>)}
        {section('Deleted', 'gone', gone.length, <Rows key={day} list={gone}>{(e, i) => <li key={i} className="ct-row ct-dead"><span><b>{e.title}</b><small>{folderOf(e.path)}</small></span></li>}</Rows>)}
        {isNow && m.undated > 0 && <p className="ct-quiet">{m.undated.toLocaleString('en-US')} {m.undated === 1 ? 'note has' : 'notes have'} no usable date, so {m.undated === 1 ? 'it is' : 'they are'} only shown as of today.</p>}
        {!playing && <Sure m={m} />}
      </div>
    </aside>
  )
}

/** Long days show their first rows; the rest on request. */
function Rows<T>({ list, children }: { list: T[]; children(x: T, i: number): ReactNode }) {
  const [n, setN] = useState(SOME)
  return (
    <>
      <ul className="ct-rows">{list.slice(0, n).map(children)}</ul>
      {list.length > n && <button className="cp-more" onClick={() => setN(n + 200)}>Show {Math.min(200, list.length - n).toLocaleString('en-US')} more of {(list.length - n).toLocaleString('en-US')}</button>}
    </>
  )
}

function Imported({ notes, m, row }: { notes: TimeNote[]; m: TimeModel; row(n: TimeNote): ReactNode }) {
  const [open, setOpen] = useState(false)
  const why = [...new Set(notes.map((n) => n.bulk!))].map((b) => bulkWords(m.time.bulk[b]))
  return (
    <section className="ct-import">
      <Layers aria-hidden="true" />
      <div>
        {why.map((w) => <p key={w}>{w}</p>)}
        <button className="cp-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide them' : 'Show them'}</button>
      </div>
      {open && <Rows list={notes}>{(n) => row(n)}</Rows>}
    </section>
  )
}

function Sure({ m }: { m: TimeModel }) {
  const rows = useMemo(() => sureness(m.time), [m])
  return (
    <details className="ct-sure">
      <summary>How sure are these days?</summary>
      <ul>{rows.map((r) => <li key={r.text}><b className="tabular">{r.notes.toLocaleString('en-US')}</b> {r.text}</li>)}</ul>
      <p>
        {m.time.since ? `Ensemble notices renames, deletions and new links itself since ${midDate(m.time.since)}. ` : ''}
        A link without a known day appears once both of its notes are there. A part of the brain gains its colour as its notes arrive.
        {m.unsureTo > 1 ? ` “At least” is said of days on which there may have been more notes that are gone now${m.time.mixed ? ', or on which a deleted note may be one that is here under another name' : ''}.` : ''}
        {m.time.cut ? ` The record is full: up to ${midDate(m.time.cut)} it no longer has every change.` : ''}
        {m.time.later ? ` ${m.time.later.toLocaleString('en-US')} ${m.time.later === 1 ? 'entry is' : 'entries are'} from later than this computer’s clock and ${m.time.later === 1 ? 'is' : 'are'} left out until then.` : ''}
        {m.time.chats === 'not yet' ? ' Your chats are still being looked through for where notes came from.' : ''}
      </p>
    </details>
  )
}
