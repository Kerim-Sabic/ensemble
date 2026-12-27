// Changing an account's model from the screen: asked about first when an agent is in the middle of a long task.
import { costlyModelChange } from '@shared/details'
import type { Account } from '@shared/types'
import { isBusy, isWaiting, useStore } from '@/store'
import { api } from './util'

export function changeModel(account: Account, patch: { model?: string | null; effort?: string | null }): void {
  const s = useStore.getState()
  const apply = (): void => void s.run(api.updateAccount(account.id, patch))
  if (patch.model === undefined || (patch.model || '') === (account.model || '')) return apply()
  const used = Object.entries(s.agents).flatMap(([key, a]) => (key.endsWith(`:${account.id}`) && a && (isBusy(a) || isWaiting(a)) ? [a.context?.used || 0] : []))
  const body = costlyModelChange(account.name, Math.max(0, ...used))
  if (!body) return apply()
  s.setModal({ kind: 'confirm', title: `Change ${account.name}’s model now?`, body, action: 'Change it now', safe: true, back: s.modal?.kind === 'account' ? s.modal : undefined, run: apply })
}
