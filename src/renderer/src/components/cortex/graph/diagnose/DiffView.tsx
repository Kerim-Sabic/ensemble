// A before and after of a note, line by line, with the changed words marked inside a changed line.
// Long unchanged stretches are folded. Read-only: the person edits in the text box beside it.
import { useMemo } from 'react'
import { diffLines, diffStats, diffWords, foldDiff, type DiffLine, type DiffPiece } from './model'

interface Row {
  key: string
  kind: 'same' | 'del' | 'add' | 'gap'
  text: string
  pieces?: DiffPiece[]
}

/** Pairs a block of removed lines with the added lines that replace them when the counts match, so the words that changed can be marked. */
function withWords(lines: DiffLine[]): Map<number, DiffPiece[]> {
  const out = new Map<number, DiffPiece[]>()
  let i = 0
  while (i < lines.length) {
    if (lines[i].type !== 'del') {
      i++
      continue
    }
    let j = i
    while (j < lines.length && lines[j].type === 'del') j++
    let k = j
    while (k < lines.length && lines[k].type === 'add') k++
    if (j - i === k - j && k > j) {
      for (let n = 0; n < j - i; n++) {
        const w = diffWords(lines[i + n].text, lines[j + n].text)
        out.set(i + n, w.old)
        out.set(j + n, w.new)
      }
    }
    i = Math.max(k, i + 1)
  }
  return out
}

export function DiffView({ before, after }: { before: string; after: string }) {
  const { rows, stats } = useMemo(() => {
    const lines = diffLines(before, after)
    const words = withWords(lines)
    const folded = foldDiff(lines, 2)
    // foldDiff keeps the order; re-attach the word pieces by walking both lists.
    const rows: Row[] = []
    let at = 0
    for (const r of folded) {
      if (r.type === 'gap') {
        rows.push({ key: `g${at}`, kind: 'gap', text: r.text })
        at += r.count
        continue
      }
      rows.push({ key: `l${at}`, kind: r.type, text: r.text, pieces: words.get(at) })
      at++
    }
    return { rows, stats: diffStats(lines) }
  }, [before, after])

  if (!stats.added && !stats.removed) return <p className="cp-hint">The new version is the same as the note.</p>
  return (
    <div>
      <div className="cp-diff" role="region" aria-label="What would change in the note" tabIndex={0}>
        {rows.map((r) =>
          r.kind === 'gap' ? (
            <div key={r.key} className="gap">{r.text}</div>
          ) : (
            <div key={r.key} className={`ln ${r.kind}`}>
              <b aria-hidden="true">{r.kind === 'del' ? '−' : r.kind === 'add' ? '+' : ''}</b>
              <span>
                {r.pieces
                  ? r.pieces.map((p, i) => (p.type === 'same' ? <span key={i}>{p.text}</span> : <mark key={i}>{p.text}</mark>))
                  : r.text || ' '}
              </span>
            </div>
          ),
        )}
      </div>
      <div className="cp-stat" style={{ marginTop: 6 }}>
        <span className="a">+{stats.added}</span> added · <span className="d">−{stats.removed}</span> removed
      </div>
    </div>
  )
}
