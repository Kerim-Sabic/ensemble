import { headline, type AwayCounts } from '@shared/away'

/**
 * The sentence over the calm page: what got done, and THE number of what needs the person, the one every other place
 * says (home/needs.ts). What did not finish is in the line under it, or needs the person and is in the number already.
 */
export function calmTitle(c: AwayCounts, needs: number, back: boolean): string {
  return c.done || c.part || needs ? headline({ ...c, waiting: needs, broke: 0 }, back) : headline(c, back)
}
