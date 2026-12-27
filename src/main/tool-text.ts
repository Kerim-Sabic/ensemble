/** The text in a tool's answer, whatever shape the program gives it. */
export function textOf(answer: unknown, depth = 0): string {
  if (typeof answer === 'string') return answer
  if (!answer || typeof answer !== 'object' || depth > 4) return ''
  if (Array.isArray(answer)) return answer.map((x) => textOf(x, depth + 1)).filter(Boolean).join('\n')
  const o = answer as Record<string, unknown>
  return ['stdout', 'stderr', 'output', 'text', 'content', 'error'].map((k) => textOf(o[k], depth + 1)).filter(Boolean).join('\n')
}
