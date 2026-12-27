import { useEffect } from 'react'
import type { Check, JobReply, JobView } from '@shared/job'
import { openSettingsAt } from '../settings/at'
import { useStore } from '@/store'
import { api } from '@/lib/util'

/** The chat's job, read once and kept current by the app's own news. undefined: not known yet, null: there is none. */
export function useJob(chatId: string | null): JobView | null | undefined {
  const job = useStore((s) => (chatId ? s.jobs[chatId] : null))
  useEffect(() => {
    if (!chatId || job !== undefined) return
    let on = true
    void api.jobOf(chatId).then((read) => {
      // News that came meanwhile is newer than this answer.
      if (on) useStore.setState((s) => (s.jobs[chatId] === undefined ? { jobs: { ...s.jobs, [chatId]: read } } : s))
    }, () => undefined)
    return () => { on = false }
  }, [chatId, job])
  return job
}

/** A press: what it answers is shown at once, and a refusal says why. */
export async function press(what: Promise<JobReply<JobView>>): Promise<boolean> {
  const { toast } = useStore.getState()
  try {
    const r = await what
    if (!r.ok) { toast(r.why, 'error'); return false }
    useStore.setState((s) => ({ jobs: { ...s.jobs, [r.value.chatId]: r.value } }))
    return true
  } catch {
    toast('That did not work. Try again.', 'error')
    return false
  }
}

/** What each button of the check before leaving does. Resolves true when it is settled here and now. */
export async function settle(chatId: string, fix: NonNullable<Check['fix']>['does']): Promise<boolean> {
  const s = useStore.getState()
  if (fix === 'access') { await s.run(api.updateChat(chatId, { permission: 'auto' })); return true }
  if (fix === 'start') { await s.run(api.updateSettings({ launchAtLogin: true })); return true }
  if (fix === 'stay') { await s.run(api.updateSettings({ keepRunning: true })); return true }
  if (fix === 'asks') document.querySelector('[data-ask]')?.scrollIntoView({ block: 'center' })
  else openSettingsAt(fix === 'accounts' ? 'Accounts' : 'Permissions')
  return false
}
