import fs from 'node:fs/promises'
import path from 'node:path'
import { savePreviewCopy, previewFile } from '../../src/main/deliverable-preview'
import { readHistory, addCopy, fingerprint, pageFindings, CHECK_SIZES, checkSizes, sizeFix, sizeLine, sizeReading, sizeVerdict, type Reading } from '../../src/renderer/src/components/versions'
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
  // Check sizes: a phone-only overflow measured beside the preview's scrollbar, with wider sizes as the control.
  const at = (i: number, reading: Reading | null | undefined) => ({ ...CHECK_SIZES[i], reading: reading ?? null })
  const phone = sizeReading(390, [380, 240, 1, 0, 0])
  same('sizes: an overflow is read in the room beside the scrollbar', phone, { room: 380, over: 240, images: 1, alt: 0, ids: 0 })
  const narrow = [at(0, phone), at(1, sizeReading(768, [758, 0, 1, 0, 0])), at(2, sizeReading(1280, [1270, 1, 1, 0, 0]))]
  same('sizes: only the narrow size is too wide and one pixel is rounding', narrow.map(r => sizeLine(r.reading)), ['240 px too wide', 'Fits', 'Fits'])
  same('sizes: the verdict counts sizes, not issues', sizeVerdict(narrow), { tone: 'warn', text: 'Too wide at 1 of 3 sizes.' })
  check('sizes: numbers for another width are not this viewport', [[768, 0, 0, 0, 0], [0, 0, 0, 0, 0], [349, 0, 0, 0, 0], [392, 0, 0, 0, 0]]
    .every(raw => sizeReading(390, raw) === undefined) && sizeReading(390, [350, 0, 0, 0, 0])?.room === 350)
  check('sizes: only five bounded whole numbers are a measurement', [null, 'x', [], { 0: 390, length: 5 }, [390, 0, 0, 0], [390, 0, 0, 0, 0, 0],
    [390, '240', 0, 0, 0], [390, '<img src=x onerror=alert(1)>', 0, 0, 0], [390, -1, 0, 0, 0], [390, 0.5, 0, 0, 0], [390, 0, 0, 0, 1e7], [390, 0, NaN, 0, 0]]
    .every(raw => sizeReading(390, raw) === undefined))
  same('sizes: three true viewports', checkSizes().map(s => s.width + ' × ' + s.height), ['390 × 844', '768 × 1024', '1280 × 800'])
  same('sizes: the current preview is measured too', checkSizes({ width: 902, height: 450 })[3], { name: 'Current preview', width: 902, height: 450 })
  check('sizes: a preview at a checked width, or of no usable size, adds nothing', [{ width: 390, height: 500 }, { width: 0, height: 0 }, { width: 120, height: 600 },
    { width: 900.5, height: 600 }, { width: 900, height: NaN }, { width: 9000, height: 600 }].every(shown => checkSizes(shown).length === 3))
  const fix = sizeFix('site/index.html', [...narrow, { name: 'Current preview', width: 902, height: 450, reading: sizeReading(902, [892, 0, 1, 0, 0]) ?? null }]) || ''
  same('sizes: the request gives each measured size, the limits and what to verify', fix.split('\n'), [
    'Fix the sideways overflow in "site/index.html". Ensemble loaded the page in its offline preview at each viewport size below and measured how far content runs past the viewport. This is a layout measurement, not a device or browser test.',
    '- Phone, 390 × 844 px: content is 620 px wide where 380 px fit (a scrollbar takes 10 px), so it overflows sideways by 240 px.',
    '- Tablet, 768 × 1024 px: no sideways overflow.',
    '- Desktop, 1280 × 800 px: no sideways overflow.',
    '- Current preview, 902 × 450 px: no sideways overflow.',
    '1 image did not load in the offline preview, which only loads embedded images. Linked or web images may be fine in a browser, so check before changing them. A placeholder stood in for each (640 × 400 px unless the page sets a size), so the overflow can differ once they load.',
    'Keep the layout as it is at every size that already fits. When you are done, load the page again at 390, 768 and 1280 px wide, measure the sideways overflow at each and tell me the numbers.',
  ])
  const fits = narrow.map((r, i) => at(i, r.reading && { ...r.reading, over: 0 }))
  same('sizes: a page that fits has a verdict', sizeVerdict(fits), { tone: 'ok', text: 'Fits at all 3 sizes.' })
  check('sizes: an image that did not load offline is not by itself something to fix', fits.every(r => r.reading?.images === 1) && sizeFix('a.html', fits) === undefined)
  const silent = [at(0, null), at(1, null), at(2, null)]
  same('sizes: a page that gave no numbers is not called fine', [sizeVerdict(silent), sizeFix('a.html', silent), sizeLine(null)],
    [{ tone: 'none', text: 'This page could not be measured.' }, undefined, 'Could not be measured'])
  same('sizes: a size without numbers is counted apart', [sizeVerdict([narrow[0], narrow[1], at(2, null)]).text, sizeVerdict([at(0, null), narrow[1], narrow[2]])],
    ['Too wide at 1 of 3 sizes. 1 not measured.', { tone: 'none', text: 'No overflow at the 2 of 3 sizes measured.' }])
  const moving = [at(0, { room: 390, over: 510, images: 0, alt: 2, ids: 1, moving: true }), at(1, { room: 768, over: 0, images: 0, alt: 1, ids: 1, moving: true }), at(2, null)]
  same('sizes: a layout that kept changing is reported as such', moving.map(r => sizeLine(r.reading)),
    ['Kept changing · up to 510 px too wide', 'Kept changing · no overflow seen', 'Could not be measured'])
  same('sizes: a layout that kept changing is never called a fit', [sizeVerdict(moving).text, sizeVerdict([moving[1], narrow[1], at(2, null)])],
    ['Too wide at 1 of 3 sizes. 1 not measured.', { tone: 'none', text: 'No overflow seen, but the layout kept changing at 1 of 3 sizes. 1 not measured.' }])
  const unsure = sizeFix('C:\\site\\a "b"\n.html', [...moving, { name: 'Current preview', width: 1100, height: 600, reading: { room: 1100, over: 40, images: 0, alt: 2, ids: 1 } }]) || ''
  check('sizes: the request keeps unsure and unmeasured sizes apart', unsure.includes('- Phone, 390 × 844 px: the layout kept changing while it was measured, with up to 510 px of sideways overflow.') &&
    unsure.includes('- Tablet, 768 × 1024 px: the layout kept changing while it was measured, with no sideways overflow seen.') &&
    unsure.includes('- Desktop, 1280 × 800 px: could not be measured.') &&
    unsure.includes('- Current preview, 1100 × 600 px: content is 1140 px wide where 1100 px fit, so it overflows sideways by 40 px.'), unsure)
  check('sizes: counts that differ between sizes are an upper bound', unsure.includes('Also counted: up to 2 images with no alt attribute, 1 repeated element ID.') && !unsure.includes('did not load'), unsure)
  check('sizes: an overflowing preview width is verified again', unsure.endsWith('load the page again at 390, 768, 1280 and 1100 px wide, measure the sideways overflow at each and tell me the numbers.'), unsure)
  check('sizes: the file name is quoted and cannot add lines', unsure.startsWith('Fix the sideways overflow in "C:\\\\site\\\\a \\"b\\"\\n.html". ') && unsure.split('\n').length === 7, unsure)
  check('sizes: a lone preview width is still named for the second look', sizeFix('a.html', [{ name: 'Current preview', width: 902, height: 450, reading: { room: 892, over: 0, images: 0, alt: 1, ids: 0 } }])
    ?.endsWith('load the page again at 902 px wide, measure the sideways overflow at each and tell me the numbers.'))
  const counted = sizeFix('a.html', [at(0, { room: 390, over: 0, images: 0, alt: 0, ids: 2 })]) || ''
  check('sizes: other counts alone are worth a request that does not claim an overflow', counted.startsWith('Fix what the size check counted in "a.html". ') &&
    counted.includes('- Phone, 390 × 844 px: no sideways overflow.') && counted.includes('Also counted: 2 repeated element IDs.'), counted)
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
