import type { Account } from '@shared/types'
import { useStore } from '@/store'
import { EFFORT_HINT, PERSISTENT, api, effortLabel } from '@/lib/util'
import { MenuStrip } from './ui'

/** Every effort of a model side by side, inside a menu: one click sets it, and the menu stays open so the change is seen. */
export function EffortStrip({ efforts, value, onPick }: { efforts: string[]; value: string; onPick(effort: string | null): void }) {
  return (
    <MenuStrip
      label="Effort"
      value={value}
      options={['', ...efforts].map((e) => ({ value: e, label: e === 'xhigh' ? 'Extra' : e ? effortLabel(e) : 'Default', says: e ? effortLabel(e) : 'Default' }))}
      onPick={(v) => onPick(v || null)}
      className="mx-1.5"
    />
  )
}

/** What the effort that is set means, in one line. */
export const effortSays = (effort: string | null | undefined, missing: string | null, model: string): string =>
  missing ? `${effortLabel(missing)} is kept, but ${model} does not offer it: it runs at its default` : effort ? `${effortLabel(effort)}: ${EFFORT_HINT[effort] || 'as its provider describes it'}` : 'The model’s usual effort'

const FAMILY: Record<string, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok' }

/** With several accounts of one kind: the effort of this one for all of them, instead of opening each. */
export function useEffortForAll(account: Account | undefined): { label: string; set(): void } | null {
  const accounts = useStore((s) => s.accounts)
  const run = useStore((s) => s.run)
  if (!account) return null
  const alike = accounts.filter((a) => a.provider === account.provider && a.enabled && !a.spawned)
  const others = alike.filter((a) => a.id !== account.id && (a.effort || null) !== (account.effort || null))
  // Persistent has to be offered by each account's own model, so it is chosen one by one.
  if (!others.length || account.effort === PERSISTENT) return null
  return {
    label: `Use ${account.effort ? effortLabel(account.effort) : 'the default'} effort on all ${alike.length} ${FAMILY[account.provider] || ''} accounts`,
    set: () => void run(Promise.all(others.map((a) => api.updateAccount(a.id, { effort: account.effort || null })))),
  }
}
