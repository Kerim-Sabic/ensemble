import { useMemo } from 'react'
import { adviseModel, budgetOf, modelForTier } from '@shared/budget'
import { leadOf, useStore } from '@/store'
import { MenuItem, MenuLabel } from '../../ui'
import { Orb } from '../../Orb'

export function LeadHint() {
  const smart = useStore((s) => s.settings.smartModels)
  const accounts = useStore((s) => s.accounts)
  const usage = useStore((s) => s.usage)
  const statuses = useStore((s) => s.statuses)
  const usual = useStore((s) => leadOf(s, null, true))
  const draftLead = useStore((s) => s.draftLead)
  const setDraftLead = useStore((s) => s.setDraftLead)
  const hint = useMemo(() => {
    // This hint is about the strongest Claude model's own allowance, which only Claude plans meter.
    if (!smart || !usual || usual.provider !== 'claude' || usual.model) return null
    const mine = budgetOf(usage[usual.id])
    const advice = adviseModel(mine, 'lead')
    if (!advice || advice.tier === 'top') return null
    const better = accounts
      .filter((a) => a.enabled && a.id !== usual.id && a.provider === 'claude' && !a.model && statuses[a.id]?.state === 'ready')
      .map((a) => ({ a, b: budgetOf(usage[a.id]) }))
      .filter((x) => adviseModel(x.b, 'lead')?.tier === 'top' && x.b.weekly?.pace !== 'out' && x.b.weekly?.pace !== 'save' && x.b.session?.pace !== 'out')
      .sort((x, y) => (y.b.top?.left ?? 0) - (x.b.top?.left ?? 0))[0]
    if (!better) return null
    const models = statuses[usual.id]?.models || []
    return { other: better.a, left: better.b.top?.left, top: modelForTier(models, 'top')?.label || mine.top?.label || 'the strongest model', now: modelForTier(models, advice.tier)?.label || 'a lesser model', mine: mine.top?.left }
  }, [smart, usual, accounts, usage, statuses])
  if (!hint || !usual) return null
  const picked = draftLead === hint.other.id
  return <>
    <MenuLabel>Lead this chat</MenuLabel>
    <MenuItem icon={<Orb account={picked ? usual : hint.other} size={15} />} onSelect={() => setDraftLead(picked ? null : hint.other.id)}
      hint={picked ? usual.name + ' on ' + hint.now : hint.top + (hint.left !== undefined ? ' · ' + Math.round(hint.left * 100) + '% left' : '')}>
      {picked ? 'Keep ' + usual.name : 'Let ' + hint.other.name + ' lead'}
    </MenuItem>
  </>
}
