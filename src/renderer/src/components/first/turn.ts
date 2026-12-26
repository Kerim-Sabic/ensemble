// Which chat was somebody's very first, until they have changed one thing in it themselves.
const KEY = 'ensemble.first.turn'
export const markFirst = (chatId: string): void => { try { localStorage.setItem(KEY, chatId) } catch { /* no line then */ } }
export const firstTurn = (): string | null => { try { return localStorage.getItem(KEY) } catch { return null } }
export const endFirst = (): void => { try { localStorage.removeItem(KEY) } catch { /* it is only a line */ } }

/** What the button that lets somebody point at the page says (components/result/Bar.tsx). */
export const CHANGE = 'Point'

export type Turn = 'none' | 'change' | 'changed'
/** What the line under the first result says. `asks`: how many messages the person has sent here. */
export function turnOf(o: { first: boolean; busy: boolean; answered: boolean; asks: number }): Turn {
  if (!o.first || o.busy || !o.answered) return 'none'
  return o.asks < 2 ? 'change' : o.asks === 2 ? 'changed' : 'none'
}
