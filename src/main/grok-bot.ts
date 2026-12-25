import { BOT_SEND_MAX, botAddress, botKey, type GrokBotSent, type GrokBotStatus } from '@shared/grok-bot'
import type { Sealer } from './connectors'
import { readJson, removeJson, writeJson } from './util'

/** The webhook of one Grok Bot routine. Used only when the person presses Send: no agent has a tool for it. */
export class GrokBot {
  constructor(private file: string, private sealer?: Sealer, private demo = false, private request: typeof fetch = fetch) {}

  private kept(): { url: URL; key: string } | null {
    const said = readJson<{ sealed?: string }>(this.file, {}).sealed
    if (!said || !this.sealer) return null
    try {
      const { url, key } = JSON.parse(this.sealer.open(said)) as { url: string; key: string }
      const to = botAddress(url), with_ = botKey(key)
      return to && with_ ? { url: to, key: with_ } : null
    } catch {
      return null // sealed on another computer, or damaged: it is asked for again
    }
  }

  status(): GrokBotStatus {
    const k = this.kept()
    return k ? { ready: true, host: k.url.host } : { ready: false }
  }

  save(input: { url: string; key: string }): GrokBotStatus {
    const url = botAddress(String(input?.url || '')), key = botKey(String(input?.key || ''))
    if (!url) throw new Error('That is not a webhook address. Copy it from the routine in Grok Bot: it starts with https://')
    if (!key) throw new Error('That is not a webhook key. Copy it from the routine in Grok Bot.')
    if (!this.sealer) throw new Error('This computer has no safe place for the key, so Ensemble does not keep it.')
    writeJson(this.file, { sealed: this.sealer.seal(JSON.stringify({ url: url.href, key })) })
    return this.status()
  }

  forget(): GrokBotStatus {
    removeJson(this.file)
    return this.status()
  }

  async send(raw: string): Promise<GrokBotSent> {
    const text = String(raw || '').trim()
    const to = this.kept()
    if (!text) return { ok: false, message: 'Write what the Bot should do first.' }
    if (text.length > BOT_SEND_MAX) return { ok: false, message: `That is too long. Keep it under ${BOT_SEND_MAX.toLocaleString('en-US')} characters.` }
    if (!to) return { ok: false, message: 'Add the address and key of a routine first.' }
    if (this.demo) return { ok: true }
    let res: Response
    try {
      res = await this.request(to.url.href, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { Authorization: `Bearer ${to.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }),
      })
    } catch {
      return { ok: false, unsure: true, message: 'No answer came from Grok Bot. Look in its chat before you send this again.' }
    }
    void res.body?.cancel().catch(() => {})
    // By xAI's page only 200 means that the routine took it. Its own words are not shown: they may name the address.
    if (res.status === 200) return { ok: true }
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'Grok Bot did not accept the key. Copy the current one from the routine.' }
    if (res.status === 404 || res.status === 410) return { ok: false, message: 'That routine is not there any more. Copy the address from the routine again.' }
    if (res.status === 429) return { ok: false, message: 'This routine has reached its hourly limit. Try again later.' }
    if (res.status >= 500) return { ok: false, unsure: true, message: 'Grok Bot answered with an error and may have started all the same. Look in its chat before you send this again.' }
    return { ok: false, message: 'Grok Bot did not start. Check in Grok Bot that the routine is not paused.' }
  }
}
