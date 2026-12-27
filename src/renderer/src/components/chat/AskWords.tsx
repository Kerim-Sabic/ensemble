// What an approval says (10.0). When the app is sure of every part of the call it says in its own words what will happen,
// and the exact call is one press away. When it is not, it says so, and the exact call stands first and in full. What the
// asker says it is for comes after that, as its reason: words, not a fact.

import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Item } from '@shared/types'
import { plainAsk, type PlainAsk } from '@shared/plain-ask'
import { purposeOf } from '@shared/tools'
import { cn } from '@/lib/util'
import { useStore } from '@/store'
import { useThing } from '../home/things'
import { useStage } from '../stage/state'
import { ThingPicture } from '../thing/ThingPicture'
import './ask-words.css'

type Permission = Extract<Item, { kind: 'permission' }>

/** Where the project of a chat is. A string, so that a card is drawn again only when it is another folder. */
const useRoot = (chatId?: string): string => useStore((s) => (chatId ? s.chats.find((c) => c.id === chatId)?.cwd || '' : ''))

export function usePlainAsk(item: Permission, chatId?: string): PlainAsk {
  const root = useRoot(chatId)
  return useMemo(() => plainAsk(item.toolName, item.input, root ? [root] : []), [item.toolName, item.input, root])
}

const NAMED: Record<PlainAsk['of'], string> = { command: 'the exact command', path: 'the whole path', address: 'the exact address', words: 'the exact words', call: 'the exact call' }

/** The call itself, all of it: a long one scrolls, and the box says so by its cut edge. */
function Exact({ text }: { text: string }) {
  return <pre className="ask-exact selectable" tabIndex={0} aria-label="Exactly what it would do">{text}</pre>
}

export function AskWords({ item, chatId }: { item: Permission; chatId?: string }) {
  const [open, setOpen] = useState(false)
  const ask = usePlainAsk(item, chatId)
  const own = purposeOf(item.input)
  const reason = own || item.detail || ''
  const would = item.would && <p className="ask-would selectable"><span>Tried on a copy:</span> {item.would}</p>
  const why = reason && <p className="ask-why selectable">{own ? 'Its reason: ' : ''}{reason}</p>
  if (ask.sure) {
    const at = item.title.indexOf(' wants to ')
    return (
      <div className="ask-words" data-sure>
        <p className="ask-who">{at > 0 ? `${item.title.slice(0, at)} wants to` : 'Needs your OK to'}</p>
        <p className="ask-says selectable">{ask.says}</p>
        {would}
        {ask.note && <p className="ask-note">{ask.note}</p>}
        {why}
        <button type="button" className="ask-open" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide' : 'Show'} {NAMED[ask.of]}
          <ChevronDown className={cn('size-3.5', open && 'rotate-180')} />
        </button>
        {open && <Exact text={ask.exact} />}
      </div>
    )
  }
  return (
    <div className="ask-words" data-unsure>
      <p className="ask-says selectable">{item.title}</p>
      {would}
      {ask.exact && (
        <>
          <p className="ask-note">{ask.note || (item.would ? 'The command, word for word:' : ask.of === 'command' ? 'Ensemble cannot tell for sure what this command does. Word for word:' : 'Ensemble cannot tell for sure what this does. Word for word:')}</p>
          <Exact text={ask.exact} />
        </>
      )}
      {why}
    </div>
  )
}

/** The thing it is about, beside the question: where the stage is not on screen with it. */
export function AskThing({ chatId }: { chatId: string }) {
  const beside = useStage((s) => s.both)
  const thing = useThing(beside ? '' : chatId)
  if (beside || !thing || !(thing.looks.length || thing.table || thing.sheet?.length)) return null
  return (
    <figure className="ask-thing">
      <ThingPicture thing={thing} />
      <figcaption>{thing.shownId ? thing.name : thing.headline}</figcaption>
    </figure>
  )
}
