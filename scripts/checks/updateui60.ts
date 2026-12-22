import type { Ctx } from './ctx'
import { FAILURE, markLabel, updateView } from '../../src/renderer/src/components/updateView'

// What the update surfaces say and offer in each state (src/renderer/src/components/updateView.ts): the
// logo's ring and dot, the sidebar card and the Settings row read from the same view.
export default async function updateUiChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const v = updateView
  const full = v({ state: 'failed', reason: 'space' })
  check('update: a full disk gets an actionable message without a retry countdown', full.card && full.title.includes('disk space') && full.detail?.includes('Try again') === true && !full.detail.includes('minute') && full.actions.includes('check'))

  check('update: up to date is quiet, no card, no mark', !v({ state: 'current' }).card && v({ state: 'current' }).mark === 'none' && !v(null).card)
  check('update: a background check stays out of the way; a manual one shows', !v({ state: 'checking', manual: false }).card && v({ state: 'checking', manual: true }).card && v({ state: 'checking', manual: true }).mark === 'ring')
  same('update: downloading shows its percent, rounded and kept within 0 to 100', [v({ state: 'downloading', version: '6.1.0', percent: 41.6 }).percent, v({ state: 'downloading', version: '6.1.0', percent: 140 }).percent, v({ state: 'downloading', version: '6.1.0', percent: -3 }).percent], [42, 100, 0])
  same('update: an unknown size spins instead of showing a made-up number', v({ state: 'downloading', version: '6.1.0' }).percent, null)
  same('update: downloading says the version and when it installs', [v({ state: 'downloading', version: '6.1.0', percent: 5 }).title, v({ state: 'downloading', version: '6.1.0', percent: 5 }).detail], ['Downloading Ensemble 6.1.0', 'Keep working. It installs on restart or when you quit.'])
  check('update: checking and installing are busy with no choice to make', ['verifying', 'preparing', 'installing'].every((s) => { const x = v({ state: s as 'verifying', version: '6.1.0' }); return x.tone === 'busy' && x.actions.length === 0 && x.mark === 'ring' }))
  const ready = v({ state: 'ready', version: '6.1.0' })
  same('update: ready offers restart now, later, and what is new', [ready.title, ready.actions, ready.mark], ['Ensemble 6.1.0 is ready', ['restart', 'later', 'releases'], 'ready'])
  const later = v({ state: 'ready', version: '6.1.0' }, { later: '6.1.0' })
  check('update: later puts the card away for that version only; the dot stays', !later.card && later.mark === 'ready' && later.detail === 'It installs when you quit.' && v({ state: 'ready', version: '6.2.0' }, { later: '6.1.0' }).card)
  same('update: each failure says what happened and what to do', Object.keys(FAILURE).map((r) => v({ state: 'failed', reason: r as 'check' }).title), ['Couldn’t check for updates', 'Not enough disk space', 'The download stopped', 'The update didn’t pass its check', 'The new version couldn’t start here', 'The version you had is back', 'The update wasn’t installed', 'The update wasn’t installed', 'The installer couldn’t start'])
  same('update: a retry says when it tries again', v({ state: 'retry', reason: 'download', minutes: 1 }).detail, 'Nothing was installed. Try again, or get the installer from the release page. Trying again in 1 minute.')
  const failure = v({ state: 'failed', reason: 'check' })
  const retry = v({ state: 'retry', reason: 'check', minutes: 5 })
  same('update: failures offer try again and the download page', [failure.actions, retry.actions], [['check', 'releases'], ['check', 'releases']])
  check('update: a failure in the background does not interrupt', !v({ state: 'failed', reason: 'check', background: true }).card && v({ state: 'failed', reason: 'check', background: true }).mark === 'none')
  same('update: off in this build points to the release page', [v({ state: 'unavailable' }).actions, v({ state: 'unavailable' }).card], [['releases'], false])
  for (const arch of ['arm64', 'x64'] as const) {
    const manual = v({ state: 'unavailable', macInstaller: arch })
    check(`update: Mac ${arch} names its DMG and offers only manual downloads`,
      manual.detail.includes(`-${arch}.dmg`) && manual.detail.includes(arch === 'arm64' ? 'Apple silicon' : 'Intel') &&
      manual.actions.join() === 'releases' && manual.releaseLabel === 'Mac downloads' && !manual.card && manual.mark === 'none')
  }
  same('update: the logo button says what is going on', [markLabel(v({ state: 'downloading', version: '6.1.0', percent: 42 }), '6.0.0'), markLabel(ready, '6.0.0'), markLabel(v({ state: 'current' }), '6.0.0')], ['Ensemble 6.0.0, version and updates. Downloading Ensemble 6.1.0, 42%', 'Ensemble 6.0.0, version and updates. Ensemble 6.1.0 is ready', 'Ensemble 6.0.0, version and updates'])
}
