// Fewer team tools for an agent to read. What belongs together is one tool here; what each part does, its checks and its
// limits stay where they were (Hub.toolsFor), and are only called from here. A conversation from before 10.0 also keeps the
// old names, because they are in its history and it goes on calling them.
import { z } from 'zod'
import { teamPart } from '@shared/tools'
import type { TeamTool } from './providers/types'

type Args = Record<string, unknown>
interface Merge {
  name: string
  /** The tools it takes in. One that the agent does not have is left out, with its inputs. */
  of: string[]
  /** By the parts that are there. */
  description(has: (name: string) => boolean): string
  /** Inputs whose words have to change, now that they stand in one form. */
  says?: Record<string, string>
}

const MERGES: Merge[] = [
  {
    name: 'roster', of: ['roster', 'task_status'],
    description: (has) => `See who is in this chat right now: what each is for, whether they are free, the model each runs, and how much allowance each account has left and when it refills.${has('task_status') ? ' Also the tasks you handed out and where each stands. Reports reach you by themselves: use it to make sure nothing is still out before you report, never to wait.' : ''}`,
  },
  {
    name: 'memory_search', of: ['memory_search', 'chat_history_search'],
    description: () => "Search what the team knows from before. in: \"notes\" (default) is the team's memory: each hit says where it came from and whether the user confirmed it, and an unconfirmed note is a lead to check, not a fact. in: \"chats\" gives the real messages of earlier chats, with who said them and when, for past work and decisions.",
    says: { scope: '"project": this folder only (the default for notes). "everywhere": all of them (the default for chats)' },
  },
  {
    name: 'skill_read', of: ['skill_read', 'skill_list'],
    description: () => 'Read one skill in full by its name: the method the team learned and checked for a kind of work. Read the matching one before that kind of work, follow it, and say in your report which you used. Without a name: the list, a line each, ranked for `query`.',
  },
  {
    name: 'goal', of: ['goal_set', 'goal_report'],
    description: () => 'The goal of this chat. With `goal`: set one, when the user asks in their own words for work to be kept at until it is done ("do not stop until the tests pass"); the app then checks after each of your replies and sends you back if it is not met. Never for an ordinary request; it replaces a goal already there. With `state` and `note`, while a goal is set: say where it stands. The app checks when your reply ends.',
  },
  {
    name: 'loop', of: ['loop_start', 'loop_update'],
    description: (has) => `Loops: a message that is sent to you again by itself, in a <loop> block.${has('loop_start') ? ' With `prompt`: start one, when the user asks for something again and again ("check the deploy every ten minutes"). Do the first run yourself in this reply. Loops run while Ensemble is open.' : ''} With \`next_in_minutes\` or \`stop\`: say when the next run is due, or end it once its condition is met or it serves no purpose. With nothing: the loops in this chat.`,
    says: { every_minutes: 'Minutes between runs (at least 5). Leave out to set the pace yourself after each run' },
  },
  {
    name: 'watch', of: ['watch_start', 'watch_list', 'watch_stop'],
    description: () => 'Watches keep an eye on something while nobody is looking ("tell me when CI fails", "check that page each morning"). One runs by itself, outside this chat, and puts news in the user\'s inbox. With name, prompt and kind: set one up; it waits, paused, until the user confirms it in their inbox, because it spends allowance on its own. Kinds: schedule, github (failed CI runs, new issues or pull requests), url (a page that changes), path (a file or folder that changes). With id: pause it, or with remove: true remove one an agent set up. With nothing: the list.',
    says: { id: 'The id of a watch to pause or remove, from the list' },
  },
]

/** Seldom needed: on Claude, which can look a tool up, it begins with their names only. */
const RARE = new Set(['channel_study', 'computer', 'your_browser', 'watch_video', 'skill_propose', 'memory_delete', 'watch', 'loop', 'goal', 'listen_audio', 'resume_work', 'notify_user', 'runs', 'offer_choice', 'three_versions', 'change_files', 'new_folder', 'keep_button'])
/** Gone. The app learns from the tests and reviews that ran on a task; 98 of 100 of these answers were the same one. */
const GONE = new Set(['rate_work'])

