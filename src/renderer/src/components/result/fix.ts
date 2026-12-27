import type { Repair } from '@shared/types'
import { api } from '@/lib/util'
import { useStore } from '@/store'

/**
 * "Fix it": pressed, the app sends the lead to what fails, as it does by itself after a piece of work. Where it has
 * nothing to go by, `otherwise` puts the request into the message box, or the reason is said.
 */
export async function fixNow(chatId: string, otherwise?: () => void): Promise<void> {
  const why = await api.repairNow(chatId).catch(() => 'That could not be started. Try it again.')
  if (!why) return
  if (otherwise && /^Nothing/.test(why)) otherwise()
  else useStore.getState().toast(why, 'info')
}

/** What the app tried on this version and could not do is said below, with what helps: the same button again would not. */
export const tried = (r: Repair | undefined, since: number): boolean => !!r && r.state !== 'active' && r.state !== 'met' && r.how !== 'before' && (r.at || 0) >= since
