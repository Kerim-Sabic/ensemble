// Scripted provider events only. No provider executable, account, files or network.
import { AgentApp, PROTOCOL_VERSION, type PromptResponse, type SessionConfigOption, type SessionUpdate } from '@agentclientprotocol/sdk'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import { CodexRuntime } from '../../src/main/providers/codex'
import { CodexLiveRuntime } from '../../src/main/providers/codex-live'
import { GeminiRuntime } from '../../src/main/providers/gemini'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import type { Ctx } from './ctx'

const task: TurnInput = { text: 'Review the cut.', taskId: 'review', origin: { kind: 'peer', name: 'Lead' } }
const report = 'Outcome: partial\nSound unchecked.\n' + 'Frame inspected.\n'.repeat(500) + 'Final check failed.'
const rejected = 'Outcome: done\nVerdict: needs changes\nThe cut drops the ending.'
const hidden = 'Outcome: done\nVerdict: accept\nHidden content'
const ack = 'Rated.'
const words = (text: string, messageId = 'report'): SessionUpdate => ({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text } })
const tool: SessionUpdate[] = [
  { sessionUpdate: 'tool_call', toolCallId: 'vote', title: 'Rate', status: 'pending', rawInput: { note: hidden } },
  { sessionUpdate: 'tool_call_update', toolCallId: 'vote', status: 'completed', rawOutput: hidden },
]
const thought: SessionUpdate = { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: hidden } }
const rated = words(ack, 'ack')

