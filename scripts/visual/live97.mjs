// Live answers in the demo, used the way a person would: real clicks and keys, then what stands on the page and in
// the message box is held against what should. No account and no model: the replies are invented (live97-replies.mjs).
//   node scripts/visual/live97.mjs [part,part] [--app=folder of a build] [--theme=dark] [--shots=folder] [--lanes=3]
//   --guide=docs/screenshots also takes the pictures of the guide: the answer alone, without the window around it.
// Without a part it runs them all, a few windows at a time, in about a minute. Exits with 1 when anything is off.
import fs from 'node:fs'
import path from 'node:path'
import { openDemo, wait } from './demo-page.mjs'
import { ASKED, REPLIES, table } from './live97-replies.mjs'

const arg = (k, or) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? or
const theme = arg('theme', 'light')

/** What a part works with: one window, a conversation of its own each time something is shown. */
async function open(errors) {
  const demo = await openDemo({ app: arg('app', '.'), theme, shots: arg('shots', ''), seconds: 170 })
  const { cdp, js } = demo
  const resize = (width, height = 900) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false })
  await js(`
    window.errs = []; window.addEventListener('error', (e) => errs.push(String(e.message)))
    const was = console.error; console.error = (...a) => { errs.push(a.map((x) => (typeof x === 'string' ? x : x?.message || JSON.stringify(x))).join(' ').slice(0, 300)); was(...a) }
    window.seen = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.getClientRects().length)
    window.find = (what) => { const re = new RegExp(what, 'i'); const all = seen('button, textarea, input, [role=checkbox], [role=radio], [role=slider], [role=menuitem], select, a').filter((e) => !e.disabled); return ['aria-label', '', 'title', 'placeholder'].map((k) => all.find((e) => re.test((k ? e.getAttribute(k) || '' : e.textContent).trim()))).find(Boolean) }
    window.box = () => seen('.composer textarea')[0]
    window.flat = (e) => e ? e.innerText.replace(/\\s*\\n\\s*/g, ' | ').trim() : null`)
  const t = {
    ...demo,
    resize,
    /** A reply in a new conversation. `more`: what stands around it. */
    async show(id, { text = REPLIES[id], asked = ASKED[id] ?? 'Can you help me with this?', streaming, after = [] } = {}) {
      await js(`
        const chat = (await window.ensemble.createChat({ cwd: null, title: 'Offsite in May' })).id
        await S().openChat(chat); S().setView('chat'); await sl(200)
        window.CH = chat; window.LEAD = S().accounts[0].id
        window.put = (text, extra = {}, after = []) => window.__ensemble.setState((s) => ({ items: { ...s.items, [chat + ':' + LEAD]: [
          { id: 'q-' + chat, ts: Date.now() - 60000, kind: 'user', text: ${JSON.stringify(asked)} },
          { id: 'a-' + chat, ts: Date.now() - 50000, kind: 'assistant', text, ...extra }, ...after] } }))
        put(${JSON.stringify(text)}, ${JSON.stringify(streaming ? { streaming: true } : {})}, ${JSON.stringify(after)}); await sl(420)`)
    },
    put: (text, extra = {}, after = []) => js(`put(${JSON.stringify(text)}, ${JSON.stringify(extra)}, ${JSON.stringify(after)}); await sl(420)`),
    /** To another conversation and back again. */
    leave: () => js(`const c = CH; const other = (await window.ensemble.createChat({ cwd: null })).id; await S().openChat(other); await sl(300); await S().openChat(c); await sl(450)`),
    /** Presses what is called that, with the mouse. `sel`: or what stands there. */
    async press(what, sel) {
      const r = await js(`const e = ${sel ? `seen(${JSON.stringify(sel)})[0]` : `find(${JSON.stringify(what)})`}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); await sl(50); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`)
      if (!r) throw Error('Not on the page: ' + (sel || what))
      await demo.click(r.x, r.y)
      await wait(230)
    },
    async over(sel) {
      const r = await js(`const e = seen(${JSON.stringify(sel)})[0]; e.scrollIntoView({ block: 'nearest' }); await sl(50); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 200) }`)
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...r })
      await wait(200)
    },
    async type(text) { await cdp('Input.insertText', { text }); await wait(110) },
    /** Into the nth field of that kind, over what it held. */
    async fill(sel, text, n = 0) {
      await js(`const e = seen(${JSON.stringify(sel)})[${n}]; e.focus(); e.select?.()`)
      if (text) await t.type(text)
      else await demo.key('Backspace')
      await wait(230)
    },
    async keys(...all) { for (const k of all) { await demo.key(k, k === ' ' ? 'Space' : k); await wait(140) } },
    draft: () => js('return box()?.value ?? null'),
    focus: () => js(`const e = document.activeElement; return e === document.body ? 'the page' : e === box() ? 'the message box' : (e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.textContent.trim()).slice(0, 90)`),
    /** The words of what matches, on one line. */
    text: (sel, n = 0) => js(`return flat(seen(${JSON.stringify(sel)})[${n}])`),
    count: (sel) => js(`return seen(${JSON.stringify(sel)}).length`),
    sent: () => js(`return S().items[CH + ':' + LEAD].filter((i) => i.kind === 'user').length - 1`),
    async pic(name) {
      if (!arg('shots')) return
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
      for (const [size, w] of [['wide', 1280], ['small', 720]]) { await resize(w); await wait(260); await demo.shot(`${name}-${size}-${theme}`) }
      await resize(1280)
      await wait(150)
    },
    async guide(name) {
      if (!arg('guide')) return
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
      await js(`document.activeElement?.blur()`)
      await resize(1130, 1400)
      await wait(400)
      const clip = await js(`const all = seen('.md'); const r = all[all.length - 1].getBoundingClientRect(); return { x: r.x - 16, y: r.y - 3, width: r.width + 32, height: r.height + 15, scale: 1 }`)
      const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip })
      fs.writeFileSync(path.join(arg('guide'), `live-answers-${name}${theme === 'dark' ? '-dark' : ''}.png`), Buffer.from(data, 'base64'))
      await resize(1280)
      await wait(150)
    },
    async end() { errors.push(...new Set(await js('return errs.splice(0)'))) },
  }
  return t
}

