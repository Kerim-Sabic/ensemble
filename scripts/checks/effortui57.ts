import type { Ctx } from './ctx'
import { EFFORT_HINT, PERSISTENT, effortChoices, effortLabel, runLabel } from '../../src/renderer/src/lib/util'

// Persistent reasoning in the effort menus (src/renderer/src/lib/util.ts): shown only when a model lists
// it, apart from the usual efforts, never confused with Max mode, and a hand-set effort is never reset.
// Invented model lists only.
export default async function effortUiChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const astra = ['low', 'medium', 'high', 'xhigh', 'persistent']
  same('effort: Persistent is apart from the usual efforts when the model lists it', effortChoices(astra), { plain: ['low', 'medium', 'high', 'xhigh'], persistent: true, missing: null })
  same('effort: never offered when the model does not list it', effortChoices(['low', 'medium', 'high']).persistent, false)
  same('effort: Ultra is the chat\'s mode, not an effort', effortChoices(['low', 'high', 'ultra']).plain, ['low', 'high'])
  same('effort: a hand-set Persistent on a model without it is kept and named, not reset', effortChoices(['low', 'medium', 'high'], 'persistent').missing, 'persistent')
  same('effort: a hand-set effort the model offers is not missing', [effortChoices(astra, 'persistent').missing, effortChoices(astra, 'high').missing, effortChoices(astra, null).missing], [null, null, null])
  same('effort: readable names, the provider\'s own word capitalised', [effortLabel('xhigh'), effortLabel('persistent'), effortLabel('max'), effortLabel('turbo'), effortLabel(null)], ['Extra high', 'Persistent', 'Max', 'Turbo', ''])
  check('effort: Persistent says it takes longer and uses more allowance', /longer/i.test(EFFORT_HINT[PERSISTENT]) && /allowance/i.test(EFFORT_HINT[PERSISTENT]))
  same('effort: a task run with Persistent reads as reasoning, not as an effort level', [runLabel({ modelLabel: 'Astra 6.3', effort: 'persistent' }), runLabel({ modelLabel: 'Opus 5.5', effort: 'xhigh' }), runLabel({ model: 'sonnet' })], ['Astra 6.3 · Persistent reasoning', 'Opus 5.5 · Extra high effort', 'sonnet'])
}
