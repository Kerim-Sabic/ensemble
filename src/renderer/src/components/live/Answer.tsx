// An agent waits for the person: the card that answers it, and the status line that carries the answer where no card
// is on screen. Which of them is drawn is decided in one place (lib/stage.ts, askPlace), so the buttons exist once.

import { Hand } from 'lucide-react'
import { accentVars } from '@/lib/util'
import { useStore } from '@/store'
import { askWords } from '@/lib/stage'
import { Button } from '../ui'
import { fitsOneLine, PermissionAnswers, PermissionCard, QuestionCard, SignInCard } from '../chat/Cards'
import { askLine, goToAsk, useAsk, useAskPlace, type Asked } from './asks'
import './live.css'

/** The card itself, wherever it is put. */
export function AnswerCard({ chatId, accountId, item }: { chatId: string; accountId: string; item: Asked }) {
  const account = useStore((s) => s.members[accountId])
  return (
    <div style={accentVars(account?.accent)}>
      {item.kind === 'permission' ? <PermissionCard item={item} /> : item.kind === 'question' ? <QuestionCard item={item} accountId={accountId} /> : <SignInCard item={item} chatId={chatId} accountId={accountId} />}
    </div>
  )
}

/** The status line when neither a chat nor the agents' windows are on screen: what waits, and the answer to it. */
export function NeedLine({ chatId }: { chatId: string }) {
  const ask = useAsk(chatId)
  const place = useAskPlace(ask?.accountId)
  if (!ask || place !== 'line') return null
  const { item } = ask
  const command = item.kind === 'permission' && item.input && typeof item.input === 'object' ? (item.input as { command?: unknown }).command : undefined
  const direct = item.kind === 'permission' && fitsOneLine(item)
  return (
    <div className="ld-need" role="status">
      <Hand aria-hidden className="size-4 shrink-0 text-warn" strokeWidth={2} />
      <span className="ld-need-words">
        <b>{askWords(ask.name, item.kind)}</b>
        <span className={typeof command === 'string' ? 'font-mono text-[11.5px]' : undefined} title={typeof command === 'string' ? command : askLine(item)}>
          {typeof command === 'string' ? command : askLine(item)}
        </span>
        {ask.more > 0 && <span>and {ask.more} more waiting</span>}
      </span>
      <span className="ld-need-acts">
        {direct && <PermissionAnswers key={item.id} item={item} />}
        <Button size="sm" variant={direct ? 'ghost' : 'primary'} onClick={() => goToAsk(chatId, ask)}>
          {direct ? 'Show' : item.kind === 'question' ? 'Answer' : item.kind === 'signin' ? 'Sign in' : 'Review'}
        </Button>
      </span>
    </div>
  )
}
