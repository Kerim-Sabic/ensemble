import { readProject } from '../../src/main/project-context'
import { projectSignals } from '../../src/main/project-signals'
import { familyOf } from '../../src/main/learning'
import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'

export default async function context61(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('context61')
  try {
    hub.contextInDemo = true
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd: c.work, title: 'Northwind export' })
    const session = hub['session'](chat, lead)
    const turns: string[] = []
    const roots: string[] = []
    const build = hub.buildRuntime.bind(hub)
    hub.buildRuntime = (s, run) => {
      const runtime = build(s, run)
      runtime.send = input => {
        turns.push(input.text)
        s.emit({ type: 'turn-end', status: 'done', resultText: 'Done', durationMs: 1 })
      }
      return runtime
    }
    let marker = 'pnpm, src/, typecheck'
    hub['host'].projectSignals = async root => { roots.push(root); return marker }
    const work = 'Implement a SQL module to process orders'
    const send = (text: string, mode?: 'direct' | 'ultra', fromControl = false): void => {
      hub.send({ chatId: chat.id, to: lead.id, text, mode, fromControl })
    }
    const run = async (text: string, mode?: 'direct' | 'ultra', fromControl = false): Promise<string> => {
      const before = turns.length
      send(text, mode, fromControl)
      await c.until('a reply to ' + text, () => turns.length > before, 2000)
      return turns[before]
    }
    const one = await run(work)
    c.check('project: real lead receives relevant markers and original request', one.includes(marker) && one.includes(work) && one.includes('<project-signals>'))
    c.same('project: inspection scoped to the chat folder', roots, [chat.cwd])
    c.check('project: do not repeat unchanged context', !(await run(work)).includes(marker))
    marker = 'pnpm, tests/, lint'
    c.check('project: refresh a changed manifest in Max', (await run(work, 'ultra')).includes(marker))
    const count = roots.length
    await run('Thanks')
    await run('How would you fix the export bug?')
    await run(work, 'direct')
    await run(work, undefined, true)
    await run(work + '. Do not run anything.')
    await run(work + '. Do not read any files.')
    await run(work + '. Use only the supplied code.')
    c.same('project: bypass chat, questions, Direct, controls, and restricted requests', roots.length, count)
    c.check('project: inspection is absent from saved user messages', session.items.every(i => i.kind !== 'user' || !i.text.includes('<project-signals>')))
    hub['host'].projectSignals = async () => { throw new Error('Cannot open ' + dataDir) }
    const failed = await run(work)
    c.check('project: a read failure never blocks or leaks a path', failed.includes(work) && !failed.includes(dataDir) && !failed.includes('<project-signals>'))
    hub['host'].projectSignals = async () => new Promise<string>(() => {})
    c.check('project: a stuck read times out and work starts', (await run(work)).includes(work))
    let release: (s: string) => void = () => {}
    hub['host'].projectSignals = () => new Promise<string>(resolve => { release = resolve })
    const before = turns.length
    send(work)
    c.check('project: preparing counts as busy', session.busy)
    await session.stop()
    release('pnpm')
    await c.pause(10)
    c.same('project: Stop during discovery prevents any dispatch', [session.busy, turns.length], [false, before])
    send(work)
    send('Implement a SQL module for the first folder')
    hub.updateChat(chat.id, { cwd: dataDir })
    release('pnpm')
    await c.pause(10)
    c.same('project: a folder change cannot send the old context to a new folder', [session.busy, turns.length], [false, before])
    c.check('project: a folder change explains the interruption', session.items.some(i => i.kind === 'notice' && i.text.includes('folder changed')))
    hub['host'].projectSignals = async root => root === dataDir ? 'Cargo.toml' : ''
    c.check('project: a new folder can still start normally', (await run(work)).includes('Cargo.toml'))
    c.same('project: reject oversized or markup-bearing hints',
      await Promise.all(['<fake>', 'x'.repeat(501)].map(v => readProject(c.work, async () => v))), ['', ''])
    const local = fs.mkdtempSync(path.join(dataDir, 'sample-'))
    fs.writeFileSync(path.join(local, 'package.json'), JSON.stringify({ scripts: { 'auto-test': 'private command', 'test': false } }))
    fs.writeFileSync(path.join(local, 'pnpm-lock.yaml'), '')
    hub.updateChat(chat.id, { cwd: local })
    hub['host'].projectSignals = projectSignals
    const actual = await run(work)
    c.check('project: the actual marker reader reaches the lead without script contents or invalid entries',
      actual.includes('Package manager: pnpm') && actual.includes('scripts auto-test.') && !actual.includes('private command'))

    const mate = hub.accounts.accounts.find(a => a.id !== lead.id && a.provider === 'claude' && a.enabled && !a.model)!
    const child = { ...mate, spawned: { chatId: chat.id, base: mate.id, by: lead.id, depth: 3, at: Date.now() } }
    const task = { id: 't61', chatId: chat.id, title: 'Deploy the hotfix', brief: 'Release the application', from: lead.id, to: mate.id, status: 'queued' as const, createdAt: Date.now() }
    hub.updateSettings({ smartModels: true, economy: 'auto' })
    const choose = (title: string) => hub['smartRun'](chat, child, { ...task, title, brief: title })
    c.same('routing: depth can reduce routine work to light, while a release starts at mid',
      [familyOf(choose('Fix a tooltip typo')?.model)?.tier, familyOf(choose(task.title)?.model)?.tier], ['light', 'mid'])
    c.same('routing: a model chosen by hand or Persistent bypasses automatic selection',
      [hub['smartRun'](chat, { ...child, model: 'haiku' }, task), hub['smartRun'](chat, { ...child, effort: 'persistent' }, task)], [null, null])
    hub.updateSettings({ economy: 'saver' })
    c.same('routing: an explicit Saver setting is respected', familyOf(choose(task.title)?.model)?.tier, 'light')
  } finally { await hub.dispose() }
}
