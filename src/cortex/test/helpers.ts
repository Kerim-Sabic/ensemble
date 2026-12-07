import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openVault, type OpenOptions, type Vault } from '../vault'
import type { Embedder } from '../types'
import { words } from '../text'

export interface Fixture {
  root: string
  indexDir: string
  open(opts?: OpenOptions): Vault
  put(rel: string, text: string): void
  rm(rel: string): void
  cleanup(): Promise<void>
}

/** A throwaway vault in the temp folder, with its index beside it (never inside it). */
export function fixture(files: Record<string, string> = {}): Fixture {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-test-'))
  const root = path.join(base, 'vault')
  const indexDir = path.join(base, 'index')
  fs.mkdirSync(root, { recursive: true })
  const opened: Vault[] = []
  let tick = 0
  const put = (rel: string, text: string): void => {
    const abs = path.join(root, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, text, 'utf8')
    // Give every write its own modification time, as real edits seconds apart would have.
    const t = new Date(Date.now() + ++tick * 2000)
    fs.utimesSync(abs, t, t)
  }
  for (const [rel, text] of Object.entries(files)) put(rel, text)
  return {
    root,
    indexDir,
    open(opts = {}) {
      const v = openVault(root, { indexDir, embedder: false, watch: false, ...opts })
      opened.push(v)
      return v
    },
    put,
    rm(rel) {
      fs.rmSync(path.join(root, rel), { recursive: true, force: true })
    },
    async cleanup() {
      for (const v of opened) await v.close()
      fs.rmSync(base, { recursive: true, force: true })
    },
  }
}

/**
 * A stand-in embedding model for tests: words are hashed into a small vector, and a few
 * synonyms share a slot, so "meaning" can be tested without downloading a model.
 */
export class ToyEmbedder implements Embedder {
  readonly id = 'toy'
  readonly dim = 64
  calls = 0
  private synonyms: Record<string, string> = { sluggish: 'slow', laggy: 'slow', automobile: 'car', vehicle: 'car', pc: 'computer' }
  private vec(text: string): Float32Array {
    const v = new Float32Array(this.dim)
    for (let w of words(text)) {
      w = this.synonyms[w] || w
      let h = 2166136261
      for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619)
      v[(h >>> 0) % this.dim] += 1
    }
    let n = 0
    for (const x of v) n += x * x
    n = Math.sqrt(n) || 1
    return v.map((x) => x / n)
  }
  async embedQuery(text: string): Promise<Float32Array> {
    this.calls++
    return this.vec(text)
  }
  async embedDocuments(texts: string[]): Promise<Float32Array[]> {
    this.calls++
    return texts.map((t) => this.vec(t))
  }
}

export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
