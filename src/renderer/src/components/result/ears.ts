// The microphone and the speech model of the message box, for somebody who points and talks: it stays on from one point
// to the next, and what was heard can be parted at the moment a point was made. The sound stays on this computer.
import { useStore } from '@/store'
import { Tape } from '../chat/composer/voice-audio'
import { pauseBeforeEnd } from '../chat/composer/voice-commands'
import { getModel, listen, loadVoice, modelToAsk, transcribe } from '../chat/composer/voice'
import type { VoiceTier } from '../chat/composer/voice-protocol'
import type { FakeVoiceSetup } from './fake-ears'
import type { Ears, Mic } from './talk'

const now = (): number => performance.now() / 1000

const real: Ears<Float32Array> = {
  open: async (on) => {
    // The model warms up while the person speaks.
    void loadVoice().catch(() => undefined)
    const tape = new Tape()
    // When the microphone's clock was at nothing. The sound comes in pieces, sometimes late, never early.
    let zero = Infinity
    const l = await listen({
      onLevel: on.level,
      onQuiet: () => undefined,
      onTooLong: on.over,
      onSound: (d) => {
        tape.push(d)
        zero = Math.min(zero, now() - tape.heard())
        on.sound()
      },
    })
    const mic: Mic<Float32Array> = {
      now: () => (zero === Infinity ? 0 : now() - zero),
      heard: () => tape.heard(),
      quiet: () => tape.quiet(),
      spoke: (from, to) => tape.spoke(from, to),
      voiced: (from, to) => tape.voiced(from, to),
      part: (at, back, ahead) => tape.part(at, back, ahead),
      piece: (from, to) => tape.piece(from, to),
      forget: (before) => tape.forget(before),
      close: () => l.cancel(),
    }
    return mic
  },
  read: async (sound) => {
    // Measured before the sound goes to the worker: handing it over empties it here.
    const pause = pauseBeforeEnd(sound)
    const r = await transcribe(sound, useStore.getState().settings.voice?.language || 'english')
    return { text: r.text, pause }
  },
}

/** A demo's picture script may put a scripted voice in the place of the microphone. */
const scripted = (): FakeVoiceSetup | null => {
  const setup = (window as unknown as { __pointVoice?: FakeVoiceSetup }).__pointVoice
  return setup && useStore.getState().env.demo ? setup : null
}

export function pointEars(): Ears<unknown> {
  const setup = scripted()
  if (!setup) return real as Ears<unknown>
  const it = import('./fake-ears').then((m) => m.fakeVoice(setup))
  return { open: async (on) => (await it).open(on), read: async (p) => (await it).read(p as never) }
}

/** What has to be asked first: which model to download, or nothing. */
export const askFirst = async (): Promise<{ tier: VoiceTier; upgrade: boolean } | null> => (scripted() ? null : modelToAsk())
export { getModel }
