import { ChevronDown, ChevronRight, Gauge, Infinity as Endless } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { Account } from '@shared/types'
import { peakEffort, selectedModel } from '@shared/astra'
import { modelForTier, newestAstra } from '@shared/budget'
import { agentKey, useStore } from '@/store'
import { EFFORT_HINT, PERSISTENT, api, effortChoices, effortLabel, prettyModel } from '@/lib/util'
import { Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '../../ui'
import { ModelRefresh } from '../../ModelRefresh'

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
  const active = models.filter(m => !/^(older|previous)\b/i.test(m.description || ''))
  const available = active.length ? active : models
  const top = strongest && !account.model && account.effort !== PERSISTENT ? modelForTier(available, 'top') || modelForTier(available, 'strong') : undefined
  const current = top || selectedModel(models, account.model)
  const astra = account.provider === 'chatgpt' && status?.state === 'ready'
    ? newestAstra(active.filter(m => m.efforts?.includes('max') && /^gpt-\d+\.\d+-astra$/i.test(m.value))) : undefined
  const astraVersion = astra?.value.split('-')[1]
  const automatic = strongest && /astra/i.test(current?.value || '') && !account.effort ? peakEffort(current) : undefined
  const offered = current?.efforts || (account.provider === 'gemini' ? [] : account.provider === 'claude' ? ['low', 'medium', 'high', 'xhigh', 'max'] : ['low', 'medium', 'high'])
  // Persistent only when the model lists it; an effort set by hand that this model lacks is kept, and said so.
  const { plain, persistent, missing } = effortChoices(offered, account.effort)
  const modelName = current?.label.replace(/\s*\(.*\)$/, '') || 'this model'
  const effortNow = missing ? `${effortLabel(missing)} (not offered)` : account.effort ? effortLabel(account.effort) : automatic ? effortLabel(automatic) + ' (auto)' : 'Default'
  const name = chosen?.label.replace(/\s*\(.*\)$/, '') || top?.label.replace(/\s*\(.*\)$/, '') || prettyModel(account.model === 'default' ? live : account.model || live) || models.find((m) => m.isDefault)?.label || (account.provider === 'chatgpt' ? 'ChatGPT' : account.provider === 'gemini' ? 'Gemini' : 'Default model')
  const set = (patch: { model?: string | null; effort?: string | null }): void => void run(api.updateAccount(account.id, patch))

  const effortPatch = (effort: string) => set({ effort, ...(top && effort === PERSISTENT ? { model: top.value } : {}) })
  return (
    <Menu
      side="top"
      width={astra ? 304 : 288}
      trigger={
        <button
          aria-label={['Model for ' + account.name, name, effortNow].join(', ')}
          title={missing ? `${effortLabel(missing)} is kept as you set it, but ${modelName} does not offer it` : undefined}
          className="flex h-7 min-w-[68px] shrink-[20] items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
        >
          {account.effort === PERSISTENT && !missing ? <Endless aria-hidden className="size-[14px] shrink-0 text-[var(--a2)]" strokeWidth={1.9} /> : <Gauge className="size-[14px] shrink-0" strokeWidth={1.75} />}
          <span className="truncate">
            {name}
            {/* An effort this model does not offer is kept, but what runs is the default: the pill says what runs. */}
            {account.effort ? <span className="text-ink-4"> · {missing ? 'default effort' : effortLabel(account.effort)}</span> : automatic ? <span className="text-ink-3"> · {effortLabel(automatic)}</span> : top && <span className="text-ink-4"> · strongest</span>}
          </span>
          <ChevronDown className="size-3 shrink-0 text-ink-4" />
        </button>
      }
    >
      {models.length > 0 && (
        <>
          {astra && (
            <>
              <MenuLabel>Astra {astraVersion} · {account.name} across chats</MenuLabel>
              <MenuItem
                icon={<Gauge className="size-4 text-[var(--a2)]" />}
                checked={account.model === astra.value && account.effort === 'max'}
                hint="Deepest reasoning per step. Uses more allowance."
                onSelect={() => set({ model: astra.value, effort: 'max' })}
              >
                Max reasoning
              </MenuItem>
              {astra.efforts?.includes(PERSISTENT) && (
                <MenuItem
                  icon={<Endless className="size-4 text-[var(--a2)]" />}
                  checked={account.model === astra.value && account.effort === PERSISTENT}
                  hint="For longer work and verification. Uses more allowance."
                  onSelect={() => set({ model: astra.value, effort: PERSISTENT })}
                >
                  Persistent reasoning
                </MenuItem>
              )}
              <MenuSeparator />
            </>
          )}
          <MenuLabel>Model for {account.name}</MenuLabel>
          <MenuItem
            checked={!account.model}
            hint={strongest ? 'Max mode picks the strongest available lead model.' : smart && account.provider === 'claude' ? why || 'The strongest model the allowance can afford, chosen each time it starts' : why || 'Whatever this account is set to use'}
            onSelect={() => set({ model: null })}
          >
            {smart && account.provider === 'claude' ? 'Best for the allowance' : 'Account default'}
          </MenuItem>
          {models
            .filter((m) => m.value !== 'default')
            .map((m) => (
              <MenuItem key={m.value} checked={m.value === account.model} hint={astra ? undefined : m.description} onSelect={() => set({ model: m.value })}>
                {m.label}
              </MenuItem>
            ))}
        </>
      )}
      {status?.state === 'ready' && account.enabled && account.provider !== 'operator' && <ModelRefresh id={account.id} />}
      <MenuSeparator />
      {/* The usual efforts one level down, so the menu fits above the box on a short window; Persistent stays one click away. */}
      {(plain.length > 0 || missing) && <DropdownMenu.Sub>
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
      </DropdownMenu.Sub>}
      {persistent && !astra?.efforts?.includes(PERSISTENT) && (
        <MenuItem
          icon={<Endless className="size-[15px] text-[var(--a2)]" strokeWidth={1.9} />}
          checked={account.effort === PERSISTENT}
          hint={<Hint>{`More time to try and verify solutions. Uses more allowance. Applies to ${account.name} across chats.`}</Hint>}
          onSelect={() => account.effort === PERSISTENT ? set({ effort: null }) : effortPatch(PERSISTENT)}
        >
          Persistent reasoning
        </MenuItem>
      )}
    </Menu>
  )
}

