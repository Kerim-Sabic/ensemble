// The way of working picker, without React: what the pill says, what each choice does to the
// message's mode and to the chat's pinned Max (the chat's Ultra switch), and when the message runs
// at Max. Kept pure so the checks can hold it (scripts/checks/modepicker.ts).

import { WORK_MODES, type WorkMode } from '@shared/types'
import { MODE_INFO } from '@shared/auto'

/** The three ways most messages go: Auto (the team, 'chat'), Direct (one model) and Max ('ultra'). */
export const PRIMARY_MODES: WorkMode[] = ['chat', 'direct', 'ultra']
/** The older, more specialised ways, one level down. Go crazy sits apart: it needs pinned Max. */
export const SPECIALIST_MODES: WorkMode[] = WORK_MODES.filter((m) => !PRIMARY_MODES.includes(m) && m !== 'gocrazy')

export interface ModeState {
  /** The way of working for the next message. */
  mode: WorkMode
  /** Max is pinned: on for every message of this chat until it is turned off. */
  pinned: boolean
}

/** A row of the picker: a way of working, or the pin. */
export type ModeChoice = WorkMode | 'pin'

export const modeLabel = (m: WorkMode): string => (m === 'chat' ? 'Auto' : m === 'ultra' ? 'Max' : MODE_INFO[m].label)

/** The way the pill shows: a plain message in a chat with Max pinned goes at Max, so it reads Max. */
export const activeMode = ({ mode, pinned }: ModeState): WorkMode => (mode === 'chat' && pinned ? 'ultra' : mode)

/** What the pill says. */
export function pillLabel(s: ModeState): string {
  const a = activeMode(s)
  return a === 'ultra' && s.pinned ? 'Max · pinned' : modeLabel(a)
}

/** Whether the next message runs at Max: picked for it, pinned for the chat, or Go crazy. */
export const runsMax = (s: ModeState): boolean => activeMode(s) === 'ultra' || (s.mode === 'gocrazy' && s.pinned)

/**
 * Direct runs one model without handoffs, so its model picker stays even with Max pinned (a model set by
 * hand stands in Max too). At Max otherwise the strongest model is chosen, so the picker would not apply.
 */
export const showsModelPicker = (s: ModeState): boolean => s.mode === 'direct' || !runsMax(s)

/** The state after a row of the picker is chosen. */
export function pickMode(choice: ModeChoice, s: ModeState): ModeState {
  if (choice === 'pin') {
    // Pinning shows at once as "Max · pinned"; a way picked for the next message gives way to it.
    if (!s.pinned) return { mode: 'chat', pinned: true }
    // Unpinned, Go crazy cannot go; anything else picked stays.
    return { mode: s.mode === 'gocrazy' ? 'chat' : s.mode, pinned: false }
  }
  // Auto is the plain way: it also turns pinned Max off, or the message would still go at Max.
  if (choice === 'chat') return { mode: 'chat', pinned: false }
  // Max while pinned is what a plain message does already.
  if (choice === 'ultra') return { mode: s.pinned ? 'chat' : 'ultra', pinned: s.pinned }
  if (choice === 'gocrazy') return s.pinned ? { mode: s.mode === 'gocrazy' ? 'chat' : 'gocrazy', pinned: true } : s
  return { mode: choice, pinned: s.pinned }
}

/** The line under each row, said for the state it is chosen from. Short: the menu stays one hint wide. */
export function modeHint(choice: ModeChoice, s: ModeState): string {
  switch (choice) {
    case 'pin':
      return s.pinned ? 'On for this chat. Choose again to unpin' : 'Keep Max on for every message in this chat'
    case 'chat':
      return s.pinned ? 'Unpins Max. The lead picks how to work' : 'The lead picks how: alone, or with the team'
    case 'direct':
      return s.pinned ? 'One model, the one you pick. Max stays pinned' : 'One model solves and checks it, no handoffs'
    case 'ultra':
      return s.pinned ? 'Pinned for this chat' : 'Strongest models, high effort, targeted review'
    case 'gocrazy':
      return s.pinned ? MODE_INFO.gocrazy.hint : 'Pin Max first'
    default:
      return MODE_INFO[choice].hint
  }
}
