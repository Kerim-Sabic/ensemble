import { afterEach, describe, expect, it } from 'vitest'
import { blend, rerankable, type Reranker } from '../rerank'
import { fixture, type Fixture } from './helpers'

/** Scores a passage by whether it holds the word "answer": a stand-in for the cross-encoder. */
class FakeReranker implements Reranker {
  readonly id = 'fake'
  ready = true
  calls: { query: string; passages: string[] }[] = []
  fail = false
  async score(query: string, passages: string[]): Promise<number[]> {
    this.calls.push({ query, passages })
    if (this.fail) throw new Error('model gone')
    return passages.map((p) => (/answer/i.test(p) ? 10 : 0))
  }
  async warm(): Promise<void> {
    this.ready = true
  }
}

const NOTES: Record<string, string> = {
  'Guides/Harbor Audio export.md': '# Harbor Audio export\n\nExport settings for Harbor Audio episodes: loudness, export format, export checklist.\n',
  'Guides/Export checklist.md': '# Export checklist\n\nExport the episode, check the export, export again.\n',
  'Knowledge/Loudness.md': '# Loudness\n\nThe answer: podcasts export at minus sixteen LUFS so episodes sound even.\n',
}

let fx: Fixture | null = null
afterEach(async () => {
  await fx?.cleanup()
  fx = null
})

describe('reranking', () => {
  it('blend keeps the first-stage order when the reranker agrees, and lifts what it prefers', () => {
    expect(blend([3, 2, 1], 1, 20)).toEqual([0, 1, 2])
    // The reranker prefers the third: with equal weight it rises above the second, not past the first.
    expect(blend([0.2, 0.1, 0.9], 1, 20)).toEqual([0, 2, 1])
    // When the reranker is sure enough (a higher weight), it may take the top.
    expect(blend([0.2, 0.1, 0.9], 3, 20)[0]).toBe(2)
    expect(blend([0.2, 0.1, 0.9], 0.1, 20)).toEqual([0, 1, 2])
  })

  it('only English or bare keywords go to the English reranker', () => {
    expect(rerankable('why does a person keep thinking about a half-finished task')).toBe(true)
    expect(rerankable('Stripe Atlas')).toBe(true)
    expect(rerankable('kako se plaća porez za firmu')).toBe(false)
    expect(rerankable('sta je to i kako radi')).toBe(false)
  })

  it('reorders the best results by what answers the question, and never reorders without one', async () => {
    fx = fixture(NOTES)
    const rr = new FakeReranker()
    const v = fx.open({ reranker: rr })
    const plain = (await v.search('export checklist', { limit: 3, rerank: false })).map((h) => h.path)
    const reranked = (await v.search('export checklist', { limit: 3 })).map((h) => h.path)
    expect(plain.indexOf('Knowledge/Loudness.md')).toBe(2)
    expect(reranked.indexOf('Knowledge/Loudness.md')).toBe(1)
    expect(new Set(reranked)).toEqual(new Set(plain))
    // The reranker read the matching passage with its title and heading.
    expect(rr.calls.at(-1)!.passages.some((p) => p.startsWith('Loudness') && p.includes('minus sixteen'))).toBe(true)
  })

  it('keeps the first-stage order when the reranker fails, is not loaded yet, or the query is not English', async () => {
    fx = fixture(NOTES)
    const rr = new FakeReranker()
    const v = fx.open({ reranker: rr })
    const plain = (await v.search('export loudness', { limit: 3, rerank: false })).map((h) => h.path)
    rr.fail = true
    expect((await v.search('export loudness', { limit: 3 })).map((h) => h.path)).toEqual(plain)
    rr.fail = false
    rr.ready = false
    expect((await v.search('export loudness', { limit: 3 })).map((h) => h.path)).toEqual(plain)
    expect(rr.ready).toBe(true)
    const n = rr.calls.length
    await v.search('export loudness šta je', { limit: 3 })
    expect(rr.calls.length).toBe(n)
  })

  it('a search for fewer results still lets the reranker see the best ten', async () => {
    fx = fixture(NOTES)
    const rr = new FakeReranker()
    const v = fx.open({ reranker: rr })
    const one = await v.search('export checklist', { limit: 1 })
    expect(one).toHaveLength(1)
    expect(rr.calls.at(-1)!.passages.length).toBe(3)
  })
})
