import type { Ctx } from './ctx'
import { lately, plain } from '../../src/renderer/src/components/auto/plain'
import { friendlyError } from '../../src/renderer/src/lib/friendlyError'

// Previews that read as words, and errors that read as sentences. The cards that use them are in the window.
export default async function checks(c: Ctx): Promise<void> {
  const table = 'Done.\n| Product | Tiers | Annual discount | Source |\n| --- | --- | --- | --- |\n| Example.com | $0 / $29 / $99 | about 20% | example.com/pricing |'
  const p = plain(table)
  c.check('readable: a handoff with a table has no pipes or dashes left', !/[|]/.test(p) && !/-{3}/.test(p), p)
  c.check('readable: and still carries the words and figures', /Product/.test(p) && /\$0 \/ \$29 \/ \$99/.test(p) && /Example\.com/.test(p), p)
  c.same('readable: list marks and bold go', plain('Done.\n- Created **src/pages/Pricing.tsx** with the `three` tiers\n- Registered the route'), 'Done. · Created src/pages/Pricing.tsx with the three tiers · Registered the route')
  c.same('readable: a link keeps its words', plain('See [the brief](https://x.test/a) now'), 'See the brief now')
  c.same('readable: a heading and a quote lose their marks', plain('## Result\n> fine'), 'Result fine')

  // The end of a long message starts wherever the cut fell.
  c.same('readable: the last words of a long message start at a sentence', lately('ew layout is in. The tests pass. Nothing is left open.', true), 'The tests pass. Nothing is left open.')
  c.same('readable: or at the next point of a list', lately('he new layout\n- src/api/checkout.ts creates the session\n- a picture was saved', true), 'src/api/checkout.ts creates the session · a picture was saved')
  c.same('readable: or at the next word, with a mark that something came before', lately('ayout and the session and the picture and the tests', true), '…and the session and the picture and the tests')
  c.same('readable: code is left out of the last words, also when the text starts inside it', [lately('It is in.\n```ts\nexport const a = 1\n```\nThe tests pass.', false), lately('nst a = 1\n```\nIt is in. The tests pass.', true)], ['It is in. The tests pass.', 'It is in. The tests pass.'])
  c.same('readable: a whole message keeps its first sentence', lately('It is in. The tests pass.', false), 'It is in. The tests pass.')

  const vault = friendlyError('Projects/Storefront.md does not exist yet. Use mode "create", and search first in case the note lives under another name.')
  c.check('errors: the vault\'s agent-facing refusal becomes a sentence, and the raw text is kept', /not in the vault yet/.test(vault.text) && !/mode "create"/.test(vault.text) && /Use mode "create"/.test(vault.details || ''), JSON.stringify(vault))
  c.check('errors: an overwrite refusal says nothing was overwritten', /did not overwrite/.test(friendlyError('Ensemble/Chats/x.md already exists. Read it, then add to it with mode "append" or "section", or edit it directly.').text))
  c.check('errors: a rate limit', /too many requests/.test(friendlyError('API Error: 429 {"type":"error","error":{"type":"rate_limit_error"}}').text))
  c.check('errors: an overloaded service', /busy/.test(friendlyError('overloaded_error: Overloaded').text))
  c.check('errors: a network failure', /Could not reach/.test(friendlyError('fetch failed: ECONNRESET').text))
  c.check('errors: a lapsed sign-in', /sign-in has lapsed/.test(friendlyError('Invalid API key · Please run /login').text))
  c.check('errors: a chat that is too long', /grown too long/.test(friendlyError('prompt is too long: 214000 tokens > 200000 maximum').text))
  c.check('errors: a locked file', /in use by another program/.test(friendlyError("EBUSY: resource busy or locked, open 'notes/y.md'").text))
  c.check('errors: the agent program quitting', /stopped unexpectedly/.test(friendlyError('Claude Code process exited with code 1').text))
  c.check('errors: a bare JSON body is not shown as the message', /did not explain/.test(friendlyError('{"type":"error","error":{"type":"api_error","message":"Internal server error"}}').text))
  const own = friendlyError('Main is signed out. Sign in again from the team panel, then resend.')
  c.check('errors: a sentence that is already plain is left alone, with no details', own.text.startsWith('Main is signed out') && own.details === undefined, JSON.stringify(own))
  c.same('errors: nothing in, nothing out', friendlyError(undefined), { text: '' })
}
