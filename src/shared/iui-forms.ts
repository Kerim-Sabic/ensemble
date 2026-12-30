// Asking for an answer in another form, in plain words: what the + menu and the button beside a reply write into the
// message box. The words are the person's to change and to send; any model can follow them, and nothing else about
// the message changes. Pure functions only, checked by scripts/checks/live97.ts.
import { aboutChoosing } from './iui-choose'

export type FormId = 'compare' | 'table' | 'chart' | 'calc' | 'steps' | 'diagram' | 'form'

export interface AnswerForm {
  id: FormId
  label: string
  /** What it is good for. */
  hint: string
  /** For a question that is being written. */
  ask: string
  /** For a reply that is there already; `what` names it. Left out where it makes no sense. */
  show?(what: string): string
}

export const FORMS: AnswerForm[] = [
  { id: 'compare', label: 'Comparison', hint: 'Weigh options by what matters to you', ask: 'Answer as a comparison I can weigh by what matters to me.', show: (w) => `Show ${w} as a comparison I can weigh by what matters to me.` },
  { id: 'table', label: 'Table', hint: 'Everything side by side', ask: 'Answer as a table.', show: (w) => `Show ${w} as a table.` },
  { id: 'chart', label: 'Chart', hint: 'See how the figures compare', ask: 'Answer with a chart of the figures.', show: (w) => `Show the figures in ${w} as a chart.` },
  { id: 'calc', label: 'Calculator', hint: 'Change the numbers yourself', ask: 'Answer with a calculator, so I can change the numbers myself.', show: (w) => `Turn ${w} into a calculator, so I can change the numbers myself.` },
  { id: 'steps', label: 'Steps', hint: 'What to do, in order', ask: 'Answer as steps, in the order to do them.', show: (w) => `Show ${w} as steps, in the order to do them.` },
  { id: 'diagram', label: 'Diagram', hint: 'How the parts fit together', ask: 'Answer with a diagram of how it fits together.', show: (w) => `Show ${w} as a diagram of how it fits together.` },
  { id: 'form', label: 'Questions first', hint: 'A short form, then the answer', ask: 'First ask me what you need to know, in a short form.' },
]

/** Which form the message being written asks for, by the words the menu puts there. */
export const askedForm = (text: string): AnswerForm | undefined => FORMS.find((f) => text.includes(f.ask))

/** The message with another form asked for: the old words go or change where they stand, everything else stays. The same form again takes it back out. */
export function withForm(text: string, id: FormId): string {
  const was = askedForm(text)
  const now = was?.id === id ? undefined : FORMS.find((f) => f.id === id)
  if (!was) return now ? (text.trim() ? `${text.trimEnd()}\n\n${now.ask}` : `\n\n${now.ask}`) : text
  const at = text.indexOf(was.ask)
  if (now) return text.slice(0, at) + now.ask + text.slice(at + was.ask.length)
  return [text.slice(0, at).trimEnd(), text.slice(at + was.ask.length).trimStart()].filter(Boolean).join('\n\n')
}

/** A reply without its code and live answers. */
const prose = (text: string): string => text.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1|(?![\s\S]))/gm, ' ')

/** How a message refers to an earlier reply: by its first words, so it cannot be taken for another. */
export function named(text: string): string {
  const line = prose(text).split('\n').map((l) => l.replace(/^[\s>#*\-+|\d.)]+/, '').replace(/[*_`]|\[([^\]]*)\]\([^)]*\)/g, '$1').trim()).find((l) => /[\p{L}\p{N}]{2}/u.test(l)) || ''
  if (!line) return 'that answer'
  const cut = line.length <= 56 ? line.replace(/[.,:;!?…]+$/, '') : `${line.slice(0, 56).replace(/\s+\S*$/, '')}…`
  return `your answer “${cut}”`
}

/**
 * The forms a reply lends itself to, the likeliest first, judged by what is in it: options weighed against each
 * other, figures of one kind, prices with a rate, things in order. What it already shows is not offered again.
 */
export function suits(text: string): FormId[] {
  const p = prose(text)
  const shown = new Set([...text.matchAll(/"type"\s*:\s*"(\w+)"/g)].map((m) => m[1]))
  const figures = [...p.matchAll(/([$€£¥])\s?\d[\d.,]*|\d[\d.,]*\s?(%|€|\$|£|¥|[a-zµ]{1,14}\b)/gi)].map((m) => (m[1] || m[2]).toLowerCase())
  const alike = Math.max(0, ...[...new Set(figures)].map((u) => figures.filter((x) => x === u).length))
  const money = figures.filter((u) => /[$€£¥]/.test(u)).length
  const table = /^\s*\|?[ \t]*:?-{3,}:?[ \t]*\|/m.test(p)
  // Questions to the reader stand in a list too: they are neither options nor something to do.
  const items = (p.match(/^\s*(?:[-*+]|\d+[.)])\s+\S[^\n]*$/gm) || []).filter((l) => !/[?？؟]/.test(l))
  const lead = items.filter((l) => /^\s*(?:[-*+]|\d+[.)])\s+(?:\*\*|__)[^*_\n]{2,60}(?:\*\*|__)/.test(l)).length
  const order = items.filter((l) => /^\s*\d/.test(l)).length
  const points: [FormId, number][] = [
    ['compare', (aboutChoosing(p) ? 3 : 0) + (lead >= 2 && lead <= 8 && lead > order ? 1.5 : 0) + (table ? 0.5 : 0)],
    ['chart', alike >= 3 ? 2 + Math.min(alike, 12) / 12 : 0],
    ['calc', money >= 2 && /\b(per|each|a (?:month|year|week|day|person)|rate|interest|margin|budget|if you|times)\b|%|×/i.test(p) ? 2.2 : 0],
    ['steps', order >= 3 ? 2.4 : /\bfirst\b[\s\S]{5,600}\b(then|next|after that)\b/i.test(p) ? 1.4 : 0],
    ['diagram', (p.match(/\b(depends on|connects? to|talks to|calls|sends|flows?|passes|between the|goes (?:in)?to)\b/gi) || []).length >= 2 ? 1.6 : 0],
    ['table', !table && lead >= 3 && figures.length >= 3 ? 1.8 : 0],
  ]
  return points.filter(([id, n]) => n > 1 && !shown.has(id) && !(id === 'table' && table)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id)
}
