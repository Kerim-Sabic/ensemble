import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import type { Account, Chat, Task } from '../../src/shared/types'
import { picturePathsIn } from '../../src/shared/links'

// Picture work. Kerim, 2026-11-29: "image gen is bad". Read from his chats: the image agent was
// briefed with paths to reference pictures it never saw (a path in words is not a picture), picture
// work could move to an account that cannot make pictures, and finished pictures were enlarged by
// resizing. These checks hold the engine's part; the briefing's part is checked by its words.
export default async function images(c: Ctx): Promise<void> {
  const { check, same, hub } = c

  // ── finding the pictures a brief names ──
  same('drive paths with either slash, in order, each once', picturePathsIn('Match C:\\Users\\ana\\refs\\front.jpg and C:/Users/ana/refs/side.PNG, then front again: C:\\Users\\ana\\refs\\front.jpg'), ['C:\\Users\\ana\\refs\\front.jpg', 'C:/Users/ana/refs/side.PNG'])
  same('a path with spaces, in backticks, and a file link', picturePathsIn('Use `C:\\Users\\ana\\My Refs\\pino 1.jpeg` and file:///C:/Users/ana/shots/hero%20v2.webp'), ['C:\\Users\\ana\\My Refs\\pino 1.jpeg', 'C:/Users/ana/shots/hero v2.webp'])
  same('full paths on a Mac or Linux, with spaces and as a file link; a web address and and/or are not paths', picturePathsIn('Front: /Users/ana/refs/front.jpg. Side: /home/ana/My Refs/side view.png, file:///Users/ana/shots/hero%20v2.webp, https://example.com/a/b.png, and/or thing.png, ~/rel.png'), ['/Users/ana/refs/front.jpg', '/home/ana/My Refs/side view.png', '/Users/ana/shots/hero v2.webp'])
  same('in a Markdown link or parentheses', picturePathsIn('see [the board](C:/x/board.png) (C:/x/side.png)'), ['C:/x/board.png', 'C:/x/side.png'])
  same('not a picture, a web picture, or a word that ends like one', picturePathsIn('C:/x/notes.md, https://example.com/a.png, image.png alone, C:/x/a.png.txt'), [])
  same('at most the number asked for', picturePathsIn(Array.from({ length: 12 }, (_, i) => `C:/r/${i}.png`).join(' '), 8).length, 8)

  // ── only pictures that are really there go with the task ──
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-images-'))
  try {
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const put = (name: string): string => {
      const p = path.join(dir, name)
      fs.writeFileSync(p, png)
      return p
    }
    const front = put('front.jpg')
    const side = put('side view.png')
    const H = hub as unknown as { picturesFor(text: string): string[]; assign(chat: Chat, from: Account, a: { to: string; title: string; brief: string }): string; tasksOf(id: string): Task[] }
    same('pictures that exist are kept; a missing one is left out', H.picturesFor(`Front: ${front}. Side: ${side}. Old: ${path.join(dir, 'gone.png')}`), [front, side])

    // ── a picture task to the ChatGPT teammate carries its references as images ──
    const gpt = hub.accounts.accounts.find((a) => a.provider === 'chatgpt' && a.enabled && !a.spawned)
    if (!gpt) throw new Error('the demo team has no ChatGPT account')
    const chat = hub.createChat({ cwd: c.work })
    const sent: { text: string; images?: string[] }[] = []
    const s = hub.session(chat, gpt) as unknown as { enqueue(p: { text: string; images?: string[] }): void }
    const real = s.enqueue.bind(s)
    s.enqueue = (p) => {
      sent.push({ text: p.text, images: p.images })
    }
    try {
      const r = H.assign(chat, c.lead, { to: gpt.name, title: 'Render the pavilion like the photos', brief: `Make a photoreal render of the pavilion. Match the real building in ${front} (entrance on the left) and ${side}.` })
      check('the task was handed out', /^Task t\d+/.test(r), r)
      const p = sent.at(-1)
      same('both reference pictures go with it, in the order the brief names them', p?.images, [front, side])
      check('and the agent is told which is which, by number', /Image 1: front\.jpg; Image 2: side view\.png/.test(p?.text || ''), (p?.text || '').slice(-400))
      sent.length = 0
      H.assign(chat, c.lead, { to: gpt.name, title: 'Write the alt text', brief: 'Write alt text for the hero. No pictures named here.' })
      check('a brief that names no picture sends none', sent.length === 1 && !sent[0].images, JSON.stringify(sent.map((x) => x.images)))
    } finally {
      s.enqueue = real
      for (const t of H.tasksOf(chat.id)) if (t.status === 'running' || t.status === 'queued') t.status = 'cancelled'
    }
    const claude = hub.accounts.accounts.find((a) => a.provider === 'claude' && a.enabled && !a.spawned && a.id !== c.leadId)
    if (claude) {
      const chat2 = hub.createChat({ cwd: c.work })
      const cs = hub.session(chat2, claude) as unknown as { enqueue(p: { text: string; images?: string[] }): void }
      const real2 = cs.enqueue.bind(cs)
      const got: { images?: string[] }[] = []
      cs.enqueue = (p) => void got.push({ images: p.images })
      try {
        H.assign(chat2, c.lead, { to: claude.name, title: 'Build the page around the hero', brief: `Use ${front} as the hero.` })
        check('a Claude teammate gets the path in words (it opens files itself), not an attached image', got.length === 1 && !got[0].images, JSON.stringify(got))
      } finally {
        cs.enqueue = real2
        for (const t of H.tasksOf(chat2.id)) if (t.status === 'running' || t.status === 'queued') t.status = 'cancelled'
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }

  // ── the briefing ──
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'prompts.ts'), 'utf8')
  check('the image agent is told to make variations, open each, judge against the references and refine one change at a time', /Make 3 or 4 variations/.test(src) && /Open every result and judge it against the brief and the references/.test(src) && /Change one thing at a time/.test(src))
  check('it is told that a picture named only by its path is not seen until opened', /not seen until you open it \(view_image\)/.test(src))
  check('it is told never to enlarge a finished picture by resizing', /Never enlarge a finished picture by resizing it/.test(src))
  check('whoever briefs it is told not to substitute a drawing or a render when it is out of allowance', /Do not substitute a drawing, a 3D render or a screenshot/.test(src))
  const skill = fs.readFileSync(path.join(process.cwd(), 'resources', 'skills', 'image-direction', 'SKILL.md'), 'utf8')
  check('the curated image skill ships, in the library shape (name, description, status, origin, sources)', /^---\r?\nname: image-direction\r?\ndescription: .+\r?\nstatus: active\r?\n[\s\S]*origin: curated[\s\S]*sources:\r?\n {2}- "/.test(skill) && skill.split('\n').length < 300)
}
