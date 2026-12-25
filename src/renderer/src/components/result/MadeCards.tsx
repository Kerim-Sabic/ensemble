// Under an answer: what it made, with a picture of how it looked. One press puts it beside the chat.
import { memo, useMemo, useState } from 'react'
import { Check, PanelRight, TriangleAlert } from 'lucide-react'
import type { Shown } from '@shared/preview'
import { lookLine } from '@shared/look'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { useStagePick } from '../stage/Workspace'
import { showThing } from './engine'
import { CARDS, lookOf, madeIn, madeLine, type MadeThing } from './cards'
import { askToFix } from './LookChip'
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

/** What the app found when it opened this version itself. Quiet when all is well. */
function Checked({ m, going, onFix }: { m: MadeThing; going: boolean; onFix(): void }) {
  const found = lookOf(m)
  if (!found) return null
  const line = lookLine(found)
  if (!found.length) return <span className="made-check" data-made-look="0"><Check aria-hidden strokeWidth={2.4} /><span>{line}</span></span>
  return (
    <span className="made-check made-bad" data-made-look={found.length}>
      <TriangleAlert aria-hidden strokeWidth={2} />
      <span>{line}</span>
      {!going && <button type="button" className="made-fix" onClick={onFix} title="Puts a request in your message. You send it.">Fix</button>}
    </span>
  )
}

function Card({ m, one, going, onOpen, onFix }: { m: MadeThing; one: boolean; going: boolean; onOpen(): void; onFix(): void }) {
  return (
    <div className={cn('made-card', one && 'made-one')}>
      <button type="button" className="made-open" onClick={onOpen} data-made={m.shown.kind} aria-label={`Open ${m.shown.title}`} title={m.newest ? 'Open it beside the chat' : `Version ${m.shown.version} is the newest, and opens beside the chat`} />
      <Look m={m} />
      <span className="made-text">
        <span className="made-title">{m.shown.title}</span>
        {one && m.at.note && <span className="made-note">{m.at.note}</span>}
        <span className="made-line">{madeLine(m)}</span>
        <Checked m={m} going={going} onFix={onFix} />
      </span>
      <PanelRight aria-hidden className="made-go" strokeWidth={1.8} />
    </div>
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
      {cards.map((m) => <Card key={m.shown.id} m={m} one={cards.length === 1} going={to === undefined} onOpen={() => open(m)} onFix={() => void askToFix(chatId, m.shown)} />)}
      {more > 0 && <button type="button" className="made-more" onClick={() => pick('result')}>and {more} more</button>}
    </div>
  )
})
