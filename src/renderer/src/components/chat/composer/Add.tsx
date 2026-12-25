import { AtSign, Crown, Mic, Paperclip, Plus, Repeat, SquareSlash, Target, WandSparkles } from 'lucide-react'
import type { Account, AccountStatus } from '@shared/types'
import { IconButton, Kbd, Menu, MenuItem, MenuLabel, MenuSeparator } from '../../ui'
import { Orb } from '../../Orb'
import { useStore } from '@/store'
import { SubMenu } from './bits'
import { LeadHint } from './LeadHint'
import { ModelPill } from './ModelPill'

/** Who the message goes to. The lead is the usual one, and then nothing in the box says so. */
export function SendTo({ team, focusId, leadId, statuses, onPick }: { team: Account[]; focusId?: string; leadId?: string; statuses: Record<string, AccountStatus>; onPick(id: string): void }) {
  const setModal = useStore((s) => s.setModal)
  return (
    <>
      <MenuLabel>Send to</MenuLabel>
      {team.map((a) => {
        const out = statuses[a.id]?.state === 'signed-out'
        return (
          <MenuItem
            key={a.id}
            icon={<Orb account={a} size={15} off={out} />}
            checked={a.id === focusId}
            hint={out ? 'Signed out' : a.id === leadId ? 'Lead: plans and hands out work' : a.role?.trim() || (a.provider === 'chatgpt' ? 'Teammate, can make images' : 'Teammate')}
            onSelect={() => (out && !a.spawned ? setModal({ kind: 'account', id: a.id }) : onPick(a.id))}
          >
            {a.name}
          </MenuItem>
        )
      })}
    </>
  )
}

/**
 * Everything the box can do that most messages do not need, one click away: files, people and commands to put in,
 * speech, better words, a goal or a loop, and who and which model it goes to.
 */
export function AddMenu({ onFiles, onType, onImprove, canImprove, onSpeak, kind, onKind, people, model }: {
  onFiles(): void
  /** Puts "@" or "/" in the box, which opens its list. */
  onType(mark: '@' | '/'): void
  onImprove(): void
  canImprove: boolean
  /** Not there while the microphone has a place of its own in the box. */
  onSpeak?: () => void
  kind: 'goal' | 'loop' | null
  onKind(kind: 'goal' | 'loop'): void
  people: Parameters<typeof SendTo>[0] & { fresh: boolean; to?: string }
  model?: { account: Account; strongest?: boolean }
}) {
  const line = (text: string, keys: string) => (
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate">{text}</span>
      <Kbd>{keys}</Kbd>
    </span>
  )
  const cls = 'size-[15px]'
  return (
    <Menu
      side="top"
      width={272}
      trigger={
        <IconButton label="Add files, people, a goal and more" side="top" className="data-[state=open]:bg-hover data-[state=open]:text-ink">
          <Plus className="size-[17px]" strokeWidth={1.9} />
        </IconButton>
      }
    >
      <MenuItem icon={<Paperclip className={cls} strokeWidth={1.75} />} onSelect={onFiles}>Attach files</MenuItem>
      <MenuItem icon={<AtSign className={cls} strokeWidth={1.75} />} onSelect={() => onType('@')}>{line('Name a file or a person', '@')}</MenuItem>
      <MenuItem icon={<SquareSlash className={cls} strokeWidth={1.75} />} onSelect={() => onType('/')}>{line('All commands', '/')}</MenuItem>
      <MenuSeparator />
      {onSpeak && <MenuItem icon={<Mic className={cls} strokeWidth={1.75} />} onSelect={onSpeak}>{line('Speak instead of typing', 'Alt+V')}</MenuItem>}
      <MenuItem icon={<WandSparkles className={cls} strokeWidth={1.75} />} disabled={!canImprove} onSelect={onImprove}>{line('Improve this message', 'Ctrl+Shift+E')}</MenuItem>
      <MenuItem icon={<Target className={cls} strokeWidth={1.75} />} checked={kind === 'goal'} onSelect={() => onKind('goal')}>{line('Keep going until it is done', 'Alt+G')}</MenuItem>
      <MenuItem icon={<Repeat className={cls} strokeWidth={1.75} />} checked={kind === 'loop'} onSelect={() => onKind('loop')}>{line('Repeat it by itself', 'Alt+L')}</MenuItem>
      <MenuSeparator />
      {/* Only when another account has more left of the strongest model: then it is one click, not two. */}
      {people.fresh && <LeadHint />}
      <SubMenu icon={<Crown className={cls} strokeWidth={1.75} />} label="Send to" value={people.to} aria={`Send to, ${people.to || 'nobody'} now`}>
        <SendTo {...people} />
      </SubMenu>
      {model && <ModelPill row account={model.account} strongest={model.strongest} />}
    </Menu>
  )
}
