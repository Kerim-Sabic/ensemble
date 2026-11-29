import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { isLocalHref, linkAction, localTarget } from '../../src/shared/links'
import { openLocal, resolveLocal, type LocalHost } from '../../src/main/links'

// Links in replies that point at something on this computer. Kerim, 2026-11-29: "it sometimes
// gives me a hyperlink when it finished, like open the gallery or download the zip or copy the
// captions, but when I click it it doesn't work." Only web addresses were followed; every shape
// below is one agents really wrote (read from the installed app's chats).
export default async function links(c: Ctx): Promise<void> {
  const { check, same } = c

  // ── reading the link ──
  same('a drive path with forward slashes', localTarget('C:/Users/kerim/research/names.md'), { path: 'C:/Users/kerim/research/names.md' })
  same('a drive path with backslashes', localTarget('C:\\Users\\kerim\\studio\\HOOKS.md'), { path: 'C:\\Users\\kerim\\studio\\HOOKS.md' })
  same('a leading slash and a line number', localTarget('/C:/Users/kerim/ensemble/src/main/watches.ts:530'), { path: 'C:/Users/kerim/ensemble/src/main/watches.ts', line: 530 })
  same('a line and a column', localTarget('D:/Stillwild/Source/Sky.cpp:12:4'), { path: 'D:/Stillwild/Source/Sky.cpp', line: 12 })
  same('a #L line', localTarget('C:/x/app.ts#L40'), { path: 'C:/x/app.ts', line: 40 })
  same('a space written as %20', localTarget('C:\\Helix\\Projects\\Overhead%20Studio%20studio3d.md'), { path: 'C:\\Helix\\Projects\\Overhead Studio studio3d.md' })
  same('a file URL', localTarget('file:///C:/Users/kerim/out/gallery/index.html'), { path: 'C:/Users/kerim/out/gallery/index.html' })
  same('a file URL with a space', localTarget('file:///C:/Users/kerim/My%20Shots/a.png'), { path: 'C:/Users/kerim/My Shots/a.png' })
  same('a path relative to the chat folder', localTarget('out/captions.txt', 'C:\\Users\\kerim\\site'), { path: 'C:\\Users\\kerim\\site\\out\\captions.txt' })
  same('./ relative', localTarget('./gallery/index.html', '/home/k/site'), { path: '/home/k/site/gallery/index.html' })
  same('a home path', localTarget('~/Downloads/shots.zip'), { path: '~/Downloads/shots.zip' })
  same('a network path', localTarget('\\\\nas\\share\\a.pdf'), { path: '\\\\nas\\share\\a.pdf' })
  same('not files: a web page, mail, an anchor, nothing, a relative path with no chat folder', [localTarget('https://example.com/a.png'), localTarget('mailto:a@b.c'), localTarget('#top'), localTarget(''), localTarget('out/a.txt', null)], [null, null, null, null, null])
  same('kept through the renderer: drive paths, /C:, file URLs, network and home paths; not web or mail', ['C:/a', 'C:\\a', '/C:/a', 'file:///C:/a', '\\\\nas\\a', '~/a', 'https://a', 'mailto:a', 'out/a.txt'].map(isLocalHref), [true, true, true, true, true, true, false, false, false])

  // ── what a click does ──
  same('pictures and videos open in the viewer', [linkAction('C:/a/hero.PNG'), linkAction('C:/a/cut.mp4')], ['view', 'view'])
  same('"Copy the captions" copies a text file; "Open the captions" opens it', [linkAction('C:/a/captions.srt', 'Copy the captions'), linkAction('C:/a/captions.srt', 'Open the captions')], ['copy', 'open'])
  same('a zip, an installer or a script is shown in its folder, never run', ['C:/a/shots.zip', 'C:/a/setup.exe', 'C:/a/run.bat', 'C:/a/x.ps1', 'C:/a/tool.js', 'C:/a/a.lnk'].map((p) => linkAction(p, 'Download the zip')), ['show', 'show', 'show', 'show', 'show', 'show'])
  same('a gallery page, a document, a folder open', [linkAction('C:/a/gallery/index.html', 'Open the gallery'), linkAction('C:/a/report.pdf'), linkAction('C:/a/out')], ['open', 'open', 'open'])

  // ── opening, with a stand-in for the system ──
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-links-'))
  try {
    const put = (name: string, text = 'x'): string => {
      const p = path.join(dir, name)
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, text)
      return p
    }
    const captions = put('captions.srt', '1\n00:00:01,000 --> 00:00:02,000\nHello\n')
    const zip = put('shots.zip')
    const exe = put('setup.exe')
    const page = put('gallery/index.html', '<h1>Gallery</h1>')
    const odd = put('notes.weird')
    const done: string[] = []
    const host = (fail = ''): LocalHost => ({
      openPath: async (p) => (done.push(`open ${path.basename(p)}`), p.endsWith(fail) && fail ? 'No app is set to open it' : ''),
      showItemInFolder: (p) => void done.push(`show ${path.basename(p)}`),
      writeText: (t) => void done.push(`copy ${t.length}`),
    })
    same('copy puts the words of the captions on the clipboard', [await openLocal(captions, 'copy', host()), done.pop()], ['copied', `copy ${fs.readFileSync(captions, 'utf8').length}`])
    same('the zip is shown in its folder', [await openLocal(zip, 'open', host()), done.pop()], ['shown', 'show shots.zip'])
    same('an installer is shown, not run, even when asked to open', [await openLocal(exe, 'open', host()), done.pop()], ['shown', 'show setup.exe'])
    same('the gallery page opens with its usual app', [await openLocal(page, 'open', host()), done.pop()], ['opened', 'open index.html'])
    same('a folder opens', [await openLocal(path.dirname(page), 'open', host()), done.pop()], ['opened', 'open gallery'])
    same('a file no app opens is shown in its folder instead of doing nothing', [await openLocal(odd, 'open', host('.weird')), done.slice(-2)], ['shown', ['open notes.weird', 'show notes.weird']])
    same('a line number on the end still finds the file', resolveLocal(`${page}:12`), page)
    let missing = ''
    await openLocal(path.join(dir, 'gone.txt'), 'open', host()).catch((e: Error) => (missing = e.message))
    check('a link to a file that is not there says so, instead of doing nothing', /not there any more/.test(missing), missing)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
