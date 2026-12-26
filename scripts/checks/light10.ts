// 10.0 "every agent starts light and has the current instructions": what an agent is told, when, and how much of it.
import type { Checks, Ctx } from './ctx'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import type { RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'

type Opts = Partial<RuntimeOptions>

/** What the Claude runtime hands its program, without starting one. */
function claudeSends(o: Opts, turns: string[]): string[] {
  const proto = ClaudeRuntime.prototype as unknown as { start(): void }
  const start = proto.start
  const sent: string[] = []
  proto.start = () => {}
  try {
    const rt = new ClaudeRuntime({ permission: 'auto', tools: [], host: { emit: (_: RuntimeEvent) => {} }, ...o } as unknown as RuntimeOptions)
    const inner = rt as unknown as { q: unknown; input: unknown }
    inner.q = { applyFlagSettings: async () => {}, interrupt: async () => {}, close: () => {} }
    inner.input = { push: (m: { message: { content: unknown } }) => void sent.push(String(m.message.content)), close: () => {} }
    for (const text of turns) rt.send({ text, origin: { kind: 'human' } } as TurnInput)
  } finally { proto.start = start }
  return sent
}

/** 1. A conversation that goes on is told its new briefing (the real program: pnpm claude:loopback briefing). */
async function briefings(c: Ctx): Promise<void> {
  const changed = claudeSends({ resumeId: 's', briefing: 'NEW ROLE', briefed: false }, ['/compact', 'one', 'two'])
  c.check('Claude: a changed briefing goes with the next words, once, and never in front of a typed command',
    changed[0] === '/compact' && /^<team-briefing>\nYour role or the team has changed[\s\S]*NEW ROLE[\s\S]*<\/team-briefing>\n\none$/.test(changed[1]!) && changed[2] === 'two')
  c.same('Claude: a conversation that knows its briefing is not told it again', claudeSends({ resumeId: 's', briefing: 'SAME', briefed: true }, ['one']), ['one'])
  c.same('Claude: a new conversation has it as its instructions', claudeSends({ briefing: 'FIRST' }, ['one']), ['one'])
  c.check('Claude: a quick answer has its short briefing for that reply only', /^<team-briefing>\nFor this reply only\./.test(claudeSends({ resumeId: 's', briefing: 'QUICK', passing: true }, ['hi'])[0]!))

  const { hub } = await c.freshHub('light10-brief')
  try {
    const h = hub as unknown as { session(chat: unknown, a: unknown): AgentSession & { briefReply?: unknown }; lead(chat: unknown): { id: string; provider: string } }
    const chat = hub.createChat({ cwd: c.work })
    const mate = hub.accounts.accounts.find((a) => a.provider === 'claude' && a.id !== h.lead(chat).id)!
    const built = (s: AgentSession): Opts => (hub.buildRuntime(s) as unknown as { o: Opts }).o
    const s = h.session(chat, mate)
    built(s)
    hub.onSessionId(s, 'conversation-1')
    c.check('The same role: nothing to tell again', built(s).briefed === true)
    chat.leadId = mate.id
    const led = built(s)
    c.check('A teammate who becomes the lead in its own conversation is told so', led.briefed === false && /the lead in Ensemble/.test(led.briefing || ''))
    c.check('And that once', built(s).briefed === true)
    Object.defineProperty(s, 'briefReply', { value: true, configurable: true })
    c.check('A quick answer in between is for one reply', built(s).passing === true)
    delete s.briefReply
    const after = built(s)
    c.check('And does not count as a new role afterwards', after.briefed === true && !after.passing)
  } finally { await hub.dispose() }
}

const light10: Checks = async (c) => {
  await briefings(c)
}
export default light10
