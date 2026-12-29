import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { discoverModels } from '../../src/main/providers/codex-probe'
import { threadOptions } from '../../src/main/providers/codex'
import { clipIdentity } from '../../src/main/providers/video-timeline'
import type { RuntimeOptions } from '../../src/main/providers/types'
import type { RunSpec, Pending } from '../../src/main/session'
import { modelForTier, newestAstra } from '../../src/shared/budget'
import { peakEffort } from '../../src/shared/astra'
import { showsModelPicker } from '../../src/renderer/src/components/chat/composer/modes'
import type { Ctx } from './ctx'

// Exercise the actual installed SDK through its process boundary. Run Node in a fresh
// directory with a local "exec" file as its program, so no account or service is used.
async function sdkArgs(dir: string, o: RuntimeOptions, resume: boolean): Promise<string[]> {
  const sdk = import.meta.resolve('@openai/codex-sdk')
  const program = [
    "import { Codex } from " + JSON.stringify(sdk),
    "const client = new Codex({codexPathOverride:process.execPath,env:{SystemRoot:process.env.SystemRoot || ''}})",
    "const opts = " + JSON.stringify(threadOptions(o, 'ask')),
    "const thread = " + (resume ? "client.resumeThread('test-thread', opts)" : "client.startThread(opts)"),
    "const stream = await thread.runStreamed('offline fixture')",
    "for await (const event of stream.events) console.log(JSON.stringify(event.args))",
  ].join('\n')
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', program],
    { cwd: dir, windowsHide: true, timeout: 15000 })
  return JSON.parse(stdout)
}

export default async function astra63(c: Ctx) {
  const { check, same } = c
  const id = 'gpt-6.3-astra'
  const row = (model: string, hidden = false) => ({
    model, displayName: model, hidden, isDefault: false, description: '',
    supportedReasoningEfforts: ['low', 'max', 'ultra', 'persistent', 'xhigh'].map(reasoningEffort => ({ reasoningEffort })),
  })
  const cursors: (string | undefined)[] = []
  const models = await discoverModels(async cursor => {
    cursors.push(cursor)
    return { data: cursor ? [row(id), row(id)] : [row('gpt-6-astra'), row('gpt-7-astra', true)], nextCursor: 'again' }
  })
  same('catalog reads page two and stops at repeated cursor', cursors, [undefined, 'again'])
  same('visible unique models only', models.map(m => m.value), ['gpt-6-astra', id])
  same('retain discovered models if a later page fails', (await discoverModels(async cursor => {
    if (cursor) throw new Error('no page')
    return { data: [row(id)], nextCursor: 'more' }
  })).length, 1)
  same('Max uses newest Astra regardless of order', modelForTier(models, 'top')?.value, id)
  same('numbered releases compare numerically', newestAstra([{value: id}, {value: 'gpt-6.10-astra'}])?.value, 'gpt-6.10-astra')
  same('automatic effort never delegates or requests Persistent', peakEffort(models[1]), 'max')
  same('display order does not affect effort fallback', peakEffort({ ...models[1], efforts: ['xhigh', 'persistent', 'high', 'ultra'] }), 'xhigh')
  check('Max keeps the GPT lead picker', showsModelPicker({mode: 'ultra', pinned: false}, true))
  const { hub, dataDir } = await c.freshHub('astra63')
  try {
    const a = hub.accounts.accounts.find(row => row.provider === 'chatgpt')!
    const chat = hub.createChat({ cwd: c.work })
    await hub.setChatLead(chat.id, a.id)
    const s = hub['session'](chat, a)
    const options = (run?: RunSpec) => {
      const runtime = hub.buildRuntime(s, run)
      const o = (runtime as unknown as {o: RuntimeOptions}).o
      runtime.dispose()
      return o
    }
    const named = (model: string, effort?: string) => {
      const choice = hub['runFor'](a, model, effort)
      return typeof choice === 'string' ? undefined : choice.run.model
    }
    same('task aliases resolve exact generations', ['astra','Astra 6.3','Astra 6','Astra 6.8'].map(m => named(m)), [id,id,'gpt-6-astra',undefined])
    check('delegation-only provider effort is refused', !named(id,'ultra'))
    hub.setUltra(chat.id, true)
    const dir = await mkdtemp(path.join(dataDir, 'sdk-'))
    const file = path.join(dir, 'demo.mp4')
    await writeFile(file, 'Synthetic Astra quick review')
    const identity = clipIdentity(file)
    if (!identity) throw new Error('Missing quick review fixture')
    await writeFile(path.join(dir, 'exec'), "process.stdin.resume();process.stdin.on('end',()=>console.log(JSON.stringify({type:'fixture',args:process.argv.slice(2)})))")
    const auto = options()
    same('Max picks maximum Astra reasoning', [auto.model,auto.effort], [id,'max'])
    const inputs: Pending[] = []
    const enqueue = s.enqueue
    try {
      s.enqueue = p => { inputs.push(p) }
      hub.send({ chatId: chat.id, to: a.id, text: 'Review this clip', mode: 'direct', attachments: [
        { kind: 'file', name: 'demo.mp4', path: file, nativeVideoFor: a.id, nativeVideoModel: id },
      ] })
    } finally { s.enqueue = enqueue }
    const video = options(inputs[0]?.run)
    same('a quick review carries the approved file identity without selecting a full timeline',
      [inputs[0]?.nativeSources, inputs[0]?.nativeTimeline], [[{ path: file, id: identity }], undefined])
    same('Max video retains selected model and effort', [inputs[0]?.run?.review,video.model,video.effort], [true,id,'max'])
    hub.updateAccount(a.id, { model: id, effort: 'persistent' })
    const long = options()
    for (const [o, resume, level] of [[auto, false, 'max'], [long, true, 'persistent']] as const) {
      const args = await sdkArgs(dir, o, resume)
      same('SDK model ' + level, args[args.indexOf('--model')+1], id)
      check('SDK passes explicit effort ' + level, args.includes('model_reasoning_effort="' + level + '"'))
      same('SDK preserves permissions ' + level, args[args.indexOf('--sandbox')+1], 'read-only')
      same('SDK resumes only by request ' + level, args.includes('test-thread'), resume)
    }
    hub.updateAccount(a.id, { model: 'gpt-6-astra', effort: 'low' })
    const manual = options()
    same('a manual choice survives Max', [manual.model,manual.effort], ['gpt-6-astra','low'])
    hub.updateAccount(a.id, {model: id, effort: 'max'})
    const model = hub.accounts.statuses.get(a.id)!.models!.find(m => m.value === id)!
    const prev = model.efforts
    try {
      model.efforts = ['low','high']
      same('withdrawn effort stays dormant', options().effort, undefined)
      same('withdrawn preference is preserved', a.effort, 'max')
    } finally { model.efforts = prev }
    hub.setUltra(chat.id, false)
    hub.updateAccount(a.id, { model: null, effort: null })
    check('ordinary ChatGPT keeps account defaults', !options().effort)
  } finally { await hub.dispose() }
}
