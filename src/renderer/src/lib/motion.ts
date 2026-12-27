// Three speeds of motion (10.0), in seconds; the same three stand in styles/index.css, and scripts/motion-speeds.mjs
// keeps everything on them. QUICK answers the hand, MOVE is something that opens or goes elsewhere, ARRIVE is something new.
export const QUICK = 0.12
export const MOVE = 0.2
export const ARRIVE = 0.34

/** The person asked their computer for less motion. */
export const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches
