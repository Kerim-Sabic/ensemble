// What a person sees of a page or a document as it is drawn: its words with their looks, its pictures, its frames and
// colours, in reading order. Never the source: a file that was only written differently gives the same answer.
//
// `snap` is handed to a page as text (main/preview/differ.ts) and runs on a document in the app's own window as it is, so
// it uses nothing from outside itself.

// The main process knows no page: here everything of one is taken as it comes.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const document: any, window: any, performance: { now(): number }
declare const Image: any, MutationObserver: any
type Element = any
type Text = any

/** One thing that is seen. `p` leads to its element from the top: the number of each child on the way. */
export interface Atom {
  /** t: words. p: a picture. c: something to fill in or choose. */
  k: 't' | 'p' | 'c'
  p: string
  /** Its words, or what is known of the picture. */
  s: string
  x: number; y: number; w: number; h: number
  /** How the words look, stretch by stretch: how many signs, and the looks. */
  c?: [number, string][]
  /** The stretches of its line that are elements of their own: words, element, looks. */
  e?: [string, string, string][]
  /** Tag and class, only to tell which of two things is meant. */
  n: string
  /** A picture: what its size is meant to be, and the width it could have. */
  d?: string
  r?: number
  /** The part of its element's words it begins with, when an element holds several. */
  i?: number
}

/** A part with looks of its own (a ground, a line around it), or one that lays out others. */
export interface Part {
  p: string
  n: string
  x: number; y: number; w: number; h: number
  /** The atoms in it: from, to. */
  a: [number, number]
  /** Its ground, lines, corners and shadow; nothing where it looks like what it lies on. */
  bg?: string; line?: string; round?: string; shade?: string
  /** Its corners as they are meant: how round they can be follows from how high it is. */
  corner?: number
  pad: string
  /** Meant sizes. */
  d: string
  /** Things beside each other in its first row, and how many there are. */
  cols?: number; of?: number; gap?: string
}

export interface Snap { atoms: Atom[]; parts: Part[]; w: number; h: number; /** More than was read. */ cut?: boolean }

export interface SnapFor { most?: number; /** Go down the page once and bring movements to their end first. */ settle?: boolean }

