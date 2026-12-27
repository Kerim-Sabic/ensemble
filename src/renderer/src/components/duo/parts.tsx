// Small things the screens of a shared space use more than once.
import type { ReactNode } from 'react'
import { cn } from '@/lib/util'

const NAME_KEY = 'ensemble.rooms.name'
export const savedName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) || ''
  } catch {
    return ''
  }
}
export const keepName = (name: string): void => {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    /* private mode: asked again next time */
  }
}

export const field = 'h-9 w-full rounded-[9px] bg-surface px-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--line-2)] outline-none placeholder:text-ink-4 focus:shadow-[inset_0_0_0_1.5px_var(--accent)]'
export const label = 'mb-1.5 block text-[12px] font-medium text-ink-2'
export const errorOf = (e: unknown): string => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** What goes out and what stays, as two short columns: read once, before the first press. */
export function GoesAndStays({ goes, stays, where }: { goes: ReactNode[]; stays: ReactNode[]; where: string }) {
  const col = (title: string, rows: ReactNode[], strong: boolean): ReactNode => (
    <div className="min-w-0 flex-1 px-3.5 py-3">
      <div className={cn('mb-1.5 text-[12px] font-semibold', strong ? 'text-ink' : 'text-ink-2')}>{title}</div>
      <ul className="space-y-1 text-[12.5px] leading-[1.45] text-ink-2">
        {rows.map((r, i) => (
          <li key={i} className="break-words">
            {r}
          </li>
        ))}
      </ul>
    </div>
  )
  return (
    <div className="flex flex-col divide-y divide-[var(--line)] rounded-[11px] bg-surface shadow-card sm:flex-row sm:divide-x sm:divide-y-0">
      {col(`Goes to ${where}, sealed`, goes, true)}
      {col('Stays on this computer', stays, false)}
    </div>
  )
}
