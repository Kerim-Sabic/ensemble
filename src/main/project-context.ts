import type { TaskProfile } from '../shared/taskfit'

// Keep a narrow scope. A question about code or a self-contained exercise
// doesn't mean the user wants their working folder inspected.
export function projectRequest(fit: TaskProfile | undefined, text: string): boolean {
  if (!fit || fit.advice || fit.noEdit || fit.skipRun) return false
  if (!fit.coding && !(fit.visual && fit.also) && !(fit.kind === 'bug' && fit.check === 'tests')) return false
  return !/\b(?:only (?:the |this )?(?:supplied|provided|given|following|input|text|snippet|code|data)|(?:input|snippet|text)[ -]only|no (?:tools?|files?|access|context)|(?:don['’]t|do not|never|without|avoid|skip)\b[^.!?\n]{0,90}\b(?:read\w*|inspect\w*|open\w*|access\w*|look\w*|files?|tools?|project|repository|repo|folder|context))\b/i.test(text)
}

export type ReadProject = (root: string) => Promise<string>

/** Project hints may improve the first turn, but a stalled filesystem cannot
 * hold the conversation up. Drop late results, including after a folder switch. */
export async function readProject(root: string, read: ReadProject, ms = 150): Promise<string> {
  let timer: NodeJS.Timeout | undefined
  try {
    const text = await Promise.race([
      read(root),
      new Promise<string>(resolve => { timer = setTimeout(() => resolve(''), ms) }),
    ])
    if (!text || text.length > 500 || /[<>\x00]/.test(text)) return ''
    return '<project-signals>\nLocal project markers only. Confirm before use. Follow the project instructions and user limits.\n' + text + '\n</project-signals>'
  } catch { return '' }
  finally { clearTimeout(timer) }
}
