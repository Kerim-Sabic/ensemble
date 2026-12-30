import { useRef } from 'react'
import { AtSign, Crown, Mic, Paperclip, Plus, Repeat, Shapes, SquareSlash, Target, WandSparkles } from 'lucide-react'
import { FORMS, type AnswerForm, type FormId } from '@shared/iui-forms'
import type { Account, AccountStatus } from '@shared/types'
import { IconButton, Kbd, Menu, MenuItem, MenuLabel, MenuSeparator } from '../../ui'
import { Orb } from '../../Orb'
import { useStore } from '@/store'
import { FORM_ICON } from '../../iui/ShowAs'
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
export function AddMenu({ onFiles, onType, onImprove, canImprove, onSpeak, kind, onKind, form, onForm, people, model }: {
  onFiles(): void
  /** Puts "@" or "/" in the box, which opens its list. */
  onType(mark: '@' | '/'): void
  onImprove(): void
  canImprove: boolean
  /** Not there while the microphone has a place of its own in the box. */
  onSpeak?: () => void
  kind: 'goal' | 'loop' | null
  onKind(kind: 'goal' | 'loop'): void
  /** The form the message asks its answer in, by the words picked here before. */
  form?: AnswerForm
  onForm(id: FormId): void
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
  // What puts something in the box leaves the keyboard there, to write on, and not on the + again.
  const wrote = useRef(false)
  const inBox = (fn: () => void) => () => {
    wrote.current = true
    fn()
  }
  return (
    <Menu
      side="top"
      width={272}
      onCloseAutoFocus={(e) => {
        if (wrote.current) e.preventDefault()
        wrote.current = false
      }}
      trigger={
        <IconButton label="Add files, people, a goal and more" side="top" className="data-[state=open]:bg-hover data-[state=open]:text-ink">
          <Plus className="size-[17px]" strokeWidth={1.9} />
        </IconButton>
      }
    >
      <MenuItem icon={<Paperclip className={cls} strokeWidth={1.75} />} onSelect={onFiles}>Attach files</MenuItem>
      <MenuItem icon={<AtSign className={cls} strokeWidth={1.75} />} onSelect={inBox(() => onType('@'))}>{line('Name a file or a person', '@')}</MenuItem>
      <MenuItem icon={<SquareSlash className={cls} strokeWidth={1.75} />} onSelect={inBox(() => onType('/'))}>{line('All commands', '/')}</MenuItem>
      <MenuSeparator />
      {onSpeak && <MenuItem icon={<Mic className={cls} strokeWidth={1.75} />} onSelect={onSpeak}>{line('Speak instead of typing', 'Alt+V')}</MenuItem>}
      <MenuItem icon={<WandSparkles className={cls} strokeWidth={1.75} />} disabled={!canImprove} onSelect={onImprove}>{line('Improve this message', 'Ctrl+Shift+E')}</MenuItem>
      <SubMenu icon={<Shapes className={cls} strokeWidth={1.75} />} label="Answer as" value={form?.label} width={252} aria={`Answer as, ${form?.label || 'whatever fits'} now`}>
        <MenuLabel>Adds a sentence to your message</MenuLabel>
        {FORMS.map((f) => {
          const Icon = FORM_ICON[f.id]
          return (
            <MenuItem key={f.id} icon={<Icon className={cls} strokeWidth={1.75} />} checked={form?.id === f.id} hint={f.hint} onSelect={inBox(() => onForm(f.id))}>
              {f.label}
            </MenuItem>
          )
        })}
      </SubMenu>
      <MenuItem icon={<Target className={cls} strokeWidth={1.75} />} checked={kind === 'goal'} onSelect={inBox(() => onKind('goal'))}>{line('Keep going until it is done', 'Alt+G')}</MenuItem>
      <MenuItem icon={<Repeat className={cls} strokeWidth={1.75} />} checked={kind === 'loop'} onSelect={inBox(() => onKind('loop'))}>{line('Repeat it by itself', 'Alt+L')}</MenuItem>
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
