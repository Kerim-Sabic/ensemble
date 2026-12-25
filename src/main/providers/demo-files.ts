// What the scripted team writes and what its commands print. Whole little files, so watching the demo work looks the
// way watching a real team does. The reviewer's report names two lines (checkout.ts:18 and Pricing.tsx:42): keep them there.

export const CHECKOUT = `import { post } from './client'
import { verifySignature } from './signature'
import { activatePlan } from '../plans/activate'
import type { Plan, Session } from '../types'

/** Starts a checkout for a plan. What it costs is decided on the server, never in the page. */
export async function createCheckout(plan: Plan) {
  return post<Session>('/api/checkout', { plan })
}

/** The payment provider calls this when something about a checkout changes. */
export async function handleWebhook(req: Request): Promise<Response> {
  const body = await req.text()
  if (!verifySignature(body, req.headers.get('x-signature'))) return new Response(null, { status: 401 })

  const event = JSON.parse(body) as { id: string; type: string; plan: string }
  // Only a finished payment changes a plan. Everything else is fine to ignore.
  if (event.type !== 'checkout.completed') return new Response(null, { status: 204 })

  // The same event can arrive twice: activating a plan again changes nothing.
  await activatePlan(event.plan, { event: event.id })
  return Response.json({ received: true })
}
`

export const PRICING = `import { useState } from 'react'
import { createCheckout } from '../api/checkout'
import { usePlan } from '../hooks/usePlan'
import { TIERS, type Tier } from '../plans/tiers'
import { Segmented } from '../ui/Segmented'
import { TierCard } from '../ui/TierCard'

const PERIODS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual', note: 'Save 20%' },
] as const

export function Pricing() {
  const { period, setPeriod } = usePlan()
  const [busy, setBusy] = useState<string | null>(null)

  return (
    <main className="pricing">
      <header className="pricing-head">
        <h1>Pick the plan that fits</h1>
        <p>Start free. Change or cancel whenever you like.</p>
        <Segmented label="How often you pay" value={period} onChange={setPeriod} options={PERIODS} />
      </header>

      <ul className="tiers">
        {TIERS.map((tier) => (
          <TierCard
            key={tier.id}
            tier={tier}
            price={tier.prices[period]}
            busy={busy === tier.id}
            onChoose={() => choose(tier)}
          />
        ))}
      </ul>
    </main>
  )

  async function choose(tier: Tier) {
    setBusy(tier.id)
    try {
      // The plan goes on as it is: the page never works out an amount.
      const session = await createCheckout({ id: tier.id, period })
      window.location.assign(session.url)
    } finally {
      setBusy(null)
    }
  }
}
`

export const CHECKOUT_TEST = `import { describe, expect, it, vi } from 'vitest'
import { activatePlan } from '../plans/activate'
import { createCheckout, handleWebhook } from './checkout'
import { signed } from '../test/signed'

vi.mock('../plans/activate')

describe('createCheckout', () => {
  it('posts the plan and returns the session', async () => {
    const session = await createCheckout({ id: 'team', period: 'annual' })
    expect(session.url).toMatch(/^https:/)
  })

  it('says so when the plan is unknown', async () => {
    await expect(createCheckout({ id: 'nope', period: 'monthly' })).rejects.toThrow('Unknown plan')
  })
})

describe('handleWebhook', () => {
  it('activates the plan once the payment is complete', async () => {
    const res = await handleWebhook(signed({ id: 'e1', type: 'checkout.completed', plan: 'team' }))
    expect(res.status).toBe(200)
    expect(activatePlan).toHaveBeenCalledWith('team', { event: 'e1' })
  })

  it('ignores every other kind of event', async () => {
    const res = await handleWebhook(signed({ id: 'e2', type: 'checkout.expired', plan: 'team' }))
    expect(res.status).toBe(204)
    expect(activatePlan).not.toHaveBeenCalled()
  })

  it('turns away a request that is not signed', async () => {
    const res = await handleWebhook(new Request('https://shop.example/hook', { method: 'POST', body: '{}' }))
    expect(res.status).toBe(401)
  })
})
`

export const ACCOUNT = `import { useAccount } from '../hooks/useAccount'
import { usePlan } from '../hooks/usePlan'
import { Button } from '../ui/Button'
import { Row } from '../ui/Row'

export function Account() {
  const { name, email, signOut } = useAccount()
  const { plan, period } = usePlan()

  return (
    <main className="account">
      <h1>Your account</h1>
      <Row label="Name">{name}</Row>
      <Row label="Email">{email}</Row>
      <Row label="Plan">
        {plan.name}, paid {period === 'annual' ? 'once a year' : 'every month'}
      </Row>
      <Button onClick={signOut}>Sign out</Button>
    </main>
  )
}
`

/** A file the way the read tool hands it over: every line with its number in front. */
export const numbered = (text: string): string =>
  text
    .replace(/\n$/, '')
    .split('\n')
    .map((l, i) => `${String(i + 1).padStart(6)}\t${l}`)
    .join('\n')

