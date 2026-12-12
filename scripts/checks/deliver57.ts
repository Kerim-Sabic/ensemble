import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { previewFile } from '../../src/main/deliverable-preview'
import type { Ctx } from './ctx'
import { deliverables, filterDeliverables, fullPath, groupCounts, groupOf, relativeTo, shortWhere } from '../../src/renderer/src/components/deliverables'

// The Inspector's Deliverables (src/renderer/src/components/deliverables.ts): what a chat made, grouped,
// in a meaningful order, with short locations and the way each one opens. Invented files only.
export default async function deliverChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(c.work, 'pages-'))
  const html = '<!doctype html><title>Northwind</title><button>Next</button>'
  fs.writeFileSync(path.join(dir, 'index.html'), html)
  fs.writeFileSync(path.join(dir, 'brief.md'), '# Launch')
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'Orders')
  fs.writeFileSync(path.join(dir, 'binary.md'), 'a\0b')
  fs.writeFileSync(path.join(dir, 'large.html'), 'x'.repeat(300001))
  fs.writeFileSync(path.join(dir, 'notes.js'), 'const count = 1')
  fs.mkdirSync(path.join(dir, 'nested'))
  // The runner's same() compares JSON strings. FilePreview has no field-order contract.
  for (const [label, file, format, text] of [
    ['complete page', 'index.html', 'html', html],
    ['markdown', 'brief.md', 'markdown', '# Launch'],
    ['text', 'notes.txt', 'text', 'Orders'],
  ]) {
    const actual = await previewFile(dir, file)
    check('preview: ' + label, isDeepStrictEqual(actual, { format, text }), JSON.stringify(actual))
  }
  for (const blocked of ['binary.md', 'large.html', 'notes.js', 'missing.md', 'nested/../brief.md', 'notes.txt:stream.md', path.join(dir, 'index.html')]) {
    check('preview: reject ' + path.basename(blocked), 'error' in await previewFile(dir, blocked))
  }
  check('preview: cannot walk to a parent', 'error' in await previewFile(path.join(dir, 'nested'), '../brief.md'))

  same(
    'deliverables: each file goes in the group people think of it in',
    ['site/index.html', 'docs/Launch plan.md', 'data/routes.csv', 'public/hero.png', 'src/pages/Pricing.tsx', 'package.json', 'vite.config.ts', '.github/workflows/ci.yml', 'notes/brief.pdf', 'media/intro.mp4', 'logo.svg', 'Makefile', 'report.sql', 'odd.bin'].map(groupOf),
    ['pages', 'docs', 'data', 'media', 'code', 'config', 'config', 'config', 'docs', 'media', 'media', 'config', 'data', 'config'],
  )

  same('deliverables: a short location stays whole', shortWhere('src/pages'), 'src/pages')
  same('deliverables: a deep location keeps its first and last two folders', shortWhere('apps/northwind/web/src/pages/checkout/steps'), 'apps/…/checkout/steps')
  check('deliverables: a location is never longer than the panel allows', shortWhere('a'.repeat(120)).length <= 40 && shortWhere(`x/${'long-folder-name-'.repeat(6)}/y/${'deeper-'.repeat(9)}`).length <= 40)
  same('deliverables: inside the chat folder a path is relative, elsewhere it stays', [relativeTo('C:\\Work\\Northwind', 'C:\\Work\\Northwind\\site\\index.html'), relativeTo('C:/Work/Northwind/', 'c:/work/northwind/a.md'), relativeTo('C:/Work/Northwind', 'D:/Other/b.md')], ['site/index.html', 'a.md', 'D:/Other/b.md'])
  same('deliverables: git paths become full paths with the folder\'s own separator', [fullPath('C:\\Work\\Northwind', 'site/index.html'), fullPath('/home/ada/northwind/', 'docs/a.md'), fullPath('C:\\Work', 'D:\\x.md')], ['C:\\Work\\Northwind\\site\\index.html', '/home/ada/northwind/docs/a.md', 'D:\\x.md'])

  // With git: its list is the truth, the agents' writes add when.
  const base = 'C:\\Work\\Northwind'
  const git = deliverables({
    base,
    changed: [
      { path: 'src/pages/Pricing.tsx', status: 'modified', added: 40, removed: 3 },
      { path: 'site/pricing.html', status: 'added' },
      { path: 'site/index.html', status: 'modified', added: 2, removed: 1 },
      { path: 'public/hero.png', status: 'added' },
      { path: 'docs/old-notes.md', status: 'deleted' },
      { path: 'docs/README.md', status: 'modified' },
      { path: 'docs/Launch plan.md', status: 'added' },
      { path: 'package.json', status: 'modified' },
    ],
    touched: [
      { path: 'C:\\Work\\Northwind\\site\\pricing.html', ts: 300 },
      { path: 'C:\\Work\\Northwind\\docs\\Launch plan.md', ts: 500 },
      { path: 'C:\\Work\\Northwind\\src\\pages\\Pricing.tsx', ts: 400 },
    ],
  })
  same('deliverables: groups come in order, the front door first, then the newest, deleted last', git.map((d) => d.path), ['site/index.html', 'site/pricing.html', 'docs/README.md', 'docs/Launch plan.md', 'docs/old-notes.md', 'public/hero.png', 'src/pages/Pricing.tsx', 'package.json'])
  same('deliverables: each opens the best way there is', Object.fromEntries(git.map((d) => [d.name, d.open])), { 'index.html': 'preview', 'pricing.html': 'preview', 'README.md': 'preview', 'Launch plan.md': 'preview', 'old-notes.md': 'diff', 'hero.png': 'viewer', 'Pricing.tsx': 'diff', 'package.json': 'diff' })
  check('deliverables: git keeps its status and line counts, and the full path', git[6].status === 'modified' && git[6].added === 40 && git[6].removed === 3 && git[6].full === 'C:\\Work\\Northwind\\src\\pages\\Pricing.tsx' && git[6].ts === 400)
  check('deliverables: a deleted front door is not one', !git.find((d) => d.name === 'old-notes.md')?.lead && !!git.find((d) => d.name === 'README.md')?.lead)

  // Without git: what the agents wrote, newest first, each once, opened in its app or the viewer.
  const plain = deliverables({
    base: '/home/ada/harbor',
    touched: [
      { path: '/home/ada/harbor/dashboard.html', ts: 10 },
      { path: '/home/ada/harbor/data/sales.csv', ts: 20 },
      { path: '/home/ada/harbor/data/sales.csv', ts: 30 },
      { path: '/home/ada/harbor/clips/teaser.mp4', ts: 25 },
      { path: '/tmp/scratch/out.json', ts: 5 },
    ],
  })
  same('deliverables: without git, each file once, grouped', plain.map((d) => d.path), ['dashboard.html', 'data/sales.csv', '/tmp/scratch/out.json', 'clips/teaser.mp4'])
  same('deliverables: without git nothing opens as a diff', plain.map((d) => d.open), ['preview', 'system', 'system', 'viewer'])
  check('deliverables: a dashboard page is a front door', plain[0].lead && plain[0].group === 'pages')

  same('deliverables: the filter keeps a group and words in the name or location', filterDeliverables(git, 'docs', 'plan').map((d) => d.name), ['Launch plan.md'])
  same('deliverables: words match the location too', filterDeliverables(git, 'all', 'site').map((d) => d.name), ['index.html', 'pricing.html'])
  same('deliverables: counts leave out empty groups', groupCounts(git).map((g) => `${g.id}:${g.count}`), ['pages:2', 'docs:3', 'media:1', 'code:1', 'config:1'])
  same('deliverables: nothing made, nothing listed', deliverables({ base, changed: [], touched: [] }), [])
}
