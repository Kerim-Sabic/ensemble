import type { ModelOption } from '../../src/shared/types'
import { AccountManager } from '../../src/main/accounts'
import fs from 'node:fs'
import path from 'node:path'
import { claudeModelOption } from '../../src/main/providers/claude'
import { ClaudeUpdates } from '../../src/main/setup'
import type { Checks } from './ctx'

const modelRefresh: Checks = async ({ check, same, freshHub, work, until }) => {
  const raw = { value: 'opus', displayName: 'Opus', description: 'Opus 5.6 · For complex work', resolvedModel: 'claude-opus-5-6' }
  const opus = claudeModelOption({ ...raw, supportedEffortLevels: ['low', 'max'] })
  same('Claude shows the version once without pinning the alias', [opus.value, opus.label, opus.description, opus.efforts], ['opus', 'Opus 5.6', 'For complex work', ['low', 'max']])
  same('Claude also reads a version from older descriptions', claudeModelOption({ ...raw, resolvedModel: undefined }).label, 'Opus 5.6')
  same('Claude uses the real target over stale display text', claudeModelOption({ ...raw, displayName: 'Opus 5.6', resolvedModel: 'claude-opus-6-12' }).label, 'Opus 6.12')
  same('A future family needs no app-side entry', claudeModelOption({ ...raw, displayName: 'Example', value: 'example', resolvedModel: 'claude-example-7-1-20270101' }).label, 'Example 7.1')
  same('A dated id is not a minor version', claudeModelOption({ ...raw, resolvedModel: 'claude-opus-6-20270101' }).label, 'Opus 6')
  same('Provider default stays distinct', claudeModelOption({ ...raw, value: 'default', displayName: 'Default (recommended)' }).label, 'Default (recommended)')
  same('No guessed version for an organisation model', claudeModelOption({ ...raw, resolvedModel: 'custom-endpoint' }).label, 'Opus')
  let updates = 0
  const updater = new ClaudeUpdates(() => 'fixture', async file => { updates++; return file === 'fixture' })
  await updater.check(false, null, false, 0)
  await updater.check(true, null, true, 0)
  await updater.check(true, 'custom', false, 0)
  same('Model refresh never updates software by default, in a demo or on a custom path', updates, 0)
  await Promise.all([updater.check(true, null, false, 0), updater.check(true, null, false, 0)])
  await updater.check(true, null, false, 29 * 60_000)
  same('All accounts share one opt-in check', updates, 1)
  await updater.check(true, null, false, 30 * 60_000)
  same('A new check is allowed after 30 minutes', updates, 2)
  const missing = new ClaudeUpdates(() => null, async () => { throw Error('unexpected install') })
  same('Never auto-install an absent runtime', await missing.check(true, null, false), undefined)
  const { hub } = await freshHub('models')
  try {
    const accounts = hub.accounts
    const a = accounts.accounts.find(x => x.enabled && x.provider === 'claude')!
    const other = accounts.accounts.find(x => x.id !== a.id)!
    const before = accounts.statuses.get(other.id)
    const previous = { ...opus, label: 'Opus 5.5', resolvedModel: 'claude-opus-5-5' }
    accounts.statuses.set(a.id, { ...accounts.statuses.get(a.id)!, models: [previous] })
    a.model = 'opus'
    a.effort = 'high'
    const session = hub['session'](hub.createChat({ cwd: work, title: 'Models' }), a)
    let recycles = 0
    const recycle = session.recycle.bind(session)
    session.recycle = () => { recycles++; recycle() }
    let deliver!: (models: ModelOption[]) => void
    let reads = 0
    accounts['readModels'] = () => new Promise(resolve => { reads++; deliver = resolve })
    const first = accounts.refreshModels(a.id)
    const second = accounts.refreshModels(a.id)
    same('Concurrent menus do one read', reads, 1)
    const future = { value: 'claude-example-7-1', label: 'Example 7.1' }
    deliver([opus, future])
    same('Both menus see the new options', await Promise.all([first, second]), [true, true])
    same('Session is renewed when the catalogue changes', recycles, 1)
    same('Selected alias and effort remain as set', [a.model, a.effort], ['opus', 'high'])
    check('Another account is untouched', accounts.statuses.get(other.id) === before)
    same('The team can request a model by version, exact id or new family', ['Opus 5.6', 'claude-opus-5-6', 'Example 7.1'].map(name => {
      const answer = hub['runFor'](a, name)
      return typeof answer === 'string' ? answer : answer.run.model
    }), ['opus', 'opus', future.value])
    const again = accounts.refreshModels(a.id)
    deliver([opus, future])
    await again
    same('An unchanged read leaves the process alone', recycles, 1)
    const empty = accounts.refreshModels(a.id)
    deliver([])
    check('Empty result leaves the working list intact', !await empty && accounts.statuses.get(a.id)?.models?.length === 2)
    const late = accounts.refreshModels(a.id)
    accounts.statuses.set(a.id, { accountId: a.id, checkedAt: Date.now(), state: 'signed-out' })
    deliver([opus])
    check('A late result cannot undo a sign-out', !await late && accounts.statuses.get(a.id)?.state === 'signed-out')
    check('A signed-out account is not queried', !await accounts.refreshModels(a.id) && reads === 4)

    // A stand-in executable is only watched, never run. No real profile or network involved.
    const dir = fs.mkdtempSync(path.join(work, 'model-watch-'))
    const file = path.join(dir, 'fixture')
    fs.writeFileSync(file, 'old')
    const watched = new AccountManager({ dataDir: dir, claudePath: () => file, emit: () => {} })
    try {
      watched.accounts = [a]
      watched.statuses.set(a.id, { accountId: a.id, state: 'ready', checkedAt: Date.now(), models: [previous] })
      watched['readModels'] = async () => [opus]
      watched.watchClaude()
      await new Promise(resolve => setTimeout(resolve, 150))
      fs.writeFileSync(file, 'replacement')
      await until('Claude Code update picked up', () => watched.statuses.get(a.id)?.models?.[0]?.label === 'Opus 5.6', 10_000)
      check('Replacing the executable refreshes the model without opening the menu', watched.statuses.get(a.id)?.models?.[0]?.label === 'Opus 5.6')
    } finally { watched.dispose() }
  } finally { await hub.dispose() }
}

export default modelRefresh
