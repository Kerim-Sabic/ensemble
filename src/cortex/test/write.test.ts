import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ConflictError } from '../types'
import { fixture } from './helpers'

describe('writing with an optimistic lock', () => {
  const fx = fixture({
    'Projects/Plan.md': '---\ntype: project\nupdated: 2026-01-01\n---\n# Plan\n\nIntro.\n\n## Decisions\n\n- first\n\n## Open questions\n\n- q1\n',
  })
  afterAll(() => fx.cleanup())
  const v = fx.open()
  const disk = (rel: string): string => fs.readFileSync(path.join(fx.root, rel), 'utf8')

  it('creates a note and makes it searchable at once', () => {
    const r = v.write('Decisions/2026-12-07 Engine', '# Engine\n\nSearch comes first.', { mode: 'create' })
    expect(r).toMatchObject({ path: 'Decisions/2026-12-07 Engine.md', created: true })
    expect(r.hash).toBe(v.hashOf(r.path))
    expect(v.searchLexical('search comes first')[0].path).toBe('Decisions/2026-12-07 Engine.md')
  })

  it('refuses to create over an existing note', () => {
    expect(() => v.write('Projects/Plan.md', 'x', { mode: 'create' })).toThrow(/already exists/)
  })

  it('appends when the hash still matches, and returns the new hash', () => {
    const before = v.read('Projects/Plan.md')!
    const r = v.write('Projects/Plan.md', 'Appended by agent one.', { mode: 'append', expectedHash: before.hash })
    expect(r.created).toBe(false)
    expect(r.hash).not.toBe(before.hash)
    expect(disk('Projects/Plan.md')).toMatch(/- q1\n\nAppended by agent one\.\n$/)
  })

  it('refuses a write made from a stale read, and leaves the file alone', () => {
    const a = v.read('Projects/Plan.md')!
    const b = v.read('Projects/Plan.md')!
    v.write('Projects/Plan.md', 'Agent A got there first.', { mode: 'append', expectedHash: a.hash })
    const after = disk('Projects/Plan.md')
    let err: unknown
    try {
      v.write('Projects/Plan.md', 'Agent B would overwrite.', { mode: 'append', expectedHash: b.hash })
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).currentHash).toBe(v.hashOf('Projects/Plan.md'))
    expect((err as ConflictError).expectedHash).toBe(b.hash)
    expect(disk('Projects/Plan.md')).toBe(after)
    expect(after).not.toContain('Agent B')
  })

  it('notices a change made by another program', () => {
    const mine = v.read('Projects/Plan.md')!
    fx.put('Projects/Plan.md', `${disk('Projects/Plan.md')}\nEdited in Obsidian.\n`)
    expect(() => v.write('Projects/Plan.md', 'Mine.', { mode: 'append', expectedHash: mine.hash })).toThrow(ConflictError)
    expect(disk('Projects/Plan.md')).not.toContain('Mine.')
  })

  it('adds under a heading, before the next heading of the same level', () => {
    v.write('Projects/Plan.md', '- second', { mode: 'section', heading: 'Decisions', expectedHash: v.hashOf('Projects/Plan.md')! })
    const text = disk('Projects/Plan.md')
    expect(text).toMatch(/## Decisions\n\n- first\n\n- second\n\n## Open questions/)
  })

  it('makes the heading when it is missing', () => {
    const long = `Ship v0. ${'Then measure it on real queries. '.repeat(12).trim()}`
    v.write('Projects/Plan.md', long, { mode: 'section', heading: 'Next' })
    expect(disk('Projects/Plan.md')).toMatch(/\n## Next\n\nShip v0\. .*\n$/)
    expect(v.searchLexical('ship v0 measure real queries')[0].heading).toBe('Plan > Next')
  })

  it('keeps the note’s own "updated" date honest', () => {
    expect(disk('Projects/Plan.md')).toContain(`updated: ${new Date().toLocaleDateString('sv-SE')}`)
  })

  it('refuses paths outside the vault, dot-folders and empty text', () => {
    expect(() => v.write('../outside.md', 'x', { mode: 'create' })).toThrow()
    expect(() => v.write('.obsidian/x.md', 'x', { mode: 'create' })).toThrow(/dot/)
    expect(() => v.write('Projects/New.md', '   ', { mode: 'create' })).toThrow(/nothing to write/)
    expect(() => v.write('Projects/Nope.md', 'x', { mode: 'append' })).toThrow(/does not exist/)
  })

  it('waits for another writer, then gives up with a clear message', () => {
    // Another process holds the lock for this note.
    const dir = path.join(fx.indexDir, 'locks')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${createHash('sha256').update('projects/plan.md').digest('hex').slice(0, 24)}.lock`)
    fs.writeFileSync(file, '')
    v.lockTimeoutMs = 200
    const before = disk('Projects/Plan.md')
    expect(() => v.write('Projects/Plan.md', 'blocked', { mode: 'append' })).toThrow(/being written by someone else/)
    expect(disk('Projects/Plan.md')).toBe(before)
    fs.rmSync(file)
    expect(v.write('Projects/Plan.md', 'free again', { mode: 'append' }).created).toBe(false)
  })

  it('leaves no lock or temp files behind, and writes nothing else into the vault', () => {
    expect(fs.readdirSync(path.join(fx.indexDir, 'locks'))).toEqual([])
    const all = fs.readdirSync(fx.root, { recursive: true }).map(String)
    expect(all.filter((f) => f.endsWith('.tmp') || f.includes('.cortex'))).toEqual([])
  })

  it('two vault handles on the same index agree on the lock', async () => {
    const other = fx.open()
    const seen = other.read('Projects/Plan.md')!
    v.write('Projects/Plan.md', 'from the first handle', { mode: 'append' })
    expect(() => other.write('Projects/Plan.md', 'from the second', { mode: 'append', expectedHash: seen.hash })).toThrow(ConflictError)
    await other.close()
  })
})
