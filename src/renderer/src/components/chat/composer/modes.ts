// The way of working picker, without React: what the pill says, what each choice does to the
// message's mode and to the chat's pinned Max (the chat's Ultra switch), and when the message runs
// at Max. Kept pure so the checks can hold it (scripts/checks/modepicker.ts).

import { WORK_MODES, type WorkMode } from '@shared/types'
import { MODE_INFO } from '@shared/auto'

/** The three that answer "how much of the team is this worth": the usual, less, more. */
export const PRIMARY_MODES: WorkMode[] = ['chat', 'quick', 'ultra']
/** The more particular ways, one level down. Go crazy sits apart: it needs pinned Max. */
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

/** Max also honors a ChatGPT lead's explicit model and effort. */
export const showsModelPicker = (s: ModeState, chatGPTLead = false): boolean => chatGPTLead || s.mode === 'direct' || !runsMax(s)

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

/** The line under each row: when to take it, said for the state it is chosen from. One line of the menu each. */
export function modeHint(choice: ModeChoice, s: ModeState): string {
  switch (choice) {
    case 'pin':
      return s.pinned ? 'On for every message here. Choose again to unpin' : 'When every message in this chat needs Max'
    case 'chat':
      return s.pinned ? 'For almost everything. This unpins Max' : 'For almost everything: the lead decides how'
    case 'quick':
      return 'For a short question or a small change'
    case 'direct':
      return s.pinned ? 'When one model is enough. Max stays pinned' : 'When one model is enough, without a team'
    case 'ultra':
      return s.pinned ? 'Pinned for this chat' : 'When it has to be right. Uses more allowance'
    case 'plan':
      return 'When you want to agree on a plan first'
    case 'thorough':
      return 'When someone else should check the result'
    case 'council':
      return 'When you want several opinions, compared'
    case 'research':
      return 'When every claim needs a source'
    case 'gocrazy':
      return s.pinned ? 'When you want many versions and the best one' : 'Pin Max first'
  }
}
