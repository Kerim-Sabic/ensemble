import type { ModelOption, Pace } from './types'

/**
 * The speed a model runs at for a chat's pace, as the provider's own id, or undefined for its standard speed.
 * Only speeds inside the plan are ever chosen here: one that costs money beyond it needs the person's own yes.
 */
export function speedFor(model: Pick<ModelOption, 'speeds'> | undefined, pace: Pace | undefined): string | undefined {
  const inside = pace ? (model?.speeds || []).filter((s) => !s.extra) : []
  return (pace === 'fastest' ? inside.at(-1) : inside[0])?.id
}
