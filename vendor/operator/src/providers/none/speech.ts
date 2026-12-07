// Changed by the Ensemble authors, 2026: replaces upstream's on-device speech
// provider, which depended on a GPL-3.0 phonemizer. Cloud voices (OpenAI,
// OpenRouter, ElevenLabs) still work through the speech router.
import { SpeechProviderError, type LocalSpeechControls, type SpeechProvider } from '../../ports/speech.ts';

const message = 'On-device speech is not part of the Operator. Connect a cloud voice instead.';

export function createNoLocalSpeech(): SpeechProvider & LocalSpeechControls {
  const stopped = { state: 'not_downloaded' as const };
  return {
    id: 'none',
    configured: false,
    transcriptionConfigured: false,
    voices: [],
    async synthesize() {
      throw new SpeechProviderError(message);
    },
    async transcribe() {
      throw new SpeechProviderError(message);
    },
    async prepare() {
      throw new SpeechProviderError(message);
    },
    async prepareTranscription() {
      throw new SpeechProviderError(message);
    },
    status: () => stopped,
    transcriptionStatus: () => stopped,
    async close() {},
  };
}
