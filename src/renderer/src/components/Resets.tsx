// Limit resets: what each account holds that restores its allowance when the person chooses. One row per account
// (the Usage page), and the same row inside an account's own settings. What is known and what is not, in
// src/shared/resets.ts: ChatGPT reports them; Claude does not tell apps like this one, so those rows send the
// person to the page where they are listed.
import { ArrowUpRight, RotateCcw } from 'lucide-react'
import type { Account, AccountUsage } from '@shared/types'
import { CLAUDE_RESETS_PAGE, dayWords, expiryWords, resetWorth, resetsLine } from '@shared/resets'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Card } from './iui/kit'

/** What one account's resets come to, in words and a tone. */
function ResetState({ resets, usage }: { resets: AccountUsage['resets']; usage: AccountUsage | undefined }) {
  if (!resets) return <span className="text-ink-3">Not read yet</span>
  if (resets.state === 'not-reported') {
    return (
      <span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-ink-3">
        Not reported by Claude
        <button onClick={() => void api.openExternal(resets.where || CLAUDE_RESETS_PAGE)} className="inline-flex items-center gap-0.5 font-medium text-link hover:underline">
          Look it up <ArrowUpRight className="size-3" strokeWidth={2} />
        </button>
      </span>
    )
  }
  if (!resets.total) return <span className="text-ink-3">None</span>
  const worth = resetWorth(usage)
  return (
    <span className="flex flex-col items-end gap-0.5">
      <span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
        <span className="inline-flex items-center gap-1 font-medium text-ink">
          <RotateCcw className="size-3 text-ok" strokeWidth={2} />
          {resets.total} {resets.total === 1 ? 'reset' : 'resets'}
        </span>
        {worth === 'now' && <span className="rounded-full bg-ok-soft px-1.5 py-px text-[10.5px] font-medium whitespace-nowrap text-ok">Worth using now</span>}
        {worth === 'not-yet' && <span className="rounded-full bg-hover px-1.5 py-px text-[10.5px] font-medium whitespace-nowrap text-ink-3">Not needed yet</span>}
      </span>
      {resets.items.map((i) => (
        <span key={`${i.label}|${i.expiresAt}`} className="tabular text-[11.5px] text-ink-3">
          {i.label}
          {i.count > 1 ? ` ×${i.count}` : ''}
          {i.expiresAt ? ` · expires ${dayWords(i.expiresAt)} (${expiryWords(i.expiresAt)})` : ' · does not expire'}
        </span>
      ))}
    </span>
  )
}

/** The block inside an account's own settings, under its allowance bars. */
export function AccountResets({ account, usage }: { account: Account; usage: AccountUsage | undefined }) {
  if (account.provider !== 'claude' && account.provider !== 'chatgpt') return null
  return (
    <div className="flex items-start justify-between gap-4 border-t border-line pt-3 text-[12px]">
      <span className="font-medium text-ink">Resets</span>
      <div className="min-w-0 text-right">
        <ResetState resets={usage?.resets} usage={usage} />
      </div>
    </div>
  )
}

/** Every account's resets on one card (the Usage page). */
export function ResetsCard() {
  const accounts = useStore((s) => s.accounts)
  const usage = useStore((s) => s.usage)
  const rows = accounts.filter((a) => a.enabled && (a.provider === 'claude' || a.provider === 'chatgpt'))
  if (!rows.length) return null
  const held = rows.reduce((t, a) => t + (usage[a.id]?.resets?.state === 'listed' ? usage[a.id]?.resets?.total || 0 : 0), 0)
  return (
    <Card title="Resets you can use" aside={<span className="tabular text-[12px] text-ink-3">{held ? `${held} held` : 'none held that Ensemble can see'}</span>}>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {rows.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-4 py-2 text-[12.5px] first:pt-0 last:pb-0">
            <span className={cn('min-w-0 truncate font-medium text-ink')}>{a.name}</span>
            <div className="min-w-0 text-right">
              <ResetState resets={usage[a.id]?.resets} usage={usage[a.id]} />
            </div>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-2.5 text-[11.5px] leading-snug text-ink-3">
        A reset restores an allowance now instead of waiting for its refill, and you choose when. ChatGPT only accepts one once more than 20% of a window is used. Claude does not share its resets with apps like Ensemble: look them up on claude.ai under Settings, Usage, once for each Claude account.
      </p>
    </Card>
  )
}

/** One line for a hover card: "1 reset · expires 26 Dec", or null when there is nothing to say. */
export function resetsTip(usage: AccountUsage | undefined): string | null {
  const r = usage?.resets
  if (!r || r.state !== 'listed' || !r.total) return null
  return resetsLine(r).replace(/\s*\(in [^)]*\)$/, '')
}
