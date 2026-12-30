// What the Team tab says about each agent, read in one place: one look at the store for the whole team
// instead of a handful per card, a moment late and only when something shown changed. An agent's facts
// stay the same object until one of them differs, so only that agent's card is drawn again.

import { useMemo, useRef } from 'react'
import { PROVIDER_NAMES, type Account, type Task } from '@shared/types'
import { supplyNow } from '@shared/failover'
import { jobWords } from '@shared/own-work'
import { agentKey, isBusy, useStore } from '@/store'
import { useLazyStore } from '@/lib/lazy'
import { friendlyError } from '@/lib/friendlyError'
import { lately, plain } from '../auto/plain'
import { effortLabel, prettyModel } from '@/lib/util'
import { nameList, restingWords, statusOf, waitsFor, type Status } from './model'

type State = ReturnType<typeof useStore.getState>

export interface Fact {
  id: string
  status: Status
  /** What it is doing right now, or why it is not, in its own words where there are any. */
  now: string
  /** The task it is on or had last. */
  task: string
  taskId: string
  /** The first words of its brief, for a card with nothing newer to say. */
  brief: string
  model: string
  /** Under way since, or how long the last task took. */
  since: number
  took: number
  /** Agents of this chat on this account's sign-in, and how many of them are at work. */
  carries: number
  carriesBusy: number
  /** Usage or sign-in trouble that keeps new work away. */
  trouble: string
}

const NO_TASKS: Task[] = []
const same = (a: Fact, b: Fact): boolean => (Object.keys(b) as (keyof Fact)[]).every((k) => a[k] === b[k])
const clock = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** Each agent's last task, and the helpers it still waits for, worked out once per change of the tasks. */
function indexTasks(tasks: Task[]): { last: Map<string, Task>; byId: Map<string, Task>; out: Map<string, string[]> } {
  const last = new Map<string, Task>()
  const byId = new Map<string, Task>()
  const out = new Map<string, string[]>()
  for (const t of tasks) {
    byId.set(t.id, t)
    const l = last.get(t.to)
    if (!l || t.createdAt >= l.createdAt) last.set(t.to, t)
    if (t.status === 'running' || t.status === 'queued') out.set(t.from, [...(out.get(t.from) || []), t.to])
  }
  return { last, byId, out }
}

