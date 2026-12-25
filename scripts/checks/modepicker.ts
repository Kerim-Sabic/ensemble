import type { Ctx } from './ctx'
import { WORK_MODES, type WorkMode } from '../../src/shared/types'
import { effectiveMode } from '../../src/shared/auto'
import { PRIMARY_MODES, SPECIALIST_MODES, activeMode, modeHint, pickMode, pillLabel, runsMax, showsModelPicker, type ModeChoice, type ModeState } from '../../src/renderer/src/components/chat/composer/modes'

// The way of working picker (src/renderer/src/components/chat/composer/modes.ts): Auto, Quick and Max
// first, the other ways one level down, and Max pinned for the chat. These hold what each choice does.
export default async function modePickerChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const S = (mode: WorkMode, pinned = false): ModeState => ({ mode, pinned })
  const after = (choices: ModeChoice[], from: ModeState = S('chat')): ModeState => choices.reduce((s, x) => pickMode(x, s), from)

  same('mode picker: three ways to choose from: Auto, Quick, Max', PRIMARY_MODES, ['chat', 'quick', 'ultra'])
  same('mode picker: the specialised modes are one level down', [...SPECIALIST_MODES].sort(), ['council', 'direct', 'plan', 'research', 'thorough'])
  check('mode picker: every way of working is reachable', WORK_MODES.every((m) => PRIMARY_MODES.includes(m) || SPECIALIST_MODES.includes(m) || m === 'gocrazy'))

  same('mode picker: the pill names the way', [pillLabel(S('chat')), pillLabel(S('direct')), pillLabel(S('ultra')), pillLabel(S('plan')), pillLabel(S('chat', true)), pillLabel(S('direct', true))], ['Auto', 'Direct', 'Max', 'Plan first', 'Max · pinned', 'Direct'])

  // Max for one message, then pinned, then unpinned.
  same('mode picker: Max picked unpinned is for the next message only', pickMode('ultra', S('chat')), S('ultra'))
  same('mode picker: pinning shows Max pinned at once, whatever was picked for the message', [pickMode('pin', S('chat')), pickMode('pin', S('direct')), pickMode('pin', S('ultra'))], [S('chat', true), S('chat', true), S('chat', true)])
  check('mode picker: a plain message with Max pinned reads Max and runs at Max', activeMode(S('chat', true)) === 'ultra' && runsMax(S('chat', true)) && effectiveMode(undefined, true) === 'ultra')
  same('mode picker: Max chosen again while pinned changes nothing', pickMode('ultra', S('chat', true)), S('chat', true))
  same('mode picker: unpinning keeps a way picked for the message, but not Go crazy', [pickMode('pin', S('chat', true)), pickMode('pin', S('direct', true)), pickMode('pin', S('gocrazy', true))], [S('chat'), S('direct'), S('chat')])
  same('mode picker: Auto also unpins Max, or the message would still go at Max', pickMode('chat', S('chat', true)), S('chat'))

  // Direct with Max pinned: one model, the one picked by hand, and the pin stays.
  const direct = pickMode('direct', S('chat', true))
  check('mode picker: Direct with Max pinned keeps the pin', direct.mode === 'direct' && direct.pinned)
  check('mode picker: Direct keeps its model picker, even with Max pinned', showsModelPicker(S('direct')) && showsModelPicker(direct))
  check('mode picker: at Max the model picker steps aside (the strongest model is chosen)', !showsModelPicker(S('ultra')) && !showsModelPicker(S('chat', true)) && !showsModelPicker(S('gocrazy', true)))
  check('mode picker: Direct with Max pinned is sent as Direct', effectiveMode(direct.mode, true) === 'direct' && !runsMax(direct))
  check('mode picker: the plain ways keep the model picker', showsModelPicker(S('chat')) && SPECIALIST_MODES.every((m) => showsModelPicker(S(m))))

  // The older ways, chosen from the second level, keep the pin as it was.
  check('mode picker: a specialist way keeps the pin as it was', SPECIALIST_MODES.every((m) => pickMode(m, S('chat')).mode === m && !pickMode(m, S('chat')).pinned && pickMode(m, S('chat', true)).pinned))

  // Go crazy needs pinned Max.
  same('mode picker: Go crazy does nothing until Max is pinned', pickMode('gocrazy', S('chat')), S('chat'))
  same('mode picker: Go crazy with Max pinned, and chosen again to leave it', [pickMode('gocrazy', S('chat', true)), pickMode('gocrazy', S('gocrazy', true))], [S('gocrazy', true), S('chat', true)])
  check('mode picker: Go crazy runs at Max', runsMax(S('gocrazy', true)) && !runsMax(S('gocrazy')))
  check('mode picker: the Go crazy hint says to pin Max first', modeHint('gocrazy', S('chat')) === 'Pin Max first')

  // A round trip ends where it started.
  same('mode picker: pin, Direct, Max, unpin, Auto ends at Auto unpinned', after(['pin', 'direct', 'ultra', 'pin', 'chat']), S('chat'))
  check('mode picker: each choice says in one line when to take it', (['chat', 'quick', 'ultra', ...SPECIALIST_MODES] as ModeChoice[]).every((x) => /^(For|When) /.test(modeHint(x, S('chat'))) && modeHint(x, S('chat')).length <= 48))
  check('mode picker: every hint is a sentence of its own', (['pin', 'chat', 'direct', 'ultra', 'gocrazy', ...SPECIALIST_MODES] as ModeChoice[]).every((x) => [false, true].every((p) => modeHint(x, S('chat', p)).length > 8)))
}
