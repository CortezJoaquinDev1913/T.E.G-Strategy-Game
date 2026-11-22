import type { PlayerColor } from '../../shared/ui/player-shapes';

/** Side of a pattern tile in world units (one grid cell). */
export const PATTERN_TILE = 8;
/** A tile is never drawn smaller than this on screen: at phone zoom an 8-unit tile would be ~1.4px and shimmer. */
export const MIN_PATTERN_TILE_PX = 5;

/** Unique id of the SVG `<pattern>` of a colour in one board instance. */
export function patternId(instance: number, color: PlayerColor): string {
  return `board-${instance}-pat-${color.toLowerCase()}`;
}

/** `patternTransform` scale that keeps the tile at least MIN_PATTERN_TILE_PX wide on screen at this zoom. */
export function patternScale(scale: number): number {
  if (!(scale > 0) || !Number.isFinite(scale)) return 1;
  return Math.max(1, MIN_PATTERN_TILE_PX / (PATTERN_TILE * scale));
}
