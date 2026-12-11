import { describe, expect, it } from 'vitest'
import { readProperties, writeProperty } from '../propertyYaml'

const NOTE = [
  '---',
  'title: Northwind launch  # working name',
  'status: draft',
  'tags:',
  '  - audio',
  '  # keep this comment',
  '  - "harbor"',
  'reviewed: true',
  '---',
  '# Body',
  'Text stays.',
  '',
].join('\n')

describe('readProperties', () => {
  it('reads each property with its kind, in the order written', () => {
    const md = [
      '---',
      'name: Ada Lovelace',
      'rating: 4.5',
      'published: 2026-12-11',
      'last: 2026-12-11T09:30:00Z',
      'flag: False',
      'tags: [audio, "harbor, ltd"]',
      'aliases:',
      '  - Ada',
      'empty:',
      'quoted: "say: \\"hi\\""',
      "single: 'it''s'",
      'tabbed: "tab\\there"',
      '---',
      'Body',
    ].join('\n')
    expect(readProperties(md)).toEqual([
      { name: 'name', value: 'Ada Lovelace', kind: 'text' },
      { name: 'rating', value: 4.5, kind: 'number' },
      { name: 'published', value: '2026-12-11', kind: 'date' },
      { name: 'last', value: '2026-12-11T09:30:00Z', kind: 'date' },
      { name: 'flag', value: false, kind: 'boolean' },
      { name: 'tags', value: ['audio', 'harbor, ltd'], kind: 'list' },
      { name: 'aliases', value: ['Ada'], kind: 'list' },
      { name: 'empty', value: null, kind: 'text' },
      { name: 'quoted', value: 'say: "hi"', kind: 'text' },
      { name: 'single', value: "it's", kind: 'text' },
      { name: 'tabbed', value: 'tab\there', kind: 'text' },
    ])
  })

  it('keeps trailing comments out of values', () => {
    expect(readProperties(NOTE)).toEqual([
      { name: 'title', value: 'Northwind launch', kind: 'text' },
      { name: 'status', value: 'draft', kind: 'text' },
      { name: 'tags', value: ['audio', 'harbor'], kind: 'list' },
      { name: 'reviewed', value: true, kind: 'boolean' },
    ])
  })

  it('marks YAML it does not model, and ambiguous words, as unsupported with the raw text', () => {
    const md = [
      '---', 'nested:', '  a: 1', 'block: |', '  text', 'anchored: &a 1', 'alias: *a', 'tagged: !!str 5',
      'flow: {a: 1}', 'answer: yes', 'octal: 010', 'hex: 0x1F', 'inf: .inf', 'broken: "open',
      'sum: first', '  second', 'bad: a: b', 'ok: fine', '---',
    ].join('\n')
    const props = readProperties(md)
    expect(props.map((p) => [p.name, p.kind])).toEqual([
      ['nested', 'unsupported'], ['block', 'unsupported'], ['anchored', 'unsupported'], ['alias', 'unsupported'],
      ['tagged', 'unsupported'], ['flow', 'unsupported'], ['answer', 'unsupported'], ['octal', 'unsupported'],
      ['hex', 'unsupported'], ['inf', 'unsupported'], ['broken', 'unsupported'], ['sum', 'unsupported'],
      ['bad', 'unsupported'], ['ok', 'text'],
    ])
    expect(props[0].value).toBe('a: 1')
    expect(props[11].value).toBe('first\nsecond')
  })

  it('marks every occurrence of a repeated name unsupported', () => {
    expect(readProperties(['---', 'dup: 1', 'dup: 2', '---'].join('\n'))).toEqual([
      { name: 'dup', value: '1', kind: 'unsupported' },
      { name: 'dup', value: '2', kind: 'unsupported' },
    ])
  })

  it('reads a BOM and CRLF line endings', () => {
    expect(readProperties('\uFEFF---\r\ntitle: Ada\r\nreviewed: no\r\n---\r\nBody\r\n')).toEqual([
      { name: 'title', value: 'Ada', kind: 'text' },
      { name: 'reviewed', value: 'no', kind: 'unsupported' },
    ])
  })

  it('reads nothing from a note without a closed frontmatter', () => {
    expect(readProperties('# Ada\ntitle: x\n')).toEqual([])
    expect(readProperties('---\ntitle: Ada\n# Body\n')).toEqual([])
  })
})

