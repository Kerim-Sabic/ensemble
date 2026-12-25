// Under an answer: what it made, with a picture of how it looked. One press puts it beside the chat.
import { memo, useMemo, useState } from 'react'
import { PanelRight } from 'lucide-react'
import type { Shown } from '@shared/preview'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { useStagePick } from '../stage/Workspace'
import { showThing } from './engine'
import { CARDS, madeIn, madeLine, type MadeThing } from './cards'
import { KIND_ICON } from './Views'
import './made.css'

const NOTHING: Shown[] = []

function Look({ m }: { m: MadeThing }) {
  const Icon = KIND_ICON[m.shown.kind]
  const file = m.at.look || (m.shown.kind === 'picture' && m.newest ? m.shown.full : '')
  const [bad, setBad] = useState('')
  return (
    <span className="made-look" data-look={file && bad !== file ? '' : undefined}>
      {file && bad !== file
        ? <img key={file} src={`${api.fileUrl(file)}${m.at.look ? '' : `?v=${m.at.at}`}`} alt="" draggable={false} onError={() => setBad(file)} />
        : <Icon className="size-5" strokeWidth={1.6} aria-hidden />}
    </span>
  )
}

function Card({ m, one, onOpen }: { m: MadeThing; one: boolean; onOpen(): void }) {
  return (
    <button type="button" className={cn('made-card', one && 'made-one')} onClick={onOpen} data-made={m.shown.kind} title={m.newest ? 'Open it beside the chat' : `Version ${m.shown.version} is the newest, and opens beside the chat`}>
      <Look m={m} />
      <span className="made-text">
        <span className="made-title">{m.shown.title}</span>
        {one && m.at.note && <span className="made-note">{m.at.note}</span>}
        <span className="made-line">{madeLine(m)}</span>
      </span>
      <PanelRight aria-hidden className="made-go" strokeWidth={1.8} />
    </button>
  )
}

/** What was put on show between two moments. `to` is absent while the work goes on. */
export const Made = memo(function Made({ chatId, from, to, by }: { chatId: string; from: number; to?: number; by?: string }) {
  const shown = useStore((s) => s.results[chatId]?.shown || NOTHING)
  const pick = useStagePick()
  const things = useMemo(() => (from ? madeIn(shown, from, to ?? Number.MAX_SAFE_INTEGER, by) : []), [shown, from, to, by])
  if (!things.length) return null
  const open = (m: MadeThing): void => {
    showThing(chatId, m.shown.id)
    pick('result')
  }
  const cards = things.slice(0, CARDS)
  const more = things.length - cards.length
  return (
    <div className="made" data-n={cards.length} data-made-row>
      {cards.map((m) => <Card key={m.shown.id} m={m} one={cards.length === 1} onOpen={() => open(m)} />)}
      {more > 0 && <button type="button" className="made-more" onClick={() => pick('result')}>and {more} more</button>}
    </div>
  )
})
