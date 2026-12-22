// An invented library with a past, for looking at time travel in Cortex: fourteen months of notes with their days, an
// import that gave every file one date, a few dates that cannot be true, and links that grow around a few hubs. Every
// name in it is made up.
import fs from 'node:fs'
import path from 'node:path'

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const THEMES = [
  ['Checkout', 'Prefrontal cortex (plans, decisions and projects)', ['Guest checkout', 'Card errors', 'Address form', 'Express pay', 'Cart recovery', 'Order summary', 'Delivery slots', 'Refund flow']],
  ['Customers', 'Hippocampus (episodic memory)', ['Interview with a florist', 'Interview with a bike shop', 'Bakery visit', 'Bookshop survey', 'Support calls', 'Churned shops', 'First-week diary', 'Trade fair notes']],
  ['Pricing', 'Parietal lobe (association)', ['Yearly plan', 'Free tier', 'Seat pricing', 'Discount rules', 'Price page', 'Currency rounding', 'Trial length', 'Invoice layout']],
  ['Design', 'Visual cortex (visual)', ['Empty states', 'Motion rules', 'Type scale', 'Icon grid', 'Dark palette', 'Card spacing', 'Focus rings', 'Chart colours']],
  ['Engineering', 'Temporal lobe (semantic memory)', ['Search index', 'Webhook retries', 'Queue limits', 'Cache keys', 'Rate limits', 'Backups', 'Slow queries', 'Feature flags']],
  ['Routines', 'Cerebellum (procedural memory)', ['Release checklist', 'On-call handover', 'Weekly review', 'Bug triage', 'New teammate', 'Data export', 'Incident drill', 'Copy review']],
]
const ANGLES = ['', ' in practice', ' compared', ' that failed', ', second look', ' questions', ' for small shops', ' numbers', ' decision', ' examples', ' on phones', ' checklist']
const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Writes the library and says what is in it. `notes` and `links` are aimed at closely, not exactly. */
export function makeLibrary(root, { notes = 430, links = 1700, days = 430, imported = 150, until = new Date() } = {}) {
  const r = random(84)
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  const at = (back, h = 9 + Math.floor(r() * 9)) => new Date(until.getFullYear(), until.getMonth(), until.getDate() - back, h, Math.floor(r() * 60))
  // Work comes in waves: some weeks hardly anything, some days a dozen notes.
  const weight = Array.from({ length: days }, (_, d) => {
    const wave = Math.max(0, Math.sin(d / 19) + 0.5 * Math.sin(d / 7.3) + 0.35)
    const weekend = [0, 6].includes(at(days - d).getDay()) ? 0.12 : 1
    return wave * weekend * (0.35 + d / days) * (r() < 0.45 ? 0 : 0.4 + r()) + (r() < 0.012 ? 6 + 5 * r() : 0)
  })
  weight[0] = 2
  const total = weight.reduce((a, b) => a + b, 0)
  const list = []
  const used = new Set()
  const name = (theme, k) => {
    const [folder, region, subjects] = THEMES[theme]
    for (let n = 0; ; n++) {
      const s = subjects[(k + n) % subjects.length]
      const a = ANGLES[Math.floor((k + n) / subjects.length) % ANGLES.length]
      const more = Math.floor((k + n) / (subjects.length * ANGLES.length))
      const title = `${s}${a}${more ? ` ${more + 1}` : ''}`
      if (!used.has(title)) return used.add(title), { folder, region, title }
    }
  }
  const count = THEMES.map(() => 0)
  let owed = 0
  for (let d = 0; d < days; d++) {
    owed += (weight[d] / total) * (notes - imported)
    const today = Math.floor(owed)
    owed -= today
    // A busy day is about one thing.
    const main = Math.floor(r() * THEMES.length)
    for (let k = 0; k < today; k++) {
      const theme = r() < 0.7 ? main : Math.floor(r() * THEMES.length)
      list.push({ ...name(theme, count[theme]++), day: at(days - 1 - d), kind: 'own' })
    }
  }
  const copied = +at(Math.round(days * 0.62), 11)
  for (let k = 0; k < imported; k++) {
    const theme = k % THEMES.length
    const n = name(theme, count[theme]++)
    list.push({ ...n, folder: `Old wiki/${n.folder}`, day: new Date(copied + k * 700), kind: 'import' })
  }
  list.sort((a, b) => a.day - b.day)
  // Links go to notes that were already there, more often to the ones many others link to, and mostly within a theme.
  const pool = new Map(THEMES.map(([f]) => [f, []]))
  const every = []
  const per = links / Math.max(1, list.length)
  let made = 0
  for (const n of list) {
    n.out = new Set()
    const own = pool.get(n.folder.replace('Old wiki/', ''))
    const want = Math.min(every.length, Math.round(per * (0.4 + 1.2 * r())))
    for (let tries = 0; n.out.size < want && tries < want * 6; tries++) {
      const from = own.length && r() < 0.78 ? own : every
      const to = from[Math.floor(r() * from.length)]
      if (to && to !== n && !n.out.has(to)) {
        n.out.add(to)
        from.push(to)
        made++
      }
    }
    own.push(n)
    every.push(n)
  }
  for (const n of list) {
    const file = path.join(root, n.folder, `${n.title}.md`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const props = [`brain_region: ${n.region}`]
    if (n.kind === 'own') props.push(`created: ${iso(n.day)}`)
    // A few were taken up again later.
    const later = n.kind === 'own' && r() < 0.16 ? new Date(+n.day + (3 + r() * 90) * 86_400_000) : null
    const touched = later && later < until ? later : n.day
    if (later && later < until) props.push(`updated: ${iso(later)}`)
    fs.writeFileSync(file, `---\n${props.join('\n')}\n---\n\n# ${n.title}\n\nWhat we know about ${n.title.toLowerCase()} at Northwind.\n\n${[...n.out].map((t) => `See [[${t.title}]].`).join('\n')}\n`)
    fs.utimesSync(file, touched, touched)
  }
  return { notes: list.length, links: made, own: list.filter((n) => n.kind === 'own').map((n) => ({ path: `${n.folder}/${n.title}.md`, title: n.title, day: iso(n.day), at: +n.day })) }
}

/** Notes whose dates need care, each said as what it is. */
export function addOddDates(root, until = new Date()) {
  const put = (rel, props, text, when) => {
    const f = path.join(root, rel)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, `${props ? `---\n${props}\n---\n\n` : ''}${text}\n`)
    if (when) fs.utimesSync(f, when, when)
  }
  const back = (d) => new Date(until.getFullYear(), until.getMonth(), until.getDate() - d, 15)
  put('Customers/Plans for next summer.md', 'created: 2031-06-01', 'A date that has not come. [[Support calls]]', back(30))
  put(`Routines/${iso(back(9))} Retro.md`, '', 'Dated by its name. [[Weekly review]]', back(9))
  put('Design/Loose sketch.md', '', 'No date at all. [[Motion rules]]', back(9))
}
