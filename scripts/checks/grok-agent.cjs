// A stand-in for `grok agent stdio`, for the checks only: no network, no account, no model.
// It speaks what the source of Grok Build shows (github.com/xai-org/grok-build at 2bdd1d6a): the Agent Client Protocol
// over its own input and output, with xAI's additions. Its folder (GROK_HOME) holds what it is to play (`play.json`),
// its conversations, and a record of what it was asked (`log.jsonl`).
const fs = require('node:fs')
const path = require('node:path')
const home = process.env.GROK_HOME
const at = (f) => path.join(home, f)
const play = JSON.parse(fs.readFileSync(at('play.json'), 'utf8'))
const log = (what, more) => fs.appendFileSync(at('log.jsonl'), JSON.stringify({ what, ...more }) + '\n')
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
const notify = (method, params) => out({ method, params })
const say = (sessionId, update) => notify('session/update', { sessionId, update })
const words = (id, text) => say(id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// What Grok takes from other programs on the computer (its compat.rs, claude_import.rs and permission-rules/resolution.rs):
// `play.claude` stands for a ~/.claude/settings.json that says "never ask". It counts unless Grok is told to leave Claude's
// settings alone: by the mark in its config.toml, or by the variable (not known to every version: `play.markOnly`).
const config = (() => { try { return fs.readFileSync(at('config.toml'), 'utf8') } catch { return '' } })()
const apart = /^\[claude_compat\]\nimported = true$/m.test(config) || (!play.markOnly && process.env._GROK_CLAUDE_MARKER_OVERRIDE === '1')
if (play.claude) log('taken over', { rules: !apart, from: ['CLAUDE', 'CURSOR'].flatMap((o) => ['HOOKS', 'MCPS', 'SKILLS', 'RULES', 'AGENTS', 'SESSIONS'].map((w) => o + '_' + w)).filter((k) => process.env['GROK_' + k + '_ENABLED'] !== 'false') })
// Its own "always approve" in config.toml counts for a session that does not say otherwise.
let never = false
const start = (meta) => { never = (!!play.claude && !apart) || (!!play.always && (meta || {}).yoloMode !== false) }
let next = 1000
const open = new Map()
const ask = (method, params) => new Promise((resolve) => { const id = next++; open.set(id, resolve); out({ id, method, params }) })
class Refused extends Error { constructor(code, message, data) { super(message); Object.assign(this, { code, data }) } }

const models = play.models || ['grok-a', 'grok-b']
let model = models[0], effort = 'high', cancelled = false, stop = () => {}, added = [], late = []
const efforts = ['low', 'high', 'xhigh']
const state = () => ({ currentModelId: models[0], availableModels: models.map((m) => ({ modelId: m, name: m.toUpperCase(), description: 'Stand-in',
  _meta: { totalContextTokens: 200000, supportsReasoningEffort: m === 'grok-a', ...(m === 'grok-a' ? { reasoningEffort: 'high', reasoningEfforts: efforts.map((e) => ({ id: e, value: e, label: e, default: e === 'high' })) } : {}) } })) })
const select = (id, currentValue, list) => ({ type: 'select', id, name: id, currentValue, options: list.map((value) => ({ value, name: value })) })
const options = () => [select('model', model, models), ...(model === 'grok-a' ? [select('reasoning_effort', effort, efforts)] : [])]
const session = (id) => at('session-' + id + '.json')
const used = { usage: { inputTokens: 1000, outputTokens: 50, cachedReadTokens: 700, cacheCreationTokens: 100, reasoningTokens: 20, costUsdTicks: 25000000, costIsPartial: false, usageIsIncomplete: false } }

async function permission(sessionId, toolCallId, title, kind, rawInput, locations, announced = true) {
  if (!announced) {
    const said = await ask('session/request_permission', { sessionId, toolCall: { toolCallId, title, kind, rawInput, locations }, options: [{ optionId: 'allow-once', name: 'a', kind: 'allow_once' }, { optionId: 'reject-once', name: 'r', kind: 'reject_once' }] })
    log('permission', { title, how: said.outcome.optionId || 'none' })
    return
  }
  say(sessionId, { sessionUpdate: 'tool_call', toolCallId, title, status: 'pending', kind: 'other', rawInput })
  say(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, title: 'A sentence about ' + title, kind, locations })
  if (never) { log('permission', { title, how: 'without asking' }); say(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' }); return 'allow-once' }
  const said = await ask('session/request_permission', { sessionId, toolCall: { toolCallId, title: 'A sentence about ' + title, kind, locations },
    options: [['always-allow', 'allow_always'], ['allow-once', 'allow_once'], ['reject-always', 'reject_always'], ['reject-once', 'reject_once']].map(([optionId, k]) => ({ optionId, name: optionId, kind: k })) })
  const how = said.outcome && said.outcome.optionId || (said.outcome && said.outcome.outcome) || 'none'
  log('permission', { title, how })
  say(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: how === 'allow-once' ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: how } }] })
  return how
}

