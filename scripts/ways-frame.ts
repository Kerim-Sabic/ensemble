// The look the app takes at versions before the person sees them (src/main/preview/look.ts), in a real hidden window.
//   node_modules/.bin/rolldown scripts/ways-frame.ts --platform node --format cjs --file out/test/ways-frame.cjs --external electron --external zod
//   node_modules/.bin/electron out/test/ways-frame.cjs [--dir=<folder of pages> --out=<folder for pictures>]
import { app, protocol } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { drawLook } from '../src/main/preview/look'
import { SITE_PRIVILEGES } from '../src/main/preview'
import { DEMO_WAYS, LAPS } from '../src/main/providers/demo-ways'
import { findingWords } from '../src/shared/look'
import { readPages } from '../src/shared/ways'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-ways-frame-'))
app.setPath('userData', path.join(base, 'profile'))
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
protocol.registerSchemesAsPrivileged([SITE_PRIVILEGES])
let bad = 0
const check = (name: string, ok: unknown, detail = ''): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`) }
const arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const doc = (css: string, body: string): string => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:20px sans-serif}${css}</style>${body}`

async function main(): Promise<void> {
  const look = async (name: string, html: string) => {
    const dir = path.join(base, name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'p.html'), html)
    return drawLook('page', path.join(dir, 'p.html'), dir, true)
  }
  const dir = arg('dir')
  if (dir) {
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
      const t = Date.now()
      const l = await look(f.replace('.html', ''), fs.readFileSync(path.join(dir, f), 'utf8')).catch((e: Error) => e.message)
      console.log(f, typeof l === 'string' ? l : `${Date.now() - t} ms, ${l?.jpg?.length} bytes: ${l?.found?.map(findingWords).join('; ') ?? 'not sure'}`)
      if (arg('out') && l && typeof l !== 'string' && l.jpg) fs.writeFileSync(path.join(arg('out')!, f.replace('.html', '.jpg')), l.jpg)
    }
    return
  }
  const kinds = async (name: string, html: string): Promise<string> => (await look(name, html))?.found?.map((f) => `${f.kind}${f.at ? `@${f.at}` : ''}`).join() ?? 'not sure'
  const cases: [string, string, string][] = [
    ['text on text is found', doc('p{margin:0}.b{margin-top:-20px}', '<p>Saturday, 17 July</p><p class="b">Harbour Lane 8</p>'), 'overlap'],
    ['only on a phone', doc('.r{display:flex;justify-content:space-between;height:30px;position:relative}.r b{position:absolute;right:0}@media(min-width:900px){.r b{right:auto;left:500px}}', '<div class="r"><span>Every Saturday from nine</span><b>Harbour Lane 8, courtyard</b></div>'), 'overlap@phone'],
    ['a tight line height is none', doc('h1{font-size:90px;line-height:.82;max-width:500px}', '<h1>Large words on tight lines</h1><p>and more</p>'), ''],
    ['a card with its own ground over text is none', doc('.c{background:#fff;margin-top:-30px;position:relative}', '<p>Under the card</p><div class="c">On the card</div>'), ''],
    ['a faint word behind is none', doc('.f{position:absolute;opacity:.1;font-size:120px;top:0}', '<div class="f">Tern</div><p>Text in front of it</p>'), ''],
    ['a hidden label is none', doc('.h{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}', '<p><span class="h">Price per person</span>Nine euros</p>'), ''],
    ['too wide for a desk', doc('.w{width:1500px;background:#ccc}', '<div class="w">A wide strip</div>'), 'wide@desk,wide'],
    ['letters above others in one heading is none', doc('h1{font-size:60px;line-height:.9;margin:0}h2{font-size:30px;line-height:1;margin:0}', '<h1>Big</h1><h2>and smaller right under it</h2>'), ''],
    ['nothing to see', doc('', ''), 'blank'],
  ]
  for (const [name, html, want] of cases) {
    const got = await kinds(String(cases.findIndex((c) => c[0] === name)), html).catch((e: Error) => e.message)
    check(name, got.split(',').filter((k, i, a) => a.indexOf(k) === i).join() === want, got)
  }
  const pages = readPages(DEMO_WAYS.pages)
  for (const [n, html] of pages) {
    const l = await look(`demo${n}`, html)
    check(`demo version ${n}`, n === 2 ? l?.found?.some((f) => f.kind === 'overlap') : l?.found?.length === 0, l?.found?.map(findingWords).join('; '))
  }
  const right = await look('demo2b', pages.get(2)!.replace(LAPS, ''))
  check('demo version 2, repaired', right?.found?.length === 0, right?.found?.map(findingWords).join('; '))
  check('the picture shows more than the first screen, and is small enough for a phone', right?.jpg && right.jpg.length < 240 * 1024 && right.jpg.readUInt16BE(right.jpg.indexOf(Buffer.from([0xff, 0xc0])) + 5) >= 600, `${right?.jpg?.length} bytes`)
}
void app.whenReady().then(main).catch((e) => { bad++; console.error(e) }).finally(() => { try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* the profile is still open: the system clears it */ } app.exit(bad ? 1 : 0) })
