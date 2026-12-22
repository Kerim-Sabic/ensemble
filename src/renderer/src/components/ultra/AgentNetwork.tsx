// Who is in a chat and the work between them, as nodes and lines: what Ultra's panel counts from.

import './styles'
import { useMemo } from 'react'
import type { Account, Task } from '@shared/types'
import { agentKey, isBusy, leadOf, teamOf, useStore } from '@/store'
import { buildNet } from './net'

const NO_TASKS: Task[] = []
const NO_AGENTS: Account[] = []

/** Who is in the chat and the work between them. Shared by the network and its caption. */
export function useNet(chatId: string) {
  const accounts = useStore((s) => s.accounts)
  const agents = useStore((s) => s.chats.find((c) => c.id === chatId)?.agents ?? NO_AGENTS)
  const leadId = useStore((s) => leadOf(s, chatId)?.id)
  const tasks = useStore((s) => s.tasks[chatId] ?? NO_TASKS)
  // The same people the Inspector and the tabs count: everyone still in the chat. Agents sent
  // home are counted apart, as finished, and are not drawn.
  const team = useMemo(() => teamOf(accounts, leadId, agents, false), [accounts, leadId, agents])
  const finished = useMemo(() => agents.filter((a) => a.spawned?.gone).length, [agents])
  const net = useMemo(() => buildNet(team, leadId, tasks), [team, leadId, tasks])
  // Who is at work, as a string: the picture redraws when that changes, not on every word.
  const busySig = useStore((s) => team.map((a) => (isBusy(s.agents[agentKey(chatId, a.id)]) ? '1' : '0')).join(''))
  const busy = useMemo(() => new Set(team.filter((_, i) => busySig[i] === '1').map((a) => a.id)), [team, busySig])
  return { team, net, tasks, busy, leadId, finished }
}