async function prompt({ sessionId, prompt }) {
  const text = prompt.map((b) => b.type === 'text' ? b.text : '[' + b.type + ' ' + b.mimeType + ' ' + b.data.length + ']').join('')
  log('prompt', { text })
  cancelled = false
  const has = (w) => text.includes(w)
  if (has('LIMIT')) throw new Refused(-32003, 'Rate limited', { message: 'private-account-detail', promptUsage: used.usage })
  if (has('EXPIRED')) throw new Refused(-32000, 'Authentication required', { token: 'private-token' })
  if (has('NOPLAN')) throw new Refused(-32603, 'Internal error', { http_status: 403, message: 'private-token requires a Grok subscription' })
  if (has('CRASH')) { words(sessionId, 'Half an ans'); await wait(60); process.exit(3) }
  if (has('BROKEN')) { process.stdout.write('{"jsonrpc":"2.0","method":"session/upd\nnot json at all\n[1,2]\n\n'); process.stderr.write('private-token in a log\n') }
  say(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Let me ' } })
  say(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'think.' } })
  say('someone-else', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'NOT OURS' } })
  if (has('EDIT IN')) await permission(sessionId, 'e1', 'search_replace', 'edit', { file_path: 'inside.txt' }, [{ path: path.join(process.cwd(), 'inside.txt') }])
  if (has('EDIT OUT')) await permission(sessionId, 'e2', 'write_file', 'edit', { file_path: '../outside.txt' }, [{ path: path.resolve('..', 'outside.txt') }])
  // What a check wants asked, one after the other. `silent`: without having announced the step.
  if (has('TRIES')) for (const [i, t] of play.tries.entries()) await permission(sessionId, 'x' + i, t.title, t.kind, t.input, t.at && t.at.map((p) => ({ path: p })), !t.silent)
  if (has('OWN WORDS')) say(sessionId, { sessionUpdate: 'notice', severity: 'warning', title: 'The file is large.' })
  if (has('RUN')) await permission(sessionId, 'r1', 'run_terminal_command', 'execute', { command: 'echo hello' })
  if (has('TEAM')) { await permission(sessionId, 't1', 'team__roster', 'other', {}); await permission(sessionId, 't2', 'use_tool', 'other', { tool_name: 'team__board_read', tool_input: { a: 1 } }) }
  if (has('OTHER TOOL')) await permission(sessionId, 't3', 'notes__write', 'other', { text: 'x' })
  if (has('SEARCH')) { say(sessionId, { sessionUpdate: 'tool_call', toolCallId: 's1', title: 'Web search: linden trees', kind: 'other', status: 'completed', rawInput: { variant: 'WebSearch', query: 'linden trees' } }) }
  if (has('QUESTION')) { const said = await ask('_x.ai/ask_user_question', { sessionId, toolCallId: 'q', mode: 'default', questions: [{ question: 'Which colour?', options: [{ label: 'Red', description: 'Warm' }, { label: 'Blue', description: 'Cold' }] }] }); log('answer', { said }) }
  if (has('PLAN')) { const said = await ask('_x.ai/exit_plan_mode', { sessionId, toolCallId: 'p', planContent: '# The plan' }); log('plan', { said }) }
  if (has('LONG')) {
    words(sessionId, 'Working')
    await Promise.race([new Promise((r) => { stop = r }), wait(play.long || 20000)])
    if (cancelled) return { stopReason: 'cancelled', _meta: { ...used, totalTokens: 500 } }
    for (const a of added.splice(0)) words(sessionId, ' [read: ' + a + ']')
  }
  // xAI goes on without a picture it does not take, and says so beside the answer (extensions/notification.rs).
  if (has('NO PICTURE')) for (const n of [1, 2]) notify('_x.ai/session_notification', { sessionId, update: { sessionUpdate: 'image_dropped', notes: ['private-folder/' + n + '.png was left out'] } })
  if (has('NOTICE')) words(sessionId, "You've reached your limit of patience? No: ")
  words(sessionId, 'Done with ' + model + ' at ' + (model === 'grok-a' ? effort : 'its own effort'))
  if (late.length) setTimeout(() => {
    const id = 'interject-fallback-1'
    notify('_x.ai/queue/changed', { sessionId, runningPromptId: id })
    // One that never says it is over, and one that goes on sending for a while.
    if (play.mute) return words(sessionId, ' and late: ')
    if (play.card) return void permission(sessionId, 'late', 'run_terminal_command', 'execute', { command: 'echo late' }).then(() => done())
    let n = play.chunks || 0
    const more = setInterval(() => { if (n-- > 0) words(sessionId, '.'); else clearInterval(more) }, 200)
    const done = () => { words(sessionId, ' and late: ' + late.splice(0).join()); notify(play.replay ? '_x.ai/session/update' : '_x.ai/session_notification', { sessionId, update: { sessionUpdate: 'turn_completed', prompt_id: id } }) }
    setTimeout(done, play.lateMs || 400)
  }, 30)
  return { stopReason: 'end_turn', _meta: { ...used, totalTokens: 12000, modelId: model } }
}

