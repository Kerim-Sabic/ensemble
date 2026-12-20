import type { AgentState, RunSignal } from './types'

/** A cue to show the last observation, never a deadline, a health check or a reason to restart. */
export const QUIET_MS = 60_000

const labels: Record<RunSignal, string> = {
  connected: 'Session connected',
  accepted: 'Request received',
  thinking: 'Reasoning update',
  writing: 'Reply update',
  tool: 'Tool activity',
  'tool-end': 'Tool finished',
  image: 'Image received',
  status: 'Status update',
}

export function runClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pair = (n: number): string => String(n).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  return (hours ? hours + ':' : '') + pair(Math.floor(seconds / 60) % 60) + ':' + pair(seconds % 60)
}

export function sinceEvent(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds >= 3600) return Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds / 60) % 60 + 'm'
  if (seconds >= 60) return Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's'
  return seconds + 's'
}

export function runActivity(st: AgentState, now: number) {
  const started = st.turnStartedAt ?? now
  const elapsed = Math.max(0, now - started)
  const signal = st.lastSignalAt && st.lastSignalAt >= started ? st.lastSignalAt : 0
  const pulse = st.toolHeartbeatAt && st.toolHeartbeatAt >= started ? st.toolHeartbeatAt : 0
  const resumed = st.resumedAt && st.resumedAt >= started ? st.resumedAt : 0
  const waiting = st.phase === 'waiting'
  const active = !!st.turnStartedAt && st.phase !== 'idle' && st.phase !== 'error'
  const since = Math.max(0, now - Math.max(signal, resumed, started))
  const quiet = active && !waiting && since >= QUIET_MS
  const toolAlive = !waiting && pulse > Math.max(signal, resumed) && now - pulse < QUIET_MS
  const last = signal && st.signalKind ? labels[st.signalKind] : ''
  const age = signal ? sinceEvent(now - signal) + ' ago' : ''
  const label = st.activity || (waiting ? 'Needs your attention' : 'Working')
  // A recent tool ping can coexist with a long wait for output. Show both in details.
  const detail = signal ? (last || 'Last update') + ' · ' + age : 'No update received yet'
  const summary = waiting ? 'Needs you'
    : toolAlive ? 'Tool checked in ' + sinceEvent(now - pulse) + ' ago'
    : quiet ? 'No update for ' + sinceEvent(since)
    : resumed > signal ? 'Waiting for a reply'
    : !signal ? 'Waiting for first update'
    : now - signal < 3000 ? 'Updated just now' : 'Updated ' + age
  return { label, detail, age, summary, waiting, quiet, toolAlive, clock: runClock(elapsed), elapsed }
}

/** Put unanswered requests first. Otherwise keep the conversation being read in view. */
export function activeRuns(states: Record<string, AgentState>, focusId?: string): AgentState[] {
  const priority = (s: AgentState): number => (s.phase === 'waiting' ? 0 : 2) + (s.accountId === focusId ? 0 : 1)
  return Object.values(states).filter(st => st.phase !== 'idle' && st.phase !== 'error')
    .sort((a, b) => priority(a) - priority(b) || (a.turnStartedAt || 0) - (b.turnStartedAt || 0))
}

export type LocalCheck = 'open' | 'ended' | 'changed' | 'unavailable'

/** Manual display repair is a compare-and-swap. A new store object means an
 * event arrived in flight, even for the same run. Never guess the state of a
 * vanished session or overwrite that newer event with a delayed IPC reply. */
export function canRefreshActivity(current: AgentState | undefined, expected: AgentState, snapshot: AgentState | null): snapshot is AgentState {
  return current === expected && !!snapshot && snapshot.chatId === expected.chatId && snapshot.accountId === expected.accountId
}

/** A local reply is evidence about the app only. It must never advance a provider clock. */
export function compareActivity(expected: AgentState, observed: AgentState | null): LocalCheck {
  if (!observed || observed.phase === 'idle' || observed.phase === 'error') return 'ended'
  if (!observed.runId || observed.runId !== expected.runId || observed.accountId !== expected.accountId || observed.chatId !== expected.chatId)
    return 'changed'
  return 'open'
}
