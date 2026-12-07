// Builds fixture vaults on disk for the tests: every link variant, odd names, odd files.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'

export const isWin = process.platform === 'win32'

/** Long Windows paths need the \\?\ prefix to be created at all. */
export const lp = (p: string): string => {
  if (!isWin) return p
  const a = path.resolve(p)
  return a.length < 240 || a.startsWith('\\\\?\\') ? a : '\\\\?\\' + a
}

/**
 * How many notes makeVault() leaves in a vault on this file system: 20 where the two Unicode forms of
 * "café.md" are two files (NTFS, ext4), 19 where they are one (APFS keeps a single name for both).
 */
export function vaultNotes(root: string): number {
  const composed = `caf${String.fromCharCode(0xe9)}.md`
  const twins = fs.readdirSync(path.join(root, 'Unicode')).filter((n) => n.normalize('NFC') === composed).length
  return 18 + twins
}

export function tmpDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `cortex-import-${label}-`))
}

export function rmrf(p: string): void {
  try {
    fs.rmSync(lp(p), { recursive: true, force: true, maxRetries: 3 })
  } catch {
    /* best effort */
  }
}

export function put(root: string, rel: string, data: string | Buffer = ''): void {
  const file = path.join(root, ...rel.split('/'))
  fs.mkdirSync(lp(path.dirname(file)), { recursive: true })
  fs.writeFileSync(lp(file), data)
}

/** A cheap deterministic byte pattern, so binary fixtures differ from each other. */
export function bytes(n: number, seed = 1): Buffer {
  const b = Buffer.alloc(n)
  let x = seed >>> 0 || 1
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    b[i] = x >>> 24
  }
  return b
}

export const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63fcffff3f0300050001e5a4ad2a0000000049454e44ae426082', 'hex')

export interface Facts {
  notes: number
  /** Links the engine parser finds and that point to nothing. */
  unresolvedTargets: string[]
}

