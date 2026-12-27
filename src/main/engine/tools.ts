import { z } from 'zod'
import type { JobCall, RunCall, RunsCall } from '@shared/job'
import type { TeamTool } from '../providers/types'
import type { AgentSession } from '../session'
import type { Engine } from './index'

/** What an agent gets while the part behind a tool is not plugged in. */
export const NOT_READY = 'This is not ready yet. Use your own shell and the other team tools for now.'
const notReady = async (): Promise<{ text: string; isError: boolean }> => ({ text: NOT_READY, isError: true })

/** The three tools of an agent whose chat can have a job. */
export function jobTools(engine: Engine, session: AgentSession): TeamTool[] {
  // An agent that may use no shell, or whose own is the only one that keeps to its limits, is not offered another.
  const shell = !engine.runs || engine.runs.offered(session)
  return [
    ...(!shell ? [] : [{
      name: 'run',
      description:
        'Run a command that takes more than a few seconds (a build, tests, a render, a download). It goes on when your reply ends and when the app restarts. Over within `wait`: you get the result at once. Otherwise you get its id and are called when it ends: do something else or end your reply, never sleep. `runs` shows or stops it.',
      schema: {
        command: z.string().describe('As you would type it in your shell'),
        what: z.string().describe('What it does, in a few plain words, for the person'),
        cwd: z.string().optional().describe('Folder (default: the one you work in)'),
        again: z.boolean().optional().describe('true when running it twice does no harm: it is then started again if it was cut off'),
        wait: z.number().optional().describe('Seconds to wait for its end (default 20, at most 60)'),
        fresh: z.boolean().optional().describe('true: run a check that passed even if nothing changed since'),
      },
      run: (a: Record<string, unknown>, signal?: AbortSignal) => engine.runs?.run(session, a as unknown as RunCall, signal) ?? notReady(),
    },
    {
      name: 'runs',
      description: 'Look at the commands you started with run: where each stands. With an id, its output; with stop, end it.',
      schema: {
        id: z.string().optional().describe('One command'),
        stop: z.boolean().optional().describe('true to end it'),
        tail: z.number().optional().describe('How many of its last lines to show'),
      },
      run: (a: Record<string, unknown>) => engine.runs?.runs(session, a as RunsCall) ?? notReady(),
    }]),
    {
      name: 'job',
      description:
        'The job this chat is on, and the points that say when it is done. read: see it. points: write down what has to be true at the end. prove: hand in the proof for a point; the app looks for itself. blocked: say what only the person can give.',
      schema: {
        do: z.enum(['read', 'points', 'prove', 'blocked']),
        points: z.array(z.object({ id: z.string().optional(), text: z.string() })).optional().describe('For points: 3 to 10, each one thing that can be checked'),
        prove: z
          .object({ point: z.string(), kind: z.enum(['run', 'page', 'file', 'source', 'person']), ref: z.string().describe('The command’s id, the page’s address, the file’s path or the source’s link') })
          .optional(),
        why: z.string().optional().describe('For blocked: exactly what you need'),
      },
      run: (a) => engine.proof?.job(session, a as unknown as JobCall) ?? notReady(),
    },
  ]
}
