import type { ModelOption } from './types'

// A provider lists every version it still runs: Claude's list has four Opus versions and three Sonnets. An agent that
// chooses a model for a task only needs the newest of each kind; the earlier ones are for a person who asks for one.

/** "Opus 5.6" → opus 5.6, "gpt-6.3-astra" → astra 6.3, "Orchestrator (Neon)" → orchestrator neon, no version. */
function kindOf(m: ModelOption): { kind: string; version: number[] } {
  const read = (s: string): { kind: string; version: number[] } => {
    const version = /(\d+)(?:[.-](\d{1,2})(?!\d))?/.exec(s)
    const kind = (s.toLowerCase().match(/[a-z]+/g) || []).filter((w) => !/^(?:claude|gpt|chatgpt|gemini|grok|codex|latest)$/.test(w)).join(' ')
    return { kind, version: version ? [Number(version[1]), Number(version[2] || 0)] : [] }
  }
  const label = read(m.label || '')
  if (label.kind && label.version.length) return label
  const value = read(m.resolvedModel || m.value)
  return { kind: label.kind || value.kind || m.value.toLowerCase(), version: label.version.length ? label.version : value.version }
}

const newer = (a: number[], b: number[]): boolean => (a[0] ?? -1) !== (b[0] ?? -1) ? (a[0] ?? -1) > (b[0] ?? -1) : (a[1] ?? 0) > (b[1] ?? 0)

/** The newest of each kind, in the provider's order, and the versions they replace. A model without a version is never called old. */
export function byAge(list: ModelOption[]): { now: ModelOption[]; earlier: ModelOption[] } {
  const best = new Map<string, number[]>()
  const read = list.map((m) => ({ m, ...kindOf(m) }))
  for (const { kind, version } of read) if (version.length && (!best.has(kind) || newer(version, best.get(kind)!))) best.set(kind, version)
  const old = (r: (typeof read)[number]): boolean => r.version.length > 0 && newer(best.get(r.kind)!, r.version)
  return { now: read.filter((r) => !old(r)).map((r) => r.m), earlier: read.filter(old).map((r) => r.m) }
}
