import { useEffect, useState } from 'react'
import { Bot, Check, CircleAlert, ExternalLink, Send } from 'lucide-react'
import { create } from 'zustand'
import { BOT_LINK_MAX, botAddress, type GrokBotSent, type GrokBotStatus } from '@shared/grok-bot'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Button, IconButton, Modal, Spinner, inputClass } from './ui'

const DOCS = 'https://docs.x.ai/grok-bot/routine-triggers#webhooks'
const useBot = create<{ status: GrokBotStatus | null }>(() => ({ status: null }))
let asked = false
const look = (): void => {
  if (asked) return
  asked = true
  void api.grokBot().then((status) => useBot.setState({ status }), () => { asked = false })
}

/** Beside an answer, once a routine is set up: hands these words to Grok Bot. The person sees and changes them first. */
export function BotButton({ text }: { text: string }) {
  const ready = useBot((s) => s.status?.ready)
  const setModal = useStore((s) => s.setModal)
  useEffect(look, [])
  if (!ready) return null
  return (
    <IconButton label="Send to Grok Bot" side="top" onClick={() => setModal({ kind: 'grok-bot', text })} className="size-6 rounded-[7px] text-ink-3">
      <Bot className="size-3.5" />
    </IconButton>
  )
}

/** Work for the person's Grok Bot. It answers in Grok Bot: xAI gives other apps no way to read the answer. */
export function GrokBotDialog() {
  const modal = useStore((s) => (s.modal?.kind === 'grok-bot' ? s.modal : null))
  const setModal = useStore((s) => s.setModal)
  const status = useBot((s) => s.status)
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<'' | 'send' | 'open' | 'save'>('')
  const [said, setSaid] = useState<GrokBotSent | null>(null)
  const open = !!modal
  useEffect(() => {
    if (!open) return
    look()
    setText(modal?.text?.trim() || '')
    setUrl('')
    setKey('')
    setEditing(false)
    setSaid(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const problem = (e: unknown): void => setSaid({ ok: false, message: (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '') })
  const act = async (what: 'send' | 'open' | 'save', fn: () => Promise<GrokBotSent | null>): Promise<void> => {
    setBusy(what)
    setSaid(null)
    try {
      setSaid(await fn())
    } catch (e) {
      problem(e)
    }
    setBusy('')
  }
  const words = text.trim()
  const tooLong = words.length > BOT_LINK_MAX
  const setup = !status?.ready || editing
  const goesTo = botAddress(url)?.host

  return (
    <Modal open={open} onClose={() => setModal(null)} width={500} title="Grok Bot" description="Your Bot works on its own computer. Its answer comes in Grok Bot, not here.">
      <div className="space-y-4 overflow-y-auto px-6 pt-3 pb-6">
        <div>
          <label htmlFor="bot-words" className="mb-1.5 block text-[12px] font-medium text-ink-2">What should it do?</label>
          <textarea id="bot-words" autoFocus rows={5} value={text} onChange={(e) => { setText(e.target.value); setSaid(null) }} placeholder="For example: check our prices against these three shops"
            className={cn(inputClass, 'h-auto resize-y py-2 leading-relaxed')} />
          <p className="mt-1.5 text-[12px] leading-snug text-ink-3">Only these words are sent. Nothing else from the chat goes along.</p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" disabled={!words || tooLong || !!busy} onClick={() => void act('open', () => api.grokBotOpen(words))}>
            {busy === 'open' ? <Spinner /> : <ExternalLink className="size-3.5" />} Open in Grok Bot
          </Button>
          {status?.ready && (
            <Button variant="primary" disabled={!words || !!busy} onClick={() => void act('send', () => api.grokBotSend(words))}>
              {busy === 'send' ? <Spinner className="text-inverse" /> : <Send className="size-3.5" />} Send to Grok Bot
            </Button>
          )}
        </div>
        {tooLong && <p className="text-right text-[12px] text-ink-3">Too long to open in Grok Bot: that takes up to 1,000 characters.</p>}
        {said && (
          <p role={said.ok ? 'status' : 'alert'} className={cn('flex items-start gap-2 rounded-[10px] px-3 py-2 text-[12.5px]', said.ok ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad')}>
            {said.ok ? <Check className="mt-px size-4 shrink-0" strokeWidth={2.5} /> : <CircleAlert className="mt-px size-4 shrink-0" />}
            <span>{said.ok ? 'Grok Bot took it. Look for the answer in its chat.' : said.message}</span>
          </p>
        )}

        {status && (setup ? (
          <form className="space-y-3 rounded-[14px] px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]" onSubmit={(e) => {
            e.preventDefault()
            void act('save', async () => { useBot.setState({ status: await api.grokBotSave({ url, key }) }); setUrl(''); setKey(''); setEditing(false); return null })
          }}>
            <div>
              <div className="text-[13.5px] font-semibold">Send without leaving Ensemble</div>
              <p className="mt-0.5 text-[12px] leading-relaxed text-ink-2">
                Ask your Bot for a routine with a webhook trigger. Open the routine, then copy its address and key here.{' '}
                <button type="button" onClick={() => void api.openExternal(DOCS)} className="font-medium text-link hover:underline">How that works</button>
              </p>
            </div>
            <input aria-label="Webhook address" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Address, starting with https://" className={inputClass} spellCheck={false} />
            {url.trim() && (
              <p role="status" className="text-[12px] leading-snug text-ink-2">
                {goesTo ? <>Your words and the key will go to <b className="selectable font-semibold break-all text-ink">{goesTo}</b></> : 'Not a webhook address yet: it starts with https://'}
              </p>
            )}
            <input aria-label="Webhook key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Key" className={inputClass} />
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] leading-snug text-ink-3">Kept encrypted on this computer.</span>
              <span className="flex gap-2">
                {editing && <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
                <Button type="submit" size="sm" disabled={!goesTo || !key.trim() || !!busy}>{busy === 'save' && <Spinner />} Save</Button>
              </span>
            </div>
          </form>
        ) : (
          <div className="flex items-center gap-2 border-t border-line pt-3 text-[12px] text-ink-3">
            <span className="min-w-0 flex-1 break-all">Sends to a routine at {status.host}</span>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Change</Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void act('save', async () => { useBot.setState({ status: await api.grokBotForget() }); return null })}>Forget it</Button>
          </div>
        ))}
      </div>
    </Modal>
  )
}
