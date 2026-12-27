// What the app says of a document it read through and of a page whose buttons it pressed: the chip over what is on show,
// its list, and the card. The demo team, with made-up things on show.
//   node scripts/visual/papers10.mjs           after a build
//   SHOTS=<folder> THEME=dark node scripts/visual/papers10.mjs
import { openDemo, runChecks, wait } from './demo-page.mjs'

const theme = process.env.THEME || 'light'
const demo = await openDemo({ theme, shots: process.env.SHOTS || '', seconds: 200 })
const { js, cdp, shot } = demo
const must = (ok, what) => { if (!ok) throw Error(what) }
await js(`const chatId = S().chatId, at = Date.now()
  const one = (id, kind, title, path, found, n, more = {}) => ({ id, chatId, kind, title, path, full: 'C:/made-up/' + path, by: 'Ada', at: at - n * 60000, from: 'shown', version: 1, versions: [{ v: 1, at: at - n * 60000, by: 'Ada', drawn: at, looked: at - 20000, found, ...more }], ...(kind === 'page' ? { html: '<h1>Bakery</h1><button>Order</button>' } : {}) })
  window.__resultFake = { shown: [
    one('deck', 'document', 'Plan for the second shop', 'plan.pptx', [
      { kind: 'paper', of: 'placeholder', spots: [{ text: '[Your Company Name]', at: 'slide 1' }, { text: 'Click to add text', at: 'slide 4' }] },
      { kind: 'paper', of: 'outside', spots: [{ text: 'Rent and tools', at: 'slide 2' }] },
      { kind: 'paper', of: 'tiny', spots: [{ text: 'All sums without tax', at: 'slide 2' }, { text: 'As of March', at: 'slide 3' }], rest: 2 }], 1),
    one('fine', 'document', 'Letter to the landlord', 'letter.docx', [], 2),
    one('page', 'page', 'Bakery', 'bakery.html', [{ kind: 'dead', spots: [{ text: 'Order now', selector: '#order' }, { text: 'Opening hours' }] }, { kind: 'nowhere', spots: [{ text: 'Prices', to: 'prices.html' }] }], 3, { pressed: at - 20000 })] }
  S().setView('result'); await sl(1500)`)
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await wait(600)
const pick = (title) => js(`document.querySelector('[data-rv-title]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); await sl(300); [...document.querySelectorAll('[data-rv-list] [role=menuitem]')].find((x) => x.textContent.includes(${JSON.stringify(title)})).click(); await sl(900)`)
const list = () => js(`document.querySelector('[data-rv-look]').click(); await sl(400); return document.querySelector('[data-rv-look-list]').innerText`)
const shut = () => js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sl(300)`)

await runChecks('Documents and presses', demo, [
  ['a document with faults says what and where', async () => {
    await pick('Plan for the second shop')
    const t = await list()
    must(/Read through by the app/.test(t) && /Left over, never filled in/.test(t) && /Slide 1 and slide 4/.test(t) && !/phone/i.test(t), t)
    await shot(`document-${theme}`)
    await shut()
  }],
  ['one that is well says it only in the menu', async () => {
    await pick('Letter to the landlord')
    must(await js(`return !document.querySelector('[data-rv-look]')`), 'no chip')
    const t = await js(`document.querySelector('[data-rv-more]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); await sl(300); return document.querySelector('[role=menu]').innerText`)
    must(/Read through, nothing amiss/.test(t), t)
    await shot(`fine-${theme}`)
    await shut()
  }],
  ['a page whose buttons do nothing', async () => {
    await pick('Bakery')
    const t = await list()
    must(/its buttons tried/.test(t) && /Nothing happens when pressed/.test(t) && /“Order now” and “Opening hours”/.test(t), t)
    await shot(`page-${theme}`)
  }],
])
