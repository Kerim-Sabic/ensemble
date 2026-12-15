// Voice (Canvas): reading what was said into the message box. A command counts only as the
// whole of what was said, or (send, goal) as its own last sentence; everything else is dictation.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Ctx } from './ctx'
import { VOICE_DOWNLOAD_MB, VOICE_MODEL, VOICE_MODELS, VOICE_REVISION, VOICE_RUNTIME, VOICE_VOCABULARY } from '../../src/renderer/src/components/chat/composer/voice-protocol'
import { AUTO_LANGUAGES, joinDictation, pauseBeforeEnd, readSpoken, tidySpeech, VOICE_LANGUAGES, WHISPER_CODES } from '../../src/renderer/src/components/chat/composer/voice-commands'
import { collapseRepeats, normalizeLevel, splitAtPauses, trimSilence } from '../../src/renderer/src/components/chat/composer/voice-audio'
import { modelKey, readyTier } from '../../src/renderer/src/components/chat/composer/voice'

export default async function (c: Ctx): Promise<void> {
  const cmd = (s: string, on = true): string | null => readSpoken(s, on).command
  const words = (s: string): string => readSpoken(s).text

  // The whole utterance is the command.
  c.same('alone: send', ['Send.', 'send it', 'Send it!', 'Okay, send it.', 'Please send.', 'Send the message.', ' SEND '].map((s) => cmd(s)), ['send', 'send', 'send', 'send', 'send', 'send', 'send'])
  c.same('alone: stop', ['Stop.', 'stop', 'Stop!', 'Stop it.', 'Stop now.', 'Okay stop.'].map((s) => cmd(s)), ['stop', 'stop', 'stop', 'stop', 'stop', 'stop'])
  c.same('alone: new chat', ['New chat.', 'Start a new chat.', 'Open a new chat please.'].map((s) => cmd(s)), ['new-chat', 'new-chat', 'new-chat'])
  c.same('alone: ultra on and off', ['Ultra on.', 'Turn ultra on.', 'Turn on Ultra mode.', 'Ultra off.', 'Turn off ultra.', 'Switch Ultra off please.'].map((s) => cmd(s)), ['ultra-on', 'ultra-on', 'ultra-on', 'ultra-off', 'ultra-off', 'ultra-off'])
  c.same('alone: make this a goal', ['Make this a goal.', 'make it a goal', 'Set this as a goal.'].map((s) => cmd(s)), ['goal', 'goal', 'goal'])
  c.same('alone: Max, the name shown now', ['Pin Max.', 'Max on.', 'Turn Max on please.', 'Unpin Max.', 'Max off.', 'Turn off Max.'].map((s) => cmd(s)), ['ultra-on', 'ultra-on', 'ultra-on', 'ultra-off', 'ultra-off', 'ultra-off'])
  c.same('Max inside a sentence is dictation', ['Pin Max to the top of the list.', 'Turn Max on in the settings.', 'Plan the launch. Max on.'].map((s) => cmd(s)), [null, null, null])
  c.check('a command said alone leaves nothing to type', words('Send it.') === '' && words('Ultra on.') === '')

  // A message that ends with its own "send it" or "make this a goal".
  const a = readSpoken('Fix the login bug on the pricing page. Send it.')
  c.same('at the end: dictation, then send', a, { text: 'Fix the login bug on the pricing page.', command: 'send' })
  c.same('at the end after a comma', readSpoken('Add dark mode to the settings, send it.'), { text: 'Add dark mode to the settings', command: 'send' })
  c.same('at the end: make this a goal', readSpoken('All tests pass and the build is green. Make this a goal.'), { text: 'All tests pass and the build is green.', command: 'goal' })
  c.same('at the end with a filler', readSpoken('Rename the button to Save. Okay, send it.'), { text: 'Rename the button to Save.', command: 'send' })

  // Commands that are only ever said alone are not taken from the end of a sentence.
  c.same('stop at the end is dictation', readSpoken('Run the tests. Stop.'), { text: 'Run the tests. Stop.', command: null })
  c.same('new chat at the end is dictation', cmd('That is all for this one. New chat.'), null)
  c.same('ultra at the end is dictation', cmd('Plan the launch. Ultra on.'), null)

  // Sentences that merely contain the words stay dictation.
  const ordinary = [
    'Stop the server when the tests finish.',
    "Don't stop until the build is green.",
    'Write the email to the client and send it.',
    'Write the email, and send it to the team.',
    'What should I send?',
    'Can you send it?',
    'Send it?',
    'Draft the reply. Then send it.',
    'Send the report to Amira.',
    'Make this a goal for the whole team.',
    'Make this a goal?',
    'We need a new chat feature in the app.',
    'Open a new chat window when I click the button.',
    'Turn ultra on in the settings page.',
    'The ultra on switch is broken.',
    'Stop sign detection should work at night.',
    'I want to stop paying for the old plan.',
    'Send',
    'Please send me the numbers. Stop guessing.',
    'fix the bug send it',
  ]
  const hijacked = ordinary.filter((s) => (s === 'Send' ? false : cmd(s) !== null))
  c.check('sentences that merely contain a command word stay dictation', !hijacked.length, JSON.stringify(hijacked))
  c.same('a bare word "Send" with nothing else is the command', cmd('Send'), 'send')
  c.same('dictation keeps every word', words('Stop the server when the tests finish.'), 'Stop the server when the tests finish.')

  // With spoken commands turned off, everything is dictation.
  c.same('commands off: all dictation', ['Send it.', 'Stop.', 'Fix it. Send it.', 'Ultra on.'].map((s) => readSpoken(s, false)), [
    { text: 'Send it.', command: null },
    { text: 'Stop.', command: null },
    { text: 'Fix it. Send it.', command: null },
    { text: 'Ultra on.', command: null },
  ])

  // What the speech model writes for silence or noise is dropped.
  c.same('markers for silence and noise are dropped', [tidySpeech(' [BLANK_AUDIO] '), tidySpeech('(music) Hello there.'), tidySpeech('Hello   world')], ['', 'Hello there.', 'Hello world'])
  c.same('nothing heard is nothing', readSpoken('  [BLANK_AUDIO]  '), { text: '', command: null })
  c.same('punctuation alone (a breath, a keyboard) is nothing', [tidySpeech('.'), tidySpeech(' ... '), tidySpeech('Ok.'), tidySpeech('Šta je ovo?')], ['', '', 'Ok.', 'Šta je ovo?'])

  // Dictation goes after what is already in the box.
  c.same('joining dictation to the box', [joinDictation('', 'Hello.'), joinDictation('Fix the bug.', 'Then run the tests.'), joinDictation('Line one\n', 'line two'), joinDictation('Text  ', ''), joinDictation('Ends with space ', 'next')], ['Hello.', 'Fix the bug. Then run the tests.', 'Line one\nline two', 'Text  ', 'Ends with space next'])

  c.check('the languages offered include English and Bosnian', VOICE_LANGUAGES.some((l) => l.id === 'english') && VOICE_LANGUAGES.some((l) => l.id === 'bosnian'))

  // The speech model often writes no punctuation. Then a pause in the recording before the last
  // words is what marks "send it" off as its own sentence, and nothing else does.
  c.same('with a pause, an unpunctuated closing command counts', readSpoken('Check whether the tests pass Send it', true, { pause: true }), { text: 'Check whether the tests pass', command: 'send' })
  c.same('with a pause: make this a goal', readSpoken('all tests pass and the build is green make this a goal', true, { pause: true }), { text: 'all tests pass and the build is green', command: 'goal' })
  c.same('without a pause it stays dictation', readSpoken('Check whether the tests pass send it'), { text: 'Check whether the tests pass send it', command: null })
  const joined = ['Write the email and send it', 'Draft it then send it', 'Can you send it?', 'I want you to send it', 'We should send it', 'Fix it and make this a goal']
  c.same('with a pause, words joined to the sentence stay dictation', joined.map((s) => readSpoken(s, true, { pause: true }).command), joined.map(() => null))
  c.same('with a pause but commands off: dictation', readSpoken('Check the tests Send it', false, { pause: true }).command, null)

  // Pauses, measured on synthetic recordings: a tone for speech, silence for a pause.
  const clip = (...parts: [number, boolean][]): Float32Array => {
    const out: number[] = []
    for (const [secs, loud] of parts) for (let i = 0; i < Math.round(secs * 16000); i++) out.push(loud ? 0.25 * Math.sin(i * 0.11) * (0.6 + 0.4 * Math.sin(i * 0.0007)) : 0.001 * Math.sin(i * 1.7))
    return Float32Array.from(out)
  }
  c.same('pause before the end: speech, a pause, a short last phrase', pauseBeforeEnd(clip([0.3, false], [2.2, true], [0.7, false], [0.6, true], [0.4, false])), true)
  c.same('no pause: one stretch of speech', pauseBeforeEnd(clip([0.3, false], [3, true], [0.4, false])), false)
  c.same('a long last stretch is not a closing command', pauseBeforeEnd(clip([2, true], [0.7, false], [2.6, true], [0.3, false])), false)
  c.same('a short phrase alone has nothing before it', pauseBeforeEnd(clip([0.6, false], [0.6, true], [0.4, false])), false)
  c.same('a brief gap inside speech is not a pause', pauseBeforeEnd(clip([2, true], [0.2, false], [0.6, true], [0.3, false])), false)

  // The speech runtime runs only when its bytes match the fingerprints pinned in the code. They must
  // be those of the onnxruntime-web package that is installed: an upgrade that forgets them fails here.
  const ort = path.join(process.cwd(), 'node_modules', 'onnxruntime-web')
  const version = JSON.parse(fs.readFileSync(path.join(ort, 'package.json'), 'utf8')).version
  same(c, 'the pinned runtime is the installed onnxruntime-web', VOICE_RUNTIME.version, version)
  const sha = (f: string): string => createHash('sha256').update(fs.readFileSync(path.join(ort, 'dist', f))).digest('hex')
  same(c, 'the pinned fingerprints are those of its files', [sha(VOICE_RUNTIME.mjs.name), sha(VOICE_RUNTIME.wasm.name)], [VOICE_RUNTIME.mjs.sha256, VOICE_RUNTIME.wasm.sha256])
}

