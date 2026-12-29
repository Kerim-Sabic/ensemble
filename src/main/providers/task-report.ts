import type { TurnInput } from './types'

// A short correction, verdict or new outcome must stand on its own, however short.
// Match only an entire acknowledgment, never a length or a prefix.
const acknowledgment = /^(?:rated|noted|acknowledged|recorded|logged|sent|posted|submitted|saved|done|ok(?:ay)?|got it|rating (?:recorded|submitted))[.!]?$/i

/** One candidate per task turn. Only completed, visible messages from the agent
 * itself belong here. Neither tool contents nor thoughts are evidence of a report. */
export class TaskReport {
  static for(input: TurnInput): TaskReport | undefined {
    return input.taskId ? new TaskReport() : undefined
  }

  private candidate = ''
  private afterTool = false

  /** One send can span a second provider turn when a late message arrives. */
  reset(): void {
    this.candidate = ''
    this.afterTool = false
  }

  message(text: string): void {
    if (this.afterTool && acknowledgment.test(text.trim())) return
    // Require the briefing's standalone header. An example inside prose or a
    // quoted teammate's report must not turn progress into a final answer.
    const heading = text.trimStart().split('\n', 1)[0].replace(/\*\*|__/g, '').trimEnd()
    this.candidate = /^outcome:[ \t]*(?:done|partial|blocked)\.?$/i.test(heading) ? text : ''
    this.afterTool = false
  }

  tool(): void {
    this.afterTool = !!this.candidate
  }

  result(last: string, success: boolean): string {
    return success && this.afterTool && acknowledgment.test(last.trim()) ? this.candidate : last
  }
}
