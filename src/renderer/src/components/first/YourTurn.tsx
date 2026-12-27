// One line in somebody's very first chat, once its first result is there: now change something yourself. After they did,
// it says so once, and offers what helps with larger work: the other accounts found on this computer. Then it is gone.
import { memo, useEffect, useState } from 'react'
import { Hand, X } from 'lucide-react'
import type { AccountCandidate } from '@shared/types'
import { accountName, cannotWork } from '@shared/first'
import { agentKey, isBusy, leadOf, useStore } from '@/store'
import { api } from '@/lib/util'
import { endFirst, firstTurn, turnOf } from './turn'

export const YourTurn = memo(function YourTurn({ chatId }: { chatId: string }) {
  const [on, setOn] = useState(() => firstTurn() === chatId)
  const run = useStore((s) => s.run)
  const busy = useStore((s) => on && Object.values(s.agents).some((a) => a.chatId === chatId && isBusy(a)))
  // The button beside the page that lets them point at it, by the words it carries.
  const press = useStore((s) => {
    const step = on ? s.things[chatId]?.step : undefined
    return step?.do === 'change' && s.results[chatId]?.shown.some((x) => x.kind === 'page' || x.kind === 'app') ? step.label : ''
  })
  const said = useStore((s) => {
    const lead = on ? leadOf(s, chatId) : undefined
    const rows = (lead && s.items[agentKey(chatId, lead.id)]) || []
    let asks = 0
    let done = 0
    for (const r of rows) if (r.kind === 'user' && !r.withdrawn && !r.unsent) asks++; else if (r.kind === 'turn' && r.status === 'done') done++
    return `${asks}/${done}`
  })
  const [asks, done] = said.split('/').map(Number)
  const turn = turnOf({ first: on, busy, answered: done >= asks && done > 0, asks })
  const [more, setMore] = useState<AccountCandidate[]>([])
  useEffect(() => {
    if (turn !== 'changed') return
    let live = true
    void api.discoverAccounts().then((l) => { if (live) setMore(l.filter((c) => c.signedIn && !cannotWork(c))) }, () => undefined)
    return () => { live = false }
  }, [turn])
  const end = (): void => { endFirst(); setOn(false) }
  // They went on by themselves: they know how it works.
  useEffect(() => { if (on && asks > 2) end() })
  if (turn === 'none') return null
  const add = async (): Promise<void> => {
    end()
    for (const c of more) await run(api.addAccount({ name: more.filter((x) => x.provider === c.provider).length > 1 ? c.suggestedName : accountName(c), provider: c.provider, configDir: c.configDir }))
  }
  return (
    <div className="ws-side mx-auto w-full max-w-[820px] px-7 pb-1.5" data-your-turn={turn}>
      <div className="your-turn" role="status">
        <Hand aria-hidden size={15} className="shrink-0" />
        <span className="min-w-0 flex-1">
          {turn === 'change'
            ? press ? <><b>Your turn.</b> Press <b>{press}</b> above the page and click what should be different. Or say it below.</> : <><b>Your turn.</b> Say below what should be different, for example “shorter” or “friendlier”.</>
            : more.length ? <><b>That is how it works.</b> {more.length === 1 ? `${accountName(more[0])} is also signed in on this computer` : `${more.length} more accounts are signed in on this computer`} and can help with larger work.</> : <><b>That is how it works.</b> Ask for anything else the same way.</>}
        </span>
        {turn === 'changed' && more.length > 0 && <button type="button" className="your-turn-act" onClick={() => void add()}>{more.length === 1 ? 'Add it' : 'Add them'}</button>}
        <button type="button" className="your-turn-x" aria-label="Hide this" onClick={end}><X size={14} /></button>
      </div>
    </div>
  )
})
