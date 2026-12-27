import { memo, useMemo } from 'react'
import type { Scene } from '@/lib/scene'
import type { EditRow } from '@/lib/edit-rows'
import { colourLines, langOf } from '@/lib/colour'
import { useColours } from '@/lib/highlight'
import { cn } from '@/lib/util'

// A file as it is being written: line numbers, colours, and a caret where the model is. Pinned to its end by the
// layout itself (a column laid out from the bottom), so following the writing costs no script and never jumps.

type CodeScene = Extract<Scene, { kind: 'code' }>
type FileScene = Extract<Scene, { kind: 'file' }>

interface Row {
  key: string
  no: string
  html: string
  sign?: '+' | '-' | '@'
  ahead?: boolean
  here?: boolean
}

const Line = memo(function Line({ no, html, sign, ahead, caret }: { no: string; html: string; sign?: Row['sign']; ahead?: boolean; caret?: boolean }) {
  return (
    <div className="lc-line" data-sign={sign} data-ahead={ahead || undefined} data-now={caret || undefined}>
      <span className="lc-no">{no}</span>
      <span className="lc-src" dangerouslySetInnerHTML={{ __html: html }} />
      {caret && <span className="lc-caret" />}
    </div>
  )
})

/** The last lines of a text, with enough before them for the colours to be right. */
function tail(text: string, lines: number): string {
  let at = text.length
  for (let n = 0; n <= lines && at > 0; n++) at = text.lastIndexOf('\n', at - 1)
  return at <= 0 ? text : text.slice(at + 1)
}

function coloured(text: string, lang: string | undefined, most: number): string[] {
  const rows = colourLines(tail(text, most + 40), lang)
  // The end of a file is not a line of its own.
  if (rows.length > 1 && rows[rows.length - 1] === '' && text.endsWith('\n')) rows.pop()
  return rows.slice(-most)
}

function rowsOf(s: CodeScene, most: number): Row[] {
  const lang = langOf(s.path)
  if (s.change === 'patch') return patchRows(s.text, lang, most)
  if (s.rows) return editInPlace(s.rows, lang, most)
  if (s.change === 'edit') {
    const old = s.old ? coloured(s.old, lang, most) : []
    const next = s.text ? coloured(s.text, lang, most) : []
    return [
      ...old.map((html, i): Row => ({ key: `-${i}`, no: '−', html, sign: '-' })),
      ...next.map((html, i): Row => ({ key: `+${i}`, no: '+', html, sign: '+' })),
    ]
  }
  const rows = coloured(s.text, lang, most)
  // While a line has only just been started the count is one behind what is on screen.
  const last = Math.max(s.lines, rows.length)
  const open = s.writing && s.text.endsWith('\n')
  const out = rows.map((html, i): Row => { const no = last - rows.length + i + 1; return { key: String(no), no: String(no), html } })
  if (open) out.push({ key: String(last + 1), no: String(last + 1), html: '' })
  return out.slice(-most)
}

const SIGN = { '': '', '+': '+', '-': '−', '@': '' }

/** An edit as it is made: the old text stands there, and only what goes and what comes is marked. */
function editInPlace(edit: EditRow[], lang: string | undefined, most: number): Row[] {
  // The writing stays in sight: of the old text still to come only the next few lines are drawn.
  const ahead = edit.findIndex((r) => r.ahead)
  const rows = (ahead < 0 ? edit : edit.slice(0, ahead + (most < 50 ? 2 : 8))).slice(-most)
  const html = colourLines(rows.map((r) => (r.sign === '@' ? '' : r.text)).join('\n'), lang)
  return rows.map((r, i): Row => ({ key: String(i), no: SIGN[r.sign], html: r.sign === '@' ? r.text || '⋯' : html[i] || '', sign: r.sign || undefined, ahead: r.ahead, here: r.here }))
}

/** A patch: what goes and what comes, in the file's own colours. */
function patchRows(text: string, lang: string | undefined, most: number): Row[] {
  const raw = tail(text, most + 40)
    .split('\n')
    .filter((l) => !/^(?:\*\*\* (?:Begin|End) Patch|diff --git|index [0-9a-f]|--- |\+\+\+ |new file|deleted file)/.test(l))
  if (raw[raw.length - 1] === '') raw.pop()
  const body = colourLines(raw.map((l) => (/^[-+ ]/.test(l) ? l.slice(1) : l)).join('\n'), lang)
  const at = text.length
  return raw
    .map((l, i): Row => {
      const head = /^(?:@@|\*\*\*)/.test(l)
      const sign = head ? '@' : l[0] === '+' ? '+' : l[0] === '-' ? '-' : undefined
      const words = head ? l.replace(/^@@[^@]*@@ ?|^@@ ?|^\*\*\* (?:Update|Add|Delete) File: /, '') : ''
      return { key: `${at - (raw.length - i)}`, no: sign === '+' ? '+' : sign === '-' ? '−' : '', html: head ? (words ? words.replace(/&/g, '&amp;').replace(/</g, '&lt;') : '⋯') : body[i] || '', sign }
    })
    .slice(-most)
}

export const Code = memo(function Code({ scene, small }: { scene: CodeScene; small?: boolean }) {
  const inColour = useColours(!!langOf(scene.path))
  const rows = useMemo(() => rowsOf(scene, small ? 32 : 600), [scene, small, inColour])
  const from = scene.change === 'patch' ? 0 : -1
  return (
    <div className={cn('lc lc-end', small && 'lc-small')} data-lang={langOf(scene.path)}>
      <div className="lc-body">
        {rows.map((r, i) => (
          <Line key={from ? r.key : i} no={r.no} html={r.html} sign={r.sign} ahead={r.ahead} caret={scene.writing && (scene.rows ? r.here : i === rows.length - 1)} />
        ))}
      </div>
    </div>
  )
})

/** A file an agent has read, from the top. */
export const FilePage = memo(function FilePage({ scene, small }: { scene: FileScene; small?: boolean }) {
  const inColour = useColours(!!langOf(scene.path))
  const rows = useMemo(() => {
    const most = small ? 16 : 500
    const text = scene.text.split('\n', most).join('\n')
    return colourLines(text, langOf(scene.path))
  }, [scene, small, inColour])
  return (
    <div className={cn('lc', small && 'lc-small')}>
      <div className="lc-body">
        {rows.map((html, i) => (
          <Line key={i} no={String(scene.first + i)} html={html} />
        ))}
      </div>
    </div>
  )
})
