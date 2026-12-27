import { ChevronDown, Gauge, Infinity as Endless } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { Account } from '@shared/types'
import { peakEffort, selectedModel } from '@shared/astra'
import { modelForTier, newestAstra } from '@shared/budget'
import { agentKey, useStore } from '@/store'
import { changeModel } from '@/lib/changeModel'
import { PERSISTENT, api, effortChoices, effortLabel, prettyModel } from '@/lib/util'
import { Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '../../ui'
import { ModelRefresh } from '../../ModelRefresh'
import { EffortStrip, effortSays, useEffortForAll } from '../../EffortStrip'
import { SubMenu } from './bits'

/** A hint that wraps at the menu's width instead of widening it. */
const Hint = ({ children }: { children: string }) => <span className="block max-w-[300px] whitespace-normal">{children}</span>

/**
 * The model and effort the next message will run with, changeable in place. `strongest`: the message runs
 * with Max pinned, where the lead runs its strongest model unless one was picked by hand, so that is what
 * it names instead of "Default model".
 */
export function ModelPill({ account, strongest, row }: { account: Account; strongest?: boolean; /** As a row of the + menu, not as a button of its own. */ row?: boolean }) {
  const status = useStore((s) => s.statuses[account.id])
  const live = useStore((s) => (s.chatId ? s.agents[agentKey(s.chatId, account.id)]?.model : undefined))
  // Why the app chose the model it is running, when nobody picked one by hand.
  const why = useStore((s) => (s.chatId && !account.model ? s.agents[agentKey(s.chatId, account.id)]?.modelWhy : undefined))
  const smart = useStore((s) => s.settings.smartModels)
  const replying = useStore((s) => !!s.chatId && !['idle', 'error', undefined].includes(s.agents[agentKey(s.chatId, account.id)]?.phase))
  const run = useStore((s) => s.run)
  const forAll = useEffortForAll(account)
  // An agent started inside a chat has no settings of its own: it shows what it runs, and why.
  if (account.spawned) {
    const label = prettyModel(live) || 'Picked when it starts'
    if (row) return <MenuItem disabled icon={<Gauge className="size-[15px]" strokeWidth={1.75} />} hint={why || 'The strongest its account can afford'}>{`Model: ${label}`}</MenuItem>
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
  const offered = current?.efforts || (account.provider === 'gemini' || account.provider === 'grok' ? [] : account.provider === 'claude' ? ['low', 'medium', 'high', 'xhigh', 'max'] : ['low', 'medium', 'high'])
  // Persistent only when the model lists it; an effort set by hand that this model lacks is kept, and said so.
  const { plain, persistent, missing } = effortChoices(offered, account.effort)
  const modelName = current?.label.replace(/\s*\(.*\)$/, '') || 'this model'
  const effortNow = missing ? `${effortLabel(missing)} (not offered)` : account.effort ? effortLabel(account.effort) : automatic ? effortLabel(automatic) + ' (auto)' : 'Default'
  const name = chosen?.label.replace(/\s*\(.*\)$/, '') || top?.label.replace(/\s*\(.*\)$/, '') || prettyModel(account.model === 'default' ? live : account.model || live) || models.find((m) => m.isDefault)?.label || (account.provider === 'chatgpt' ? 'ChatGPT' : account.provider === 'gemini' ? 'Gemini' : smart && account.provider === 'claude' ? 'Best for the allowance' : 'Default model')
  const set = (patch: { model?: string | null; effort?: string | null }): void => changeModel(account, patch)

  const effortPatch = (effort: string) => set({ effort, ...(top && effort === PERSISTENT ? { model: top.value } : {}) })
  const body = (
    <>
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
      {/* Always in view, however many models are listed above: a long list used to push it out of sight. */}
      {(plain.length > 0 || missing || persistent) && <div className="sticky -bottom-1 z-10 -mx-1 -mb-1 border-t border-line bg-raised px-1 pb-1" data-effort>
      {(plain.length > 0 || missing) && (
        <>
          <MenuLabel>Effort for {account.name}</MenuLabel>
          <EffortStrip efforts={plain} value={missing || account.effort || ''} onPick={(effort) => set({ effort })} />
          <div className="px-2.5 pt-1.5 pb-1 text-[11.5px] leading-snug text-ink-3" role="status">
            <Hint>{automatic ? `Max mode runs it at ${effortLabel(automatic)} until you choose` : effortSays(account.effort, missing, modelName)}</Hint>
            {replying && <span className="block">A change starts with the next reply. The one under way keeps its effort.</span>}
          </div>
          {forAll && (
            <DropdownMenu.Item
              onSelect={(e) => { e.preventDefault(); forAll.set() }}
              className="mx-0 flex min-h-7 cursor-default items-center rounded-[8px] px-2.5 py-1 text-[12px] text-link outline-none data-[highlighted]:bg-hover"
            >
              {forAll.label}
            </DropdownMenu.Item>
          )}
        </>
      )}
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
      </div>}
    </>
  )
  if (row) return <SubMenu icon={<Gauge className="size-[15px]" strokeWidth={1.75} />} label="Model" value={name} aria={['Model for ' + account.name, name, effortNow].join(', ')} width={336}>{body}</SubMenu>
  return (
    <Menu
      side="top"
      width={336}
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
      {body}
    </Menu>
  )
}

