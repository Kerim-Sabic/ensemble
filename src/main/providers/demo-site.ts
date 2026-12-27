// The small real site the demo team builds: a pricing page with its own css, script and picture. It is put on show
// beside the chat as it grows, and a message with marks really changes it, so the whole loop can be tried without a model.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { PICTURE } from '../../shared/preview'

/** The demo's own folders for projects, made by the app inside the demo's data. */
let projects: string[] = []
export const demoProjects = (dirs: string[]): void => { projects = dirs }

/** In the chat's folder when that is the demo's own, or a project made for trying things (a repository in the temp folder), else in temp: the demo never writes into a folder of the person's. */
export function demoSiteDir(cwd: string): string {
  if (projects.some((dir) => under(dir, cwd))) return path.join(cwd, 'site')
  const rel = path.relative(real(os.tmpdir()), real(cwd))
  const ours = !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(path.join(cwd, '.git'))
  return ours ? path.join(cwd, 'site') : path.join(besideDir(cwd), 'site')
}
const under = (dir: string, cwd: string): boolean => { const rel = path.relative(real(dir), real(cwd)); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) }
/** A folder by its full name: the temp folder can go by a short one, or be reached through a link. */
const real = (dir: string): string => { try { return fs.realpathSync.native(dir) } catch { return path.resolve(dir) } }
/** The demo's own place in temp for a folder. */
export const besideDir = (cwd: string): string => path.join(os.tmpdir(), 'ensemble-demo-site', createHash('sha256').update(path.resolve(cwd).toLowerCase()).digest('hex').slice(0, 10))

