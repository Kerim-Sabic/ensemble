// A live answer as a picture: what is on screen (its text, lines, fills and SVG marks) drawn again on a canvas,
// in the app's own type and the colours of the theme in use. Nothing is loaded from anywhere, so the canvas can
// always be read back. What only makes sense on screen (menus, buttons) carries data-nopic and is left out.

const PAD = 24
const SCALE = 2

const seen = (c: string): boolean => !!c && c !== 'none' && c !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(c)

function lines(node: Text): { text: string; x: number; bottom: number; top: number }[] {
  const out: { text: string; x: number; bottom: number; top: number }[] = []
  const range = document.createRange()
  // Word by word: a word on a new line has another top.
  for (const m of node.data.matchAll(/\S+\s*/g)) {
    range.setStart(node, m.index)
    range.setEnd(node, m.index + m[0].trimEnd().length)
    const r = range.getClientRects()[0]
    if (!r) continue
    const last = out[out.length - 1]
    if (last && Math.abs(last.top - r.top) < 2) last.text += (/\s$/.test(last.text) ? '' : ' ') + m[0].trimEnd()
    else out.push({ text: m[0].trimEnd(), x: r.left, top: r.top, bottom: r.bottom })
  }
  return out
}

function drawText(ctx: CanvasRenderingContext2D, node: Text, cs: CSSStyleDeclaration, o: DOMRect): void {
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  ctx.fillStyle = cs.color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
  for (const l of lines(node)) ctx.fillText(l.text, l.x - o.left, (l.top + l.bottom) / 2 - o.top + 0.5)
}

function drawMark(ctx: CanvasRenderingContext2D, el: SVGElement, svg: SVGSVGElement, o: DOMRect): void {
  const m = (el as SVGGraphicsElement).getScreenCTM?.()
  if (!m) return
  const cs = getComputedStyle(el)
  const base = ctx.getTransform()
  ctx.translate(-o.left, -o.top)
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f)
  let alpha = 1
  for (let e: Element | null = el; e && e !== svg; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity)
  const n = (k: string): number => Number(el.getAttribute(k) || 0)
  if (el.tagName === 'text') {
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    ctx.fillStyle = cs.fill
    ctx.globalAlpha = alpha
    ctx.textAlign = cs.textAnchor === 'middle' ? 'center' : cs.textAnchor === 'end' ? 'right' : 'left'
    ctx.textBaseline = 'alphabetic'
    const dy = el.getAttribute('dy')
    ctx.fillText(el.textContent || '', n('x'), n('y') + (dy ? parseFloat(dy) * parseFloat(cs.fontSize) : 0))
  } else {
    const p = new Path2D(el.tagName === 'path' ? el.getAttribute('d') || '' : undefined)
    if (el.tagName === 'rect') p.roundRect(n('x'), n('y'), Math.max(0, n('width')), Math.max(0, n('height')), n('rx'))
    else if (el.tagName === 'circle') p.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2)
    else if (el.tagName === 'line') {
      p.moveTo(n('x1'), n('y1'))
      p.lineTo(n('x2'), n('y2'))
    }
    if (el.tagName !== 'line' && seen(cs.fill)) {
      ctx.globalAlpha = alpha * Number(cs.fillOpacity)
      ctx.fillStyle = cs.fill
      ctx.fill(p)
    }
    if (seen(cs.stroke)) {
      ctx.globalAlpha = alpha
      ctx.strokeStyle = cs.stroke
      ctx.lineWidth = parseFloat(cs.strokeWidth) || 1
      ctx.lineCap = cs.strokeLinecap as CanvasLineCap
      ctx.lineJoin = cs.strokeLinejoin as CanvasLineJoin
      ctx.setLineDash(cs.strokeDasharray === 'none' ? [] : cs.strokeDasharray.split(/[\s,]+/).map(parseFloat))
      ctx.stroke(p)
      ctx.setLineDash([])
    }
  }
  ctx.globalAlpha = 1
  ctx.setTransform(base)
}

export async function pictureOf(root: HTMLElement): Promise<Blob> {
  await document.fonts?.ready
  const o = root.getBoundingClientRect()
  const canvas = document.createElement('canvas')
  // Left-out parts at the foot leave no empty band behind.
  let bottom = o.top
  const walk = (el: Element, paint: ((el: Element) => void) | null): void => {
    if (el instanceof HTMLElement && el.dataset.nopic !== undefined) return
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.classList.contains('sr-only')) return
    if (!el.children.length || el instanceof SVGSVGElement) bottom = Math.max(bottom, el.getBoundingClientRect().bottom)
    paint?.(el)
    if (el instanceof SVGSVGElement) return
    for (const c of el.children) walk(c, paint)
  }
  walk(root, null)
  const w = Math.ceil(o.width) + PAD * 2
  const h = Math.ceil(Math.min(bottom, o.bottom) - o.top) + PAD * 2
  const scale = Math.min(SCALE, 8000 / Math.max(w, h))
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.translate(PAD, PAD)
  walk(root, (el) => {
    if (el instanceof SVGSVGElement) {
      for (const m of el.querySelectorAll<SVGElement>('path,rect,circle,line,text')) if (!m.closest('defs,[data-nopic]')) drawMark(ctx, m, el, o)
      return
    }
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    if (seen(cs.backgroundColor) && el !== root) {
      ctx.fillStyle = cs.backgroundColor
      ctx.beginPath()
      ctx.roundRect(r.left - o.left, r.top - o.top, r.width, r.height, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.height / 2))
      ctx.fill()
    }
    if (parseFloat(cs.borderTopWidth) > 0 && seen(cs.borderTopColor)) {
      ctx.fillStyle = cs.borderTopColor
      ctx.fillRect(r.left - o.left, r.top - o.top, r.width, parseFloat(cs.borderTopWidth))
    }
    for (const c of el.childNodes) if (c instanceof Text && c.data.trim()) drawText(ctx, c, cs, o)
  })
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made'))), 'image/png'))
}
