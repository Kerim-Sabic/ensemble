import type { Task } from '../shared/types'

/** A saved queue cannot rely on a future completion event for a task that
 * already stopped. Plan the whole restart before dispatching the first job.
 * assign() only allows references to existing tasks, in append order. */
export function recoveryPlan(tasks: Task[], only: string[] | undefined, availability: (task: Task) => 'ready' | 'offline' | 'removed', offered?: string[]) {
  const selected = only && new Set(only)
  const allowed = offered && new Set(offered)
  const seen = new Map<string, Task>()
  const stopped = new Map<Task, string>()
  const paused = new Map<Task, string>()
  const restart: Task[] = []
  const older: string[] = []
  const deferred = new Set<string>()
  for (const t of tasks) {
    if (t.status === 'interrupted' && !t.recoveryDismissed) {
      if (selected ? !selected.has(t.id) : allowed && !allowed.has(t.id)) {
        deferred.add(t.id)
        if (selected) older.push(t.id)
      } else {
        const state = availability(t)
        if (state === 'removed') stopped.set(t, 'an account was removed')
        else if (state === 'offline') paused.set(t, 'teammate unavailable')
        for (const id of t.after || []) {
          const dep = seen.get(id)
          if (!dep || dep.recoveryDismissed || stopped.has(dep) || dep.status === 'failed' || dep.status === 'cancelled') {
            stopped.set(t, !dep ? 'missing prerequisite ' + id : dep.recoveryDismissed ? 'prerequisite ' + id + ' was dismissed' : 'prerequisite ' + id + ' did not finish')
            paused.delete(t)
            break
          }
          if (!stopped.has(t) && dep.status === 'interrupted' && (paused.has(dep) || deferred.has(id))) {
            // A legacy queue may refer to a task left off the last offer.
            // Offer it for an explicit retry, never start it on this pass.
            if (deferred.has(id) && !older.includes(id)) older.push(id)
            paused.set(t, 'waiting for ' + id)
          }
        }
        if (!stopped.has(t) && !paused.has(t)) restart.push(t)
      }
    }
    seen.set(t.id, t)
  }
  return { restart, stopped, paused, older }
}
