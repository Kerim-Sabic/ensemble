// Grok Bot is xAI's agent in the cloud, with a computer of its own. xAI documents two ways in for another app
// (docs.x.ai/grok-bot/routine-triggers and /deep-links): a routine's webhook, which starts a run, and a link that opens
// the Bot's chat with words in its box. Neither brings the answer back: it is read in Grok Bot.

/** The most a link can carry, by xAI's own page. */
export const BOT_LINK_MAX = 1000
/** What is sent to a webhook at once: enough for a long brief. xAI names no limit. */
export const BOT_SEND_MAX = 20_000

/** What the window knows about the webhook: whether one is kept, and where it leads. Never the address or the key. */
export interface GrokBotStatus {
  ready: boolean
  host?: string
}

export type GrokBotSent = { ok: true } | { ok: false; message: string; /** It may have started all the same. */ unsure?: boolean }

export const botLink = (text: string): string => `grokbot://app/v1/prompt?text=${encodeURIComponent(text)}`

/** The webhook's address: https, a real host name, nothing hidden in it. Null when it cannot be one. */
export function botAddress(raw: string): URL | null {
  try {
    const url = new URL(raw.trim().replace(/^POST\s+/i, ''))
    const named = /^(?=.*[a-z])[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) && !/(?:^|\.)(?:localhost|local|internal)$/i.test(url.hostname)
    return url.protocol === 'https:' && !url.username && !url.password && named ? url : null
  } catch {
    return null
  }
}

/** The key alone, also when the whole header was copied. Null when it cannot be one. */
export function botKey(raw: string): string | null {
  const key = raw.trim().replace(/^authorization:\s*/i, '').replace(/^bearer\s+/i, '')
  return /^[\x21-\x7e]{8,600}$/.test(key) ? key : null
}
