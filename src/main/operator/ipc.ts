// The window's Operator calls (window.ensemble.operator*), answered in the main process. Each
// returns only what the screens need: OperatorView, the models list, licence text. Never the
// engine's port, its launch token or its process id (checked in scripts/checks/operator-shell.ts).
import type { OperatorHandoffInput } from '../../shared/operator-api'
import type { OperatorBridge } from '../../shared/operator-ui'
import type { OperatorService } from './service'

type Handlers = { [K in keyof OperatorBridge]: (...args: Parameters<OperatorBridge[K]>) => ReturnType<OperatorBridge[K]> | Awaited<ReturnType<OperatorBridge[K]>> }

const INPUT_TYPES = new Set(['mouse', 'wheel', 'text', 'copy', 'key'])

/** Only the input shapes the engine takes, with numbers kept in range. */
function cleanInputs(inputs: unknown): OperatorHandoffInput[] {
  if (!Array.isArray(inputs)) return []
  const out: OperatorHandoffInput[] = []
  for (const raw of inputs.slice(0, 50)) {
    const i = raw as Record<string, unknown>
    if (!i || typeof i !== 'object' || !INPUT_TYPES.has(String(i.type))) continue
    const clamp = (n: unknown) => Math.min(1, Math.max(0, Number(n) || 0))
    if (i.type === 'mouse' && ['move', 'down', 'up'].includes(String(i.event)))
      out.push({ type: 'mouse', event: i.event as 'move', x: clamp(i.x), y: clamp(i.y), ...(i.button === 'right' || i.button === 'middle' ? { button: i.button } : {}) })
    else if (i.type === 'wheel') out.push({ type: 'wheel', deltaX: Math.max(-5000, Math.min(5000, Number(i.deltaX) || 0)), deltaY: Math.max(-5000, Math.min(5000, Number(i.deltaY) || 0)) })
    else if (i.type === 'text' && typeof i.text === 'string') out.push({ type: 'text', text: i.text.slice(0, 2000) })
    else if (i.type === 'key' && typeof i.key === 'string') out.push({ type: 'key', key: i.key.slice(0, 40) })
    else if (i.type === 'copy') out.push({ type: 'copy' })
  }
  return out
}

export function operatorHandlers(service: () => OperatorService | null): Handlers {
  const s = (): OperatorService => {
    const x = service()
    if (!x) throw new Error('The Operator is not available here.')
    return x
  }
  return {
    operatorView: () => s().view(),
    operatorSetEnabled: (on) => s().setEnabled(!!on),
    operatorModels: () => s().readModels(),
    operatorAddKey: (provider, key) => s().addKey(String(provider), String(key)),
    operatorSignIn: () => s().signIn(),
    operatorSelectModel: (connectionId, modelId) => s().selectModel(String(connectionId), String(modelId)),
    operatorSetLimit: (monthlyUsd) => s().setLimit(Number(monthlyUsd)),
    operatorWatch: async (on) => s().watch(!!on),
    operatorInput: (inputs) => s().input(cleanInputs(inputs)),
    operatorNavigate: (action) => s().navigate(action === 'back' ? 'back' : 'reload'),
    operatorDone: () => s().done(),
    operatorStop: () => s().stop(),
    operatorLicences: () => s().licences(),
    operatorDemo: (state) => s().demo(state),
    operatorComputer: (action) => s().computer(action === 'setup' || action === 'cancel' || action === 'remove' ? action : 'refresh'),
    operatorComputerDemo: (state) => s().computerDemo(state),
  }
}
