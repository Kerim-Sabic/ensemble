import { useEffect, useMemo, useState } from 'react'
import type { Account, AgentState, Item, Task } from '@shared/types'
import { runsOf, stretchesOf, type Run, type Stretch } from '@shared/worktime'
import { agentKey, isBusy, leadOf, useStore, useTeam } from '@/store'

// What the live view needs from the store: everyone's rows and states, the pieces of work they add up to, and who did
// what when. Read a few times a second at most, however fast the store changes; what an agent is writing at this
// moment reaches its own window by a shorter way (feed.ts).

const NO_ITEMS: Item[] = []
const NO_TASKS: Task[] = []
const GAP_MS = 300

export interface Lane {
  account: Account
  lane: Stretch[]
}

export interface Work {
  team: Account[]
  leadId?: string
  rows: Record<string, Item[]>
  states: Record<string, AgentState | undefined>
  tasks: Task[]
  /** Everything that was done in this chat, oldest first. */
  runs: Run[]
  run: Run | null
  /** Who took part in it, in the order they came in. */
  lanes: Lane[]
  now: number
}

/** Changes when anything in this chat does, at most every GAP_MS, and once a second while something is under way. */
function useBeat(chatId: string, team: Account[]): number {
  const [n, setN] = useState(0)
  const who = team.map((a) => a.id).join()
  useEffect(() => {
    const keys = who.split(',').map((id) => agentKey(chatId, id))
    const read = (): unknown[] => {
      const s = useStore.getState()
      return [s.tasks[chatId], ...keys.flatMap((k) => [s.items[k], s.agents[k]])]
    }
    let last = read()
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = (): void => {
      timer = undefined
      const next = read()
      if (next.every((v, i) => v === last[i])) return
      last = next
      setN((x) => x + 1)
    }
    const off = useStore.subscribe(() => {
      timer ||= setTimeout(check, GAP_MS)
    })
    const clock = setInterval(() => {
      const s = useStore.getState()
      if (!document.hidden && keys.some((k) => isBusy(s.agents[k]))) setN((x) => x + 1)
    }, 1000)
    setN((x) => x + 1)
    return () => {
      off()
      clearTimeout(timer)
      clearInterval(clock)
    }
  }, [chatId, who])
  return n
}

/** The piece of work a moment belongs to, by its id. */
export function runAt(chatId: string, ts: number): string | null {
  const s = useStore.getState()
  const rows: Work['rows'] = {}
  const states: Work['states'] = {}
  const pre = agentKey(chatId, '')
  for (const [k, items] of Object.entries(s.items)) if (k.startsWith(pre)) rows[k.slice(pre.length)] = items
  for (const st of Object.values(s.agents)) if (st.chatId === chatId) states[st.accountId] = st
  return runsOf(rows, states, s.tasks[chatId] || NO_TASKS, Date.now()).find((r) => r.from <= ts && ts <= r.to + 1500)?.id ?? null
}

export function useWork(chatId: string, runId: string | null): Work {
  const team = useTeam(true)
  const leadId = useStore((s) => leadOf(s)?.id)
  const beat = useBeat(chatId, team)
  return useMemo(() => {
    const s = useStore.getState()
    const rows: Work['rows'] = {}
    const states: Work['states'] = {}
    for (const a of team) {
      rows[a.id] = s.items[agentKey(chatId, a.id)] || NO_ITEMS
      states[a.id] = s.agents[agentKey(chatId, a.id)]
    }
    const tasks = s.tasks[chatId] || NO_TASKS
    const now = Date.now()
    const runs = runsOf(rows, states, tasks, now)
    const run = (runId && runs.find((r) => r.id === runId)) || runs[runs.length - 1] || null
    const lanes: Lane[] = []
    if (run) {
      for (const a of team) {
        const lane = stretchesOf(rows[a.id], states[a.id], now, run.from).filter((x) => x.from < run.to)
        if (lane.length) lanes.push({ account: a, lane })
      }
      // The lead first, then in the order they joined in.
      lanes.sort((a, b) => Number(b.account.id === leadId) - Number(a.account.id === leadId) || a.lane[0].from - b.lane[0].from)
    }
    return { team, leadId, rows, states, tasks, runs, run, lanes, now }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beat, team, leadId, chatId, runId])
}
