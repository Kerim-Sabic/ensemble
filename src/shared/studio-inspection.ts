import type { ClipTiming } from './review-estimate'
import type { MediaSpan } from './media-intervals'

export interface CutTiming extends ClipTiming {
  presentation?: MediaSpan[]
  pictureTimingUncertain?: true
}

/** Studio only. Local timing and file identity are never an attestation of seeing or hearing. */
export type CutProbe =
  | { ok: false; error: string }
  | { ok: true; sha256: string; revision: string; timing?: CutTiming }
