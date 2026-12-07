// The small pieces of DOM the live preview draws in place of Markdown syntax.
import { WidgetType, type EditorView } from '@codemirror/view'
import { fileName, prettyKey, type Property } from './helpers'

/** Loads a picture for an embed: a data URL, or null when the file is not there. Results are cached per editor. */
export type AssetLoader = (ref: string) => Promise<string | null>

export function cachedLoader(load: () => (ref: string) => Promise<string | null>): AssetLoader {
  const cache = new Map<string, Promise<string | null>>()
  return (ref) => {
    let hit = cache.get(ref)
    if (!hit) {
      hit = Promise.resolve()
        .then(() => load()(ref))
        .catch(() => null)
      cache.set(ref, hit)
      if (cache.size > 400) cache.delete(cache.keys().next().value as string)
    }
    return hit
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function icon(paths: string[], cls: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', cls)
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path')
    p.setAttribute('d', d)
    svg.appendChild(p)
  }
  return svg
}

// lucide paths (ISC licence), drawn here so widgets need no React.
const ICON_NOTE = ['M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M10 9H8', 'M16 13H8', 'M16 17H8']
const ICON_FILE = ['M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5']
const ICON_IMAGE = ['M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M9 9m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0', 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21']
const ICON_CHECK = ['M20 6 9 17l-5-5']

/** A list bullet in place of "-", "*" or "+". */
export class BulletWidget extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(): HTMLElement {
    return el('span', 'cm-bullet', '•')
  }
}

/** A checkbox in place of "- [ ]" / "- [x]". Clicking it is handled by the editor (it toggles the source). */
export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }
  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked
  }
  toDOM(): HTMLElement {
    const box = el('span', this.checked ? 'cm-task-box cm-task-on' : 'cm-task-box')
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.setAttribute('aria-label', this.checked ? 'Done' : 'Not done')
    if (this.checked) box.appendChild(icon(ICON_CHECK, 'cm-task-check'))
    return box
  }
  ignoreEvent(): boolean {
    return false
  }
}

/** Spaces or dashes that line up the pipes of a table. */
export class PadWidget extends WidgetType {
  constructor(
    readonly width: number,
    readonly dash: boolean,
  ) {
    super()
  }
  eq(other: PadWidget): boolean {
    return other.width === this.width && other.dash === this.dash
  }
  toDOM(): HTMLElement {
    return el('span', this.dash ? 'cm-table-pad cm-table-pad-dash' : 'cm-table-pad', (this.dash ? '-' : ' ').repeat(this.width))
  }
}

/** Plain text that is shown but not in the document ("Note › Heading", a callout's default title). */
export class TextWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly cls: string,
  ) {
    super()
  }
  eq(other: TextWidget): boolean {
    return other.text === this.text && other.cls === this.cls
  }
  toDOM(): HTMLElement {
    return el('span', this.cls, this.text)
  }
}

/** A muted chip: an embedded note (clickable, opens it), another file, or a picture that is not there. */
export class ChipWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly kind: 'note' | 'file' | 'image',
    readonly target?: string,
  ) {
    super()
  }
  eq(other: ChipWidget): boolean {
    return other.label === this.label && other.kind === this.kind && other.target === this.target
  }
  toDOM(): HTMLElement {
    return chip(this.label, this.kind, this.target)
  }
  ignoreEvent(): boolean {
    // The editor's own click handler opens an embedded note; elsewhere a click puts the cursor on the line.
    return false
  }
}

function chip(label: string, kind: 'note' | 'file' | 'image', target?: string): HTMLElement {
  const c = el('span', kind === 'note' ? 'cm-embed-chip cm-embed-note' : 'cm-embed-chip')
  c.appendChild(icon(kind === 'note' ? ICON_NOTE : kind === 'image' ? ICON_IMAGE : ICON_FILE, 'cm-embed-icon'))
  c.appendChild(el('span', 'cm-embed-label', label))
  if (target) c.dataset.wikilink = target
  c.title = label
  return c
}

/** A picture from an embed, loaded lazily through the editor's asset loader. */
export class ImageWidget extends WidgetType {
  constructor(
    readonly ref: string,
    readonly alt: string,
    readonly width: number | undefined,
    readonly load: AssetLoader,
  ) {
    super()
  }
  eq(other: ImageWidget): boolean {
    return other.ref === this.ref && other.width === this.width && other.alt === this.alt
  }
  get estimatedHeight(): number {
    return 200
  }
  ignoreEvent(): boolean {
    return false
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = el('span', 'cm-embed cm-embed-loading')
    const img = el('img', 'cm-embed-img')
    img.alt = this.alt || fileName(this.ref)
    // Not loading="lazy": the picture is hidden until it loads, and a hidden lazy image never loads. The widget
    // itself is only made for lines near the viewport, which is the lazy part.
    img.decoding = 'async'
    img.draggable = false
    if (this.width) img.style.width = `${this.width}px`
    const fallback = (): void => {
      wrap.className = 'cm-embed cm-embed-missing'
      wrap.replaceChildren(chip(fileName(this.ref), 'image'))
      view.requestMeasure()
    }
    img.onload = () => {
      wrap.className = 'cm-embed'
      view.requestMeasure()
    }
    img.onerror = fallback
    wrap.appendChild(img)
    this.load(this.ref).then(
      (url) => {
        if (url) img.src = url
        else fallback()
      },
      fallback,
    )
    return wrap
  }
}

/** The frontmatter collapsed to one row of "key value" pills. Clicking it opens the raw YAML (handled by the editor). */
export class PropertiesWidget extends WidgetType {
  constructor(readonly props: Property[]) {
    super()
  }
  eq(other: PropertiesWidget): boolean {
    return other.props.length === this.props.length && other.props.every((p, i) => p.key === this.props[i].key && p.value === this.props[i].value)
  }
  get estimatedHeight(): number {
    return 32
  }
  toDOM(): HTMLElement {
    const row = el('div', 'cm-props')
    row.setAttribute('aria-label', 'Properties. Click to edit.')
    if (!this.props.length) row.appendChild(el('span', 'cm-prop cm-prop-empty', 'No properties'))
    for (const p of this.props) {
      const pill = el('span', 'cm-prop')
      pill.appendChild(el('span', 'cm-prop-key', prettyKey(p.key)))
      if (p.value) pill.appendChild(el('span', 'cm-prop-value', p.value))
      pill.title = `${p.key}: ${p.value}`
      row.appendChild(pill)
    }
    return row
  }
  ignoreEvent(): boolean {
    return false
  }
}
