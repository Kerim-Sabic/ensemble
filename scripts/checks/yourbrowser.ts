import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { createDemoBrave } from '../../src/main/hands/brave/demo'
import { Hands } from '../../src/main/hands/hands'
import type { AgentSession } from '../../src/main/session'
import type { TeamTool, ToolOutput } from '../../src/main/providers/types'
import type { BrowserFactory } from '../../src/main/hands/types'
import { BraveTabSurface, withTabCheck, type TabEvent, type TabLink } from '../../src/main/hands/brave/surface'
import { FOCUSED_JS } from '../../src/main/hands/page-script'
import type { Account, Chat, HubEvent, Item } from '../../src/shared/types'
import { sortTool, type Where } from '../../src/shared/guard'
import { ACCENT } from '../../src/shared/accents'
import type { Ctx } from './ctx'

// The agents' side of "your browser": when the your_browser tool is offered, what the person is asked and when,
// which tabs an agent may close, that two agents keep a tab each, and what a result looks like. It runs on the
// pretend browser of the demo (src/main/hands/brave/demo.ts): invented tabs kept in memory, no real browser,
// no port, no extension. The bridge and the extension have their own checks (scripts/checks/brave.ts).
export default async function yourbrowser(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = path.join(os.tmpdir(), 'ensemble-auto-yourbrowser')
  const demo = createDemoBrave({ dataDir: dir })
  // The agents' own browser, drawn by the same canned pages: it shows that both tools act on a page the same way.
  const own: BrowserFactory = { create: (hooks) => createDemoBrave().surface(101, hooks) }
  const events: HubEvent[] = []
  const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: (ev) => void events.push(ev), hands: { brave: demo, browser: own } })
  await hub.start()
  for (const found of await hub.accounts.discover()) if (found.signedIn) hub.accounts.add({ name: found.suggestedName, provider: found.provider, configDir: found.configDir })
  await hub.accounts.refresh()
  type Reach = { session(chat: Chat, a: Account): AgentSession; toolsFor(s: AgentSession): TeamTool[]; brief(chat: Chat, a: Account, tools: boolean): string }
  const h = hub as unknown as Reach
  const [lead, mate] = hub.accounts.accounts
  const sessions: AgentSession[] = []
  const open = (title: string): { chat: Chat; a: AgentSession; b: AgentSession } => {
    const chat = hub.createChat({ cwd: c.work, title })
    const a = h.session(chat, lead)
    const b = h.session(chat, mate)
    sessions.push(a, b)
    return { chat, a, b }
  }
  const tool = (s: AgentSession, name = 'your_browser'): TeamTool | undefined => h.toolsFor(s).find((t) => t.name === name)
  const said = (o: string | ToolOutput): string => (typeof o === 'string' ? o : o.text)
  type Ask = Extract<Item, { kind: 'permission' }>
  const asks = (): Ask[] => sessions.flatMap((s) => s.items.filter((i): i is Ask => i.kind === 'permission' && i.status === 'pending'))
  /**
   * One call of the tool. Bounded: a call left waiting on a question nobody expected is a failed check here,
   * not a run that never ends. The stray question is then answered no, so what follows starts clean.
   */
  const use = (s: AgentSession, a: Record<string, unknown>, name = 'your_browser'): Promise<string> => {
    let settled = false
    const call = (tool(s, name) as TeamTool).run(a).then(said).finally(() => (settled = true))
    const late = c.pause(8000).then(() => {
      // A call that came back in time leaves this timer behind: it must not touch a later step's question.
      if (settled) return ''
      for (const ask of asks()) hub.respondPermission(ask.requestId, 'deny')
      return `NOT ANSWERED: ${JSON.stringify(a)} was still waiting after 8 seconds`
    })
    return Promise.race([call, late])
  }
  /** Waits for the person to be asked, answers, and says what the question was. No question in time is an empty answer, for the check to catch. */
  const answer = async (decision: 'allow' | 'always' | 'deny'): Promise<{ titles: string[]; remember: boolean | undefined; tool: string }> => {
    await c.until('a question to the person about their browser', () => asks().length > 0, 3000).catch(() => undefined)
    const open = asks()
    if (!open.length) return { titles: [], remember: undefined, tool: '' }
    hub.respondPermission(open[0].requestId, decision)
    return { titles: open.map((a) => a.title), remember: open[0].canRemember, tool: open[0].toolName }
  }
  const steps = (s: AgentSession): Extract<Item, { kind: 'screen' }>[] => s.items.filter((i): i is Extract<Item, { kind: 'screen' }> => i.kind === 'screen')
  const NORTHWIND = 'docs.northwind.example'
  const HARBOR = 'shop.harboraudio.example'

  try {
    // ───────────── when the tool is offered ─────────────
    const one = open('Harbor Audio order')
    same('the person is asked by default', hub.settings.yourBrowser, 'ask')
    check('with the browser connected and the setting not off, agents are offered your_browser', !!tool(one.a) && !!tool(one.b))
    check('its description says whose browser it is, to prefer the built-in one, and to act with care', /user's own Brave/.test(tool(one.a)!.description) && /Prefer your built-in `browser`/.test(tool(one.a)!.description) && /Act carefully/.test(tool(one.a)!.description))
    check('and the briefing has its one line', h.brief(one.chat, lead, true).includes("`your_browser` works in the user's own browser"))
    const bare = new Hands({ dataDir: dir, settings: () => hub.settings, updateSettings: () => undefined, emit: () => undefined, frame: () => undefined, stop: () => undefined }, {})
    check('without the driver of the extension nothing is offered', bare.abilities().yourBrowser === false && !bare.toolsFor(one.a).some((t) => t.name === 'your_browser'))
    await hub.updateSettings({ yourBrowser: 'off' })
    check('switched off in Settings: not offered, not in the briefing', !tool(one.a) && !h.brief(one.chat, lead, true).includes('your_browser'))
    await hub.updateSettings({ yourBrowser: 'ask' })
    const before = events.filter((e) => e.type === 'brave').length
    demo.setConnected(false)
    const off = events.filter((e) => e.type === 'brave').at(-1)
    check('the browser is closed: the window is told, and the tool is no longer offered', events.filter((e) => e.type === 'brave').length === before + 1 && off?.type === 'brave' && off.status.state === 'paired' && !tool(one.a))
    demo.setConnected(true)
    check('it comes back: offered again', !!tool(one.a) && events.filter((e) => e.type === 'brave').at(-1)?.type === 'brave')
    const w: Where = { cwd: 'C:\\work\\shop', home: 'C:\\Users\\ada', secrets: [], sandboxedShell: false, windows: true }
    same('a run nobody is watching never gets the person\'s browser', sortTool('mcp__team__your_browser', { action: 'tabs' }, w).cls, 'never')

    // ───────────── the first use in a chat asks ─────────────
    const first = use(one.a, { action: 'tabs' })
    const q1 = await answer('deny')
    same('the first use in a chat asks the person, naming the agent and the browser', q1, { titles: [`${lead.name} wants to use your Brave`], remember: true, tool: 'mcp__team__your_browser' })
    check('a no is told to the agent plainly, and nothing was looked at', /did not allow use of their own browser in this chat/.test(await first) && steps(one.a).length === 0)
    const second = use(one.a, { action: 'tabs' })
    await answer('allow')
    const listed = await second
    same('after a yes the tabs are listed: every tab, whose it is, which is in front', listed.split('\n').slice(0, 4), [
      'Your Brave · 3 tabs are open',
      `[tab 101] "Pricing · Northwind docs" https://${NORTHWIND}/pricing (the user's own, in front)`,
      `[tab 102] "Your orders · Harbor Audio" https://${HARBOR}/orders (the user's own)`,
      `[tab 103] "Storefront (local)" http://localhost:5173/ (the user's own)`,
    ])
    await use(one.b, { action: 'tabs' })
    await use(one.a, { action: 'tabs' })
    same('the yes holds for the chat: nobody is asked again, not the same agent, not a teammate', asks().length, 0)

    // ───────────── the first acting step on each site asks; looking never does ─────────────
    const opening = use(one.a, { action: 'new_tab', url: `${NORTHWIND}/pricing` })
    const q2 = await answer('allow')
    same('acting on a site for the first time asks about that site, once, with no "always"', q2, { titles: [`Let ${lead.name} act on ${NORTHWIND} in your Brave?`], remember: false, tool: 'mcp__team__your_browser' })
    const opened = await opening
    same('a result starts with whose browser and which page, then says what was done, then the same outline as the browser tool', opened.split('\n').slice(0, 5), [
      'Your Brave · Pricing · Northwind docs',
      'Opened a new tab, number 201. It is your current tab.',
      `Opened ${NORTHWIND}.`,
      `<page title="Pricing · Northwind docs" address="https://${NORTHWIND}/pricing">`,
      'The whole page fits in view.',
    ])
    check('the outline numbers what can be acted on', opened.includes('[1] textbox "Search the docs" (empty)') && opened.includes('[2] link "Billing FAQ"') && opened.trimEnd().endsWith('</page>'))
    check('the tab is the agents\' own, opened in front', (await demo.tabs()).some((t) => t.id === 201 && t.ours && t.active))
    const typed = await use(one.a, { action: 'type', ref: 1, text: 'annual', submit: true })
    const clicked = await use(one.a, { action: 'click', ref: 2 })
    check('more steps on the same site ask nothing', asks().length === 0 && typed.includes('Typed "annual" into "Search the docs" and pressed Enter.') && clicked.startsWith('Your Brave · Billing FAQ · Northwind docs\nClicked "Billing FAQ".'))
    same('the tab itself is told who is working in it and what was just done, in the colour of that agent', demo.marks()[201], { agent: lead.name, doing: 'Clicked "Billing FAQ"', color: ACCENT[lead.accent].to })
    const switched = await use(one.a, { action: 'switch_tab', tab: 102 })
    same('moving to another tab takes the mark off the one that was left', [demo.marks()[201], demo.marks()[102]?.doing], [undefined, 'Switched to "Your orders · Harbor Audio"'])
    check('switching to one of the person\'s tabs asks nothing, and says whose it is', asks().length === 0 && switched.startsWith('Your Brave · Your orders · Harbor Audio\nSwitched to tab 102. It is your current tab, and it is one of the user\'s own: act in it with care.'))
    const looked = [await use(one.a, { action: 'look' }), await use(one.a, { action: 'read' }), await use(one.a, { action: 'find', text: 'HA-2041' }), await use(one.a, { action: 'scroll', direction: 'down' }), await use(one.a, { action: 'wait', amount: 0.2 }), await use(one.a, { action: 'back' })]
    check('looking, reading, finding, scrolling and waiting on a site never ask', asks().length === 0 && looked.every((t) => t.startsWith('Your Brave · Your orders · Harbor Audio')) && looked[1].includes('Signed in as Ada.') && looked[2].includes('Found "HA-2041"'))
    const track = use(one.a, { action: 'click', ref: 2 })
    const q3 = await answer('deny')
    same('a click on a site not yet agreed to asks first', q3.titles, [`Let ${lead.name} act on ${HARBOR} in your Brave?`])
    check('a no leaves the page as it was, and says what is still possible', /did not allow you to act on shop\.harboraudio\.example in their browser\. You may still look at it and read it\./.test(await track) && !(await use(one.a, { action: 'read' })).includes('left the depot'))
    const again = use(one.a, { action: 'click', ref: 2 })
    await answer('allow')
    check('asked again after a no; with a yes the click happens', (await again).includes('HA-2041 left the depot this morning'))
    const mateActs = await use(one.b, { action: 'open', url: `${HARBOR}/account` })
    check('a site agreed to is agreed for the chat: a teammate acts there without a question', asks().length === 0 && mateActs.includes('Account · Harbor Audio'))
    check('with no tab yet, open makes a tab of the agent\'s own instead of taking one of the person\'s', mateActs.includes('Opened a new tab, number 202.') && (await demo.tabs()).filter((t) => !t.ours).every((t) => t.url !== `https://${HARBOR}/account`))
    const secret = (await (tool(one.b) as TeamTool).run({ action: 'type', ref: 2, text: 'hunter2' })) as ToolOutput
    check('a password box is refused: passwords are for the person', secret.isError === true && /^That did not work: That is a password box\. Passwords are for the person to type/.test(secret.text))
    same('there is no sign-in action here: the person is signed in already', await use(one.a, { action: 'sign_in', url: `${HARBOR}/account` }), '"sign_in" is not something the your_browser tool does. Use tabs, new_tab, switch_tab, close_tab, open, click, type, select, press, scroll, back, forward, reload, find, look, read or wait.')

    same('only web addresses are opened among the sign-ins of the person: not a script, a file or a page of the browser itself', [await use(one.a, { action: 'open', url: 'javascript:alert(1)' }), await use(one.a, { action: 'new_tab', url: 'C:/Users/ada/notes.html' }), await use(one.a, { action: 'open', url: 'brave://settings' })].map((t) => t.startsWith('Only web addresses can be opened')), [true, true, true])

    // ───────────── two agents, a tab each ─────────────
    const leadTabs = await use(one.a, { action: 'tabs' })
    const mateTabs = await use(one.b, { action: 'tabs' })
    check('each agent has its own current tab, marked in its own list', /\[tab 102\][^\n]*your current tab/.test(leadTabs) && !/\[tab 202\][^\n]*your current tab/.test(leadTabs) && /\[tab 202\][^\n]*opened by agents[^\n]*your current tab/.test(mateTabs) && !/\[tab 102\][^\n]*your current tab/.test(mateTabs))
    const [leadReads, mateReads] = await Promise.all([use(one.a, { action: 'read' }), use(one.b, { action: 'read' })])
    check('and at the same moment each reads its own page', leadReads.includes('Order HA-2041') && !leadReads.includes('Change your password') && mateReads.includes('Change your password') && !mateReads.includes('Order HA-2041'))
    const shown = events.filter((e): e is Extract<HubEvent, { type: 'screen' }> => e.type === 'screen' && e.screen.kind === 'brave')
    check('each agent\'s tab is a screen of its own kind, so it never takes the place of its built-in browser in the window', shown.some((e) => e.screen.accountId === lead.id) && shown.some((e) => e.screen.accountId === mate.id) && hub.hands.states().filter((s) => s.kind === 'brave').length === 2)
    check('the steps are in the chat like browser steps, under the person\'s browser', steps(one.a).length > 8 && steps(one.a).every((s) => s.surface === 'brave') && steps(one.a).some((s) => s.label === 'Clicked "Track order HA-2041"' && s.status === 'done') && steps(one.a).some((s) => s.label === 'Looked at 3 open tabs'))

    // One agent to a tab: the numbers to click by live in the page, so a second agent's look would renumber it under the first.
    same('a tab a teammate is at work in is not shared', await use(one.b, { action: 'switch_tab', tab: 102 }),
      `That did not work: ${lead.name} is working in tab 102 right now, and a tab takes one agent at a time. Use another tab, or open the same page in a tab of your own with new_tab.`)
    check('the one turned away keeps its own tab, and the mark on the other is untouched', /\[tab 202\][^\n]*your current tab/.test(await use(one.b, { action: 'tabs' })) && demo.marks()[102]?.agent === lead.name)
    hub.hands.release(one.a)
    check('a tab of the person\'s own is let go of when the turn ends: no screen and no mark stay on it', !hub.hands.states().some((x) => x.kind === 'brave' && x.accountId === lead.id) && !demo.marks()[102])
    check('a tab an agent opened stays held between turns', hub.hands.states().some((x) => x.kind === 'brave' && x.accountId === mate.id))
    check('a teammate that is away from its tab hands it over', (await use(one.b, { action: 'switch_tab', tab: 102 })).includes('Switched to tab 102'))
    check('and is told so at its next step, instead of clicking in a page it no longer knows',
      (await use(one.a, { action: 'click', ref: 1 })).startsWith(`${mate.name} took over tab 102 while you were away from it. You have no current tab`))
    hub.hands.release(one.b)
    await use(one.b, { action: 'switch_tab', tab: 202 })
    check('the first takes its tab up again once the other has left it', (await use(one.a, { action: 'switch_tab', tab: 102 })).includes('Switched to tab 102'))
    await use(one.a, { action: 'find', text: 'Ada' })
    hub.hands.release(one.b)
    check('when an agent has finished its turn its mark comes off, and a teammate still at work keeps theirs', !demo.marks()[202] && demo.marks()[102]?.agent === lead.name)

    // ───────────── only the agents' own tabs can be closed ─────────────
    same('a tab of the person\'s is never closed', await use(one.a, { action: 'close_tab', tab: 101 }), "That tab is the user's own, not one an agent opened, so it stays open. Ask the user to close it if it should go.")
    same('nor is the agent\'s current tab, when that is one of the person\'s', await use(one.a, { action: 'close_tab' }), "That tab is the user's own, not one an agent opened, so it stays open. Ask the user to close it if it should go.")
    check('and it is still open', (await demo.tabs()).some((t) => t.id === 101) && (await demo.tabs()).some((t) => t.id === 102))
    const closed = await use(one.b, { action: 'close_tab' })
    check('a tab an agent opened is closed, and the agent is told it has no tab now', closed === 'Your Brave · Closed the tab "Account · Harbor Audio". You have no current tab now: use new_tab or switch_tab before the next step.' && !(await demo.tabs()).some((t) => t.id === 202))
    check('with no current tab, a step says how to get one', /^You have no current tab in the user's Brave\. Use new_tab/.test(await use(one.b, { action: 'look' })))
    same('a tab that is not there is said so', await use(one.a, { action: 'switch_tab', tab: 999 }), 'That did not work: No open tab has the number 999. Use the tabs action to list them.')
    // The person closes the tab an agent is on.
    await use(one.a, { action: 'switch_tab', tab: 201 })
    await demo.close(201)
    check('the person closed the agent\'s tab: its next step says so and how to carry on', /^Your current tab was closed\. You have no current tab/.test(await use(one.a, { action: 'look' })))

    // ───────────── two agents ask at once: one question ─────────────
    const two = open('Northwind docs')
    const both = Promise.all([use(two.a, { action: 'tabs' }), use(two.b, { action: 'tabs' })])
    await c.until('the question for the new chat', () => asks().length > 0, 3000).catch(() => undefined)
    await c.pause(50)
    same('a new chat asks again, and two agents asking at once make one question', asks().length, 1)
    check('the question says what "Always allow" covers: every chat, and the question for each site too',
      /Always allow.*both prompts for all chats and sites until you choose Ask first in Settings/.test(asks()[0]?.detail || ''))
    check('the first question explains Stop clears temporary approvals',
      /Stop in the extension clears these temporary approvals/.test(asks()[0]?.detail || ''))
    if (asks().length) hub.respondPermission(asks()[0].requestId, 'always')
    check('both are answered by it', (await both).every((t) => t.startsWith('Your Brave · ')))
    same('"always" switches the questions off in Settings', hub.settings.yourBrowser, 'on')

    // ───────────── no questions when they are switched off, or the chat has full access ─────────────
    const three = open('Storefront')
    const free = await use(three.a, { action: 'new_tab', url: 'localhost:5173' })
    const added = await use(three.a, { action: 'click', ref: 2 })
    check('set to on: a new chat, a new site, an acting step, and nothing is asked', asks().length === 0 && free.startsWith('Your Brave · Storefront (local)') && added.includes('Added. The cart holds 1 item.'))
    await hub.updateSettings({ yourBrowser: 'ask' })
    const four = open('Full access chat')
    four.chat.permission = 'full'
    // At full access a question is not put to the person but to a second model. Neither is wanted here: count both.
    let judged = 0
    const judge = hub.decideForYou.bind(hub)
    hub.decideForYou = (s, ask) => {
      judged++
      return judge(s, ask)
    }
    const full = [await use(four.a, { action: 'tabs' }), await use(four.a, { action: 'new_tab', url: `${NORTHWIND}/billing-faq` }), await use(four.a, { action: 'click', ref: 1 })]
    check('a chat with full access is never asked, though the setting says ask: not the person, and no second model in their place', asks().length === 0 && judged === 0 && !four.a.items.some((i) => i.kind === 'permission') && full[1].includes('Billing FAQ · Northwind docs') && full[2].startsWith('Your Brave · Pricing · Northwind docs'))

    // ───────────── it goes away mid-chat; a closed chat forgets what it was allowed ─────────────
    const held = tool(three.a) as TeamTool
    demo.setConnected(false)
    check('the browser is closed mid-chat: a call says so and points to the built-in browser', /^The user's Brave is not connected right now: it is closed, or the Ensemble extension in it is stopped\. Use the built-in browser/.test(said(await held.run({ action: 'tabs' }))))
    demo.setConnected(true)
    const afterReconnect = use(one.a, { action: 'tabs' })
    const renewed = await answer('allow')
    check('reconnecting cannot reuse a profile’s chat permissions', renewed.titles.length === 1 && (await afterReconnect).startsWith('Your Brave · '))
    const inflight = use(one.a, { action: 'new_tab', url: NORTHWIND + '/pricing' })
    await c.until('the site request after reconnecting', () => asks().length > 0, 3000)
    const queued = use(one.a, { action: 'new_tab' })
    const beforeOff = (await demo.tabs()).length
    await hub.updateSettings({ yourBrowser: 'off' })
    await hub.updateSettings({ yourBrowser: 'ask' })
    const cancelled = await Promise.all([inflight, queued])
    check('switching off cancels pending and queued actions, even if switched straight back on',
      asks().length === 0 && cancelled.every(t => /cancelled/i.test(t)) && (await demo.tabs()).length === beforeOff, cancelled.join(', '))
    hub.hands.closeChat(one.chat.id)
    const afresh = use(one.a, { action: 'tabs' })
    const q4 = await answer('allow')
    check('a chat that was closed is asked again when it is used again', q4.titles[0] === `${lead.name} wants to use your Brave` && (await afresh).startsWith('Your Brave · '))

    // ───────────── the agents' own browser still works the same way, through the same code ─────────────
    const mine = await use(one.a, { action: 'open', url: `${NORTHWIND}/pricing` }, 'browser')
    check('the built-in browser acts on a page the same way and says nothing of the person\'s browser', mine.startsWith(`Opened ${NORTHWIND}.\n<page title="Pricing · Northwind docs"`) && mine.includes('[1] textbox "Search the docs" (empty)') && steps(one.a).at(-1)?.surface === 'browser')
    same('and keeps its own list of actions', await use(one.a, { action: 'tabs' }, 'browser'), '"tabs" is not something the browser tool does. Use open, click, type, select, press, scroll, back, forward, reload, find, look, read, wait, sign_in or close.')
    same('closing it is its own action', await use(one.a, { action: 'close' }, 'browser'), 'The browser is closed.')
  } finally {
    await hub.dispose()
    await demo.stop()
  }

  // ───────────── one real tab surface on a pretend link: boxes, password boxes, and tabs that were let go of ─────────────
  const sent: { method: string; params: Record<string, unknown> }[] = []
  const page = { password: false, box: false, onTab: false, boxDuringStep: false }
  let tell: (ev: TabEvent) => void = () => undefined
  const link: TabLink = {
    async call<R>(method: string, params?: unknown): Promise<R> {
      const q = (params || {}) as { method?: string; params?: Record<string, unknown> }
      sent.push({ method: method === 'cdp.send' ? String(q.method) : method, params: q.params || {} })
      if (method !== 'cdp.send') return {} as R
      const code = String(q.params?.expression || '')
      if (q.method === 'Runtime.evaluate') {
        if (page.box) throw new Error('The page did not answer in time.')
        if (code === 'document.readyState' && page.boxDuringStep) {
          page.boxDuringStep = false
          tell({ kind: 'cdp', method: 'Page.javascriptDialogOpening', params: { type: 'confirm', message: 'Leave the cart?' } })
        }
        const value = code === FOCUSED_JS ? { editable: true, password: page.password } : code === 'document.readyState' ? 'complete' : code.includes('innerWidth') ? { w: 1000, h: 700 } : 'Example text'
        return { result: { value } } as R
      }
      if (q.method === 'Input.dispatchKeyEvent' && q.params?.key === 'Tab' && page.onTab) page.password = true
      if (q.method === 'Page.getNavigationHistory') return { currentIndex: 0, entries: [{ id: 1, url: `https://${NORTHWIND}/`, title: 'Docs' }] } as R
      return {} as R
    },
    listen: (_tab, fn) => {
      tell = fn
      return () => undefined
    },
    exclusive: (_tab, fn) => fn(),
  }
  const keys = (): string[] => sent.filter((x) => x.method === 'Input.dispatchKeyEvent' && x.params.type !== 'keyUp').map((x) => String(x.params.key))
  const answered = (): unknown[] => sent.filter((x) => x.method === 'Page.handleJavaScriptDialog').map((x) => x.params.accept)
  const why = (run: Promise<unknown>): Promise<string> => run.then(() => 'done', (e: Error) => e.message)
  let ended = 0
  const tab = new BraveTabSurface(link, 7, { frame: () => undefined, changed: () => undefined, closed: () => void ended++ })
  const PASSWORD = 'That is a password box. Passwords are for the person to type: ask them to type it in their own browser.'
  same('pressing keys types into an ordinary box', [await why(tab.press('a')), keys()], ['done', ['a']])
  page.password = true
  sent.length = 0
  same('a key that types a character is refused in a password box, as typing is', [await why(tab.press('a')), await why(tab.press('Shift+B')), keys()], [PASSWORD, PASSWORD, []])
  same('keys that type nothing still work there: Enter sends the form the person filled in', [await why(tab.press('Enter')), keys()], ['done', ['Enter']])
  page.password = false
  page.onTab = true
  sent.length = 0
  same('keys that move into a password box first do not get around it', [await why(tab.press('Tab x')), keys()], [PASSWORD, ['Tab']])
  page.password = false
  page.onTab = false

  sent.length = 0
  page.boxDuringStep = true
  await tab.press('Escape')
  same('a box the page raises during an agent\'s step is answered, so the step is not left hanging', answered(), [false])
  await c.pause(1100)
  sent.length = 0
  tell({ kind: 'cdp', method: 'Page.javascriptDialogOpening', params: { type: 'confirm', message: 'Discard draft?' } })
  await c.pause(30)
  same('a box the person raises between steps is left for them: nothing answers it', answered(), [])
  page.box = true
  same('while it is open the next step waits for them, and says whose box it is', await why(tab.text()),
    'The page is showing the user a box ("Discard draft?") that is theirs to answer. Ask them to answer it, or work in another tab.')
  check('and still nothing answered it', answered().length === 0)
  page.box = false
  same('once they have answered it, work carries on', await why(tab.text()), 'done')

  sent.length = 0
  tell({ kind: 'detached', reason: 'canceled_by_user' })
  const taken = await why(tab.text())
  check('Cancel on the browser\'s bar takes the tab back for good: the next step is refused and nothing attaches again',
    /^The user stopped agents from controlling this tab/.test(taken) && !!tab.refused && !sent.some((x) => x.method === 'cdp.attach' || x.method === 'tabs.activate'), taken)

  const other = new BraveTabSurface(link, 8, { frame: () => undefined, changed: () => undefined, closed: () => void ended++ })
  await other.text()
  other.close()
  sent.length = 0
  same('a tab that was let go of is not reached again', [await why(other.text()), await why(other.press('a')), sent.length, ended], ['That tab is closed. Open a new one, or switch to another tab.', 'That tab is closed. Open a new one, or switch to another tab.', 0, 1])
  const slow = new BraveTabSurface(link, 9, { frame: () => undefined, changed: () => undefined, closed: () => undefined })
  sent.length = 0
  const refused = await why(withTabCheck(async () => { throw new Error('Location changed in queue') }, () => slow.press('a')))
  same('the live site check runs inside a queued step before any key goes out', [refused, keys()], ['Location changed in queue', []])
  const under = why(slow.press('a b c'))
  await c.pause(60)
  slow.close()
  sent.length = 0
  check('a step that was under way when its tab was let go of stops there', (await under) === 'That tab is closed. Open a new one, or switch to another tab.' && keys().length === 0, keys().join(' '))
}
