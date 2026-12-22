import { useLayoutEffect, useState } from 'react'
import { Check, Clapperboard, CodeXml, Film, ListChecks, MessageCircle, Scissors, X } from 'lucide-react'
import { filmTask } from '@shared/film-direction'
import { checks, results, scopeLabel, type RequestScope } from '@shared/request-scope'
import { cn } from '@/lib/util'
import { Button, Modal } from '../../ui'

const icons = { answer: MessageCircle, software: CodeXml, review: Film, edit: Scissors, make: Clapperboard }

/** Never persist a choice in a draft. Remove it synchronously when its context changes. */
export function useRequestResult(key: string | null, text: string) {
  const [state, set] = useState<{ key: string; text: string; value?: RequestScope; open?: boolean }>()
  useLayoutEffect(() => { if (state && (key !== state.key || text !== state.text)) set(undefined) }, [state, key, text])
  const here = key && state?.key === key && text === state.text ? state : undefined
  const update = (value?: RequestScope, open = false) => set(key && (value || open) ? { key, text, value, open } : undefined)
  return { value: here?.value, open: here?.open, choose: key ? () => update(here?.value, true) : undefined,
    cancel: () => update(here?.value), clear: () => set(undefined), apply: (value: RequestScope) => update(value) }
}

export function ResultLine({ result, busy }: { result: ReturnType<typeof useRequestResult>; busy: boolean }) {
  if (!result.value) return null
  return <div className="flex items-center gap-1 px-3 pt-2 text-[12px]" data-result={result.value.kind}>
    <button type="button" aria-label="Change the result" onClick={result.choose}
      className="flex min-w-0 items-center gap-1.5 rounded-[8px] bg-hover px-2 py-1 text-left font-medium text-ink-2 hover:bg-active">
      <ListChecks className="size-3.5 shrink-0 text-accent" />
      <span className="truncate">{scopeLabel(result.value)}</span>
    </button>
    <span className="shrink-0 text-ink-3">{busy ? 'After this reply' : 'This message'}</span>
    <button type="button" aria-label="Clear the chosen result" onClick={result.clear}
      className="flex size-6 shrink-0 items-center justify-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink"><X className="size-3.5" /></button>
  </div>
}

export function ResultPicker({ result, text, hasClip, approved }: {
  result: ReturnType<typeof useRequestResult>; text: string; hasClip: boolean; approved: boolean
}) {
  const [draft, put] = useState(result.value)
  const guess = filmTask(text, hasClip)
  const inferred = results.find(([kind]) => kind === guess)?.[1]
  const code = draft?.kind === 'software'
  return <Modal open onClose={result.cancel} title="What do you want back?" width={484}
    description={inferred ? 'Auto would add “' + inferred + '” instructions. You can change that for this message.' : 'Choose what to ask for this time. Your original message stays intact.'}>
    <div className="min-h-0 overflow-y-auto px-4 py-3">
      {results.map(([id, label, help]) => {
        const Icon = icons[id]
        const picked = id === draft?.kind
        return <button key={id} type="button" data-pick={id} aria-pressed={picked}
          disabled={approved && (id === 'answer' || id === 'software')}
          onClick={() => { if (!picked) put({ kind: id }) }}
          className={cn('mb-0.5 flex w-full items-start gap-3 rounded-[10px] px-3 py-2 text-left disabled:opacity-45',
            picked ? 'bg-active' : 'hover:enabled:bg-hover')}>
          <Icon className={cn('mt-0.5 size-4 shrink-0', picked ? 'text-accent' : 'text-ink-3')} />
          <span className="min-w-0 flex-1 text-[13px] font-medium">{label}
            <span className="mt-0.5 block text-[12px] leading-snug font-normal text-ink-2">{help}</span>
          </span>
          {picked && <Check className="mt-0.5 size-4 text-accent" />}
        </button>
      })}
      {code && <div className="mt-2 border-t border-line px-3 pt-3 text-[12.5px]">
        <label className="flex cursor-pointer items-center gap-2 font-medium">
          <input type="checkbox" checked={!!draft.solo} onChange={e => {
            const solo = e.target.checked || undefined
            put(prev => prev && { ...prev, solo })
          }} />Keep it with one owner
        </label>
        <p className="mt-3 mb-1.5 text-ink-2">Ask for evidence from these checks</p>
        <div className="flex flex-wrap gap-1.5">
          {checks.map(([id, label, help]) => {
            const chosen = draft.checks || []
            const on = chosen.includes(id)
            return <button key={id} type="button" title={help} aria-pressed={on} data-check={id}
              className={cn('inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5', on ? 'bg-ink text-inverse' : 'bg-hover text-ink-2 hover:bg-active')}
              onClick={() => put(prev => {
                if (prev?.kind !== 'software') return prev
                const ids = prev.checks || []
                return { ...prev, checks: ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id] }
              })}>
              {on && <Check className="size-3.5" />}{label}
            </button>
          })}
        </div>
      </div>}
      <p className="mt-3 px-3 text-[12px] leading-relaxed text-ink-3">
        {approved ? 'Clear media approvals to choose an answer or software work. ' : 'Your permissions stay the same. '}
        Editing the message clears this choice.
      </p>
    </div>
    <div className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3.5">
      <Button variant="ghost" onClick={result.cancel}>Cancel</Button>
      <Button variant="primary" disabled={!draft} onClick={() => draft && result.apply(draft)}>Use for this message</Button>
    </div>
  </Modal>
}
