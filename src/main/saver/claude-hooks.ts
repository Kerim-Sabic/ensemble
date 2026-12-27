// What the saver adds to a Claude agent's program: long results in short form, and what matters handed back after a
// summary. Anything that goes wrong in here leaves the work exactly as it was.
import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk'
import { outsideOf, type KeepText } from './outside'
import type { StepMeter } from './meter'
import { Pictures } from './pictures'

export interface SaverHost {
  /** Where whole texts of this agent go. It may read there. */
  folder: string
  keep: KeepText
  /** What must not be lost, word for word, for right after a summary. '' for nothing. */
  handBack(): string
}

/**
 * When a conversation is summarised: at about 210,000 tokens instead of the program's own 367,000.
 * From 124,697 real steps (22 to 27 Dec 2026): with what a summary leaves today (75,000) it costs the same as now, and
 * about 13 % less once that is 40,000, which the lighter start brings. Below 170,000 it would cost more again.
 * The program starts about 33,000 below the window it is given.
 */
export const WINDOW = 243_000

const add = (options: Options, event: 'PreToolUse' | 'PostToolUse' | 'SessionStart', hook: HookCallback, matcher?: string): void => {
  options.hooks = { ...options.hooks, [event]: [...(options.hooks?.[event] || []), { ...(matcher ? { matcher } : {}), hooks: [hook] }] }
}

/**
 * Claude Code's own notes for this folder are in the team's memory (claude-notes.ts): it need not carry them too.
 * A question on the side needs the same, or it begins with other words than the conversation it copies and reads all of it again.
 */
export function restOwnNotes(options: Options): void {
  if (options.env && options.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY === undefined) options.env = { ...options.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }
}

/** A key of the app's safe never reaches the model in what a tool gives back. A command that failed cannot be changed any more here: no shell of the program's own is given a key. */
export function cleanHook(options: Options, clean: (value: unknown) => unknown): void {
  add(options, 'PostToolUse', async (input) => {
    if (input.hook_event_name !== 'PostToolUse') return {}
    try {
      const updatedToolOutput = clean(input.tool_response)
      return updatedToolOutput === undefined ? {} : { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput } }
    } catch {
      return {}
    }
  })
}

export function saverHooks(options: Options, saver: SaverHost, meter: StepMeter, clean?: (value: unknown) => unknown): void {
  const pictures = new Pictures(saver.folder)
  add(options, 'PreToolUse', async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {}
    try {
      const asked = input.tool_input as { file_path?: unknown }
      const r = typeof asked?.file_path === 'string' ? await pictures.instead(asked.file_path) : null
      return r ? { hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: { ...asked, file_path: r.file }, additionalContext: r.note } } : {}
    } catch {
      return {}
    }
  }, 'Read')
  add(options, 'PostToolUse', async (input) => {
    if (input.hook_event_name !== 'PostToolUse') return {}
    try {
      // Of two hooks that change an answer only one counts, so both are done here.
      const plain = clean?.(input.tool_response)
      const r = outsideOf(input.tool_name, input.tool_input, plain ?? input.tool_response, (name, text) => saver.keep(`${input.tool_use_id}-${name}`, (clean?.(text) as string | undefined) ?? text))
      if (!r) return plain === undefined ? {} : { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: plain } }
      // A helper's conversation is not this one.
      if (!(input as { agent_id?: string }).agent_id) meter.shortened(r.n, r.before, r.after)
      return { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: clean?.(r.output) ?? r.output } }
    } catch {
      return {}
    }
  })
  add(options, 'SessionStart', async (input) => {
    if (input.hook_event_name !== 'SessionStart' || input.source !== 'compact') return {}
    try {
      const notes = saver.handBack()
      if (!notes) return {}
      return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `This conversation was just shortened to a summary. From Ensemble's own record, so that nothing is lost (where the two differ, this is right):\n\n${notes}` } }
    } catch {
      return {}
    }
  }, 'compact')
  // The person's own choice in Claude Code stands.
  if (options.env && !options.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) options.env = { ...options.env, CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(WINDOW) }
}
