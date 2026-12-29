// A requirement the person added to this goal. Names are relative to the chat's folder.
// They never come from scanning a reply, a directory or the attachments on a message.
export interface GoalProduct {
  path: string
  kind: 'file' | 'video' | 'video-audio'
  /** Set only by the engine. Pins a saved requirement to the original folder and file state. */
  scope?: string
  before?: string
}

export interface GoalFileCheck {
  path: string
  state: 'passed' | 'failed' | 'unverified'
  detail: string
  bytes?: number
  modified?: number
}

export const MAX_GOAL_FILES = 4
export const GOAL_FILE_KINDS = {
  file: 'File',
  video: 'Video',
  'video-audio': 'Video with sound',
} as const

const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i

/** Check at the composer, on receipt and again after a restart. Never silently discard a requirement. */
export function goalProductsProblem(products: unknown): string | null {
  if (products === undefined) return null
  if (!Array.isArray(products) || products.length > MAX_GOAL_FILES) return `Choose up to ${MAX_GOAL_FILES} required files.`
  const seen = new Set<string>()
  for (const p of products) {
    if (!p || typeof p.kind !== 'string' || !Object.hasOwn(GOAL_FILE_KINDS, p.kind)) return 'Choose the type of each required file.'
    if (typeof p.path !== 'string' || !p.path.trim()) return 'Enter a filename or remove the empty file check.'
    const name = p.path.trim().replace(/\\/g, '/')
    if (name.length > 500 || /[\x00-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069]/.test(name) ||
        name.split('/').some((part: string) => !part || /[. ]$/.test(part) || RESERVED.test(part))) {
      return 'Use a path inside the chat folder, such as exports/final.mp4. Leave out addresses, drives and parent folders.'
    }
    if (seen.has(name.toLowerCase())) return 'Choose one check for each filename.'
    seen.add(name.toLowerCase())
  }
  return null
}

export function goalFilesLine(products?: GoalProduct[]): string {
  if (!products?.length || goalProductsProblem(products)) return ''
  return products.map(p => `${JSON.stringify(p.path)} (${GOAL_FILE_KINDS[p.kind]})`).join(', ')
}

export function goalSourceLine(source?: 'fresh' | 'self' | 'fallback' | 'demo'): string {
  switch (source) {
    case 'fresh': return 'Independent check of the report and activity'
    case 'fallback': return 'Lead’s report · fresh check unavailable'
    case 'self': return 'Lead’s report'
    case 'demo': return 'Simulated report check'
    default: return 'Check source unknown'
  }
}