/** One promise each: what is there, held against what should be. */
const PARTS = {
  // Figures that change while the table keeps its rows: 9.6 went on sorting and drawing the old ones.
  async figures(t, is) {
    const T = (rows, head = ['Day', 'Orders']) => `Orders so far this week.\n\n${table(head, rows)}`
    const week = (wed) => T([['Mon', '16'], ['Tue', '25'], ['Wed', wed]])
    const rows = () => t.js(`return seen('.md tbody tr').map((r) => [...r.children].map((c) => c.textContent.trim()).join(' ')).join(' / ')`)
    const chart = () => t.js(`return seen('.md .iui [role=img]').map((e) => e.getAttribute('aria-label')).join(' ')`)
    await t.show('week', { text: week('3'), asked: 'How are orders going?', streaming: true })
    await t.put(week('36'), { streaming: true })
    await t.press('Show as a chart')
    is('a figure written on while the reply arrives is the one drawn', await chart(), /highest 36 \(Wed\), lowest 16 \(Mon\)/)
    await t.put(week('9'), { streaming: true })
    is('and drawn again when it changes with the chart open', await chart(), /highest 25 \(Tue\), lowest 9 \(Wed\)/)
    await t.put(week('36'))
    is('the chart stays open when the reply is finished', await chart(), /highest 36 \(Wed\)/)
    await t.show('week', { text: week('3'), asked: 'How are orders going?' })
    await t.press('^Orders$')
    is('sorted', await rows(), 'Wed 3 / Mon 16 / Tue 25')
    await t.put(week('36'))
    is('a corrected figure takes its new place', await rows(), 'Mon 16 / Tue 25 / Wed 36')
    await t.leave()
    is('still sorted after another chat', await rows(), 'Mon 16 / Tue 25 / Wed 36')
    const prices = (last) => T([['Pens', '€16'], ['Ink', '€25'], ['Paper', last]], ['Item', 'Price'])
    await t.show('prices', { text: prices('€24'), asked: 'What do these cost?' })
    is('prices in one currency can be drawn', await t.count('.md button[aria-label="Show as a chart"]'), 1)
    await t.put(prices('£24'))
    is('and not once one of them is in another', await t.count('.md button[aria-label="Show as a chart"]'), 0)
    await t.show('returns', { text: T([['Mon', '16', '4'], ['Tue', '25', '9'], ['Wed', '3', '7']], ['Day', 'Orders', 'Returns']), asked: 'And returns?' })
    await t.press('^Returns$')
    await t.put(week('3'))
    is('the column it was sorted by is gone: the order it was written in', await rows(), 'Mon 16 / Tue 25 / Wed 3')
  },

  // An ordinary table with the options side by side.
  async choose(t, is) {
    const foot = () => t.text('[data-choose-foot]')
    await t.show('places', { streaming: true, text: REPLIES.places.slice(0, REPLIES.places.indexOf('\n\nPrices')) })
    is('nothing to choose from while the table is being written', await t.count('[data-choose]'), 0)
    await t.put(REPLIES.places)
    is('then there is', await t.text('[data-choose]'), 'Help me choose')
    await t.pic('choose-before')
    await t.press('', '.composer textarea')
    await t.type('Hi both,')
    await t.press('Help me choose')
    is('the keyboard goes to the first thing that can matter', await t.focus(), 'Cost per person')
    await t.press('^Cost per person')
    await t.press('^Longest journey')
    is('who comes first, and why', await foot(), /^Ljubljana comes first for you: best on Cost per person and Longest journey\. \| Valencia would lead if Rainy days in May mattered most\./)
    await t.press('^Rule out Ljubljana')
    is('without the first', await foot(), /^Valencia|^Lisbon/)
    await t.press('^Bring Ljubljana back')
    await t.press('^Go with Ljubljana')
    const put = await t.draft()
    is('the decision joins what was already being written', put, /^Hi both,\n\nLet’s go with Ljubljana\./)
    is('the keyboard is in the message box', await t.focus(), 'the message box')
    await t.pic('choose')
    await t.guide('choose')
    await t.press('^In your message')
    is('pressed again it goes, and the own words stay', await t.draft(), 'Hi both,')
    await t.press('^Go with Ljubljana')
    await t.press('^What speaks against it')
    is('one passage, not two', (await t.draft()).split('\n\n').length, 2)
    await t.press('^Rule out Ljubljana')
    await t.press('^Go with (Valencia|Lisbon)')
    is('another option takes its place', await t.draft(), /^Hi both,\n\nLet’s go with (Valencia|Lisbon)\.[^\n]*Ruled out: Ljubljana/)
    await t.press('^Bring Ljubljana back')
    await t.press('^Go with Ljubljana')
    // From here on it is the person's own text.
    await t.js(`const b = box(); const v = b.value.replace('Let’s go with', 'I think we should go with'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, v); b.dispatchEvent(new Event('input', { bubbles: true })); await sl(200)`)
    const own = await t.draft()
    await t.press('^Rainy days in May')
    await t.press('^Rule out Lisbon')
    await wait(300)
    is('what the person has rewritten is not touched', await t.draft(), own)
    await t.press('^Bring Lisbon back')
    await t.press('^Rainy days in May')
    // The order by keyboard.
    await t.js(`seen('[data-criterion="1"]')[0].focus()`)
    await t.keys('ArrowUp')
    is('an arrow key moves what matters up', await t.js(`return seen('[data-criterion][aria-pressed=true]').map((e) => e.getAttribute('aria-label')).join(' / ')`), 'Cost per person, matters 2nd / Longest journey, matters 1st')
    await t.keys('Escape')
    is('Escape closes it, and says what came of it', await t.text('[data-choose]'), 'First for you: Ljubljana')
    is('with the keyboard on it', await t.focus(), 'First for you: Ljubljana')
    await t.leave()
    is('it is still so after another chat', await t.text('[data-choose]'), 'First for you: Ljubljana')
    is('nothing was sent', await t.sent(), 0)
    // Words can only be judged by the reader.
    await t.show('places')
    await t.press('Help me choose')
    await t.press('^Workspace')
    is('a row of words asks what suits', await foot(), /^Tap what suits you under Workspace\./)
    await t.press('^One big room next door')
    is('and takes the answer', await foot(), /^Valencia comes first for you/)
  },

  // The same with the options in rows, and as a Live answer table.
  async rows(t, is) {
    const foot = () => t.text('[data-choose-foot]')
    for (const id of ['laptops', 'laptopsBlock']) {
      await t.show(id, { asked: ASKED.laptops })
      const said = id === 'laptops' ? 'Markdown: ' : 'table block: '
      await t.press('Help me choose')
      await t.press('^Weight')
      await t.press('^Battery')
      is(said + 'lightest first, then the longest battery', await foot(), /^Birch X1 comes first for you/)
      await t.press('^Screen')
      is(said + 'asks where nobody can know which end is better', await foot(), /Which is better for Screen: smallest or largest\?/)
      await t.press('^largest$')
      await t.press('^Rule out Delta Pro 14')
      is(said + 'the answer counts', await foot(), /^Birch X1 comes first for you/)
      await t.press('^Go with Birch X1')
      is(said + 'the message says what counted', await t.draft(), /^Let’s go with Birch X1\. .*weight.*battery.*screen/i)
      const wash = () => t.js(`await sl(350); return [...new Set(seen('.iui-choose tbody [data-lead]').map((e) => getComputedStyle(e).backgroundColor))].join()`)
      await t.over('.composer textarea')
      const washed = await wash()
      await t.over('.iui-choose tbody [data-lead]:nth-child(3)')
      is(said + 'whoever is in front stays marked under the pointer', await wash(), washed)
      if (id === 'laptops') await t.pic('rows')
    }
  },

  // Questions in an ordinary list.
  async questions(t, is) {
    const fields = () => t.count('textarea[data-answer]')
    await t.show('questions', { streaming: true })
    is('no fields while the reply is being written', await t.count('[data-answer-open]'), 0)
    await t.put(REPLIES.questions)
    await t.press('^Answer here')
    is('a field under each question', await fields(), 4)
    is('the keyboard is in the first', await t.focus(), /^Your answer: Dates/)
    await t.type('12 to 15 May')
    await t.keys('Enter')
    is('Enter goes on to the next', await t.focus(), /^Your answer: Rooms/)
    await t.type('Shared twins are fine')
    await t.press('^Yes$')
    is('how far it is', await t.text('[data-questions] [role=status]'), '3 of 4 answered')
    await t.press('^Add to your message')
    is('one numbered passage', await t.draft(), '1. Dates: 12 to 15 May\n2. Rooms: Shared twins are fine\n4. Do you want me to ask for a workspace as well? Yes')
    await t.press('', '[data-answer="2"] + button')
    await wait(350)
    is('a later answer joins it where it belongs', await t.draft(), /\n3\. Budget: You decide\n4\. /)
    await t.pic('questions')
    await t.guide('questions')
    await t.press('', '.composer textarea')
    await t.keys('End')
    await t.js(`const b = box(); b.setSelectionRange(0, 0)`)
    await t.type('Thanks! ')
    await t.fill('textarea[data-answer="0"]', '19 to 22 May')
    await wait(350)
    is('own words around it stay, and it still follows', await t.draft(), /^Thanks! 1\. Dates: 19 to 22 May\n/)
    const write = (js) => t.js(`const b = box(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, ${js}); b.dispatchEvent(new Event('input', { bubbles: true })); await sl(200)`)
    await write(`b.value + ', near a window'`)
    const longer = await t.draft()
    await t.fill('textarea[data-answer="0"]', '20 to 23 May')
    await wait(350)
    is('written straight on behind it: their sentence, left alone', await t.draft(), longer)
    await write(`b.value.replace(', near a window', '')`)
    await wait(350)
    is('and it follows again once that is gone', await t.draft(), /^Thanks! 1\. Dates: 20 to 23 May\n/)
    await t.js(`const b = box(); const v = b.value.replace('Shared twins are fine', 'Shared twins, please'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, v); b.dispatchEvent(new Event('input', { bubbles: true })); await sl(200)`)
    const own = await t.draft()
    await t.fill('textarea[data-answer="0"]', '26 to 29 May')
    await wait(350)
    is('once a word of it is rewritten it is left alone', await t.draft(), own)
    await t.keys('Escape')
    is('Escape closes it, nothing is lost', await t.text('[data-answer-open]'), 'Go on answering, 4 of 4 done')
    is('nothing was sent', await t.sent(), 0)
    // Neighbours that stay ordinary lists.
    await t.show('interview', { asked: 'What should I ask Grace in the interview?' })
    is('questions for somebody else stay a list', await t.count('[data-questions], [data-answer-open]'), 0)
    await t.show('quoted', { text: `They wrote back:\n\n> 1. Which nights do you need?\n> 2. How many rooms?\n> 3. Will you need breakfast?\n\nI can answer these once you have looked at them.`, asked: 'What did the hotel say?' })
    is('so do quoted ones', await t.count('[data-questions], [data-answer-open]'), 0)
    await t.show('questions', { after: [{ id: 'later', ts: 1, kind: 'user', text: 'Never mind, I called them.' }] })
    is('and those the person has written past', await t.count('[data-answer-open]'), 0)
  },

  // Changing assumptions, coming back to them, and working back from a result.
  async calculator(t, is) {
    const NUM = '.iui-sheet input[type=number]'
    const values = () => t.js(`return seen(${JSON.stringify(NUM)}).map((e) => e.value).join()`)
    const result = () => t.js(`return flat(seen('.iui-sheet [aria-label=Results]')[0])`)
    await t.show('print')
    is('as it came', await result(), /£380/)
    await t.fill(NUM, '200')
    is('200 copies', await result(), /£620.*£240\S* more than at first/)
    await t.leave()
    is('still 200 after another chat', await values(), '200,3,20')
    is('and nothing took the keyboard', await t.focus(), /^the (page|message box)$/)
    await t.fill(NUM, '999')
    await wait(650)
    is('a number past the slider counts, and is remarked on', [await values(), await result(), await t.text('.iui-sheet [role=status]')].join(' '), /^999,3,20 .*£3,017.* 220/)
    await t.press('^Use these numbers')
    is('what goes into the message is what was typed', await t.draft(), /Catalogues: 999/)
    await t.fill(NUM, '180')
    await wait(350)
    is('and follows', await t.draft(), /Catalogues: 180/)
    await t.fill(NUM, '')
    await wait(350)
    is('an empty field says so and leaves the message alone', [await result(), await t.draft()].join(' '), /Fill in Catalogues.*Catalogues: 180/s)
    await t.press('^Reset')
    is('back as it came', await values(), '120,3,20')
    await t.press('^Bring my numbers back')
    is('and undone', await values(), ',3,20')
    await t.show('van')
    await t.press('^Set a target')
    is('the keyboard is in the target', await t.focus(), 'Target for Each month')
    await t.type('400')
    await wait(200)
    const ways = await t.text('[aria-label="Work back from a target"]')
    is('what each number would have to be', ways, /Price \| €27,000 instead of €28,000 \| Paid up front \| €7,000 instead of €6,000 \| Interest a year \| 3\.5% instead of 5\.4% \| Years \| comes to €315\.10 \| 7 instead of 5$/)
    await t.press('^Paid up front.*instead')
    is('trying one of them gets there', await result(), /^Each month \| €400/)
    await t.pic('target')
    await t.guide('target')
    await t.press('^Keep to compare')
    is('versions side by side', await t.text('[aria-label="Versions side by side"]'), /Now.*As it came/)
    await t.keys('Escape')
    await t.js(`seen('input[aria-label^="Target for"]')[0]?.focus()`)
    await t.keys('Escape')
    is('Escape closes the target and goes back to where it was opened', await t.focus(), 'Set a target')
    is('nothing was sent', await t.sent(), 0)
  },

  // A scored comparison.
  async comparison(t, is) {
    const foot = () => t.js(`return flat(seen('.iui-sheet')[0].lastElementChild)`)
    const names = () => t.js(`return seen('[data-opt^=h] [data-name], [data-opt^=r] [data-name]').map((e) => e.textContent).join(' > ')`)
    await t.show('compare')
    is('best first', await names(), 'Ljubljana > Valencia > Lisbon')
    is('why, and what would change it', await foot(), /Ljubljana.*Valencia would lead if/)
    await t.press('^Try it')
    await wait(350)
    is('tried', await names(), /^Valencia > /)
    await t.press('^Go with Valencia')
    is('the message says what mattered', await t.draft(), /^Three places that fit your dates: let’s go with Valencia\. What matters to me most: Cost, Weather in May;/)
    await t.pic('compare')
    await t.press('^Rule out Lisbon')
    await wait(450)
    is('one ruled out goes last, and the message says so', [await names(), await t.draft()].join(' '), /^Valencia > Ljubljana > Lisbon .*let’s go with Valencia\..* Ruled out: Lisbon\.$/)
    await t.press('^Undo')
    await wait(450)
    is('undone', await names(), 'Ljubljana > Valencia > Lisbon')
    is('nothing was sent', await t.sent(), 0)
  },

  // A form: told where it is wrong when a field is left, and taken to what is still needed.
  async form(t, is) {
    const alerts = () => t.js(`return seen('.iui-sheet [role=alert]').map((e) => e.innerText).join()`)
    const foot = () => t.js(`return flat(seen('.iui-sheet form')[0].lastElementChild)`)
    const field = () => t.js(`return document.activeElement.type || document.activeElement.tagName`)
    await t.show('form')
    is('at first: where it goes, and no complaints', [await alerts(), await foot()].join(), /^,Goes to \w+ \| Send$/)
    await t.fill('.iui-sheet input[type=number]', '999')
    is('not while typing', await alerts(), '')
    await t.keys('Enter')
    is('on leaving the field', await alerts(), 'At most 220')
    is('nothing was sent by Enter', await t.sent(), 0)
    await t.pic('form')
    await t.press('^Matte$')
    await t.fill('.iui-sheet input[type=text]', 'Grace')
    await t.keys('Enter')
    is('Enter goes to what is still needed', await field(), 'date')
    await t.js(`const e = seen('.iui-sheet input[type=date]')[0]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '2027-06-03'); e.dispatchEvent(new Event('input', { bubbles: true })); await sl(150)`)
    await t.press('^Go there')
    is('taken to the one that is wrong', await field(), 'number')
    await t.fill('.iui-sheet input[type=number]', '200')
    is('put right', await alerts(), '')
    await t.leave()
    is('kept after another chat', await t.js(`return seen('.iui-sheet input').map((e) => e.value).join()`), '2027-06-03,200,Grace')
    is('still nothing sent', await t.sent(), 0)
  },

  // Asking for a form of answer in plain words.
  async ask(t, is) {
    const item = (re) => t.js(`const e = seen('[role=menuitem]').find((e) => ${re}.test(e.innerText)); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }`).then(async (r) => { await t.click(r.x, r.y); await wait(320) })
    await t.show('places')
    await t.over('.md')
    await t.press('^Show this as')
    is('what suits the reply comes first', await t.js(`return seen('[role=menu]')[0].innerText.split('\\n')[1]`), /Comparison|Chart/)
    await t.pic('show-as')
    await item('/^Comparison/')
    const said = await t.draft()
    is('one plain sentence', said, /comparison/i)
    is('and the keyboard in the message box', await t.focus(), 'the message box')
    await t.over('.md')
    await t.press('^Show this as')
    await item('/^Chart/')
    is('another form takes its place', await t.draft(), (d) => /chart/i.test(d) && !/comparison/i.test(d))
    await t.over('.md')
    await t.press('^Show this as')
    await item('/^Chart/')
    is('the same again takes it out', await t.draft(), '')
    await t.press('', '.composer textarea')
    await t.type('Which one would you take?')
    await t.press('^Add files, people')
    await t.js(`seen('[role=menuitem]').find((e) => /^Answer as/.test(e.innerText)).focus(); await sl(80)`)
    await t.keys('ArrowRight')
    await wait(250)
    await t.keys('Enter')
    await wait(300)
    is('own words first, the form after them', await t.draft(), /^Which one would you take\?\s+\S/)
    is('still in the message box', await t.focus(), 'the message box')
    is('nothing was sent', await t.sent(), 0)
  },

  // Half written, broken and unknown blocks, and answers that should look as they always did.
  async plain(t, is) {
    const whole = REPLIES.compare
    for (const share of [0.12, 0.3, 0.55, 0.8]) {
      await t.show('compare', { text: whole.slice(0, Math.round(whole.length * share)), streaming: true })
      is(`cut at ${Math.round(share * 100)} %: no raw text, nothing to press`, await t.js(`return [/"criteria"|"options"/.test(seen('.md')[0].innerText), seen('.md button:not(:disabled)').length].join()`), 'false,0')
    }
    await t.show('compare', { text: whole.slice(0, Math.round(whole.length * 0.6)) + '\n```\n\nThat is all.' })
    is('a broken block does not take the reply with it', await t.text('.md'), /^Ljubljana is the best fit.*That is all\.$/s)
    for (const id of ['sky', 'schedule']) {
      await t.show(id, { asked: ASKED[id] ?? 'What is the plan for the day?' })
      is(`${id}: nothing to choose or to answer`, await t.count('[data-choose], [data-answer-open], [data-questions], .iui-sheet'), 0)
    }
    await t.show('tabs', { asked: 'When should we go?' })
    await t.press('^Winter$')
    await t.press('', '.iui-sheet [aria-controls][aria-pressed]')
    await t.leave()
    is('the open tab and the chart as a table are kept', await t.js(`return seen('.iui-sheet [role=tab][aria-selected=true]')[0].innerText + ', ' + seen('.iui-sheet table').length`), 'Winter, 1')
  },

  /** A ChatGPT account: that it is renewed by itself, and that signing in again costs nothing. */
  async chatgpt(t, is) {
    await t.js(`
      const gpt = () => S().accounts.find((a) => a.provider === 'chatgpt')
      if (!gpt()) { await window.ensemble.addAccount({ provider: 'chatgpt', name: 'ChatGPT' }); for (let i = 0; i < 40 && !gpt(); i++) await sl(50) }
      window.GPT = gpt()
      S().setModal({ kind: 'account', id: GPT.id }); await sl(400)
      if (S().statuses[GPT.id]?.state !== 'ready') { void window.ensemble.login(GPT.id); for (let i = 0; i < 100 && S().statuses[GPT.id]?.state !== 'ready'; i++) await sl(100) }
      void window.ensemble.refreshAccounts(GPT.id); await sl(400)
      seen('[data-renewed-by-itself]')[0]?.scrollIntoView({ block: 'center' }); await sl(200)`)
    is('the account says that it is renewed by itself, and when it last was', await t.text('[data-renewed-by-itself]'), /Renewed by itself\. Ensemble renews this sign-in every few days, before it runs out\. The last time was on \d.*\. \| Sign in again$/s)
    await t.pic('chatgpt-kept')
    await t.press('^Sign in again$', '[data-renewed-by-itself] button')
    is('signing in again: it says that the one there is stays until then', await t.text('[data-stays]'), /stays signed in as before until you finish there\.$/)
    await t.pic('chatgpt-sign-in')
    await t.press('^Cancel$')
    is('called off: back to the account, signed in as before', await t.text('[data-renewed-by-itself]'), /Renewed by itself/)
    const over = (days) => t.js(`window.__ensemble.setState((s) => ({ statuses: { ...s.statuses, [GPT.id]: { ...s.statuses[GPT.id], state: 'ready', endsAt: Date.now() + ${days} * 86400e3 } } })); await sl(300); seen('[data-renewed-by-itself]')[0]?.scrollIntoView({ block: 'center' }); await sl(150)`)
    await over(4)
    is('OpenAI did not renew it: said on the account, with the day and what helps', await t.text('[data-renewed-by-itself]'), /^OpenAI did not renew this sign-in\. It works until about \d.*\. Sign in again before that, and nothing stops\. \| Sign in again$/s)
    await t.pic('chatgpt-over')
    await t.js(`S().setModal(null); await sl(400)`)
    is('and in the sidebar', await t.text('[data-sign-in-notice=ends]'), /ChatGPT’s sign-in ends soon.*OpenAI did not renew it\. It works until about \d.*Sign in again.*Later$/s)
    await t.pic('chatgpt-notice')
    await t.press('^Sign in again', '[data-sign-in-notice] button')
    is('its button starts the sign-in', await t.text('[data-stays]'), /stays signed in as before until you finish there\.$/)
    await t.press('^Cancel$')
  },

  /** A Claude account kept for a year, from the notice to taking it away again. In the demo nothing is opened or pasted. */
  async year(t, is) {
    const soon = `Date.now() + 5 * 86400e3`
    await t.js(`
      [window.ONE, window.TWO] = S().accounts.filter((a) => a.provider === 'claude')
      const out = () => [ONE, TWO].filter((a) => S().statuses[a.id]?.state !== 'ready')
      for (const a of out()) void window.ensemble.login(a.id)
      for (let i = 0; i < 100 && out().length; i++) await sl(100)
      window.__ensemble.setState((s) => ({ statuses: { ...s.statuses, [ONE.id]: { ...s.statuses[ONE.id], endsAt: ${soon} }, [TWO.id]: { ...s.statuses[TWO.id], endsAt: ${soon} + 86400e3 } } })); await sl(300)`)
    const one = await t.js('return ONE.name')
    is('two that end soon: one card, and it says what helps', await t.text('[data-sign-in-notice=ends]'), /2 sign-ins end soon.*Keep them for a year before that, and nothing stops\..*Keep for a year: /s)
    await t.pic('year-notice')
    await t.press('^Keep for a year')
    is('its button leads to the three steps, and starts nothing by itself', await t.text('[data-year-panel=steps]'), /Stay signed in for a year.*Open Claude’s window.*approve it there as.*sk-ant-oat01.*Press Paste here/s)
    is('what comes first stands out', await t.js(`return find('^Open Claude’s window').className !== find('^Paste$').className`), true)
    await t.pic('year-steps')
    await t.press('^Open Claude’s window$')
    is('opened: that can be done again, and the next step is there', await t.js(`return !!find('^Open it again$') && !!find('^Paste$')`), true)
    await t.press('^Paste$')
    is('while it is tried, that is said and nothing can be pressed twice', await t.js(`return [flat(seen('[data-year-panel]')[0]).includes('Trying it…'), !!find('^Open it again$')].join()`), 'true,false')
    await t.js(`for (let i = 0; i < 40 && !seen('[data-year-panel=done]').length; i++) await sl(100)`)
    is('done: until when, and who is next', await t.text('[data-year-panel=done]'), /stays signed in.*Until about \d.*20\d\d.*Next: /s)
    await t.pic('year-done')
    await t.press('^Done$')
    is('the sheet says what happens at the end of the usual one', await t.text('[data-year-sign-in=kept]'), /Kept for a year\. When Claude ends the usual sign-in, .* carries on by itself, until about /)
    is('the notice is about the other one only', await t.text('[data-sign-in-notice]'), (x) => !!x && !x.includes(one) && /sign-in ends soon/.test(x))
    await t.js(`seen('[data-year-sign-in]')[0].scrollIntoView({ block: 'center' }); await sl(200)`)
    await t.pic('year-kept')
    await t.js(`window.__ensemble.setState((s) => ({ statuses: { ...s.statuses, [ONE.id]: { ...s.statuses[ONE.id], endsAt: undefined, year: { ...s.statuses[ONE.id].year, inUse: true } } } })); await sl(300)`)
    is('in use: the work goes on, and what is missing meanwhile is said', await t.text('[data-sign-in-ends]'), /the work goes on without it\. Sign in again to see the allowance.*connectors from claude\.ai/s)
    await t.pic('year-in-use')
    const wrong = (state, year) => t.js(`window.__ensemble.setState((s) => ({ statuses: { ...s.statuses, [ONE.id]: { ...s.statuses[ONE.id], state: '${state}', endsAt: undefined, year: { ...s.statuses[ONE.id].year, inUse: false, wrong: undefined, whose: undefined, ...${JSON.stringify(year)} } } } })); await sl(300); seen('[data-year-sign-in]')[0].scrollIntoView({ block: 'center' }); await sl(150)`)
    await wrong('ready', { wrong: 'other', whose: 'grace.hopper@example.com' })
    is('one of another address: not used, and it says whose it is', await t.text('[data-year-sign-in=other]'), /is not used\. It belongs to grace\.hopper@example\.com, and .* uses a different one\. Set it up again.*Remove.*Set up$/s)
    await t.pic('year-other')
    await wrong('signed-out', { wrong: 'refused' })
    is('one that Claude turned down: said on the signed-out account too, where it can be removed', await t.text('[data-year-sign-in=refused]'), /is not used\. Claude does not accept it any more\. Set it up again.*Remove.*Set up$/s)
    await t.pic('year-refused')
    await wrong('ready', { inUse: true })
    await t.resize(700, 620)
    await t.press('^Renew$', '[data-year-sign-in] button:last-of-type')
    is('a small window: the steps fit across, and the buttons can be reached', await t.js(`const p = seen('[data-year-panel]')[0]; const b = find('^Paste$'); b.scrollIntoView({ block: 'nearest' }); await sl(100); const r = b.getBoundingClientRect(); return p.scrollWidth <= p.clientWidth && r.bottom <= innerHeight && r.right <= innerWidth`), true)
    await t.pic('year-small')
    await t.resize(1280)
    await t.press('^Not now$')
    await t.press('^Remove$', '[data-year-sign-in] button')
    is('taking it away asks first, and says what follows', await t.text('[role=dialog]'), /Remove the sign-in for a year\?.*is signed out then, because the usual sign-in is over/s)
    await t.press('^Cancel$', '[role=dialog] button')
    await t.js(`await window.ensemble.logout(TWO.id); await sl(200); S().setModal({ kind: 'account', id: TWO.id, year: true }); await sl(400)`)
    await t.press('^Paste$')
    await t.js(`for (let i = 0; i < 40 && !seen('[data-year-panel=done]').length; i++) await sl(100)`)
    is('nothing told whose it is: that is asked, and it can be done again', await t.text('[data-year-unsure]'), /did not say whose sign-in this is\. Did you approve it as .*\? .*Do it again$/s)
    await t.pic('year-unsure')
    await t.press('^Do it again$')
    is('again: back at the first step', await t.text('[data-year-panel=steps]'), /Open Claude’s window/)
  },
}

