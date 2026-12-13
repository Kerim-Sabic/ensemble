import fs from 'node:fs/promises'
import path from 'node:path'
import { savePreviewCopy, previewFile } from '../../src/main/deliverable-preview'
import { readHistory, addCopy, fingerprint, pageFindings } from '../../src/renderer/src/components/versions'
import { feedbackDraft, pinAt, recentFile } from '../../src/renderer/src/components/workspace'
import type { Ctx } from './ctx'

export default async function workspace62({ work, same, check }: Ctx) {
  const root = await fs.mkdtemp(path.join(work, 'workspace-'))
  const page = 'A chapter · 開始'
  const hash = await fingerprint(page)
  check('workspace: changing the copy changes its fingerprint', hash.length === 64 && hash !== await fingerprint(page + '2'))
  const copy = { source: 'doc/index.html', path: 'site/revised.html', hash, at: 123 }
  const history = (changes = {}) => JSON.stringify({ folder: root, copies: [{ ...copy, ...changes }] })
  const read = readHistory(history({ contents: 'never cache this' }), root)
  check('workspace: only metadata survives', read.length === 1 && read[0].hash === hash && !('contents' in read[0]))
  same('workspace: history is project specific', readHistory(history(), root + '2'), [])
  same('workspace: damaged history is ignored', readHistory('{', root), [])
  for (const path of ['../other.html', 'C:/other.html', 'file.exe', 'doc/index.html', 'other.txt']) {
    same('workspace: refuses history path ' + path, readHistory(history({ path }), root), [])
  }
  same('workspace: bad hashes refused', readHistory(history({ hash: 'changed' }), root), [])
  let list = read
  for (let i = 0; i < 45; i++) list = addCopy(list, { ...copy, path: i + '.html' })
  same('workspace: 30 most recent copies kept, newest first', [list.length, list[0].path, list[29].path], [30, '44.html', '15.html'])
  same('workspace: deleted and re-saved name appears once', addCopy(list, list[1]).length, 30)
  same('workspace: one pixel rounding ignored', pageFindings([390, 1, 0, 0, 0]), [])
  same('workspace: page checks describe all four issues', pageFindings([390, 51, 1, 2, 1]), [
    'Content extends 51 px beyond this preview width (390 px).', '1 image did not load in the offline preview.',
    '2 images have no alt attribute.', '1 repeated element ID.',
  ])
  check('workspace: unmeasured is different from a clean result', [null, [], [0,0,0,0,0], [500,-1,0,0,0],
    [400,0,'text',0,0], [400,0,0,0,1e12], [400,0,0,NaN,0]].every(x => pageFindings(x) === undefined))
  const target = path.join(root, 'copy.md')
  const save = (to: string | null, text = page) => savePreviewCopy('folder/report.md', text, async () => to)
  const refused = async (op: Promise<unknown>) => op.then(() => false, () => true)
  same('workspace: cancelling does not save', await save(null), null)
  const result = await savePreviewCopy('..\\folder\\report.md', page, async (name, ext) => {
    same('workspace: file picker receives only a filename and type', [name, ext], ['report - copy.md', 'md'])
    return target
  })
  same('workspace: returns the path chosen in the picker', result, target)
  check('workspace: cannot overwrite even after confirmation', await refused(save(target, 'changed')))
  const opened = await previewFile(root, 'copy.md')
  check('workspace: first copy still opens unchanged', 'text' in opened && opened.text === page)
  for (const file of ['other.txt', 'other.exe', 'relative.md', 'stream:copy.md']) {
    check('workspace: refuses ' + file, await refused(save(file === 'relative.md' ? file : path.join(root, file))))
  }
  let prompts = 0
  for (const [name, text] of [['code.js', 'abc'], ['empty.md', '  '], ['zero.txt', 'a\0b'], ['huge.html', 'ā'.repeat(150001)]]) {
    check('workspace: rejects ' + name, await refused(savePreviewCopy(name, text, async () => { prompts++; return null })))
  }
  same('workspace: invalid text never reaches picker', prompts, 0)
  const last = JSON.stringify({ folder: root, path: 'doc/page.html', phone: true, text: 'private' })
  same('workspace: resume remembers only location and size', recentFile(last, root), { folder: root, path: 'doc/page.html', phone: true })
  check('workspace: cannot reopen from another folder', !recentFile(last, root + '2'))
  check('workspace: invalid or escaping recent path ignored', !recentFile('invalid', root) && !recentFile(last.replace('doc/', '../'), root))
  const p = pinAt(97.5, 320, 390, 640)
  same('workspace: pin measured against page', p, { x: 25, y: 50, width: 390, height: 640 })
  same('workspace: clamp edge pin', pinAt(-1, 100, 32, 45), { x: 0, y: 100, width: 32, height: 45 })
  const draft = feedbackDraft('index.html', 'Align the title.', p)
  check('workspace: pin includes viewport scroll', feedbackDraft('a.html', 'Here', { ...p, scroll: { left: 2, top: 907 } }).includes('2, 907'))
  check('workspace: feedback includes location, size and user words', draft.includes('390 × 640') && draft.includes('25%') && draft.includes('50%') && draft.endsWith('Align the title.'))
  same('workspace: document feedback quotes the filename', feedbackDraft('file\nx.md', ' Check totals. '), 'Review "file\\nx.md".\nCheck totals.')
}
