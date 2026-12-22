import type { AgentState, ModelOption, SendRequest } from './types'

/** A question is eligible only as a whole utterance. A greeting before a second
 * sentence, a clicked answer, files and a command are never hints to spend less. */
function phrase(text: string) {
  if (!text || text.length > 112 || /[\r\n]/.test(text)) return ''
  return text.trim().replace(/[’‘]/g, "'").replace(/[.!?…\s]+$/u, '').replace(/[ \t]+/g,' ')
}

export function localStatusQuestion(text: string): boolean {
  const p = phrase(text).toLowerCase().replace(/^(?:please |pls )|(?:,? (?:please|pls))$/g, '')
  // Bare statements and imperatives can close, approve or start work.
  if (/^(?:done|finished|update|updates|still working|you done|u done)$/.test(p) && !text.trimEnd().endsWith('?')) return false
  return /^(?:(?:what(?:'s|s| is) (?:the )?|any |current |quick )?(?:progress|status|updates?)|(?:are (?:we|you|u) |(?:you|u) |is it )?(?:finished|done)(?: yet)?|did (?:you|u) finish|where are we(?: now)?|how far(?: along)?|(?:are (?:you|u) )?still working|what(?:'s| is) still running|how(?:'s|s| is) it going(?: so far)?|dokle si stigao|ima li napretka|jesi li gotov|kako ide)$/.test(p)
}

/** Keep statements of authority (yes, no, go ahead, stop, etc.) on the full route.
 * A narrow rule is intentional. Anything else can be sent with explicit Quick. */
export function conversational(text: string): boolean {
  const p = phrase(text)
  if (!p) return false
  if (/^(?:(?:hi|hey|hello|hey there|hi there|zdravo|ćao|pozdrav|good (?:morning|afternoon|evening))(?: 👋)?|(?:are )?(?:you|u) there|(?:got it,? )?(?:thank you|thanks|thank u|thx|tnx|ty|hvala)(?: so much| a lot| puno)?|cheers|what do (?:you|u) mean|(?:can|could) (?:you|u) (?:explain that simply|say that again)|shorter(?: please)?)$/iu.test(p)) return true
  if (/^(?:[Ww]hat (?:is (?:an? )?|does ))[A-Z][A-Z0-9]{1,6}(?: mean| stand for)?$/.test(p)) return true
  // A bare number pair can be a reply, a date, a score, a ratio or a range.
  return /^(?:what is|how much is) -?\d{1,9}(?:\.\d{1,6})? *(?:\+|\-|\*|×|÷|\/) *-?\d{1,9}(?:\.\d{1,6})?$/i.test(p)
}

export function soloText(req: SendRequest): boolean {
  return !req.attachments?.length && !req.fromControl && !req.work && !req.goal && !req.loop && !req.geminiReview
}

export function showLocalStatus(req: SendRequest, auto: boolean): boolean {
  if (!soloText(req) || (req.mode && req.mode !== 'chat' && req.mode !== 'quick')) return false
  return /^\/progress$/i.test(req.text.trim()) || (auto || req.mode === 'quick') && localStatusQuestion(req.text)
}

export function replyEffort(model: ModelOption | undefined, current?: string | null): string | undefined {
  const supported = model?.efforts || []
  const find = (v: string) => supported.find(e => e.toLowerCase() === v)
  if (current && supported.includes(current) && /^(?:minimal|low|none)$/i.test(current)) return current
  return find('low') ?? find('minimal') ?? find('none')
}

/** Local observations only. Do not disclose tool arguments or infer provider state. */
export function statusSnapshot(states: AgentState[], active: number, pending: number, now = Date.now()): string {
  const waiting=states.filter(s=>s.phase==='waiting').length
  const parts:string[]=[]
  if (active) parts.push(active===1 ? '1 open reply' : active+' open replies')
  if (waiting) parts.push(waiting+' waiting for input')
  if (pending) parts.push(pending+' queued')
  if (!parts.length) parts.push('No reply is open in this chat')
  const latest=states.reduce((n,s)=>Math.max(n,s.lastSignalAt||0),0)
  if (active && latest) {
    const seconds=Math.floor(Math.max(0,now-latest)/1000)
    parts.push('last update '+(seconds<2?'just now':seconds<60?seconds+'s ago':Math.floor(seconds/60)+'m ago'))
  }
  return 'Run status · '+parts.join(' · ')+'. '+(active ? 'Checked in Ensemble without interrupting the work.' : 'This checks activity only. It cannot confirm that the work passed.')
}
