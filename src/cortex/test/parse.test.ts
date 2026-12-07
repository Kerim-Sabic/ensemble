import { describe, expect, it } from 'vitest'
import { CHUNK_MAX, chunkContext, frontmatter, parseNote } from '../parse'

const para = (n: number, word = 'lorem'): string => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ')

describe('frontmatter', () => {
  it('reads scalars, block lists and inline lists', () => {
    const fm = frontmatter('---\ntitle: "Burn multiple"\naliases:\n  - BM\n  - burn\ntags: [metrics, saas]\nstatus: reference\n---\nBody')
    expect(fm.fields.title).toBe('Burn multiple')
    expect(fm.fields.aliases).toEqual(['BM', 'burn'])
    expect(fm.fields.tags).toEqual(['metrics', 'saas'])
    expect(fm.endLine).toBe(8)
  })
  it('is absent when the note does not start with it', () => {
    expect(frontmatter('# Title\n---\nnot: frontmatter\n---').endLine).toBe(0)
  })
})

describe('chunking by heading', () => {
  const body = `${para(60)}`
  const note = parseNote(
    'Projects/Northwind.md',
    ['---', 'type: project', 'status: active', 'updated: 2026-10-12', '---', '# Northwind', '', body, '', '## Pricing', '', body, '', '### Tiers', '', body, '', '## Launch', '', body].join(
      '\n',
    ),
  )

  it('gives each section its heading path', () => {
    expect(note.chunks.map((c) => c.heading)).toEqual(['Northwind', 'Northwind > Pricing', 'Northwind > Pricing > Tiers', 'Northwind > Launch'])
  })
  it('remembers the line each chunk starts on (the heading line)', () => {
    expect(note.chunks.map((c) => c.line)).toEqual([6, 10, 14, 18])
  })
  it('keeps frontmatter out of the text but in the properties', () => {
    expect(note.chunks.some((c) => c.text.includes('status: active'))).toBe(false)
    expect(note.type).toBe('project')
    expect(note.status).toBe('active')
    expect(note.updated).toBe('2026-10-12')
  })
  it('uses the file name as title unless the note names one', () => {
    expect(note.title).toBe('Northwind')
    expect(parseNote('a/b.md', '---\ntitle: Real title\n---\ntext').title).toBe('Real title')
  })
  it('lists every heading', () => {
    expect(note.headings).toEqual(['Northwind', 'Pricing', 'Tiers', 'Launch'])
  })
})

describe('chunk sizes', () => {
  it('cuts a long section at blank lines, never past the limit', () => {
    const text = `# Long\n\n${Array.from({ length: 12 }, () => para(70)).join('\n\n')}`
    const note = parseNote('long.md', text)
    expect(note.chunks.length).toBeGreaterThan(3)
    for (const c of note.chunks) {
      expect(c.text.length).toBeLessThanOrEqual(CHUNK_MAX)
      expect(c.heading).toBe('Long')
    }
    // Nothing is lost in the cutting.
    expect(note.chunks.map((c) => c.text).join(' ').split(/\s+/).length).toBe(12 * 70)
  })
  it('cuts a single paragraph that is far too long (a transcript)', () => {
    const note = parseNote('t.md', para(3000, 'w'))
    expect(note.chunks.length).toBeGreaterThan(5)
    for (const c of note.chunks) expect(c.text.length).toBeLessThanOrEqual(CHUNK_MAX)
    expect(note.chunks.map((c) => c.text).join(' ').split(/\s+/).length).toBe(3000)
  })
  it('joins a short section to the one under it', () => {
    const note = parseNote('s.md', `# Title\n\nOne line of intro.\n\n## Details\n\n${para(80)}`)
    expect(note.chunks.length).toBe(1)
    expect(note.chunks[0].heading).toBe('Title > Details')
    expect(note.chunks[0].line).toBe(1)
    expect(note.chunks[0].text).toContain('One line of intro.')
    expect(note.chunks[0].text).toContain('lorem79')
  })
  it('joins short neighbours and keeps their headings as text', () => {
    const note = parseNote('n.md', `# Title\n\n## Alpha\n\nshort a\n\n## Beta\n\nshort b\n\n## Gamma\n\n${para(80)}`)
    expect(note.chunks.map((c) => c.heading)).toEqual(['Title > Gamma'])
    expect(note.chunks[0].text.startsWith('Alpha\nshort a\n\nBeta\nshort b\n\nlorem0')).toBe(true)
    expect(note.chunks[0].line).toBe(3)
  })
  it('does not read a # inside a code fence as a heading', () => {
    const note = parseNote('c.md', `# Real\n\n${para(50)}\n\n\`\`\`bash\n# not a heading\necho hi\n\`\`\`\n\n## Also real\n\n${para(50)}`)
    expect(note.headings).toEqual(['Real', 'Also real'])
    expect(note.chunks[0].text).toContain('# not a heading')
  })
  it('gives an empty note one chunk, so its title can still be found', () => {
    const note = parseNote('Empty note.md', '')
    expect(note.chunks).toHaveLength(1)
    expect(note.chunks[0].text).toBe('')
  })
})

describe('links in a note', () => {
  const note = parseNote(
    'Daily/2026-12-07.md',
    [
      '---',
      'related: "[[Projects/Ensemble|Ensemble]]"',
      '---',
      'See [[Northwind]] and [[Projects/Harbor Audio|the shop]] and [[Burn multiple#Formula]].',
      '| a | [[Projects/Northwind\\|M]] |',
      '![[diagram.png]] and [text](../Knowledge/Loss%20aversion.md#why) and [web](https://example.com/x.md)',
      '```',
      '[[not a link]]',
      '```',
      '[[#Only a heading]]',
    ].join('\n'),
  )
  const targets = note.links.map((l) => l.target)
  it('finds wikilinks with aliases, headings and escaped pipes', () => {
    expect(targets).toContain('Northwind')
    expect(targets).toContain('Projects/Harbor Audio')
    expect(targets).toContain('Projects/Northwind')
    expect(note.links.find((l) => l.target === 'Burn multiple')?.heading).toBe('Formula')
  })
  it('finds links in properties', () => {
    expect(targets).toContain('Projects/Ensemble')
  })
  it('finds embeds and relative Markdown links, and skips web links', () => {
    expect(note.links.find((l) => l.target === 'diagram.png')?.embed).toBe(true)
    const md = note.links.find((l) => l.target.endsWith('Loss aversion.md'))
    expect(md?.target).toBe('../Knowledge/Loss aversion.md')
    expect(md?.heading).toBe('why')
    expect(targets.some((t) => t.includes('example.com'))).toBe(false)
  })
  it('skips code fences and links inside the same note', () => {
    expect(targets).not.toContain('not a link')
    expect(note.links.some((l) => l.target === '')).toBe(false)
  })
  it('records the line of each link', () => {
    expect(note.links.find((l) => l.target === 'Northwind')?.line).toBe(4)
  })
})

describe('chunk context', () => {
  it('says where a chunk sits', () => {
    expect(chunkContext('Knowledge/Neurons/Metrics/Burn multiple.md', 'Burn multiple', 'Formula')).toBe('Knowledge/Neurons/Metrics/Burn multiple > Formula')
    expect(chunkContext('Home.md', 'Home', '')).toBe('Home')
  })
})