/** What a web search hands back. */
export const found = (query: string, pages: [title: string, url: string][]): string =>
  `Web search results for query: "${query}"\n\nLinks: ${JSON.stringify(pages.map(([title, url]) => ({ title, url })))}`

export const PRICING_PAGES: [string, string][] = [
  ['Plans and pricing', 'https://www.example.com/pricing'],
  ['Compare plans: Free, Pro and Business', 'https://www.example.org/plans'],
  ['Pricing for teams of every size', 'https://www.example.net/pricing'],
  ['What an annual discount does to churn', 'https://blog.example.com/annual-discount'],
  ['Three tiers or four? Notes from forty pricing pages', 'https://research.example.org/pricing-pages'],
  ['Plan names people understand', 'https://blog.example.net/plan-names'],
]

/** One version of the page an Ultra run lets four builders make. */
export const design = (v: string): string => {
  const look: Record<string, { name: string; paper: string; ink: string; accent: string; type: string }> = {
    a: { name: 'Quiet', paper: '#faf9f6', ink: '#1c1b19', accent: '#2f5d50', type: 'clamp(44px, 7vw, 104px)' },
    b: { name: 'Bold', paper: '#101318', ink: '#f3f1ea', accent: '#ff7a45', type: 'clamp(56px, 11vw, 168px)' },
    c: { name: 'Editorial', paper: '#fff', ink: '#111', accent: '#b3261e', type: 'clamp(40px, 6vw, 92px)' },
    d: { name: 'Workshop', paper: '#eceae4', ink: '#23211d', accent: '#3a56c5', type: 'clamp(38px, 5.4vw, 84px)' },
  }
  const l = look[v] || look.a
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Northwind — version ${v.toUpperCase()}</title>
<style>
  :root { --paper: ${l.paper}; --ink: ${l.ink}; --accent: ${l.accent}; color-scheme: light dark }
  * { box-sizing: border-box }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 17px/1.55 Inter, system-ui, sans-serif }
  .hero { min-height: 92svh; display: grid; align-content: end; gap: 28px; padding: clamp(24px, 5vw, 80px) }
  .hero h1 { margin: 0; max-width: 11ch; font-size: ${l.type}; line-height: .96; letter-spacing: -.035em }
  .hero p { margin: 0; max-width: 46ch; opacity: .78 }
  .go { justify-self: start; padding: 14px 22px; border-radius: 999px; background: var(--accent); color: #fff; text-decoration: none }
  .go:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px }
  @media (prefers-reduced-motion: no-preference) {
    .hero > * { animation: rise .28s cubic-bezier(.2, .8, .2, 1) both }
    .hero > :nth-child(2) { animation-delay: .05s }
    .hero > :nth-child(3) { animation-delay: .1s }
    @keyframes rise { from { opacity: 0; transform: translateY(10px) } }
  }
</style>
</head>
<body>
  <section class="hero" aria-labelledby="title">
    <h1 id="title">Fly slow. See more.</h1>
    <p>Northwind makes gliders for quiet mornings. Every wing is cut, sewn and flown by the people who sign it.</p>
    <a class="go" href="#gliders">See the gliders</a>
  </section>
</body>
</html>
`
}

const FILES: Record<string, [string, number, number][]> = {
  'src/api': [
    ['src/api/checkout.test.ts', 6, 38],
    ['src/api/session.test.ts', 5, 21],
    ['src/api/client.test.ts', 3, 12],
  ],
  'src/pages': [
    ['src/pages/Pricing.test.tsx', 7, 164],
    ['src/pages/Account.test.tsx', 4, 92],
    ['src/routes.test.tsx', 3, 40],
  ],
  all: [
    ['src/api/checkout.test.ts', 6, 38],
    ['src/api/session.test.ts', 5, 21],
    ['src/api/client.test.ts', 3, 12],
    ['src/plans/activate.test.ts', 8, 27],
    ['src/plans/tiers.test.ts', 6, 9],
    ['src/hooks/usePlan.test.ts', 9, 61],
    ['src/ui/Segmented.test.tsx', 11, 143],
    ['src/ui/TierCard.test.tsx', 12, 155],
    ['src/ui/Dialog.test.tsx', 13, 188],
    ['src/pages/Pricing.test.tsx', 7, 164],
    ['src/pages/Account.test.tsx', 4, 92],
    ['src/routes.test.tsx', 3, 40],
  ],
}

/** What a run of the tests prints: a line for each file, then the totals the caller gives. */
export function testRun(of: 'all' | 'src/api' | 'src/pages', totals: string): string {
  return ` RUN  v4.0.8\n\n${FILES[of].map(([f, n, ms]) => ` ✓ ${f} (${n} tests) ${ms}ms`).join('\n')}\n\n${totals}`
}
