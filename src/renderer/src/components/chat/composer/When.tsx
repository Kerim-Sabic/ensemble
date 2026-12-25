import { ChevronDown, Clock, CornerDownLeft } from 'lucide-react'
import { Kbd, Menu, MenuItem, Tip } from '../../ui'
import { cn } from '@/lib/util'

/**
 * While whoever you write to is at work: when your words reach them. One quiet button that says what Enter will do,
 * and the other way behind it, each with its keys. A question on the side stands beside it (AskAside).
 */
export function WhenMenu({ who, after, onAfter }: { who: string; after: boolean; onAfter(after: boolean): void }) {
  const row = (text: string, keys: string) => (
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {keys && <Kbd>{keys}</Kbd>}
    </span>
  )
  return (
    <Menu
      side="top"
      align="end"
      width={312}
      trigger={
        <button
          type="button"
          data-timing={after ? 'wait' : 'steer'}
          aria-label={`When it is read: ${after ? `after ${who}’s reply` : `now, while ${who} works`}`}
          className={cn('ml-1 flex h-7 shrink-0 animate-fade-in items-center gap-1 rounded-[8px] px-1.5 text-[12px] whitespace-nowrap text-ink-3 transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink')}
        >
          {after ? 'After the reply' : 'Read now'}
          <ChevronDown aria-hidden className="size-3 text-ink-4" />
        </button>
      }
    >
      <MenuItem icon={<CornerDownLeft className="size-[15px]" strokeWidth={1.75} />} checked={!after} hint={`${who} reads it at the next step and carries on`} onSelect={() => onAfter(false)}>
        {row('Now', after ? '' : 'Enter')}
      </MenuItem>
      <MenuItem icon={<Clock className="size-[15px]" strokeWidth={1.75} />} checked={after} hint="It waits until this reply is over" onSelect={() => onAfter(true)}>
        {row('After the reply', after ? 'Enter' : 'Alt+Shift+Enter')}
      </MenuItem>
    </Menu>
  )
}

/** While anybody works and the box has words in it: the same words as a question the work never sees. */
export function AskAside({ onAsk }: { onAsk(): void }) {
  return (
    <Tip label="Answered beside the work, which goes on and never sees it" side="top">
      <button type="button" data-ask-side aria-label="Ask on the side" aria-keyshortcuts="Alt+Enter" onClick={onAsk} className="ml-1 @max-[440px]:ml-0 flex h-7 shrink-0 animate-fade-in items-center gap-1.5 rounded-[8px] px-1.5 text-[12px] whitespace-nowrap text-ink-3 transition-colors hover:bg-hover hover:text-ink">
        <span className="@max-[440px]:hidden">Ask on the side</span>
        <span aria-hidden className="hidden @max-[440px]:inline">On the side</span>
        <Kbd className="@max-[350px]:hidden">Alt+Enter</Kbd>
      </button>
    </Tip>
  )
}
