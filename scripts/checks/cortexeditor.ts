import type { Ctx } from './ctx'
import {
  calloutHeaderEnd,
  embedKind,
  embedWidth,
  fileName,
  frontmatterEntries,
  frontmatterRange,
  isExternalUrl,
  isListLine,
  matchSpans,
  minimalEdit,
  parseCallout,
  parseWikilink,
  prettyKey,
  tableCells,
  tablePads,
  taskDone,
  toggleMark,
  toggleTask,
  wikiInsertEnd,
  wikiQueryAt,
} from '../../src/renderer/src/components/cortex/editor/helpers'

const apply = (text: string, e: { from: number; to: number; insert: string } | null): string => (e ? text.slice(0, e.from) + e.insert + text.slice(e.to) : text)

// The Cortex editor's pure helpers: Obsidian syntax read the way Obsidian reads it, and the small edits the editor makes.
export default async function checks(c: Ctx): Promise<void> {
  // Wikilinks.
  c.same('cortex editor: a wikilink with heading and alias', parseWikilink('[[Ensemble audit#Findings|the audit]]'), {
    target: 'Ensemble audit',
    heading: 'Findings',
    block: undefined,
    alias: 'the audit',
    embed: false,
    display: 'the audit',
  })
  const plainLink = parseWikilink('[[Cortex Runtime plan]]')
  c.check('cortex editor: a plain wikilink shows its target', plainLink?.target === 'Cortex Runtime plan' && plainLink.display === 'Cortex Runtime plan' && !plainLink.embed && plainLink.alias === undefined, JSON.stringify(plainLink))
  const pic = parseWikilink('![[mission-control.png|300]]')
  c.check('cortex editor: an embed is flagged and its width read', !!pic?.embed && pic.target === 'mission-control.png' && embedWidth(pic.alias) === 300, JSON.stringify(pic))
  c.same('cortex editor: a heading link reads "Note › Heading", a block link keeps its id', [parseWikilink('[[Plan#Risks]]')?.display, parseWikilink('[[Plan#^abc123]]')?.block, parseWikilink('[[#Local]]')?.display], ['Plan › Risks', 'abc123', 'Local'])
  c.same('cortex editor: not wikilinks', [parseWikilink('[[]]'), parseWikilink('[Note]'), parseWikilink('[[a\nb]]')], [null, null, null])
  c.same('cortex editor: embed kinds', [embedKind('pic.PNG'), embedKind('Other note'), embedKind('Other note.md'), embedKind('report.pdf'), embedKind('Release v1.2')], ['image', 'note', 'note', 'file', 'note'])
  c.same('cortex editor: file names for chips', [fileName('assets/My%20pic.png'), fileName('C:\\vault\\a\\b.pdf'), fileName('x.png?raw=1')], ['My pic.png', 'b.pdf', 'x.png'])
  c.check('cortex editor: external links', isExternalUrl('https://x.test') && isExternalUrl('mailto:a@b.c') && !isExternalUrl('Notes/a.md') && !isExternalUrl('javascript:alert(1)'))

  // Callouts.
  c.same('cortex editor: a callout header', parseCallout('> [!warning]- Sync plan limits'), { type: 'warning', title: 'Sync plan limits', fold: '-', tone: 'warn' })
  c.same('cortex editor: a callout without a title takes its type, tones by type', [parseCallout('> [!tip]')?.title, parseCallout('>[!INFO]+')?.tone, parseCallout('> [!danger] x')?.tone, parseCallout('> [!success] y')?.tone, parseCallout('> [!custom] z')?.tone], ['Tip', 'note', 'bad', 'ok', 'note'])
  c.same('cortex editor: a plain quote is not a callout; the header ends before the title', [parseCallout('> just a quote'), calloutHeaderEnd('> [!note]+ Title')], [null, 11])

  // Frontmatter.
  const note = '---\ntype: source\nstatus: "reference"\ntags: [cortex, editor]\naliases:\n  - Live preview\n  - LP\nauthor: "[[Main]]"\n---\n# Body\n'
  const fm = frontmatterRange(note)
  c.check('cortex editor: frontmatter range', !!fm && note.slice(fm.from, fm.to) === note.slice(0, note.indexOf('---\n# Body') + 3) && note.slice(fm.yamlFrom, fm.yamlTo).startsWith('type: source') && note.slice(fm.yamlFrom, fm.yamlTo).endsWith('author: "[[Main]]"'), JSON.stringify(fm))
  c.same('cortex editor: frontmatter keys and values', frontmatterEntries(note.slice(fm!.yamlFrom, fm!.yamlTo)), [
    { key: 'type', value: 'source' },
    { key: 'status', value: 'reference' },
    { key: 'tags', value: 'cortex, editor' },
    { key: 'aliases', value: 'Live preview, LP' },
    { key: 'author', value: 'Main' },
  ])
  c.same('cortex editor: no frontmatter unless it opens on line 1 and closes', [frontmatterRange('# Title\n---\na: b\n---\n'), frontmatterRange('---\na: b\nno end'), frontmatterRange('---\n---\nbody')?.to], [null, null, 7])
  const crlf = frontmatterRange('---\r\na: 1\r\n---\r\nbody')
  c.check('cortex editor: frontmatter with Windows line ends', !!crlf && crlf.to === 14 && crlf.yamlTo === 9 && frontmatterEntries('---\r\na: 1\r\n---\r\nbody'.slice(crlf.yamlFrom, crlf.yamlTo))[0]?.value === '1', JSON.stringify(crlf))
  c.same('cortex editor: property keys read as words', [prettyKey('created_at'), prettyKey('type')], ['Created at', 'Type'])

  // Tasks.
  c.same('cortex editor: ticking and unticking a task', [apply('- [ ] write the editor', toggleTask('- [ ] write the editor')), apply('  1. [x] done', toggleTask('  1. [x] done')), apply('> - [ ] quoted', toggleTask('> - [ ] quoted'))], ['- [x] write the editor', '  1. [ ] done', '> - [x] quoted'])
  c.same('cortex editor: not a task', [toggleTask('- plain item'), toggleTask('[ ] no bullet'), taskDone('* [X] yes'), taskDone('text')], [null, null, true, null])

  // [[ autocomplete.
  c.same('cortex editor: the open [[query at the caret', wikiQueryAt('See [[Hel', 9), { start: 4, query: 'Hel' })
  c.same('cortex editor: no query once closed, on another link part, or without [[', [wikiQueryAt('See [[Hel]] and', 15), wikiQueryAt('[[Note#Head', 11), wikiQueryAt('[[Note|ali', 10), wikiQueryAt('plain [text', 11)], [null, null, null, null])
  c.same('cortex editor: an empty query right after [[, and inside an embed', [wikiQueryAt('[[', 2), wikiQueryAt('![[pic', 6)], [{ start: 0, query: '' }, { start: 1, query: 'pic' }])
  c.same('cortex editor: inserting replaces past a "]]" already there', [wikiInsertEnd('[[Hel]] x', 5), wikiInsertEnd('[[Hel x', 5)], [7, 5])
  c.same('cortex editor: match spans for the popup', [matchSpans('Notes speed and search baseline', 'not'), matchSpans('Notes speed and search baseline', 'search not'), matchSpans('Cortex', '')], [[[0, 3]], [[0, 3], [16, 22]], []])

  // Bold and italic.
  const t1 = toggleMark('make this bold', 5, 9, '**')
  c.same('cortex editor: Ctrl+B wraps a selection and keeps it selected', [apply('make this bold', t1), t1.selFrom, t1.selTo], ['make **this** bold', 7, 11])
  c.same('cortex editor: Ctrl+B again unwraps (marks outside or inside the selection)', [apply('make **this** bold', toggleMark('make **this** bold', 7, 11, '**')), apply('make **this** bold', toggleMark('make **this** bold', 5, 13, '**'))], ['make this bold', 'make this bold'])
  c.same('cortex editor: Ctrl+I inside bold adds italic, and removes only italic', [apply('**word**', toggleMark('**word**', 2, 6, '*')), apply('***word***', toggleMark('***word***', 3, 7, '*'))], ['***word***', '**word**'])
  const empty = toggleMark('ab', 1, 1, '**')
  c.same('cortex editor: Ctrl+B with no selection puts the caret between new marks', [apply('ab', empty), empty.selFrom], ['a****b', 3])

  // Tables.
  c.same('cortex editor: table cells split on unescaped pipes outside code', tableCells('| a \\| b | `x|y` | c |').pipes, [0, 9, 17, 21])
  const rows = ['| Feature | Verdict |', '| --- | --- |', '| Hybrid search | Build |']
  c.same('cortex editor: table padding lines up the pipes', tablePads(rows), [
    { row: 0, at: 10, width: 6, dash: false },
    { row: 1, at: 6, width: 10, dash: true },
    { row: 1, at: 12, width: 4, dash: true },
    { row: 2, at: 24, width: 2, dash: false },
  ])
  const padded = rows.map((r, i) => {
    let out = r
    for (const p of tablePads(rows).filter((x) => x.row === i).sort((a, b) => b.at - a.at)) out = out.slice(0, p.at) + (p.dash ? '-' : ' ').repeat(p.width) + out.slice(p.at)
    return out
  })
  c.check('cortex editor: after padding every row has its pipes in the same columns', padded.every((r) => JSON.stringify(tableCells(r).pipes) === JSON.stringify(tableCells(padded[0]).pipes)), padded.join('\n'))

  // Small things.
  c.check('cortex editor: list lines for Tab', isListLine('- a') && isListLine('  12. b') && isListLine('> * c') && !isListLine('plain') && !isListLine('-no space'))
  c.same('cortex editor: the smallest edit between two versions', [minimalEdit('hello world', 'hello brave world'), minimalEdit('same', 'same'), minimalEdit('abc', 'ac')], [{ from: 6, to: 6, insert: 'brave ' }, null, { from: 1, to: 2, insert: '' }])
}
