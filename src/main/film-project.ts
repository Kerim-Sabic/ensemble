import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { filmBrief, formats, parseIdea, storyboard, type FilmIdea } from '../shared/director'
import { cameraNotes, cinemaPlan } from '../shared/cinema'

// Fixed scene programs. The only user string in a program is the title, encoded as
// text nodes, then as a JS string. Never interpolate a brief, path or tool output.
const focus = `
  const lens = f.group({ y: 86, z: 470, rotateY: -63, rotateX: 16, scale: 1.6 })
  lens.to({ z: 0, rotateY: 0, rotateX: 0, scale: 1 }, { at: 0, over: 2.05, ease: 'inOut3' })
  const colors = ['#ff5327', '#ffac67', '#fb552a', '#ffd09a', '#f66b33']
  colors.forEach((color, i) => {
    const ring = f.mesh({ type: 'torus', radius: 92 + i * 39, tube: i % 2 ? 6 : 14 }, {
      parent: lens, rotateY: 33 - i * 23, rotateX: -68 + i * 19, color,
      lit: { roughness: 0.25, metalness: 0.36 }
    })
    ring.to({ rotateX: 0, rotateY: 0 }, { at: 0.12 * i, over: 1.65, ease: 'inOut3' })
  })
  f.mesh({ type: 'sphere', radius: 53 }, { parent: lens, color: '#ffb070',
    lit: { roughness: 0.16, metalness: 0.19 } })
`
const layers = `
  const stack = f.group({ y: 94, rotateX: -12, rotateY: 52, rotateZ: -17 })
  stack.to({ rotateX: -31, rotateY: 29, rotateZ: -8 }, { at: 0, over: 2.3, ease: 'inOut3' })
  const colors = ['#182355', '#5135db', '#3760ea', '#559bff', '#75e1c2']
  colors.forEach((color, i) => {
    const sheet = f.mesh({ type: 'box', size: [330, 334, 24], radius: 12 }, {
      parent: stack, color, x: (i % 2 ? -1 : 1) * (520 + i * 99), y: 310 - i * 160,
      z: (i - 2) * 61, rotateZ: i * 23, lit: { roughness: 0.36, metalness: 0.08 }
    })
    sheet.to({ x: (i - 2) * 38, y: (i - 2) * 19, rotateZ: (2 - i) * 6 },
      { at: i * 0.18, over: 1.2, ease: 'inOut3' })
  })
`

function opening(idea: FilmIdea, dark: boolean) {
  const title = idea.title.trim()
  const safe = Array.from(title, c => '&#' + c.codePointAt(0) + ';').join('')
  const size = formats[idea.format]
  const width = size[0] - 156
  const em = Array.from(title).reduce((sum, c) => sum + (/[a-z0-9 .-]/.test(c) && c !== 'w' ? 0.68 : 1.12), 0)
  const font = Math.min(96, Math.floor(width / em))
  const html = JSON.stringify('<div class="label">' + safe + '</div>')
  return `import { film } from 'kinema'

export default film({ size: ${JSON.stringify(size)}, fps: ${idea.fps}, duration: 4,
  look: { background: '${dark ? '#10101a' : '#f4f2eb'}', tone: 'neutral' }
}, f => {
  f.light('key', { pos: [-800, 980, 1450], intensity: 1.1 })
  f.light('rim', { pos: [1150, 390, -700], intensity: 1.4 })
${dark ? focus : layers}
  const title = f.surface({ size: [${width}, 160], html: ${html},
    css: '.label{display:grid;place-items:center;width:100%;height:100%;font:600 ${font}px/1.1 "Segoe UI",sans-serif;color:${dark ? '#ffefe3' : '#111b38'};letter-spacing:-.04em;white-space:nowrap}',
    y: -296, opacity: 0 })
  title.to({ y: -258, opacity: 1 }, { at: 1.68, over: 0.74, ease: 'out3' })
})
`
}

export async function saveFilmProject(parent: string, input: unknown): Promise<string> {
  const idea = parseIdea(input)
  if (!idea?.title.trim() || !idea.brief.trim()) throw new Error('Add a film name and a brief first.')
  const files = {
    'brief.md': filmBrief(idea) + '\n\n## Opening studies\n\nTwo optional four-second silent motion studies. They explore the title treatment. The full film still needs its own footage, proof and final mix.\n\nWith Kinema available, run these from this folder. Use a fresh output name for each revision.\n\n```sh\nkinema render focus.film.ts -o focus-01.mp4 --no-audio --decode-check\nkinema render layers.film.ts -o layers-01.mp4 --no-audio --decode-check\n```\n',
    'timeline.json': JSON.stringify({ ...idea, size: formats[idea.format], units: 'frames, exclusive end', beats: storyboard(idea), camera: cinemaPlan(idea) }, null, 2) + '\n',
    'focus.film.ts': opening(idea, true),
    'layers.film.ts': opening(idea, false),
  }
  files['brief.md'] += '\n## ' + cameraNotes(idea) + '\n'
  const folder = await mkdtemp(join(parent, 'Film-'))
  for (const [name, body] of Object.entries(files)) await writeFile(join(folder, name), body, { flag: 'wx' })
  return folder
}
