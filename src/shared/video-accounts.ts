import type { Account, AccountStatus, Attachment, ModelOption, UsageWindow } from './types'
import { newestAstra } from './budget'
import { approvedVideos, selectedModel, videoModel } from './astra'

export type VideoAccess = 'ready' | 'unavailable' | 'unknown'
export type VideoChoice = { id: string; model: string }

export function limitedWindow(u?: { session?: UsageWindow; weekly?: UsageWindow }): UsageWindow | undefined {
  return [u?.session, u?.weekly].find(w => w && (w.status === 'rejected' || w.utilization >= 1) && w.resetsAt && w.resetsAt > Date.now())
}

export function videoOptions(status?: AccountStatus): ModelOption[] {
  return (status?.models || []).filter(m => m.value && m.value !== 'default' && !/^(older|previous)\b/i.test(m.description || '') && videoModel(m))
}

/** One row per sign-in. A teammate spawned on the same profile adds no capacity. */
export function reviewers(accounts: Account[], statuses: Record<string, AccountStatus>, usage: Record<string, { session?: UsageWindow; weekly?: UsageWindow }>) {
  return accounts.filter(a => a.enabled && a.provider === 'chatgpt' && !a.spawned).map(account => {
    const status = statuses[account.id]
    const options = videoOptions(status)
    const selected = selectedModel(status?.models, account.model)
    const model = options.find(m => m.value === selected?.value) || newestAstra(options) || options.find(m => m.isDefault) || options[0]
    const reason = status?.state === 'signed-out' ? 'Sign in first'
      : status?.state === 'error' ? 'Account needs attention'
      : status?.state !== 'ready' ? 'Checking account'
      : limitedWindow(usage[account.id]) ? 'Allowance used up'
      : !model ? 'No video model offered' : ''
    return { account, model, reason, temporary: model?.value !== selected?.value }
  }).sort((a, b) => Number(!!a.reason) - Number(!!b.reason))
}

/** Resolve again at dispatch. A stale or conflicting selection never falls back to a different model. */
export function reviewTarget(files: Attachment[], text: string, account: Account, models: ModelOption[]): ModelOption | undefined {
  if (account.provider !== 'chatgpt' || !account.enabled || account.spawned?.gone) return
  const approved = approvedVideos(files, text, account.id)
  if (!approved.length) return
  const choices = new Set(approved.map(a => a.nativeVideoModel || account.model))
  if (choices.size !== 1) return
  const model = selectedModel(models, [...choices][0])
  if (videoModel(model)) return model
}

/** Share only live checks and short-lived capability flags. Never cache a draft or consent. */
export class VideoChecks {
  private entries = new Map<string, { result: Promise<VideoAccess>; expires: number }>()
  constructor(private now: () => number = Date.now) {}

  check(key: string, probe: () => Promise<VideoAccess>): Promise<VideoAccess> {
    const at = this.now()
    for (const [id, entry] of this.entries) if (entry.expires <= at) this.entries.delete(id)
    const seen = this.entries.get(key)
    if (seen) return seen.result
    const result = Promise.resolve().then(probe).catch((): VideoAccess => 'unknown')
    const entry = { result, expires: Infinity }
    this.entries.set(key, entry)
    void result.then(value => { entry.expires = this.now() + (value === 'unknown' ? 2000 : 30000) })
    return result
  }
}

/** Stop starting checks when the chooser closes. A slow profile must not block all the others. */
export async function checkReviewers(ids: string[], probe: (id: string) => Promise<VideoAccess>,
  show: (id: string, value: VideoAccess) => void, signal: AbortSignal): Promise<void> {
  const queue = [...new Set(ids)]
  let next = 0
  async function worker() {
    while (!signal.aborted && next < queue.length) {
      const id = queue[next++]
      const result = await probe(id).catch((): VideoAccess => 'unknown')
      if (!signal.aborted) show(id, result)
    }
  }
  await Promise.all(Array.from({ length: Math.min(2, queue.length) }, worker))
}
