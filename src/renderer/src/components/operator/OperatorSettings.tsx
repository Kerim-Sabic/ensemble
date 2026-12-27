// Settings › Operator: on or off, how its engine is, the model it thinks with, the monthly limit,
// and the computer web errands run on (OperatorComputer.tsx: set up, progress, cancel, remove).
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, KeyRound } from 'lucide-react'
import { OPERATOR_KEY_PROVIDERS, usd, type OperatorModelsView } from '@shared/operator-ui'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Spinner, Toggle, inputClass } from '../ui'
import { OperatorComputer } from './OperatorComputer'
import { useOperatorView } from './state'

type SectionProps = { title: string; children: ReactNode }
type RowProps = { label: string; hint?: string; children: ReactNode }

export function OperatorSettings({ Section, Row, showComputer = true }: { showComputer?: boolean; Section: ComponentType<SectionProps>; Row: ComponentType<RowProps> }) {
  const view = useOperatorView()
  const run = useStore((s) => s.run)
  const [models, setModels] = useState<OperatorModelsView | null>(null)
  const [provider, setProvider] = useState(OPERATOR_KEY_PROVIDERS[0].id)
  const [key, setKey] = useState('')
  const [limit, setLimit] = useState<string | null>(null)
  const [toggling, setToggling] = useState(false)
  const [adding, setAdding] = useState(false)
  const enabled = !!view?.enabled
  const engine = view?.engine.state || 'stopped'
  const ready = enabled && engine === 'ready'

  useEffect(() => {
    if (!ready) {
      setModels(null)
      return
    }
    let gone = false
    const read = (): void =>
      void api
        .operatorModels()
        .then((m) => !gone && setModels(m))
        .catch(() => {})
    read()
    // While a ChatGPT sign-in waits in the browser, look again every few seconds.
    const t = setInterval(() => models?.signingIn && read(), 2500)
    return () => {
      gone = true
      clearInterval(t)
    }
  }, [ready, view?.model.ready, models?.signingIn])

  const setOn = async (on: boolean): Promise<void> => {
    setToggling(true)
    try {
      await run(api.operatorSetEnabled(on))
    } finally {
      setToggling(false)
    }
  }
  const saveKey = async (): Promise<void> => {
    const k = key.trim()
    if (!k) return
    setKey('')
    const m = await run(api.operatorAddKey(provider, k))
    if (m) setModels(m)
  }
  const saveLimit = (): void => {
    if (limit === null) return
    const n = Number(limit.replace(/[^0-9.]/g, ''))
    setLimit(null)
    if (Number.isFinite(n) && n >= 0) void run(api.operatorSetLimit(n))
  }
  const selected = models?.connections.find((c) => c.id === models.selection?.connectionId)
  const model = selected?.models.find((m) => m.id === models?.selection?.modelId)

  const engineLine =
    engine === 'ready'
      ? `Ready${view?.engine.readyMs ? ` · started in ${(view.engine.readyMs / 1000).toFixed(1)} s` : ''}. It runs on this PC and listens only to Ensemble.`
      : engine === 'starting'
        ? 'Starting its engine and its database. The first start takes a few seconds longer.'
        : engine === 'stopping'
          ? 'Stopping.'
          : engine === 'failed'
            ? view?.engine.error || 'It could not start.'
            : 'Not running.'

  return (
    <Section title="Operator">
      <Row
        label="Use the Operator"
        hint={
          enabled
            ? 'On. The lead can hand it errands by name. It asks you before it pays, sends, signs in or deletes anything, except at full access (see Permissions).'
            : 'A teammate that runs errands on the web: finds, compares, fills in forms, books. It asks you before it pays, sends, signs in or deletes anything, except at full access (see Permissions). Off until you turn it on.'
        }
      >
        {toggling && <Spinner />}
        <Toggle checked={enabled} onChange={(on) => void setOn(on)} label="Operator" />
      </Row>
      {enabled && (
        <Row label="Engine" hint={engineLine}>
          {engine === 'starting' || engine === 'stopping' ? (
            <Spinner />
          ) : engine === 'failed' ? (
            <>
              <span className="flex items-center gap-1 text-[12px] font-medium text-bad">
                <CircleAlert className="size-3.5" /> Could not start
              </span>
              <Button size="sm" onClick={() => void setOn(true)}>
                Try again
              </Button>
            </>
          ) : engine === 'ready' ? (
            <span className="flex items-center gap-1 text-[12px] font-medium text-ok">
              <CircleCheck className="size-3.5" /> Ready
            </span>
          ) : null}
        </Row>
      )}
      {enabled && (
        <div className="srow py-3" data-setting="The model it thinks with">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">The model it thinks with</div>
              <div className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
                {!ready
                  ? 'Once it is running you can connect a model here.'
                  : view?.model.ready
                    ? `${selected?.label || view.model.provider || 'Connected'}${model ? ` · ${model.name}` : view.model.name ? ` · ${view.model.name}` : ''}${selected?.keyEnding ? ` · key ending ${selected.keyEnding}` : selected?.method === 'subscription' ? ' · ChatGPT sign-in' : ''}`
                    : 'None yet. Until a model is connected, the Operator tells the team it cannot start errands. Use an API key, or sign in with ChatGPT.'}
              </div>
            </div>
            {ready && view?.model.ready && <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" />}
          </div>
          {ready && (
            <>
              {view?.model.ready && selected && selected.models.length > 1 && (
                <select
                  aria-label="Model"
                  value={models?.selection?.modelId || ''}
                  onChange={(e) => void run(api.operatorSelectModel(selected.id, e.target.value)).then((m) => m && setModels(m))}
                  className={cn(inputClass, 'mt-2.5 h-8 py-0 pr-7 text-[12.5px]')}
                >
                  {selected.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
              {view?.model.ready && !adding ? (
                <Button size="sm" variant="ghost" className="mt-1.5 -ml-2" onClick={() => setAdding(true)}>
                  Use another key or a ChatGPT sign-in
                </Button>
              ) : (
              <>
              <form
                className="mt-2.5 flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void saveKey()
                }}
              >
                <div className="w-[136px] shrink-0">
                  <select aria-label="Provider" value={provider} onChange={(e) => setProvider(e.target.value)} className={cn(inputClass, 'h-8 py-0 pr-7 text-[12.5px]')}>
                    {OPERATOR_KEY_PROVIDERS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="relative min-w-0 flex-1">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
                  <input
                    type="password"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    placeholder={view?.model.ready ? 'Add another API key' : 'Paste an API key'}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="API key"
                    className={cn(inputClass, 'h-8 pl-8 text-[12.5px]')}
                  />
                </div>
                <Button size="sm" type="submit" disabled={key.trim().length < 8}>
                  Save key
                </Button>
              </form>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Button size="sm" variant="soft" disabled={!!models?.signingIn} onClick={() => void run(api.operatorSignIn()).then((m) => m && setModels(m))}>
                  {models?.signingIn ? (
                    <>
                      <Spinner className="size-3" /> Waiting for the sign-in in your browser
                    </>
                  ) : (
                    'Sign in with ChatGPT'
                  )}
                </Button>
                <span className="text-[11.5px] text-ink-3">Keys are sealed by the Operator on this PC and never shown again.</span>
              </div>
              </>
              )}
              {models?.error && <div className="mt-1.5 text-[12px] text-bad">{models.error}</div>}
            </>
          )}
        </div>
      )}
      {ready && (
        <Row
          label="Monthly spending limit"
          hint={
            view?.spend
              ? `API cost this month ${usd(view.spend.month)}, forecast ${usd(view.spend.forecast)}${view.spend.reached ? '. The limit is reached: new errands wait until next month or a higher limit' : ''}${view.spend.unpriced ? '. Work on a plan has no per-call price and is not counted' : ''}.`
              : 'What the Operator’s model may cost in a month. It stops starting errands once the limit is reached.'
          }
        >
          <div className="relative w-[96px]">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[12.5px] text-ink-3">$</span>
            <input
              inputMode="decimal"
              aria-label="Monthly spending limit in dollars"
              disabled={!ready}
              value={limit ?? (view?.spend?.limit != null ? String(view.spend.limit) : '')}
              placeholder="None"
              onChange={(e) => setLimit(e.target.value)}
              onBlur={saveLimit}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className={cn(inputClass, 'tabular h-8 pl-6 text-right text-[12.5px]')}
            />
          </div>
        </Row>
      )}
      {showComputer && <OperatorComputer view={view} />}

    </Section>
  )
}
