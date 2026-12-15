import { createHash, randomBytes } from 'node:crypto'
import type { OAuthState } from './connector-auth'

// Desktop clients use a loopback redirect. Only read the two credential fields.
// URLs in an imported file must never control the browser or the token destination.
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly'
type Client = { client_id: string; client_secret: string }
export function googleClient(raw = ''): Client {
  if (raw.length < 65536) {
    try {
      const { client_id, client_secret } = JSON.parse(raw).installed
      if (typeof client_id === 'string' && /^[\w-]+\.apps\.googleusercontent\.com$/.test(client_id) &&
          typeof client_secret === 'string' && client_secret.trim()) return { client_id, client_secret }
    } catch { /* Never echo the uploaded contents. */ }
  }
  throw new Error('Choose the credentials JSON downloaded for a Google Desktop app OAuth client.')
}

export function googleConsent(client: Client, redirect: string, state: string) {
  const verifier = randomBytes(48).toString('base64url')
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, state,
    response_type: 'code', access_type: 'offline', prompt: 'consent',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256', scope: YOUTUBE_SCOPE,
  }).toString()
  return { url, verifier }
}

export class GoogleGrantExpired extends Error {}

export async function googleGrant(client: Client, fields: Record<string,string>, request: typeof fetch = fetch): Promise<OAuthState> {
  const res = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    body: new URLSearchParams({ ...fields, ...client }),
  }).catch(() => { throw new Error('Could not reach Google. Try again.') })
  const data = await res.json().catch(() => null) as Record<string,unknown> | null
  if (!res.ok) {
    if (res.status === 400 && fields.grant_type === 'refresh_token' && data?.error === 'invalid_grant') throw new GoogleGrantExpired('Sign in to Google again.')
    if (res.status >= 500 || res.status === 429) throw new Error('Google is temporarily unavailable. Try again later.')
    throw new Error('Google did not accept the credentials. Check the Desktop client and sign in again.')
  }
  if (!data || typeof data.access_token !== 'string' || !data.access_token ||
      ((fields.grant_type === 'authorization_code' || data.scope !== undefined) && data.scope !== YOUTUBE_SCOPE)) throw new Error('Google did not confirm read access to YouTube.')
  return {
    savedAt: Date.now(),
    tokens: {
      access_token: data.access_token, token_type: 'Bearer', scope: YOUTUBE_SCOPE,
      expires_in: Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600,
      refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : fields.refresh_token,
    },
  }
}
