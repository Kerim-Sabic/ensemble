// The audiovisual benchmark's self-test as one section of `pnpm auto-test` (registered in scripts/checks/index.ts).
// It needs nothing from the hub: made-up clips in a temporary folder, no model, no network, no ffmpeg.
import type { Ctx } from '../../checks/ctx'
import { selfTest } from './selftest.ts'

export default async function avQuality(c: Ctx): Promise<void> {
  selfTest((name, ok, detail) => c.check(`av-quality: ${name}`, ok, detail))
}