export async function snap(root: Element | null, o: SnapFor = {}): Promise<Snap> {
  const D = document, W = window, most = o.most || 12_000
  // Out of sight a page's own time runs faster (main/preview/both.ts): what is waited for here is time as it is.
  const own = W.__own || {}, later: (f: () => void, ms: number) => unknown = own.later || setTimeout, clock: () => number = own.clock || (() => performance.now()), frame: (f: () => void) => unknown = own.frame || W.requestAnimationFrame?.bind(W)
  const rest = (ms: number): Promise<void> => new Promise((r) => later(r as () => void, ms))
  const top = root || D.body
  const atoms: Atom[] = [], parts: Part[] = []
  if (!top) return { atoms, parts, w: 0, h: 0 }
  const still = (): void => {
    for (const a of D.getAnimations?.() || []) {
      try {
        const end = Number(a.effect?.getComputedTiming().endTime)
        if (Number.isFinite(end)) a.finish()
        else { a.pause(); a.currentTime = 0 }
      } catch { /* one that cannot be ended stays as it is */ }
    }
  }
  if (o.settle) {
    await Promise.race([Promise.all([D.fonts?.ready, ...[...D.images].slice(0, 80).map((i: any) => { i.loading = 'eager'; return i.complete ? 0 : i.decode().catch(() => 0) })]), rest(900)])
    // What comes in when it is reached is there after one walk down.
    const s = D.scrollingElement || D.documentElement, was = D.documentElement.style.scrollBehavior
    if (s.scrollHeight > W.innerHeight + 8 && own.scrolls !== false) {
      D.documentElement.style.scrollBehavior = 'auto'
      for (let y = W.innerHeight * 0.8, n = 0; y < s.scrollHeight && n < 14; y += W.innerHeight * 0.8, n++) { W.scrollTo(0, y); await Promise.race([new Promise((r) => frame(() => frame(r as () => void))), rest(40)]) }
      W.scrollTo(0, 0)
      D.documentElement.style.scrollBehavior = was
      await rest(30)
    }
    still()
    // Figures that count up and lists that are filled come to rest first.
    const from = clock()
    let changed = from
    const eye = new MutationObserver(() => { changed = clock() })
    eye.observe(D.documentElement, { subtree: true, childList: true, characterData: true, attributes: true })
    await rest(50)
    while (clock() - from < 1_800 && (clock() - changed < 100 || (own.waits > 0 && clock() - from < 400))) await rest(20)
    eye.disconnect()
    still()
    await rest(16)
  }
  const X = root ? -root.getBoundingClientRect().left : W.scrollX, Y = root ? -root.getBoundingClientRect().top : W.scrollY
  const num = (v: string): number => Math.round((parseFloat(v) || 0) * 10) / 10
  const canvas = D.createElement('canvas')
  canvas.width = canvas.height = 1
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  const colours = new Map<string, number[]>()
  /** Any way of writing a colour as red, green, blue and how solid it is. */
  const rgba = (c: string): number[] => {
    let v = colours.get(c)
    if (v) return v
    const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(c)
    if (m) v = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
    else if (pen) { pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#000'; pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], Math.round(d[3] / 2.55) / 100] }
    else v = [0, 0, 0, 0]
    colours.set(c, v)
    return v
  }
  const over = (c: number[], g: number[]): number[] => (c[3] >= 1 ? c : [0, 1, 2].map((i) => Math.round(c[i] * c[3] + g[i] * (1 - c[3]))).concat(1))
  const hex = (c: number[]): string => '#' + c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')
  const far = (a: number[], b: number[]): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
  /** A few dots of a picture: the same file with something else in it is known by them. */
  const prints = new Map<string, string>()
  const dots = (i: any): string => {
    try {
      const c = D.createElement('canvas')
      c.width = c.height = 8
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 8, 8)
      g.imageSmoothingQuality = 'high'
      g.drawImage(i, 0, 0, 8, 8)
      const d = g.getImageData(0, 0, 8, 8).data
      let s = ''
      for (let k = 0; k < d.length; k += 4) s += String.fromCharCode(48 + (d[k] >> 3), 48 + (d[k + 1] >> 3), 48 + (d[k + 2] >> 3))
      return s
    } catch { return '' }
  }
  const image = async (src: string): Promise<string> => {
    let v = prints.get(src)
    if (v !== undefined) return v
    const i = new Image()
    i.src = src
    await Promise.race([i.decode().catch(() => 0), rest(400)])
    v = i.naturalWidth ? dots(i) || src.split('/').pop()!.slice(0, 80) : 'none'
    prints.set(src, v)
    return v
  }
  const drawn = (svg: Element): string => {
    const out: string[] = []
    for (const e of svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,text,use,image')) {
      if (out.length > 60) break
      if (e.closest('defs,clipPath,mask,symbol')) continue
      const s = W.getComputedStyle(e)
      if (s.display === 'none') continue
      let b: { x: number; y: number; width: number; height: number } = { x: 0, y: 0, width: 0, height: 0 }
      try { b = e.getBBox() } catch { /* not drawn */ }
      const shape = (e.getAttribute('d') || e.getAttribute('points') || (e.localName === 'text' ? e.textContent || '' : '')).replace(/([a-z])/gi, ' $1 ').replace(/,/g, ' ').replace(/(\d)-/g, '$1 -').replace(/\s+/g, ' ').trim()
      out.push([[b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2) / 2).join(' '), s.fill === 'none' ? '' : hex(rgba(s.fill)), s.stroke === 'none' ? '' : hex(rgba(s.stroke)) + num(s.strokeWidth), shape.length > 60 ? shape.length + shape.slice(0, 30) + shape.slice(-20) : shape].join('/'))
    }
    return out.join(';').slice(0, 2_000)
  }
  const meant = (e: Element, names: string[]): string => {
    const m = e.computedStyleMap?.()
    return names.map((n) => { try { return String(m?.get(n) ?? '') } catch { return '' } }).join('|')
  }
  const name = (e: Element): string => `${e.localName}.${(e.getAttribute('class') || '').trim().split(/\s+/).slice(0, 3).join('.')}`.slice(0, 80)
  interface In { path: string; ground: number[]; clip: [number, number, number, number]; look?: string }
  const INNER = /^(inline|contents|ruby|ruby-text)$/, SKIP = /^(script|style|noscript|template|head|title|meta|link|br|wbr|option|optgroup|datalist|param|source|track)$/
  const jobs: Promise<void>[] = []
  const looks = (s: any, ground: number[]): string => {
    const line = s.textDecorationLine === 'none' ? '' : s.textDecorationLine
    const own = rgba(s.backgroundColor)
    const ink = rgba(s.color)
    return [hex(ink) + (ink[3] < 0.99 ? ` ${ink[3]}` : ''), num(s.fontSize), s.fontWeight, s.fontStyle === 'normal' ? '' : s.fontStyle, line, s.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase(), INNER.test(s.display) && own[3] > 0.02 ? hex(over(own, ground)) : '', s.textTransform === 'capitalize' ? 'capitalize' : '', s.webkitTextFillColor !== s.color ? 'fill' : ''].join('|')
  }

  const go = (e: Element, from: In): void => {
    if (atoms.length >= most || SKIP.test(e.localName)) return
    const s = W.getComputedStyle(e)
    if (s.display === 'none' || s.contentVisibility === 'hidden' || Number(s.opacity) < 0.04) return
    const r = e.getBoundingClientRect()
    const box = { x: Math.round((r.left + X) * 10) / 10, y: Math.round((r.top + Y) * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }
    const clear = s.visibility === 'visible'
    let clip = from.clip
    // What a part hides at its edge is not seen; what can be scrolled to is.
    if (/hidden|clip/.test(s.overflowX + s.overflowY) && e !== D.body && e !== D.documentElement) clip = [Math.max(clip[0], box.x), Math.max(clip[1], box.y), Math.min(clip[2], box.x + box.w), Math.min(clip[3], box.y + box.h)]
    const sees = (b: { x: number; y: number; w: number; h: number }): boolean => b.w > 1 && b.h > 1 && Math.min(b.x + b.w, clip[2]) - Math.max(b.x, clip[0]) > 1 && Math.min(b.y + b.h, clip[3]) - Math.max(b.y, clip[1]) > 1
    const first = atoms.length
    // In a document a remark for whoever writes it stands as it is; it is not meant to be read.
    const put = (a: Omit<Atom, 'p' | 'n'>): Atom | null => { if (!sees(a) || (root && /^<!--.*-->$/.test(a.s))) return null; const one: Atom = { ...a, p: from.path, n: name(e) }; atoms.push(one); return one }

    // Its own looks, against what it lies on.
    let ground = from.ground
    const own = rgba(s.backgroundColor), fill = s.backgroundImage
    const part: Part = { p: from.path, n: name(e), ...box, a: [first, first], pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(num).join(' '), d: meant(e, ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'flex-basis', 'aspect-ratio']) }
    if (!INNER.test(s.display)) {
      if (own[3] > 0.02) { const g = over(own, ground); if (far(g, ground) > 5) part.bg = hex(g); ground = g }
      if (fill !== 'none') {
        const url = /url\("?([^")]+)"?\)/.exec(fill)
        const flat = fill.replace(/url\([^)]*\)/g, 'url').replace(/rgba?\([^)]*\)/g, (c: string) => { const v = rgba(c); return hex(v) + Math.round(v[3] * 20) })
        part.bg = `${part.bg || ''} ${flat}`
        if (url && clear) jobs.push(image(url[1]).then((v) => { part.bg += ' ' + v }))
      }
      const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((k) => { const w = num(s[`border${k}Width`]), st = s[`border${k}Style`], c = rgba(s[`border${k}Color`]); return w && st !== 'none' && st !== 'hidden' && c[3] > 0.02 && far(over(c, from.ground), from.ground) > 5 ? `${w} ${st} ${hex(over(c, from.ground))}` : '' })
      if (sides.some(Boolean)) part.line = sides.every((v) => v === sides[0]) ? sides[0] : sides.join(', ')
      const cast = s.boxShadow === 'none' ? '' : s.boxShadow.replace(/rgba?\([^)]*\)/g, (c: string) => { const v = rgba(c); return v[3] < 0.02 ? 'none' : hex(v) + Math.round(v[3] * 20) })
      if (cast && !/^none/.test(cast)) part.shade = cast
      if (part.bg || part.line || part.shade) { const round = num(s.borderTopLeftRadius); part.corner = round; part.round = String(Math.min(round, Math.round(Math.min(box.w, box.h) / 2))) }
    }
    if (Number(s.opacity) < 0.95) part.round = `${part.round || ''} seen ${Math.round(Number(s.opacity) * 20) * 5} %`
    const next: In = { path: from.path, ground, clip }

    const tag = e.localName, still = (): void => { part.a[1] = atoms.length; if (clear && sees(box) && (part.bg || part.line || part.shade || part.round)) parts.push(part) }
    if (tag === 'img' || tag === 'video' || tag === 'canvas' || tag === 'svg' || tag === 'iframe' || tag === 'object' || tag === 'embed') {
      const held = e.parentElement?.clientWidth || 0
      if (clear) {
        const a = put({ k: 'p', s: '', ...box, d: meant(e, ['width', 'height', 'max-width', 'max-height', 'object-fit']), r: held })
        if (a) {
          if (tag === 'img') { const i = e; a.s = i.complete && i.naturalWidth ? 'i' + (dots(i) || (i.currentSrc || i.src).split('/').pop()!.slice(0, 80)) : 'none ' + (i.alt || '') }
          else if (tag === 'canvas') a.s = 'c' + dots(e)
          else if (tag === 'svg') a.s = 's' + drawn(e)
          else a.s = tag + (e.currentSrc || e.src || '').split('/').pop()!.slice(0, 80)
        }
      }
      return still()
    }
    if (/^(input|textarea|select|progress|meter)$/.test(tag)) {
      const i = e
      if (clear && i.type !== 'hidden') put({ k: 'c', ...box, s: tag === 'select' ? `${e.selectedOptions[0]?.text || ''}` : /^(checkbox|radio)$/.test(i.type) ? `${i.type} ${i.checked ? 'on' : 'off'}` : i.type === 'password' ? 'password' : `${i.value || i.placeholder || ''}`, c: [[1, looks(s, ground)]] })
      return still()
    }
    for (const w of ['::before', '::after'] as const) {
      const q = W.getComputedStyle(e, w)
      const m = /^"((?:[^"\\]|\\.)*)"$/.exec(q.content)
      if (!m || q.display === 'none') continue
      const words = m[1].replace(/\\"/g, '"').trim(), shade = rgba(q.backgroundColor)
      if (words && clear) put({ k: 't', s: words, ...box, c: [[words.length, looks(q, ground)]], i: w === '::before' ? -1 : -2 })
      else if (shade[3] > 0.02 && num(q.width) > 0 && num(q.height) > 0) part.shade = `${part.shade || ''} ${w} ${hex(over(shade, ground))}`
    }

    // Words that run on in one line belong together, whatever tags stand between them.
    let words = '', kinds: [number, string][] = [], nodes: Text[] = [], n = 0, runs: [string, string, string][] = []
    const pre = /^(pre|break-spaces)/.test(s.whiteSpace)
    const flush = (): void => {
      const text = words.replace(/\s+/g, ' ').trim()
      if (text && nodes.length) {
        const g = D.createRange()
        g.setStart(nodes[0], 0)
        g.setEnd(nodes[nodes.length - 1], nodes[nodes.length - 1].data.length)
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
        for (const q of g.getClientRects()) if (q.width > 0.5) { x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom) }
        const looksNow: [number, string][] = []
        for (const [l, k] of kinds) { const last = looksNow[looksNow.length - 1]; if (last && last[1] === k) last[0] += l; else if (l) looksNow.push([l, k]) }
        if (x1 > x0) put({ k: 't', s: text, x: Math.round((x0 + X) * 10) / 10, y: Math.round((y0 + Y) * 10) / 10, w: Math.round((x1 - x0) * 10) / 10, h: Math.round((y1 - y0) * 10) / 10, c: looksNow, ...(runs.length > 1 ? { e: runs.map(([t, p, l]) => [t.replace(/\s+/g, ' ').trim(), p, l]) } : {}), ...(n ? { i: n } : {}) })
        n++
      }
      words = ''; kinds = []; nodes = []; runs = []
    }
    const read = (host: Element, hs: any, inline: boolean, at: In): void => {
      const look = looks(hs, at.ground)
      let k = 0
      const kids = host.shadowRoot ? [...host.shadowRoot.childNodes] : [...host.childNodes]
      for (const c of kids) {
        if (c.nodeType === 3) {
          const raw = (c as Text).data, t = hs.textTransform === 'uppercase' ? raw.toUpperCase() : hs.textTransform === 'lowercase' ? raw.toLowerCase() : raw
          if (hs.visibility !== 'visible') continue
          if (pre && t.includes('\n')) {
            // Lines that stand as they are: each is a thing of its own.
            let from2 = 0
            for (const l of t.split('\n')) { if (l.trim()) lines(c as Text, from2, l, look); from2 += l.length + 1 }
            continue
          }
          if (t.trim()) nodes.push(c as Text)
          if (t.trim() || words) { words += t; kinds.push([t.trim().length, look]) }
          if (t.trim()) runs.push([t, at.path, look])
        } else if (c.nodeType === 1) {
          k++
          const e2 = c as Element, tag2 = e2.localName
          if (tag2 === 'br') { words += ' '; continue }
          if (SKIP.test(tag2)) continue
          const s2 = W.getComputedStyle(e2), path = `${at.path}${at.path ? '.' : ''}${k}`
          if (s2.display === 'none') continue
          if (INNER.test(s2.display) && !/^(img|svg|canvas|video|input|select|textarea|button|iframe)$/.test(tag2) && s2.position !== 'absolute') {
            if (!e2.querySelector('*') || [...e2.children].every((x) => INNER.test(W.getComputedStyle(x).display) && !/^(img|svg|canvas|video|input)$/.test(x.localName))) { read(e2, s2, true, { ...at, path }); continue }
          }
          flush()
          go(e2, { ...at, path })
        }
      }
      if (!inline) flush()
    }
    const lines = (t: Text, at: number, l: string, look: string): void => {
      const g = D.createRange()
      g.setStart(t, at)
      g.setEnd(t, at + l.length)
      const q = g.getBoundingClientRect()
      put({ k: 't', s: l.replace(/\s+/g, ' ').trim(), x: Math.round((q.left + X) * 10) / 10, y: Math.round((q.top + Y) * 10) / 10, w: Math.round(q.width * 10) / 10, h: Math.round(q.height * 10) / 10, c: [[l.trim().length, look]], i: ++n })
    }
    read(e, s, false, next)
    part.a[1] = atoms.length

    // Things laid out beside each other.
    if (/flex|grid/.test(s.display) && e.children.length > 1 && part.a[1] - first > 1) {
      const tops = [...e.children].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0)
      if (tops.length > 1) {
        const y = tops[0].top + Math.min(tops[0].height, 20) / 2
        part.of = tops.length
        part.cols = tops.filter((b) => b.top <= y + 4 && b.bottom >= y - 4).length
        part.gap = [s.rowGap, s.columnGap].map(num).join(' ')
      }
    }
    if (clear && sees(box) && (part.bg || part.line || part.shade || part.round || part.cols)) parts.push(part)
  }
  /** A drawing in full: one that goes on, however slowly, is never quite the same a moment later. */
  const fine = (c: any): string => {
    try {
      const e = D.createElement('canvas')
      e.width = Math.min(600, c.width); e.height = Math.min(400, c.height)
      const g = e.getContext('2d', { willReadFrequently: true })!
      g.drawImage(c, 0, 0, e.width, e.height)
      const d = new Uint32Array(g.getImageData(0, 0, e.width, e.height).data.buffer)
      let h = 0
      for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0
      return String(h)
    } catch { return '' }
  }
  const moving = [...top.querySelectorAll('canvas')].slice(0, 8).map((c: any) => [c, fine(c)] as const)
  let base = [255, 255, 255, 1]
  if (!root) {
    // The ground of the whole page is the page's own or its body's.
    const a = W.getComputedStyle(D.documentElement), b = W.getComputedStyle(D.body)
    const s = rgba(a.backgroundColor)[3] > 0.02 || a.backgroundImage !== 'none' ? a : b
    base = over(rgba(s.backgroundColor), base)
    parts.push({ p: '', n: 'body', x: 0, y: 0, w: D.documentElement.scrollWidth, h: D.documentElement.scrollHeight, a: [0, 0], bg: `${hex(base)}${s.backgroundImage === 'none' ? '' : ' ' + s.backgroundImage.replace(/url\([^)]*\)/g, 'url')}`, pad: '', d: '' })
  }
  go(top, { path: '', ground: base, clip: [-1, -1, 1e9, 1e9] })
  if (!root) parts[0].a = [0, atoms.length]
  await Promise.all(jobs)
  if (moving.length) {
    // A drawing that goes on by itself has no one look.
    const goes = new Set<unknown>()
    for (let n = 0; n < 3; n++) { await rest(45); await Promise.race([new Promise((r) => frame(() => frame(r as () => void))), rest(120)]); for (const [c, d] of moving) if (fine(c) !== d) goes.add(c) }
    let k = 0
    const list = [...top.querySelectorAll('canvas')]
    for (const a of atoms) if (a.k === 'p' && a.s[0] === 'c' && a.n.startsWith('canvas')) { while (k < list.length && Math.abs(list[k].getBoundingClientRect().top + Y - a.y) > 2) k++; if (list[k] && goes.has(list[k])) a.s = 'c moving'; k++ }
  }
  // A frame drawn by one part and filled by the next at the same place is one to the eye.
  const at = new Map<string, Part>(), out: Part[] = []
  for (const p of parts.sort((a, b) => a.a[0] - b.a[0] || b.a[1] - a.a[1] || a.p.length - b.p.length)) {
    const key = [Math.round(p.x), Math.round(p.y), Math.round(p.w), Math.round(p.h)].join()
    const was = p.p && at.get(key)
    if (!was || !p.p.startsWith(was.p)) { at.set(key, p); out.push(p); continue }
    for (const k of ['bg', 'line', 'shade', 'round', 'cols', 'of', 'gap'] as const) if (p[k] !== undefined && (k !== 'round' || (p[k] !== '0' && p[k] !== ''))) { if (k === 'round') was.corner = p.corner; (was as unknown as Record<string, unknown>)[k] = p[k] }
    if (/[1-9]/.test(p.pad)) was.pad = p.pad.split(' ').map((v, i) => Number(v) + Number(was.pad.split(' ')[i] || 0)).join(' ')
  }
  return { atoms, parts: out, w: D.documentElement.scrollWidth, h: D.documentElement.scrollHeight, ...(atoms.length >= most ? { cut: true } : {}) }
}
