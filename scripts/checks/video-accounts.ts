import type { Ctx } from './ctx'
import { VideoChecks, checkReviewers, reviewers, reviewTarget, type VideoAccess } from '../../src/shared/video-accounts'
import type { Account, AccountStatus, Attachment } from '../../src/shared/types'

export default async function videoAccounts({ same, check }: Ctx) {
  const base: Account = { id: 'a', name: 'Editor', enabled: true, provider: 'chatgpt', configDir: null, createdAt: 0, accent: 'blue', model: 'text', effort: null }
  const models = [{ value: 'text', label: 'Text', inputModalities: ['text'] }, { value: 'film', label: 'Film', inputModalities: ['audio', 'image'] }]
  const status: AccountStatus = { accountId: 'a', state: 'ready', checkedAt: 1, models }
  const choices = reviewers([base, { ...base, id: 'b' }, { ...base, id: 'c' }, { ...base, id: 'd', enabled: false },
    { ...base, id: 'e', provider: 'claude' }, { ...base, id: 'f', spawned: { chatId: 'chat', base: 'a', by: 'a', depth: 1, at: 0 } }],
    { a: status, b: { ...status, state: 'signed-out' }, c: status }, { c: { session: { utilization: 1, resetsAt: Date.now() + 60000 } } })
  same('video: show distinct active accounts with usable choices first', choices.map(r => [r.account.id, r.reason]), [['a', ''], ['b', 'Sign in first'], ['c', 'Allowance used up']])
  check('video: offer a compatible alternative without editing a saved preference', choices[0].temporary && choices[0].model.value === 'film' && base.model === 'text')
  const clip: Attachment = { path: 'cut.mp4', name: 'cut.mp4', kind: 'file', nativeVideoFor: 'a', nativeVideoModel: 'film' }
  same('video: explicit compatible alternative resolves', reviewTarget([clip], 'review', base, models)?.value, 'film')
  check('video: offline, mismatched, disabled, stale and ambiguous choices do not arm native review', [
    reviewTarget([clip], 'offline', base, models),
    reviewTarget([clip], 'review', { ...base, id: 'b' }, models),
    reviewTarget([clip], 'review', { ...base, enabled: false }, models),
    reviewTarget([clip], 'review', base, models.slice(0, 1)),
    reviewTarget([clip, { ...clip, nativeVideoModel: 'text' }], 'review', base, models),
    reviewTarget([{ ...clip, nativeVideoFor: undefined }], 'review', base, models),
  ].every(v => v === undefined))
  let now = 0
  let calls = 0
  const cache = new VideoChecks(() => now)
  const probe = async (): Promise<VideoAccess> => { calls++; return 'ready' }
  await Promise.all(Array.from({ length: 50 }, () => cache.check('a', probe)))
  same('video: 50 simultaneous checks of one profile start one process', calls, 1)
  await cache.check('b', probe)
  await cache.check('a', probe)
  same('video: two profiles have separate capabilities', calls, 2)
  now = 31000
  await cache.check('a', probe)
  same('video: stale flags refresh', calls, 3)
  same('video: failed probe is unconfirmed', await cache.check('c', async () => { throw new Error('busy') }), 'unknown')
  now += 2001
  same('video: a temporary failure can be retried quickly', await cache.check('c', probe), 'ready')
  const ids = Array.from({ length: 100 }, (_, i) => 'p' + i)
  let active = 0, peak = 0
  const found = new Map()
  await checkReviewers([...ids, ...ids], async id => {
    peak = Math.max(peak, ++active)
    await Promise.resolve()
    active--
    if (id === 'p1') throw new Error('timeout')
    return 'ready'
  }, (id, result) => found.set(id, result), new AbortController().signal)
  same('video: bounded lookup for 100 accounts isolates a failing check', [peak, found.size, found.get('p1'), found.get('p99')], [2, 100, 'unknown', 'ready'])
  const cancel = new AbortController()
  let started = 0, shown = 0
  await checkReviewers(ids, async () => { started++; await Promise.resolve(); cancel.abort(); return 'ready' }, () => shown++, cancel.signal)
  same('video: closing the chooser cancels queued checks and ignores both late answers', [started, shown], [2, 0])
}