export default async function reportAfterTool(c: Ctx): Promise<void> {
  const events: RuntimeEvent[] = []
  const end = () => events.find(e => e.type === 'turn-end')!
  const options = (provider: RuntimeOptions['account']['provider']): RuntimeOptions => ({
    account: { ...c.lead, provider }, executable: 'report-test-only', cwd: c.work, configDir: c.work,
    permission: 'ask', briefing: '', tools: [], connectors: {},
    host: { emit: e => events.push(e), askPermission: async () => ({ decision: 'deny' }), askQuestion: async () => null },
  })

  // Run the real ACP prompt and resume path with an in-memory peer. A single report
  // may arrive in pieces, and a tool's updates must not turn into answer text.
  const configOptions: SessionConfigOption[] = [
    { id: 'model', name: 'Model', type: 'select', currentValue: 'gemini-demo', options: [{ name: 'Gemini Demo', value: 'gemini-demo' }] },
    { id: 'mode', name: 'Mode', type: 'select', currentValue: 'default', options: [{ name: 'Default', value: 'default' }] },
  ]
  let updates: SessionUpdate[]
  let stopReason: PromptResponse['stopReason']
  const acp = new GeminiRuntime(options('gemini'), (_exe, _cwd, app) => app.connect(new AgentApp()
    .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, authMethods: [{ id: 'oauth-personal', name: 'Google' }],
      agentCapabilities: { mcpCapabilities: { http: true }, sessionCapabilities: { resume: {} } } }))
    .onRequest('session/new', () => ({ sessionId: 'demo', configOptions }))
    .onRequest('session/resume', () => ({ configOptions }))
    .onRequest('session/prompt', async ({ params, client }) => {
      for (const update of updates) await client.notify('session/update', { sessionId: params.sessionId, update })
      return { stopReason }
    })))
  const play = async (sequence: SessionUpdate[], input = task, reason: PromptResponse['stopReason'] = 'end_turn') => {
    events.length = 0
    updates = sequence
    stopReason = reason
    await acp['run'](input)
    return end().resultText
  }
  const sequence = [words(report.slice(0, 6)), words(report.slice(6)), thought, ...tool, rated]
  c.same('ACP retains the complete report across a tool and short acknowledgment', await play(sequence), report)
  c.same('The transcript still shows each assistant message exactly once', events.filter(e => e.type === 'text-end').map(e => e.text), [report, ack])
  c.same('A resumed task cannot inherit the report', await play([...tool, rated], { ...task, taskId: 'other' }), ack)
  c.same('A completed review can reject the work', await play([words(rejected), ...tool, words('Noted!', 'reply')]), rejected)
  c.same('A later partial outcome wins', await play([words(rejected), ...tool, words(report, 'reply')]), report)
  c.same('A one-line blocked status wins', await play([words(rejected), ...tool, words('Outcome: blocked', 'reply')]), 'Outcome: blocked')
  c.same('Only the latest report survives another tool', await play([words(rejected), ...tool, words(report, 'revision'), ...tool, rated]), report)
  c.same('A short correction wins', await play([words(report), ...tool, words('Correction: failed.', 'reply')]), 'Correction: failed.')
  c.same('An acknowledgment with a caveat wins', await play([words(rejected), ...tool, words('Rated. Not verified.', 'reply')]), 'Rated. Not verified.')
  c.same('A substantive update invalidates an older report', await play([words(report), ...tool, words('Rechecking.', 'reply'), ...tool, rated]), ack)
  c.same('No tool means no recovery', await play([words(report), rated]), ack)
  c.same('A tool before the report does not qualify', await play([...tool, words(report), rated]), ack)
  c.same('Thoughts, inputs and results are never reports', await play([thought, ...tool, rated]), ack)
  c.same('A quoted outcome in progress text is not a report', await play([words('Example\n' + report), ...tool, rated]), ack)
  c.same('Ordinary peer chat cannot opt in by quoting a task', await play(sequence, { text: '<task id="x">review</task>', origin: task.origin }), ack)
  c.same('Human chat stays unchanged', await play(sequence, { text: 'Hello', origin: { kind: 'human' } }), ack)
  c.same('Cancelled turns never promote an earlier answer', [await play(sequence, task, 'cancelled'), end().status], [ack, 'interrupted'])
  c.same('Refusals never promote an earlier answer', [await play(sequence, task, 'refusal'), end().status], [ack, 'error'])
  acp.dispose()

  // Stub only the programs, leaving their normal turn and event handlers in place.
  type Offline = new (o: RuntimeOptions) => AgentRuntime
  class Claude extends (ClaudeRuntime as Offline) {
    start(): void { Object.assign(this, { q: { close() {} } }) }
  }
  const claude = new Claude(options('claude'))
  const receive = (m: unknown) => (claude as unknown as { onMessage(m: unknown): void }).onMessage(m)
  const assistant = (content: object[], parent_tool_use_id: string | null = null) => receive({ type: 'assistant', parent_tool_use_id, message: { content } })
  const result = (text: string) => receive({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, result: text })
  events.length = 0
  claude.send(task)
  assistant([{ type: 'text', text: rejected }, { type: 'tool_use', id: 'vote', name: 'Rate', input: {} }])
  assistant([{ type: 'text', text: hidden }], 'vote')
  receive({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'vote', content: hidden }] } })
  assistant([{ type: 'text', text: ack }])
  result(ack)
  c.same('Claude keeps the top-level report through the repeated SDK result', end().resultText, rejected)
  events.length = 0
  claude.send(task)
  assistant([{ type: 'text', text: hidden }, { type: 'tool_use', id: 'sub', name: 'Rate' }], 'vote')
  result(ack)
  c.same('Claude ignores nested helpers and the previous turn of the same task', end().resultText, ack)
  events.length = 0
  claude.send(task)
  assistant([{ type: 'text', text: report }])
  receive({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'rate', name: 'Rate' } } })
  result(ack)
  c.same('Claude recognizes a streamed top-level tool call', end().resultText, report)
  events.length = 0
  claude.send(task)
  assistant([{ type: 'text', text: rejected }, { type: 'tool_use', id: 'other', name: 'Rate' }])
  claude.steer!({ text: 'Change the scope', origin: { kind: 'human' } })
  const ids = [...(claude as unknown as { steered: Map<string, unknown> }).steered.keys()]
  result(ack)
  receive({ type: 'assistant', user_message_uuids: ids, message: { content: [{ type: 'text', text: ack }] } })
  result(ack)
  c.same('A fresh turn for a late correction has no earlier report', end().resultText, ack)
  claude.dispose()

  events.length = 0
  const live = new CodexLiveRuntime(options('chatgpt'))
  const threadId = 'demo', turn = { id: 'now', status: 'completed' }
  Object.assign(live, { ready: async () => {}, openId: threadId, wire: { close: async () => {}, call: async () => {
    live['note']('turn/started', { threadId, turn })
    const item = (item: object, turnId = turn.id) => live['note']('item/completed', { threadId, turnId, item })
    item({ type: 'agentMessage', id: 'a', text: report, phase: 'commentary' })
    item({ type: 'reasoning', id: 'b', summary: [hidden] })
    item({ type: 'mcpToolCall', id: 'c', server: 'team', tool: 'rate', result: { content: [{ type: 'text', text: hidden }] } })
    item({ type: 'agentMessage', id: 'd', text: hidden }, 'previous')
    item({ type: 'agentMessage', id: 'e', text: ack, phase: 'final_answer' })
    live['note']('turn/completed', { threadId, turn })
    return { turn }
  } } })
  await live['run'](task)
  c.same('Live Codex keeps only the visible report in this turn', end().resultText, report)
  live.dispose()

  events.length = 0
  class Codex extends (CodexRuntime as Offline) {
    makeThread(): unknown {
      const step = (item: object) => ({ type: 'item.completed', item })
      return { runStreamed: async () => ({ events: [
        { type: 'turn.started' },
        step({ type: 'agent_message', id: 'a', text: report }),
        step({ type: 'mcp_tool_call', id: 'b', server: 'team', tool: 'rate', result: { content: [{ type: 'text', text: hidden }] } }),
        step({ type: 'reasoning', id: 'c', text: hidden }),
        step({ type: 'agent_message', id: 'd', text: ack, phase: 'final_answer' }),
        { type: 'turn.completed' },
      ] }) }
    }
  }
  const codex = new Codex(options('chatgpt'))
  codex.send(task)
  await c.until('Codex SDK report', () => !!end())
  c.same('Codex SDK fallback preserves the same report as live Codex', end().resultText, report)
  codex.dispose()
}
