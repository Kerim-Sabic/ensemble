import { ChevronDown, ChevronRight, Gauge, Infinity as Endless } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { Account } from '@shared/types'
import { selectedModel } from '@shared/astra'
import { modelForTier } from '@shared/budget'
import { agentKey, useStore } from '@/store'
import { EFFORT_HINT, PERSISTENT, api, effortChoices, effortLabel, prettyModel } from '@/lib/util'
import { Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '../../ui'

/** A hint that wraps at the menu's width instead of widening it. */
const Hint = ({ children }: { children: string }) => <span className="block max-w-[248px] whitespace-normal">{children}</span>

/**
 * The model and effort the next message will run with, changeable in place. `strongest`: the message runs
 * with Max pinned, where the lead runs its strongest model unless one was picked by hand, so that is what
 * it names instead of "Default model".
 */
export function ModelPill({ account, strongest }: { account: Account; strongest?: boolean }) {
  const status = useStore((s) => s.statuses[account.id])
  const live = useStore((s) => (s.chatId ? s.agents[agentKey(s.chatId, account.id)]?.model : undefined))
  // Why the app chose the model it is running, when nobody picked one by hand.
  const why = useStore((s) => (s.chatId && !account.model ? s.agents[agentKey(s.chatId, account.id)]?.modelWhy : undefined))
  const smart = useStore((s) => s.settings.smartModels)
  const run = useStore((s) => s.run)
  // An agent started inside a chat has no settings of its own: it shows what it runs, and why.
  if (account.spawned) {
    const label = prettyModel(live) || 'Picked when it starts'
    return (
      <Tip side="top" label={why || 'The app picks the strongest model its account can afford each time it starts.'}>
        <span className="flex h-7 min-w-[68px] shrink-[20] items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] text-ink-3">
          <Gauge className="size-[14px] shrink-0" strokeWidth={1.75} />
          <span className="truncate">{label}</span>
        </span>
      </Tip>
    )
  }
  const models = (status?.models || []).filter((m) => m.value)
  const chosen = models.find((m) => m.value === account.model)
  const offered = selectedModel(models, account.model)?.efforts || (account.provider === 'claude' ? ['low', 'medium', 'high', 'xhigh', 'max'] : ['low', 'medium', 'high'])
  // Persistent only when the model lists it; an effort set by hand that this model lacks is kept, and said so.
  const { plain, persistent, missing } = effortChoices(offered, account.effort)
  const modelName = chosen?.label.replace(/\s*\(.*\)$/, '') || 'this model'
  const effortNow = missing ? `${effortLabel(missing)} (not offered)` : account.effort ? effortLabel(account.effort) : 'Default'
  const top = strongest && !chosen && account.effort !== PERSISTENT ? modelForTier(models, 'top') || modelForTier(models, 'strong') : undefined
  const name = chosen?.label.replace(/\s*\(.*\)$/, '') || top?.label.replace(/\s*\(.*\)$/, '') || prettyModel(account.model === 'default' ? live : account.model || live) || models.find((m) => m.isDefault)?.label || (account.provider === 'chatgpt' ? 'ChatGPT' : 'Default model')
  const set = (patch: { model?: string | null; effort?: string | null }): void => void run(api.updateAccount(account.id, patch))

  return (
    <Menu
      side="top"
      width={288}
      trigger={
        <button
          title={missing ? `${effortLabel(missing)} is kept as you set it, but ${modelName} does not offer it` : undefined}
          className="flex h-7 min-w-[68px] shrink-[20] items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
        >
          {account.effort === PERSISTENT && !missing ? <Endless aria-hidden className="size-[14px] shrink-0 text-[var(--a2)]" strokeWidth={1.9} /> : <Gauge className="size-[14px] shrink-0" strokeWidth={1.75} />}
          <span className="truncate">
            {name}
            {/* An effort this model does not offer is kept, but what runs is the default: the pill says what runs. */}
            {account.effort ? <span className="text-ink-4"> · {missing ? 'default effort' : effortLabel(account.effort)}</span> : top && <span className="text-ink-4"> · strongest</span>}
          </span>
          <ChevronDown className="size-3 shrink-0 text-ink-4" />
        </button>
      }
    >
      {models.length > 0 && (
        <>
          <MenuLabel>Model for {account.name}</MenuLabel>
          <MenuItem
            checked={!account.model}
            hint={smart && account.provider === 'claude' ? why || 'The strongest model the allowance can afford, chosen each time it starts' : why || 'Whatever this account is set to use'}
            onSelect={() => set({ model: null })}
          >
            {smart && account.provider === 'claude' ? 'Best for the allowance' : 'Account default'}
          </MenuItem>
          {models
            .filter((m) => m.value !== 'default')
            .map((m) => (
              <MenuItem key={m.value} checked={m.value === account.model} hint={m.description} onSelect={() => set({ model: m.value })}>
                {m.label}
              </MenuItem>
            ))}
          <MenuSeparator />
        </>
      )}
      {/* The usual efforts one level down, so the menu fits above the box on a short window; Persistent stays one click away. */}
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger
          aria-label={`Effort: ${effortNow}`}
          className="flex min-h-8 cursor-default items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink outline-none data-[highlighted]:bg-hover data-[state=open]:bg-hover"
        >
          <span className="flex size-4 items-center justify-center text-ink-3">
            <Gauge className="size-[15px]" strokeWidth={1.75} />
          </span>
          <span className="min-w-0 flex-1">Effort</span>
          <span className="text-[12px] text-ink-3">{effortNow}</span>
          <ChevronRight className="size-3.5 shrink-0 text-ink-4" />
        </DropdownMenu.SubTrigger>
        <DropdownMenu.Portal>
          <DropdownMenu.SubContent
            sideOffset={6}
            collisionPadding={10}
            className="no-drag z-[71] max-h-[var(--radix-dropdown-menu-content-available-height)] w-[272px] max-w-[85vw] animate-pop overflow-y-auto rounded-[12px] bg-raised p-1 shadow-pop outline-none"
          >
            <MenuItem checked={!account.effort} onSelect={() => set({ effort: null })}>
              Default
            </MenuItem>
            {plain.map((e) => (
              <MenuItem key={e} checked={e === account.effort} hint={EFFORT_HINT[e] && <Hint>{EFFORT_HINT[e]}</Hint>} onSelect={() => set({ effort: e })}>
                {effortLabel(e)}
              </MenuItem>
            ))}
            {missing && (
              <MenuItem checked hint={<Hint>{`${modelName} does not offer it, so it runs at its default effort. Kept as you set it: pick another to change it.`}</Hint>} onSelect={() => set({ effort: null })}>
                {effortLabel(missing)} (not offered)
              </MenuItem>
            )}
          </DropdownMenu.SubContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Sub>
      {persistent && (
        <MenuItem
          icon={<Endless className="size-[15px] text-[var(--a2)]" strokeWidth={1.9} />}
          checked={account.effort === PERSISTENT}
          hint={<Hint>{`More time to try and verify solutions. Uses more allowance. Applies to ${account.name} across chats.`}</Hint>}
          onSelect={() => set({ effort: account.effort === PERSISTENT ? null : PERSISTENT })}
        >
          Persistent reasoning
        </MenuItem>
      )}
    </Menu>
  )
}

