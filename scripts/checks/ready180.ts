// Native video readiness (8.0.0, t180): before a long native review, the message box says which attached clips are
// above the 512 MB per video OpenAI lists for video understanding (OpenAI Help 20001708, read 20 Dec 2026), which
// sizes could not be read, and when a full timeline batch is long. Sizes come from one local stat per attached clip:
// synthetic sparse files here, never a user file, never a network share, nothing uploaded or decoded.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BATCH_ADVICE_CLIPS, NATIVE_VIDEO_BYTES, localFilePath, readiness, readinessLines, sizeLabel } from '../../src/shared/clip-readiness'
import { clipSizes, CLIP_SIZES_MAX } from '../../src/main/clip-sizes'
import type { Ctx } from './ctx'

const MB = 1_000_000

export default async function ready180(c: Ctx): Promise<void> {
  const { check, same } = c

  // ---- what counts as a local file, and how sizes read ----
  same('only absolute paths on this computer are looked at', ['C:\\cuts\\a.mp4', '/home/ada/a.webm', '\\\\server\\share\\a.mp4', '//server/share/a.mp4', 'file:///C:/a.mp4', 'cuts/a.mp4', ''].map(localFilePath),
    [true, true, false, false, false, false, false])
  same('sizes read as in a file list', [sizeLabel(512 * MB), sizeLabel(1_400_000_000), sizeLabel(12_300_000_000), sizeLabel(900)], ['512 MB', '1.4 GB', '12 GB', '900 B'])

  // ---- per file: the published size, nothing lower, and the batch is never the limit ----
  const clips = [{ name: 'atlas-intro.mp4' }, { name: 'birch-demo.mp4' }, { name: 'harbor-3h.mp4' }]
  const r = readiness(clips, [{ size: NATIVE_VIDEO_BYTES }, { size: NATIVE_VIDEO_BYTES + 1 }, { size: 3_100_000_000 }], false)
  same('exactly 512 MB is fine; one byte over, or a 3-hour 3.1 GB file, is flagged', r.over.map((o) => o.name), ['birch-demo.mp4', 'harbor-3h.mp4'])
  same('nothing below the published size is ever flagged (no lower cap)', readiness([{ name: 'a.mp4' }], [{ size: 511 * MB }], true).over, [])
  const sixteen = Array.from({ length: 16 }, (_, i) => ({ name: `take-${i + 1}.mp4` }))
  const big = readiness(sixteen, sixteen.map(() => ({ size: 400 * MB })), true)
  check('16 clips of 400 MB (6.4 GB) are not "over": the total is advice only, and only for a full timeline pass',
    !big.over.length && big.heavy && !readiness(sixteen, sixteen.map(() => ({ size: 400 * MB })), false).heavy && big.count >= BATCH_ADVICE_CLIPS)
  const lines = readinessLines(big)
  check('the batch line is one short piece of advice, with the count and total, suggesting a narrower ask', lines.length === 1 && lines[0].tone === 'info' && /16 clips, 6\.4 GB in all/.test(lines[0].text) && /specific question|fewer clips/.test(lines[0].text))
  const overLines = readinessLines(r)
  check('over-size clips are named with their size, with what to do instead, and nothing is refused',
    overLines.length === 1 && overLines[0].tone === 'warn' && /2 clips are above the 512 MB per video that OpenAI lists/.test(overLines[0].text) &&
    /birch-demo\.mp4 \(512 MB\)/.test(overLines[0].text) && /harbor-3h\.mp4 \(3\.1 GB\)/.test(overLines[0].text) && /shorter export|cut of just the part/.test(overLines[0].text) && !/refus|blocked|cannot be sent/i.test(overLines[0].text))
  const unread = readinessLines(readiness(clips, [{ why: 'missing' }, undefined, { size: 10 * MB }], false))
  check('a size that could not be read is said plainly, never taken as fine; one not read yet says nothing', unread.length === 1 && /The size of atlas-intro\.mp4 could not be read \(no longer there\)/.test(unread[0].text) && /cannot tell whether native review can take it/.test(unread[0].text))
  same('nothing to say for small clips and a quick review', readinessLines(readiness(clips, clips.map(() => ({ size: 50 * MB })), false)), [])

  // ---- the engine's look at attached files: one stat each, local regular MP4/WebM only, no path back ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-ready180-'))
  try {
    const large = path.join(dir, 'harbor-3h.mp4')
    const small = path.join(dir, 'atlas-intro.webm')
    const folder = path.join(dir, 'folder.mp4')
    // Sparse stand-ins: the size is set, no media is written.
    fs.writeFileSync(large, '')
    fs.truncateSync(large, NATIVE_VIDEO_BYTES + 25 * MB)
    fs.writeFileSync(small, 'x'.repeat(1000))
    fs.mkdirSync(folder)
    const t0 = performance.now()
    const got = await clipSizes([large, small, folder, path.join(dir, 'gone.mp4'), '\\\\server\\share\\cut.mp4', 'relative/cut.mp4', path.join(dir, 'notes.mov'), 42])
    const ms = performance.now() - t0
    same('sizes in the order asked: large, small, a folder, a missing file, a network share, a relative path, a non-native format, junk', got,
      [{ size: NATIVE_VIDEO_BYTES + 25 * MB }, { size: 1000 }, { why: 'not a file' }, { why: 'missing' }, { why: 'not local' }, { why: 'not local' }, { why: 'not local' }, { why: 'not local' }])
    check('no path or name comes back, and it is quick', !/harbor|atlas|server|relative|\\\\|\//.test(JSON.stringify(got)) && ms < 500, `${ms.toFixed(1)} ms`)
    same('at most 64 files are looked at for one box', (await clipSizes(Array.from({ length: 100 }, () => small))).length, CLIP_SIZES_MAX)
    same('anything but a list asks nothing', [await clipSizes('C:\\x.mp4'), await clipSizes(undefined)], [[], []])
    const live = readinessLines(readiness([{ name: 'harbor-3h.mp4' }, { name: 'atlas-intro.webm' }], got.slice(0, 2), true))
    check('from real stat results, the large stand-in is flagged by name and the small one is not', live.length === 1 && /harbor-3h\.mp4 \(537 MB\) is above the 512 MB/.test(live[0].text) && !/atlas/.test(live[0].text))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