/** A paper boat on still water, drawn for the top of the page. */
const HERO = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="420" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" role="img" aria-label="A paper boat on still water">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6e3cf"/><stop offset="1" stop-color="#f3c9ae"/></linearGradient>
<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6f80"/><stop offset="1" stop-color="#143f4e"/></linearGradient>
</defs>
<rect width="1200" height="420" fill="url(#sky)"/>
<circle cx="878" cy="196" r="62" fill="#fdf3e4"/>
<path d="M0 236c120-34 210-40 330-14s190 22 300-6 210-30 330-4 160 20 240 6v30H0z" fill="#d99f86" opacity=".55"/>
<path d="M0 252c150-18 260-16 400-2s260 8 400-4 270-8 400 4v20H0z" fill="#a9695c" opacity=".5"/>
<rect y="262" width="1200" height="158" fill="url(#sea)"/>
<g fill="#fdf3e4" opacity=".5"><rect x="826" y="272" width="104" height="4" rx="2"/><rect x="842" y="286" width="72" height="4" rx="2"/><rect x="856" y="301" width="46" height="4" rx="2"/><rect x="864" y="317" width="26" height="4" rx="2"/></g>
<g stroke="#7fb0b8" stroke-width="3" stroke-linecap="round" opacity=".45"><path d="M70 318h120M250 352h86M980 338h140M1040 300h70M60 388h70M700 386h120M330 296h60"/></g>
<g transform="translate(486 146)">
<path d="M114 0 58 118h112z" fill="#fffaf2"/><path d="M114 0v118h56z" fill="#e6d8c5"/>
<path d="M0 100l58 62h112l58-62-58 18H58z" fill="#fffaf2"/><path d="M114 118 58 162h112z" fill="#f0e5d6"/><path d="M228 100l-58 62-56-44 56 0z" fill="#dccbb5"/>
<path d="M44 176h142" stroke="#fdf3e4" stroke-width="4" stroke-linecap="round" opacity=".55"/><path d="M72 190h86" stroke="#fdf3e4" stroke-width="4" stroke-linecap="round" opacity=".3"/>
</g>
</svg>
`

/** The pictures the image teammate hands over: the drawing the page puts at its top, so the demo tells one story, and the same boat at night to swap it for. */
export function demoPictures(cwd: string): [string, string] {
  const dir = besideDir(cwd)
  fs.mkdirSync(dir, { recursive: true })
  const put = (name: string, svg: string): string => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, svg, 'utf8')
    return file
  }
  return [put('paper-boat.svg', HERO), put('paper-boat-at-night.svg', repaint(HERO, 'at night')!.svg)]
}

/** The drawing's colours by part, for a wish such as "a night sky" or "make the boat red". */
const LIGHT: Record<string, Record<string, string>> = {
  night: { '#f6e3cf': '#1c2748', '#f3c9ae': '#4a5686', '#d99f86': '#46507c', '#a9695c': '#2d3661', '#2f6f80': '#27456b', '#143f4e': '#101d38', '#7fb0b8': '#8fa3cf' },
  evening: { '#f6e3cf': '#f3b98b', '#f3c9ae': '#e2785a', '#d99f86': '#b4533f', '#a9695c': '#7d3a3f', '#2f6f80': '#5a4a6b', '#143f4e': '#2a2340' },
  day: { '#f6e3cf': '#d9ecf5', '#f3c9ae': '#f4f1e6', '#d99f86': '#9fc0b4', '#a9695c': '#6f9c94', '#2f6f80': '#3c93ad', '#143f4e': '#1d6079' },
}
const PARTS: Record<string, string[]> = { sky: ['#f6e3cf', '#f3c9ae'], water: ['#2f6f80', '#143f4e'], boat: ['#fffaf2', '#e6d8c5', '#f0e5d6', '#dccbb5'] }
/** A colour between two, for the lighter and darker sides of a part. */
const mix = (a: string, b: string, t: number): string => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')

/** The drawing as a wish has it, with what was done in words. Null when the wish names nothing it can draw. */
function repaint(svg: string, wants: string): { svg: string; said: string } | null {
  const w = wants.toLowerCase()
  const time = /\b(night|dark|darker|moon|midnight)\b/.test(w) ? 'night' : /\b(evening|sunset|dusk|warm|warmer)\b/.test(w) ? 'evening' : /\b(day|daylight|morning|bright|brighter|light|lighter|cool|cooler|calmer)\b/.test(w) ? 'day' : null
  const name = Object.keys(COLOURS).find((c) => new RegExp(`\\b${c}\\b`).test(w) && c !== 'sea')
  const part = /\b(boat|sail|paper|ship)\b/.test(w) ? 'boat' : /\b(water|sea|waves?)\b/.test(w) ? 'water' : 'sky'
  // Every drawing starts from the first one: the wishes do not pile up into mud.
  if (name) {
    const c = COLOURS[name]
    const to = PARTS[part].map((_, i) => mix(c, part === 'boat' ? '#1b1a17' : '#ffffff', part === 'boat' ? i * 0.14 : part === 'sky' ? 0.45 + i * 0.25 : 0.12 - i * 0.12))
    return { svg: PARTS[part].reduce((s, from, i) => s.replaceAll(from, to[i]), HERO), said: `the picture has a ${name} ${part === 'water' ? 'sea' : part} now` }
  }
  if (!time) return null
  return { svg: Object.entries(LIGHT[time]).reduce((s, [from, to]) => s.replaceAll(from, to), HERO), said: `the picture is set ${time === 'night' ? 'at night' : time === 'evening' ? 'at sunset' : 'in daylight'} now` }
}

const page = (v: number): string => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pricing · Storefront</title>
  <link rel="stylesheet" href="pricing.css">
</head>
<body>
  <nav aria-label="Main">
    <b>Storefront</b>
    <a href="#plans">Plans</a>
    <a href="#questions">Questions</a>
    <a class="cta" href="#plans">Start free</a>
  </nav>
  <header>${v > 1 ? `
    <img src="hero.svg" alt="A paper boat on still water">` : ''}
    <h1>Simple pricing that grows with you</h1>
    <p>Start free. Upgrade when your team does.</p>${v > 1 ? `
    <div class="period" role="group" aria-label="Billing period">
      <button id="monthly" aria-pressed="true">Monthly</button>
      <button id="annual" aria-pressed="false">Annual <span>save 20%</span></button>
    </div>` : ''}
  </header>
  <main>
    <section id="plans" class="plans" aria-label="Plans">
      <article class="plan starter">
        <h2>Starter</h2>
        <p class="for">For trying things out</p>
        <p class="price"><b data-month="0" data-year="0">$0</b> a month</p>
        <ul>
          <li>1 project</li>
          <li>Community support</li>
          <li>Basic reports</li>
        </ul>
        <a class="button" href="#plans">Start free</a>
      </article>
      <article class="plan team${v > 1 ? ' popular' : ''}">${v > 1 ? `
        <span class="badge">Most popular</span>` : ''}
        <h2>Team</h2>
        <p class="for">For growing teams</p>
        <p class="price"><b data-month="29" data-year="23">$29</b> a month</p>
        <ul>
          <li>Unlimited projects</li>
          <li>Answers within a day</li>
          <li>Detailed reports</li>
        </ul>
        <a class="button" href="#plans">Choose Team</a>
      </article>
      <article class="plan scale">
        <h2>Scale</h2>
        <p class="for">For larger companies</p>
        <p class="price"><b data-month="99" data-year="79">$99</b> a month</p>
        <ul>
          <li>Everything in Team</li>
          <li>One sign-in for everyone</li>
          <li>A person you can call</li>
        </ul>
        <a class="button" href="#plans">Talk to us</a>
      </article>
    </section>
    <section id="questions" class="questions">
      <h2>Good to know</h2>
      <details><summary>Can I change my plan later?</summary><p>Yes, at any time. You only pay the difference.</p></details>
      <details><summary>What happens when I stop paying?</summary><p>You go back to Starter and keep everything you made.</p></details>
    </section>
  </main>
  <script src="pricing.js"></script>
</body>
</html>
`