/** 7.0.3: the large model on capable graphics cards, what is done to a recording before Whisper hears it, and who is asked before which download. */
export async function voiceModels(c: Ctx): Promise<void> {
  // Both models are pinned to a commit of their repository, and the sizes the person reads are those of the files fetched.
  const commit = /^[0-9a-f]{40}$/
  same(c, 'both speech models are pinned to a commit', [commit.test(VOICE_MODELS.large.revision), commit.test(VOICE_MODELS.small.revision)], [true, true])
  same(c, 'the large model: Whisper large-v3-turbo, half precision, on the graphics card', [VOICE_MODELS.large.model, VOICE_MODELS.large.revision, VOICE_MODELS.large.dtype, VOICE_MODELS.large.device], [
    'onnx-community/whisper-large-v3-turbo',
    '360ebcde2559d60bb474678be3c1de9ef347d01a',
    { encoder_model: 'fp16', decoder_model_merged: 'fp16' },
    'webgpu',
  ])
  same(c, 'the small model is still the one 7.0.2 downloaded, so nobody downloads it twice', [VOICE_MODELS.small.model, VOICE_MODELS.small.revision, VOICE_MODELS.small.dtype, VOICE_MODEL, VOICE_REVISION], [
    'onnx-community/whisper-base',
    '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    'q8',
    'onnx-community/whisper-base',
    '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
  ])
  // Bytes of each file at the pinned revision (Hugging Face file list, 2026-12-15), plus the two runtime files.
  const runtime = 53057 + 26861777
  const files = {
    large: [1274342603, 344227339, 2480617, 282843, 1332, 3897, 340],
    small: [23201314, 53693315, 2480466, 282682, 2243, 3832, 339],
  }
  const mb = (t: 'large' | 'small'): number => Math.round((files[t].reduce((a, b) => a + b, 0) + runtime) / 1e6)
  c.check('the sizes the person is told match the files', Math.abs(VOICE_MODELS.large.mb - mb('large')) <= 5 && Math.abs(VOICE_MODELS.small.mb - mb('small')) <= 2, `${VOICE_MODELS.large.mb} vs ${mb('large')}, ${VOICE_MODELS.small.mb} vs ${mb('small')}`)
  same(c, 'VOICE_DOWNLOAD_MB is the large download', VOICE_DOWNLOAD_MB, VOICE_MODELS.large.mb)
  const worker = fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components/chat/composer/voice-worker.ts'), 'utf8')
  c.check('the worker loads each model at its pinned revision, after the runtime fingerprint check', /revision: m\.revision/.test(worker) && worker.indexOf('await verifiedRuntime(') > 0 && worker.indexOf('await verifiedRuntime(') < worker.indexOf("make('large')"))
  c.check('the worker falls back to the small model when the card fails', /catch \{[\s\S]{0,120}fall back to the small model/.test(worker) && /asr = await make\('small'\)/.test(worker))

  // Who is asked: 7.0.2's '1' means the small model is here; a model is "here" only at its exact revision.
  same(c, 'which model is here, from what was remembered', [readyTier(null), readyTier('1'), readyTier(modelKey('small')), readyTier(modelKey('large')), readyTier('onnx-community/whisper-large-v3-turbo@0000000000000000000000000000000000000000')], [null, 'small', 'small', 'large', null])
  c.check('the remembered names carry the revision', modelKey('large').endsWith('@' + VOICE_MODELS.large.revision) && modelKey('small').endsWith('@' + VOICE_MODELS.small.revision))

  // The words Whisper is told to expect, spelled as they should be written.
  for (const name of ['Ensemble', 'Claude', 'ChatGPT', 'Gemini', 'Codex', 'Vercel', 'YouTube', 'Go crazy']) c.check(`the vocabulary spells ${name}`, VOICE_VOCABULARY.includes(name))
  c.check('the automatic language is offered and its languages are known to Whisper', VOICE_LANGUAGES.some((l) => l.id === 'auto') && AUTO_LANGUAGES.every((l) => WHISPER_CODES[l]))

  // Recordings: speech is a tone with a moving level, silence is quiet noise.
  let seed = 7
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const make = (...parts: [number, 'speech' | 'quiet' | 'click'][]): Float32Array => {
    const out: number[] = []
    for (const [secs, kind] of parts)
      for (let i = 0; i < Math.round(secs * 16000); i++)
        out.push(kind === 'speech' ? 0.2 * Math.sin(i * 0.13) * (0.55 + 0.45 * Math.sin(i * 0.0009)) + 0.002 * rand() : kind === 'click' && i < 400 ? 0.5 * rand() : 0.002 * rand())
    return Float32Array.from(out)
  }
  const t = trimSilence(make([2, 'quiet'], [3, 'speech'], [2.5, 'quiet']))
  c.check('silence before and after speech is cut, keeping a short margin', Math.abs(t.length / 16000 - (3 + 0.3 + 0.4)) < 0.15, `${(t.length / 16000).toFixed(2)} s`)
  same(c, 'a recording of only room noise leaves nothing to hear', trimSilence(make([4, 'quiet'])).length, 0)
  same(c, 'single clicks in room noise are not speech', trimSilence(make([1, 'quiet'], [0.4, 'click'], [1, 'quiet'], [0.4, 'click'], [1, 'quiet'])).length, 0)
  const speechOnly = make([3, 'speech'])
  same(c, 'speech with no silence around it is kept whole', trimSilence(speechOnly).length, speechOnly.length)

  const quiet = make([2, 'speech']).map((x) => x * 0.3)
  const up = normalizeLevel(quiet)
  const peak = (a: Float32Array): number => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
  c.check('quiet speech is brought up to about 0.9', peak(up) > 0.8 && peak(up) <= 1, peak(up).toFixed(3))
  const loud = speechOnly.map((x) => x * 4.4)
  same(c, 'speech already loud is left as it is', normalizeLevel(loud), loud)
  c.check('the gain is capped: near silence is not blown up into noise', peak(normalizeLevel(make([2, 'quiet']))) <= 16 * 0.0021)

  const short = make([12, 'speech'])
  same(c, 'speech under 30 seconds is one piece', splitAtPauses(short).length, 1)
  const long = make([20, 'speech'], [0.6, 'quiet'], [19, 'speech'], [0.6, 'quiet'], [25, 'speech'])
  const pieces = splitAtPauses(long)
  const ends: number[] = []
  let at = 0
  for (const p of pieces.slice(0, -1)) ends.push((at += p.length) / 16000)
  c.check('long speech is split into pieces of at most 30 seconds', pieces.length === 3 && pieces.every((p) => p.length <= 30 * 16000), pieces.map((p) => (p.length / 16000).toFixed(1)).join(' '))
  c.check('the cuts fall inside the pauses', Math.abs(ends[0] - 20.3) < 0.35 && Math.abs(ends[1] - 39.9) < 0.35, ends.join(' '))
  same(c, 'no audio is lost or repeated between pieces', pieces.reduce((n, p) => n + p.length, 0), long.length)

  same(c, 'a phrase looped by the model is kept once', [collapseRepeats('Thank you. Thank you. Thank you. Thank you.'), collapseRepeats('the end the end the end of it'), collapseRepeats('Send it. Send it.')], ['Thank you.', 'the end of it', 'Send it. Send it.'])
}

function same(c: Ctx, name: string, got: unknown, want: unknown): void {
  c.same(name, got, want)
}
