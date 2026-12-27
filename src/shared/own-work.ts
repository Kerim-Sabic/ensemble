// What an agent left running by itself (a command or a watch in the background, a helper inside its program) when its
// reply ended, and how long its work waits for that.

/** One thing still running in an agent's program. */
export interface OwnJob {
  id: string
  /** In words the window can show: what the agent said it is, or the command. */
  what: string
  since: number
  /** The task its reply was on when it started. */
  taskId?: string
  /** The step that started it, once that is known. */
  by?: string
  helper?: true
  /** Work waits for it at most this long after it started. 0: never (a server, a watch without an end). */
  wait: number
}

const MIN = 60_000
/** The program ends a background command by itself after this long unless told otherwise, and never lets one run past two hours. */
const COMMAND = 30 * MIN
const LONGEST = 120 * MIN
/** Room for the program to say so before the app asks. */
const ROOM = MIN

/** Commands that do not end by themselves: nobody waits for a dev server. */
const SERVES =
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|watch|preview)\b|\b(?:next|nuxt|astro|vite|webpack)\s+(?:dev|serve|start|preview|watch)\b|(?:^|[;&|(]\s*|npx\s+(?:-y\s+)?)(?:vite|nodemon|http-server|serve|live-server|webpack-dev-server|ngrok)\b(?!\s+(?:build|--version))|\s--watch(?:All)?\b(?!=false)|\btail\s+(?:-\S+\s+)*-[a-zA-Z]*[fF]\b|\bpy(?:thon3?)?\s+-m\s+http\.server\b|\bflask\s+run\b|\b(?:uvicorn|gunicorn|hypercorn)\s|\bmanage\.py\s+runserver\b|\brails\s+s(?:erver)?\b|\bdocker[ -]compose\s+up\b(?!.*\s(?:-d|--detach)\b)/i

export function endless(command: string): boolean {
  return SERVES.test(command)
}

/** One entry of the program's list of what runs, with the input of the step that started it. */
export function ownJob(raw: { id: string; by?: string; type?: string; what?: string }, input: unknown, now: number, taskId?: string): OwnJob {
  const i = (input && typeof input === 'object' ? input : {}) as { command?: unknown; description?: unknown; timeout?: unknown; timeout_ms?: unknown; persistent?: unknown }
  const command = typeof i.command === 'string' ? i.command : ''
  const given = [i.timeout, i.timeout_ms].find((x): x is number => typeof x === 'number' && x > 0)
  const helper = /agent|workflow/.test(raw.type || '')
  const watch = /monitor/.test(raw.type || '')
  const words = (typeof i.description === 'string' && i.description.trim()) || raw.what?.trim() || command.trim() || (helper ? 'a helper' : 'a command')
  const wait = helper ? LONGEST : i.persistent === true || endless(command) ? 0 : Math.min(given ?? (watch ? 5 * MIN : COMMAND), LONGEST) + ROOM
  return { id: raw.id, what: words.replace(/\s+/g, ' ').slice(0, 90), since: now, taskId, wait, ...(raw.by ? { by: raw.by } : {}), ...(helper ? { helper: true as const } : {}) }
}

/** Whether work still waits for it. */
export const waitsFor = (j: OwnJob, now: number): boolean => j.wait > 0 && now < j.since + j.wait

export const jobWords = (jobs: { what: string }[]): string => (jobs.length > 2 ? `${jobs[0].what} and ${jobs.length - 1} more` : jobs.map((j) => j.what).join(' and '))

/** How a ChatGPT agent waits for something slow, and how where its program ends with every reply. */
export const CODEX_WAITS = 'Never sleep or poll to wait. Leave a slow command running in your shell and end your turn: you are called with its output. It ends if the app closes.'
export const CODEX_WAITS_OLD = 'Never sleep to wait. Give a slow command one long wait in this reply: a command you leave running ends with it.'
