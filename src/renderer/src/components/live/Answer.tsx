// An agent waits for the person: the card that answers it, and the status line that carries the answer where no card
// is on screen. Which of them is drawn is decided in one place (lib/stage.ts, askPlace), so the buttons exist once.

import { Hand } from 'lucide-react'
import { accentVars } from '@/lib/util'
import { useStore } from '@/store'
import { askWords } from '@/lib/stage'
import { plainAsk } from '@shared/plain-ask'
import { keyAskOf, keysMissing } from '@shared/key-words'
import { Button } from '../ui'
import { fitsOneLine, PermissionAnswers, PermissionCard, QuestionCard, SignInCard } from '../chat/Cards'
import { askLine, goToAsk, useAsk, useAskPlace, type Asked } from './asks'
import './live.css'

/** The card itself, wherever it is put. */
export function AnswerCard({ chatId, accountId, item }: { chatId: string; accountId: string; item: Asked }) {
  const account = useStore((s) => s.members[accountId])
  return (
    <div style={accentVars(account?.accent)}>
      {item.kind === 'permission' ? <PermissionCard item={item} chatId={chatId} about /> : item.kind === 'question' ? <QuestionCard item={item} accountId={accountId} /> : <SignInCard item={item} chatId={chatId} accountId={accountId} />}
    </div>
  )
}

/** The status line when neither a chat nor the agents' windows are on screen: what waits, and the answer to it. */
export function NeedLine({ chatId }: { chatId: string }) {
  const ask = useAsk(chatId)
  const place = useAskPlace(ask?.accountId)
  if (!ask || place !== 'line') return null
  const { item } = ask
  const root = useStore.getState().chats.find((c) => c.id === chatId)?.cwd
  const plain = item.kind === 'permission' ? plainAsk(item.toolName, item.input, root ? [root] : []) : undefined
  // What it would do was tried on a copy: that is what the line says, and the card has it whole beside the command.
  const would = item.kind === 'permission' ? item.would : undefined
  const direct = item.kind === 'permission' && !would && fitsOneLine(item, plain!)
  // Sure of it: in words. Otherwise the command itself, and answered here only when all of it is in the line.
  const command = !would && plain && !plain.sure && plain.of === 'command' ? plain.exact : ''
  const says = would || command || (plain?.sure ? plain.says : askLine(item))
  // A key that is not in the safe yet: there is a box for it on the card, and nowhere else.
  const typeIn = item.kind === 'permission' && keysMissing(keyAskOf(item.toolName, item.input)).length > 0
  return (
    <div className="ld-need" role="status">
      <Hand aria-hidden className="size-4 shrink-0 text-warn" strokeWidth={2} />
      <span className="ld-need-words">
        <b>{askWords(ask.name, item.kind)}</b>
        <span className={command ? 'font-mono text-[11.5px]' : undefined} title={plain?.exact || says}>{says}</span>
        {ask.more > 0 && <span>and {ask.more} more waiting</span>}
      </span>
      <span className="ld-need-acts">
        {direct && <PermissionAnswers key={item.id} item={item} />}
        <Button size="sm" variant={direct ? 'ghost' : 'primary'} onClick={() => goToAsk(chatId, ask)}>
          {direct ? 'Show' : item.kind === 'question' ? 'Answer' : item.kind === 'signin' ? 'Sign in' : typeIn ? 'Type it in' : 'Review'}
        </Button>
      </span>
    </div>
  )
}
