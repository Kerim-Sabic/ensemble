// Another picture in place of the one pointed at: one this chat already has, or a file. The page shows it at once.
import { useMemo, useRef } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { PICTURE } from '@shared/preview'
import { api, baseName, cn } from '@/lib/util'
import { useStore } from '@/store'

export interface Swap { name: string; path: string }

export function SwapPanel({ chatId, value, not, onPick }: { chatId: string; value?: Swap; /** The file name of the picture that is there now. */ not: string; onPick(s: Swap | null): void }) {
  const file = useRef<HTMLInputElement>(null)
  const shown = useStore((s) => s.results[chatId]?.shown)
  const mine = useMemo(() => (shown || []).filter((s) => s.kind === 'picture' && s.full && PICTURE.test(s.full) && baseName(s.full) !== not).slice(0, 4).map((s) => ({ name: baseName(s.full!), path: s.full! })), [shown, not])
  // One that was picked from the computer stands with them.
  const all = value && !mine.some((m) => m.path === value.path) ? [value, ...mine.slice(0, 3)] : mine
  return (
    <div className="flex flex-wrap gap-1.5 rounded-[9px] bg-surface-2 p-1.5" data-rv-swap>
      {all.map((m) => {
        const on = value?.path === m.path
        return (
          <button key={m.path} title={m.name} aria-label={`Use ${m.name}`} aria-pressed={on} onClick={() => onPick(on ? null : m)} className={cn('rv-focus relative h-10 w-[60px] overflow-hidden rounded-[6px] bg-surface shadow-[inset_0_0_0_1px_var(--line)]', on && 'shadow-[0_0_0_2px_var(--rv-mark)]')}>
            <img src={api.fileUrl(m.path)} alt="" className="size-full object-cover" />
            {on && <span className="absolute top-0.5 right-0.5 grid size-4 place-items-center rounded-full bg-black/65 text-white"><X className="size-2.5" strokeWidth={3} /></span>}
          </button>
        )
      })}
      <button onClick={() => file.current?.click()} className="rv-focus flex h-10 min-w-[104px] flex-1 items-center justify-center gap-1.5 rounded-[6px] text-[12px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover hover:text-ink">
        <ImagePlus className="size-3.5" /> Choose a file
      </button>
      <input
        ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml" className="hidden" tabIndex={-1} aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          const path = f ? api.pathForFile(f) : ''
          e.target.value = ''
          if (path && PICTURE.test(path)) onPick({ name: baseName(path), path })
        }}
      />
    </div>
  )
}
