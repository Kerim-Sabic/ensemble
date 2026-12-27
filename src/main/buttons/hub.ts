// What the buttons need of the app, kept out of hub.ts: how an agent is asked for its steps, whose OK a first try
// needs, what a small question costs, and what a button pressed by the clock says.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Chat, HubEvent, Item } from '@shared/types'
import type { Buttons, ButtonsHost } from './index'
import type { AgentSession } from '../session'
import type { Hub } from '../hub'
import { reachOf } from '../../shared/reach'
import { jobUse } from '../../shared/saver'
import { here } from '../safe/lies'
import { cleanEnv } from '../util'
import { program } from './programs'

interface Needs {
  hub: Hub
  dataDir: string
  demo?: boolean
  ask(system: string, prompt: string, signal: AbortSignal, cost: (usd: number) => void): Promise<string>
  session(chatId: string, agentId: string): AgentSession | undefined
  wants(session: AgentSession): void
  unattended(chat: Chat): boolean
  items(chatId: string): Item[]
  emit(ev: HubEvent): void
}

/** The demo's small question: a true sentence from the material it is given. */
function demoAnswer(prompt: string): string {
  const best = /"best":\s*\[\s*\{\s*"article":\s*"([^"]+)",\s*"pieces":\s*(\d+)/.exec(prompt)
  return JSON.stringify({ sentence: best ? `${best[1]} was the favourite of the week, with ${best[2]} sold.` : 'A steady week.' })
}

export function buttonsHost(n: Needs): ButtonsHost {
  return {
    dataDir: n.dataDir,
    changed: (buttons) => n.emit({ type: 'buttons', buttons }),
    run: {
      env: () => cleanEnv(),
      program: (name) => program(name),
      ask: async (system, prompt, signal) => {
        if (n.demo) return { text: demoAnswer(prompt) }
        let usd: number | undefined
        const text = await n.ask(system, prompt, signal, (c) => { usd = c })
        return { text, usd }
      },
    },
    tell: (chatId, agentId, text) => {
      const s = n.session(chatId, agentId)
      if (!s) return false
      n.wants(s)
      s.enqueue({ kind: 'auto', text, origin: { kind: 'human' }, itemIds: [], onDone: (ev) => n.hub.buttons.turnEnded(chatId, agentId, ev.status === 'done' ? ev.resultText : 'It was stopped before the button was made.') })
      return true
    },
    // Beyond the folder (deleting elsewhere, sending, installing): the rule every agent's command is held to. Nobody is asked
    // here, because a button runs again and again and also by the clock.
    reach: (command, text, cwd) => {
      const far = reachOf(command, { ...here(), cwd, own: [cwd], read: () => text }, /^powershell/.test(command) ? 'ps' : 'sh')
      return far.length ? `${command.split(' ').pop()} would ${far[0].does}. A button only makes new files here.` : null
    },
    // The same rule as for the agent's own commands: where the chat asks before a command, it asks before this one.
    // An address is only ever opened by the person: at every level, and never by a second model.
    allowed: async (chatId, agentId, { steps, commands, reaches }, signal) => {
      const s = n.session(chatId, agentId)
      if (!s) return 'The agent is not in the chat any more.'
      if (n.unattended(s.chat)) return 'Nobody is watching this chat, so the steps were not tried.'
      if (s.chat.permission === 'auto' && !reaches.length) return null
      const to = reaches.join(', ')
      const r = await s.askPermission({
        toolName: 'keep_button',
        title: reaches.length ? `May this button fetch from ${to}, now and every time it runs?` : 'Try the saved steps once, to see whether they repeat your result?',
        detail: `They read the project and work in a folder of their own. Nothing in the project is changed.${reaches.length ? ` They could also carry something of the project to ${to}. No other address is open to them.` : ''}`,
        input: { command: `# What runs, in this order\n${steps.join('\n')}\n\n${commands.map((c) => `# ${c.command}\n${c.text}`).join('\n\n')}` },
        canRemember: false,
        ...(reaches.length ? { personOnly: true } : {}),
        signal,
      })
      if (r.left) return 'Trying the steps needs your OK, so they were not tried. It is on the list in the chat.'
      return r.decision === 'deny' ? 'You did not want the steps to be tried.' : null
    },
    room: async (folder) => (n.hub.storage.level(folder) === 'full' ? 'The drive is full, so nothing was started.' : undefined),
    hand: (card, text) => {
      if (!fs.existsSync(card.cwd)) return undefined
      const chat = n.hub.createChat({ cwd: card.cwd, title: card.name })
      const lead = n.hub.lead(chat)
      if (!lead) return undefined
      n.hub.send({ chatId: chat.id, to: lead.id, text })
      return chat.id
    },
    cost: (chatId, turnId) => {
      const items = n.items(chatId)
      const end = items.find((i) => i.id === turnId)
      if (!end || end.kind !== 'turn') return undefined
      const asked = items.findLast((i) => i.kind === 'user' && i.ts <= end.ts)
      const rows = n.hub.usageLedger(2).filter((r) => r.chatId === chatId && r.ts >= (asked?.ts || end.ts - end.durationMs) && r.ts <= end.ts + 5000)
      const uses = jobUse(rows)
      return uses.length && uses.every((u) => u.usd) ? uses.reduce((t, u) => t + u.usd!.total, 0) : undefined
    },
  }
}

const names = (files: string[]): string => files.map((f) => path.basename(f)).slice(0, 5).join(', ')

/** A button pressed by the clock takes what is new since the last time; with nothing new it does nothing. */
export async function pressByClock(buttons: Buttons, id: string, signal: AbortSignal): Promise<{ state: 'nothing' } | { state: 'done' | 'handed'; title: string; body: string } | { state: 'failed'; why: string }> {
  const card = buttons.get(id)
  if (!card) return { state: 'failed', why: 'Its button is not there any more.' }
  const inputs = buttons.next(id, new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10))
  if (!inputs) return { state: 'nothing' }
  const r = await buttons.run(id, inputs, { bySchedule: true, signal })
  if (!r.ok) return { state: 'failed', why: r.why }
  const took = card.asks.map((a) => `${a.label}: ${a.kind === 'file' || a.kind === 'folder' ? path.basename(inputs[a.id]) : inputs[a.id]}`).join('\n')
  if (r.run.state === 'done') return { state: 'done', title: `“${card.name}” is ready`, body: [names(r.run.results || []), took, ...(r.run.notes || [])].filter(Boolean).join('\n\n') }
  return { state: 'handed', title: `“${card.name}” needs a look`, body: [`The saved steps did not fit this time: ${r.run.why}`, took].join('\n\n') }
}
