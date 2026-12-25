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
const NONE: MadeThing[] = []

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

/** What was put on show between two moments. `to` is absent while the work goes on, `from` 0 when it is not known. */
export function useMade(chatId: string, from: number, to?: number, by?: string): MadeThing[] {
  const shown = useStore((s) => s.results[chatId]?.shown || NOTHING)
  return useMemo(() => (from && shown.length ? madeIn(shown, from, to ?? Number.MAX_SAFE_INTEGER, by) : NONE), [shown, from, to, by])
}

/** The things themselves, one beside the other. `within`: part of a card that has an edge of its own. */
export function MadeList({ chatId, things, within }: { chatId: string; things: MadeThing[]; within?: boolean }) {
  const pick = useStagePick()
  const open = (m: MadeThing): void => {
    showThing(chatId, m.shown.id)
    pick('result')
  }
  const cards = things.slice(0, CARDS)
  const more = things.length - cards.length
  return (
    <div className={cn('made', within && 'made-within')} data-n={cards.length} data-made-row>
      {cards.map((m) => <Card key={m.shown.id} m={m} one={cards.length === 1} onOpen={() => open(m)} />)}
      {more > 0 && <button type="button" className="made-more" onClick={() => pick('result')}>and {more} more</button>}
    </div>
  )
}

/** What is on show so far, while the work goes on. When it ends, the same things stand in the card that closes it (chat/FinishCard.tsx). */
export const Made = memo(function Made({ chatId, from, by }: { chatId: string; from: number; by?: string }) {
  const things = useMade(chatId, from, undefined, by)
  return things.length ? <MadeList chatId={chatId} things={things} /> : null
})