export interface FewerOptions {
  /** The conversation knows the old names. */
  before?: boolean
  /** Tools this conversation is about: never set aside. */
  wanted?: ReadonlySet<string>
}

/** The tasks with the roster: every open one, and the last few that ended. */
function standing(tasks: string): string {
  const all = tasks.split('\n')
  const open = all.filter((l) => / · (?:running|queued)\b/.test(l))
  const over = all.filter((l) => !open.includes(l))
  const last = over.slice(-5)
  return `\n\n## Tasks\n${[...(open.length ? ['Still out:', ...open] : ['Nothing is out.']), ...(last.length && / · /.test(last[0]!) ? [`Ended${over.length > last.length ? ` (the last ${last.length} of ${over.length})` : ''}; with \`task\` you read a report again:`, ...last] : [])].join('\n')}`
}

export function fewer(tools: TeamTool[], o: FewerOptions = {}): TeamTool[] {
  const by = new Map(tools.map((t) => [t.name, t]))
  const taken = new Set<string>()
  const out: TeamTool[] = []
  const merged = new Map<string, TeamTool>()
  for (const m of MERGES) {
    const parts = m.of.map((n) => by.get(n)).filter((t): t is TeamTool => !!t)
    if (!parts.length) continue
    const has = (n: string): boolean => by.has(n)
    const schema: Record<string, z.ZodType> = {}
    for (const p of parts) for (const [k, raw] of Object.entries(p.schema)) {
      const v = raw as z.ZodType
      const key = m.name === 'roster' && p.name === 'task_status' ? 'task' : k
      if (schema[key]) continue
      const field = parts.length > 1 && !v.isOptional() ? v.optional().describe(v.description || '') : v
      schema[key] = m.says?.[key] ? field.describe(m.says[key]!) : field
    }
    if (m.name === 'memory_search' && has('chat_history_search')) schema.in = z.enum(['notes', 'chats']).optional().describe('What to search (default notes)')
    const tool: TeamTool = {
      name: m.name,
      description: m.description(has),
      schema,
      run: async (a, signal) => {
        const name = teamPart(m.name, a)
        const part = by.get(name)
        if (!part) return { text: `That part of ${m.name} is not available to you here.`, isError: true }
        const { in: _in, task, ...rest } = a
        // The parts took their needed inputs for granted; here a form can come half filled in.
        const input: Args = name === 'task_status' ? { id: task } : m.name === 'memory_search' ? rest : a
        const missing = Object.entries(part.schema).filter(([k, v]) => !(v as z.ZodType).isOptional() && input[k] === undefined).map(([k]) => k)
        if (missing.length) return { text: `Not done: ${m.name} needs ${missing.join(' and ')} for that.`, isError: true }
        const answer = await part.run(input, signal)
        if (name !== 'roster' || !by.has('task_status')) return answer
        const tasks = await by.get('task_status')!.run({}, signal)
        return typeof answer === 'string' && typeof tasks === 'string' ? answer + standing(tasks) : answer
      },
    }
    for (const p of parts) taken.add(p.name)
    merged.set(m.of.find((n) => by.has(n))!, tool)
  }
  const rare = (t: TeamTool): TeamTool => (RARE.has(t.name) && !o.wanted?.has(t.name) ? { ...t, rare: true } : t)
  for (const t of tools) {
    const m = merged.get(t.name) || [...merged.values()].find((x) => x.name === t.name && !out.some((y) => y.name === x.name))
    if (m && !out.some((x) => x.name === m.name)) out.push(rare(m))
    if (taken.has(t.name) || GONE.has(t.name)) {
      if (o.before && !out.some((x) => x.name === t.name) && !MERGES.some((x) => x.name === t.name))
        out.push({ ...t, description: GONE.has(t.name) ? 'No longer needed: the app learns from the checks that ran.' : `The earlier name for a part of \`${MERGES.find((x) => x.of.includes(t.name))!.name}\`. It still works.` })
      continue
    }
    out.push(rare(t))
  }
  return out
}
