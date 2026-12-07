// Accepting a suggested link writes [[target]] into the source note through the engine's write API.
// The write is append-only and carries the note's hash, so a change made meanwhile is refused, not lost.
// The UI must ask the user to confirm before calling this.

import type { GraphNode } from './types'

/** The slice of the engine's Vault this needs. The engine's Vault satisfies it structurally. */
export interface WriterLike {
  read(rel: string): { hash: string } | null
  write(rel: string, content: string, opts: { mode: 'append'; expectedHash?: string }): { path: string; hash: string }
}

/** The link text for a note: its title, unless two notes share it, then the path without extension. */
export function linkTextFor(target: GraphNode, all: Iterable<GraphNode>): string {
  const clash = [...all].some((n) => !n.ghost && n.id !== target.id && n.title.toLowerCase() === target.title.toLowerCase())
  return clash ? target.path.replace(/\.md$/i, '') : target.title
}

export async function acceptSuggestion(
  vault: WriterLike,
  source: GraphNode,
  target: GraphNode,
  all: Iterable<GraphNode>,
): Promise<{ path: string; hash: string; line: string }> {
  if (source.ghost || target.ghost || !source.path) throw new Error('Only two notes can be linked.')
  const current = vault.read(source.path)
  if (!current) throw new Error(`${source.path} is no longer in the library.`)
  const line = `[[${linkTextFor(target, all)}]]`
  const res = vault.write(source.path, `\n${line}\n`, { mode: 'append', expectedHash: current.hash })
  return { path: res.path, hash: res.hash, line }
}