/** The main fixture vault. Returns what the tests may rely on. */
export function makeVault(root: string, o: { bigBytes?: number; links?: boolean } = {}): void {
  fs.mkdirSync(root, { recursive: true })

  // Obsidian's own folder: settings to keep, workspace to drop, plugin code to drop.
  put(root, '.obsidian/app.json', JSON.stringify({ attachmentFolderPath: 'assets', useMarkdownLinks: false, newLinkFormat: 'shortest', alwaysUpdateLinks: true }))
  put(root, '.obsidian/appearance.json', '{"baseFontSize":16}')
  put(root, '.obsidian/core-plugins.json', JSON.stringify({ 'file-explorer': true, graph: true, 'daily-notes': false, backlink: true }))
  put(root, '.obsidian/community-plugins.json', JSON.stringify(['dataview', 'templater-obsidian']))
  put(root, '.obsidian/plugins/dataview/manifest.json', JSON.stringify({ id: 'dataview', name: 'Dataview', version: '0.5.68' }))
  put(root, '.obsidian/plugins/dataview/data.json', '{"inlineQueryPrefix":"="}')
  put(root, '.obsidian/plugins/dataview/main.js', 'console.log("plugin code")')
  put(root, '.obsidian/plugins/templater-obsidian/manifest.json', JSON.stringify({ id: 'templater-obsidian', name: 'Templater', version: '2.9.1' }))
  put(root, '.obsidian/workspace.json', '{"main":{}}')
  put(root, '.obsidian/workspace-mobile.json', '{"main":{}}')
  put(root, '.obsidian/snippets/tweak.css', 'body{}')
  put(root, '.trash/Deleted note.md', '# gone')
  put(root, '.git/HEAD', 'ref: refs/heads/main\n')
  put(root, '.DS_Store', 'junk')
  put(root, '.hidden-folder/Hidden note.md', 'hidden but mine')

  put(root, 'Home.md', '---\ntitle: Home\n---\n# Home\nSee [[Links/Wikilinks]] and [[Target Note]].\n')

  // Every link variant. Links/Wikilinks.md lives in Links/, so ./ and ../ mean something.
  const variants = [
    '[[Target Note]]',
    '[[Target Note|alias]]',
    '[[Target Note#Heading One]]',
    '[[Target Note#Heading One|alias]]',
    '[[Target Note#^block-id]]',
    '[[Target Note#Heading One#Sub Heading]]',
    '[[Links/Target Note]]',
    '[[./Target Note]]',
    '[[../Home]]',
    '![[Target Note]]',
    '![[Target Note#Heading One]]',
    '![[Target Note#^block-id]]',
    '![[pic.png]]',
    '![[pic.png|300]]',
    '![[pic.png|300x200]]',
    '![[doc.pdf#page=3]]',
    '![[Plan.canvas]]',
    '[[Same Name]]',
    '[[Other/Same Name]]',
    '[[Missing Note]]',
    '[[#Heading One]]',
    '[md](Target%20Note.md)',
    '[md](Target%20Note.md#Heading%20One)',
    '[ext](https://example.com)',
    '[[Čačak šuma ćevapi đak žaba]]',
    '[[😀 emoji note]]',
    '[[Two  spaces   inside]]',
    '[[Next Note]]',
    '![[next-to-note.png]]',
  ]
  put(root, 'Links/Wikilinks.md', `# Variants\n\n${variants.map((v) => `- ${v}`).join('\n')}\n\n\`\`\`js\n[[not a link in code]]\n\`\`\`\n`)
  put(root, 'Links/Target Note.md', '# Target\n\n## Heading One\ntext ^block-id\n\n### Sub Heading\nmore\n')
  put(root, 'Links/Same Name.md', 'in Links')
  put(root, 'Other/Same Name.md', 'in Other')

  put(root, 'Properties/Edge.md', [
    '---',
    'title: "Quoted: title"',
    '"quoted key": value',
    "'single': 'quoted'",
    'aliases: [One, "Two, with comma", Three]',
    'tags:',
    '  - a/b/c',
    '  - nested/tag',
    'date: 2026-12-07',
    'datetime: 2026-12-07T10:30:00',
    'checked: true',
    'number: 42',
    'multi: |',
    '  line one',
    '  line two',
    'link: "[[Target Note]]"',
    'empty:',
    '---',
    '',
    '# Body #tag/with/depth #日本語',
    '',
  ].join('\n'))
  put(root, 'Properties/CRLF and BOM.md', '\ufeff---\r\ntitle: Windows line endings\r\n---\r\n# Hello\r\n[[Target Note]]\r\n')
  put(root, 'Properties/Unclosed.md', '---\ntitle: never closed\n\n# Body\n')
  put(root, 'Properties/Callouts.md', [
    '> [!note] Title',
    '> body [[Target Note]]',
    '',
    '> [!warning]- Folded',
    '> > [!tip] Nested',
    '> > deep',
    '',
    '> [!custom-type]+ Open',
    '> text',
    '',
  ].join('\n'))

  put(root, 'Dataview/Queries.md', [
    '# Queries',
    '```dataview',
    'TABLE file.name FROM "Links"',
    '```',
    '```dataviewjs',
    'dv.paragraph("x")',
    '```',
    'Inline: `= this.file.name` and `$= 1+1`',
    'rating:: 5',
    '- [ ] task (due:: 2026-12-31)',
    'Templater: <% tp.date.now("YYYY-MM-DD") %> and <%* tR += "x" %>',
    '```dataview',
    'LIST',
    '```',
    '',
  ].join('\n'))

  // Attachments: a vault-wide folder (per app.json) and one next to its note.
  put(root, 'assets/pic.png', PNG)
  put(root, 'assets/doc.pdf', bytes(5000, 7))
  put(root, 'assets/clip.mp3', bytes(3000, 8))
  put(root, 'Attach/Next Note.md', '![[next-to-note.png]]\n')
  put(root, 'Attach/next-to-note.png', PNG)
  put(root, 'Boards/Plan.canvas', JSON.stringify({ nodes: [{ id: 'a', type: 'file', file: 'Links/Target Note.md', x: 0, y: 0, width: 100, height: 100 }], edges: [] }))
  put(root, 'Data/Books.base', 'filters:\n  and:\n    - file.hasTag("book")\nviews:\n  - type: table\n    name: Books\n')

  // Names.
  put(root, 'Unicode/Čačak šuma ćevapi đak žaba.md', '# č ć š ž đ\n')
  put(root, 'Unicode/😀 emoji note.md', '# 😀\n')
  put(root, 'Unicode/日本語のノート.md', '# 日本語\n')
  put(root, 'Spaces/Two  spaces   inside.md', 'spaces')
  put(root, 'Spaces/ leading space.md', 'x')
  // The same visible name in two Unicode forms: two files on NTFS and Linux, one on APFS.
  put(root, 'Unicode/caf\u00e9.md', 'NFC')
  put(root, 'Unicode/cafe\u0301.md', 'NFD')

  // Empty things.
  put(root, 'Empty/empty.md', '')
  put(root, 'Empty/empty.png', '')
  fs.mkdirSync(path.join(root, 'Empty', 'Nothing inside'), { recursive: true })

  if (o.bigBytes) {
    fs.mkdirSync(path.join(root, 'Big'), { recursive: true })
    const fd = fs.openSync(path.join(root, 'Big', 'big.bin'), 'w')
    const piece = bytes(1 << 20, 99)
    let left = o.bigBytes
    while (left > 0) {
      const n = Math.min(left, piece.length)
      fs.writeSync(fd, piece, 0, n)
      left -= n
    }
    fs.closeSync(fd)
  }
}

