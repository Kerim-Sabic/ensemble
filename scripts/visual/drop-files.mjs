// Drops real files on the demo's window the way Explorer or Finder does, and checks that they reach the message box
// from every page. Always the demo: no account, no model, data in a folder of its own.
//   node scripts/visual/drop-files.mjs [folder of a build] [light|dark] [folder for pictures]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { openDemo, runChecks, wait } from './demo-page.mjs'

const [app, theme, shots] = process.argv.slice(2)
const demo = await openDemo({ app, theme, shots })
const { cdp, next, js, shot } = demo
const files = path.join(demo.dir, 'files')
fs.mkdirSync(path.join(files, 'Brand kit'), { recursive: true })
const file = (name) => { const p = path.join(files, name); fs.writeFileSync(p, 'x'); return p }
const brief = file('Launch brief.pdf')
const odd = file('Preisliste & “Größen” 100% #2 (final).csv')
const pic = path.join(files, 'cover.png')
fs.copyFileSync(path.resolve('docs/media/run-cover.png'), pic)
const folder = path.join(files, 'Brand kit')

const drag = (type, x, y, list, items = []) => cdp('Input.dispatchDragEvent', { type, x, y, data: { items, files: list, dragOperationsMask: 1 } })
/** Over the window in two places, then let go. */
const dropAt = async (x, y, list, name) => {
  await drag('dragEnter', x, y, list); await drag('dragOver', x, y, list); await wait(120)
  const seen = await js(`return document.querySelector('[data-drop-files]')?.innerText.replace(/\\s+/g, ' ') || ''`)
  if (name) { await wait(250); await drag('dragOver', x, y, list); await shot(name) }
  await drag('drop', x, y, list); await wait(500)
  return seen
}
const attached = () => js(`return [...document.querySelectorAll('.composer [data-attachment]')].map((e) => e.dataset.attachment)`)
const clear = () => js(`for (let i = 0; i < 12; i++) { const b = document.querySelector('.composer [data-attachment] button[aria-label^=Remove]'); if (!b) break; b.click(); await new Promise((r) => setTimeout(r, 60)) }`)
const { w, h, url } = await js('return { w: innerWidth, h: innerHeight, url: location.href }')
const mid = [Math.round(w * 0.6), Math.round(h * 0.35)]

await runChecks('Drop check', demo, [
  ['on the middle of a chat: a picture, a file and a folder', async () => {
    const seen = await dropAt(...mid, [pic, brief, folder], 'drop-chat')
    assert.match(seen, /3 files/)
    assert.match(seen, /Northwind launch/)
    assert.deepEqual(await attached(), [pic, brief, folder])
    assert.equal(await js(`return document.querySelectorAll('.composer [data-attachment] .lucide-folder').length`), 1)
    await shot('dropped')
  }],
  ['the same file again is not added twice; an unusual name arrives whole', async () => {
    await dropAt(...mid, [brief, odd])
    assert.deepEqual(await attached(), [pic, brief, folder, odd])
    await clear()
    assert.deepEqual(await attached(), [])
  }],
  ['on the message box itself and on the sidebar', async () => {
    const box = await js(`const r = document.querySelector('.composer').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`)
    await dropAt(...box, [brief])
    await dropAt(90, Math.round(h / 2), [odd])
    assert.deepEqual(await attached(), [brief, odd])
    await clear()
  }],
  ...['now', 'memory', 'team'].map((view) => [`on another page (${view}): goes to the chat with the file`, async () => {
    await js(`S().setView('${view}'); await sl(700)`)
    assert.match(await dropAt(...mid, [brief], 'drop-' + view), /Drop to attach/)
    await wait(700)
    assert.equal(await js('return S().view'), 'chat')
    assert.deepEqual(await attached(), [brief])
    await clear()
  }]),
  ['a drag that goes away again leaves nothing behind', async () => {
    await drag('dragEnter', ...mid, [brief]); await drag('dragOver', ...mid, [brief]); await wait(100)
    assert(await js(`return !!document.querySelector('[data-drop-files]')`))
    await drag('dragCancel', ...mid, [brief]); await wait(600)
    assert(await js(`return !document.querySelector('[data-drop-files]')`))
    assert.deepEqual(await attached(), [])
  }],
  ['behind a dialog and a picture nothing is taken, and the window stays', async () => {
    await js(`S().openViewer([${JSON.stringify(pic)}], 0); await sl(500)`)
    assert.equal(await dropAt(...mid, [brief]), '')
    await js(`S().closeViewer(); await sl(300); S().setModal({ kind: 'settings' }); await sl(600)`)
    assert.equal(await dropAt(...mid, [brief]), '')
    await js(`S().setModal(null); await sl(400)`)
    assert.deepEqual(await attached(), [])
    assert.equal(await js('return location.href'), url)
  }],
  ['a picture of the chat can be dragged into the message, as the file it is', async () => {
    await js(`const i = document.createElement('img'); i.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="120" height="90" fill="teal"/></svg>'); i.dataset.viewPath = ${JSON.stringify(pic)}; i.id = 'probe'; i.style.cssText = 'position:fixed;left:500px;top:200px;width:120px;height:90px;z-index:40'; document.body.append(i); await sl(200)`)
    await cdp('Input.setInterceptDrags', { enabled: true })
    const picked = next('Input.dragIntercepted')
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 550, y: 240, button: 'left', clickCount: 1 })
    for (const x of [556, 566, 580]) await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 246, button: 'left', buttons: 1 })
    const { data } = await picked
    await cdp('Input.setInterceptDrags', { enabled: false })
    for (const type of ['dragEnter', 'dragOver']) await cdp('Input.dispatchDragEvent', { type, x: mid[0], y: mid[1], data })
    await wait(120)
    assert(await js(`return !!document.querySelector('[data-drop-files]')`))
    await cdp('Input.dispatchDragEvent', { type: 'drop', x: mid[0], y: mid[1], data })
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mid[0], y: mid[1], button: 'left', clickCount: 1 })
    await wait(400)
    assert.deepEqual(await attached(), [pic])
    await js(`document.querySelector('#probe').remove()`)
    await clear()
  }],
  ['dragged text still lands in the message as text', async () => {
    const box = await js(`const r = document.querySelector('.composer textarea').getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + 14)]`)
    const words = [{ mimeType: 'text/plain', data: 'Harbor Audio' }]
    await drag('dragEnter', ...box, [], words); await drag('dragOver', ...box, [], words); await wait(100)
    assert(await js(`return !document.querySelector('[data-drop-files]')`))
    await drag('drop', ...box, [], words); await wait(300)
    assert.match(await js(`return document.querySelector('.composer textarea').value`), /Harbor Audio/)
  }],
])
