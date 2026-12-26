// Signing one account in from the first-start screen: through its own program, in one press.
import { useState } from 'react'
import type { Account, AccountCandidate, Provider, SetupStatus } from '@shared/types'
import { makerName } from '@shared/first'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { geminiWay, grokWay } from '../Accounts'

/** Whether this provider's program is there, can be fetched on the way, or cannot be had on this computer. */
export function wayOf(p: Provider, status: SetupStatus | null): 'ready' | 'download' | 'unsupported' {
  if (p === 'gemini') return geminiWay(status)
  if (p === 'grok') return grokWay(status)
  return p === 'claude' && status && !status.claude ? 'download' : 'ready'
}

export function useConnect(status: SetupStatus | null, onStatus: (s: SetupStatus) => void, found: AccountCandidate[] | null) {
  const run = useStore((s) => s.run)
  const [busy, setBusy] = useState<Provider | null>(null)
  const [account, setAccount] = useState<string | null>(null)
  const [problem, setProblem] = useState('')

  const connect = async (provider: Provider): Promise<void> => {
    setProblem('')
    setBusy(provider)
    try {
      const name = makerName(provider)
      if (provider === 'claude' && status && !status.claude) {
        const ok = await api.installClaude().catch(() => false)
        onStatus(await api.setupStatus().catch(() => status))
        if (!ok) return setProblem('Claude’s program could not be downloaded. Check the internet connection, then try again.')
      }
      const s = useStore.getState()
      const mine = s.accounts.filter((a) => a.provider === provider)
      // The program's usual folder, so that it is the same sign-in its own app uses. One that is on the team and signed
      // out is signed in again and never added twice.
      let a: Account | null | undefined = mine.find((x) => s.statuses[x.id]?.state !== 'ready')
      if (!a) {
        const usual = !mine.some((x) => x.configDir === null) && !found?.some((c) => c.provider === provider && c.configDir === null && c.signedIn)
        a = await run(api.addAccount(usual || provider === 'gemini' ? { name, provider, configDir: null } : { name: `${name} ${mine.length + 2}`, provider, create: true }))
      }
      if (!a) return setProblem(`${name} could not be prepared for signing in. Try again in a moment.`)
      setAccount(a.id)
      await run(api.login(a.id))
    } finally {
      setBusy(null)
    }
  }
  return { connect, busy, account, problem, leave: () => setAccount(null) }
}
