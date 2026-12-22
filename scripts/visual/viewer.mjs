// Opens pictures in the demo and uses the viewer with a real mouse and keyboard: fit, zoom, move, step, close.
//   node scripts/visual/viewer.mjs [folder of a build] [light|dark] [folder for pictures]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { openDemo, runChecks, wait } from './demo-page.mjs'

const [app, theme, shots] = process.argv.slice(2)
const demo = await openDemo({ app, theme, shots })
const { cdp, js, shot, click, key } = demo
const pics = ['run-cover.png', 'studio-still.png', 'lead-cover.png'].map((f) => { const p = path.join(demo.dir, f); fs.copyFileSync(path.resolve('docs/media', f), p); return p })
const at = () => js(`const d = document.querySelector('[role=dialog][aria-label^="Viewing"]'); const p = d?.querySelector('img[data-picture]')?.getBoundingClientRect()
  return { open: !!d, name: d?.getAttribute('aria-label').slice(8), pic: p && [p.left, p.top, p.right, p.bottom].map(Math.round), pct: d && +/(\\d+)%/.exec(d.innerText)?.[1], w: innerWidth, h: innerHeight, inside: !!d?.contains(document.activeElement), focus: document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName }`)
const open = async (i = 0) => { await js(`document.querySelector('.composer textarea').focus(); S().openViewer(${JSON.stringify(pics)}, ${i})`); await wait(700); return at() }
const middle = (v) => [Math.round((v.pic[0] + v.pic[2]) / 2), Math.round((v.pic[1] + v.pic[3]) / 2)]

await runChecks('Viewer check', demo, [
  ['a picture opens whole, in the middle, clear of every button', async () => {
    const v = await open()
    assert(v.open && v.inside)
    assert(v.pic[0] >= 60 && v.pic[2] <= v.w - 60 && v.pic[1] >= 44 && v.pic[3] <= v.h - 80, JSON.stringify(v))
    assert(Math.abs(v.pic[0] - (v.w - v.pic[2])) <= 2)
    await shot('open')
  }],
  ['a click goes closer, a click again goes back', async () => {
    const a = await at()
    await click(...middle(a)); await wait(350)
    const b = await at()
    assert(b.open && b.pct > a.pct, `${a.pct} → ${b.pct}`)
    await click(...middle(a)); await wait(350)
    assert.equal((await at()).pct, a.pct)
  }],
  ['the wheel zooms where the pointer is, and a zoomed picture cannot be lost', async () => {
    const a = await at()
    const [x, y] = [a.pic[0] + 40, a.pic[1] + 40]
    for (let i = 0; i < 6; i++) await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: -240 })
    await wait(350)
    const b = await at()
    assert(b.pct > a.pct * 2, `${a.pct} → ${b.pct}`)
    // Dragged far to one side: its edge stays in the window.
    const [cx, cy] = [Math.round(b.w / 2), Math.round(b.h / 2)]
    for (let k = 0; k < 6; k++) {
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 })
      for (let i = 1; i <= 5; i++) await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + i * 90, y: cy + i * 50, button: 'left', buttons: 1 })
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + 450, y: cy + 250, button: 'left', clickCount: 1 })
    }
    await wait(300)
    const c = await at()
    assert(c.open, 'a drag closed it')
    assert(c.pic[0] <= 80 && c.pic[1] <= 60 && c.pic[2] >= c.w - 80, JSON.stringify(c))
    await shot('zoomed')
  }],
  ['Escape first shows it whole again, then closes', async () => {
    await key('Escape'); await wait(300)
    const a = await at()
    assert(a.open && a.pic[2] <= a.w - 60)
    await key('Escape'); await wait(400)
    const b = await at()
    assert(!b.open)
    assert.equal(b.focus, await js(`return document.querySelector('.composer textarea').getAttribute('aria-label') || 'TEXTAREA'`))
  }],
  ['arrows, End and Home step through', async () => {
    assert.match((await open()).name, /run-cover/)
    await key('ArrowRight'); await wait(400); assert.match((await at()).name, /studio-still/)
    await key('End'); await wait(400); assert.match((await at()).name, /lead-cover/)
    await key('ArrowRight'); await wait(400); assert.match((await at()).name, /run-cover/)
  }],
  ['Tab stays inside, and typing does not reach the message', async () => {
    const seen = new Set()
    for (let i = 0; i < 14; i++) { await key('Tab'); const v = await at(); assert(v.inside, 'left for ' + v.focus); seen.add(v.focus) }
    for (const name of ['Close', 'Next', 'Zoom in', 'Copy picture']) assert(seen.has(name), `no ${name}: ${[...seen].join(', ')}`)
    await key('x', 'KeyX')
    assert.equal(await js(`return document.querySelector('.composer textarea').value`), '')
  }],
  ['the round button closes, and so does a click beside the picture', async () => {
    const b = await js(`const r = document.querySelector('[data-viewer-close]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, top: r.top }`)
    assert(b.w >= 40 && b.top >= 44, JSON.stringify(b))
    await click(b.x, b.y); await wait(400)
    assert(!(await at()).open)
    const v = await open(2)
    await click(v.pic[0] - 60, Math.round(v.h / 2)); await wait(400)
    assert(!(await at()).open)
  }],
])
