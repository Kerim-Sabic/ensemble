import type { ButtonHTMLAttributes, ComponentType, ReactNode } from 'react'
import { Bell, MessageCircleQuestion, UserRound, ChevronDown, ChevronRight, Eye, GraduationCap, Flame, GitPullRequest, ListChecks, Repeat, Rocket, ShieldCheck, Sparkle, Target, Telescope, Users, Zap, type LucideProps } from 'lucide-react'
import type { WorkMode } from '@shared/types'
import { DropdownMenu } from 'radix-ui'
import { cn } from '@/lib/util'

export const MODE_ICON: Record<WorkMode, ComponentType<LucideProps>> = {
  chat: Sparkle,
  direct: UserRound,
  quick: Zap,
  plan: ListChecks,
  thorough: ShieldCheck,
  council: Users,
  research: Telescope,
  ultra: Rocket,
  gocrazy: Flame,
}

/** The icon for each of the app's own slash commands. */
export const COMMAND_ICON: Record<string, ComponentType<LucideProps>> = {
  progress: Eye,
  goal: Target,
  loop: Repeat,
  plan: ListChecks,
  quick: Zap,
  auto: Sparkle,
  max: Rocket,
  team: Sparkle,
  direct: UserRound,
  verified: ShieldCheck,
  thorough: ShieldCheck,
  council: Users,
  research: Telescope,
  ultra: Rocket,
  gocrazy: Flame,
  github: GitPullRequest,
  watch: Bell,
  side: MessageCircleQuestion,
  learn: GraduationCap,
}

/** A row of a menu that opens a second one beside it, with what is chosen there now at its end. */
export function SubMenu({ icon, label, value, width = 300, aria, children }: { icon?: ReactNode; label: string; value?: ReactNode; width?: number; aria?: string; children: ReactNode }) {
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger aria-label={aria} className="flex min-h-8 cursor-default items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink outline-none data-[highlighted]:bg-hover data-[state=open]:bg-hover">
        <span className="flex size-4 shrink-0 items-center justify-center text-ink-3">{icon}</span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {value && <span className="max-w-[55%] truncate text-[12px] text-ink-3">{value}</span>}
        <ChevronRight aria-hidden className="-mr-0.5 size-3.5 shrink-0 text-ink-4" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          sideOffset={6}
          alignOffset={-4}
          collisionPadding={10}
          style={{ width, maxHeight: 'min(80vh, var(--radix-dropdown-menu-content-available-height, 80vh))' }}
          className="no-drag z-[71] max-w-[85vw] animate-pop overflow-y-auto rounded-[12px] bg-raised p-1 shadow-pop outline-none"
        >
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  )
}

/** A small menu button in the composer, the same size and voice as the model pill. */
export function Pill({
  icon,
  children,
  on,
  chevron = true,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode; on?: boolean; chevron?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        'flex h-7 min-w-0 shrink-0 items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] whitespace-nowrap transition-colors',
        on ? 'bg-accent-soft font-medium text-accent hover:bg-[color-mix(in_oklab,var(--a2)_18%,transparent)]' : 'text-ink-3 hover:bg-hover hover:text-ink',
        className,
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
      {chevron && <ChevronDown className={cn('size-3 shrink-0', on ? 'opacity-70' : 'text-ink-4')} />}
    </button>
  )
}

/** A one-line text field that sits in a row of pills: a quiet label, then the field. */
export function InlineField({
  label,
  value,
  onChange,
  placeholder,
  onEnter,
  onEscape,
  className,
}: {
  label: string
  value: string
  onChange(v: string): void
  placeholder?: string
  onEnter?(): void
  onEscape?(): void
  className?: string
}) {
  return (
    <label
      className={cn(
        'flex h-7 min-w-0 cursor-text items-center gap-1.5 rounded-[8px] bg-surface-2 px-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_var(--line)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_color-mix(in_oklab,var(--a2)_16%,transparent)]',
        className,
      )}
    >
      <span className="shrink-0 text-ink-3">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            onEnter?.()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onEscape?.()
          }
        }}
        className="selectable min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-4"
      />
    </label>
  )
}
