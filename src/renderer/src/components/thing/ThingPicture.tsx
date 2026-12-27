import { useState } from 'react'
import type { SheetLine, Thing } from '@shared/thing'
import { thingWords } from '@shared/thing'
import { api, baseName, cn } from '@/lib/util'
import { KIND_ICON } from '../result/Views'
import './thing.css'

// A thing as it looks, wherever it is shown: the small still picture of a page, a program or a picture, the first lines
// of a document, the first rows of a table, a film's first frame. Never the live page: only the stage opens that, so a
// page gets no more rights by being shown in more places. There is always something to see, never an empty frame.

/** What stands for a thing when it is shown large or goes to its place: the picture or film itself, otherwise how it looked. */
export const largeOf = (t: Thing, bad = ''): { path?: string; own: boolean } => {
  const looks = t.looks.filter((l) => l !== bad)
  const own = t.full && t.full !== bad && ((t.kind === 'picture' && looks.length === 1) || t.kind === 'video') ? t.full : undefined
  return { path: own || looks[0], own: !!own }
}

export function Sheet({ lines, className }: { lines: SheetLine[]; className?: string }) {
  return (
    <span className={cn('th-sheet', className)}>
      {lines.map((l, i) => <span key={i} data-t={l.t}>{l.s}</span>)}
    </span>
  )
}

function Rows({ rows, count }: { rows: string[][]; count?: number }) {
  const [head, ...body] = rows
  return (
    <span className="th-table">
      <span className="th-row" data-head>{head.map((c, i) => <span key={i}>{c}</span>)}</span>
      {body.map((r, n) => <span key={n} className="th-row">{head.map((_, i) => <span key={i}>{r[i] || ''}</span>)}</span>)}
      {count !== undefined && count > body.length && <span className="th-count">{count.toLocaleString()} rows</span>}
    </span>
  )
}

/** `size`: 'lead' is read, 'small' and 'tiny' are recognised. */
export function ThingPicture({ thing, size = 'small', className }: { thing: Thing; size?: 'lead' | 'small' | 'tiny'; className?: string }) {
  const [bad, setBad] = useState('')
  const looks = thing.looks.filter((l) => l !== bad).slice(0, size === 'tiny' ? 1 : 4)
  const film = thing.kind === 'video' && thing.full && thing.full !== bad ? thing.full : ''
  const Icon = thing.kind === 'change' || thing.kind === 'answer' ? null : KIND_ICON[thing.kind]
  const { path: large, own } = largeOf(thing, bad)
  const what = looks.length ? 'look' : film ? 'film' : thing.table ? 'table' : thing.sheet?.length && size !== 'tiny' ? 'sheet' : 'name'
  return (
    <span className={cn('th-pic', className)} data-size={size} data-shows={what} data-kind={thing.kind} data-look-thing={large} data-look-name={large && !own ? (thing.shownId ? thing.name : thing.headline) : undefined} role="img" aria-label={thingWords(thing)}>
      {what === 'look' ? (
        <span className="th-looks" data-n={looks.length}>
          {looks.map((l) => <img key={l} src={api.fileUrl(l)} alt="" draggable={false} decoding="async" onError={() => setBad(l)} />)}
        </span>
      ) : what === 'film' ? (
        <video src={`${api.fileUrl(film)}#t=0.5`} muted preload="metadata" tabIndex={-1} onError={() => setBad(film)} />
      ) : what === 'table' && size !== 'tiny' ? (
        <Rows {...thing.table!} />
      ) : what === 'sheet' ? (
        <Sheet lines={thing.sheet!} />
      ) : (
        <span className="th-name">
          {Icon ? <Icon aria-hidden strokeWidth={1.6} /> : <span className="th-lines" aria-hidden><i /><i /><i /></span>}
          {size !== 'tiny' && <span>{thing.full ? baseName(thing.full) : thing.name}</span>}
        </span>
      )}
    </span>
  )
}