/** The first version has room for three plans side by side and nothing else: a phone shows one and a half. The app finds that. */
const COLUMNS = ['repeat(3, minmax(230px, 1fr))', 'repeat(auto-fit, minmax(230px, 1fr))'] as const

const css = (v: number): string => `:root {
  --ink: #1c2b30;
  --soft: #5d6b6e;
  --paper: #fbf8f3;
  --line: #e4ddd1;
  --accent: #c8502e;
  --sea: #1d5262;
}

* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.5 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }

nav { display: flex; align-items: center; gap: 26px; max-width: 1080px; margin: 0 auto; padding: 18px 28px; font-size: 14.5px; }
nav b { margin-right: auto; font-size: 17px; letter-spacing: -0.01em; }
nav a { color: var(--soft); text-decoration: none; }
nav a:hover { color: var(--ink); }
nav .cta { padding: 8px 16px; border-radius: 999px; background: var(--ink); color: #fff; }
nav .cta:hover { color: #fff; background: var(--sea); }

header { max-width: 1080px; margin: 0 auto; padding: ${v > 1 ? '0' : '40px'} 28px 0; text-align: center; }
header img { display: block; width: 100%; height: 250px; object-fit: cover; border-radius: 20px; margin-bottom: 34px; }
h1 { margin: 0 0 8px; font-family: Georgia, 'Times New Roman', serif; font-weight: 400; font-size: ${v > 1 ? '46px' : '34px'}; line-height: 1.1; letter-spacing: -0.02em; }
header p { margin: 0; color: var(--soft); font-size: 17px; }

.period { display: inline-flex; margin-top: 24px; padding: 4px; border-radius: 999px; background: #efe8dc; }
.period button { border: 0; border-radius: 999px; padding: 8px 18px; background: transparent; color: var(--soft); font: inherit; font-size: 14.5px; cursor: pointer; }
.period button[aria-pressed='true'] { background: #fff; color: var(--ink); box-shadow: 0 1px 3px rgb(28 43 48 / 0.16); }
.period span { color: #2b7a55; font-weight: 600; }

.plans { display: grid; grid-template-columns: ${COLUMNS[v > 1 ? 1 : 0]}; gap: 18px; max-width: 1080px; margin: 34px auto 0; padding: 0 28px; }
.plan { position: relative; display: flex; flex-direction: column; padding: 26px; border: 1px solid var(--line); border-radius: 18px; background: #fff; }
.plan h2 { margin: 0; font-size: 18px; }
.plan .for { margin: 2px 0 16px; color: var(--soft); font-size: 14.5px; }
.price { margin: 0; color: var(--soft); font-size: 14.5px; }
.price b { color: var(--ink); font-size: 40px; font-weight: 600; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.plan ul { margin: 16px 0 24px; padding: 0; list-style: none; font-size: 14.5px; }
.plan li { padding: 6px 0; border-top: 1px solid #f1ece2; }
.plan li:first-child { border-top: 0; }
.button { margin-top: auto; padding: 11px; border-radius: 11px; background: #f1ece2; color: var(--ink); font-weight: 600; font-size: 14.5px; text-align: center; text-decoration: none; }
.button:hover { background: #e8e0d2; }
${v > 1 ? `.popular { border-color: var(--sea); box-shadow: 0 18px 40px -22px rgb(29 82 98 / 0.55); }
.popular .button { background: var(--accent); color: #fff; }
.popular .button:hover { background: #ad4325; }
.badge { position: absolute; top: 24px; right: 22px; padding: 3px 10px; border-radius: 999px; background: #e3eef0; color: var(--sea); font-size: 12.5px; font-weight: 600; }
` : ''}
.questions { max-width: 1080px; margin: 44px auto 0; padding: 0 28px 64px; }
.questions h2 { margin: 0 0 10px; font-size: 18px; }
details { border-top: 1px solid var(--line); padding: 14px 0; }
summary { cursor: pointer; font-weight: 600; font-size: 15px; }
details p { margin: 8px 0 0; color: var(--soft); }
`

const SCRIPT = `// Prices by the month or by the year.
const monthly = document.getElementById('monthly')
const annual = document.getElementById('annual')

function show(year) {
  monthly.setAttribute('aria-pressed', String(!year))
  annual.setAttribute('aria-pressed', String(year))
  for (const price of document.querySelectorAll('.price b')) price.textContent = '$' + price.dataset[year ? 'year' : 'month']
}

monthly?.addEventListener('click', () => show(false))
annual?.addEventListener('click', () => show(true))
`

export interface SiteFile { file: string; content: string }

/** Words the person changed by pointing, by site: a newer version of the page keeps them. */
const reworded = new Map<string, [string, string][]>()

/** The files of one version, written to disk. The first is the page itself. What the person asked for in between stays. */
/** `write` false: only says what it would write, for a step that then writes each file itself (`putDemoFile`). */
export function writeDemoSite(cwd: string, version: 1 | 2, write = true): SiteFile[] {
  const dir = demoSiteDir(cwd)
  const files: SiteFile[] = [
    { file: path.join(dir, 'pricing.html'), content: page(version) },
    { file: path.join(dir, 'pricing.css'), content: css(version) },
    { file: path.join(dir, 'pricing.js'), content: SCRIPT },
    ...(version > 1 ? [{ file: path.join(dir, 'hero.svg'), content: HERO }] : []),
  ]
  fs.mkdirSync(dir, { recursive: true })
  if (version > 1) {
    const old = fs.existsSync(files[1].file) ? fs.readFileSync(files[1].file, 'utf8') : ''
    const asked = old.indexOf(ASKED)
    if (asked >= 0) files[1].content = `${files[1].content.trimEnd()}\n\n${old.slice(asked)}`
    for (const [was, now] of reworded.get(dir) || []) files[0].content = files[0].content.replace(was, () => now)
  } else reworded.delete(dir)
  // The page last: what it links to is there when it is read again. What did not change is not touched: nobody wrote it.
  if (write) for (const f of [...files].reverse()) putDemoFile(f)
  return files
}
export const putDemoFile = (f: SiteFile): void => { if (!fs.existsSync(f.file) || fs.readFileSync(f.file, 'utf8') !== f.content) fs.writeFileSync(f.file, f.content, 'utf8') }

/** With ENSEMBLE_DEMO_WRITES, in a project made for trying things: a step that says it wrote a file has really written it. */
export function landDemo(cwd: string, name: string, input: { file_path?: string; content?: string; old_string?: string; new_string?: string }): void {
  if (process.env.ENSEMBLE_DEMO_WRITES !== '1' || !input.file_path || demoSiteDir(cwd) !== path.join(cwd, 'site')) return
  const full = path.resolve(input.file_path)
  const rel = path.relative(cwd, full)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return
  const was = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null
  const now = name === 'Write' ? input.content : was?.includes(input.old_string || '\0') ? was.replace(input.old_string!, () => input.new_string || '') : undefined
  if (now === undefined) return
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, now, 'utf8')
}

/** Lets the plans stand below each other where there is no room beside. Null when they do already. */
export function fitDemoSite(cwd: string): { file: string; old: string; new: string; put(): void } | null {
  const file = path.join(demoSiteDir(cwd), 'pricing.css')
  const style = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const [old, fits] = COLUMNS.map((c) => `grid-template-columns: ${c};`)
  if (!style.includes(old)) return null
  return { file, old, new: fits, put: () => fs.writeFileSync(file, style.replace(old, () => fits), 'utf8') }
}

export const demoSitePage = (cwd: string): string => path.join(demoSiteDir(cwd), 'pricing.html')

export interface SiteEdit { file: string; old: string; new: string; said: string }
export interface SitePlan { page: string; cssFile: string; html: string; style: string; edits: SiteEdit[]; unsure: string[]; picture?: string; copies: { from: string; to: string }[] }

interface Mark { what: string; words: string; wants: string; selector: string; tried: [string, string][]; to?: string; from?: string; now: Record<string, string>; swap?: string; crop?: [number, number, number, number] }

/** Reads the block that goes to the agent (src/main/preview/marks.ts), the way a model would. */
export function readMarks(text: string): { file: string; marks: Mark[] } | null {
  const block = /<page-marks [^>]*file="([^"]+)"[^>]*>([^]*?)<\/page-marks>/.exec(text)
  if (!block) return null
  const marks = block[2].split(/\n(?=\d+\. )/).slice(1).map((part): Mark => {
    const get = (k: string): string => new RegExp(`\\n   ${k}: ([^\\n]+)`).exec(part)?.[1] || ''
    const head = /^\d+\. ([^\n"]*?)(?: "([^\n]*)")?(?:\n|$)/.exec(part)
    const crop = /from (\d+)% to (\d+)% across, from (\d+)% to (\d+)% down/.exec(get('Wants the picture cropped to a part of it'))
    const words = /\n {3}Wants the words (?:"([^\n]*?)" )?to read "([^\n]*)"/.exec(part)
    return {
      what: head?.[1]?.trim() || 'spot', words: head?.[2] || '', wants: /\n {3}Wants: ([^]*?)(?=\n {3}[A-Z][a-z]+(?:[ a-z]*):|\n {3}Wants |$)/.exec(part)?.[1]?.trim() || '', selector: get('Selector'),
      tried: get('Wants it to look as they tried it').split('; ').filter(Boolean).map((t) => { const m = /^([\w-]+) (?:.* → )?(.+)$/.exec(t); return [m?.[1] || '', m?.[2] || ''] as [string, string] }).filter(([p]) => p),
      from: words?.[1], to: words?.[2], swap: get('Wants this picture in its place') || undefined, crop: crop ? [Number(crop[1]), Number(crop[2]), Number(crop[3]), Number(crop[4])] : undefined,
      now: Object.fromEntries(get('Now').split('; ').slice(1).map((s) => { const i = s.indexOf(' '); return [s.slice(0, i), s.slice(i + 1)] })),
    }
  })
  return { file: block[1], marks }
}

const COLOURS: Record<string, string> = { red: '#c23b2e', orange: '#d9682b', yellow: '#e0b03a', green: '#2b7a55', teal: '#1f7a78', blue: '#2b5fb8', navy: '#1d3557', purple: '#6b4bb0', pink: '#c8527e', brown: '#7a5237', black: '#1b1a17', white: '#ffffff', grey: '#6b7280', gray: '#6b7280', sea: '#1d5262' }
const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const px = (v: string | undefined, by: number, d: number): string => `${Math.round((parseFloat(v || '') || d) * by)}px`

/** What a request in plain words asks of one spot, as styles or new words. Simple things only: this is a script, not a model. */
function understand(m: Mark): { styles: [string, string][]; to?: string; remove?: boolean } {
  const w = m.wants.toLowerCase()
  const styles: [string, string][] = [...m.tried]
  const has = (p: string): boolean => styles.some(([k]) => k === p)
  const add = (p: string, v: string): void => { if (!has(p)) styles.push([p, v]) }
  const to = m.to || /(?:say|read|to|call it|write|instead:?)\s*["“']([^"”]{1,120})["”']/i.exec(m.wants)?.[1]
  if (/\b(remove|delete|hide|get rid|take (it|this) (out|away))\b/.test(w)) return { styles: [], remove: true }
  const much = /\b(much|way|a lot|twice)\b/.test(w) ? 1.6 : 1.25
  if (/\b(bigger|larger|big|enlarge|increase)\b/.test(w)) {
    if (/picture|card|section|box/.test(m.what)) add(m.what === 'picture' ? 'height' : 'padding', m.what === 'picture' ? '340px' : px(m.now.padding, much, 26))
    else add('font-size', px(m.now['font-size'], much, 16))
    if (/button|link/.test(m.what)) add('padding', '16px 20px')
  }
  if (/\b(smaller|small|reduce|less big)\b/.test(w)) add(m.what === 'picture' ? 'height' : 'font-size', m.what === 'picture' ? '170px' : px(m.now['font-size'], 1 / much, 16))
  if (/\b(bold|bolder|stronger)\b/.test(w)) add('font-weight', '700')
  if (/\b(round|rounder|rounded)\b/.test(w)) add('border-radius', /button|link|badge/.test(m.what) ? '999px' : '28px')
  if (/\b(space|spacing|room|breathe|air)\b/.test(w)) add('padding', px(m.now.padding, 1.5, 24))
  const hex = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i.exec(m.wants)?.[0]
  const name = Object.keys(COLOURS).find((c) => new RegExp(`\\b${c}\\b`).test(w))
  if (hex || name) {
    const c = hex || COLOURS[name!]
    if (m.now['background-color'] && m.now['background-color'] !== 'transparent' && !/\b(text|words|letters)\b/.test(w)) {
      add('background-color', c)
      add('color', /white|yellow/.test(name || '') ? '#1b1a17' : '#ffffff')
    } else add('color', c)
  }
  return { styles, ...(to ? { to } : {}) }
}

const ASKED = '/* Asked for on the page */'

/** Makes the changes a message with marks asks for, in the site's own files. Null when the message is not about this site. */
export function planMarks(cwd: string, text: string, page = { file: demoSitePage(cwd), css: 'pricing.css' }): SitePlan | null {
  const read = readMarks(text)
  const file = page.file
  if (!read || path.relative(file, read.file) !== '' || !fs.existsSync(file)) return null
  const cssFile = path.join(path.dirname(file), page.css)
  let html = fs.readFileSync(file, 'utf8')
  let style = fs.readFileSync(cssFile, 'utf8')
  const edits: SiteEdit[] = []
  const unsure: string[] = []
  const copies: SitePlan['copies'] = []
  let picture: string | undefined
  for (const m of read.marks) {
    const name = `the ${m.what}${m.words ? ` “${m.words.length > 32 ? `${m.words.slice(0, 31).trimEnd()}…` : m.words}”` : ''}`
    const want = understand(m)
    let did = false
    if (m.what === 'picture') {
      const heroFile = path.join(path.dirname(file), 'hero.svg')
      const row = html.split('\n').find((l) => /<img /.test(l))
      if (m.swap && row && PICTURE.test(m.swap) && fs.existsSync(m.swap)) {
        const to = path.basename(m.swap).replace(/[^\w.-]+/g, '-')
        const next = row.replace(/src="[^"]*"/, () => `src="${to}"`).replace(/alt="[^"]*"/, 'alt=""')
        if (path.relative(m.swap, path.join(path.dirname(file), to)) !== '') copies.push({ from: m.swap, to: path.join(path.dirname(file), to) })
        html = html.replace(row, () => next)
        edits.push({ file, old: row.trim(), new: next.trim(), said: `the picture at the top is ${to} now` })
        did = true
      }
      const drawn = !m.swap && m.wants && row?.includes('hero.svg') && fs.existsSync(heroFile) ? repaint(picture || fs.readFileSync(heroFile, 'utf8'), m.wants) : null
      if (drawn) {
        const was = (picture || fs.readFileSync(heroFile, 'utf8')).split('\n')
        const now = drawn.svg.split('\n')
        const i = now.findIndex((l, n) => l !== was[n])
        picture = drawn.svg
        if (i >= 0) edits.push({ file: heroFile, old: was[i], new: now[i], said: drawn.said })
        did = i >= 0
        want.styles = want.styles.filter(([p]) => p !== 'color' && p !== 'background-color')
      }
      if (m.crop) {
        const [l, r, t, b] = m.crop
        want.styles.push(['object-view-box', `inset(${t}% ${100 - r}% ${100 - b}% ${l}%)`])
      }
    }
    if (want.to) {
      const old = [m.from, m.words].filter((s): s is string => !!s).map(escape).find((s) => html.includes(`>${s}<`) || html.includes(s))
      if (old) {
        // What is seen: the same words in the page's title are the tab's.
        const rows = html.split('\n').filter((l) => !l.startsWith('<title>'))
        const row = rows.find((l) => l.includes(`>${old}<`)) || rows.find((l) => l.includes(old)) || ''
        const next = row.replace(old, () => escape(want.to!))
        html = html.replace(row, () => next)
        reworded.set(path.dirname(file), [...(reworded.get(path.dirname(file)) || []), [`>${old}<`, `>${escape(want.to)}<`]])
        edits.push({ file, old: row.trim(), new: next.trim(), said: `${name} now reads “${want.to}”` })
        did = true
      }
    }
    if ((want.styles.length || want.remove) && m.selector && !/[{}]/.test(m.selector)) {
      const list = want.remove ? [['display', 'none'] as [string, string]] : want.styles
      const rule = `${m.selector} { ${list.map(([p, v]) => `${p}: ${v};`).join(' ')} }`
      const before = style.includes(ASKED) ? ASKED : style.trimEnd().split('\n').pop()!
      const after = style.includes(ASKED) ? `${ASKED}\n${rule}` : `${before}\n\n${ASKED}\n${rule}`
      // A newer wish for the same spot stands last, so it wins.
      style = style.includes(ASKED) ? `${style.trimEnd()}\n${rule}\n` : `${style.trimEnd()}\n\n${ASKED}\n${rule}\n`
      edits.push({ file: cssFile, old: before, new: after, said: want.remove ? `${name} is gone` : `${name}: ${list.map(([p, v]) => (p === 'object-view-box' ? 'only the part you kept shows' : `${p.replace(/-/g, ' ')} ${v}`)).join(', ')}` })
      did = true
    }
    if (!did) unsure.push(m.wants || name)
  }
  return { page: file, cssFile, html, style, edits, unsure, picture, copies }
}

/** Writes what planMarks worked out. */
export function applyMarks(p: SitePlan): void {
  for (const c of p.copies) fs.copyFileSync(c.from, c.to)
  if (p.picture) fs.writeFileSync(path.join(path.dirname(p.page), 'hero.svg'), p.picture, 'utf8')
  fs.writeFileSync(p.cssFile, p.style, 'utf8')
  if (p.html !== fs.readFileSync(p.page, 'utf8')) fs.writeFileSync(p.page, p.html, 'utf8')
}