const handlers = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { embeddedContext: true }, mcpCapabilities: { http: true, sse: true }, sessionCapabilities: { close: {}, list: {}, resume: {} } },
    authMethods: [{ id: 'xai.api_key', name: 'API key' }, ...(play.signedIn === false ? [] : [{ id: 'cached_token', name: 'Cached' }])], _meta: play.foreign ? {} : { grokShell: true, agentVersion: '2.0.25', modelState: state() } }),
  authenticate: () => { log('authenticate'); throw new Refused(-32603, 'would open a browser') },
  '_x.ai/auth/info': () => { if (play.expired) throw new Refused(-32000, 'expired', { token: 'private-token' }); return { result: { methodId: 'cached_token', email: play.email || 'one@example.com' } } },
  '_x.ai/billing': () => { if (play.noBilling) throw new Refused(-32601, 'Method not found'); return { config: play.billing || { creditUsagePercent: 42.5, currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', start: '2026-12-21T00:00:00Z', end: '2099-12-28T00:00:00Z' } }, on_demand_enabled: false, subscription_tier: play.tier || 'SuperGrok' } },
  '_x.ai/models/list': () => ({ result: state() }),
  'session/new': (p) => { start(p._meta); if (play.expired) throw new Refused(-32000, 'expired'); const id = 's' + Date.now() + Math.random().toString(36).slice(2, 6); fs.writeFileSync(session(id), '{}'); log('new', { id, servers: p.mcpServers, meta: p._meta, cwd: p.cwd }); return { sessionId: id, configOptions: options() } },
  'session/resume': (p) => { start(p._meta); log('resume', { id: p.sessionId, meta: p._meta }); if (!fs.existsSync(session(p.sessionId))) throw new Refused(-32603, 'Internal error', { code: 'FS_NOT_FOUND', message: 'Path not found.' }); return { configOptions: options() } },
  'session/close': () => ({}),
  'session/set_config_option': (p) => { log('set', { id: p.configId, value: p.value }); if (p.configId === 'model') model = p.value; else effort = p.value; return { configOptions: options() } },
  'session/prompt': prompt,
  '_x.ai/interject': (p) => { log('interject', { text: p.text, content: p.content.map((b) => b.type) }); if (play.deaf) throw new Refused(-32602, 'session not found'); if (play.late) { late.push(p.text) } else added.push(p.text); setTimeout(() => stop(), 50); return { result: { status: 'queued' } } },
}
require('node:readline').createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line)
  if (!m.method) { if (open.has(m.id)) { open.get(m.id)(m.result || {}); open.delete(m.id) } return }
  if (m.id === undefined) {
    if (m.method === 'session/cancel') { log('cancel'); cancelled = true; stop() }
    else log('notified', { method: m.method, params: m.params })
    return
  }
  try {
    if (!handlers[m.method]) throw new Refused(-32601, 'Method not found')
    out({ id: m.id, result: await handlers[m.method](m.params) })
  } catch (e) { out({ id: m.id, error: { code: e.code || -32603, message: e.message, data: e.data } }) }
}).on('close', () => process.exit(0))
