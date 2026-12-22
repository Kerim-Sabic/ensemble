// Google Colab through one shared connection: a page is opened once however many agents ask, a page that never comes or
// goes away is followed by a fresh start, pictures come back as pictures, no agent is given Google's program itself, and
// the person is asked once in a chat. Google's program is a stand-in in memory: nothing is downloaded or opened.
// The real program against a stand-in page is `pnpm colab:loopback`.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ColabBridge, colabTools, OPEN_TOOL, shown, type ColabPeer } from '../../src/main/colab'
import { ConnectorStore, onPath, type ToolLister } from '../../src/main/connectors'
import { CATALOG, COLAB, teamServed } from '../../src/shared/connectors'
import { catalogMatches, toolHits } from '../../src/renderer/src/components/connectorsView'
import { leadBriefing, type BriefingContext } from '../../src/main/prompts'
import { describeTool } from '../../src/shared/tools'
import type { Account } from '../../src/shared/types'
import type { AgentSession } from '../../src/main/session'
import type { TeamTool } from '../../src/main/providers/types'
import type { Checks } from './ctx'

/** Google's program: its open tool, and the notebook's tools once a page is there. */
function google(o: { pages: boolean[]; opens?: number; dies?: boolean }) {
  const log = { starts: 0, opened: 0, closed: 0, calls: [] as string[], page: false }
  const connect = async (): Promise<ColabPeer> => {
    const comes = o.pages[Math.min(log.starts, o.pages.length - 1)]
    log.starts++
    log.page = false
    let open = true
    return {
      tools: async () => {
        if (!open) throw new Error('Connection closed')
        return [{ name: OPEN_TOOL }, ...(log.page ? [{ name: 'add_code_cell', description: 'Adds a code cell', inputSchema: { type: 'object', properties: { code: { type: 'string' } } } }, { name: 'run_code_cell', description: 'Runs a cell' }] : [])]
      },
      call: async (name, args) => {
        if (name === OPEN_TOOL) {
          log.opened++
          await new Promise((r) => setTimeout(r, o.opens ?? 15))
          log.page = comes
          return { content: [{ type: 'text', text: String(comes) }] }
        }
        log.calls.push(`${name} ${JSON.stringify(args)}`)
        if (args.fail) throw new Error('Request timed out')
        return { content: [{ type: 'text', text: 'loss 0.12' }, { type: 'image', data: 'aGk=', mimeType: 'image/png' }] }
      },
      close: async () => { open = false; log.closed++ },
    }
  }
  return { log, connect }
}
const QUICK = { page: 500, tools: 60, call: 500 }

