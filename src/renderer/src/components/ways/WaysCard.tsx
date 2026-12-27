// The versions in the chat: small, and there for as long as the chat is. One press opens one whole again, to take it later.
import { memo } from 'react'
import { waysOpen, waysTitle } from '@shared/ways'
import { api } from '@/lib/util'
import { Do, Foot, Sheet } from '../iui/kit'
import { lineOf, openWays, takenOf, type WaysItem } from './state'
import './ways.css'

export const WaysCard = memo(function WaysCard({ item, chatId }: { item: WaysItem; chatId: string }) {
  const taken = takenOf(item)
  const open = waysOpen(item)
  return (
    <div className="my-3" data-fork="ways">
      <Sheet title={item.question} label="Versions to choose from">
        <div className="ways-small" data-n={item.options.length}>
          {item.options.map((o, i) => (
            <button key={o.label} type="button" title={lineOf(item, i)} aria-label={`Open version ${i + 1}: ${lineOf(item, i)}`} data-taken={taken === i || undefined} onClick={() => openWays(chatId, item, i)}>
              <span className="ways-thumb">{o.picture ? <img src={api.fileUrl(o.picture)} alt="" loading="lazy" /> : null}</span>
              <span className="ways-num">{i + 1}{taken === i ? ' · Taken' : ''}</span>
            </button>
          ))}
        </div>
        <Foot action={<Do onClick={() => openWays(chatId, item)}>Side by side</Do>}>
          {open ? `${waysTitle(item)}.` : `${waysTitle(item)}${item.ways?.file ? `, in the project as ${item.ways.file}` : ''}. The others stay here.`}
        </Foot>
      </Sheet>
    </div>
  )
})
