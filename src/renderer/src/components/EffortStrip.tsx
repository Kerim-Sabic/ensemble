import { DropdownMenu } from 'radix-ui'
import type { Account } from '@shared/types'
import { useStore } from '@/store'
import { EFFORT_HINT, PERSISTENT, api, cn, effortLabel } from '@/lib/util'

/** Every effort of a model side by side, inside a menu: one click sets it, and the menu stays open so the change is seen. */
export function EffortStrip({ efforts, value, onPick }: { efforts: string[]; value: string; onPick(effort: string | null): void }) {
  return (
    <DropdownMenu.RadioGroup
      aria-label="Effort"
      value={value}
      onValueChange={(v) => onPick(v || null)}
      // A menu knows only up and down; these stand in a row.
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!step) return
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitemradio]')]
        all[all.indexOf(document.activeElement as HTMLElement) + step]?.focus()
        e.preventDefault()
        e.stopPropagation()
      }}
      className="mx-1.5 flex gap-px rounded-[9px] bg-surface-2 p-0.5 shadow-[inset_0_0_0_1px_var(--line)]"
    >
      {['', ...efforts].map((e) => (
        <DropdownMenu.RadioItem
          key={e}
          value={e}
          aria-label={e ? effortLabel(e) : 'Default'}
          onSelect={(ev) => ev.preventDefault()}
          className={cn(
            'flex h-7 min-w-0 flex-auto cursor-default items-center justify-center rounded-[7px] px-1.5 text-[11.5px] text-ink-2 outline-none',
            'data-[highlighted]:bg-hover data-[highlighted]:text-ink data-[highlighted]:shadow-[inset_0_0_0_1px_var(--line-2)]',
            'data-[state=checked]:bg-ink data-[state=checked]:font-medium data-[state=checked]:text-inverse',
          )}
        >
          {e === 'xhigh' ? 'Extra' : e ? effortLabel(e) : 'Default'}
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  )
}

/** What the effort that is set means, in one line. */
export const effortSays = (effort: string | null | undefined, missing: string | null, model: string): string =>
  missing ? `${effortLabel(missing)} is kept, but ${model} does not offer it: it runs at its default` : effort ? `${effortLabel(effort)}: ${EFFORT_HINT[effort] || 'as its provider describes it'}` : 'The model’s usual effort'

const FAMILY: Record<string, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' }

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