describe('writeProperty', () => {
  it('replaces one value on its own line and keeps the comment and every other line', () => {
    expect(writeProperty(NOTE, 'title', 'Harbor Audio')).toBe(NOTE.replace('title: Northwind launch  # working name', 'title: Harbor Audio  # working name'))
    expect(writeProperty(NOTE, 'status', 'done')).toBe(NOTE.replace('status: draft', 'status: done'))
  })

  it('adds a new property after the existing ones, before the closing fence', () => {
    expect(writeProperty(NOTE, 'owner', 'Ada')).toBe(NOTE.replace('reviewed: true\n---', 'reviewed: true\nowner: Ada\n---'))
  })

  it('returns the note unchanged when the value is already set', () => {
    expect(writeProperty(NOTE, 'reviewed', true)).toBe(NOTE)
    expect(writeProperty(NOTE, 'title', 'Northwind launch')).toBe(NOTE)
    expect(writeProperty(NOTE, 'tags', ['audio', 'harbor'])).toBe(NOTE)
  })

  it('keeps comments between list items when items are added or removed', () => {
    expect(writeProperty(NOTE, 'tags', ['audio', 'harbor', 'launch'])).toBe(NOTE.replace('  - "harbor"\nreviewed', '  - "harbor"\n  - launch\nreviewed'))
    expect(writeProperty(NOTE, 'tags', ['audio'])).toBe(NOTE.replace('  - "harbor"\n', ''))
  })

  it('sets an empty list to [] and a null to an empty key, keeping the comment line', () => {
    expect(writeProperty(NOTE, 'tags', [])).toBe(NOTE.replace('tags:\n  - audio\n  # keep this comment\n  - "harbor"\n', 'tags: []\n  # keep this comment\n'))
    expect(writeProperty(NOTE, 'tags', null)).toBe(NOTE.replace('  - audio\n  # keep this comment\n  - "harbor"\n', '  # keep this comment\n'))
  })

  it('keeps a flow list in flow form and its comment', () => {
    expect(writeProperty('---\ntags: [audio, harbor] # sorted\n---\n', 'tags', ['audio', 'harbor', 'launch'])).toBe('---\ntags: [audio, harbor, launch] # sorted\n---\n')
  })

  it('converts a value between scalar and list, keeping its comment', () => {
    expect(writeProperty('---\nstatus: draft # keep\n---\n', 'status', ['a', 'b'])).toBe('---\nstatus: # keep\n  - a\n  - b\n---\n')
    expect(writeProperty('---\ntags: [a]\n---\n', 'tags', 'b')).toBe('---\ntags: b\n---\n')
  })

  it('creates frontmatter for a note without it, keeping the BOM and CRLF line endings', () => {
    expect(writeProperty('\uFEFF# Ada\r\nNotes\r\n', 'status', 'draft')).toBe('\uFEFF---\r\nstatus: draft\r\n---\r\n# Ada\r\nNotes\r\n')
  })

  it('writes CRLF lines into a CRLF note', () => {
    expect(writeProperty('---\r\ntitle: Ada\r\n---\r\nBody\r\n', 'status', 'draft')).toBe('---\r\ntitle: Ada\r\nstatus: draft\r\n---\r\nBody\r\n')
  })

  it('creates frontmatter in an empty note', () => {
    expect(writeProperty('', 'status', 'draft')).toBe('---\nstatus: draft\n---\n')
  })

  it('writes numbers, booleans and an empty value in YAML form', () => {
    expect(writeProperty('', 'n', 0.1)).toBe('---\nn: 0.1\n---\n')
    expect(writeProperty('', 'big', 1e21)).toBe('---\nbig: 1e+21\n---\n')
    expect(readProperties(writeProperty('', 'big', 1e21))).toEqual([{ name: 'big', value: 1e21, kind: 'number' }])
    expect(writeProperty('', 'off', false)).toBe('---\noff: false\n---\n')
    expect(writeProperty('', 'none', null)).toBe('---\nnone:\n---\n')
  })

  it('writes a quoted key back as a quoted key', () => {
    expect(writeProperty('---\n"my key": draft\n---\n', 'my key', 'done')).toBe('---\n"my key": done\n---\n')
  })

  it('leaves a neighbouring property it does not model byte for byte', () => {
    expect(writeProperty('---\nnested:\n  a: 1\nstatus: draft\n---\nBody', 'status', 'done')).toBe('---\nnested:\n  a: 1\nstatus: done\n---\nBody')
    expect(writeProperty('---\nnested:\n  a: 1\n---\nBody', 'owner', 'Ada')).toBe('---\nnested:\n  a: 1\nowner: Ada\n---\nBody')
  })

  it('round-trips tricky text exactly, quoting whatever YAML would read as something else', () => {
    const samples = ['yes', 'null', '~', 'true', '2026', '007', '1e3', '0x1F', 'a: b', '#tag', ' padded ', '', "it's", 'say "hi"', 'line\nbreak', 'tab\there', '2026-02-30', '2026-12-11', '- dash', '[x]', 'C#', 'ünïcode 🙂', 'a, b', 'trailing:']
    for (const s of samples) {
      const out = writeProperty('', 'k', s)
      expect(readProperties(out), s).toEqual([{ name: 'k', value: s, kind: s === '2026-12-11' ? 'date' : 'text' }])
    }
  })

  it('refuses edits it cannot make safely', () => {
    expect(() => writeProperty('---\nnested:\n  a: 1\n---\n', 'nested', 'x')).toThrow(/does not change/)
    expect(() => writeProperty('---\ndup: 1\ndup: 2\n---\n', 'dup', 'x')).toThrow(/more than once/)
    expect(() => writeProperty('---\ntitle: Ada\n', 'title', 'x')).toThrow(/not closed/)
    expect(() => writeProperty(NOTE, '', 'x')).toThrow()
    expect(() => writeProperty(NOTE, 'a\nb', 'x')).toThrow()
    expect(() => writeProperty(NOTE, 'n', Number.NaN)).toThrow()
    expect(() => writeProperty(NOTE, 'n', Infinity)).toThrow()
    expect(() => writeProperty(NOTE, 'tags', [1 as unknown as string])).toThrow()
    expect(() => writeProperty(NOTE, 'title', '\ud800')).toThrow()
  })
})