const wanted = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2].split(',') : Object.keys(PARTS)
const unknown = wanted.filter((p) => !PARTS[p])
if (unknown.length) throw Error(`No part called ${unknown.join(', ')}. There are ${Object.keys(PARTS).join(', ')}.`)
const queue = [...wanted]
const began = Date.now()
let good = 0
const bad = []
await Promise.all(
  Array.from({ length: Math.min(Number(arg('lanes', 3)), queue.length) }, async () => {
    const errors = []
    const t = await open(errors)
    try {
      for (let part; (part = queue.shift()); ) {
        const lines = []
        const is = (name, got, want) => {
          const ok = typeof want === 'function' ? want(got) : want instanceof RegExp ? want.test(got) : got === want
          lines.push(`  ${ok ? 'ok ' : 'NO '} ${name}`)
          if (ok) good++
          else {
            bad.push(`${part}: ${name}`)
            lines.push(`      got    ${JSON.stringify(got)}`, `      wanted ${want instanceof RegExp || typeof want === 'function' ? want : JSON.stringify(want)}`)
          }
        }
        try {
          await t.resize(1280)
          await PARTS[part](t, is)
          await t.end()
          is('no errors in the page', errors.splice(0).join(' // '), '')
        } catch (e) {
          await t.shot(`failed-${part}`).catch(() => undefined)
          bad.push(`${part}: stopped`)
          lines.push(`  NO  stopped: ${e.message}`)
        }
        console.log(`${part}\n${lines.join('\n')}`)
      }
    } finally {
      await t.close()
    }
  }),
)
console.log(`\n${good} right, ${bad.length} wrong, in ${Math.round((Date.now() - began) / 1000)} s${bad.length ? '\n' + bad.join('\n') : ''}`)
if (bad.length) process.exitCode = 1
