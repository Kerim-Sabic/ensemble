import { videoContext, videoReceipt, videoModel, selectedModel } from '../../src/shared/astra'
import { describeTool } from '../../src/shared/tools'
import { allowNativeVideo, codexConfig, CodexRuntime, threadOptions } from '../../src/main/providers/codex'
import type { RuntimeOptions, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { Pending } from '../../src/main/session'
import type { Ctx } from './ctx'

export default async function astra57(c: Ctx): Promise<void> {
  const { check, same } = c
  const clip = { kind: 'file' as const, path: 'harbor.mp4', name: 'harbor.mp4', nativeVideoFor: 'one' }
  const other = { kind: 'file' as const, path: 'private.webm', name: 'private.webm' }
  const note = videoContext([clip, other], 'Check cuts', 'one')
  check('video: only the selected clip is authorized for native review', note.includes('get_metadata') && note.includes('harbor.mp4') && !note.includes('private.webm'))
  check('video: changing accounts drops permission', !videoContext([clip], '', 'other').includes('get_metadata'))
  check('video: local wording takes precedence', !videoContext([clip], 'Keep this offline', 'one').includes('get_metadata'))
  check('video: unsupported formats stay local', !videoContext([{ ...clip, path: 'demo.mov' }], '', 'one').includes('get_metadata'))
  same('video: no unrelated prompt cost', videoContext([{ ...clip, path: 'draft.md' }], 'hello'), '')
  same('video: count only returned media', videoReceipt([{ type: 'image', data: 'frame' }, { type: 'audio', data: '' }]), 'Received 1 frame')
  same('video: metadata is not audio', videoReceipt([{ type: 'text' }]), 'No frames or sound in this tool result.')
  same('video: sound can be returned separately', videoReceipt([{ type: 'audio', data: 'clip' }]), 'Received 1 audio clip')
  same('video: requests show ranges, without a source reference', describeTool('mcp__codex_apps__video_understanding_video_view', { start: 0, end: 5, source_ref: 'private', modalities: ['frames', 'audio'] }).target, '0s–5s · frames + audio')

  const { hub } = await c.freshHub('astra57')
  try {
    const a = hub.accounts.accounts.find(row => row.provider === 'chatgpt')!
    const models = hub.accounts.statuses.get(a.id)!.models
    const model = 'gpt-6.3-astra'
    check('provider advertises both modalities', videoModel(selectedModel(models, model)) && !videoModel(selectedModel(models, 'gpt-6-luna')))
    const account = hub.updateAccount(a.id, { model, effort: 'persistent' })
    const chat = hub.createChat({ cwd: c.work })
    await hub.setChatLead(chat.id, a.id)
    const s = hub['session'](chat, account)
    const spec = hub['runFor'](account, model, 'persistent')
    check('Persistent supported for named tasks', typeof spec !== 'string' && spec.run.effort === 'persistent' && spec.run.model === model)
    check('unsupported task effort refused', typeof hub['runFor'](account, 'gpt-6-luna', 'persistent') === 'string')
    hub.setUltra(chat.id, true)
    const runtime = hub.buildRuntime(s)
    const options = (runtime as unknown as { o: RuntimeOptions }).o
    const thread = threadOptions(options, 'ask')
    same('Max preserves the selected model and native effort without changing access', [thread.model, thread.modelReasoningEffort, thread.sandboxMode], [model, 'persistent', 'read-only'])
    runtime.dispose()
    same('video: connector is disabled by default', codexConfig({}).apps, { connector_openai_video_tool: { enabled: false } })
    same('video: approval respects a disabled connector in user settings', codexConfig({}, true).apps, undefined)
    const human: TurnInput = { text: 'Check timing', nativeVideoFor: a.id, origin: { kind: 'human' } }
    check('video: disallow a peer, failover and automated checks', !allowNativeVideo(options, { ...human, origin: { kind: 'peer', name: 'Demo' } })
      && !allowNativeVideo(options, { ...human, nativeVideoFor: 'elsewhere' }) && !allowNativeVideo({ ...options, jsonOnly: true }, human))

    // A scripted SDK stream exercises the real event adapter and the transition back to a closed connector.
    const events: RuntimeEvent[] = []
    const requests: boolean[] = []
    const adapter = new CodexRuntime({ ...options, executable: 'nonexistent-demo-only', configDir: c.work,
      host: { ...options.host, emit: ev => events.push(ev) } })
    adapter['makeThread'] = (enabled = false) => {
      requests.push(enabled)
      const item = { type: 'mcp_tool_call', server: 'codex_apps', status: 'completed', arguments: { source_ref: 'secret-ref' } }
      return { runStreamed: async () => ({ events: [
        { type: 'item.completed', item: { ...item, id: 'details', tool: 'video_understanding_get_metadata', result: { content: [{ type: 'text', text: 'secret-ref' }] } } },
        { type: 'item.completed', item: { ...item, id: 'clip', tool: 'video_understanding_video_view', result: { content: [{ type: 'image', data: 'raw-bytes' }] } } },
        { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
      ] }) } as unknown as ReturnType<CodexRuntime['makeThread']>
    }
    await adapter['run'](human)
    await adapter['run']({ text: 'Another message', origin: { kind: 'human' } })
    adapter.dispose()
    same('video: the next message closes access on the same runtime', requests, [true, false])
    check('video: counts reach activity without private references or bytes', events.some(ev => ev.type === 'tool-end' && ev.output === 'Received 1 frame') && !/secret-ref|raw-bytes/.test(JSON.stringify(events)))
    const inputs: Pending[] = []
    s.enqueue = p => { inputs.push(p) }
    hub.send({ chatId: chat.id, text: 'Check timing', mode: 'direct', to: a.id, attachments: [{ ...clip, nativeVideoFor: a.id }] })
    check('the native request reaches the selected provider', inputs[0]?.text.includes('get_metadata') && inputs[0].text.includes('Check timing') && inputs[0].run?.model === model && inputs[0].nativeVideoFor === a.id)
    hub.send({ chatId: chat.id, text: 'Review offline', mode: 'direct', to: a.id, attachments: [{ ...clip, nativeVideoFor: a.id }] })
    check('offline requests cannot arm the connector even if a checkbox was selected', !inputs[1]?.nativeVideoFor && inputs[1]?.text.includes('Do not upload any clips'))
    check('a transcript retry cannot inherit review approval', !s.items.some(i => i.kind === 'user' && i.attachments?.some(f => f.nativeVideoFor)))
    check('video review guidance reaches the provider', inputs[0].text.includes('Rank fixes') && inputs[0].text.includes('timestamps'))
    hub.send({ chatId: chat.id, text: 'Make a 30 second launch video', to: a.id })
    check('film production guidance reaches Auto without modifying user words', inputs[2]?.text.includes('actually render') && inputs[2].text.endsWith('Make a 30 second launch video'))
    hub.updateAccount(a.id, { model: 'gpt-6-luna' })
    hub.send({ chatId: chat.id, text: 'Check motion', mode: 'direct', to: a.id, attachments: [{ ...clip, nativeVideoFor: a.id, nativeVideoModel: model }] })
    check('a one-message review uses the chosen compatible model without changing account defaults',
      inputs[3]?.run?.model === model && inputs[3].nativeVideoFor === a.id && hub.accounts.get(a.id)?.model === 'gpt-6-luna')
    hub.send({ chatId: chat.id, text: 'Check motion', mode: 'direct', to: a.id, attachments: [{ ...clip, nativeVideoFor: a.id, nativeVideoModel: 'missing' }] })
    check('a stale reviewer fails closed and never stores a model grant', !inputs[4]?.nativeVideoFor &&
      !inputs[4]?.text.includes('get_metadata') && !s.items.some(i => i.kind === 'user' && i.attachments?.some(f => f.nativeVideoModel)))
    same('an unsupported model keeps the preference dormant', hub.accounts.get(a.id)?.effort, 'persistent')
    const inactive = hub.buildRuntime(s)
    const opts = (inactive as unknown as { o: RuntimeOptions }).o
    same('unsupported model uses its own effort under Max', [opts.model, opts.effort], ['gpt-6-luna', undefined])
    inactive.dispose()
    let refused = false
    try { hub.updateAccount(a.id, { effort: 'persistent' }) } catch { refused = true }
    check('an unsupported account setting is rejected', refused)
    hub.updateAccount(a.id, { model })
    const restored = hub.buildRuntime(s)
    const original = (restored as unknown as { o: RuntimeOptions }).o
    same('returning to Astra restores Persistent under Max', [original.model, original.effort], [model, 'persistent'])
    restored.dispose()
  } finally { await hub.dispose() }
}
