// The real cortexPropertyIndex IPC (src/main/cortex/ipc.ts) on a temporary library with mixed headers, code and comments.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cortexApi } from '../../../../../main/cortex/ipc'

const NOTES: Record<string, string> = {
  'Northwind/Plan.md': [
    '---',
    'title: "Plan"',
    "'quoted key': kept",
    'tags: [project/north, Ops] # trailing comment',
    'status: open',
    '---',
    'Body with #inline-tag and `#codetag` in code.',
    '',
    '```',
    '#fenced-tag',
    '```',
    '',
    '%%#commented-tag%%',
    '# Heading is not a tag, nor #2025, nor https://example.org/#fragment',
    'See [[Plan#Section]] and #Mixed/Case.',
    '',
  ].join('\n'),
  'Northwind/Broken.md': ['---', 'tags: [unclosed', 'status: ok', '---', 'Body #after-broken.', ''].join('\n'),
  'Ada/Plain.md': 'No header here, just #solo and #a/b/ text.\n',
  'Design/Palette.md': ['---', 'tags: [abc123, 0b2a3c]', '---', 'Ink #0b2a3c, paper #F2EFE6, accent #f26b3a, short #0af, alpha #c9d3d6ff.', 'Words #facade #decade #bed #ab12.', ''].join('\n'),
}

let dir = ''
let api: ReturnType<typeof cortexApi>
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-ipc-'))
  for (const [rel, text] of Object.entries(NOTES)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  api = cortexApi({ vaultPath: () => dir, stateDir: path.join(dir, '..', 'tags-ipc-state'), send: () => {} })
})
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('cortexPropertyIndex (IPC)', () => {
  it('lists every note, sorted by path, with its folder and title', () => {
    const rows = api.cortexPropertyIndex()
    expect(rows.map((r) => r.path)).toEqual(['Ada/Plain.md', 'Design/Palette.md', 'Northwind/Broken.md', 'Northwind/Plan.md'])
    expect(rows.find((r) => r.path === 'Northwind/Plan.md')).toMatchObject({ title: 'Plan', folder: 'Northwind' })
  })

  it('reads YAML tags with a trailing comment, and inline #tags, lower case, with code and comments left out', () => {
    const plan = api.cortexPropertyIndex().find((r) => r.path === 'Northwind/Plan.md')!
    expect(plan.tags).toEqual(['inline-tag', 'mixed/case', 'ops', 'project/north'])
    for (const bad of ['codetag', 'fenced-tag', 'commented-tag', '2025', 'heading', 'fragment', 'section']) expect(plan.tags).not.toContain(bad)
  })

  it('treats inline hex colour codes as colours, not tags, but keeps hex-looking words and YAML tags', () => {
    const t = api.cortexPropertyIndex().find((r) => r.path === 'Design/Palette.md')!.tags
    // YAML tags always count (abc123 and 0b2a3c); inline #facade/#decade/#bed (no digit) and #ab12 (wrong length) stay tags.
    expect(t).toEqual(['0b2a3c', 'ab12', 'abc123', 'bed', 'decade', 'facade'])
    for (const colour of ['f2efe6', 'f26b3a', '0af', 'c9d3d6ff']) expect(t).not.toContain(colour)
  })

  it('reads property names from the header, quoted keys included', () => {
    const plan = api.cortexPropertyIndex().find((r) => r.path === 'Northwind/Plan.md')!
    expect(plan.propertyNames).toEqual(expect.arrayContaining(['title', 'status', 'tags', 'quoted key']))
  })

  it('falls back per note when the header is malformed, and keeps the other notes', () => {
    const rows = api.cortexPropertyIndex()
    const broken = rows.find((r) => r.path === 'Northwind/Broken.md')!
    expect(broken.tags).toContain('after-broken')
    expect(broken.propertyNames).toEqual(expect.arrayContaining(['status']))
    expect(rows.find((r) => r.path === 'Northwind/Plan.md')!.tags).toContain('project/north')
  })

  it('reads a note with no header from its body only', () => {
    const plain = api.cortexPropertyIndex().find((r) => r.path === 'Ada/Plain.md')!
    expect(plain.tags).toEqual(['a/b', 'solo'])
    expect(plain.propertyNames).toEqual([])
  })
})
