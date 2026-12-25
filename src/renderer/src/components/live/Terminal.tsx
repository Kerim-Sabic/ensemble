import { memo, useMemo } from 'react'
import type { Scene } from '@/lib/scene'
import { cn } from '@/lib/util'

// A command and what it prints, while it prints it. Dark in both themes: whether an agent is writing or running
// something can be told from across the room.

type TerminalScene = Extract<Scene, { kind: 'terminal' }>
type Tone = 'ok' | 'bad' | 'warn' | 'dim' | ''

/** How a line reads. Only plain signs count: a word like "error" inside a sentence does not turn a page red. */
export function toneOf(line: string): Tone {
  const t = line.trim()
  if (!t) return ''
  if (/^(?:✗|✘|✖|×|FAIL(?:ED)?\b|not ok\b|ERR!|error(?:\[|:|\s+TS\d))/i.test(t) || /\b[1-9]\d* (?:failed|failing|errors?)\b/i.test(t)) return 'bad'
  if (/^(?:✓|✔|√|PASS\b|ok \d)/.test(t) || /\b\d+ (?:passed|passing)\b/.test(t) || /\b(?:built|compiled|finished|done) in \d/i.test(t)) return 'ok'
  if (/^(?:warn(?:ing)?\b|⚠)/i.test(t)) return 'warn'
  if (/^(?:at \S+ \(|\d+ \||>|#|Duration\b|Start at\b|transform |RUN\b)/.test(t)) return 'dim'
  return ''
}

const Out = memo(function Out({ text, tone }: { text: string; tone: Tone }) {
  return (
    <div className="lt-line" data-tone={tone || undefined}>
      {text || ' '}
    </div>
  )
})

export const Terminal = memo(function Terminal({ scene, small }: { scene: TerminalScene; small?: boolean }) {
  const { output } = scene
  const rows = useMemo(() => {
    const all = output.replace(/\n$/, '').split('\n')
    const most = small ? 14 : 500
    const from = Math.max(0, all.length - most)
    // Counted from the start, so a line keeps its place while more is printed below it.
    return output ? all.slice(from).map((text, i) => ({ no: from + i, text, tone: toneOf(text) })) : []
  }, [output, small])
  const command = small ? scene.command.split('\n')[0] : scene.command
  return (
    <div className={cn('lt lc-end', small && 'lt-small')} data-state={scene.state}>
      <div className="lc-body">
        {scene.about && !small && <div className="lt-line" data-tone="dim"># {scene.about}</div>}
        <div className="lt-cmd">
          <span className="lt-sign">$</span>
          <span className="min-w-0">
            {command}
            {scene.state === 'writing' && <span className="lt-cursor" />}
          </span>
        </div>
        {rows.map((r) => (
          <Out key={r.no} text={r.text} tone={r.tone} />
        ))}
        {scene.state === 'running' && (
          <div className="lt-line">
            <span className="lt-cursor" />
          </div>
        )}
      </div>
    </div>
  )
})
