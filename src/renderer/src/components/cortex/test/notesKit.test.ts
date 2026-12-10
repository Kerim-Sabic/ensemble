import { describe, expect, it } from 'vitest'
import { dailyPath, fillTemplate, findMentions, formatDate, fuzzy, linkMention, linkTarget, rankByName, templatePath, templatesFolder } from '../notesKit'

describe('fuzzy name match (quick switcher)', () => {
  it('matches letters in order with gaps, like Obsidian ("dn" → "Daily notes")', () => {
    expect(fuzzy('dn', 'Daily notes')).not.toBeNull()
    expect(fuzzy('nd', 'Daily notes')).toBeNull()
  })
  it('ranks a prefix above a word start above scattered letters', () => {
    const rows = [
      { path: 'a.md', title: 'Harbor Audio overview' },
      { path: 'b.md', title: 'Overview' },
      { path: 'c.md', title: 'Northwind route overview' },
      { path: 'd.md', title: 'Oven review' },
    ]
    expect(rankByName(rows, 'overview').map((r) => r.title)[0]).toBe('Overview')
    expect(rankByName(rows, 'ov').map((r) => r.title)[0]).toBe('Overview')
  })
  it('matches several words in any order', () => {
    expect(fuzzy('relaunch pricing', 'Northwind pricing relaunch')).not.toBeNull()
    expect(fuzzy('relaunch tide', 'Northwind pricing relaunch')).toBeNull()
  })
  it('shows recent notes first when the box is empty', () => {
    const rows = [{ path: 'a.md', title: 'A' }, { path: 'b.md', title: 'B' }, { path: 'c.md', title: 'C' }]
    expect(rankByName(rows, '', ['c.md', 'a.md']).map((r) => r.path)).toEqual(['c.md', 'a.md', 'b.md'])
  })
  it('drops letters scattered across other names once some names contain the words as typed', () => {
    const rows = [{ path: 'a.md', title: 'Dockside Freight' }, { path: 'b.md', title: 'Route map dashboard mockup' }, { path: 'c.md', title: 'Daily notes' }]
    expect(rankByName(rows, 'dock').map((r) => r.title)).toEqual(['Dockside Freight'])
    expect(rankByName(rows, 'dn').map((r) => r.title)).toContain('Daily notes')
  })
  it('returns the matched letters for highlighting', () => {
    expect(fuzzy('tide', 'Tide launch plan')?.hits).toEqual([0, 1, 2, 3])
  })
})

describe('dates and templates', () => {
  const d = new Date(2026, 2, 7, 9, 5, 3) // Saturday 7 March 2026, 09:05:03
  it('formats moment.js tokens and [literal] text', () => {
    expect(formatDate('YYYY-MM-DD', d)).toBe('2026-03-07')
    expect(formatDate('dddd, MMMM Do YYYY', d)).toBe('Saturday, March 7th 2026')
    expect(formatDate('YYYY/MMMM/YYYY-MMM-DD', d)).toBe('2026/March/2026-Mar-07')
    expect(formatDate('[Week] ww', d)).toBe('Week 10')
    expect(formatDate('HH:mm', d)).toBe('09:05')
  })
  it('fills {{title}}, {{date}}, {{time}} and custom formats', () => {
    expect(fillTemplate('# {{title}}\n{{date}} {{time}}\n{{date:dddd}}', { title: 'Ada weekly review', date: d })).toBe('# Ada weekly review\n2026-03-07 09:05\nSaturday')
    expect(fillTemplate('{{DATE}}', { title: 'x', date: d, dateFormat: 'DD.MM.YYYY' })).toBe('07.03.2026')
  })
  it('puts today’s note where the daily-notes settings say, root and YYYY-MM-DD by default', () => {
    expect(dailyPath(undefined, d)).toBe('2026-03-07.md')
    expect(dailyPath({ folder: '/Journal/', format: 'YYYY/MMMM/YYYY-MM-DD' }, d)).toBe('Journal/2026/March/2026-03-07.md')
  })
  it('finds the template folder from the setting, else a folder called Templates', () => {
    expect(templatesFolder({ templates: { folder: 'Meta/Templates' } }, ['Templates'])).toBe('Meta/Templates')
    expect(templatesFolder(null, ['Notes', 'Templates'])).toBe('Templates')
    expect(templatesFolder(null, ['Notes'])).toBeNull()
    expect(templatePath('Templates/Daily')).toBe('Templates/Daily.md')
  })
})

describe('unlinked mentions', () => {
  const text = `---
title: Tide launch plan
---
# Notes on the launch

The Tide launch plan moved to April. See [[Tide launch plan]] and \`Tide launch plan\` in code.
- tide launch plan, again, in lower case
Visit https://example.com/Tide-launch-plan and #tide launch plan tag.
Not a match: Tide launch planner.`
  it('finds plain-text names, whole words, any case, and skips links, code, frontmatter and URLs', () => {
    const m = findMentions(text, ['Tide launch plan'])
    expect(m.map((x) => x.text)).toEqual(['Tide launch plan', 'tide launch plan'])
    expect(m[0].line).toBe(6)
    expect(m[1].before).toBe('')
  })
  it('turns one mention into a link, keeping the words the person wrote', () => {
    const m = findMentions(text, ['Tide launch plan'])
    const first = linkMention(text, m[0], 'Tide launch plan')!
    expect(first).toContain('The [[Tide launch plan]] moved to April.')
    const second = linkMention(text, m[1], 'Tide launch plan')!
    expect(second).toContain('- [[Tide launch plan|tide launch plan]], again')
  })
  it('refuses to write when the text moved under it', () => {
    const m = findMentions(text, ['Tide launch plan'])[0]
    expect(linkMention('changed ' + text, m, 'Tide launch plan')).toBeNull()
  })
  it('links by path when two notes share a name', () => {
    expect(linkTarget('Northwind/Overview.md', ['Northwind/Overview.md', 'Harbor Audio/Overview.md'])).toBe('Northwind/Overview')
    expect(linkTarget('Northwind/Q3 pricing decision.md', ['Northwind/Q3 pricing decision.md'])).toBe('Q3 pricing decision')
    const m = findMentions('Read the Overview first.', ['Overview'])[0]
    expect(linkMention('Read the Overview first.', m, 'Northwind/Overview')).toBe('Read the [[Northwind/Overview|Overview]] first.')
  })
  it('ignores names shorter than 3 letters', () => {
    expect(findMentions('an AI note about AI', ['AI'])).toEqual([])
  })
})
