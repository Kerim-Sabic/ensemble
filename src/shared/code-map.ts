// What the app knows about a project's files, as the window and the rest of the app see it (src/main/code).

export interface ProjectMapState {
  /** The folder it is about. */
  root: string
  /** 'reading': the first look is under way. 'paths': too many files, so only names and what changed lately. */
  state: 'reading' | 'ready' | 'paths' | 'none'
  /** Files it knows. */
  files: number
  /** When it last looked, and how long that took. */
  at: number
  ms: number
}

/** The places that went along with one request or one piece of work. */
export interface PlacesGiven {
  chatId: string
  /** Who they went to. */
  accountId: string
  /** The id of the person's message, or of the task. */
  ref: string
  places: number
  ms: number
  /** The files, best first, from the project's folder. */
  files: string[]
}

/** One of the two: what is known of a folder moved on, or places went along with something in a chat. */
export type ProjectMapEvent = { type: 'project-map'; map: ProjectMapState; given?: undefined } | { type: 'project-map'; given: PlacesGiven; map?: undefined }

/** "Knew 8 likely places in 0.03 s" */
export function knewWords(g: Pick<PlacesGiven, 'places' | 'ms'>): string {
  const s = g.ms < 10 ? '0.01' : g.ms < 1000 ? (g.ms / 1000).toFixed(2) : (g.ms / 1000).toFixed(1)
  return `Knew ${g.places} likely ${g.places === 1 ? 'place' : 'places'} in ${s} s`
}
