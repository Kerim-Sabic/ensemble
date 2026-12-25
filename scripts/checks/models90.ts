import type { Ctx } from './ctx'
import { byAge } from '../../src/shared/model-list'
import type { ModelOption } from '../../src/shared/types'

// The model list an agent chooses from: the newest of each kind in full, earlier versions by name. Invented lists.
export default async function (c: Ctx): Promise<void> {
  const o = (value: string, label = value, resolvedModel?: string): ModelOption => ({ value, label, resolvedModel }) as ModelOption
  const read = (list: ModelOption[]): [string[], string[]] => { const r = byAge(list); return [r.now.map((m) => m.value), r.earlier.map((m) => m.value)] }
  c.same('models: Claude\'s short names stand for the newest version, and the numbered ones are earlier', read([o('opus', 'Opus 5.6'), o('sonnet', 'Sonnet 5.6'), o('haiku', 'Haiku 5.5'), o('claude-opus-5-5', 'Opus 5.5'), o('claude-haiku-4-5-20251001', 'Haiku 4.5'), o('claude-opus-5', 'Opus 5')]), [['opus', 'sonnet', 'haiku'], ['claude-opus-5-5', 'claude-haiku-4-5-20251001', 'claude-opus-5']])
  c.same('models: a kind that comes only numbered keeps its newest', read([o('opus', 'Opus 5.6'), o('claude-mythos-5-1', 'Mythos 5.1'), o('claude-mythos-5-2', 'Mythos 5.2')]), [['opus', 'claude-mythos-5-2'], ['claude-mythos-5-1']])
  c.same('models: ChatGPT\'s kinds are the last word of the name, in the provider\'s order', read([o('gpt-6.3-astra'), o('gpt-6.2-sol'), o('gpt-6.1-terra', 'GPT-6.1 Terra'), o('gpt-6-sol'), o('gpt-6-luna'), o('gpt-5.6-luna')]), [['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'], ['gpt-6-sol', 'gpt-5.6-luna']])
  c.same('models: names without a version are never called old, whatever their id says', read([o('gemini-4-neon', 'Gemini Neon'), o('gemini-4-carbon', 'Gemini Carbon'), o('gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'), o('gemini-pro-orchestrator', 'Orchestrator (Carbon)')])[1], [])
  c.same('models: 6.10 is newer than 6.9, and a date in the name is no version', read([o('gpt-6.9-sol'), o('gpt-6.10-sol'), o('claude-haiku-4-5-20251001')]), [['gpt-6.10-sol', 'claude-haiku-4-5-20251001'], ['gpt-6.9-sol']])
  c.same('models: an empty list, and one model', [read([]), read([o('x')])], [[[], []], [['x'], []]])
}