const checks: Checks = async (c) => {
  const { check, same, until } = c
  const yes = async () => null

  // One page for everyone.
  {
    const g = google({ pages: [true] })
    const b = new ColabBridge(g.connect, QUICK)
    const [open, run] = colabTools(b, 'chat-a', yes)
    const early = await run.run({ tool: 'add_code_cell' })
    check('colab: before a page is open, an agent is told to open one', typeof early === 'object' && !!early.isError && /colab_open/.test(early.text) && g.log.starts === 0)
    const three = await Promise.all([open.run({}), open.run({}), colabTools(b, 'chat-a', yes)[0].run({})])
    same('colab: three agents that ask together get one page', [g.log.starts, g.log.opened], [1, 1])
    const said = String(three[0])
    check('colab: the notebook’s own tools are listed with their inputs, Google’s opening tool is not', /add_code_cell/.test(said) && /"code"/.test(said) && !said.includes(OPEN_TOOL))
    check('colab: the advice covers keys, the GPU, long runs and keeping results', /Never put keys/.test(said) && /nvidia-smi/.test(said) && /background/.test(said) && /files\.download/.test(said))
    await open.run({})
    same('colab: asking again goes on with the same notebook', [g.log.starts, g.log.opened], [1, 1])
    const out = await run.run({ tool: 'run_code_cell', input: { id: 3 } })
    same('colab: text and pictures come back', out, { text: 'loss 0.12', images: [{ data: 'aGk=', mime: 'image/png' }] })
    same('colab: the call reaches the notebook as it was made', g.log.calls, ['run_code_cell {"id":3}'])
    const wrong = await run.run({ tool: 'rm_all' })
    check('colab: a tool the notebook does not have is refused with the ones it has', typeof wrong === 'object' && !!wrong.isError && /run_code_cell/.test(wrong.text) && g.log.calls.length === 1)
    const inner = await run.run({ tool: OPEN_TOOL })
    check('colab: a second page cannot be opened around colab_open', typeof inner === 'object' && !!inner.isError && g.log.opened === 1)
    const slow = await run.run({ tool: 'run_code_cell', input: { fail: true } })
    check('colab: a long cell is not called failed', typeof slow === 'object' && !!slow.isError && /may still be running/.test(slow.text))
    // A second chat: a yes to Colab is not a yes to the notebook of the first one.
    const bare = await colabTools(b, 'chat-b', yes)[1].run({ tool: 'run_code_cell', input: { id: 4 } })
    check('colab: a chat that was not let into this notebook cannot use it', typeof bare === 'object' && !!bare.isError && g.log.calls.length === 2)
    const shy = await colabTools(b, 'chat-b', yes)[0].run({})
    check('colab: nor see what is open', typeof shy === 'object' && !!shy.isError && !/add_code_cell/.test(shy.text))
    const which = (await b.at('chat-b'))!.round
    same('colab: the open notebook is another chat’s for it, and its own for the first', [await b.at('chat-b'), (await b.at('chat-a'))?.seat, await b.join('chat-b', which + 1), await b.join('chat-b', which), (await b.at('chat-b'))?.seat], [{ round: which, owner: 'chat-a', seat: null }, 'owner', false, true, 'guest'])
    check('colab: once let in, it is told that the notebook is shared', !/Another chat/.test(said) && /Another chat/.test(String(await colabTools(b, 'chat-b', yes)[0].run({}))))
    // The page is closed in the browser.
    g.log.page = false
    const gone = await run.run({ tool: 'run_code_cell' })
    check('colab: once the page is closed, the next call says so', typeof gone === 'object' && !!gone.isError && /colab_open/.test(gone.text))
    same('colab: a notebook whose page is gone is nobody’s', await b.at('chat-c'), null)
    // Let into that notebook, a chat never opens one of its own on the strength of it.
    const guest = await colabTools(b, 'chat-b', async () => which)[0].run({})
    check('colab: a yes to another chat’s notebook opens no new page once that one is closed', typeof guest === 'object' && !!guest.isError && /closed meanwhile/.test(guest.text) && g.log.opened === 1 && !(await b.join('chat-c', which)))
    await open.run({})
    same('colab: and opening again starts Google’s program afresh', [g.log.starts, g.log.closed, g.log.opened], [2, 1, 2])
    same('colab: the new notebook is only of the chat that opened it', [b.has('chat-a'), b.has('chat-b'), (await b.at('chat-b'))!.round > which], [true, false, true])
    await b.close()
    same('colab: closing leaves nothing running', [g.log.closed, await b.live()], [2, null])
  }

  // The page never comes: the next try is a new start, because Google's program takes no page after that.
  {
    const g = google({ pages: [false, true] })
    const b = new ColabBridge(g.connect, QUICK)
    const [open] = colabTools(b, 'chat-a', yes)
    const first = await open.run({})
    check('colab: no page within the time is said in words the person can act on', typeof first === 'object' && !!first.isError && /signed in to Google/.test(first.text))
    same('colab: and Google’s program is ended', [g.log.starts, g.log.closed], [1, 1])
    check('colab: the second try works', /Connected/.test(String(await open.run({}))) && g.log.starts === 2)
    await b.close()
  }

  // Switched off while it was opening.
  {
    const g = google({ pages: [true], opens: 60 })
    const b = new ColabBridge(g.connect, QUICK)
    const going = b.open('chat-a').then(() => 'open', () => 'failed')
    await new Promise((r) => setTimeout(r, 20))
    await b.close()
    same('colab: closed while a page is opening, it does not stay connected', [await going, await b.live()], ['failed', null])
  }

  // Access is taken away while the notebook is looked at, and its tab is closed: no new page, nothing run, nothing shown.
  for (const [what, tab] of [['with its tab closed', false], ['with its tab open', true]] as const) {
    const g = google({ pages: [true] })
    let may = true, slow = false
    const b = new ColabBridge(async () => {
      const p = await g.connect()
      return { ...p, tools: async () => { if (slow) await new Promise((r) => setTimeout(r, 30)); return p.tools() } }
    }, QUICK)
    const [open, run] = colabTools(b, 'chat-a', yes, () => may)
    await open.run({})
    slow = true
    const both = [open.run({}), run.run({ tool: 'run_code_cell' })]
    may = false
    g.log.page = tab
    const said = await Promise.all(both)
    check(`colab: access taken away during the look at the notebook, ${what}: no page opens and nothing runs`, said.every((x) => typeof x === 'object' && !!x.isError) && g.log.starts === 1 && !g.log.calls.length, JSON.stringify([said, g.log]))
    await b.close()
  }

  // The same while Google's program starts, which can take minutes the first time: nobody left who may, no page.
  for (const [who, first, second, opens] of [['one agent', false, null, 0], ['the opener of two', false, true, 1], ['the one that waits', true, false, 1], ['both', false, false, 0]] as const) {
    const g = google({ pages: [true] })
    const b = new ColabBridge(async () => { await new Promise((r) => setTimeout(r, 40)); return g.connect() }, QUICK)
    const may = [true, true]
    const calls = [0, 1].slice(0, second === null ? 1 : 2).map((i) => colabTools(b, 'chat-a', yes, () => may[i])[0].run({}))
    await new Promise((r) => setTimeout(r, 15))
    may[0] = first
    may[1] = !!second
    const said = (await Promise.all(calls)).map((x) => typeof x === 'string')
    same(`colab: access taken away while Google’s program starts, ${who}`, [said, g.log.opened, !!(await b.live())], [second === null ? [first] : [first, second], opens, opens === 1])
    may[0] = true
    check(`colab: and it opens again afterwards, ${who}`, /Connected/.test(String(await colabTools(b, 'chat-a', yes, () => may[0])[0].run({}))))
    await b.close()
  }

  // No OK, no page.
  {
    const g = google({ pages: [true] })
    const b = new ColabBridge(g.connect, QUICK)
    const [open, run] = colabTools(b, 'chat-a', async () => 'The user did not allow Google Colab.')
    const a = await open.run({}), d = await run.run({ tool: 'add_code_cell' })
    check('colab: without the person’s OK nothing starts', [a, d].every((x) => typeof x === 'object' && !!x.isError) && g.log.starts === 0)
  }
  check('colab: an empty answer and an error read as what they are', /returned nothing/.test(shown({ content: [] }).text) && shown({ isError: true, content: [{ type: 'text', text: 'NameError' }] }).isError === true)

  // The connector: Ensemble's own tools, never Google's program handed to an agent.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-colab-'))
  try {
    const store = new ConnectorStore(dir)
    const seen: { args: string[]; wait?: number }[] = []
    let closed = 0
    store.connect = async (spec, _headers, wait) => {
      seen.push({ args: spec.args || [], wait })
      const l: ToolLister = { listTools: async () => ({ tools: [{ name: OPEN_TOOL }] }), callTool: async () => ({}), close: async () => { closed++ } }
      return l
    }
    const entry = CATALOG.find((e) => e.id === COLAB)!
    const k = store.put({ name: entry.name, slug: entry.slug, spec: { kind: 'stdio', command: 'something-else', args: ['--x'] }, source: 'catalog', catalogId: COLAB, accounts: ['a1'] })
    same('colab: the program that runs is the one Ensemble pinned', [k.spec.command, k.spec.args?.some((a) => /colab-mcp\/archive\/[0-9a-f]{40}\.zip$/.test(a))], ['uvx', true])
    check('colab: untried, nobody has it', !store.colabFor('a1'))
    const t = await store.test(k.id)
    same('colab: a test names the two tools agents get, and allows time for the first download', [t.ok, t.tools, (seen[0].wait || 0) >= 180_000, closed], [true, ['colab_open', 'colab_run'], true, 1])
    same('colab: only the accounts picked have it', [store.colabFor('a1'), store.colabFor('a2')], [true, false])
    const who = { id: 'a1' } as Account
    same('colab: neither Claude Code nor Codex gets Google’s program itself', [store.forClaude(who), store.forCodex(who)], [{}, {}])
    check('colab: it is served as a team tool', teamServed(COLAB) && toolHits({ ...k, test: t, saved: {} } as never, 'mcp__team__colab_run').length === 1)
    // Without uv, Windows only says that the connection closed. Ensemble says what is missing.
    const PATH = process.env.PATH
    const works = store.connect
    store.connect = async () => { throw new Error('MCP error -32000: Connection closed') }
    process.env.PATH = dir
    const bare = await store.test(k.id)
    process.env.PATH = PATH
    same('colab: a missing uv is named, with where to get it', [bare.ok, bare.error, onPath('uvx', { PATH: dir })], [false, 'uvx is not installed on this computer. Install uv from astral.sh/uv.', false])
    store.connect = works
    await store.test(k.id)
    store.put({ ...k, id: k.id, enabled: false })
    check('colab: switched off, nobody has it and it cannot start', !store.colabFor('a1') && (await store.colab.open('chat-a').then(() => false, (e) => /switched off/.test(String(e)))))
    const demo = new ConnectorStore(path.join(dir, 'demo'), undefined, true)
    demo.connect = async () => { throw new Error('a demo must not start it') }
    const d = demo.put({ name: entry.name, slug: entry.slug, spec: entry.spec, source: 'catalog', catalogId: COLAB })
    same('colab: a demo shows it without starting anything', [(await demo.test(d.id)).ok, demo.colabFor('a1')], [true, false])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  // In a chat: every kind of account gets the same tools, and the person is asked once for all of them.
  {
    const { hub } = await c.freshHub('colab')
    try {
      const store = hub.connectors
      ;(store as unknown as { demo: boolean }).demo = false // the store as it is outside a demo; Google's program stays a stand-in
      const g = google({ pages: [true] })
      store.connect = async () => {
        const p = await g.connect()
        return { listTools: async () => ({ tools: await p.tools() }), callTool: (name, args) => p.call(name, args, { timeout: 500 }), close: () => p.close() }
      }
      const entry = CATALOG.find((e) => e.id === COLAB)!
      const gemini = hub.accounts.add({ name: 'Ada', provider: 'gemini' })
      const team = hub.accounts.accounts.filter((a) => a.provider !== 'operator')
      const session = (chat: { id: string }, a: unknown): AgentSession => (hub as unknown as { session(c: unknown, a: unknown): AgentSession }).session(chat, a)
      const tools = (s: AgentSession): TeamTool[] => (hub as unknown as { toolsFor(s: unknown): TeamTool[] }).toolsFor(s).filter((t) => t.name.startsWith('colab_'))
      const asks = (chat: { id: string }) => Object.values(hub.openChat(chat.id).items).flat().filter((i) => i.kind === 'permission') as { status: string; requestId: string; title: string }[]
      const chat = hub.createChat({ cwd: c.work, title: 'Harbor Audio training' })
      hub.updateChat(chat.id, { permission: 'auto' })
      const [a, b] = team.map((x) => session(chat, x))
      check('colab: nobody has the tools before it is connected', !tools(a).length)
      const k = hub.connectorSave({ name: entry.name, slug: entry.slug, blurb: entry.blurb, spec: entry.spec, source: 'catalog', catalogId: COLAB, accounts: 'all' })
      check('colab: the connector passes its test in the app', (await hub.connectorTest(k.id)).ok)
      same('colab: Claude, ChatGPT and Gemini get the same two tools', team.map((x) => tools(session(chat, x)).map((t) => t.name).join()), team.map(() => 'colab_open,colab_run'))
      check('colab: a Gemini account is one of them', team.some((x) => x.id === gemini.id))
      const brief = leadBriefing((hub as unknown as { briefingContext(c: unknown, a: unknown, tools: boolean): BriefingContext }).briefingContext(chat, team[0], true))
      check('colab: an agent is told it is there, by the name the tools have', /Google Colab \(`mcp__team__colab_\*`\): /.test(brief), brief.match(/.*Colab.*/)?.[0])

      const no = tools(a)[0].run({})
      await until('the person is asked', () => asks(chat).some((i) => i.status === 'pending'))
      check('colab: the question names the agent and Google Colab', asks(chat)[0].title === `${team[0].name} wants to use Google Colab`)
      hub.respondPermission(asks(chat)[0].requestId, 'deny')
      const denied = await no
      check('colab: after a no, nothing was started', typeof denied === 'object' && !!denied.isError && /did not allow/.test(denied.text) && g.log.opened === 0)

      const both = Promise.all([tools(a)[0].run({}), tools(b)[0].run({})])
      await until('the person is asked again when an agent asks again', () => asks(chat).some((i) => i.status === 'pending'))
      same('colab: two agents at once are one question', asks(chat).filter((i) => i.status === 'pending').length, 1)
      hub.respondPermission(asks(chat).find((i) => i.status === 'pending')!.requestId, 'allow')
      check('colab: one yes is for the whole chat', (await both).every((x) => /Connected/.test(typeof x === 'string' ? x : x.text)) && g.log.opened === 1)
      const ran = await tools(b)[1].run({ tool: 'run_code_cell', input: {} })
      check('colab: and the next step does not ask again', typeof ran === 'object' && !ran.isError && ran.images?.length === 1 && asks(chat).every((i) => i.status !== 'pending'))

      // Full access decides everything else by itself. This it leaves to the person, and so does a chat that has had its yes
      // to Colab but not to this notebook.
      const other = hub.createChat({ cwd: c.work, title: 'Northwind render' })
      hub.updateChat(other.id, { permission: 'full' })
      const f = session(other, team[0])
      let judged = 0
      const judge = (hub as unknown as { fullAccess: { decide(...x: unknown[]): unknown } }).fullAccess
      const decide = judge.decide.bind(judge)
      judge.decide = (...x) => (judged++, decide(...x))
      const calls = g.log.calls.length
      const cell = tools(f)[1].run({ tool: 'run_code_cell', input: {} })
      await until('the person is asked at Full access', () => asks(other).some((i) => i.status === 'pending'))
      const card = asks(other)[0] as { title: string; detail?: string; requestId: string }
      check('colab: at Full access the person is asked, no model decides, and the card says whose notebook it is', judged === 0 && card.title === `${team[0].name} wants to use the Colab notebook of “Harbor Audio training”` && /read, change and run everything/.test(card.detail || ''), JSON.stringify([judged, card.title]))
      hub.respondPermission(card.requestId, 'deny')
      const kept = await cell
      check('colab: after a no it has seen nothing of that notebook', typeof kept === 'object' && !!kept.isError && /did not allow/.test(kept.text) && g.log.calls.length === calls)
      const again = tools(f)[1].run({ tool: 'run_code_cell', input: {} })
      await until('it is asked again', () => asks(other).some((i) => i.status === 'pending'))
      hub.respondPermission(asks(other).find((i) => i.status === 'pending')!.requestId, 'allow')
      const let_in = await again
      check('colab: after a yes it can use it', typeof let_in === 'object' && !let_in.isError && g.log.calls.length === calls + 1)
      // Its tab is closed. The other chat was let into that notebook only: it is told so, and then asked the ordinary question.
      const pending = (x: { id: string }) => asks(x).find((i) => i.status === 'pending')
      const starts = g.log.starts
      g.log.page = false
      const lost = await tools(f)[0].run({})
      same('colab: with its tab closed after a yes, the other chat’s notebook is gone, and no page opens for it', [typeof lost === 'object' && !!lost.isError && /closed meanwhile/.test(lost.text), g.log.starts, !!pending(other)], [true, starts, false])
      const fresh = tools(f)[0].run({})
      await until('it is asked the ordinary question', () => !!pending(other))
      same('colab: a page of its own needs the ordinary question', [pending(other)!.title, g.log.starts], [`${team[0].name} wants to use Google Colab`, starts])
      hub.respondPermission(pending(other)!.requestId, 'deny')
      await fresh
      // Closed while the question is waiting.
      await tools(a)[0].run({})
      const third = hub.createChat({ cwd: c.work, title: 'Third' })
      hub.updateChat(third.id, { permission: 'auto' })
      const t3 = session(third, team[0])
      const waits = tools(t3)[0].run({})
      await until('the third chat asks for the notebook', () => !!pending(third))
      const had = g.log.starts
      g.log.page = false
      hub.respondPermission(pending(third)!.requestId, 'allow')
      const told = await waits
      same('colab: a yes to a notebook that was closed while the question waited opens nothing', [typeof told === 'object' && !!told.isError && /closed meanwhile/.test(told.text), g.log.starts, await store.colab.live()], [true, had, null])
      const next = tools(t3)[0].run({})
      await until('it asks again', () => !!pending(third))
      same('colab: then it asks the ordinary question', pending(third)!.title, `${team[0].name} wants to use Google Colab`)
      hub.respondPermission(pending(third)!.requestId, 'deny')
      await next
      // The account of the chat that opened it loses Colab, another one keeps it, while its own notebook is being looked at.
      const opened = g.log.starts
      const owner = tools(a)[0].run({})
      hub.connectorSave({ ...k, id: k.id, spec: entry.spec, accounts: [team[1].id] })
      g.log.page = false
      const lostIt = await owner
      same('colab: an account that loses Colab while it opens gets no page', [typeof lostIt === 'object' && !!lostIt.isError, g.log.starts], [true, opened])
      hub.connectorSave({ ...k, id: k.id, spec: entry.spec, accounts: 'all' })
      if (!store.colabFor(team[0].id)) await hub.connectorTest(k.id)
      // The page goes. The first chat opens a new notebook; the yes of the other one was for the old.
      await store.colab.close()
      await tools(a)[0].run({})
      const late = tools(f)[1].run({ tool: 'run_code_cell', input: {} })
      await until('it is asked for the new notebook', () => asks(other).some((i) => i.status === 'pending'))
      hub.connectorSave({ ...k, id: k.id, spec: entry.spec, enabled: false })
      hub.respondPermission(asks(other).find((i) => i.status === 'pending')!.requestId, 'allow')
      const after = await late
      check('colab: a yes that comes after Colab was switched off starts nothing', typeof after === 'object' && !!after.isError && /no longer available/.test(after.text) && judged === 0)
      const off = await tools(a)[0]?.run({})
      const held = await colabTools(store.colab, chat.id, async () => null)[1].run({ tool: 'run_code_cell' })
      check('colab: switching it off takes the tools away and ends the connection', off === undefined && typeof held === 'object' && !!held.isError)
    } finally {
      await hub.dispose()
    }
  }
  check('colab: people find it by what they want to do', ['gpu', 'train model', 'render', 'google collab', 'colab'].every((q) => catalogMatches(CATALOG.find((e) => e.id === COLAB)!, q)))
  same('colab: the chat names what an agent does there', [describeTool('mcp__team__colab_open', {}).done, describeTool('mcp__team__colab_run', { tool: 'run_code_cell' }).target], ['Opened Google Colab', 'run code cell'])
}
export default checks
