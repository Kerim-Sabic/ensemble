// Small file-system helpers: long Windows paths, nesting checks, retries, a bounded worker pool.

import fs from 'node:fs'
import path from 'node:path'

export const isWin = process.platform === 'win32'
export const isMac = process.platform === 'darwin'

/** A path Node can open even when it is longer than 260 characters on Windows. */
export function fsPath(p: string): string {
  if (!isWin) return p
  const abs = path.resolve(p)
  if (abs.length < 240 || abs.startsWith('\\\\?\\')) return abs
  if (abs.startsWith('\\\\')) return '\\\\?\\UNC\\' + abs.slice(2)
  return '\\\\?\\' + abs
}

/** Forward slashes, no leading or trailing slash. */
export const toRel = (p: string): string => p.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')

export const joinRel = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name)

export const extOf = (name: string): string => {
  const i = name.lastIndexOf('.')
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase()
}

/** Resolves symlinks in the part of the path that exists, so a junction cannot hide a nesting. */
export function realResolve(p: string): string {
  let cur = path.resolve(p)
  const tail: string[] = []
  for (;;) {
    try {
      const real = fs.realpathSync.native(fsPath(cur))
      return path.join(real.replace(/^\\\\\?\\/, ''), ...tail.reverse())
    } catch {
      const parent = path.dirname(cur)
      if (parent === cur) return path.join(cur, ...tail.reverse())
      tail.push(path.basename(cur))
      cur = parent
    }
  }
}

const fold = (p: string): string => (isWin || isMac ? p.toLowerCase() : p)

/** True when child is the same folder as parent or is inside it. */
export function isSameOrInside(child: string, parent: string): boolean {
  const c = fold(realResolve(child))
  const p = fold(realResolve(parent))
  const rel = path.relative(p, c)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

const TRANSIENT = new Set(['EBUSY', 'EPERM', 'EACCES', 'EMFILE', 'ENFILE', 'EAGAIN', 'UNKNOWN'])

/** Retries a file operation that fails for a moment because an antivirus scanner or Obsidian holds the file. */
export async function retry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let delay = 40
  for (let i = 0; ; i++) {
    try {
      return await fn()
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? ''
      if (i >= tries - 1 || !TRANSIENT.has(code)) throw e
      await new Promise((r) => setTimeout(r, delay))
      delay *= 3
    }
  }
}

/** Runs fn over the items with at most n at a time. Stops starting new items when the signal aborts. */
export async function pool<T>(items: readonly T[], n: number, fn: (item: T, index: number) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length && !signal?.aborted) {
      const i = next++
      await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker))
}

export class AbortedError extends Error {
  constructor() {
    super('Import cancelled')
    this.name = 'AbortedError'
  }
}

export const errMsg = (e: unknown): string => {
  const x = e as NodeJS.ErrnoException
  return x?.code ? `${x.code}: ${x.message}` : String((e as Error)?.message ?? e)
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
