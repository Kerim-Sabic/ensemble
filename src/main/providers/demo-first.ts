// The scripted team's answer to a new person's first request (src/shared/first.ts): a real page, written beforehand, that
// says so at its top. A sentence it has nothing for gets the truth, never a page about something else.
import fs from 'node:fs'
import path from 'node:path'
import { exampleFor, type FirstExample } from '../../shared/first'
import { besideDir } from './demo-site'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const CSS = `:root { color-scheme: light; }
body { margin: 0; background: #f6f3ec; color: #24211b; font: 17px/1.6 Georgia, 'Times New Roman', serif; }
.note { margin: 0; padding: 10px 24px; background: #24211b; color: #f6f3ec; font: 13px/1.4 'Segoe UI', system-ui, sans-serif; }
main { max-width: 620px; margin: 0 auto; padding: 56px 28px 72px; }
h1 { margin: 0 0 6px; font-size: 40px; line-height: 1.1; letter-spacing: -0.02em; }
.lede { margin: 0 0 34px; color: #6d6658; }
h2 { margin: 34px 0 10px; font: 600 14px/1.3 'Segoe UI', system-ui, sans-serif; }
main p { margin: 0 0 14px; }
@media print { .note { display: none; } body { background: #fff; } }
`

export const firstPage = (cwd: string): string => path.join(besideDir(cwd), 'first', 'index.html')

export function firstHtml(x: FirstExample): string {
  const body = x.parts.flatMap((p) => [...(p.head ? [`<h2>${esc(p.head)}</h2>`] : []), ...p.lines.map((l) => `<p>${esc(l)}</p>`)])
  return ['<!doctype html>', '<html lang="en">', '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">', `<title>${esc(x.title)}</title>`,
    '<link rel="stylesheet" href="page.css">', '<div class="note">Example. Written beforehand for the demo, not made by an AI just now.</div>', '<main>',
    `<h1>${esc(x.title)}</h1>`, `<p class="lede">${esc(x.lede)}</p>`, ...body, '</main>', '</html>', ''].join('\n')
}

/** Writes the page for this sentence. Null when nothing was prepared for it. */
export function writeFirst(cwd: string, text: string): { file: string; html: string; example: FirstExample } | null {
  const example = exampleFor(text)
  if (!example) return null
  const file = firstPage(cwd)
  const html = firstHtml(example)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(path.join(path.dirname(file), 'page.css'), CSS, 'utf8')
  fs.writeFileSync(file, html, 'utf8')
  return { file, html, example }
}
