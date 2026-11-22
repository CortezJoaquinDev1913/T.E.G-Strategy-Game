/*
 * Invisible tap targets. At 375px the 1872-unit board scales to ~0.2, so a 64-cell island is ~30px wide: too small for a finger.
 * Rule: a territory with FEWER than HIT_SMALL_CELLS cells gets a transparent circle centred on its counter, with a radius of
 * 22 CSS px (a 44px target) at the CURRENT zoom, i.e. 22 / scale world units, capped at HIT_MAX_RADIUS units so that a
 * zoomed-out map does not hand a whole ocean to one island. The circles are drawn BELOW the territories: where a circle overlaps a
 * neighbour, the neighbour's real path wins; only sea around the island is claimed. Among overlapping circles the smallest territory
 * is drawn last, so it wins.
 */

/** Size of the tap target in CSS px (WCAG 2.5.5 / the project's 44px rule). */
export const HIT_TARGET_PX = 44;
/** Territories with fewer cells than this get a hit circle. */
export const HIT_SMALL_CELLS = 110;
/** Largest circle in world units (4.5 grid cells). */
export const HIT_MAX_RADIUS = 36;

/** Radius in world units of the hit circle of a territory at this zoom; 0 = none. */
export function hitRadius(scale: number, cells: number): number {
  if (!(scale > 0) || !Number.isFinite(scale) || cells >= HIT_SMALL_CELLS) return 0;
  return Math.min(HIT_TARGET_PX / 2 / scale, HIT_MAX_RADIUS);
}