/** A deep tree whose paths are longer than 260 characters. Returns the relative path of the deepest note. */
export function makeLongPath(root: string): string {
  const segs = Array.from({ length: 12 }, (_, i) => `level-${String(i).padStart(2, '0')}-${'x'.repeat(18)}`)
  const rel = `Long/${segs.join('/')}/deep note with a long name.md`
  put(root, rel, '# deep\n[[Home]]\n')
  return rel
}

/** A junction (Windows) or symlink to a folder, and a file symlink when the system lets us. Returns what was made. */
export function makeLinks(root: string): string[] {
  const made: string[] = []
  try {
    fs.symlinkSync(path.join(root, 'Links'), path.join(root, 'Shortcut to Links'), isWin ? 'junction' : 'dir')
    made.push('Shortcut to Links')
  } catch {
    /* not allowed here */
  }
  try {
    fs.symlinkSync(path.join(root, 'Home.md'), path.join(root, 'Home link.md'), 'file')
    made.push('Home link.md')
  } catch {
    /* Windows needs developer mode for file symlinks */
  }
  return made
}

export interface TreeEntry {
  rel: string
  size: number
  mtimeMs: number
  sha1: string
}

/** Every file under root with its hash. Used to prove the source did not change. */
export function snapshot(root: string): TreeEntry[] {
  const out: TreeEntry[] = []
  const walk = (dir: string, rel: string): void => {
    for (const e of fs.readdirSync(lp(dir), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      const p = path.join(dir, e.name)
      const st = fs.lstatSync(lp(p))
      if (st.isSymbolicLink()) out.push({ rel: r + ' -> link', size: 0, mtimeMs: 0, sha1: '' })
      else if (st.isDirectory()) {
        out.push({ rel: r + '/', size: 0, mtimeMs: 0, sha1: '' })
        walk(p, r)
      } else out.push({ rel: r, size: st.size, mtimeMs: st.mtimeMs, sha1: createHash('sha1').update(fs.readFileSync(lp(p))).digest('hex') })
    }
  }
  walk(root, '')
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1))
}
