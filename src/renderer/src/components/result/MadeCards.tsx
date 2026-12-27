// Under an answer: what it made, with a picture of how it looked. One press puts it beside the chat.
import { memo, useMemo, useState } from 'react'
import { Check, PanelRight, TriangleAlert } from 'lucide-react'
import type { Shown } from '@shared/preview'
import { lookLine } from '@shared/look'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { useStagePick } from '../stage/Workspace'
import { growOut } from '../thing/grow'
import { showThing } from './engine'
import { CARDS, lookOf, madeIn, madeLine, type MadeThing } from './cards'
import { fixNow, tried } from './fix'
import { askToFix } from './LookChip'
import { KIND_ICON } from './Views'
import './made.css'

const NOTHING: Shown[] = []
const NONE: MadeThing[] = []

const lookFile = (m: MadeThing): string | undefined => m.at.look || (m.shown.kind === 'picture' && m.newest ? m.shown.full : '')
const ownFile = (m: MadeThing): string | undefined => (m.shown.kind === 'picture' && m.newest ? m.shown.full : undefined)

function Look({ m }: { m: MadeThing }) {
  const Icon = KIND_ICON[m.shown.kind]
  const file = lookFile(m)
  const [bad, setBad] = useState('')
  const own = ownFile(m)
  return (
    <span className="made-look" data-look={file && bad !== file ? '' : undefined} data-look-thing={file && bad !== file ? own || file : undefined} data-look-name={own ? undefined : m.shown.title}>
      {file && bad !== file
        ? <img key={file} src={`${api.fileUrl(file)}${m.at.look ? '' : `?v=${m.at.at}`}`} alt="" draggable={false} onError={() => setBad(file)} />
        : <Icon className="size-5" strokeWidth={1.6} aria-hidden />}
    </span>
  )
}

/** What the app found when it opened this version itself. Quiet when all is well. */
function Checked({ chatId, m, going, onFix }: { chatId: string; m: MadeThing; going: boolean; onFix(): void }) {
  // The app is having it repaired by itself.
  const repair = useStore((s) => s.chats.find((c) => c.id === chatId)?.repair)
  const found = lookOf(m)
  if (!found) return null
  const line = lookLine(found, m.shown.kind === 'document' || m.shown.kind === 'table')
  if (!found.length) return <span className="made-check" data-made-look="0"><Check aria-hidden strokeWidth={2.4} /><span>{line}</span></span>
  return (
    <span className="made-check made-bad" data-made-look={found.length}>
      <TriangleAlert aria-hidden strokeWidth={2} />
      <span>{line}</span>
      {!going && repair?.state !== 'active' && !tried(repair, m.at.at) && <button type="button" className="made-fix" onClick={onFix} title="The lead is sent to put it right, and the app opens it again">Fix it</button>}
    </span>
  )
}

function Card({ chatId, m, one, going, onOpen, onFix }: { chatId: string; m: MadeThing; one: boolean; going: boolean; onOpen(): void; onFix(): void }) {
  return (
    <div className={cn('made-card', one && 'made-one')} data-look-card>
      <button type="button" className="made-open" onClick={onOpen} data-made={m.shown.kind} aria-label={`Open ${m.shown.title}`} title={m.newest ? 'Open it beside the chat' : `Version ${m.shown.version} is the newest, and opens beside the chat`} />
      <Look m={m} />
      <span className="made-text">
        <span className="made-title">{m.shown.title}</span>
        {one && m.at.note && <span className="made-note">{m.at.note}</span>}
        <span className="made-line">{madeLine(m)}</span>
        <Checked chatId={chatId} m={m} going={going} onFix={onFix} />
      </span>
      <PanelRight aria-hidden className="made-go" strokeWidth={1.8} />
    </div>
  )
}

/** What was put on show between two moments. `to` is absent while the work goes on, `from` 0 when it is not known. */
export function useMade(chatId: string, from: number, to?: number, by?: string): MadeThing[] {
  const shown = useStore((s) => s.results[chatId]?.shown || NOTHING)
  return useMemo(() => (from && shown.length ? madeIn(shown, from, to ?? Number.MAX_SAFE_INTEGER, by) : NONE), [shown, from, to, by])
}

/** The things themselves, one beside the other. `within`: part of a card that has an edge of its own. `going`: the team is still at it. */
export function MadeList({ chatId, things, within, going }: { chatId: string; things: MadeThing[]; within?: boolean; going?: boolean }) {
  const pick = useStagePick()
  const open = (m: MadeThing): void => {
    growOut(ownFile(m) || lookFile(m))
    showThing(chatId, m.shown.id)
    pick('result')
  }
  const cards = things.slice(0, CARDS)
  const more = things.length - cards.length
  return (
    <div className={cn('made', within && 'made-within')} data-n={cards.length} data-made-row data-on-bench={going || undefined}>
      {cards.map((m) => <Card key={m.shown.id} chatId={chatId} m={m} one={cards.length === 1} going={!!going} onOpen={() => open(m)} onFix={() => void fixNow(chatId, () => void askToFix(chatId, m.shown))} />)}
      {more > 0 && <button type="button" className="made-more" onClick={() => pick('result')}>and {more} more</button>}
    </div>
  )
}

/** What is on show so far, while the work goes on. When it ends, the same things stand in the card that closes it (chat/FinishCard.tsx). */
export const Made = memo(function Made({ chatId, from, by }: { chatId: string; from: number; by?: string }) {
  const things = useMade(chatId, from, undefined, by)
  return things.length ? <MadeList chatId={chatId} things={things} going /> : null
})