export function useFacts(chatId: string, team: Account[], leadId: string | undefined): Map<string, Fact> {
  const held = useRef<{ map: Map<string, Fact>; tasks?: Task[]; index?: ReturnType<typeof indexTasks> }>({ map: new Map() })
  const ids = useMemo(() => team.map((a) => `${a.id}${a.spawned?.gone ? '-' : ''}`).join(), [team])
  const read = (s: State): Map<string, Fact> => {
    const h = held.current
    const tasks = s.tasks[chatId] || NO_TASKS
    if (h.tasks !== tasks || !h.index) {
      h.tasks = tasks
      h.index = indexTasks(tasks)
    }
    const { last, byId, out } = h.index
    const carried = new Map<string, [number, number]>()
    for (const a of team) {
      if (!a.spawned || a.spawned.gone) continue
      const c = carried.get(a.spawned.base) || [0, 0]
      carried.set(a.spawned.base, [c[0] + 1, c[1] + (isBusy(s.agents[agentKey(chatId, a.id)]) ? 1 : 0)])
    }
    const next = new Map<string, Fact>()
    let changed = h.map.size !== team.length
    for (const a of team) {
      const st = s.agents[agentKey(chatId, a.id)]
      const task = (st?.taskId && byId.get(st.taskId)) || last.get(a.id)
      const login = s.statuses[a.id] || (a.spawned ? s.statuses[a.spawned.base] : undefined)
      // The lead has no task of its own: a finished one it once had does not make it done.
      const status = statusOf(a, st, a.id === leadId && !st?.taskId ? undefined : task, s.statuses[a.id]?.state === 'signed-out')
      const [carries, carriesBusy] = carried.get(a.id) || [0, 0]
      const supply = a.spawned ? undefined : supplyNow(s.usage[a.id])
      const trouble = supply?.state === 'out' ? (supply.until ? `Out of usage until ${clock(supply.until)}` : 'Out of usage') : supply?.state === 'low' ? 'Nearly out of usage' : ''
      const waits = (): string => waitsFor(task, 'waiting', tasks, (id) => s.members[id]?.name)
      const helpers = (): string => nameList((out.get(a.id) || []).map((id) => s.members[id]?.name || ''))
      const own = isBusy(st) ? undefined : st?.waitsFor
      let now = ''
      if (status === 'off') now = 'Sign in to bring it back'
      else if (status === 'needs') now = st?.activity || 'Needs you'
      else if (status === 'working') now = isBusy(st) ? st?.activity || 'Thinking' : own?.length ? `Waiting for ${jobWords(own)}` : task?.holding || out.has(a.id) ? `Waiting for ${helpers() || 'its helpers'}` : restingWords(s.items[agentKey(chatId, a.id)], task)
      else if (status === 'problem') now = friendlyError(st?.error).text || 'Stopped before it finished'
      else if (status === 'queued') now = waits() ? `Waiting for ${waits()}` : task?.parkedUntil ? `Starts at ${clock(task.parkedUntil)}` : task?.signIn ? 'Waiting for a sign-in' : 'Next in line'
      else if (status === 'done') now = 'Done'
      else if (status === 'gone') now = 'Sent home'
      else if (trouble) now = trouble
      else if (out.has(a.id)) now = `Waiting for ${helpers()}`
      else if (a.id === leadId && tasks.length && tasks.every((t) => t.status === 'done')) now = 'All the work is back'
      else if (a.id === leadId && tasks.length && tasks.every((t) => t.status === 'done' || t.status === 'cancelled')) now = tasks.some((t) => t.status === 'done') ? 'Some of the work was stopped' : 'The work was stopped'
      else if (task?.status === 'done' && a.id !== leadId && !carriesBusy) now = 'Done'
      else if (task?.status === 'cancelled' && a.id !== leadId && !carriesBusy) now = 'Stopped'
      else if (carries) now = `${carries} ${carries === 1 ? 'agent' : 'agents'} on this account${carriesBusy ? `, ${carriesBusy} working` : ''}`
      else now = a.id === leadId ? 'Ready when you are' : 'Idle'
      const effort = task?.effort || a.effort
      const model = (a.id !== leadId && task?.modelLabel) || prettyModel(st?.model || task?.ranOn || task?.model || a.model) || login?.models?.find((m) => m.isDefault)?.label || PROVIDER_NAMES[a.provider]
      const f: Fact = {
        id: a.id,
        status,
        now,
        task: a.id === leadId ? '' : task?.title || a.role?.trim() || '',
        taskId: task?.id || '',
        brief: task && task.brief !== task.title ? plain(task.brief.slice(0, 260)) : '',
        model: effort && effort !== 'ultra' ? `${model} · ${effortLabel(effort)}` : model,
        since: status === 'working' || status === 'needs' ? own?.[0]?.since || st?.turnStartedAt || task?.startedAt || 0 : 0,
        took: task?.startedAt && task.finishedAt ? task.finishedAt - task.startedAt : 0,
        carries,
        carriesBusy,
        trouble,
      }
      const old = h.map.get(a.id)
      if (old && same(old, f)) next.set(a.id, old)
      else {
        next.set(a.id, f)
        changed = true
      }
    }
    if (changed) h.map = next
    return h.map
  }
  return useLazyStore(read, `${chatId}|${leadId}|${ids}`)
}

/** The newest thing an agent wrote, as a sentence or two of plain words: only asked for where there is room to read it. */
export function useSaid(chatId: string, id: string, on: boolean): string {
  return useLazyStore((s) => {
    if (!on) return ''
    const items = s.items[agentKey(chatId, id)] || []
    for (let i = items.length - 1, n = 0; i >= 0 && n < 40; i--, n++) {
      const it = items[i]
      if (it.kind === 'user' || (it.kind === 'peer' && it.tag === 'task')) return ''
      if (it.kind === 'assistant' && it.text.trim()) return lately(it.text.slice(-420), it.text.length > 420)
    }
    return ''
  }, `${chatId}|${id}|${on}`)
}
