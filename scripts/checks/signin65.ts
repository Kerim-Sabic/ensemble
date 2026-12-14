import { createHash } from 'node:crypto'
import { signIn, cancelSignIn, type OAuthState } from '../../src/main/connector-auth'
import type { Ctx } from './ctx'

// Exercise MCP discovery, dynamic client registration, PKCE and our real loopback
// listener without a browser, an external request or a live social identity.
export default async function signin65(c: Ctx): Promise<void> {
  const { check, same } = c
  const issuer = 'https://auth.example.invalid'
  const resource = 'https://service.example.invalid/mcp'
  let registrations = 0
  let saves = 0
  let stored: OAuthState = {}
  const save = (s: OAuthState) => { stored = s; saves++ }
  let redirect = '', challenge = '', verified = false
  let cancelExchange = false
  let denial = false
  const mock = async (url: string | URL, init?: RequestInit) => {
    const u = new URL(url)
    if (u.pathname.endsWith('/oauth-protected-resource/mcp')) {
      return Response.json({ resource, authorization_servers: [issuer], scopes_supported: ['read'] })
    }
    if (u.origin !== issuer) throw Error('Unexpected OAuth request')
    if (u.pathname.endsWith('/oauth-authorization-server')) return Response.json({
      issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token',
      registration_endpoint: issuer + '/register', code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], response_types_supported: ['code'],
    })
    if (u.pathname === '/register') {
      registrations++
      const meta = JSON.parse(String(init?.body))
      redirect = meta.redirect_uris[0]
      return Response.json({ ...meta, client_id: 'test-client' }, { status: 201 })
    }
    if (u.pathname === '/token') {
      const values = new URLSearchParams(String(init?.body))
      verified = createHash('sha256').update(values.get('code_verifier') || '').digest('base64url') === challenge &&
        values.get('code') === 'accepted' && values.get('redirect_uri') === redirect
      if (cancelExchange) cancelSignIn()
      return Response.json({ token_type: 'Bearer', access_token: 'test-credential', expires_in: 6000 })
    }
    throw Error('Unexpected authorization endpoint')
  }
  let answered: Promise<void> = Promise.resolve()
  let bad = 0, good = 0
  const open = (url: string) => {
    const u = new URL(url)
    const cb = new URL(u.searchParams.get('redirect_uri')!)
    if (u.origin !== issuer || cb.hostname !== '127.0.0.1' || cb.protocol !== 'http:' || cb.pathname !== '/callback')
      throw Error('Unexpected callback')
    challenge = u.searchParams.get('code_challenge') || ''
    answered = (async () => {
      cb.searchParams.set('state', 'wrong')
      cb.searchParams.set('code', 'unasked')
      const wrong = await fetch(cb)
      bad = wrong.status
      await wrong.text()
      cb.searchParams.set('state', u.searchParams.get('state')!)
      cb.searchParams.set('code', 'accepted')
      if (denial) {
        cb.searchParams.set('error','access_denied')
        cb.searchParams.set('error_description','Private details from the service')
      }
      const right = await fetch(cb)
      good = right.status
      await right.text()
    })().catch(e => { cancelSignIn(); throw e })
    void answered.catch(() => {})
  }
  const attempt = async () => {
    try {
      await signIn(resource, stored, save, open, mock)
      return 'ok'
    } catch (e) {
      return (e as Error).message
    } finally {
      await answered
    }
  }
  same('Sign-in performs an OAuth code exchange', await attempt(), 'ok')
  same('An unrelated callback cannot hijack or reject a real login', [bad, good], [400, 200])
  check('Verifier matches the S256 challenge, redirect and returned code', verified)
  check('Only complete credentials are persisted, with no verifier', saves === 1 && !stored.verifier && stored.tokens?.access_token === 'test-credential')
  const before = stored
  denial = true
  const denied = await attempt()
  check('The denial explains what happened without reflecting service text or changing the grant',
    /declined/.test(denied) && !denied.includes('Private details') && stored === before && saves === 1)
  denial = false
  cancelExchange = true
  check('Cancel during token exchange wins even against a late success', /cancelled/i.test(await attempt()) && stored === before && saves === 1)
  same('Registration reused across requests on the same callback address', registrations, 1)
  const a = signIn(resource, stored, save, () => { throw Error('Already superseded') }, mock).catch(e => e.message)
  const b = signIn(resource, stored, save, cancelSignIn, mock).catch(e => e.message)
  const reasons = await Promise.all([a, b])
  check('Back-to-back sign-ins have independent cancellation and no credential overwrite',
    reasons.every(v => /cancelled/i.test(v)) && stored === before && saves === 1)
}
